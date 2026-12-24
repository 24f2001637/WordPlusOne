import { io, type Socket } from "socket.io-client";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { launch } from "../src/server/server.ts";
import { openStore } from "../src/server/storage.ts";
import type { Game } from "../src/shared/rules.ts";

// Isolated loopback only. Real local dictionary, no AI or translation provider.
type State = { g: Game; code: string; rev: number };
function waitFor(client: Socket, after = 0) {
  return new Promise<State>((resolve, reject) => {
    const timer = setTimeout(() => fail("No match update for 20s"), 20000);
    function cleanup() {
      clearTimeout(timer);
      client.off("state", accept).off("problem", fail);
    }
    function fail(msg: string) {
      cleanup();
      reject(Error(msg));
    }
    function accept(s: State) {
      if (s.rev <= after || s.g.phase === "checking") return;
      cleanup();
      resolve(s);
    }
    client.on("state", accept).on("problem", fail);
  });
}
mkdirSync("test-results", { recursive: true });
for (const count of [10, 50, 100]) {
  const root = mkdtempSync("test-results/load-");
  const server = await launch(
    0,
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    openStore(root + "/load.sqlite"),
  );
  const clients: Socket[] = [];
  const timings: number[] = [];
  const lag = monitorEventLoopDelay({ resolution: 10 });
  lag.enable();
  function connect() {
    const s = io(server.url, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
    });
    clients.push(s);
    return s;
  }
  try {
    const games = await Promise.all(
      Array.from({ length: count }, async (_, i) => {
        const pair = [connect(), connect()];
        const initial = waitFor(pair[0]);
        pair[0].emit("enter", {
          create: true,
          name: "First",
          lang: "en",
          n: [5, 7, 10][i % 3],
          seconds: i % 2 ? 0 : 60,
          starter: 0,
        });
        let state = await initial;
        async function send(p: number, event: string, data: object) {
          const replies = pair.map((c) => waitFor(c, state.rev));
          const start = performance.now();
          pair[p].emit(event, data);
          const [a, b] = await Promise.all(replies);
          if (event === "move") timings.push(performance.now() - start);
          assert.equal(a.rev, b.rev);
          assert.deepEqual(a.g, b.g);
          state = a;
        }
        await send(1, "enter", {
          name: "Second",
          lang: "en",
          code: state.code,
        });
        return {
          move: (p: number, type: string, data = {}) =>
            send(p, "move", {
              type,
              rev: state.rev,
              id: crypto.randomUUID(),
              ...data,
            }),
          state: () => state,
        };
      }),
    );
    // Barriers create bursts against a fully connected server.
    for (const [p, action, data] of [
      [0, "start", {}],
      [0, "submit", { i: 0, l: "A" }],
      [1, "submit", { i: 1, l: "T", path: [0, 1] }],
      [0, "challenge", {}],
      [1, "explain", { answer: "Showing a location" }],
      [0, "correct", {}],
      [0, "pass", {}],
      [1, "pass", {}],
    ] as const)
      await Promise.all(games.map((g) => g.move(p, action, data)));
    for (const game of games) {
      assert.equal(game.state().g.phase, "finished");
      assert.deepEqual(game.state().g.scores, [0, 2]);
    }
    assert.equal((await fetch(server.url + "/healthz")).status, 200);
    timings.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        games: count,
        players: clients.length,
        actions: timings.length,
        p50ms: Math.round(timings[Math.floor(timings.length * 0.5)]),
        p95ms: Math.round(timings[Math.floor(timings.length * 0.95)]),
        maxMs: Math.round(timings.at(-1)!),
        eventLoopP95ms: Math.round(lag.percentile(95) / 1e6),
        combinedRSSMiB: Math.round(process.memoryUsage().rss / 1048576),
      }),
    );
  } finally {
    lag.disable();
    for (const c of clients) c.disconnect();
    server.close();
  }
}
