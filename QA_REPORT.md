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
| 12 High | Browse both recaps | Opponent alone receives each definition | Both clients received definitions | Filter by author | Browser and socket privacy tests passed |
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

## Verification

- TypeScript and production build passed. All 45 automated tests passed.
- npm run browser, npm run qa, npm run playtest, npm run playtest:ai and npm run countdown passed. Independent Chrome contexts covered 5×5, 7×7 and 10×10, timed and unlimited play, reconnects, rematches, pass endings, a full board and challenge scoring.
- Chrome mobile viewports were emulated. Physical phones, Safari, Firefox and live AI judgment quality were not verified. AI provider responses were simulated. The wording changes preserve scoring, word eligibility and turn rules.

