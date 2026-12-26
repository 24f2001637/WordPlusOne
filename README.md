# Word+1

**Add a letter. Claim a word. Outscore your opponent.**

Word+1 is a fast, head-to-head two-player word game built for the web. Both players share a single board, take turns extending sequences one letter at a time, and challenge each other's definitions in real time.

![Word+1 gameplay showing the shared board, scores, and turn timer](docs/gameplay.png)

## Features

- **Real-time 1v1 matches** — Create a room, share a link or 6-character code, and play with synced board state and turn timers over Socket.IO.
- **Full English dictionary** — Backed by Princeton WordNet 3.1 with lemma and part-of-speech filtering.
- **Bilingual definitions** — Supports English and Hindi definitions (via self-hosted LibreTranslate or a reviewer-requested Gemini translation, cached for one hour). English review actions stay available during translation. Matching bilingual entries are served locally.
- **Private challenges & scoring** — During play, only the opponent receives the dictionary definition. After the match both players can browse every submitted word, its meanings, score changes and challenge outcome in History or the final recap. Accept awards the word length without contacting Lex.
- **Lex, the AI referee** — When enabled, Lex checks the submitted answer privately. A correct answer shows just the verdict and score changes. An incorrect answer also shows the reason. No second AI request is made to explain a verdict.
- **Reconnect & mobile support** — Refreshing or briefly dropping a connection preserves your seat, board state, and draft. Supports touch drag, tap-to-select, and full keyboard controls.

## How to Play

Create a match and share the invite link with a friend. The default is a 5 × 5 board with 60 seconds per turn. You can also choose a 7 × 7 or 10 × 10 board, a 30-second timer or unlimited turns.

1. **Open** with **A** or **I** for 1 point.
2. **Build** on subsequent turns by adding one new letter to the board, or claiming an unused word already on the board.
3. **Select** both endpoints, even for a two-letter word, by tapping or swiping over the exact letters you want to score (right or down). Choose **Play word** to submit the selection. Each letter is worth **1 point**. Choose **Place letter (0)** to add only the letter, or **Pass turn** to leave the board unchanged.
   - *Example:* `A` → `AN` (2) → `CAN` (3) → `SCAN` (4).
4. **Challenge or accept** — If challenged, explain one established meaning. Lex accepts synonyms, translations and examples that make the meaning clear in English, Hindi or Hinglish. Repeating the word or naming a related object is insufficient. Blank entries and detected instructions to Lex must be edited before judging.
   - A correct explanation earns **1 point per letter**. The challenger loses **1 point**.
   - An incorrect explanation costs the player who played the word **1 point**. The challenger scores **0**.
   - In AI matches, Lex scores the explanation automatically. If the service is unavailable or the verdict is uncertain, the tile stays, the word is used, and the next turn starts with no score change. With AI disabled, the challenger judges the answer.
5. **End game** — Two consecutive passes or a full board end the match. Rematches alternate who goes first.

In timed games the opening definition is optional. Select the book beside the opening move for a single reading pause of up to 15 seconds. Closing the sheet resumes the remaining turn time immediately. Reloading cannot renew this pause. A timeout counts as a pass.

After closing a tab, reopen the game in the same browser profile and choose **Resume match**. You can also use your original name and match code in that profile. Keep the original tab for unplayed tiles. Unsent challenge explanations are encrypted locally for up to one hour and recoverable in the same browser profile with access to the defending seat. Recovery requires browser storage and HTTPS or localhost. For a completed match choose **View results**. Classic timers continue while disconnected.

Choose **Competitive** during setup to pause play on disconnect. If only one player stays connected for 90 consecutive seconds, that player wins by forfeit regardless of the score. If both leave, the countdown stops. When one returns, a new 90-second window starts. A reconnect before the deadline restores the remaining turn time. Classic remains the default.

The server issues an HTTP-only cookie with a 24-hour lifetime refreshed on page load. Use HTTPS outside localhost. The cookie identifies the browser profile, so use separate profiles on shared devices. The server still enforces one active connection per seat. A nickname and code alone cannot recover a disconnected player. Clearing cookies or closing a private browsing session can remove recovery access. Rooms expire after an hour with both players disconnected. Restarting on the same database restores the board, scores, current turn, reviews, definitions and rematches. Timers exclude service downtime based on a five-second heartbeat. An interrupted dictionary check returns the player to their turn. An interrupted referee decision requires the player to submit their explanation again. During a review, the waiting player can end the match without a winner after 90 seconds without a decision. In Classic, if the other player disconnects while the clock is paused or unlimited, the option becomes available after 30 seconds offline. Ending this way discards the pending move and preserves completed turns.

