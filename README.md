# ElevateIQ (v0.2)

Smart lift calling for a 20-floor building with 2 lifts, with a Node backend and real logins.

## Run
1. Install Node.js 18 or newer.
2. In this folder: `node server.js`
3. Open http://localhost:3000

The first run prints the owner password once (username `owner`). If you lose it, stop the server, delete `data.json` (this removes all accounts) and start again.

## Use from phones
Join the same Wi-Fi, run `ipconfig` on the PC, and open `http://<PC IPv4 address>:3000`. Allow Node through Windows Firewall on private networks.

## Files
- `server.js` API, logins and sessions
- `lift.js` lift and priority-queue simulator
- `store.js` saved data (`data.json`)
- `index.html`, `style.css`, `app.js` screens

## Limits
Lifts are simulated. There is no HTTPS, so use it on a trusted network only and do not put it on the internet. Restarting signs everyone out and clears active requests.

## Next
HTTPS and hosting, a database, password reset, ESP32 sensors.
