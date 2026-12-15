# HSL Next Bus

A responsive widget that displays live HSL bus and metro departures from fixed stops configured in `config.js`. It shows line names, stop names, departure times, and live countdowns, refreshes data every 30 seconds, and has a manual refresh control.

The browser sends departure requests to a small local Node.js server. The server calls the Digitransit HSL GraphQL API and adds the subscription key from its environment; the key is never sent to or stored in browser code.

The widget background photo is “Helsingin päärautatieasema at blue hour” by Leonhard Lenz, dedicated to the public domain under CC0 1.0: https://commons.wikimedia.org/wiki/File:Helsingin_p%C3%A4%C3%A4rautatieasema_at_blue_hour_2022-09-17_04.jpg.

## Important: protect your API key

The earlier version put the API key in `config.js`, which is loaded by the browser. Treat that key as exposed: revoke it and create a new Digitransit key before publishing or continuing to use the project. Removing a key from a file or Git commit does not invalidate it.

Keep the replacement key only in `.env`. That file is excluded by `.gitignore`; never commit it, paste it into `config.js`, or place it in frontend code. If a key has already been pushed to GitHub, revoke it immediately. Deleting it from the latest commit does not remove it from Git history.

## Configure

You need Node.js 20.6 or later. In PowerShell, from the project folder, copy the example files without overwriting existing local configuration:

```powershell
if (-not (Test-Path .\config.js)) {
    Copy-Item .\config.example.js .\config.js
}
if (-not (Test-Path .\.env)) {
    Copy-Item .\.env.example .\.env
}
```

Edit `config.js` with the names and decimal-degree coordinates for the origin and destination, then add the HSL stop IDs you want to display:

```js
fixedStops: [
  { gtfsId: "HSL:1420601", name: "Kulosaari", destination: "Mellunmäki", direction: "fromTo" },
  { gtfsId: "HSL:1420602", name: "Kulosaari", destination: "Tapiola", direction: "toFrom" }
]
```

`gtfsId` and `direction` are required. Use `fromTo` for stops serving the configured FROM → TO journey and `toFrom` for the reverse; the swap button then shows only the matching stops. `name` and `destination` are optional display labels. This file is git-ignored; `config.example.js` contains safe placeholders.

Edit `.env` and set your **new** Digitransit subscription key:

```dotenv
DIGITRANSIT_API_KEY=your_new_key_here
```

Do not add quotes around the value. `.env.example` contains only a placeholder and is safe to commit.

## Run locally

Start the server from the project folder:

```powershell
npm start
```

Open [http://localhost:8765](http://localhost:8765). The server requires `.env` and a configured API key. Stop it with **Ctrl+C**.

## Start automatically at Windows sign-in

The `start-server.vbs` launcher starts the server from the project folder and writes startup output to `%LOCALAPPDATA%\HSLNextBus\startup.log`. The included shortcut should target this launcher's full path and be in your Windows Startup folder.

## Publish on GitHub

Commit the app source, `config.example.js`, `.env.example`, and `README.md`. Do not commit `.env` or `config.js`; both are ignored. Check `git status` before pushing.

GitHub Pages only hosts static files and cannot run this backend securely. Deploy the project to a host that runs Node.js, and set `DIGITRANSIT_API_KEY` as a server-side environment secret in that host's settings. Never put the secret in a GitHub Actions build variable that is embedded into frontend assets. Restrict the key to the required Digitransit API and apply suitable request limits when hosting publicly.
