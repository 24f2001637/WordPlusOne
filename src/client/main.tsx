import { pruneAnswers, readAnswer, saveAnswer } from "./drafts";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import {
  Trophy,
  Gamepad2,
  ZoomIn,
  ZoomOut,
  Swords,
  MoveRight,
  MoveDown,
  Check,
  Plus,
  Ticket,
  LockKeyhole,
  BookOpen,
  Hourglass,
  History,
  Settings,
  Timer,
  X,
  Copy,
  ArrowRight,
  Undo2,
  Crown,
  RotateCcw,
  House,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import "@fontsource/nunito/latin-800.css";
import "@fontsource/nunito/latin-900.css";
import "@fontsource/lilita-one/latin-400.css";
import "./style.css";
import {
  feedback,
  unlockSound,
  Preferences,
  Pronounce,
  Celebration,
} from "./Feedback";
import { Animal, Art, Valley } from "./Art";
import {
  line,
  languages,
  opening,
  minimum,
  type Game,
  type Sense,
} from "../shared/rules";
const title = (document.title = import.meta.env.VITE_TITLE?.trim() || "Word+1");
const hasBonusTile = title.endsWith("+1");
const query = new URLSearchParams(location.search);
let invite = (query.get("match") || query.get("room") || "")
  .trim()
  .toUpperCase();
const socket = io({
  autoConnect: false,
  auth: { bundle: new URL(import.meta.url).pathname },
});
// A window opened from a match can inherit a snapshot of its opener's session.
if (
  window.opener &&
  performance.getEntriesByType("navigation")[0] &&
  (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming)
    .type === "navigate" &&
  invite
) {
  sessionStorage.removeItem("seat");
  sessionStorage.removeItem("draft");
}
type Card = {
  word: string;
  senses: Sense[];
  loading: boolean;
  failed: boolean;
  requestHindi?: boolean;
};
type Recovery = {
  code: string;
  seat: number;
  name: string;
  opponent?: string;
  finished: boolean;
};
type View = {
  reading: boolean;
  draftKey?: string;
  retrying?: boolean;
  forfeitAt?: number;
  endAvailableAt: number;
  ai?: boolean;
  aiProvider?: string;
  g: Game;
  rev: number;
  me: number;
  names: string[];
  lang: string;
  code: string;
  online: boolean[];
  now: number;
  card?: Card;
  recap?: Card[];
  offset: number;
};
const sign = (n: number) => (n >= 0 ? "+" + n : n);
type TicketData = { code: string; token: string; me: number };
let currentSeat: TicketData | undefined;
const savedPrefix = "wp1-return:";
const savedKey = (code: string, seat: number) =>
  savedPrefix + code + "/" + seat;
function stepAway(v: View) {
  const seat = currentSeat;
  if (!seat || seat.code !== v.code || seat.me !== v.me) return;
  sessionStorage.setItem(
    savedKey(v.code, v.me),
    JSON.stringify({
      seat,
      draft: sessionStorage.draft,
      opponent: v.names[1 - v.me],
    }),
  );
  // Wait for the server to release this socket before navigating.
  if (socket.connected) socket.timeout(2500).emit("stepAway", home);
  else home();
}
function ClockNotice({ v }: { v: View }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  if (!v.g.deadline || v.me !== v.g.active) return null;
  const left = Math.max(0, Math.ceil((v.g.deadline - v.offset - now) / 1000));
  return (
    <div className={"clockNotice" + (left <= 5 ? " warn" : "")}>
      <Timer /> Your turn · {left}s left
    </div>
  );
}
function home() {
  sessionStorage.removeItem("seat");
  sessionStorage.removeItem("draft");
  location.replace("/");
}
function Modal({
  children,
  close,
}: {
  children: React.ReactNode;
  close?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close?.();
      }}
    >
      {close && (
        <button className="close" aria-label="Close" onClick={close}>
          <X />
        </button>
      )}
      {children}
    </dialog>
  );
}
function WordBadge({
  word,
  player,
  pending = true,
}: {
  word: string;
  player: number;
  pending?: boolean;
}) {
  return (
    <h1 className="strip wordBadge">
      {word}{" "}
      <b className={"p" + player}>
        {pending ? "Worth " : "+"}
        {word.length}
      </b>
    </h1>
  );
}
function describePlay(outcome: string) {
  return (
    (
      {
        opened: "Opening word",
        accepted: "Accepted",
        correct: "Word defended · Challenge failed",
        incorrect: "Defense failed · Challenge succeeded",
        uncertain: "No ruling · Scores unchanged",
        unavailable: "Lex unavailable · Scores unchanged",
        pass: "Passed",
        timeout: "Ran out of time",
      } as Record<string, string>
    )[outcome] ?? outcome.replace(/^placed /, "Placed ")
  );
}
function verdictLabel(outcome: string) {
  if (outcome === "correct") return "Correct";
  if (outcome === "incorrect") return "Incorrect";
  if (outcome === "uncertain") return "No ruling · Scores unchanged";
  return "Unavailable · Scores unchanged";
}
function correction(h: Game["history"][number]) {
  if (!h.ai || h.outcome !== "incorrect") return null;
  if (h.reason === "repeated")
    return "Repeating " + h.word + " does not explain what it means.";
  if (h.reason === "example_only")
    return "The example does not show what " + h.word + " means.";
  if (h.reason === "related")
    return (
      "The answer named something related to " +
      h.word +
      " without defining it."
    );
  if (h.reason === "too_general")
    return (
      "The answer was too broad to distinguish " +
      h.word +
      " from similar words."
    );
  return "The answer did not describe a meaning of " + h.word + ".";
}
function Summary({ g }: { g: Game }) {
  const words = g.history.filter((h) => h.word);
  const count = (outcome: string) =>
    words.filter((h) => h.outcome === outcome).length;
  const unrated = count("uncertain") + count("unavailable");
  const stats = [
    [words.length, "submitted"],
    [words.filter((h) => h.delta[h.p] > 0).length, "scored"],
    [count("correct"), "defended"],
    [
      count("incorrect"),
      count("incorrect") === 1 ? "failed defense" : "failed defenses",
    ],
  ] as const;
  return (
    <div className="summary" role="group" aria-label="Match totals">
      {stats.map(([total, label]) => (
        <span key={label}>
          <b>{total}</b> {label}
        </span>
      ))}
      {unrated > 0 && <small>{unrated} without a ruling</small>}
    </div>
  );
}
function HistoryList({
  g,
  names,
  recap,
  translateWord,
}: {
  translateWord: (word: string) => void;
  g: Game;
  names: string[];
  recap?: Card[];
}) {
  const definitions = new Map(recap?.map((c) => [c.word, c]));
  return (
    <div className="historyList">
      <div className="historyTitle">
        Score {g.scores.join(" – ")} · Turn history
        <br />
        {g.history.length} {g.history.length === 1 ? "turn" : "turns"} ·{" "}
        {g.used.length} {g.used.length === 1 ? "word" : "words"} used
      </div>
      <div className="used">
        {g.used.length
          ? g.used.map((w) => <b key={w}>{w}</b>)
          : "No words used yet"}
      </div>
      {g.history
        .slice()
        .reverse()
        .map((entry, i) => {
          const { p, word, outcome, delta, ai } = entry;
          const card = definitions.get(word);
          return (
            <section key={i}>
              <Animal fox={!!p} />
              <div>
                <small>
                  Turn {g.history.length - i} · {names[p]}
                </small>
                <div>
                  {word && <strong>{word} · </strong>}
                  {describePlay(outcome)}
                  {ai && <small>Lex · {verdictLabel(outcome)}</small>}

                  {correction(entry) && (
                    <small className="correction">{correction(entry)}</small>
                  )}
                </div>
              </div>
              <div className="changes">
                {delta.map((d, j) => (
                  <span key={j} title={names[j]}>
                    {names[j]}{" "}
                    <b className={"p" + j}>{d === 0 ? "0" : sign(d)}</b>
                  </span>
                ))}
              </div>
              {card && (
                <details className="historyDefinition">
                  <summary>Meaning of {word}</summary>
                  <Meaning
                    card={card}
                    lang="hi"
                    translateWord={translateWord}
                  />
                </details>
              )}
            </section>
          );
        })}
    </div>
  );
}
function Meaning({
  card,
  lang,
  translateWord,
}: {
  card: Card;
  lang: string;
  translateWord?: (word: string) => void;
}) {
  const entries = card.senses.map((s, i) => (
    <section className="meaning" key={i}>
      <b>
        {s.pos} {s.sound && "/" + s.sound + "/"}
      </b>
      <p>
        <strong>English</strong> {s.en}
      </p>
      {s.local && (
        <p lang={lang}>
          <strong>{languages[lang]}</strong> {s.local}
        </p>
      )}
      {s.example && (
        <p>
          <strong>Example</strong> <i>{s.example}</i>
        </p>
      )}
    </section>
  ));
  return (
    <>
      {translateWord &&
        card.requestHindi &&
        !card.senses.every((s) => s.local) && (
          <div className="translationStatus" role="status">
            {card.loading ? (
              "Loading Hindi…"
            ) : (
              <>
                {card.failed && "Hindi unavailable. "}
                <button onClick={() => translateWord(card.word)}>
                  {card.failed ? "Retry Hindi" : "Translate to Hindi"}
                </button>
              </>
            )}
          </div>
        )}
      {entries[0]}
      {entries.length > 1 && (
        <details key={card.word}>
          <summary>
            {entries.length - 1} more{" "}
            {entries.length === 2 ? "meaning" : "meanings"}
          </summary>
          {entries.slice(1)}
        </details>
      )}
    </>
  );
}
function Practice() {
  const [step, setStep] = useState(0);
  const drag = useRef(false);
  function swipe(e: React.PointerEvent) {
    if (!drag.current) return;
    const hit = (
      document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null
    )?.dataset.practice;
    if (hit === "1") {
      drag.current = false;
      setStep(4);
    }
  }
  return (
    <div className="lesson practice">
      <div aria-live="polite">
        {
          [
            "Tap the empty square.",
            "Choose T.",
            "Tap or swipe A to T.",
            "Tap T to finish.",
            "Play AT for 2 points.",
            "AT +2 · One point per letter!",
          ][step]
        }
      </div>
      <div
        onPointerMove={swipe}
        onPointerUp={(e) => {
          swipe(e);
          drag.current = false;
        }}
        onPointerCancel={() => (drag.current = false)}
      >
        <button
          data-practice="0"
          className="p0"
          aria-pressed={step === 3 || step === 4}
          disabled={step !== 2}
          onPointerDown={(e) => {
            if (step !== 2) return;
            drag.current = true;
            e.currentTarget.parentElement?.setPointerCapture(e.pointerId);
            setStep(3);
          }}
          onClick={(e) => {
            if (!e.detail && step === 2) setStep(3);
          }}
        >
          A
        </button>
        <button
          data-practice="1"
          aria-label={step < 2 ? "Empty square" : "End at T"}
          aria-pressed={step === 4}
          className={step >= 2 ? "p1" : "empty"}
          disabled={step !== 0 && step !== 3}
          onClick={() => setStep(step === 0 ? 1 : 4)}
        >
          {step >= 2 ? "T" : "□"}
        </button>
      </div>
      {step === 1 && (
        <div className="keys">
          <div>
            {["R", "T", "Y"].map((k) => (
              <button key={k} disabled={k !== "T"} onClick={() => setStep(2)}>
                {k}
              </button>
            ))}
          </div>
        </div>
      )}
      {step >= 4 && (
        <button onClick={() => setStep(step === 4 ? 5 : 0)}>
          {step === 4 ? "Play word" : "Practice AT again"}
        </button>
      )}
    </div>
  );
}
function Guide({ close, ai }: { close: () => void; ai?: boolean }) {
  const [selection, select] = useState<number[]>([]);
  const drag = useRef<number | undefined>(undefined);
  const sample = "CART";
  const word = selection.map((i) => sample[i]).join("");
  const matched = word === "ART" || word === "CART";
  function tap(i: number) {
    select((old) =>
      old.length === 1 && old[0] < i ? line(old[0], i, sample.length) : [i],
    );
  }
  function point(e: React.PointerEvent) {
    const i = Number(
      (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement)?.dataset
        .sample,
    );
    if (drag.current !== undefined && Number.isInteger(i) && i > drag.current)
      select(line(drag.current, i, sample.length));
  }
  return (
    <div className="guide">
      <p>
        <b>Start with A or I.</b> Place it on any square for 1 point. On later
        turns, add one letter or play an unused word already on the board.
      </p>
      <div
        className="wordChain"
        role="img"
        aria-label="Start with A. Add N to make AN, then C for CAN and S for SCAN."
      >
        {["A", "AN", "CAN", "SCAN"].map((word, index) => (
          <React.Fragment key={word}>
            {index > 0 && <ArrowRight />}
            <span>
              {[...word].map((letter, i) => (
                <b
                  key={i}
                  className={i === (index === 1 ? 1 : 0) ? "p1" : "p0"}
                >
                  {letter}
                </b>
              ))}
            </span>
          </React.Fragment>
        ))}
      </div>
      <Practice />
      <div className="lesson">
        <div
          className="sample"
          onPointerMove={point}
          onPointerUp={(e) => {
            point(e);
            drag.current = undefined;
          }}
          onPointerCancel={() => (drag.current = undefined)}
        >
          {[...sample].map((letter, i) => (
            <button
              key={letter}
              data-sample={i}
              onPointerDown={(e) => {
                drag.current = i;
                e.currentTarget.setPointerCapture(e.pointerId);
                tap(i);
              }}
              onClick={(e) => {
                if (!e.detail) tap(i);
              }}
              aria-pressed={selection.includes(i)}
              className={"p" + (i % 2)}
            >
              {letter}
            </button>
          ))}
        </div>
        <div aria-live="polite">
          {matched ? (
            <>
              <b>
                {word} +{word.length}
              </b>{" "}
              ·{" "}
              {word === "ART"
                ? "You can still play CART."
                : "You can still play ART."}
            </>
          ) : selection.length === 1 ? (
            "Now tap the last letter."
          ) : selection.length > 1 ? (
            "Start at A and finish at T."
          ) : (
            "Try swiping from A to T to claim ART."
          )}
        </div>
      </div>
      <p>
        <b>Select your word.</b> Swipe right or down, or tap the first and last
        letters. If you added a letter, include it. Choose <b>Play word</b> to
        claim it. Use the base form, such as CAT instead of CATS.
      </p>
      <p>
        <b>Accept or challenge.</b> During play, only your opponent sees your
        definition. Both players can review all words after the match. If they
        accept, you score 1 point per letter. If they challenge, explain one
        meaning.{" "}
        {ai
          ? "Lex judges your explanation."
          : "The player who challenged you judges your explanation."}
      </p>
      <p>
        <b>Correct</b> · You score 1 point per letter and your opponent loses 1
        point.
        <br />
        <b>Incorrect</b> · You lose 1 point and your opponent scores 0.
        {ai && (
          <>
            <br />
            <b>No ruling</b> · Neither score changes.
          </>
        )}{" "}
        The letter stays on the board. Neither player can reuse the word.
      </p>
      <p>
        <b>Place letter</b> adds a letter without playing a word.{" "}
        <b>Pass turn</b> leaves the board unchanged. Both score 0. The match
        ends when the board is full or both players pass in a row. Running out
        of time counts as a pass. Highest score wins.
      </p>
      <small>
        Keyboard · Move with the arrow keys. Press Enter to select or play. Esc
        clears your move.
      </small>
      <button className="primary" onClick={close}>
        Got it
      </button>
    </div>
  );
}
function App() {
  const [matches, recoveries] = useState<Recovery[]>([]);
  const [competitive, setCompetitive] = useState(false);
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(""), 2100);
    return () => clearTimeout(id);
  }, [copied]);
  const [v, set] = useState<View>(),
    [mode, modeSet] = useState(""),
    [page, go] = useState(invite ? "Join match" : ""),
    [modal, show] = useState(""),
    [err, error] = useState(""),
    [connected, online] = useState(false);
  const [updateRequired, requireUpdate] = useState(false);
  const [hasLex, setLex] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (connected) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), 1500);
    return () => clearTimeout(timer);
  }, [connected]);
  const [lang, pref] = useState(
      Object.hasOwn(languages, localStorage.lang) ? localStorage.lang : "en",
    ),
    [name, rename] = useState(
      (localStorage.player || "").slice(0, 16).replace(/[\uD800-\uDBFF]$/, ""),
    ),
    [code, setCode] = useState(invite);
  useEffect(() => {
    let offset: number | undefined;
    let retrySeat: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;
    function sync() {
      if (!socket.connected) return;
      const sent = Date.now();
      socket
        .timeout(3000)
        .emit("clock", (err: Error | null, serverNow: number) => {
          if (err || !Number.isFinite(serverNow)) return;
          offset = serverNow - (sent + Date.now()) / 2;
          set((old) => (old ? { ...old, offset: offset! } : old));
        });
    }
    const interval = setInterval(sync, 15000);
    socket.on("cancelled", () => {
      sessionStorage.cancelled = "Your opponent canceled the match.";
      home();
    });
    socket.on("connect", () => {
      offset = undefined;
      sync();
      online(true);
      error(sessionStorage.cancelled || "");
      sessionStorage.removeItem("cancelled");
      const seat =
        currentSeat ?? (sessionStorage.seat && JSON.parse(sessionStorage.seat));
      if (seat && (!invite || invite === seat.code)) {
        online(false);
        socket.emit("enter", seat);
      }
    });
    socket
      .on("resumable", recoveries)
      .on("disconnect", () => online(false))
      .on("problem", (message: string) => {
        if (message.startsWith("Update available")) {
          requireUpdate(true);
          online(false);
          return;
        }
        if (message === "This seat is open in another tab.") {
          const ticket =
            currentSeat ??
            (sessionStorage.seat && JSON.parse(sessionStorage.seat));
          if (ticket && retries++ < 2) {
            retrySeat = setTimeout(() => {
              if (socket.connected) socket.emit("enter", ticket);
            }, 500);
            return;
          }
          set(undefined);
          online(true);
          error(
            "You’re already playing this match in another tab. Return to that tab to continue.",
          );
          return;
        }
        // Earlier servers may still be hosting a match from an old invite.
        message = message.replace(/^Room /, "Match ");
        if (
          message === "Match expired or server restarted" ||
          message === "Seat expired"
        ) {
          if (sessionStorage.seat) {
            const old = JSON.parse(sessionStorage.seat);
            sessionStorage.removeItem(savedKey(old.code, old.me));
          }
          currentSeat = undefined;
          sessionStorage.removeItem("seat");
          sessionStorage.removeItem("draft");
          set(undefined);
          show("");
          online(true);
          message =
            "This match is no longer available. Start a new match to play again.";
        }
        error(message);
      })
      .on("mode", modeSet)
      .on("refereeEnabled", setLex);
    socket.on("seat", (s) => {
      clearTimeout(retrySeat);
      retries = 0;
      currentSeat = s;
      const key = savedKey(s.code, s.me);
      const saved = sessionStorage.getItem(key);
      if (saved) {
        const { draft } = JSON.parse(saved);
        if (draft) sessionStorage.draft = draft;
        sessionStorage.removeItem(key);
      }
      sessionStorage.seat = JSON.stringify(s);
      if (invite) {
        invite = "";
        history.replaceState(null, "", "/");
      }
    });
    socket.on("state", (s: View) => {
      const seat = s.code + "/" + s.me;
      pruneAnswers(
        seat,
        s.draftKey
          ? [seat, s.g.round, s.g.history.length, s.g.word].join("/")
          : undefined,
      );
      online(true);
      set({ ...s, offset: offset ?? s.now - Date.now() });
    });
    socket.connect();
    return () => {
      clearInterval(interval);
      clearTimeout(retrySeat);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, []);
  useEffect(() => {
    error("");
  }, [v?.code, v?.g.history.length, v?.g.round]);
  const previous = useRef<View | undefined>(undefined);
  const [reward, rewardSet] = useState(false);
  useEffect(() => {
    const old = previous.current;
    previous.current = v;
    if (!v || !old || v.g.history.length === old.g.history.length) return;
    const gained = v.g.history.length > old.g.history.length;
    rewardSet(gained);
    feedback(
      v.g.phase === "finished" && v.g.winner === v.me
        ? "win"
        : gained && v.g.history.at(-1)?.delta[v.me]! < 0
          ? "error"
          : gained && v.g.history.at(-1)?.delta[v.me]! > 0
            ? "score"
            : "turn",
    );
  }, [v]);
  useEffect(() => {
    if (err) feedback("error");
  }, [err]);
  const g = v?.g,
    playing = v && g && g.phase !== "lobby";
  useEffect(() => {
    show("");
  }, [g?.history.length, g?.phase]);
  const move = (type: string, extra = {}) => {
    if (socket.connected && connected) {
      error("");
      socket.emit("move", {
        type,
        ...extra,
        id: crypto.getRandomValues(new Uint32Array(4)).join("-"),
        rev: v?.rev,
      });
    }
  };
  const prefs = (
    <label>
      Word meanings
      <select
        disabled={!!v}
        value={v?.lang || lang}
        onChange={(e) => pref((localStorage.lang = e.target.value))}
      >
        {Object.entries(languages).map(([k, l]) => (
          <option key={k} value={k}>
            {k === "en" ? l : "English + " + l}
          </option>
        ))}
      </select>
    </label>
  );
  const create = page === "New match";
  const canName = /[^\p{Cf}\s]/u.test(name);
  function resume(m: Recovery) {
    error("");
    socket.emit("enter", { code: m.code, resume: m.seat });
  }
  const choices = matches.filter((m) => !page || (!create && m.code === code));
  const resumeButtons = choices.length > 0 && (
    <div className="recoveries" aria-label="Saved matches">
      {choices.map((m) => (
        <button
          type="button"
          key={m.code + m.seat}
          className="resumeMatch"
          disabled={!connected}
          onClick={() => resume(m)}
        >
          <span>
            {m.finished ? "View results" : "Resume match"} · {m.code}
            <small>
              {m.name}
              {matches.filter(
                (other) => other.code === m.code && other.name === m.name,
              ).length > 1
                ? " (Player " + (m.seat + 1) + ")"
                : ""}
              {m.opponent ? " vs " + m.opponent : " · Waiting for opponent"}
            </small>
          </span>
          <ArrowRight />
        </button>
      ))}
    </div>
  );
  function leaveLobby() {
    socket
      .timeout(4000)
      .emit("leaveLobby", (err: Error | null, left: boolean) => {
        if (!err && left) home();
        else if (err) error("Couldn’t confirm leaving. Check your connection.");
      });
  }
  const settings = v && g && (
    <div className="matchDetails">
      <div>
        <b>
          {g.n} × {g.n}
        </b>
        <b>
          <Timer />
          {g.seconds ? g.seconds + "s per turn" : "No timer"}
        </b>
      </div>
      {g.competitive && (
        <small>
          Competitive · Stay offline for 90 seconds while your opponent is
          connected and you lose the match.
        </small>
      )}
      <span>
        {g.starter === v.me ? "You go first" : "Your opponent goes first"}
      </span>
      <small>
        {v.ai ? "Lex · AI referee" : "The challenger judges the explanation"}
      </small>
    </div>
  );
  if (updateRequired)
    return (
      <main>
        <h1>Update available</h1>
        <p>Reload this tab to use the same version as your opponent.</p>
        <button className="primary" onClick={() => location.reload()}>
          Reload game
        </button>
      </main>
    );
  const link =
    location.origin +
    "/?match=" +
    v?.code +
    "&game=" +
    encodeURIComponent(title);
  return (
    <main
      onPointerDownCapture={unlockSound}
      onKeyDownCapture={unlockSound}
      className={playing ? "playing" : "landing"}
    >
      <Valley />
      <header>
        <strong className="title" aria-label={title}>
          {hasBonusTile ? (
            <>
              {title.slice(0, -2)}
              <i className="bonusTile">{title.slice(-2)}</i>
            </>
          ) : (
            <>
              <i aria-hidden="true" className="letterMark">
                {title[0]}
              </i>
              {title}
            </>
          )}
        </strong>
        {playing ? (
          <small className="turnNumber">
            {g.phase === "finished"
              ? "Final"
              : "Turn " + (g.history.length + 1)}
          </small>
        ) : null}
        <button
          title="How to play"
          aria-label="How to play"
          onClick={() => show("How to play")}
        >
          <BookOpen />
          {!playing && <span>How to play</span>}
        </button>
        {playing && (
          <button aria-label="History" onClick={() => show("History")}>
            <History />
            <span>History</span>
          </button>
        )}
        <button aria-label="Settings" onClick={() => show("Settings")}>
          <Settings />
          <span>Settings</span>
        </button>
      </header>
      {!connected && (v || slow) && (
        <div role="status" className="connection">
          {v
            ? "Reconnecting… " + v.code
            : sessionStorage.seat
              ? "Restoring match…"
              : "Connecting…"}
          <button onClick={() => socket.connect()}>
            {v ? "Resume" : "Retry"}
          </button>
        </div>
      )}
      {err && !playing && (
        <div role="alert">
          {err}{" "}
          {sessionStorage.seat && !v && (
            <button onClick={home}>Return home</button>
          )}
        </div>
      )}
      {playing ? (
        <Match
          key={[v.code, g.round, g.history.length].join("-")}
          v={v}
          connected={connected}
          reward={reward}
          clearError={() => error("")}
          move={move}
          show={show}
          modal={modal}
          err={err}
        />
      ) : (
        <div className={page || v ? "welcome setup" : "welcome homeScreen"}>
          <Art />
          <article key={v?.code || page}>
            {v && g ? (
              <>
                <h1 className="codeHeading">
                  Match code
                  <button
                    aria-label="Copy match code"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(v.code);
                        setCopied("code");
                      } catch {
                        show("Invite link");
                      }
                    }}
                  >
                    <code>{v.code}</code>
                    {copied === "code" ? <Check /> : <Copy />}
                  </button>
                </h1>
                {[0, 1].map((p) => (
                  <section key={p} className={"seat seat" + p}>
                    <Animal fox={!!p} />
                    <span>
                      {v.names[p] || "Waiting for an opponent…"}
                      {v.me === p && " (You)"}
                    </span>
                    {v.names[p] && (
                      <small>{v.online[p] ? "Ready" : "Offline"}</small>
                    )}
                    {v.online[p] && <Check />}
                  </section>
                ))}
                {settings}
                <button
                  className="inviteAction"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(link);
                      setCopied("invite");
                    } catch {
                      show("Invite link");
                    }
                  }}
                >
                  {copied === "invite" ? (
                    <>
                      <Check /> Invite copied!
                    </>
                  ) : (
                    <>
                      <Copy /> Copy invite link
                    </>
                  )}
                </button>
                {v.me === 0 ? (
                  <button
                    className="primary"
                    disabled={!v.online[1]}
                    onClick={() => move("start")}
                  >
                    Start match
                  </button>
                ) : (
                  <p>
                    {v.online[0]
                      ? `Waiting for ${v.names[0]} to start the match…`
                      : `Waiting for ${v.names[0]} to reconnect…`}
                  </p>
                )}
                <button onClick={leaveLobby}>Leave match</button>
              </>
            ) : page ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  error("");
                  if (!canName)
                    return error(
                      "Enter a name with at least one visible character.",
                    );
                  const existing = choices.filter(
                    (m) => m.name === name.trim(),
                  );
                  if (!create && existing.length === 1)
                    return resume(existing[0]);
                  localStorage.player = name.trim();
                  const f = new FormData(e.currentTarget);
                  socket.emit("enter", {
                    create,
                    competitive: f.get("rules") === "competitive",
                    name,
                    code,
                    lang,
                    n: Number(f.get("n")),
                    seconds: Number(f.get("seconds")),
                    starter: Number(f.get("starter")),
                  });
                }}
              >
                <h1>{page}</h1>
                <p className="subtitle">
                  {choices.length
                    ? "Choose your saved match below to return as the same player."
                    : create
                      ? "Create a match, then send your friend the invite link."
                      : code.length === 6
                        ? "Enter the name your opponent will see."
                        : "Enter your name and the six-character match code."}
                </p>
                <label>
                  Your name
                  <small
                    id="nameLimit"
                    className="nameLimit"
                    aria-live="polite"
                  >
                    {name.length}/16
                  </small>
                  <input
                    aria-label="Your name"
                    aria-describedby="nameLimit"
                    aria-invalid={!!name && !canName}
                    required
                    maxLength={16}
                    value={name}
                    placeholder="Nickname"
                    autoComplete="nickname"
                    onChange={(e) => {
                      error("");
                      rename(e.target.value.slice(0, 16));
                    }}
                  />
                </label>
                {create ? (
                  <>
                    <label>
                      Board
                      <select name="n" defaultValue="5">
                        {[10, 7, 5].map((n) => (
                          <option key={n} value={n}>
                            {n} × {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Turn timer
                      <select name="seconds" defaultValue="60">
                        <option value="30">30 seconds</option>
                        <option value="60">60 seconds</option>
                        <option value="0">Unlimited</option>
                      </select>
                    </label>
                    <label>
                      Match rules
                      <select
                        name="rules"
                        value={competitive ? "competitive" : "classic"}
                        onChange={(e) =>
                          setCompetitive(e.target.value === "competitive")
                        }
                      >
                        <option value="classic">Classic</option>
                        <option value="competitive">Competitive</option>
                      </select>
                    </label>
                    {competitive && (
                      <small className="stakes">
                        Play pauses on disconnect. Stay offline for 90 seconds
                        while your opponent stays connected and you lose.
                      </small>
                    )}
                    <label>
                      Who goes first?
                      <select name="starter">
                        <option value="0">You</option>
                        <option value="1">Opponent</option>
                        <option value="2">Coin toss</option>
                      </select>
                    </label>
                  </>
                ) : (
                  <label>
                    Match code
                    <input
                      required
                      maxLength={6}
                      placeholder="ABC123"
                      autoCapitalize="characters"
                      spellCheck={false}
                      value={code}
                      onChange={(e) =>
                        setCode(e.target.value.trim().toUpperCase())
                      }
                    />
                  </label>
                )}
                {prefs}
                {resumeButtons}
                <button className="primary" disabled={!connected}>
                  {create ? "Create match" : "Join match"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    go("");
                    invite = "";
                    history.replaceState(null, "", "/");
                    error("");
                  }}
                >
                  Back
                </button>
              </form>
            ) : (
              <>
                <h1>
                  Add a letter.
                  <br />
                  <em>
                    Go one better.
                    <svg aria-hidden="true" viewBox="0 0 320 22">
                      <path
                        fill="#ff9326"
                        d="M2 16C72 -3 232 -3 309 9Q328 15 310 17Q173 6 9 22Q-3 23 2 16Z"
                      />
                    </svg>
                  </em>
                </h1>
                <p>
                  Take turns with a friend.
                  <br />
                  Score <b>1 point per letter.</b>
                </p>
                {resumeButtons}
                {Object.keys(sessionStorage)
                  .filter(
                    (key) =>
                      key.startsWith(savedPrefix) &&
                      !matches.some((m) => key === savedKey(m.code, m.seat)),
                  )
                  .map((key) => (
                    <button
                      key={key}
                      className="resumeMatch"
                      onClick={() => {
                        const { seat } = JSON.parse(
                          sessionStorage.getItem(key)!,
                        );
                        if (key === savedKey(seat.code, seat.me))
                          socket.emit("enter", seat);
                      }}
                    >
                      Resume match with{" "}
                      {JSON.parse(sessionStorage.getItem(key)!).opponent}{" "}
                      <ArrowRight />
                    </button>
                  ))}
                <button className="primary" onClick={() => go("New match")}>
                  <Plus /> New match
                </button>
                <button
                  className="primary orange"
                  onClick={() => go("Join match")}
                >
                  <Ticket /> Join match
                </button>
                <button
                  className="practiceLink"
                  onClick={() => show("Practice a turn")}
                >
                  <Gamepad2 /> Practice a turn
                </button>
              </>
            )}
          </article>
        </div>
      )}
      {modal && (
        <Modal close={() => show("")}>
          {v && !!g?.deadline && <ClockNotice v={v} />}
          <h2 className="dialogTitle">
            {modal === "History" ? (
              <History />
            ) : modal === "Settings" ? (
              <Settings />
            ) : modal === "How to play" ? (
              <BookOpen />
            ) : null}
            {modal}
          </h2>
          {modal === "Settings" ? (
            <>
              <small>
                {mode === "Live"
                  ? "Full dictionary"
                  : "Demo dictionary · Limited word list"}
              </small>
              {prefs}
              <Preferences />
              <details className="privacy">
                <summary>Privacy and saved matches</summary>
                <p>
                  This browser can resume your matches. Use separate browser
                  profiles on shared devices. The server keeps player names,
                  scores and played words until the match expires, one hour
                  after both players leave.
                </p>
                <p>
                  In AI matches, Lex sends the word and your explanation to the
                  AI provider. The game does not store explanations in match
                  backups. In player-judged matches, the challenger reads your
                  explanation.
                </p>
                <p>
                  Hindi translation may send dictionary text to a translation
                  provider. Both players see all definitions after the match.
                </p>
              </details>
              {settings}
              <button onClick={() => show("How to play")}>How to play</button>
              {v && (
                <button
                  onClick={() =>
                    g?.phase === "lobby"
                      ? leaveLobby()
                      : g?.phase === "finished"
                        ? home()
                        : show("Step away?")
                  }
                >
                  {g?.phase === "lobby"
                    ? "Leave match"
                    : g?.phase === "finished"
                      ? "Return home"
                      : "Step away"}
                </button>
              )}
            </>
          ) : modal === "Players" && v ? (
            <>
              {v.names.map((n, p) => (
                <p key={p} className="playerDetails">
                  <Animal fox={!!p} />
                  {n} {p === v.me ? "(You)" : ""} · {v.g.scores[p]} ·{" "}
                  {v.online[p] ? "Online" : "Offline"}
                </p>
              ))}
            </>
          ) : modal === "Step away?" && v ? (
            <>
              <p>
                Choose Resume match in this browser to return. Keep this tab
                open to preserve unsent moves.{" "}
                {v.g.competitive
                  ? "You forfeit if you stay offline for 90 seconds while your opponent is connected."
                  : v.g.seconds
                    ? "The turn timer keeps running. During a review, your opponent can end the match if you’re offline for 30 seconds."
                    : "Your opponent can end the match if you’re offline for 30 seconds."}
              </p>
              <button className="primary" onClick={() => show("")}>
                Keep playing
              </button>
              <button onClick={() => stepAway(v)}>Step away</button>
            </>
          ) : modal === "Practice a turn" ? (
            <div className="quickPractice">
              <p>Your friend played A. Add T to make AT.</p>
              <Practice />
              <button onClick={() => show("How to play")}>
                <BookOpen /> Full rules
              </button>
              <button className="primary" onClick={() => show("")}>
                Back to menu
              </button>
            </div>
          ) : modal === "How to play" ? (
            <Guide ai={v?.ai ?? hasLex} close={() => show("")} />
          ) : modal.startsWith("Invite") ? (
            <p>
              {title} · {link}
            </p>
          ) : (
            v &&
            g && (
              <>
                <HistoryList
                  translateWord={(word) => move("recapHindi", { word })}
                  recap={v.recap}
                  g={g}
                  names={v.names.map((name, p) => (p === v.me ? "You" : name))}
                />
              </>
            )
          )}
        </Modal>
      )}
    </main>
  );
}
type Props = {
  connected: boolean;
  v: View;
  move: (type: string, extra?: object) => void;
  show: (s: string) => void;
  modal: string;
  err: string;
  reward: boolean;
  clearError: () => void;
};
function Match({
  v,
  connected,
  move,
  show,
  modal,
  err,
  reward,
  clearError,
}: Props) {
  const { g, me, card, lang } = v,
    names = v.names.map((name, p) =>
      p !== me && name.toLowerCase() === v.names[me].toLowerCase()
        ? "Opponent"
        : name,
    ),
    { board, n, phase, active, word } = g;
  // Restore only local input for this exact seat, round and turn. No meanings are cached.
  const draftKey = [v.code, me, g.round, g.history.length].join("/");
  const [saved] = useState(() => {
    try {
      const draft = JSON.parse(sessionStorage.draft || "null");
      if (draft?.key === draftKey && Array.isArray(draft.path)) return draft;
    } catch {}
    return {};
  });
  const [i, pick] = useState<number | undefined>(saved.i),
    [l, type] = useState<string>(saved.l || ""),
    [path, select] = useState<number[]>(saved.path || []),
    [cursor, focus] = useState(saved.i ?? 0),
    [confirm, ask] = useState(""),
    [answer, write] = useState(""),
    [seen, dismiss] = useState<boolean>(!!g.seconds || !!saved.seen),
    [now, time] = useState(Date.now());
  const answerId = draftKey + "/" + word;
  const edited = useRef(false);
  const [draftFailed, setDraftFailed] = useState(false);
  useEffect(() => {
    if (!v.draftKey || phase !== "explain") return;
    let disposed = false;
    readAnswer(answerId, v.draftKey).then((value) => {
      if (!disposed && !edited.current && value) write(value);
    });
    return () => {
      disposed = true;
    };
  }, [answerId, v.draftKey, phase]);
  const [collapsed, collapse] = useState(false);
  const [zoom, magnify] = useState(() => sessionStorage.boardZoom === "on");
  const [rejected, reject] = useState("");
  const [compact, setCompact] = useState(
    matchMedia("(max-width: 840px)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(max-width: 840px)");
    const resize = () => setCompact(media.matches);
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  const drag = useRef<number | undefined>(undefined);
  const mine = me === active,
    turn = phase === "turn" || phase === "outage",
    open = !board.some(Boolean),
    ready = mine && turn && !g.readingUntil && (!card || seen),
    done = phase === "finished",
    checking = phase === "checking";
  useEffect(() => {
    if (mine && (turn || checking)) {
      sessionStorage.draft = JSON.stringify({
        key: draftKey,
        i,
        l,
        path,
        seen,
      });
    } else sessionStorage.removeItem("draft");
  }, [draftKey, mine, phase, i, l, path, seen]);
  const remaining = Math.max(
    0,
    Math.ceil((g.deadline ? g.deadline - now - v.offset : g.remaining) / 1000),
  );
  useEffect(() => {
    if (!g.deadline && !g.readingUntil && !v.forfeitAt && !v.endAvailableAt)
      return;
    time(Date.now());
    const id = setInterval(() => time(Date.now()), 250);
    return () => clearInterval(id);
  }, [g.deadline, g.readingUntil, v.forfeitAt, v.endAvailableAt]);
  useEffect(() => {
    if (ready && g.seconds && remaining === 5) feedback("warn");
  }, [remaining, ready]);
  useEffect(() => {
    if (l) feedback("letter");
  }, [l]);
  const letter = (x: number) => board[x]?.l || (x === i ? l : "");
  const spelling = path.map(letter).join("");

  const [directionHint, setDirectionHint] = useState("");
  const repeated =
    path.length >= minimum &&
    spelling.length === path.length &&
    g.used.includes(spelling);
  function trace(start: number, end: number) {
    const next = line(start, end, n);
    if (next.length > 1 && next.length !== path.length && next.every(letter))
      feedback("select", next.length);
    setDirectionHint(next.length ? "" : "Read left to right or top to bottom");
    select(next.length ? next : [end]);
  }
  const candidate = [i, l, ...path].join("/");
  useEffect(() => {
    if (
      err &&
      spelling &&
      (err.startsWith(spelling + " ") || err.startsWith("Unknown word"))
    )
      reject(candidate);
  }, [err]);
  const valid = open
    ? i !== undefined && opening.includes(l)
    : candidate !== rejected &&
      !repeated &&
      path.length >= minimum &&
      path.length === spelling.length &&
      (!l || path.includes(i!));
  function undo() {
    setDirectionHint("");
    clearError();
    pick(undefined);
    type("");
    select([]);
  }
  function tap(x: number) {
    if (!ready) return;

    setDirectionHint("");
    clearError();
    focus(x);
    if (!letter(x)) {
      pick(x);
      select([]);
      return;
    }
    if (path.length === 1 && path[0] !== x) {
      trace(path[0], x);
    } else select([x]);
  }
  function key(k: string, target = i) {
    const i = target;
    if (ready && i !== undefined && (!open || opening.includes(k))) {
      setDirectionHint("");
      clearError();
      type(k);
      if (!path.includes(i)) select([]);
    }
  }
  function submit() {
    if (valid && ready && connected) {
      feedback("submit");
      move("submit", { ...(l ? { i, l } : {}), path: open ? [i] : path });
    }
  }
  const blocked =
    modal || confirm || !!v.forfeitAt || (card && !seen) || !ready;
  useEffect(() => {
    function press(e: KeyboardEvent) {
      if (blocked || e.ctrlKey || e.metaKey || e.altKey || e.isComposing)
        return;
      const k = e.key;
      if (err && k !== "Enter") clearError();
      if (
        k === "Enter" &&
        e.target instanceof HTMLButtonElement &&
        e.target.matches(":focus-visible") &&
        !e.target.hasAttribute("data-x")
      )
        return;
      if (k.startsWith("Arrow")) {
        e.preventDefault();
        document.querySelector<HTMLElement>(".board")?.classList.add("arrows");
        const step =
          { ArrowLeft: -1, ArrowRight: 1, ArrowDown: n, ArrowUp: -n }[k] || 0;
        const next = cursor + step;
        if (
          next >= 0 &&
          next < board.length &&
          (Math.abs(step) === n ||
            Math.floor(cursor / n) === Math.floor(next / n))
        )
          document
            .querySelector<HTMLButtonElement>('[data-x="' + next + '"]')
            ?.focus();
      } else if (k === "Enter") {
        e.preventDefault();
        if (e.repeat) return;
        if (valid && (open || cursor === path.at(-1))) submit();
        else tap(cursor);
      } else if (k === "Escape" || k === "Backspace") undo();
      else if (/^[a-z]$/i.test(k)) {
        const upper = k.toUpperCase();
        if (i !== undefined) key(upper);
        else if (!board[cursor] && (!open || opening.includes(upper))) {
          setDirectionHint("");
          pick(cursor);
          key(upper, cursor);
        }
      }
    }
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });
  const last = g.history.at(-1);
  // A page reloaded against a pre-upgrade room can still finish its game.
  const winner =
    g.winner === undefined
      ? g.scores[0] === g.scores[1]
        ? null
        : Number(g.scores[1] > g.scores[0])
      : g.winner;
  const grace = v.forfeitAt
    ? Math.max(0, Math.ceil((v.forfeitAt - now - v.offset) / 1000))
    : 0;
  const result = g.abandoned
    ? "Match ended"
    : winner === null
      ? "It’s a draw!"
      : winner === me
        ? "You won!"
        : names[winner] + " wins!";
  useEffect(() => {
    if (confirm === "endIdle" && (!v.endAvailableAt || idleSeconds > 0))
      ask("");
  }, [v.endAvailableAt, confirm]);
  const idleSeconds = Math.max(
    0,
    Math.ceil((v.endAvailableAt - now - v.offset) / 1000),
  );
  const idleAction =
    !!v.endAvailableAt &&
    connected &&
    (idleSeconds ? (
      <small className="idle">You can end the match in {idleSeconds}s</small>
    ) : (
      <button className="idle" onClick={() => ask("endIdle")}>
        End without a winner
      </button>
    ));
  const pendingAI = phase === "refereeing";
  const refereePanel = pendingAI && (
    <div className="stakes checkingAI" role="status">
      {v.retrying
        ? "Lex couldn’t connect. Retrying once…"
        : "Lex is checking the explanation for " + word + "…"}
    </div>
  );
  function closeReading() {
    if (g.readingUntil) move("finishReading");
    else dismiss(true);
  }
  // Unlimited opening reviews have no deadline. Sync the visible sheet separately.
  const readingOpening = !!card && turn && !g.seconds && !seen;
  useEffect(() => {
    if (connected && turn && card && !g.seconds && readingOpening !== v.reading)
      move("openingStatus", { reading: readingOpening });
  }, [readingOpening, connected, turn, card?.word, v.reading, g.seconds]);
  const readingLeft = Math.max(
    0,
    Math.ceil((g.readingUntil - now - v.offset) / 1000),
  );
  const review = card && (!turn || !seen || !!g.readingUntil) && (
    <div
      className="review"
      role={compact ? undefined : "dialog"}
      aria-label="Private review"
    >
      {" "}
      <h2>{names[1 - me]} played</h2>
      <WordBadge word={card.word} player={1 - me} pending={!turn} />
      {idleAction}
      {!v.online[1 - me] && phase !== "explain" && (
        <small role="status">Opponent offline</small>
      )}
      {turn && g.seconds > 0 && (
        <div className="reviewClock">
          <Timer /> Timer paused · Resumes in {readingLeft}s
        </div>
      )}
      <div
        className="definitionScroll"
        key={phase}
        tabIndex={0}
        role="region"
        aria-label="Word meanings"
      >
        <div className="private">
          <LockKeyhole /> Only you can see this definition{" "}
          <Pronounce word={card.word} />
        </div>
        {!v.ai && g.answer && (
          <section className="answer">
            <small>{names[1 - me]} explained</small>
            <div>{g.answer}</div>
          </section>
        )}
        <Meaning card={card} lang={lang} />
        {connected &&
          card.requestHindi &&
          !card.loading &&
          !card.failed &&
          (phase === "decision" || turn) && (
            <button onClick={() => move("requestHindi")}>
              Translate to Hindi
            </button>
          )}
      </div>
      {!connected && (
        <div className="stakes" role="status">
          Reconnecting… You can review the word once you’re back online.
        </div>
      )}
      {connected &&
        (phase === "decision" || turn) &&
        (card.loading || card.failed) && (
          <div role="status" className="translationStatus">
            {card.loading ? (
              "Loading Hindi… English is ready."
            ) : (
              <>
                Hindi translation failed.{" "}
                <button onClick={() => move("retry")}>Retry Hindi</button>
              </>
            )}
          </div>
        )}
      {connected && phase === "decision" && (
        <div className="challengeInfo" id="challengeInfo">
          <strong>{v.ai ? "Lex judges" : "You judge"} the explanation.</strong>
          <div>
            Correct <b>Opponent +{card.word.length}</b>
            <b>You −1</b>
          </div>
          <div>
            Incorrect <b>Opponent −1</b>
            <b>You 0</b>
          </div>
        </div>
      )}
      {err && <p role="alert">{err}</p>}
      {!connected ? null : turn ? (
        <button className="primary" onClick={closeReading}>
          Your turn · Continue
        </button>
      ) : phase === "explain" ? (
        <p>
          {v.online[active]
            ? "Waiting for " + names[active] + " to explain " + card.word + "…"
            : "Opponent offline · Waiting for them to return"}
        </p>
      ) : refereePanel ? (
        refereePanel
      ) : phase === "verdict" ? (
        <>
          <button className="primary" onClick={() => move("correct")}>
            Correct
          </button>
          <button className="primary orange" onClick={() => move("incorrect")}>
            Incorrect
          </button>
        </>
      ) : (
        <div className="reviewActions">
          <button
            className="primary"
            aria-label="Accept"
            aria-describedby="acceptEffect"
            onClick={() => move("accept")}
          >
            <span>
              <Check /> Accept
            </span>
            <small id="acceptEffect">Opponent +{card.word.length}</small>
          </button>
          <button
            className="primary orange"
            aria-label="Challenge"
            aria-describedby="challengeEffect challengeInfo"
            onClick={() => move("challenge")}
          >
            <span>
              <Swords /> Challenge
            </span>
            <small id="challengeEffect">Ask them to explain</small>
          </button>
        </div>
      )}
    </div>
  );
  // A submitted word is public. Its outline never becomes the next draft.
  const [recapIndex, browse] = useState(0);
  const plays = React.useMemo(
    () =>
      done
        ? g.history
            .filter((h) => h.word)
            .sort((a, b) => b.delta[b.p] - a.delta[a.p])
        : [],
    [done, g.history],
  );
  const highlight = plays[recapIndex];
  const recapCard = v.recap?.find((c) => c.word === highlight?.word);
  const marked = done ? highlight?.path || [] : word ? g.selection : path;
  const progress =
    g.deadline && g.seconds
      ? Math.max(
          0,
          Math.min(1, (g.deadline - now - v.offset) / (g.seconds * 1000)),
        )
      : 0;
  const first = marked[0],
    end = marked.at(-1)!;
  const horizontal = end - first < n;
  const gain = last?.delta[last.p] || 0;
  return (
    <div
      className={
        "match " + (review ? "reviewing " : "") + (done ? "finished" : "")
      }
    >
      <div className="scores">
        {v.names.map((name, p) => (
          <React.Fragment key={p}>
            {p === 1 && <small>vs</small>}
            <div
              className={
                (done ? winner === p : active === p) ? "active" + p : ""
              }
            >
              <Animal fox={!!p} />
              <button
                className="playerName"
                title={v.names[p]}
                aria-label={
                  "Player details for " + name + (p === me ? " (You)" : "")
                }
                onClick={() => show("Players")}
              >
                {name.split(/(?<=[a-z])(?=[A-Z])/).map((part, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && <wbr />}
                    {part}
                  </React.Fragment>
                ))}
              </button>
              {p === me && <small className="you">You</small>}
              {!v.online[p] && (
                <i className="offline" aria-label="Offline" title="Offline" />
              )}
              <b className={"p" + p}>{g.scores[p]}</b>
              {reward && last && !!last.delta[p] && (
                <i className={"floatScore p" + p}>{sign(last.delta[p])}</i>
              )}
            </div>
          </React.Fragment>
        ))}
      </div>
      <div className="strip last" aria-live="polite">
        {done ? (
          <>
            <Crown />
            {g.history.length} {g.history.length === 1 ? "turn" : "turns"} ·{" "}
            {g.forfeited
              ? winner === me
                ? "Opponent forfeited"
                : "You forfeited"
              : g.abandoned
                ? "No winner"
                : g.passes === 2
                  ? g.history.slice(-2).every((h) => h.outcome === "pass")
                    ? "Both players passed"
                    : g.history
                        .slice(-2)
                        .map((h) =>
                          h.outcome === "timeout"
                            ? h.p === me
                              ? "You timed out"
                              : "Opponent timed out"
                            : "Pass",
                        )
                        .join(" · ")
                  : "Board full"}
          </>
        ) : v.forfeitAt ? (
          <span>Opponent offline · Forfeit in {grace}s</span>
        ) : !v.online[1 - me] ? (
          <span>
            Opponent offline ·{" "}
            {g.deadline
              ? "Timer running"
              : g.seconds
                ? "Timer paused"
                : "No timer"}
          </span>
        ) : word ? (
          <>
            <Hourglass size="1em" />
            {pendingAI
              ? "Lex is judging"
              : phase === "decision"
                ? "Word review"
                : phase === "explain"
                  ? "Challenge"
                  : "Judging the answer"}{" "}
            · {g.seconds ? "Timer paused" : "No timer"}
          </>
        ) : last?.ai ? (
          <button
            className="verdict"
            onClick={() => show("History")}
            title="View this turn in score history"
          >
            <small>Lex</small> {last.word} · {verdictLabel(last.outcome)}{" "}
            {last.delta.map((d, p) => (
              <b className={"p" + p} key={p}>
                {p === me ? "You" : "Opponent"} {d ? sign(d) : "0"}
              </b>
            ))}
            {correction(last) && (
              <span className="correction">{correction(last)}</span>
            )}
          </button>
        ) : last ? (
          <>
            <span>
              {g.passes === 1 && mine
                ? ""
                : last.p === me
                  ? "You"
                  : names[last.p]}{" "}
              {g.passes === 1 && mine
                ? last.outcome === "timeout"
                  ? "Time ran out · Passing ends the match"
                  : "Opponent passed · Passing ends the match"
                : last.outcome === "correct"
                  ? "defended"
                  : last.outcome === "incorrect"
                    ? "couldn’t defend"
                    : last.outcome === "pass"
                      ? "passed"
                      : last.outcome === "timeout"
                        ? "ran out of time"
                        : last.word
                          ? "played"
                          : last.outcome}{" "}
              <em>{last.word}</em>
            </span>
            {last.outcome === "opened" &&
              mine &&
              seen &&
              card &&
              !g.openingRead && (
                <button
                  aria-label="Opening meaning"
                  title={
                    g.seconds
                      ? "Read the opening meaning · One pause up to 15 seconds"
                      : "Read opening meaning"
                  }
                  onClick={() =>
                    g.seconds ? move("readOpening") : dismiss(false)
                  }
                >
                  <BookOpen />
                </button>
              )}

            {gain !== 0 && <b className={"p" + last.p}>{sign(gain)}</b>}
            {last.outcome === "correct" && (
              <small>{me === last.p ? "Opponent" : "You"} −1</small>
            )}
          </>
        ) : (
          "First turn · A or I"
        )}
      </div>
      <div className={"turn side" + active} aria-live="polite">
        {done ? (
          <>
            {!g.abandoned && <Trophy />}
            {result}
          </>
        ) : v.forfeitAt ? (
          "Match paused"
        ) : g.readingUntil ? (
          "Opening word · Timer paused"
        ) : checking ? (
          "Checking word…"
        ) : phase === "outage" ? (
          g.seconds ? (
            "Dictionary offline · Timer paused"
          ) : (
            "Dictionary offline"
          )
        ) : turn ? (
          <>
            <span>{mine ? "Your turn" : names[active] + "’s turn"}</span>
            <b
              role="timer"
              aria-live="off"
              className={remaining <= 5 && g.seconds ? "warn" : ""}
            >
              <Timer />
              {g.seconds
                ? (remaining <= 5 ? "Hurry! " : "") +
                  Math.floor(remaining / 60)
                    .toString()
                    .padStart(2, "0") +
                  ":" +
                  String(remaining % 60).padStart(2, "0")
                : "∞"}
              {!!g.seconds && (
                <i className="timeTrack" aria-hidden="true">
                  <i style={{ transform: "scaleX(" + progress + ")" }} />
                </i>
              )}
            </b>
          </>
        ) : pendingAI ? (
          "Lex · AI referee"
        ) : mine && phase === "explain" ? (
          "Explain your word"
        ) : mine ? (
          "Word played"
        ) : phase === "explain" ? (
          "You challenged " + word
        ) : phase === "verdict" ? (
          "Judge the explanation"
        ) : (
          "Review the word"
        )}
      </div>
      <div
        hidden={done && collapsed && compact}
        className={
          "board" + (zoom && ready ? " zoom" : "") + (err ? " invalid" : "")
        }
        style={
          {
            gridTemplateColumns: "repeat(" + n + ",1fr)",
            gridTemplateRows: "repeat(" + n + ",1fr)",
            "--glyph": 63 / n + "cqw",
          } as React.CSSProperties
        }
        onPointerDown={(e) => {
          if (!ready) return;
          const x = Number((e.target as HTMLElement).dataset.x);
          if (!Number.isInteger(x)) return;
          e.currentTarget.classList.remove("arrows");
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = x;
          tap(x);
        }}
        onPointerMove={(e) => {
          const a = drag.current;
          if (a === undefined || !letter(a) || !ready) return;
          const x = Number(
            (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement)
              ?.dataset.x,
          );
          if (Number.isInteger(x) && x !== a) trace(a, x);
        }}
        onPointerUp={(e) => {
          const a = drag.current;
          const x = Number(
            (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement)
              ?.dataset.x,
          );
          if (
            ready &&
            a !== undefined &&
            letter(a) &&
            Number.isInteger(x) &&
            x !== a
          )
            trace(a, x);
          drag.current = undefined;
        }}
        onPointerCancel={() => (drag.current = undefined)}
      >
        {board.map((tile, x) => (
          <button
            key={x}
            aria-label={
              "Row " +
              (1 + Math.floor(x / n)) +
              " column " +
              (1 + (x % n)) +
              " " +
              (tile
                ? tile.l + (tile.p === me ? ", yours" : ", opponent’s")
                : i === x
                  ? (l || "empty") + ", draft"
                  : "empty")
            }
            aria-pressed={marked.includes(x)}
            tabIndex={cursor === x ? 0 : -1}
            onFocus={() => focus(x)}
            data-x={x}
            disabled={!ready}
            onClick={(e) => {
              if (e.detail === 0) tap(x);
            }}
            className={[
              open &&
              ready &&
              i === undefined &&
              x === Math.floor((n - 1) / 2) * (n + 1)
                ? "suggested"
                : "",
              letter(x) ? "p" + (tile?.p ?? me) : "",
              !tile && i === x ? "draft" : "",
              marked.includes(x) ? "selected" : "",
              !done &&
              !word &&
              !path.length &&
              i === undefined &&
              last?.tile?.i === x
                ? "latest"
                : "",
              cursor === x && ready ? "cursor" : "",
            ].join(" ")}
          >
            {letter(x) && <span key={letter(x)}>{letter(x)}</span>}
          </button>
        ))}
        {!!marked.length && (
          <div
            className="selection"
            style={{
              gridColumn:
                (first % n) + 1 + " / span " + (horizontal ? marked.length : 1),
              gridRow:
                Math.floor(first / n) +
                1 +
                " / span " +
                (horizontal ? 1 : marked.length),
            }}
          />
        )}
        {reward && done && winner === me && <Celebration victory />}
        {reward && !done && last?.p === me && gain > 0 && <Celebration />}
      </div>
      <article className="controls">
        {!review && idleAction}
        {err && !review && (
          <div role="alert" onClick={clearError}>
            {err} <X />
          </div>
        )}
        {review ? (
          compact ? null : (
            review
          )
        ) : done ? (
          <>
            <Summary g={g} />
            <div className="finalScore">
              <b className="p0">{g.scores[0]}</b>
              <span>–</span>
              <b className="p1">{g.scores[1]}</b>
            </div>
            <button
              className="primary"
              disabled={!connected || g.votes[me] || !v.online[1 - me]}
              onClick={() => move("rematch")}
            >
              <RotateCcw />
              {!v.online[1 - me]
                ? "Opponent offline"
                : g.votes[me]
                  ? "Waiting for rematch…"
                  : g.votes[1 - me]
                    ? "Accept rematch"
                    : "Rematch"}
            </button>
            <div className="resultLinks">
              <button
                className="toggleBoard"
                onClick={() => collapse(!collapsed)}
              >
                {collapsed ? "Show board" : "Hide board"}
              </button>
              <button onClick={() => show("History")}>
                <History /> Score history
              </button>
              <button onClick={home}>
                <House /> Return home
              </button>
            </div>
            {highlight ? (
              <>
                <div className="recapNav">
                  <button
                    aria-label="Previous word"
                    disabled={plays.length < 2}
                    onClick={() =>
                      browse((recapIndex + plays.length - 1) % plays.length)
                    }
                  >
                    <ChevronLeft />
                  </button>
                  <div aria-live="polite">
                    <small>
                      {recapIndex === 0 && highlight.delta[highlight.p] > 0
                        ? "Top word"
                        : "Word review"}{" "}
                      · {recapIndex + 1} of {plays.length}
                    </small>
                    <strong>
                      {highlight.word}{" "}
                      <b className={"p" + highlight.p}>
                        {sign(highlight.delta[highlight.p])}
                      </b>
                    </strong>
                  </div>
                  <button
                    aria-label="Next word"
                    disabled={plays.length < 2}
                    onClick={() => browse((recapIndex + 1) % plays.length)}
                  >
                    <ChevronRight />
                  </button>
                </div>
                <div
                  className="recap"
                  key={highlight.word}
                  tabIndex={0}
                  aria-label="Word and score"
                >
                  <div className="recapPlayer">
                    <Animal fox={!!highlight.p} />
                    <span>
                      {highlight.p === me ? "You" : names[highlight.p]} ·{" "}
                      {describePlay(highlight.outcome)}
                      {highlight.ai &&
                        " · Lex · " + verdictLabel(highlight.outcome)}
                    </span>
                    <Pronounce word={highlight.word} />
                  </div>
                  <div className="recapScore">
                    {highlight.delta[highlight.p] > 0
                      ? "Scored"
                      : "Did not score"}{" "}
                    · You {sign(highlight.delta[me])} · Opponent{" "}
                    {sign(highlight.delta[1 - me])}
                  </div>
                  {correction(highlight) && (
                    <p className="correction">{correction(highlight)}</p>
                  )}
                  {recapCard && (
                    <Meaning
                      card={recapCard}
                      lang={lang}
                      translateWord={(word) => move("recapHindi", { word })}
                    />
                  )}
                </div>
              </>
            ) : (
              <p>Neither player claimed a word.</p>
            )}
          </>
        ) : ready || (checking && mine) ? (
          <>
            <div
              aria-live="polite"
              className={"hint" + (valid ? " preview" : "")}
            >
              {valid ? (
                <>
                  {open ? l : spelling}{" "}
                  <b className={"p" + me}>+{open ? 1 : path.length}</b>
                </>
              ) : open ? (
                i === undefined ? (
                  "Tap a square · Open with A or I"
                ) : (
                  "Choose A or I for your first point"
                )
              ) : directionHint ? (
                directionHint
              ) : candidate === rejected ? (
                "Change the letter or select another word"
              ) : repeated ? (
                spelling + " already used"
              ) : i !== undefined && !l ? (
                <span key="choose" className="stepHint">
                  Choose one letter
                </span>
              ) : path.length > 1 ? (
                spelling.length !== path.length ? (
                  "Select letters without gaps"
                ) : (
                  "Include your new letter"
                )
              ) : path.length === 1 ? (
                "Tap the last letter to finish"
              ) : (
                <span key={l ? "swipe" : "tap"} className="stepHint">
                  {l ? (
                    <>
                      <span>Swipe to claim</span>
                      <MoveRight />
                      <MoveDown />
                    </>
                  ) : (
                    "Tap to add a letter"
                  )}
                </span>
              )}
              {(i !== undefined || path.length > 0) && (
                <button aria-label="Undo" onClick={undo}>
                  <Undo2 />
                </button>
              )}
            </div>
            <div className={open ? "keys opening" : "keys"}>
              {(open
                ? [opening.join("")]
                : ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"]
              ).map((row) => (
                <div key={row}>
                  {[...row].map((k) => (
                    <button
                      disabled={i === undefined || !ready}
                      key={k}
                      onClick={() => key(k)}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <button
              className="primary"
              disabled={!valid || !ready || !connected}
              onClick={submit}
            >
              {checking
                ? "Checking…"
                : phase === "outage"
                  ? "Retry word"
                  : "Play word"}{" "}
              <Sparkles
                color={valid ? "gold" : "currentColor"}
                fill={valid ? "gold" : "currentColor"}
              />
            </button>
            <div className="row">
              {n === 10 && (
                <button
                  aria-pressed={zoom}
                  onClick={() => {
                    sessionStorage.boardZoom = zoom ? "off" : "on";
                    magnify(!zoom);
                  }}
                >
                  {zoom ? (
                    <>
                      <ZoomOut /> Fit
                    </>
                  ) : (
                    <>
                      <ZoomIn /> Zoom
                    </>
                  )}
                </button>
              )}
              {phase === "outage" && (
                <button onClick={() => move("resume")}>Return to board</button>
              )}
              {!open && phase !== "outage" && (
                <button
                  disabled={!l || !ready || !connected}
                  onClick={() => ask("place")}
                >
                  Place letter (0)
                </button>
              )}
              <button
                disabled={!ready || !connected}
                onClick={() => ask("pass")}
              >
                Pass turn <ArrowRight />
              </button>
            </div>
          </>
        ) : word ? (
          <>
            <WordBadge word={word} player={active} pending />
            {mine && phase === "explain" ? (
              <>
                <label>
                  Explain one meaning of {word} in your own words.
                  {v.ai && (
                    <small className="stakes">
                      Use English, Hindi or Hinglish. A synonym is enough. Lex
                      sends the word and your explanation to{" "}
                      {v.aiProvider || "the AI provider"}. Leave out personal
                      details.
                    </small>
                  )}
                  <span className="stakes">
                    Correct · You +{word.length}, opponent −1
                    <br />
                    Incorrect · You −1, opponent 0
                    {v.ai && (
                      <>
                        <br />
                        No ruling · Scores unchanged
                      </>
                    )}
                  </span>
                  <small className="stakes">
                    {draftFailed
                      ? "Keep this tab open. The draft could not be saved on this device."
                      : "Unsent drafts stay on this device for up to one hour."}
                  </small>
                  <textarea
                    autoFocus
                    maxLength={500}
                    value={answer}
                    onChange={(e) => {
                      if (err) clearError();
                      const text = e.target.value;
                      edited.current = true;
                      write(text);
                      if (v.draftKey)
                        saveAnswer(answerId, v.draftKey, text).catch(() =>
                          setDraftFailed(true),
                        );
                    }}
                  />
                </label>
                <button
                  className="primary"
                  disabled={!answer.trim() || !connected}
                  onClick={() => move("explain", { answer })}
                >
                  Send explanation
                </button>
              </>
            ) : refereePanel ? (
              refereePanel
            ) : (
              <p className="waiting">
                <Hourglass />{" "}
                {v.online[1 - me]
                  ? phase === "explain"
                    ? "Waiting for " +
                      names[active] +
                      " to explain " +
                      word +
                      "…"
                    : phase === "verdict"
                      ? names[1 - me] + " is judging your explanation…"
                      : names[1 - me] + " is reviewing " + word + "…"
                  : "Opponent offline · Waiting for them to return"}
              </p>
            )}
          </>
        ) : (
          <>
            <div className="thinking">
              <Animal fox={!!active} />
              {v.online[active] && (
                <div aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
              )}
            </div>
            <p>
              {names[active]}{" "}
              {!v.online[active]
                ? "is offline"
                : v.reading
                  ? "is reviewing the opening word…"
                  : checking
                    ? "is checking a word…"
                    : phase === "outage"
                      ? "is waiting for the dictionary…"
                      : "is choosing a move…"}
            </p>
          </>
        )}
      </article>
      {v.forfeitAt && !modal && (
        <Modal>
          <h2>Opponent disconnected</h2>
          <p>
            Play is paused. If your opponent stays offline for another {grace}s,
            you win by forfeit.
          </p>
          <button onClick={() => show("Settings")}>Settings</button>
        </Modal>
      )}
      {!v.forfeitAt && confirm && (
        <Modal close={() => ask("")}>
          {!!g.deadline && <ClockNotice v={v} />}
          <h2>
            {confirm === "endIdle"
              ? "End this match?"
              : confirm === "place"
                ? "Place " + l + " for 0 points?"
                : "Pass your turn?"}
          </h2>
          <p>
            {confirm === "endIdle"
              ? "The match ends without a winner. Unfinished moves won’t count."
              : confirm === "place"
                ? "The letter stays on the board. You score 0 points and your turn ends."
                : g.passes
                  ? last?.outcome === "timeout"
                    ? "Your opponent ran out of time. Passing now ends the match."
                    : "Your opponent passed. Passing now ends the match."
                  : "You score 0 points. If your opponent also passes or runs out of time, the match ends."}
          </p>
          <button
            className="primary orange"
            disabled={!connected}
            onClick={() => {
              move(confirm, confirm === "place" ? { i, l } : {});
              ask("");
            }}
          >
            {confirm === "endIdle"
              ? "End match"
              : confirm === "place"
                ? "Place letter"
                : "Pass"}
          </button>
          <button onClick={() => ask("")}>Cancel</button>
        </Modal>
      )}
      {review && compact && !modal && !confirm && !v.forfeitAt && (
        <Modal close={turn ? closeReading : undefined}>{review}</Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
