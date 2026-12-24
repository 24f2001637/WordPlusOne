import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";

// One writer per installation. Never serve the database as a frontend asset.
export function openStore(
  path: string,
  daily = Number(process.env.AI_DAILY_LIMIT || 100),
  now = Date.now,
) {
  if (!Number.isSafeInteger(daily) || daily < 1)
    throw Error("Invalid AI_DAILY_LIMIT");
  if (path !== ":memory:") {
    for (const folder of ["dist", "public"]) {
      if (
        resolve(path)
          .toLowerCase()
          .startsWith(resolve(folder).toLowerCase() + sep)
      )
        throw Error("Store match data outside web assets");
    }
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS matches_v1(code TEXT PRIMARY KEY, saved INTEGER NOT NULL, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS calls(at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS heartbeat(id INTEGER PRIMARY KEY, at INTEGER NOT NULL);`);
  const save = db.prepare("INSERT OR REPLACE INTO matches_v1 VALUES(?,?,?)");
  const remove = db.prepare("DELETE FROM matches_v1 WHERE code=?");
  const beat = db.prepare("INSERT OR REPLACE INTO heartbeat VALUES(1,?)");
  const prune = db.prepare("DELETE FROM calls WHERE at<=?");
  const usage = db.prepare(
    "SELECT count(*) AS total, count(*) FILTER(WHERE at>?) AS recent FROM calls",
  );
  const charge = db.prepare("INSERT INTO calls VALUES(?)");
  let healthy = true;
  function write(operation: () => void) {
    try {
      operation();
    } catch {
      if (healthy)
        console.error(
          "Match storage write failed. Check disk space and permissions.",
        );
      healthy = false;
    }
  }
  const last = Number(
    db.prepare("SELECT at FROM heartbeat WHERE id=1").get()?.at || 0,
  );
  return {
    healthy: () => healthy,
    last,
    entries: () =>
      db.prepare("SELECT * FROM matches_v1").all() as {
        code: string;
        saved: number;
        body: string;
      }[],
    save: (code: string, at: number, body: string) =>
      write(() => save.run(code, at, body)),
    drop: (code: string) => write(() => remove.run(code)),
    heartbeat: (at: number) => write(() => beat.run(at)),
    // Count actual outbound requests, including failures, before sending. Never store prompts.
    reserve() {
      const at = now();
      prune.run(at - 86400000);
      const counts = usage.get(at - 60000)!;
      if (Number(counts.total) >= daily || Number(counts.recent) >= 10)
        throw Error("Provider request limit reached");
      charge.run(at);
    },
    close: () => db.close(),
  };
}
export type Store = ReturnType<typeof openStore>;
