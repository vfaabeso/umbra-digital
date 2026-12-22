# Umbra Digital Tic-Tac-Toe Exam

## Goal

Build and deploy a polished Tic-Tac-Toe web app with local two-player and single-player modes. Use Next.js, TypeScript, and Tailwind CSS for the frontend; Express and MongoDB for the API and saved game history.

## Decisions

- A **session** is a series of rounds between two named participants. Either participant can be a bot.
- Record each round once. A win adds one win to the winner and one loss to the other participant; a draw adds one draw to each.
- After each round, **Continue** resets the board and alternates who starts. **Stop** saves the completed session and returns home.
- Treat “online” as a deployed, browser-accessible game. The brief does not require remote multiplayer, so leave it out unless the evaluator asks for it.
- Keep live play in client state and save on Stop. Decide whether unfinished games need to resume before building persistence.
- Skip accounts and other scope-expanding features until the required flows are deployed.

## User Setup & External Dependencies

- [ ] Provision a MongoDB database for deployment and keep its connection URI/credentials private. Set `MONGODB_URI` in the local API environment and Render's environment settings; never commit or paste the real value into chat.
- [ ] Ensure access to the personal GitHub account/repository and authorize Render and Vercel to deploy it. The submission repository must be public.
- [ ] Once deployed URLs are available, set `NEXT_PUBLIC_API_URL` in Vercel and `FRONTEND_ORIGIN` in Render to the corresponding production URLs; verify CORS and a saved session end to end.
- [ ] Enter secrets directly in local `.env` files or hosting dashboards. The committed `.env.example` files must contain placeholders only.

No third-party AI/API key is needed. Local game development can continue without deployment credentials; MongoDB and hosting access are needed for production verification and release.

## Progress Tracking

- When a checklist task is implemented and its relevant checks pass, suggest that I mark that specific item complete. Do not check it off automatically.
- If a background validation command produces no useful output or remains pending beyond a reasonable timeout, terminate it and report that it timed out instead of waiting indefinitely or starting repeated retries.

## Build Order

### 1. Set up and implement the game rules

- [x] Scaffold the Next.js frontend and Express API in TypeScript. Add Tailwind, environment configuration, and `.env.example` files; never commit secrets.
- [x] Define types for the board, marks, players, game state, mode, bot difficulty, rounds, and session summaries.
- [x] Put move validation, win/draw detection, winning-line data, turn changes, and score updates in a pure game module. Keep the first-player alternation there too.
- [x] Test all eight winning lines, draws, illegal moves, completed-board moves, scoring, and starter alternation.

**Milestone:** game rules and session scores work deterministically without UI or database code.

### 2. Add the three bot levels

- [x] **Easy:** pick a random legal move.
- [x] **Medium:** on each turn, consider only legal moves and apply these rules in order: (1) take a move that wins immediately; (2) if the opponent has an immediate winning move, block it; if multiple threats cannot all be blocked, choose a move that leaves the fewest immediate opponent wins; (3) apply the opening preference below; (4) choose an empty center, otherwise an empty corner, otherwise an edge. Choose uniformly at random among moves tied within the selected rule. Never choose an occupied cell or move after the round ends.
- [x] **Difficult:** first score each legal move by the best eventual result it guarantees against an optimal opponent: forced win > forced draw > forced loss. Keep only moves with the highest score; use the following priorities to choose among those moves, in order: (1) win immediately; (2) remove all immediate opponent winning moves; if no remaining candidate removes them all, choose one that leaves the fewest; (3) create a fork; (4) prevent an opponent fork; (5) take center; (6) take the opposite corner; (7) take any empty corner; (8) take an edge. A fork is a move that leaves at least two distinct legal next moves that each win immediately. A move prevents a fork if, after it is made, no opponent reply can create a fork by that same definition. If the opponent has fork-creating replies in multiple squares and no move removes them all, among the highest-scoring moves prefer one that threatens an immediate win and whose non-losing replies remove all remaining fork opportunities; otherwise choose the move that leaves the fewest fork-creating replies, then the one that creates the most immediate winning threats. Re-evaluate from the new board after every move. Break any remaining tie by choosing the lowest cell index, so play is reproducible.
- [x] Route bot moves through the same game rules as human moves. Keep the bot client-side; no AI service is needed.
- [x] Test winning moves, blocks (including multiple immediate threats), fork creation and prevention (including multiple fork threats and forced defensive replies), opening preferences, tie-breaking, empty and near-full boards, and terminal states. For the difficult bot, also test that minimax outcome filtering selects a forced win over a draw and a draw over a forced loss.