## AI usage

Lex evaluates the word and the player’s explanation using the AI model’s knowledge of English. The referee receives no dictionary entries or translations. The dictionary validates plays and provides the opponent’s private word review. A server process can reuse up to 512 previous AI decisions for identical word and answer pairs. It stores a digest and verdict. Lex normally makes one request per new explanation and retries a temporary failure once. Credential and budget failures skip the retry. Timeouts and uncertain results do not award points.

Built-in Hindi definitions and configured LibreTranslate translations load automatically. When only Gemini is available, the reviewer can request Hindi for the current word. All missing meanings are translated together. Finishing a match makes no translation requests. Either player in a bilingual match can request Hindi in the recap or history. Successful translations are shared across both views and players.

## Architecture

| Layer | Tech |
| --- | --- |
| Frontend | React 19, TypeScript, Vite |
| Server | Node.js 24+, Express 5, Socket.IO |
| Dictionary | Princeton WordNet 3.1 (`wordnet-db`), `wink-lemmatizer`, `wink-lexicon` |
| AI Referee & Translation | Google Gemini API (default), OpenAI API, or LibreTranslate |

```
src/
├── client/   # Board UI, controls, modals, styles
├── server/   # Socket.IO match server, dictionary lookup, AI referee
└── shared/   # Shared board & scoring rules
```

## Local test build

Run `npm run qa:preview` with Node 24.19 or newer after `npm ci`. Open [the local game](http://127.0.0.1:3100) in a normal window and a separate private window. Use two different names. Send the second window the invite link. Both windows must run on the same computer. This command builds the app, loads the full English dictionary, uses built-in Hindi entries and player-judged challenges, and disables external translation and AI credentials. Stop it with Ctrl+C. To test a process restart, run the same command again. The preview uses its own `.data/preview.sqlite` file.

Run `npm run qa:all` to check types, run unit and multiplayer simulations, build the production bundle and run the browser, recovery, countdown and load suites. The browser suites need Chrome. The [QA report](QA_REPORT.md) records results and remaining release checks. The [100-answer referee set](docs/LEX_CASES.md) is for a separate live evaluation and is never automatically sent to a provider.

## Deployment

Word+1 runs as a single always-on Node.js process with WebSocket support (`/socket.io/`) and a `/healthz` health check endpoint. Run only one instance per database. SQLite stores match snapshots and request timestamps. Keep the database directory private and writable, outside web assets. Do not commit or serve its files. The health endpoint returns HTTP 503 after a snapshot write failure. Check disk permissions and capacity before restarting.

### Deploy on Render

This repository includes a [`render.yaml`](render.yaml) blueprint configured for Render's free tier:

1. Connect this repository in **Render → New → Blueprint**.
2. Enter your `GEMINI_API_KEY` when prompted.
3. Apply to build and launch with HTTPS and WebSockets enabled.

> **Storage requirement.** The current blueprint does not attach persistent storage. A new instance with an empty filesystem loses matches and request counters. Before a public release, provision a durable location for MATCH_DB and verify recovery on the actual host.

### Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | — | Set to `production` when hosted |
| `PORT` | `3000` | Server port (provided automatically by hosts) |
| `VITE_TITLE` | `Word+1` | Optional custom page title (build-time, public) |
| `DICTIONARY` | `demo` | `live` for full WordNet dictionary, `demo` for sample set |
| `AI_REFEREE` | `off` | Set to `on` to enable automatic judging by Lex |
| `AI_PROVIDER` | Auto | `gemini` or `openai` |
| `GEMINI_API_KEY` | — | Server-side key for Gemini referee and Hindi translation fallback |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model ID |
| `OPENAI_API_KEY` | — | Server-side key if using `AI_PROVIDER=openai` |
| `OPENAI_MODEL` | `gpt-4.1-mini` | OpenAI model ID |
| `AI_DAILY_LIMIT` | `100` | Shared rolling 24-hour limit for referee and Gemini translation requests, plus 10 per minute. Failed calls count. |
| `MATCH_DB` | `.data/wordplusone.sqlite` | SQLite database used by npm start |
| `MAX_MATCHES` | `500` | Maximum retained rooms, including lobbies and completed matches |
| `TRANSLATE_URL` | — | Optional self-hosted LibreTranslate `/translate` endpoint |
| `TRANSLATE_KEY` | — | Optional API key for LibreTranslate |

## License

Dictionary data is sourced from Princeton WordNet 3.1 and subject to [`docs/WORDNET-LICENSE.txt`](docs/WORDNET-LICENSE.txt).
