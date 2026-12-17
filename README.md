# ⚡ Volt Arena

A fast first-person arena shooter you play in the browser with friends. Real online multiplayer: one player creates a **private room**, shares the **5-letter code**, friends join from anywhere, everyone fights in the same arena.

- **Client:** Three.js (3D), plain JavaScript modules, no build step
- **Server:** Node.js + Express + Socket.IO (WebSockets), **server-authoritative** combat
- **Cost:** 0 – runs on GitHub Free + Render Free. No paid APIs, databases, domains or assets.

## What is in the game
| Area | Details |
|---|---|
| Movement | walk, sprint (Shift), **slide** (C or Ctrl), jump, air control, stairs, full collision (shared client/server code) |
| Weapons | **SMG**, **Shotgun**, **Sniper**, **RPG** (an explosion near you launches you into the air, no self-damage), **Grenade** (key 5, 3 per match), **Mallet** (key 6, melee; every swing launches you upward). Nothing can ever damage its own user. While airborne you keep normal air control and can shoot; sliding needs the ground |
| Combat | health, **floating damage numbers**, hit markers (normal / crit-headshot / elimination), kill feed, damage direction indicators, respawn with spawn protection |
| Multiplayer | create/join by code, copy code, player list, host controls, 1–8 players, reconnect after a network drop |
| Modes | Free For All, 1v1 Duel, Team Deathmatch, 2v2 (host can switch in the pause menu) |
| UI | timer, scores, scoreboard (hold Tab), ammo, health, crosshair, settings (sensitivity, FOV, volume x3, quality, crosshair editor), saved locally |
| Audio | every sound is synthesised in the browser (original, no files); ambience + music; positional 3D sound for other players |

## Practice Arena (bots, buildings, trampolines)
Pick **Practice Arena (bots)** when creating a room (choose Easy/Normal/Hard bots). It is a separate map with tall buildings (6-24 m), **pink trampoline pads** that throw you about 12 m up (steer in the air to land on roofs; roof pads chain you higher), fighting bots that shoot back, and a **shooting range** at the north end with moving and static target dummies. It never ends, no score limit, friends can join with the code (up to 4 people). Bots do reduced damage on Easy/Normal.

## Controls
`WASD` move · `Shift` sprint · `Space` jump · `C`/`Ctrl` slide · mouse aim · `LMB` fire · `RMB` aim/scope · `R` reload · `1-4`/wheel/`Q` weapons · `Tab` scoreboard · `Esc` menu.
(Ctrl+W closes a browser tab – prefer `C` to slide while running forward.)

## Phones and tablets
Open the same web address on a phone. Touch controls turn on automatically: **left thumb** = floating joystick (push to the edge to sprint), **right thumb** drag = look, buttons for **FIRE, JUMP, SLIDE, AIM (tap to toggle), R (reload)**, tap the weapon names (top-left) to switch, **TAB** = scoreboard, **☰** = menu. Hold the phone sideways; the game asks you to rotate if it is upright. Phones default to Low graphics at 30 FPS. Add `?touch=1` to the address to force touch controls on, `?touch=0` to turn them off. Note: iPhone Safari cannot go fullscreen; use Share → Add to Home Screen for a fullscreen app-style window. Mobile support is untested on real devices.