**Milestone:** each bot makes legal moves; exhaustive response tests show the difficult bot cannot be beaten.

### 3. Build the player experience

- [x] **Home:** list every completed session, newest first, with player names, mode/difficulty, round count, W/L/D totals, and date. Include **Start New Game** and a clear empty-history state.
- [x] **Setup:** choose two local players or play the computer; collect and validate Player 1 and Player 2 names for local play (show the bot as Player 2 in computer mode); show difficulty only for computer games; provide a **Start** button.
- [x] **Game:** show the board, marks, whose turn it is, round number, and live session totals. Prevent moves in occupied cells or after the round ends.
- [x] **Round end:** announce the result, highlight the winning line, and offer **Continue** or **Stop**. Save on Stop and show a useful error if saving fails.
- [x] Include loading, validation, API-error, and save-in-progress states. Support touch, mouse, and keyboard.

**Milestone:** both modes work end to end, including multiple rounds and saved history after returning home.

### 4. Add the API and persistence

- [x] Provide health, finalize-session, and list-sessions endpoints. Add a session-detail endpoint only if building replay/details.
- [x] Validate requests on the server; reject malformed names, impossible results, invalid stats, and oversized input.
- [x] Save completed sessions in MongoDB with timestamps, participants, mode/difficulty, each round result, and session totals. Add a newest-first history index and handle duplicate/retried saves safely.
- [x] Configure explicit CORS origins, consistent JSON errors, and environment-based API/database URLs.
- [x] Test validation, saving, history order, duplicate requests, and database-unavailable behavior.

**Milestone:** completed sessions survive reloads; invalid requests fail clearly.

### 5. Give the frontend its own personality; avoid AI-slop design

**Primary goal:** make the frontend feel distinct, intentional, and made for this game, not like a generic AI-generated template. Visual personality must support excellent usability and accessibility, never come at their expense.

- [x] Before styling, choose a visual direction and sketch the home and active-game screens. Make the board the primary focus; let history and setup support play.
- [x] Define a small set of design tokens for color, type, spacing, borders, and surfaces. Use contrast, type scale, and whitespace to establish hierarchy.
- [x] Keep color and typography restrained and intentional. Avoid starter-template decoration: generic gradients/glass, blobs, oversized marketing headings, repeated or nested card grids, arbitrary badges, and decorative icon clutter.
- [x] Design every real state: empty history, setup, each turn, win, draw, continue/stop, loading, and errors. Use concise, specific labels.
- [x] Start with a narrow layout; add breakpoints only when the content needs them. Keep the board square and verify no horizontal overflow on mobile, tablet, and desktop.
- [x] Use semantic HTML and native controls. Give each board cell an accessible name with its row, column, and mark or empty state; make all controls reachable in logical keyboard order and operable with Enter/Space. Keep focus visible and predictable through state changes.
- [x] Announce turn changes, bot moves, wins/draws, round changes, and save/API errors to screen readers. Associate setup validation errors with their fields, and communicate the winning line and game state without relying on color, sound, or motion alone.
- [x] Target WCAG 2.2 AA contrast: at least 4.5:1 for normal text, 3:1 for large text, and 3:1 for meaningful control boundaries and indicators. Ensure focus indicators are clearly visible against adjacent colors.
- [x] Verify the layout reflows without clipping or horizontal scrolling at 320 CSS pixels and at 200% zoom. Make interactive targets at least 44x44 CSS pixels where practical.
- [x] Keep animation brief and functional; respect `prefers-reduced-motion`, and ensure motion is never required to understand game state.
- [x] Capture mobile and desktop screenshots of key states. Apply a quick “squint test”: the board, turn, score, and next action should stand out in that order.

**Milestone:** the interface feels made for this game and remains clear across screen sizes and input methods.

### Frontend review follow-up (before Build Order 6)

