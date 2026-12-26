export const languages: Record<string, string> = { en: "English", hi: "हिन्दी" };
export const opening = ["A", "I"],
  minimum = 2;
export type Tile = { i: number; l: string; p: number };
export type Move = {
  type: string;
  i?: number;
  l?: string;
  path?: number[];
  answer?: string;
};
export type Sense = {
  pos: string;
  en: string;
  example?: string;
  sound?: string;
  local?: string;
};
export function fresh(
  n: number,
  seconds: number,
  starter: number,
  now: number,
  round = 1,
  competitive = false,
) {
  ensure(
    [5, 7, 10].includes(n) &&
      [0, 30, 60].includes(seconds) &&
      (starter === 0 || starter === 1),
    "Invalid match settings",
  );
  return {
    round,
    competitive,
    forfeited: false,
    abandoned: false,
    readingUntil: 0,
    openingRead: false,
    winner: null as number | null,
    pendingTile: null as Tile | null,
    selection: [] as number[],
    n,
    seconds,
    starter,
    active: starter,
    board: Array<Tile | null>(n * n).fill(null),
    scores: [0, 0],
    passes: 0,
    used: [] as string[],
    phase: "turn",
    deadline: seconds ? now + seconds * 1000 : 0,
    remaining: 0,
    history: [] as {
      p: number;
      word: string;
      outcome: string;
      ai?: boolean;
      reason?:
        | "repeated"
        | "too_general"
        | "wrong_meaning"
        | "example_only"
        | "related";
      path: number[];
      tile: Tile | null;
      delta: number[];
    }[],
    word: "",
    answer: "",
    votes: [false, false],
  };
}
export type Game = ReturnType<typeof fresh>;
export function ensure(
  ok: unknown,
  message = "This move is not allowed at this stage of the turn.",
): asserts ok {
  if (!ok) throw Error(message);
}
export function line(a: number, b: number, n: number) {
  if (
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    a < 0 ||
    b < a ||
    b >= n * n
  )
    return [];
  const x = a,
    y = b;
  const step = Math.floor(x / n) === Math.floor(y / n) ? 1 : n;
  if ((y - x) % step) return [];
  return Array.from({ length: (y - x) / step + 1 }, (_, j) => x + j * step);
}
export function derive(g: Game, m: Move) {
  ensure(g.phase === "turn" || g.phase === "outage");
  ensure(
    (m.i === undefined) === (m.l === undefined),
    "A letter needs one square",
  );
  const { board, n, active: p } = g;
  const cell = (x: number) => Number.isInteger(x) && x >= 0 && x < board.length;
  const tile = m.i === undefined ? null : { i: m.i, l: m.l!, p };
  if (tile)
    ensure(
      cell(tile.i) &&
        !board[tile.i] &&
        typeof tile.l === "string" &&
        /^[A-Z]$/.test(tile.l),
      "Choose an empty square and one letter",
    );
  if (!board.some(Boolean)) {
    ensure(
      m.type === "submit" && tile && opening.includes(tile.l),
      "Open with A or I",
    );
    ensure(
      m.path === undefined ||
        (Array.isArray(m.path) &&
          (m.path.length === 0 ||
            (m.path.length === 1 && m.path[0] === tile.i))),
      "Select only the opening letter",
    );
    return { tile, word: tile.l, path: [tile.i] };
  }
  if (m.type === "place") {
    ensure(tile && m.path === undefined);
    return { tile, word: "", path: [] };
  }
  const path = m.path;
  ensure(
    m.type === "submit" &&
      Array.isArray(path) &&
      path.length >= minimum &&
      path.length <= n &&
      path.every(cell),
    "Select a word",
  );
  const expected = line(path[0], path.at(-1)!, n);
  ensure(
    expected.length === path.length &&
      expected.every((x, j) => path[j] === x) &&
      (!tile || path.includes(tile.i)),
    "Select right or down and include your new letter",
  );
  const word = path.map((i) => (i === tile?.i ? tile.l : board[i]?.l)).join("");
  ensure(word.length === path.length, "No gaps allowed");
  ensure(!g.used.includes(word), "This word has already been played.");
  return { tile, word, path: [...path] };
}
export function settle(state: Game, outcome: string, now: number) {
  const g = structuredClone(state),
    p = g.active,
    q = 1 - p,
    delta = [0, 0];
  delta[p] =
    outcome === "incorrect"
      ? -1
      : ["unavailable", "uncertain"].includes(outcome)
        ? 0
        : g.word.length;
  if (outcome === "correct") delta[q] = -1;
  g.scores = g.scores.map((s, i) => s + delta[i]);
  g.history.push({
    p,
    word: g.word,
    outcome,
    delta,
    path: g.selection,
    tile: g.pendingTile,
  });
  g.selection = [];
  g.pendingTile = null;
  g.passes = ["pass", "timeout"].includes(outcome) ? g.passes + 1 : 0;
  g.active = q;
  g.word = "";
  g.answer = "";
  g.remaining = 0;
  g.phase = g.passes === 2 || g.board.every(Boolean) ? "finished" : "turn";
  if (g.phase === "finished" && g.scores[0] !== g.scores[1])
    g.winner = g.scores[0] > g.scores[1] ? 0 : 1;
  g.deadline = g.phase === "turn" && g.seconds ? now + 1000 * g.seconds : 0;
  return g;
}
export function commit(
  state: Game,
  { tile, word, path }: ReturnType<typeof derive>,
  now: number,
) {
  const g = structuredClone(state);
  ensure(g.phase === "turn" || g.phase === "outage");
  if (tile) {
    ensure(
      tile.p === g.active &&
        !g.board[tile.i] &&
        Number.isInteger(tile.i) &&
        tile.i >= 0 &&
        tile.i < g.board.length,
    );
    g.board[tile.i] = { ...tile };
    g.pendingTile = { ...tile };
  }
  g.selection = [...path];
  ensure(!g.used.includes(word), "This word has already been played.");
  if (!word) return settle(g, "placed " + tile!.l, now);
  g.word = word;
  g.used.push(word);
  g.deadline = 0;
  if (word.length === 1) return settle(g, "opened", now);
  g.remaining = 0;
  g.phase = "decision";
  return g;
}
export function review(g: Game, p: number, m: Move, now: number) {
  ensure(
    p === (g.phase === "explain" ? g.active : 1 - g.active),
    "Wait for your opponent to respond.",
  );
  if (g.phase === "decision") {
    if (m.type === "accept") return settle(g, "accepted", now);
    ensure(m.type === "challenge");
    return { ...g, phase: "explain" };
  }
  if (g.phase === "explain") {
    ensure(
      m.type === "explain" &&
        typeof m.answer === "string" &&
        m.answer.trim() &&
        m.answer.length <= 500,
      "Enter an explanation",
    );
    return { ...g, phase: "verdict", answer: m.answer.trim() };
  }
  ensure(g.phase === "verdict" && ["correct", "incorrect"].includes(m.type));
  return settle(g, m.type, now);
}
