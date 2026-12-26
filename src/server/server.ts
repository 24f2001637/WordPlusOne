import { createServer } from "node:http";
import { openStore, type Store } from "./storage.ts";
import { createHash, randomBytes, randomInt } from "node:crypto";
import express from "express";
import { Server, type Socket } from "socket.io";
import {
  fresh,
  derive,
  commit,
  settle,
  review,
  ensure,
  languages,
  type Game,
  type Sense,
} from "../shared/rules.ts";
import { readFileSync, existsSync } from "node:fs";
import {
  lookup,
  translate,
  rejection,
  recapSenses,
  hasHindi,
} from "./lexicon.ts";
import {
  configuredProvider,
  configuredReferee,
  ReviewBlocked,
  validateExplanation,
  type Referee,
} from "./referee.ts";
import { pathToFileURL } from "node:url";
async function safeLookup(
  read: () => ReturnType<typeof lookup>,
): ReturnType<typeof lookup> {
  const unavailable = { status: "unavailable" as const, senses: [] };
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      read(),
      new Promise<typeof unavailable>((resolve) => {
        timeout = setTimeout(() => resolve(unavailable), 5000);
      }),
    ]);
    if (
      !["eligible", "unknown", "ineligible", "unavailable"].includes(
        response.status,
      )
    )
      return unavailable;
    if (response.status !== "eligible") return response;
    if (!Array.isArray(response.senses) || !response.senses.length)
      return unavailable;
    const senses = response.senses.map(({ pos, en, example, sound }) => {
      if (
        typeof en !== "string" ||
        !en.trim() ||
        typeof pos !== "string" ||
        !pos.trim()
      )
        throw Error();
      return {
        pos,
        en,
        example: typeof example === "string" ? example : undefined,
        sound: typeof sound === "string" ? sound : undefined,
      };
    });
    return { status: "eligible", senses };
  } catch {
    return unavailable;
  } finally {
    clearTimeout(timeout);
  }
}
// The browser cookie authorizes recovery only. A live socket still owns its seat.
const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
function browserKey(host = "", cookies = "") {
  const key = localHost.test(host) ? "wp1-local" : "__Host-wp1";
  const value = cookies
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(key + "="))
    ?.slice(key.length + 1);
  return value && /^[a-f0-9]{48}$/.test(value) ? value : undefined;
}
type Seat = {
  browser?: string;
  name: string;
  lang: string;
  tokenHash: string;
  draftKey?: string;
  offlineSince?: number;
  socket?: Socket;
};
type Room = {
  code: string;
  seats: Seat[];
  rev: number;
  ids: Set<string>;
  g: Game;
  book: Record<string, Sense[]>;
  local: Record<string, Sense[]>[];
  loading: Set<string>;
  failed: Set<string>;
  last: number;
  phaseSince: number;
  reading?: boolean;
  retrying?: boolean;
  pausedAt?: number;
  forfeitAt?: number;
};
const fingerprint = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(24).toString("hex");
export async function launch(
  port = 0,
  live = false,
  dictionary?: typeof lookup,
  translator = translate,
  host = "127.0.0.1",
  clock: () => number = () => Date.now(),
  referee?: Referee,
  store?: Store,
) {
  const app = express(),
    http = createServer(app),
    io = new Server(http, { maxHttpBufferSize: 8192 });
  app.disable("x-powered-by");
  let closed = false;
  const checks = new Set<AbortController>();
  app.use((_req, res, next) => {
    res.set({
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' wss: ws:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    next();
  });
  app.get(["/", "/index.html"], (req, res, next) => {
    const local = localHost.test(req.headers.host || "");
    res.cookie(
      local ? "wp1-local" : "__Host-wp1",
      browserKey(req.headers.host, req.headers.cookie) ?? secret(),
      {
        path: "/",
        httpOnly: true,
        secure: !local,
        sameSite: "lax",
        maxAge: 86400000,
      },
    );
    next();
  });
  app.get("/healthz", (_req, res) => {
    const ok = !closed && (store?.healthy() ?? true);
    res.status(ok ? 200 : 503).json({ ok });
  });
  const bundle = existsSync("dist/index.html")
    ? readFileSync("dist/index.html", "utf8").match(/src="([^"]+\.js)"/)?.[1]
    : undefined;
  app.use(
    express.static("dist", {
      setHeaders(res, path) {
        if (path.endsWith("index.html"))
          res.setHeader("Cache-Control", "no-store");
      },
    }),
  );
  // WordNet is bundled locally. Keep only static dictionary entries here.
  const entries = new Map<string, Awaited<ReturnType<typeof lookup>>>();
  const validate =
    dictionary ??
    (async (word: string) => {
      const hit = entries.get(word);
      if (hit) return hit;
      const result = await lookup(word, live);
      if (result.status !== "unavailable") {
        if (entries.size >= 1024) entries.delete(entries.keys().next().value!);
        entries.set(word, result);
      }
      return result;
    });
  // Reject mixed actions before touching the board, clock or dictionary.
  const fields = new Map<string, string[]>([
    ["submit", ["i", "l", "path"]],
    ["place", ["i", "l"]],
    ["pass", []],
    ["endIdle", []],
    ["start", []],
    ["retry", []],
    ["requestHindi", []],
    ["recapHindi", ["word"]],
    ["resume", []],
    ["openingStatus", ["reading"]],
    ["readOpening", []],
    ["finishReading", []],
    ["rematch", []],
    ["accept", ["english"]],
    ["challenge", ["english"]],
    ["explain", ["answer"]],
    ["correct", []],
    ["incorrect", []],
  ]);
  const rooms = new Map<string, Room>();
  const creationWindows = new Map<string, number[]>();
  const maxRooms = Number(process.env.MAX_MATCHES || 500);
  if (!Number.isSafeInteger(maxRooms) || maxRooms < 1)
    throw Error("Invalid MAX_MATCHES");
  // Limit new rooms only. A returning player must still be able to reconnect.
  function allowCreate(device: string | undefined) {
    ensure(
      rooms.size < maxRooms,
      "The server is full. Try creating a match later.",
    );
    if (!device) return;
    const now = Date.now();
    const recent = (creationWindows.get(device) || []).filter(
      (at) => now - at < 60000,
    );
    ensure(
      recent.length < 8,
      "Too many new matches. Wait a minute before creating another.",
    );
    creationWindows.set(device, [...recent, now]);
  }
  function forget(code: string) {
    rooms.delete(code);
    store?.drop(code);
  }
  function checkpoint(r: Room) {
    if (!store || closed || rooms.get(r.code) !== r) return;
    const { seats, rev, g, book, local, last, phaseSince } = r;
    store.save(
      r.code,
      clock(),
      JSON.stringify({
        seats: seats.map(({ socket, ...seat }) => seat),
        rev,
        g: {
          ...g,
          answer: "",
          ...shiftClocks(
            g,
            r.pausedAt === undefined ? 0 : clock() - r.pausedAt,
          ),
        },
        book,
        local,
        last,
        phaseSince,
        failed: [...r.failed, ...r.loading],
      }),
    );
  }
  if (store) {
    const now = clock();
    for (const row of store.entries()) {
      const saved = JSON.parse(row.body) as Room & { failed: string[] };
      const stopped = Math.max(row.saved, store.last);
      const lastOnline = saved.seats.some((s) => s.offlineSince === undefined)
        ? stopped
        : saved.last;
      if (now - lastOnline >= 3600000) {
        store.drop(row.code);
        continue;
      }
      const downtime = Math.max(0, now - stopped);
      const g = saved.g;
      if (g.deadline) g.deadline += downtime;
      if (g.readingUntil) g.readingUntil += downtime;
      // Discard work that had no committed outcome. Never replay an AI call.
      if (g.phase === "checking" || g.phase === "outage") {
        g.phase = "turn";
        g.deadline = g.remaining ? now + g.remaining : 0;
        g.remaining = 0;
      }
      if (g.phase === "refereeing" || g.phase === "verdict")
        g.phase = "explain";
      const room: Room = {
        ...saved,
        code: row.code,
        rev: saved.rev + 1,
        last: lastOnline,
        phaseSince: saved.phaseSince + downtime,
        seats: saved.seats.map((s) => ({
          ...s,
          offlineSince: s.offlineSince ?? now,
        })),
        ids: new Set(),
        pausedAt:
          g.competitive && !["finished", "lobby"].includes(g.phase)
            ? now
            : undefined,
        failed: new Set(saved.failed),
        loading: new Set(),
      };
      rooms.set(room.code, room);
      checkpoint(room);
    }
    store.heartbeat(now);
  }
  // Stop the turn clocks during service downtime, including unclean exits.
  const pulse = store
    ? setInterval(() => {
        if (rooms.size) store.heartbeat(clock());
      }, 5000)
    : undefined;
  function shiftClocks(g: Game, ms: number) {
    return {
      deadline: g.deadline ? g.deadline + ms : 0,
      readingUntil: g.readingUntil ? g.readingUntil + ms : 0,
    };
  }
  function presence(r: Room, now: number) {
    const g = r.g;
    if (!g.competitive || ["finished", "lobby"].includes(g.phase)) return;
    const online = r.seats.filter((s) => s.socket).length;
    if (online < 2) {
      r.pausedAt ??= now;
      r.forfeitAt = online === 1 ? now + 90000 : undefined;
    } else if (r.pausedAt !== undefined) {
      const ms = now - r.pausedAt;
      Object.assign(g, shiftClocks(g, ms));
      r.phaseSince += ms;
      r.pausedAt = undefined;
      r.forfeitAt = undefined;
    }
  }
  function endMatch(r: Room, now: number, winner: number | null) {
    const g = r.g;
    const board = [...g.board];
    if (g.pendingTile) board[g.pendingTile.i] = null;
    update(r, {
      ...g,
      phase: "finished",
      abandoned: winner === null,
      forfeited: winner !== null,
      winner,
      board,
      used: g.word ? g.used.slice(0, -1) : g.used,
      word: "",
      answer: "",
      selection: [],
      pendingTile: null,
      remaining: 0,
      deadline: 0,
      readingUntil: 0,
    });
  }
  // The waiting player may close an abandoned game without awarding points.
  function endAvailableAt(r: Room, p: number) {
    const { g } = r;
    if (
      ["finished", "lobby", "checking", "refereeing"].includes(g.phase) ||
      g.deadline ||
      r.pausedAt !== undefined ||
      g.readingUntil
    )
      return 0;
    const other = r.seats[1 - p];
    if (!other) return 0;
    const offline =
      other.offlineSince === undefined ? Infinity : other.offlineSince + 30000;
    const actor = ["decision", "verdict"].includes(g.phase)
      ? 1 - g.active
      : g.active;

    const idle = g.word && actor !== p ? r.phaseSince + 90000 : Infinity;
    const at = Math.min(offline, idle);
    return Number.isFinite(at) ? at : 0;
  }
  // A dictionary lookup never initiates a paid model request.
  function needsHindiRequest(r: Room, p: number, w: string) {
    return (
      live &&
      translator === translate &&
      r.seats[p].lang === "hi" &&
      !r.local[p][w] &&
      !hasHindi(w, r.book[w]) &&
      !process.env.TRANSLATE_URL?.trim() &&
      !!process.env.GEMINI_API_KEY?.trim()
    );
  }
  function send(r: Room) {
    if (closed || rooms.get(r.code) !== r) return;
    checkpoint(r);
    const { g } = r;
    r.seats.forEach(({ socket, lang }, p) => {
      const last = g.history.at(-1);
      const word =
        g.word && p !== g.active && (g.phase === "decision" || !referee)
          ? g.word
          : g.phase === "turn" && last?.outcome === "opened" && p === g.active
            ? last.word
            : "";
      const key = p + word;
      const senses = (w: string) => r.local[p][w] || r.book[w];
      const aiProvider = referee
        ? configuredProvider() === "gemini"
          ? "Gemini"
          : configuredProvider() === "openai"
            ? "OpenAI"
            : undefined
        : undefined;
      socket?.emit("state", {
        // AI answers go only to the referee, including during reconnects.
        g: g.phase === "refereeing" ? { ...g, answer: "" } : g,
        ai: !!referee,
        retrying: r.retrying,
        forfeitAt: r.forfeitAt,
        draftKey:
          g.phase === "explain" && p === g.active
            ? (r.seats[p].draftKey ??= randomBytes(32).toString("hex"))
            : undefined,
        aiProvider,
        rev: r.rev,
        code: r.code,
        names: r.seats.map((s) => s.name),
        reading: !!g.readingUntil || !!r.reading,
        online: r.seats.map((s) => !!s.socket),
        me: p,
        endAvailableAt: endAvailableAt(r, p),
        lang,
        now: clock(),
        card: word
          ? {
              word,
              senses: senses(word),
              loading: r.loading.has(key),
              failed: r.failed.has(key),
              requestHindi: needsHindiRequest(r, p, word),
            }
          : undefined,
        recap:
          g.phase === "finished"
            ? g.history
                .filter((h) => h.word)
                .map(({ word }) => ({
                  word,
                  senses:
                    lang === "hi"
                      ? (r.local[p][word] ??
                        r.local[1 - p][word] ??
                        recapSenses(word, r.book[word]))
                      : r.book[word],
                  loading:
                    r.loading.has(p + word) || r.loading.has(1 - p + word),
                  requestHindi: lang === "hi",
                  failed: r.failed.has(p + word) || r.failed.has(1 - p + word),
                }))
            : undefined,
      });
    });
  }
  function localize(r: Room, p: number, w: string, requested = false) {
    if (!requested && needsHindiRequest(r, p, w)) return;
    const key = p + w,
      book = r.book,
      lang = r.seats[p].lang;
    if (lang === "en" || r.local[p][w] || r.loading.has(key)) return;
    r.failed.delete(key);
    r.loading.add(key);
    // A stalled translator must not indefinitely block an otherwise valid decision.
    let limit: ReturnType<typeof setTimeout>;
    Promise.race([
      Promise.resolve().then(() =>
        translator(w, book[w], lang, live, fetch, store?.reserve),
      ),
      new Promise<never>((_, reject) => {
        limit = setTimeout(() => reject(Error()), 13000);
      }),
    ])
      .then(
        (s) => {
          if (book !== r.book) return;
          if (
            !Array.isArray(s) ||
            s.length !== book[w].length ||
            !book[w].every(
              (sense, i) =>
                s[i]?.en === sense.en &&
                typeof s[i].local === "string" &&
                s[i].local!.trim(),
            )
          )
            r.failed.add(key);
          else
            r.local[p][w] = book[w].map((sense, i) => ({
              ...sense,
              local: s[i].local,
            }));
        },
        () => {
          if (book === r.book) r.failed.add(key);
        },
      )
      .finally(() => {
        clearTimeout(limit);
        if (book === r.book) {
          r.loading.delete(key);
          send(r);
        }
      });
  }
  function update(r: Room, g: Game) {
    if (g.phase !== r.g.phase && g.phase !== "refereeing")
      r.phaseSince = clock();
    if (g.history.length !== r.g.history.length || g.phase !== "turn")
      r.reading = false;
    if (g.phase === "explain")
      r.seats[g.active].draftKey ??= randomBytes(32).toString("hex");
    if (g.phase === "finished") {
      r.pausedAt = undefined;
      r.forfeitAt = undefined;
    } else if (
      r.pausedAt !== undefined &&
      (g.phase !== r.g.phase || g.deadline !== r.g.deadline)
    )
      r.pausedAt = clock();
    r.g = g;
    r.rev++;
    r.last = clock();
    // Completed matches share all entries, without starting new translation calls.
    send(r);
  }
  function expire(r: Room, now: number) {
    const g = r.g;
    if (r.pausedAt !== undefined) {
      if (
        r.forfeitAt &&
        now >= r.forfeitAt &&
        r.seats.filter((s) => !!s.socket).length === 1
      ) {
        endMatch(
          r,
          now,
          r.seats.findIndex((s) => s.socket),
        );
        return true;
      }
      return false;
    }
    if (g.readingUntil && now >= g.readingUntil) {
      update(r, {
        ...g,
        readingUntil: 0,
        deadline: g.readingUntil + g.remaining,
        remaining: 0,
      });
      return true;
    }
    if (g.deadline && now >= g.deadline) {
      update(r, settle(g, "timeout", now));
      return true;
    }
    return false;
  }
  const cleanup = setInterval(() => {
    for (const [key, entries] of creationWindows)
      if (Date.now() - entries.at(-1)! >= 60000) creationWindows.delete(key);
  }, 60000);
  const tick = setInterval(() => {
    for (const r of rooms.values()) {
      expire(r, clock());
      if (!r.seats.some((s) => s.socket) && clock() - r.last > 3600000)
        forget(r.code);
    }
  }, 100);
  io.on("connection", (socket) => {
    const { host: authority, cookie, origin } = socket.handshake.headers;
    if (
      origin &&
      origin !== "https://" + authority &&
      !(localHost.test(authority || "") && origin === "http://" + authority)
    ) {
      socket.disconnect(true);
      return;
    }
    const browser = browserKey(authority, cookie);
    const device = browser ? fingerprint(browser) : undefined;
    const clientBundle = socket.handshake.auth?.bundle;
    if (
      (clientBundle ||
        (bundle &&
          (socket.handshake.headers.origin ||
            socket.handshake.headers["user-agent"]?.includes("Mozilla/")))) &&
      clientBundle !== bundle
    ) {
      socket.emit("problem", "Update available. Reload to continue.");
      socket.on("enter", () =>
        socket.emit("problem", "Update available. Reload to continue."),
      );
      return;
    }
    // Socket events share a burst allowance. Clock requests and invalid moves count too.
    let credit = 60,
      lastEvent = clock(),
      warned = false;
    socket.use((_, next) => {
      const now = clock();
      credit = Math.min(60, credit + Math.max(0, now - lastEvent) / 100);
      lastEvent = now;
      if (credit < 1) {
        if (!warned)
          socket.emit(
            "problem",
            "Too many actions. Wait a moment and try again.",
          );
        warned = true;
        return;
      }
      warned = false;
      credit--;
      next();
    });
    socket.on("clock", (ack) => {
      if (typeof ack === "function") ack(clock());
    });
    socket.emit("refereeEnabled", !!referee);
    socket.emit("mode", live ? "Live" : "Key-free demo");
    let room: Room | undefined,
      p = -1;
    function error(e: unknown) {
      socket.emit(
        "problem",
        e instanceof Error
          ? e.message
          : "The server could not apply your move. Check the board and resubmit.",
      );
    }
    if (device) {
      const matches = [];
      for (const r of rooms.values()) {
        for (const [seat, s] of r.seats.entries()) {
          if (s.browser === device && !s.socket)
            matches.push({
              code: r.code,
              seat,
              name: s.name,
              opponent: r.seats[1 - seat]?.name,
              finished: r.g.phase === "finished",
              last: r.last,
            });
        }
      }
      socket.emit(
        "resumable",
        matches.sort((a, b) => b.last - a.last),
      );
    }
    socket.on("enter", (a) => {
      try {
        ensure(!room && a && typeof a === "object");
        let r = rooms.get(a.code);
        const token =
          typeof a.token === "string" && a.token ? a.token : secret();
        const tokenHash = fingerprint(token);
        // The home screen may predate the disconnect. Recheck ownership at join time.
        // Never select between two seats with identical names on the same device.
        if (
          device &&
          r &&
          !a.create &&
          !a.token &&
          a.resume === undefined &&
          typeof a.name === "string"
        ) {
          const owned = r.seats.filter(
            (s) =>
              !s.socket && s.browser === device && s.name === a.name.trim(),
          );
          if (owned.length === 1) a.resume = r.seats.indexOf(owned[0]);
        }
        if (a.token || a.resume !== undefined) {
          ensure(r, "Match expired or server restarted");
          p = a.token
            ? r.seats.findIndex((s) => s.tokenHash === tokenHash)
            : r.seats.findIndex(
                (s, i) => i === a.resume && !!device && s.browser === device,
              );
          ensure(p >= 0 && (a.me === undefined || a.me === p), "Seat expired");
          ensure(!r.seats[p].socket, "This seat is open in another tab.");
        } else {
          ensure(
            typeof a.name === "string" &&
              !!a.name.trim() &&
              /[^\p{Cf}\s]/u.test(a.name),
            "Enter a name with at least one visible character.",
          );
          ensure(
            a.name.length <= 16,
            "Your name must be 16 characters or fewer.",
          );
          ensure(
            typeof a.lang === "string" && Object.hasOwn(languages, a.lang),
            "Choose English or English + Hindi for word meanings.",
          );
          if (a.create === true) {
            ensure(
              [5, 7, 10].includes(a.n) &&
                [0, 30, 60].includes(a.seconds) &&
                [0, 1, 2].includes(a.starter),
            );
            allowCreate(device);
            let code = "";
            do {
              code = randomBytes(3).toString("hex").toUpperCase();
            } while (rooms.has(code));
            const g = fresh(
              a.n,
              a.seconds,
              a.starter === 2 ? randomInt(2) : a.starter,
              0,
            );
            g.competitive = a.competitive === true;
            g.phase = "lobby";
            g.deadline = 0;
            r = {
              code,
              g,
              seats: [],
              rev: 0,
              ids: new Set(),
              book: {},
              local: [{}, {}],
              loading: new Set(),
              failed: new Set(),
              last: clock(),
              phaseSince: clock(),
            };
            rooms.set(code, r);
          }
          ensure(r, "Match not found. Check the code with your friend.");
          ensure(
            r.seats.length < 2,
            "This match is full. Ask your friend to start another match.",
          );
          p =
            r.seats.push({
              name: a.name.trim(),
              lang: a.lang,
              tokenHash,
              draftKey: randomBytes(32).toString("hex"),
              browser: device,
            }) - 1;
          r.rev++;
        }
        if (r.pausedAt !== undefined) expire(r, clock());
        room = r;
        r.seats[p].offlineSince = undefined;
        r.seats[p].socket = socket;
        r.seats[p].tokenHash = tokenHash;
        presence(r, clock());
        socket.emit("seat", { code: r.code, token, me: p });
        if (!expire(r, clock())) send(r);
      } catch (e) {
        error(e);
      }
    });
    // An explicit lobby exit frees the seat. Transport drops retain it for refresh.
    socket.on("leaveLobby", (ack) => {
      const r = room;
      if (typeof ack !== "function") return;
      if (!r || r.g.phase !== "lobby" || r.seats[p]?.socket !== socket)
        return ack(false);
      room = undefined;
      if (p === 0) {
        forget(r.code);
        r.seats[1]?.socket?.emit("cancelled");
      } else {
        r.seats.pop();
        r.rev++;
        send(r);
      }
      ack(true);
    });
    function detach() {
      if (!room || room.seats[p]?.socket !== socket) return;
      const r = room;
      room = undefined;
      r.seats[p].socket = undefined;
      r.last = clock();
      r.seats[p].offlineSince = r.last;
      presence(r, r.last);
      send(r);
    }
    socket.on("disconnect", detach);
    socket.on("stepAway", (ack) => {
      if (typeof ack !== "function" || !room || room.g.phase === "lobby")
        return;
      detach();
      ack();
    });
    socket.on("move", async (a) => {
      try {
        const r = room,
          now = clock();
        ensure(
          r &&
            r.seats[p].socket === socket &&
            a &&
            typeof a.id === "string" &&
            /^[\w-]{8,64}$/.test(a.id),
        );
        ensure(
          !expire(r, now) &&
            (r.rev === a.rev ||
              // Both players may request a rematch from the same finished snapshot.
              (a.type === "rematch" &&
                r.g.phase === "finished" &&
                r.g.votes[1 - p] &&
                a.rev === r.rev - 1)) &&
            !r.ids.has(a.id),
          "The turn has changed. Check the board before playing again.",
        );
        const allowed = fields.get(a.type);
        ensure(
          allowed &&
            Object.keys(a).every((k) =>
              ["id", "type", "rev", ...allowed].includes(k),
            ),
          "Couldn’t read your move. Select the letters again.",
        );
        if (a.type !== "openingStatus") {
          if (r.ids.size >= 512) r.ids.delete(r.ids.values().next().value!);
          r.ids.add(a.id);
        }
        const g = r.g,
          t = a.type;
        ensure(
          r.pausedAt === undefined,
          "Match paused while your opponent reconnects.",
        );
        if (t === "recapHindi") {
          const w = a.word;
          ensure(
            g.phase === "finished" &&
              r.seats[p].lang === "hi" &&
              typeof w === "string" &&
              !!w &&
              g.history.some((h) => h.word === w),
            "Choose a word in the final recap.",
          );
          if (
            r.local[0][w] ||
            r.local[1][w] ||
            r.loading.has("0" + w) ||
            r.loading.has("1" + w) ||
            recapSenses(w, r.book[w]).every((s) => s.local)
          )
            return send(r);
          r.failed.delete("0" + w);
          r.failed.delete("1" + w);
          localize(r, p, w, true);
          return send(r);
        }
        if (t === "openingStatus") {
          ensure(
            !g.seconds &&
              p === g.active &&
              g.phase === "turn" &&
              g.history.at(-1)?.outcome === "opened" &&
              typeof a.reading === "boolean",
          );
          if (r.reading === a.reading) return;
          r.reading = a.reading;
          send(r);
          return;
        }
        if (t === "readOpening") {
          ensure(
            g.phase === "turn" &&
              g.active === p &&
              g.deadline > now &&
              !g.openingRead &&
              g.history.at(-1)?.outcome === "opened",
            "You already reviewed the opening word.",
          );
          return update(r, {
            ...g,
            openingRead: true,
            readingUntil: now + 15000,
            remaining: g.deadline - now,
            deadline: 0,
          });
        }
        if (g.readingUntil && t !== "retry" && t !== "requestHindi") {
          ensure(
            t === "finishReading" && p === g.active,
            "Close the definition to continue your turn.",
          );
          return update(r, {
            ...g,
            readingUntil: 0,
            deadline: now + g.remaining,
            remaining: 0,
          });
        }
        if (t === "endIdle") {
          const at = endAvailableAt(r, p);
          ensure(at && now >= at, "Your opponent may still respond.");
          return endMatch(r, now, null);
        }
        if (t === "start") {
          ensure(
            p === 0 &&
              g.phase === "lobby" &&
              r.seats.length === 2 &&
              r.seats.every((s) => s.socket),
          );
          return update(
            r,
            fresh(g.n, g.seconds, g.starter, now, 1, g.competitive),
          );
        }
        if (g.phase === "finished") {
          ensure(t === "rematch" && !g.votes[p]);
          ensure(
            r.seats.every((s) => s.socket),
            "Wait for both players to reconnect",
          );
          if (!g.votes[1 - p]) {
            const votes = [...g.votes];
            votes[p] = true;
            return update(r, { ...g, votes });
          }
          r.ids.clear();
          r.book = {};
          r.local = [{}, {}];
          r.loading.clear();
          r.failed.clear();
          return update(
            r,
            fresh(
              g.n,
              g.seconds,
              1 - g.starter,
              now,
              g.round + 1,
              g.competitive,
            ),
          );
        }
        if (referee && g.phase === "explain") {
          // Validate the seat and answer before starting a single, server-owned review.
          const pending = { ...review(g, p, a, now), phase: "refereeing" };
          pending.answer = validateExplanation(pending.answer);
          update(r, pending);
          let outcome = "unavailable";
          let reason: Game["history"][number]["reason"];
          async function judge() {
            for (let attempt = 0; attempt < 2; attempt++) {
              const controller = new AbortController();
              checks.add(controller);
              const timer = setTimeout(() => controller.abort(), 9500);
              try {
                return await Promise.race([
                  referee!(g.word, pending.answer, controller.signal),
                  new Promise<never>((_, reject) =>
                    controller.signal.addEventListener(
                      "abort",
                      () => reject(Error("Review canceled")),
                      { once: true },
                    ),
                  ),
                ]);
              } catch (err) {
                if (
                  attempt ||
                  closed ||
                  r!.g !== pending ||
                  err instanceof ReviewBlocked
                )
                  throw err;
              } finally {
                clearTimeout(timer);
                checks.delete(controller);
              }
              r!.retrying = true;
              send(r!);
              await new Promise((resolve) => setTimeout(resolve, 350));
              if (closed || r!.g !== pending) throw Error("Review ended");
            }
          }
          try {
            const verdict = await judge();
            if (
              verdict === "incorrect" ||
              verdict === "too_general" ||
              verdict === "repeated" ||
              verdict === "example_only" ||
              verdict === "related"
            ) {
              outcome = "incorrect";
              const tokens =
                pending.answer.toUpperCase().match(/[\p{L}\p{M}\p{N}]+/gu) ||
                [];
              const mentionsWord = tokens.some((t) => t === g.word);
              reason =
                verdict === "incorrect" ||
                ((verdict === "example_only" || verdict === "repeated") &&
                  !mentionsWord)
                  ? "wrong_meaning"
                  : verdict;
            } else if (verdict === "correct" || verdict === "uncertain")
              outcome = verdict;
          } catch {
            // A failed review must not penalize either player or trap them in review.
            outcome = "unavailable";
          } finally {
            r.retrying = false;
          }
          if (closed || r.g !== pending) return;
          const settled = settle(pending, outcome, clock());
          const entry = settled.history.at(-1)!;
          entry.ai = true;
          if (reason) entry.reason = reason;
          return update(r, settled);
        }
        if (t === "retry" || t === "requestHindi") {
          const last = g.history.at(-1);
          const w =
            (g.phase === "decision" && g.word) ||
            (g.phase === "turn" && last?.outcome === "opened" ? last.word : "");
          ensure(
            w &&
              (g.word ? p !== g.active : g.active === p) &&
              !r.loading.has(p + w) &&
              (t === "retry"
                ? r.failed.has(p + w)
                : needsHindiRequest(r, p, w)),
          );
          localize(r, p, w, true);
          return send(r);
        }
        if (g.phase === "outage" && t === "resume" && p === g.active)
          return update(r, {
            ...g,
            phase: "turn",
            deadline: g.remaining ? now + g.remaining : 0,
          });
        if (g.phase !== "turn" && g.phase !== "outage") {
          return update(r, review(g, p, a, now));
        }
        ensure(p === g.active, "Not your turn");
        if (t === "pass") return update(r, settle(g, "pass", now));
        const play = derive(g, a);
        if (!play.word) return update(r, commit(g, play, now));
        const remaining = g.deadline ? g.deadline - now : g.remaining;
        const checking = { ...g, phase: "checking", deadline: 0, remaining };
        update(r, checking);
        const result = await safeLookup(() => validate(play.word, live));
        if (closed || r.g !== checking) return;
        if (result.status !== "eligible") {
          update(
            r,
            result.status === "unavailable"
              ? { ...checking, phase: "outage" }
              : {
                  ...g,
                  phase: "turn",
                  deadline: remaining ? clock() + remaining : 0,
                },
          );
          return r.seats[p].socket?.emit(
            "problem",
            result.status === "unavailable"
              ? "Your word is saved. Retry it or return to the board."
              : rejection(play.word, result.status === "unknown"),
          );
        }
        r.book[play.word] = result.senses;
        localize(r, 1 - p, play.word);
        update(r, commit({ ...g, phase: "turn" }, play, clock()));
      } catch (e) {
        error(e);
      }
    });
  });
  await new Promise<void>((resolve) => http.listen(port, host, resolve));
  return {
    url: "http://" + host + ":" + (http.address() as any).port,
    close() {
      if (closed) return;
      closed = true;
      for (const check of checks) check.abort();
      clearInterval(cleanup);
      clearInterval(tick);
      clearInterval(pulse);
      store?.heartbeat(clock());
      store?.close();
      io.close();
    },
  };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = openStore(process.env.MATCH_DB || ".data/wordplusone.sqlite");
  const server = await launch(
    Number(process.env.PORT || 3000),
    process.env.DICTIONARY === "live",
    undefined,
    translate,
    process.env.GAME_HOST ||
      (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1"),
    undefined,
    configuredReferee(store.reserve),
    store,
  );
  const stop = () => server.close();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.log(server.url);
}
