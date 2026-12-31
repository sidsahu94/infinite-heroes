# GETTING THIS PROJECT ONTO YOUR MACHINE

Everything you need is in the archive. This file explains what to do with it.

---

## 1. What is in the archive

`infinite-heroes.zip` (or `.tar.gz`) contains the complete project — **source only**:

| Folder | What it is |
|---|---|
| `client/` | The browser game — HTML, CSS, JS, three.js models |
| `server/` | Node.js authoritative game server, REST API, WebSocket |
| `shared/` | Game content + logic shared by client and server |
| `tests/` | 140 automated tests + 30 screenshots |
| `tools/` | Screenshot capture, registry builder |
| `docs/` | 9 design/API/database documents + the feature registry |
| `audit/` | 7 audit reports from the last session |
| `package.json`, `package-lock.json` | Dependency manifest (5 runtime, 1 dev) |

**Not included, deliberately:**
- `node_modules/` — 57 MB of dependencies, reinstalled with one command
- `data/*.db` — the local SQLite database. It only ever contained test accounts; **no real player data exists**. A fresh one is created automatically on first run.

---

## 2. Requirements

- **Node.js 20 or newer** (check: `node -v`). Download: https://nodejs.org
- **~250 MB free disk** (57 MB dependencies + the rest)
- A modern browser (Chrome, Edge, Firefox, Safari)
- Works on **Windows, macOS and Linux** identically

You do **not** need: a database server, Docker, Python, a C++ compiler, or a GPU.

---

## 3. Install and run

Unzip anywhere, then in a terminal **inside the `infinite-heroes` folder**:

```bash
npm install
npm start
```

You will see:

```
  INFINITE HEROES  v0.1.0-slice
  ───────────────────────────────────────────
  Server listening on http://0.0.0.0:3000
  Protocol v3  ·  20Hz sim  ·  20Hz snapshots
  Database: data/infinite-heroes.db
```

Open **http://localhost:3000** in your browser. Register an account (any username 3–18 chars, password 8+ chars) and you are in.

> `npm install` takes 1–3 minutes the first time and compiles a native SQLite binding. On Windows this may need the free "Desktop development with C++" workload from Visual Studio Build Tools — npm will tell you if so.

### Playing with two people

Open a **second browser window in incognito mode** (so it gets a separate login), register a second account, and use the lobby invite code to join. This is real networking, not a local simulation — the server arbitrates both clients.

---

## 4. Useful commands

| Command | Does |
|---|---|
| `npm start` | Run the game server on port 3000 |
| `PORT=8080 npm start` | Run on a different port (Windows: `set PORT=8080 && npm start`) |
| `npm run test:unit` | 110 unit tests, ~3 seconds, no server needed |
| `./tests/run-all.sh` | Full suite: 110 unit + 12 integration + 3 browser suites, ~7 min |
| `node tools/build-registry.mjs` | Regenerate the feature registry docs |

The full suite needs Playwright's Chromium. It expects a Chromium at `/opt/playwright/...` by default — edit the `EXEC` constant at the top of the files in `tests/ui/` to point at your own Chrome if needed.

**Note:** `tests/run-all.sh` starts its own isolated server on port 3123 with a throwaway database, so running tests will never touch your real game data.

---

## 5. Where your data lives

Everything is in **`data/infinite-heroes.db`** — one SQLite file. Accounts, progress, match history, ratings.

- **Back it up:** just copy that file (plus `-wal` if present) while the server is stopped.
- **Reset everything:** stop the server, delete `data/infinite-heroes.db*`, restart. A fresh empty database is created.
- **Move to another machine:** copy the whole folder including `data/`, or just the `.db` file.

No environment variables are required. Optional ones: `PORT`, `HOST`, `IH_DB_PATH` (to put the database elsewhere).

---

## 6. Troubleshooting

| Problem | Fix |
|---|---|
| `npm install` fails on better-sqlite3 | Install build tools: Windows → VS Build Tools "Desktop development with C++"; macOS → `xcode-select --install`; Debian/Ubuntu → `sudo apt install build-essential python3` |
| Port 3000 already in use | `PORT=3000` is taken by something else — run `PORT=8080 npm start` |
| Page loads but nothing renders | Hard-reload (Ctrl+Shift+R). Check the browser console for errors. |
| "unauthorized" in the console | Expected if you connect before registering — the server correctly refuses unauthenticated WebSocket clients |
| Two players can't see each other | Make sure the second player is in an incognito window or a different browser — two tabs in the same window share one login token |

---

## 7. If you want it in Git

The folder is not a git repository yet. To start one:

```bash
cd infinite-heroes
git init
git add .
git commit -m "Initial commit: Infinite Heroes"
```

The included `.gitignore` already excludes `node_modules/` and the database files, so nothing heavy or private gets committed.

---

## 8. What this is, honestly

This is a **working, tested, real-multiplayer superhero game slice** — not the full AAA universe described in the master brief. Combat, the Forbidden Realm expedition, progression, rewards and skill-based matchmaking are real and verified. Battle Royale, open world, vehicles, guilds and native mobile builds are **not built**.

`docs/FEATURE_REGISTRY.md` lists all 67 tracked features with an honest status and the evidence for each. `audit/FINAL_RELEASE_READINESS.md` states exactly what is and is not production-ready.
