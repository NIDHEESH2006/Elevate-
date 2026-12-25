# ElevateIQ (v0.3)

Smart lift calling for a 20-floor building with 2 lifts, with a Node backend and real logins.

## Run
1. Install Node.js 18 or newer.
2. In this folder: `node server.js`
3. Open http://localhost:3000

The first run prints the owner password once (username `owner`) and the KONE admin password once (username `kone`). If you lose one, stop the server, delete `data.json` (this removes all accounts) and start again.

## KONE admin and 3D view
- KONE admin adds and removes owners by Gmail. Buildings are not separated yet: every owner manages the same residents and lifts.
- Resident, owner and KONE screens show a live 3D view of both lifts (three.js, needs internet).
- For Google sign-in, set `GOOGLE_CLIENT_ID` before starting the server.

## Use from phones
Join the same Wi-Fi, run `ipconfig` on the PC, and open `http://<PC IPv4 address>:3000`. Allow Node through Windows Firewall on private networks.

## Files
- `server.js` API, logins and sessions
- `lift.js` lift and priority-queue simulator
- `store.js` saved data (`data.json`)
- `index.html`, `style.css`, `app.js` screens
- `lift3d.js` 3D lift view

## Limits
Lifts are simulated. There is no HTTPS, so use it on a trusted network only and do not put it on the internet. Restarting signs everyone out and clears active requests.

## Next
HTTPS and hosting, a database, password reset, ESP32 sensors.
