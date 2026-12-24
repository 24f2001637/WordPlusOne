import test from "node:test";
import assert from "node:assert/strict";
import { io, type Socket } from "socket.io-client";
import { launch } from "../src/server/server.ts";
import { lookup } from "../src/server/lexicon.ts";
import type { Game, Tile } from "../src/shared/rules.ts";

type Snapshot = {
  g: Game;
  code: string;
  rev: number;
  card?: { word: string };
  recap?: { word: string }[];
};
function next(client: Socket, after = 0) {
  return new Promise<Snapshot>((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(Error("Missing state after revision " + after));
    }, 4000);
    function cleanup() {
      clearTimeout(timeout);
      client.off("state", received);
      client.off("problem", failed);
    }
    function failed(reason: string) {
      cleanup();
      reject(Error(reason));
    }
    function received(state: Snapshot) {
      if (state.rev <= after || state.g.phase === "checking") return;
      cleanup();
      resolve(state);
    }
    client.on("state", received).on("problem", failed);
  });
}

// Separate oracle. Neither expected scores nor move geometry come from the engine.
test("100 seeded two-client matches with a deterministic dictionary", async (t) => {
  // Simulate elapsed time across rematches without sleeping between player actions.
  let now = Date.now();
  const server = await launch(
    0,
    false,
    async (word) => lookup(word, false),
    undefined,
    undefined,
    () => now,
  );
  t.after(server.close);
  const totals = {
    matches: 0,
    turns: 0,
    full: 0,
    passes: 0,
    accepted: 0,
    correct: 0,
    incorrect: 0,
  };
  for (let group = 0; group < 10; group++) {
    const n = [5, 7, 10][group % 3];
    const clients = [0, 1].map(() =>
      io(server.url, { transports: ["websocket"], forceNew: true }),
    );
    try {
      const created = next(clients[0]);
      clients[0].emit("enter", {
        create: true,
        name: "one",
        lang: "en",
        n,
        seconds: 0,
        starter: group % 2,
      });
      const room = await created;
      let rev = room.rev,
        seq = 0;
      async function both(p: number, event: string, payload: object) {
        now += 250;
        const states = clients.map((c) => next(c, rev));
        clients[p].emit(event, payload);
        const [a, b] = await Promise.all(states);
        assert.equal(a.rev, b.rev);
        assert.deepEqual(a.g, b.g);
        rev = a.rev;
        if (a.g.word) {
          const seats = [a, b];
          assert.equal(seats[a.g.active].card, undefined);
          assert.equal(seats[1 - a.g.active].card?.word, a.g.word);
        }
        if (a.g.phase === "finished")
          for (const state of [a, b])
            assert.deepEqual(
              state.recap?.map((c) => c.word),
              a.g.history.filter((h) => h.word).map((h) => h.word),
            );
        return a.g;
      }
      function action(p: number, type: string, extra = {}) {
        return both(p, "move", { rev, id: "command-" + ++seq, type, ...extra });
      }
      await both(1, "enter", { name: "two", lang: "en", code: room.code });
      let g = await action(0, "start");
      for (let round = 0; round < 10; round++) {
        const seed = group * 10 + round;
        if (round) {
          await action(0, "rematch");
          g = await action(1, "rematch");
        }
        const board = Array<Tile | null>(n * n).fill(null),
          scores = [0, 0],
          used: string[] = [];
        let active = (group + round) % 2,
          passes = 0,
          turns = 0;
        assert.equal(g.round, round + 1);
        assert.equal(g.starter, active);
        assert.deepEqual(g.votes, [false, false]);
        assert.equal(g.history.length, 0);
        assert.deepEqual(g.board, board);
        assert.deepEqual(g.scores, scores);
        assert.deepEqual(g.used, used);
        const outcome = (k: number) =>
          (["accepted", "correct", "incorrect"] as const)[(seed + k) % 3];
        async function play(
          i?: number,
          l?: string,
          path: number[] = [],
          result: "accepted" | "correct" | "incorrect" = "accepted",
        ) {
          const p = active,
            q = 1 - p;
          assert.equal(g.phase, "turn");
          assert.equal(g.active, p);
          const tile = i === undefined ? null : { i, l: l!, p };
          if (tile) {
            assert.equal(board[tile.i], null);
            board[tile.i] = tile;
          }
          const word = path.map((x) => board[x]!.l).join("");
          const type = word ? "submit" : tile ? "place" : "pass";
          const delta = [0, 0];
          const expected =
            word.length === 1
              ? "opened"
              : word
                ? result
                : tile
                  ? "placed " + l
                  : "pass";
          g = await action(p, type, {
            ...(tile ? { i, l } : {}),
            ...(word ? { path } : {}),
          });
          if (word) {
            assert(!used.includes(word));
            used.push(word);
          }
          if (word.length > 1) {
            assert.equal(g.phase, "decision");
            assert.equal(g.word, word);
            assert.deepEqual(g.used, used);
            assert.deepEqual(g.board, board);
            assert.deepEqual(g.scores, scores);
            assert.equal(g.history.length, turns);
            totals[result]++;
            if (result === "accepted") g = await action(q, "accept");
            else {
              g = await action(q, "challenge");
              assert.equal(g.phase, "explain");
              g = await action(p, "explain", { answer: "मेरी व्याख्या" });
              assert.equal(g.phase, "verdict");
              assert.deepEqual(g.board, board);
              assert.deepEqual(g.scores, scores);
              g = await action(q, result);
            }
          }
          delta[p] = expected === "incorrect" ? -1 : word.length;
          if (expected === "correct") delta[q] = -1;
          scores[0] += delta[0];
          scores[1] += delta[1];
          active = q;
          passes = type === "pass" ? passes + 1 : 0;
          assert.equal(g.history.length, ++turns);
          assert.deepEqual(g.history.at(-1), {
            p,
            word,
            path,
            tile,
            outcome: expected,
            delta,
          });
          assert.deepEqual(g.board, board);
          assert.deepEqual(g.scores, scores);
          assert.deepEqual(g.used, used);
          assert.equal(g.passes, passes);
          assert.equal(g.active, active);
          assert.equal(g.word, "");
          const finished = passes === 2 || board.every(Boolean);
          assert.equal(g.phase, finished ? "finished" : "turn");
          assert.equal(
            g.winner,
            finished && scores[0] !== scores[1]
              ? Number(scores[1] > scores[0])
              : null,
          );
          totals.turns++;
        }
        // Vary orientation, start square, vocabulary, challenge role and end condition.
        const step = seed % 2 ? n : 1;
        const origin =
          (seed % n) * (step === 1 ? n : 1) + (seed % (n - 3)) * step;
        const [x, y, z, w] = [0, 1, 2, 3].map((j) => origin + j * step);
        const [c, a, b] = ["CAT", "BAT", "MAT", "RAT", "HAT"].at(seed % 5)!;
        const useI = seed % 7 === 0;
        await play(y, useI ? "I" : a, [y]);
        await play(z, b, [y, z], outcome(0));
        if (!useI) {
          await play(x, c);
          await play(undefined, undefined, [x, y, z], outcome(1));
        }
        await play();
        if (seed % 4 === 0) {
          // Fill all but one cell, then challenge or accept an explicitly selected final build.
          const last = Array.from({ length: n * n }, (_, i) => i).find(
            (i) => i % n < n - 1 && !board[i] && !board[i + 1],
          )!;
          for (let j = 0; j < board.length; j++)
            if (!board[j] && j !== last + 1)
              await play(j, j === last ? "G" : "X");
          await play(last + 1, "O", [last, last + 1], outcome(2));
          totals.full++;
        } else {
          await play(w, "E");
          if (c === "H" && !useI)
            await play(undefined, undefined, [x, y, z, w], outcome(2));
          await play();
          await play();
          totals.passes++;
        }
        assert.equal(g.phase, "finished");
        totals.matches++;
      }
    } finally {
      clients.forEach((c) => c.disconnect());
    }
  }
  assert.equal(totals.matches, 100);
  assert.equal(totals.full, 25);
  t.diagnostic(JSON.stringify(totals));
});