- [ ] Align the implementation with the stated frontend stack: use Tailwind utilities for component styling and keep global CSS focused on design tokens, resets, and rules that genuinely need shared selectors.
- [ ] Re-tune Medium bot play so it is a credible casual opponent but clearly less capable than Difficult; define the intended Easy/Medium/Difficult behavior and add deterministic tests that distinguish their move quality without relying on flaky random outcomes.
- [ ] Make completed history entries keyboard-accessible controls that open a session summary with its round-by-round results; add replay controls only if they improve review of those rounds.
- [ ] Rework the visual identity using specific reviewer feedback: identify which typography, composition, or history/game patterns still feel generic, then revise the home and active-game screens while preserving the board-first hierarchy and accessibility requirements.
- [ ] Merge local and API history instead of replacing one source with the other; deduplicate by session ID, preserve newest-first order, and test API success, empty responses, and API failure with local sessions present.
- [ ] Validate local-storage and API history data at runtime rather than trusting TypeScript casts; handle malformed records without crashing the home screen and cover the fallback/error behavior with tests.

### 6. Keep the code easy to understand

- [ ] Separate game rules and bot strategy from React, HTTP, and MongoDB. Keep browser/API boundaries obvious.
- [ ] Use domain-specific names and explicit types. Prefer direct branches over clever one-liners or generic utilities.
- [ ] Keep functions and components focused. Extract abstractions when they express a real concept or remove meaningful duplication; avoid premature wrappers.
- [ ] Keep one source of truth for rules and scoring. Comment only on non-obvious reasoning, such as fork defense.
- [ ] Write tests as readable examples. A reviewer should be able to trace a move from click to saved result without LLM assistance.

**Milestone:** a new contributor can find and safely change the relevant rule or screen by following a short path through the code.

### 7. Verify, deploy, and submit

- [ ] Add a README with prerequisites, local setup, environment variables, architecture, test commands, and live URLs.
- [ ] Run formatting, lint, TypeScript checks, unit/API tests, and a production build.
- [ ] Run an automated accessibility scan on home, setup, gameplay, and round-end states; manually verify keyboard-only and VoiceOver use, visible focus, contrast, 320 CSS-pixel reflow, 200% zoom, and reduced motion.
- [ ] Manually verify wins, draws, all bot levels, both bot marks, starter alternation, Continue, Stop/save, history after reload, API/database errors, and mobile layout.
- [ ] Add an end-to-end smoke test for starting a game, finishing rounds, stopping, and seeing the saved session on home.
- [ ] Deploy the API to Render. Configure MongoDB, CORS, environment variables, and health checks.
- [ ] Deploy the frontend to Vercel, connect it to the production API, and verify a complete session saves correctly.
- [ ] Create a public personal GitHub repository; confirm the README and visibility, then email the repository, Vercel preview, and Render API links to careers@umbradigitalcompany.com.

**Release gate:** a reviewer can play either mode from the Vercel URL, stop a session, and find it in history. The public repository explains how to run and test the app.

## Optional Extras

Only choose one or two after the release gate passes:

- [ ] Session detail with round-by-round replay.
- [ ] Rematch with the same players and bot difficulty.
- [ ] Aggregate stats across saved sessions.
- [ ] Optional sound toggle, off by default.
- [ ] Remote multiplayer only if explicitly required; it is a separate project scope.

## Suggested 48-Hour Bonus Target

The brief allows 2-5 days for completion and offers bonus points for finishing within 48 hours. Confirm the actual due date; treat this schedule as the bonus target, not the only allowed window.

| Time        | Focus                                                 |
| ----------- | ----------------------------------------------------- |
| 0-6 hours   | Scaffold, game engine, tests, and bots                |
| 6-14 hours  | Complete frontend flows with local state              |
| 14-20 hours | API, MongoDB, and persistence                         |
| 20-26 hours | Accessibility, visual polish, and smoke tests         |
| 26-34 hours | Render and Vercel deployment; production verification |
| 34-48 hours | Fix issues, regression checks, README, and buffer     |

Adjust the estimates to progress. A finished, deployed core is more valuable than several unfinished extras.

## Design References

- [NN/g: Visual Hierarchy in UX](https://www.nngroup.com/articles/visual-hierarchy-ux-definition/): contrast, scale, grouping, and the squint test.
- [web.dev: Responsive Design Basics](https://web.dev/articles/responsive-web-design-basics): content-driven layouts and breakpoints.
- [W3C: WCAG 2.2 Quick Reference](https://www.w3.org/WAI/WCAG22/quickref/): keyboard access, focus, contrast, color, and status messages.
