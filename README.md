# Solarion Archive 0.1

Solarion Archive is a local, web-based archive viewer for personal learning and use on networks where you have permission. It runs only on `127.0.0.1` and starts with a small list of approved websites. It is not configured as a public proxy or a tool for bypassing school, workplace, or network controls.

## What version 0.1 includes

- A dark Solarion interface with an address bar, Back, Forward, Reload, and Home controls.
- A Node.js backend using the established `http-proxy` engine.
- A local-only server on `http://127.0.0.1:4173`.
- An approved-host list, request rate limit, and protections against private or reserved network addresses.
- A sandboxed viewer, so content opened through the proxy cannot control the Solarion interface.

Some modern sites use their own security policies, login flows, or browser features that do not work in an embedded proxy. This first version is best for learning, documentation, and sites you control.

## Run it on Windows

1. Install the free LTS version of Node.js from https://nodejs.org if `node --version` does not show version 20 or later.

2. Open Windows PowerShell.

3. Go to the project folder:

   ```powershell
   cd "C:\Users\Vihaa\Documents\Codex\2026-11-30\referenced-chatgpt-conversation-this-is-an\solarion-proxy"
   ```

4. Install the free project packages:

   ```powershell
   npm install
   ```

5. Start Solarion Archive:

   ```powershell
   npm start
   ```

6. Open this address in your browser:

   ```text
   http://127.0.0.1:4173
   ```

7. Press `Ctrl+C` in PowerShell when you are done.

## Add an approved website

Open `config/allowed-hosts.json` in a text editor. Add the hostname only, without `https://` or a path. Then stop and start Solarion Archive again.

```json
{
  "allowedHosts": [
    "example.com",
    "developer.mozilla.org",
    "my-approved-site.example",
    "*.my-approved-subdomains.example"
  ]
}
```

The `*.` entry permits subdomains only. Keep the list specific. Do not add network addresses, `localhost`, or a broad host simply to make the project an open relay.

## Private hosting with Render

The default configuration is local-only. If you want to access Solarion Archive away from your computer, deploy it as a password-protected private service:

1. Create a private GitHub repository and upload this entire `solarion-archive` folder.
2. Create a Render account at https://render.com, then choose **New** → **Blueprint** and select your GitHub repository.
3. Render reads `render.yaml`. On the environment-variable screen, set `ARCHIVE_PASSWORD` to a long, unique password. Do not add this password to a project file or GitHub.
4. Deploy. Render gives the project an `onrender.com` address. Your browser will ask for the username `solarion` and the password you set.

The deployment keeps the approved-site list and blocks startup if no password is configured. Update the approved destinations by editing `config/allowed-hosts.json`, committing the change, and deploying again.

## Project layout

```text
solarion-archive/
├── config/allowed-hosts.json  Approved destinations
├── public/                    Solarion interface
├── render.yaml                Private Render deployment settings
├── server.js                  Local proxy server
└── package.json               Free Node.js dependencies
```
