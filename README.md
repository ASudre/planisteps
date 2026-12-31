# Planisteps

Plan your trips. Each trip is a Google calendar, each step an event.
There is no server and no database.

## Google setup (once)

1. Open <https://console.cloud.google.com/> with your personal account and create a project.
2. **APIs & Services → Library**: enable **Google Calendar API** and **Google Drive API**.
3. **Google Auth Platform**: fill in the app name and contact email, choose **External**
   and keep the app in **Testing**.
4. **Audience → Test users**: add yourself.
5. **Clients → Create client → Web application**. Under **Authorized JavaScript origins**
   add `http://localhost:5173` (and later the address where you host the app).
6. Copy `.env.example` to `.env.local` and paste the client ID into it.

## Run

    npm install
    npm run dev     # http://localhost:5173
    npm test
    npm run build

Each push to `main` is tested and published to <https://asudre.github.io/planisteps/> by GitHub Actions.
The client ID comes from the repository variable `VITE_GOOGLE_CLIENT_ID`.

For the hosted version, also add `https://asudre.github.io` to the authorized JavaScript origins.
Phone testing needs it: Google sign-in does not accept a local network address.

## MCP server

Lets a local AI app (Claude Code, Claude Desktop) read and change your trips. Changes are applied
at once, for everyone the trip is shared with. Files can't be added or removed this way.

1. In the same Google Cloud project: **Clients → Create client → Desktop app**. Download its JSON
   to `~/.config/planisteps/client.json`.
2. `npm run mcp:login`, then open the address it prints.
3. In the project folder:
   `claude mcp add --scope user planisteps -- "$PWD/node_modules/.bin/tsx" "$PWD/mcp/server.ts"`

While the Google app is in **Testing**, the sign-in expires after 7 days: run step 2 again.

## Status

- [x] Sign-in, trips, steps (add, edit, delete)
- [x] Map and timeline (map by OpenStreetMap, place search by Nominatim)
- [x] File attachments
- [x] Shared trips and trip settings

## Sharing a trip

Open the trip, then **Settings → People** to invite, list and remove. It handles both the
calendar and the files folder. Each person must also be a test user of the Google Cloud project.
- [x] Online hosting
