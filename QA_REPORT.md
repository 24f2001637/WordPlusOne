# Word+1 QA report

Reconstructed from earlier findings and local checks because the previous report was absent from this checkout. The original three-match report describes the deployed version. Verification below refers to local code. No deployment was performed.

| Issue and severity | Reproduction | Expected | Observed before fix | Change | Verification |
| --- | --- | --- | --- | --- | --- |
| 1 High | Delay Hindi for AN and fail CAN translation | English review remains playable | Both choices waited for Hindi | Load Hindi separately and support retry | Chrome delay, outage, retry and socket tests passed |
| 2 High | Read A or I on a timed turn, then refresh | Reading should pause once | The next turn lost time | Limit the opening pause to 15 seconds and preserve remaining time | Timed browser and both letter regressions passed |
| 3 High | Challenge CAN and compare both views | Same referee and score changes | Labels and feedback differed | Shared Lex verdict and score changes | Both simulated outcomes passed |
| 4 Medium | Place N beside A | Only chosen letters form a word | AN selected automatically | Require endpoints for every multi-letter word | Browser test passed |
| 5 Medium | Try CATS, RAN, a duplicate and an unknown word | Explain what to change | Generic errors hid the cause | Show the cause and base form when known | Automated tests and CANS browser case passed |
| 6 Medium | Use 16-character player names | Full names accessible | Early truncation | Wrap desktop names and offer player details | Chrome desktop and mobile passed |
| 7 Medium | Disconnect while reviewing | Identify disconnection and timer state | Small indicator was easy to miss | Explicit statuses | Offline and return passed |
| 8 High | Copy a tab, change preferences and reconnect | Preserve each seat and compatible version | Shared settings and old clients could cause confusion | Separate seat state and check frontend versions | Tab, reconnect and stale bundle checks passed |
| 9 Medium | Finish after a challenge | Separate submitted and scoring words | Totals obscured failed defenses | Show outcome totals and turn history | Both Lex outcomes passed |
| 10 Medium | Learn to play a first turn | Guided practice without a second player | Rules relied on prose | Interactive AT and ART examples | Touch walkthrough passed |
| 11 Medium | Play a 10×10 board on a short phone and use the keyboard on desktop | Board and actions reachable | Dense controls and small cells | Zoom, responsive layout and keyboard navigation | Chrome keyboard and emulated phone checks passed |
| 12 High | Inspect live reviews and final recaps | Keep live reviews private, share all entries after completion | Previous requirement limited the recap to the opponent’s words | Superseded for finished games in round two, issue 27 | Live privacy and complete recap checks passed |
| 13 High | Inspect live state and history during Lex review | Keep the answer private | Answer exposed during review | Hide submitted text and show reasons only on errors | Simulated verdicts and reconnect passed |
| 14 Medium | Submit identical explanations and request multiple Hindi meanings | Avoid redundant AI calls | Repeated requests | Cache verdicts and batch optional translations | Request count tests passed |
| 15 High | Submit exact definition or Hindi equivalent | AI judges independently | Dictionary matches bypassed AI | Send only word and explanation | Simulated provider payload tests passed |
| 16 High | Send invisible text or instructions to Lex | Allow editing before evaluation | Invalid input could settle as uncertain | Check input before judging | Input validation and browser resubmission passed |
| 17 Medium | Give only an association or unclear example | Explain missing meaning | Generic reason | Separate verdict categories | Simulated reasons and penalties passed |
| 18 Medium | Delay Hindi with long player names | Keep status and actions visible | Status clipped in definitions | Separate status and score rows | Chrome review screenshots checked |
| 19 Medium | Find practice on home screen | Direct access | Practice hidden in rules | Practice a turn shortcut | Touch walkthrough passed |
| 20 Low | Start on empty board and select a letter | Distinguish active controls | Key states looked similar | Opening suggestion, key contrast and swipe arrows | Keyboard and touch matches passed |
| 21 Low | End with two passes | Plain ending and clear totals | Pass + Pass and inline statistics | Both players passed and four labeled totals | Chrome results checked |
| 22 Medium | Select a word with a new letter, select an existing word, then place a letter for zero | Use one submission label and explain the zero-point alternative | The primary button switched between Play word and Claim word. The secondary action used Place only and Place tile | Standardized Play word, Place letter (0) and Pass turn in controls, practice and rules | Chrome keyboard and touch tests passed for all three actions, including the 320px phone layout. |
| 23 Medium | Open Settings in the lobby and during play. Trigger a dictionary outage | Tell players which actions preserve the match and how to recover | Leave match described a temporary absence. Resume timer appeared even without a timer | Use Step away for a resumable match, explain same-tab recovery and provide Retry word and Return to board | Browser tests passed for lobby exit, in-match return with draft and timed dictionary retry. Untimed outage label checked in code. |
| 24 Low | Compare challenge instructions, verdicts, score history and timeout messages | Name each player consistently and explain point changes | Rival and Opponent were mixed, and the rules omitted explicit score changes for each outcome | Use Opponent throughout, explain correct, incorrect and no ruling outcomes, and clarify pass and timeout consequences | Both simulated Lex outcomes, manual review and real 30-second countdown passed. |