## Run it on your own computer
Needs [Node.js 18.18+](https://nodejs.org) (the LTS download is fine).
```bash
npm install
npm start
```
Open http://localhost:3000, click **Create room**. Open a second browser tab to join with the code. (localhost is only for testing – friends on other networks need the deployment below.)

Other commands: `npm run dev` (auto-restart on edits) · `npm test` (32 automated tests of movement, arena and server).

## Put it online for free (beginner guide)
### 1. GitHub (stores your code)
1. Go to https://github.com/signup and create a free account.
2. Click the **+** (top right) → **New repository**. Name it `volt-arena`, keep it Public (or Private), **do not** tick "Add a README". Click **Create repository**.
3. On the empty repo page click **uploading an existing file**. Unzip this project, open the folder, select **everything inside it** (folders `server`, `shared`, `public`, `test` and the files `package.json`, `render.yaml`, `README.md`, `.gitignore`, `.env.example`) and drag them into the browser window. Wait for the upload, then click **Commit changes**.
   *Make sure `package.json` is at the top level of the repo, not inside an extra folder.*
   (Command-line alternative: `git init && git add . && git commit -m init && git remote add origin <your repo url> && git push -u origin main`.)

### 2. Render (runs the server)
1. Go to https://render.com and **Sign up with GitHub**.
2. **New +** → **Web Service** → pick your `volt-arena` repository → **Connect**.
3. Fill in:
   - **Name:** `volt-arena` (this becomes part of your URL)
   - **Region:** the one closest to you and your friends
   - **Runtime/Language:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** **Free**
4. Open **Advanced** → add environment variables: `NODE_VERSION` = `20` and `NODE_ENV` = `production`. Set **Health Check Path** to `/healthz`.
5. Click **Create Web Service**. The first deploy takes a few minutes; wait for "Your service is live".
6. Your public address is shown at the top of the service page: `https://volt-arena-xxxx.onrender.com`.
   (Alternative: **New +** → **Blueprint** uses the included `render.yaml` and fills the form for you.)
7. Check it works: open `https://<your-url>/healthz` – you should see `{"status":"ok",...}`.

You do not need to configure anything in the game: the page and the server are the same app, so the game automatically connects to the address it was loaded from, over HTTPS/secure WebSocket (Render provides the certificate). The server listens on the `PORT` Render provides and binds `0.0.0.0`.

### 3. Play with a friend
1. You open your Render URL → type a name → **Create room** → click **Copy** (or the room pill at the top-left).
2. Send the code to your friend (chat, WhatsApp…) – or send `https://<your-url>/?room=ABCDE`, which pre-fills the code.
3. Your friend opens the same URL, types the code, **Join room**. You are both in the arena. The host can change the mode from `Esc` → Room.

### Honest limits of the free tier
- **It sleeps.** Render's free web services spin down after about 15 minutes with no traffic and take up to ~1 minute to wake. Players connected over WebSockets count as traffic, so a live match keeps it awake. Wake it up before you play (open the URL a minute early).
- **No database, rooms live in memory.** If the server restarts (every deploy, and Render may restart free services at any time) all rooms vanish. Connected players are told ("server restarting"), and on reconnect see "the room no longer exists"; just create a new room.
- **Small machine** (shared CPU, ~512 MB RAM). 8 players per room and a handful of rooms is fine; do not expect hundreds of players. `MAX_ROOMS` and `MAX_PLAYERS_PER_ROOM` cap load.
- **Monthly allowance.** Free instance hours and bandwidth are limited; check Render's current free-tier page, because limits change. One always-on free service roughly fits the monthly hours.
- Optional: a free uptime pinger (e.g. UptimeRobot) hitting `/healthz` every 5 minutes keeps the server awake between games.
- Latency depends on distance to the Render region. Shots use server-side lag compensation (up to 250 ms), so 50–150 ms feels fine.

## Environment variables (all optional)
| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 3000 | set by Render automatically |
| `HOST` | 0.0.0.0 | bind address |
| `NODE_ENV` | development | `production` on Render (same-origin only, static caching) |
| `CORS_ORIGINS` | *(empty)* | only if the frontend is hosted on a different site: comma-separated origins, or `*`. Also set `SERVER_URL` in `public/js/serverConfig.js` and change the socket.io `<script>` tag in `public/index.html` to load from that server |
| `MAX_ROOMS` | 50 | rooms per server |
| `MAX_PLAYERS_PER_ROOM` | 8 | cap (modes may be lower) |
| `ROOM_EMPTY_TTL_SEC` | 60 | delete a room this long after the last player left |
| `RECONNECT_GRACE_SEC` | 30 | how long a dropped player keeps their slot |
Copy `.env.example` to `.env` for local use.

## How cheating is limited
- The client sends only position, look direction and "fire in this direction". It can never send damage or health.
- The server owns ammo, fire-rate, reload, hit detection (ray vs player boxes with lag compensation, walls block shots), splash damage, kills, respawns and scores.
- Movement is checked every message: speed budget, climb/fall limits, world bounds and wall overlap; violations are snapped back (`correct`).
- Rate limiting per connection, input validation, room-membership checks, small message size limit, name sanitising.
- It is *basic* anti-cheat: a determined cheater could still use aimbots or small speed tricks inside the allowed limits.

## Tuning (the "RIVALS feel")
Everything numeric is in **`shared/config.js`** (used by both server and client): movement speeds, slide boost/duration/friction, gravity, jump, per-weapon damage/fire rate/magazine/reload/recoil/spread/falloff/headshot multiplier/reserve, health, respawn time, match length, score limits. **The values are inspired by fast arena shooters; they are NOT verified RIVALS statistics** – edit them freely. Restart the server after changing them.

## Project layout
```
server/        index.js (Express+Socket.IO) · socket.js (events, validation) · roomManager.js · gameManager.js (authoritative game) · config.js · validate.js
shared/        config.js (all tuning) · arena.js (map = list of boxes) · movement.js (collision/slide) · ray.js
public/        index.html · css/style.css
  js/          main.js · network.js · player.js · combat.js · viewmodel.js · weaponModels.js · remotePlayers.js
               arenaView.js · effects.js · audio.js · ui.js · settings.js · serverConfig.js
test/          movement + arena tests, server/combat/socket tests (node --test)
render.yaml    optional Render blueprint
```

## What was tested, and what was not
**Tested automatically (`npm test`, 32 tests):** map symmetry, spawn validity, reachability of towers/bridges/central platform, collision (walls, crates, floor, stairs, 25 s random-walk fuzzing), sprint/jump/slide behaviour, hitscan damage, headshots, falloff, line of sight, fire-rate/ammo/reload enforcement, rockets and splash, spawn protection, friendly fire, kill/respawn/match flow, speed-hack/teleport/fly/wall-clip rejection, malformed input, room codes/capacity/reconnect/cleanup, socket flow with a fake Socket.IO, flood limiting.
**Checked without a browser:** every client file parses, every import resolves, and the weapon models/viewmodel/effects/remote-player/combat code runs against a stubbed three.js.
**NOT tested (no browser, no network in the build environment):** real WebGL rendering and visual polish, audio playback, pointer lock, real Socket.IO traffic between two machines, the Render deployment, and gameplay feel/balance. Expect to do a first-run pass: open the game, create a room, join from a second tab, shoot, slide, reload, then adjust `shared/config.js`. If something is visually off (weapon position, scale), the offsets live in `public/js/weaponModels.js` (`hip`/`ads` per weapon).

## Troubleshooting
- *"Connecting…" forever:* free server is waking; wait up to a minute. Check `/healthz`.
- *Mouse not captured:* click the page, or press Resume in the menu.
- *No sound:* browsers need a click first; click once. Check the volume sliders in Settings → Audio.
- *"Room does not exist":* the code is wrong or the server restarted; create a new room.
- *Low FPS:* Settings → Video → Medium/Low.
