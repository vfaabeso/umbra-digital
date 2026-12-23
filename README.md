# Umbra Digital Tic-Tac-Toe

An accessible, multi-round Tic-Tac-Toe application with local two-player mode, three computer difficulties, server-persisted sessions, and responsive frontend screens.

## Live application

| Audience | Link |
| --- | --- |
| Frontend players | [Open Umbra Digital Tic-Tac-Toe](https://umbra-digital-ebon.vercel.app/) |
| Backend/API users | [Open the API health endpoint](https://umbra-digital.onrender.com/health) |
| API base URL | [https://umbra-digital.onrender.com](https://umbra-digital.onrender.com) |

## For frontend users

Open the [live frontend](https://umbra-digital-ebon.vercel.app/) to play.

### Start a game

1. Select **Start new game**.
2. Choose **Two players** or **Vs computer**.
3. Enter player names.
4. Select Easy, Medium, or Difficult when playing against the computer.
5. Select **Start game**.

### During a game

- Select an empty cell to make a move.
- The active player and scores are shown beside the board.
- A completed round highlights the winning line or announces a draw.
- **Continue** starts another round and alternates the starter.
- **Stop** finishes the session and returns to Recent sessions.
- **History** leaves the board available as an in-progress session.

### Session history

Recent sessions are loaded from the backend, not reconstructed from browser history.

- **Resume session** returns to an in-progress game.
- **Play again** creates a new session with the same players and computer difficulty.
- **Delete** opens an in-app confirmation dialog before removing a session.

The browser stores two opaque local values: an owner ID under `umbra-tic-tac-toe-local-id` and the active session ID under `umbra-tic-tac-toe-active-session`. The API associates every session with the owner ID, so separate browser installations receive separate session lists. The board, turn, scores, and round history are stored in the backend.

This is local-device isolation, not user authentication. There are no accounts or login credentials in the current scope.

## For backend/API users

The live API base URL is:

```text
https://umbra-digital.onrender.com
```

Check that the service is running:

```bash
curl https://umbra-digital.onrender.com/health
```

Expected response:

```json
{"status":"ok"}
```

### API routes

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Check that the API process is running. |
| `POST` | `/sessions` | Create a session and receive a server-generated ID. |
| `GET` | `/sessions?localId=LOCAL_ID` | List this browser's active and completed sessions, newest first. |
| `GET` | `/sessions/:id?localId=LOCAL_ID` | Retrieve one session owned by this browser. |
| `POST` | `/sessions/:id/moves?localId=LOCAL_ID` | Validate and persist a move. |
| `POST` | `/sessions/:id/continue?localId=LOCAL_ID` | Start the next round after a completed round. |
| `POST` | `/sessions/:id/stop?localId=LOCAL_ID` | Finalize a session after a completed round. |
| `DELETE` | `/sessions/:id?localId=LOCAL_ID` | Permanently delete an owned session. |

Create a local session:

```bash
curl -X POST http://localhost:4000/sessions \
  -H 'Content-Type: application/json' \
  -d '{
    "players": [
      {"id":"player-1","name":"Ada","kind":"human","mark":"X"},
      {"id":"player-2","name":"Grace","kind":"human","mark":"O"}
    ],
    "ownerId":"LOCAL_ID",
    "mode":"local",
    "difficulty":null
  }'
```

Use the returned ID to submit a move:

```bash
curl -X POST http://localhost:4000/sessions/SESSION_ID/moves \
  -H 'Content-Type: application/json' \
  -d '{"index":0,"playerId":"player-1"}'
```

The API validates the player turn, cell index, occupied cells, round status, win/draw result, round summaries, and scores before persisting the new state.

## Architecture

```text
Browser: Next.js + React + TypeScript + Tailwind CSS
        │ HTTPS / JSON / CORS
        ▼
API: Express + TypeScript
        │ MongoDB driver
        ▼
MongoDB Atlas
```

The API is the source of truth for session state. The frontend renders API responses and sends user actions. The bot strategy currently chooses a legal bot move in the frontend; the API still validates that move and persists the resulting board and score.

### Repository layout

```text
.
├── api/
│   └── src/
│       ├── config.ts       Environment and port validation
│       ├── game.ts         Server-side state transitions and rules
│       ├── index.ts        Express application and HTTP routes
│       ├── persistence.ts  MongoDB session store
│       ├── validation.ts   Request validation and API types
│       └── index.test.ts   API route tests
├── frontend/
│   └── src/
│       ├── app/page.tsx    Home, setup, gameplay, and session history
│       ├── app/globals.css Design tokens and component styling
│       └── lib/game/       Frontend game types, engine, bot, and tests
├── package.json            npm workspace scripts
├── package-lock.json       Locked dependency tree
├── TODO.md                 Exam requirements and release checklist
└── README.md               Project and operational documentation
```

## Run locally

### Prerequisites

- Node.js 22 or newer
- npm
- MongoDB locally or a MongoDB Atlas connection

Install dependencies from the repository root:

```bash
npm install
```

### Configure the API

Create `api/.env` from [api/.env.example](./api/.env.example):

```env
NODE_ENV=development
PORT=4000
FRONTEND_ORIGIN=http://localhost:3000
MONGODB_URI=mongodb://127.0.0.1:27017/umbra_tic_tac_toe
```

### Configure the frontend

Create `frontend/.env.local` from [frontend/.env.example](./frontend/.env.example):

```env
NEXT_PUBLIC_API_URL=http://localhost:4000
```

Never commit `.env`, `.env.local`, or real database credentials.

### Start both packages

From the repository root:

```bash
npm run dev
```

The applications run at:

- Frontend: `http://localhost:3000`
- API: `http://localhost:4000`

Run one package independently when needed:

```bash
npm run dev --workspace=frontend
npm run dev --workspace=api
```

## Deployments

### Render backend

The live backend is deployed as a Render Web Service.

```text
Root Directory: api
Build Command: npm install --include=dev && npm run build
Start Command: npm start
Health Check Path: /health
```

Render environment variables:

```env
NODE_VERSION=22
NODE_ENV=production
FRONTEND_ORIGIN=https://umbra-digital-ebon.vercel.app
MONGODB_URI=mongodb+srv://USERNAME:PASSWORD@CLUSTER.mongodb.net/umbra_tic_tac_toe
```

The MongoDB user needs read/write access. MongoDB Atlas Network Access must allow the Render service to connect. URL-encode special characters in the database password.

### Vercel frontend

The live frontend is deployed as a Vercel Next.js project.

```text
Root Directory: frontend
```

Vercel environment variable:

```env
NEXT_PUBLIC_API_URL=https://umbra-digital.onrender.com
```

`NEXT_PUBLIC_*` values are embedded during the Next.js build, so redeploy Vercel after changing the variable. Render's `FRONTEND_ORIGIN` must match the deployed Vercel origin exactly.

## Session lifecycle

1. The frontend creates or retrieves its browser-local owner ID.
2. The frontend sends the owner ID and player setup data to `POST /sessions`.
3. The API generates a session ID and stores an in-progress session under that owner ID.
4. Each move is sent to `POST /sessions/:id/moves` with the owner ID.
5. The API validates and persists the new board, turn, score, and round state.
6. The frontend replaces its displayed state with the API response.
7. `Continue` starts the next round; `Stop` marks the session completed.
8. `GET /sessions?localId=LOCAL_ID` exposes only that browser's sessions.

## Tests and quality checks

Run the repository checks from the root:

```bash
npm run typecheck
npm run lint
npm test --workspace=api
npm test --workspace=frontend
npm run build
```

The API tests cover health and CORS behavior, session creation and retrieval, active-session listing, moves, turn validation, completion, deletion support, and database outages. The frontend tests cover the game engine and Easy, Medium, and Difficult bot strategies.

## Troubleshooting

### Frontend says “The API URL is not configured”

Set this Vercel environment variable and redeploy:

```env
NEXT_PUBLIC_API_URL=https://umbra-digital.onrender.com
```

### Frontend shows a CORS error

Set Render's `FRONTEND_ORIGIN` to:

```env
FRONTEND_ORIGIN=https://umbra-digital-ebon.vercel.app
```

Then restart or redeploy the Render service.

### API returns `DATABASE_UNAVAILABLE`

Check the Render `MONGODB_URI`, MongoDB credentials, Atlas Network Access, and the database user's read/write permissions. The API's `/health` endpoint does not test the database; use `/sessions` to verify database connectivity.