## Round two

Local reproduction used the pre-change production build from f7ed03e and two independent Chrome contexts. The supplied two matches and 30 turns are external evidence. These are separate local runs. The baseline included a 5×5 timed game, a deliberately misclassified answer from a simulated referee, a rejected CATS move after CAT and two passes. No production data or paid APIs were used.

| Issue and severity | Reproduction | Expected | Actual before fix | Root cause and change | Verification |
| --- | --- | --- | --- | --- | --- |
| 25 Critical · Lost session | Close a tab, reopen the invite and enter the same nickname | Restore the original seat only for its owner | Match full | Session storage died with the tab. An HTTP-only same-site browser credential now authenticates a disconnected seat. The live socket lock and server-owned game remain in place | Browser test restored a pending challenge, results and timed rematch. Fresh profile and forged seat rejected |
| 26 High · False explanation | Challenge AT and submit An elephant is a large mammal. Simulate example_only | Reject without claiming AT was present | The sentence used AT | Model label mapped directly to a factual statement. Check whole tokens before selecting a reason. Treat unrelated sentences as incorrect in the rubric | Simulated wrong label corrected in browser. Tested CAT substring, positive, ambiguous and Hinglish fixtures. Live model accuracy unknown |
| 27 High · Own vocabulary missing | Finish A, AT, CAT and inspect both views | Every committed word with definition, score and outcome | CAT author saw zero meanings | Removed the finished-only author filter. History offers expandable definitions. Recap uses available translations without new provider requests | CAT author received nine WordNet entries. Both clients saw all cards including failed defenses. No live answer disclosure |
| 28 Medium · Invalid hints | Play CAT then attempt CATS with a new S. Try RAN with no U | Explain rejection without disclosing or recommending a move | CAT and RUN suggested unconditionally | Lemmatizer supplied an unchecked candidate. Removed specific candidate suggestions in play. Rule-level feedback avoids every illegal or used suggestion without scanning the board for moves | Browser and server regression checks passed |
| 29 Medium · Nickname | Save a 19-character name, reload, create game. Try whitespace and invalid language | Show a 16-character limit and identify the field | Typing had a native limit. Stored names bypassed it and triggered a combined language error | Bound initial and edited input, added counter and separate server messages | Stored and typed names, whitespace and language cases passed |
| 30 Medium · Opening status | Read A with a timer and I in unlimited play | Other player sees opening review only while reading | Other player saw choosing a move | Use the existing timed pause and synchronize the unlimited sheet state separately from turn revisions | Both browser cases passed including return to active play |
| 31 Medium · Shared profile | Step away and inspect return paths for two seats from one profile | Draft attaches only to the original seat | Old draft key could refer to either seat in a room | Check seat before restoring the tab draft and distinguish duplicate names with player numbers | Code inspection and same-tab step-away regression. Separate profiles remain necessary for mutually private players |
| 32 Low · Narrow history | Expand AT on a 360px screen | Read meaning without horizontal scrolling | Initial inline version squeezed definitions between mascot and score | Give definitions the full row | Mobile overflow assertion and screenshot checked |

