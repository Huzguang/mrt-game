# MRT Team Challenge

A team party game on the Singapore MRT and LRT map. Station names are hidden; teams race to name them.

- **Join by QR code or link.** The host opens the game on a laptop or TV and gets a room code, QR code and link. Players join on their phones with a name.
- **Auto teams.** The host sets the number of teams and the min and max per team, and picks an even split (10 players → 4-3-3) or fill-to-max (4-4-2). Players can be moved or removed by hand. Late joiners go to the smallest team.
- **Relay mode.** Teams take turns, rotating through each team's players. The player on turn gets one guess within the turn time (default 10 s); nobody else can guess. Correct = 1 point and the station is revealed to everyone. The station is either chosen at random or picked by the player.
- **Free-for-all mode.** Everyone guesses at once with unlimited tries on any station in play. A team's finds are shown only to that team.
- **Host settings.** Game length, lines in play (NS, EW, NE, CC, DT, TE, LRT), relay turn time and station choice.
- **Scores.** Live scoreboard on the host screen and on phones, then a results screen with an option to show every answer.

## How it works

It is a static site with no build step. The host's browser is the referee: it keeps the game state, checks guesses, runs the clocks and sends updates to players over [Supabase Realtime](https://supabase.com/docs/guides/realtime) (broadcast and presence only, no database tables). Keep the host tab open and visible during a game; reloading it resumes the game.

Without Supabase keys the game runs in **demo mode**: the host and players must be tabs in the same browser on one computer. Handy for trying it out.

## Setup

1. **Supabase (free):** create a project at <https://supabase.com/dashboard>. Open **Project Settings → API** (or the **Connect** button) and copy the **Project URL** and the **publishable / anon key**.
2. Paste both into [`js/config.js`](js/config.js) and commit. The publishable key is designed to be public in browser code.
3. **Hosting (free):** the site is plain files, so any static host works. With GitHub Pages: make the repository public, then **Settings → Pages → Deploy from a branch → `main` / `/ (root)`**. The game will be at `https://<user>.github.io/mrt-game/`.

Free-tier Supabase allows 200 concurrent connections and 100 messages per second, which covers a party of a few dozen players. Players check wrong guesses on their own phone and only send correct ones, to keep traffic low.

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000/?host  (host) and the join link in other tabs
```

## Files

- `index.html`, `js/app.js`: landing page and routing (`?host=CODE`, `?room=CODE`)
- `js/host.js`: host screen and game engine
- `js/play.js`: player screen
- `js/map.js`: map pan/zoom, station markers and name reveals
- `js/data.js`: lines, station loading, guess checking
- `js/net.js`, `js/config.js`: realtime transport (Supabase, or same-device demo)
- `assets/map.svg`, `assets/stations.json`: the network map with station names marked, and the 187 stations
- `js/vendor/qrcode.js`: QR code generator (MIT, Kazuhiko Arase)

Note: team-only reveals in Free-for-all are enforced by each phone's app, not by the server, so a determined player with browser dev tools could peek. Fine for a party game.
