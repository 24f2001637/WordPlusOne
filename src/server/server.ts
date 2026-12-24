import { createServer } from "node:http";
import { randomBytes, randomInt } from "node:crypto";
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
import { lookup, translate, rejection, hasHindi } from "./lexicon.ts";
import {
  configuredProvider,
  configuredReferee,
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
type Seat = {
  name: string;
  lang: string;
  token: string;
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
};
const secret = () => randomBytes(24).toString("hex");
export async function launch(
  port = 0,
  live = false,
  dictionary?: typeof lookup,
  translator = translate,
  host = "127.0.0.1",
  clock: () => number = () => Date.now(),
  referee?: Referee,
) {
  const app = express(),
    http = createServer(app),
    io = new Server(http, { maxHttpBufferSize: 8192 });
  app.disable("x-powered-by");
  app.get("/healthz", (_req, res) => res.json({ ok: true }));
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
  // Only the game service calls this loopback dictionary endpoint.
  const api = express();
  api.get("/words/:word", async (req, res) => {
    if (!/^[A-Z]{1,10}$/.test(req.params.word)) return res.sendStatus(400);
    res.json(await lookup(req.params.word, true));
  });
  const lexical = live ? api.listen(0, "127.0.0.1") : null;
  const validate =
    dictionary ??
    (async (word: string) => {
      if (!lexical) return lookup(word);
      try {
        const addr = lexical.address();
        if (!addr || typeof addr === "string") throw Error();
        const res = await fetch(
          "http://127.0.0.1:" + addr.port + "/words/" + word,
          { signal: AbortSignal.timeout(4000) },
        );
        if (!res.ok) throw Error();
        return (await res.json()) as Awaited<ReturnType<typeof lookup>>;
      } catch {
        return { status: "unavailable" as const, senses: [] };
      }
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
    ["resume", []],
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
  // The waiting player may close an abandoned game without awarding points.
  function endAvailableAt(r: Room, p: number) {
    const { g } = r;
    if (
      ["finished", "lobby", "checking", "refereeing"].includes(g.phase) ||
      g.deadline ||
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
        aiProvider,
        rev: r.rev,
        code: r.code,
        names: r.seats.map((s) => s.name),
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
                .filter((h) => h.word && h.p !== p)
                .map(({ word }) => ({
                  word,
                  senses: senses(word),
                  loading: r.loading.has(p + word),
                  failed: r.failed.has(p + word),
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
      Promise.resolve().then(() => translator(w, book[w], lang, live)),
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
    r.g = g;
    r.rev++;
    r.last = clock();
    // Recaps reuse the original reviewer’s dictionary cards. No new translations.
    send(r);
  }
  function expire(r: Room, now: number) {
    const g = r.g;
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
  const tick = setInterval(() => {
    for (const r of rooms.values()) {
      expire(r, clock());
      if (!r.seats.some((s) => s.socket) && clock() - r.last > 3600000)
        rooms.delete(r.code);
    }
  }, 100);
  io.on("connection", (socket) => {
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
    socket.on("enter", (a) => {
      try {
        ensure(!room && a && typeof a === "object");
        let r = rooms.get(a.code);
        if (a.token) {
          ensure(r, "Match expired or server restarted");
          p = r.seats.findIndex((s) => s.token === a.token);
          ensure(p >= 0, "Seat expired");
          ensure(!r.seats[p].socket, "This seat is open in another tab.");
        } else {
          ensure(
            typeof a.name === "string" &&
              a.name.trim() &&
              a.name.length <= 16 &&
              typeof a.lang === "string" &&
              Object.hasOwn(languages, a.lang),
            "Enter a name of 1–16 characters and choose a language.",
          );
          if (a.create === true) {
            ensure(
              [5, 7, 10].includes(a.n) &&
                [0, 30, 60].includes(a.seconds) &&
                [0, 1, 2].includes(a.starter),
            );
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
              token: secret(),
            }) - 1;
          r.rev++;
        }
        room = r;
        r.seats[p].offlineSince = undefined;
        r.seats[p].socket = socket;
        socket.emit("seat", { code: r.code, token: r.seats[p].token });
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
        rooms.delete(r.code);
        r.seats[1]?.socket?.emit("cancelled");
      } else {
        r.seats.pop();
        r.rev++;
        send(r);
      }
      ack(true);
    });
    socket.on("disconnect", () => {
      if (room && room.seats[p].socket === socket) {
        room.seats[p].socket = undefined;
        room.last = clock();
        room.seats[p].offlineSince = room.last;
        send(room);
      }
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
        r.ids.add(a.id);
        const g = r.g,
          t = a.type;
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
          const board = [...g.board];
          if (g.pendingTile) board[g.pendingTile.i] = null;
          return update(r, {
            ...g,
            phase: "finished",
            abandoned: true,
            board,
            used: g.word ? g.used.slice(0, -1) : g.used,
            word: "",
            answer: "",
            selection: [],
            pendingTile: null,
            remaining: 0,
          });
        }
        if (t === "start") {
          ensure(
            p === 0 &&
              g.phase === "lobby" &&
              r.seats.length === 2 &&
              r.seats.every((s) => s.socket),
          );
          return update(r, fresh(g.n, g.seconds, g.starter, now));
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
            fresh(g.n, g.seconds, 1 - g.starter, now, g.round + 1),
          );
        }
        if (referee && g.phase === "explain") {
          // Validate the seat and answer before starting a single, server-owned review.
          const pending = { ...review(g, p, a, now), phase: "refereeing" };
          pending.answer = validateExplanation(pending.answer);
          update(r, pending);
          const controller = new AbortController();
          let timer: ReturnType<typeof setTimeout> | undefined;
          let outcome = "unavailable";
          let reason: Game["history"][number]["reason"];
          try {
            const verdict = await Promise.race([
              referee(g.word, pending.answer, controller.signal),
              new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                  controller.abort();
                  reject(Error());
                }, 20000);
              }),
            ]);
            if (
              verdict === "incorrect" ||
              verdict === "too_general" ||
              verdict === "repeated" ||
              verdict === "example_only" ||
              verdict === "related"
            ) {
              outcome = "incorrect";
              reason = verdict === "incorrect" ? "wrong_meaning" : verdict;
            } else if (verdict === "correct" || verdict === "uncertain")
              outcome = verdict;
          } catch {
            // A failed review must not penalize either player or trap them in review.
            outcome = "unavailable";
          } finally {
            clearTimeout(timer);
          }
          if (r.g !== pending) return;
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
        if (r.g !== checking) return;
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
      clearInterval(tick);
      io.close();
      lexical?.close();
    },
  };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await launch(
    Number(process.env.PORT || 3000),
    process.env.DICTIONARY === "live",
    undefined,
    translate,
    process.env.GAME_HOST ||
      (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1"),
    undefined,
    configuredReferee(),
  );
  console.log(server.url);
}