## Balance review

- **Disconnects, high fairness risk in Classic.** The existing waiting player can close a stalled match without a winner after 30 seconds offline when no turn deadline is running, or after 90 seconds of unanswered review. Active timers keep running. This protects casual play from network losses but permits a player to avoid a recorded defeat. Preserve Classic. For an opt-in competitive mode, test a visible 90-second reconnect allowance with a cumulative allowance per player, then award a forfeit only if the other player remains connected. Never award a win for a server outage or when both disconnect. A shorter allowance punishes mobile players, a longer one increases waiting. Durable match state and outage detection should precede ranked results.
- **Zero-point placements, medium balance risk.** Reproduced a 5×5 game with I and 24 placements, finishing 1–0. These plays also help build words and unblock sparse boards. Preserve Classic. Trial a limit of two consecutive placement-only turns per player in a separate mode. On the next turn require a word or a pass, explain the restriction before play and keep passing available. Compare full boards, pass endings and average scores before adopting it.

## Test readiness pass

| Severity and reproduction | Expected | Earlier result and root cause | Change and verification |
| --- | --- | --- | --- |
| Critical · Stop and restart during a timed match or a review | Preserve committed turns and remaining time | Rooms existed only in memory | SQLite snapshots with credential hashes and a five-second heartbeat. Socket tests restored timers, interrupted AI review, results and rematches. Two Chrome contexts resumed a challenge after reopening the same database. |
| High · Interrupt a ruling | Keep answers private and avoid a duplicate charge | Losing the process lost the review | Resume at the explanation step without saving the text or triggering another model call. Verified with an interrupted mock and a database inspection in the test. |
| High · Restart near the AI request cap | Preserve limits across restarts | The cap was in memory and excluded Gemini translation | Both request paths reserve a timestamp in the same database. Verified persistence and expiry using a controlled clock. The cap counts requests, not tokens or currency. |
| High · Send a burst of actions or repeatedly create matches | Bound server work without locking out normal reconnects | No socket event budget or retained-room ceiling | Burst of 60 events per socket, refilling at 10 per second. Eight new matches per minute per recognized browser. Default ceiling of 500 rooms. Automated burst and normal multiplayer tests passed. This does not replace host-level abuse controls. |
| Medium · Concurrent opening and dictionary checks | Keep synchronized replies responsive | Each lookup made an extra HTTP round trip on the same server | Reuse bundled WordNet directly with a bounded cache. The benchmark below and the dictionary regression suite passed. |
| Medium · Explain privacy and storage | Tell players what leaves the game | The challenge form omitted the destination | Settings describe recovery, retention and review privacy. The form identifies the configured provider when available. Type checks and browser challenges passed. |

### Local load measurements

Each run used two independent Socket.IO connections per match, a real local dictionary, SQLite snapshots and the same synchronized sequence of eight actions. Each pair started, played A and AT, challenged, explained, ruled and passed twice. The test compares snapshots, score, final phase and health. The combined client and server process ran on one computer. This short burst test favors repeated words and does not establish sustained hosting capacity.

| Matches | Clients | Actions | Earlier p95 | Final median | Final p95 | Final maximum | Combined RSS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | 20 | 80 | 147 ms | 16 ms | 38 ms | 39 ms | 117 MiB |
| 50 | 100 | 400 | 271 ms | 52 ms | 145 ms | 146 ms | 141 MiB |
| 100 | 200 | 800 | 505 ms | 100 ms | 173 ms | 177 ms | 175 MiB |

### Remaining beta checks

1. Use separate Chrome profiles for a local match. Reload during a turn, switch profiles during a challenge, inspect both histories and request a rematch. Report browser, board size, turn number, expected result, observed result and a screenshot without private credentials.
2. Test physical Android and iPhone devices on a private HTTPS staging host. Check screen lock, keyboard, landscape, backgrounding, connection changes, VoiceOver and TalkBack. Desktop touch emulation cannot confirm these.
3. Verify a durable database volume, host restart, database backup restoration, sustained load with varied words, external availability alerts and server logs before broad release. Storage failures signal HTTP 503. The current blueprint has no persistent disk. A single SQLite database requires a single server instance.
4. Review the [100 authored examples](docs/LEX_CASES.md) with the intended AI model only after approving usage. All 20 words were checked against local WordNet. No paid model evaluation was run.
5. Preserve Classic during testing. Revisit the opt-in balance proposals above after collecting real match feedback.

## Verification

- TypeScript and production build passed. All 59 automated tests passed, including 100 seeded two-client games. The dedicated recovery script is npm run qa:recovery.
- npm run browser, npm run qa, npm run playtest, npm run playtest:ai and npm run countdown passed. Independent Chrome contexts covered 5×5, 7×7 and 10×10, timed and unlimited play, reconnects, rematches, pass endings, a full board and challenge scoring.
- Chrome mobile viewports were emulated. Physical phones, Safari, Firefox and live AI judgment quality were not verified. AI provider responses were simulated. The wording changes preserve scoring, word eligibility and turn rules.

## Follow-up verification · recovery, review and fairness

| Issue and severity | Reproduction | Expected | Observed and cause | Fix and verification |
| --- | --- | --- | --- | --- |
| Resume · Critical | Play A and B in two tabs of one profile. Step away as B and resume with a stale A ticket in the room record. | B returns without disturbing A. | Room-only lookup could present A’s active ticket and trigger the other-tab warning. | Bind recovery to room and seat, acknowledge departure and authenticate re-entry. Same-profile mobile replay and independent recovery tests passed. |
| Lex outage · High | Challenge SCAT, submit “to leave quickly or go away” and fail the first lookup. | Recover from a brief outage without scoring twice. | A single failed referee call consumed the word for zero. | Retry transient errors once. Simulated first failure followed by success awarded +4 and deducted 1 from the challenger. Persistent failure and rejected credentials tested. No ruling still leaves the word used and scores unchanged. |
| Hindi recap · Medium | Finish a bilingual game and inspect CAT, TAX, AX and SCAT. | Both players can retrieve Hindi after play. | Recap only displayed stored senses and lacked a request action. | Added on-demand translation to history and recap with shared results. Local gloss checks passed for all four words. Simulated provider recovery passed across two tabs. |
| Explanation draft · Medium | Type an AT defense, close the tab and resume. | Restore the pending answer and clear it on submission. | Tab storage ended with the tab. | Encrypt local drafts by seat and challenge with one-hour expiry. Browser replay restored the text and confirmed cleanup after submission. Requires secure context and storage. |
| Abandonment · High | Leave an unlimited match while behind. | Allow a competitive winner while protecting casual reconnects. | Classic allows a no-winner ending after 30 seconds offline. | Classic unchanged. Optional Competitive pauses play and awards a forfeit after 90 seconds with one connected player. Tests passed at 89 and 90 seconds, with both offline and on timer recovery. Repeated reconnects can still delay play. Evaluate a cumulative allowance before ranked play. |
| Narrow setup · Low | Open setup on a narrow phone. | Prompt fits the input. | Long nickname placeholder clipped. | Shortened to “Nickname”. Checked mobile setup for horizontal overflow. |

TypeScript and production builds passed. Browser runs included qa:remaining, qa:recovery, qa, browser, playtest and playtest:ai across 5×5, 7×7 and 10×10, timed and unlimited games, full board, passing, scoring, rematch and reconnect. Referee outages and hosted translation responses were simulated. Live provider availability and public deployment were outside this run.
