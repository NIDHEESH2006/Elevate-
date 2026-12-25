// ElevateIQ backend. No packages needed: node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const lift = require('./lift');
const { data, save } = store;

const sessions = new Map(); // token -> user id
const attempts = new Map(); // ip -> failed logins in the last minute

const hash = (password, salt = crypto.randomBytes(16).toString('hex')) =>
  `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
const matches = (password, saved) =>
  crypto.timingSafeEqual(Buffer.from(hash(password, saved.split(':')[0])), Buffer.from(saved));

if (!data.users.some(u => u.role === 'owner')) {
  const password = process.env.OWNER_PASSWORD || crypto.randomBytes(6).toString('hex');
  data.users.push({ id: 'owner', role: 'owner', approved: true, password: hash(password) });
  save();
  console.log(`\nOwner account created. Username: owner  Password: ${password}\nWrite it down, it is shown only once.\n`);
}

if (!data.users.some(u => u.id === 'kone')) {
  const password = process.env.KONE_PASSWORD || crypto.randomBytes(6).toString('hex');
  data.users.push({ id: 'kone', role: 'kone', approved: true, password: hash(password) });
  save();
  console.log(`\nKONE admin created. Username: kone  Password: ${password}\n`);
}

class Fail extends Error { constructor(status, text) { super(text); this.status = status; } }
const need = (ok, text, status = 400) => { if (!ok) throw new Fail(status, text); };
const clean = v => String(v ?? '').trim().slice(0, 40);

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
let googleKeys = [];
// Checks that a sign-in token was really issued by Google for this app.
async function googleEmail(token) {
  need(CLIENT_ID, 'Google sign-in is not set up.');
  const [head, body, signature] = String(token).split('.');
  const read = part => { try { return JSON.parse(Buffer.from(part, 'base64url')); } catch { throw new Fail(401, 'Invalid Google sign-in.'); } };
  need(signature, 'Invalid Google sign-in.', 401);
  const { kid, alg } = read(head);
  if (!googleKeys.some(k => k.kid === kid)) googleKeys = (await (await fetch('https://www.googleapis.com/oauth2/v3/certs')).json()).keys;
  const jwk = googleKeys.find(k => k.kid === kid);
  need(jwk && alg === 'RS256' && crypto.verify('RSA-SHA256', Buffer.from(`${head}.${body}`),
    crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(signature, 'base64url')), 'Invalid Google sign-in.', 401);
  const p = read(body), email = String(p.email || '').toLowerCase();
  need(p.aud === CLIENT_ID && ['accounts.google.com', 'https://accounts.google.com'].includes(p.iss) && p.exp * 1000 > Date.now(), 'Invalid Google sign-in.', 401);
  need(p.email_verified && (email.endsWith('@gmail.com') || p.hd), 'Use a verified Google account.', 401);
  return email;
}

function startSession(user, res) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, user.id);
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400`);
  return {};
}
function note(text) {
  data.log = [{ at: Date.now(), text }, ...(data.log || [])].slice(0, 20);
  save();
}

function stateFor(user) {
  if (user.role === 'kone') return {
    role: 'kone', cars: lift.cars,
    owners: data.users.filter(u => u.role === 'owner').map(({ id, name, building, email }) => ({ id, name, building, email })),
  };
  if (user.role === 'owner') return {
    role: 'owner', limit: data.limit, cars: lift.cars, log: data.log || [],
    residents: data.users.filter(u => u.role === 'resident' && u.approved).map(({ id, name, unit, floor, email }) => ({ id, name, unit, floor, email })),
    pending: data.users.filter(u => !u.approved).map(({ id, name, unit, floor }) => ({ id, name, unit, floor })),
  };
  return {
    role: 'resident', unit: user.unit, floor: user.floor,
    left: Math.max(0, data.limit - store.used(user.id)),
    cars: lift.cars.map(c => ({ name: c.name, floor: c.floor, free: lift.freeSeats(c) })),
    requests: lift.requests.filter(r => r.user === user.id).slice(-3).reverse(),
  };
}

const routes = {
  register(body) {
    const name = clean(body.name), unit = clean(body.unit), floor = Number(body.floor);
    const password = String(body.password ?? ''), id = unit.toLowerCase();
    need(name && unit && Number.isInteger(floor) && floor >= 1 && floor <= lift.FLOORS, 'Enter name, apartment and floor (1-20).');
    need(password.length >= 8 && password.length <= 100, 'Password needs at least 8 characters.');
    need(!data.users.some(u => u.id === id), 'That apartment already has an account.');
    need(data.users.length < 500, 'No more accounts can be added.');
    data.users.push({ id, role: 'resident', name, unit, floor, approved: false, password: hash(password) });
    save();
    return { message: 'Request sent. The owner has to approve you.' };
  },
  login(body, { ip, res }) {
    need((attempts.get(ip) || 0) < 5, 'Too many tries. Wait a minute.', 429);
    const user = data.users.find(u => u.id === clean(body.username).toLowerCase());
    if (!user?.password || !matches(String(body.password ?? '').slice(0, 100), user.password)) {
      attempts.set(ip, (attempts.get(ip) || 0) + 1);
      throw new Fail(401, 'Wrong username or password.');
    }
    need(user.approved, 'Waiting for the owner to approve you.', 403);
    return startSession(user, res);
  },
  async google(body, { res }) {
    const email = await googleEmail(body.credential);
    const user = data.users.find(u => u.email === email && u.approved);
    need(user, 'This Gmail is not approved yet. Ask building control to add it.', 403);
    return startSession(user, res);
  },
  invite(body, { user }) {
    need(user.role === 'owner', 'Owner only.', 403);
    const email = String(body.email ?? '').trim().toLowerCase().slice(0, 100);
    const name = clean(body.name), unit = clean(body.unit), floor = Number(body.floor), id = unit.toLowerCase();
    need(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && name && unit && id !== 'owner' && Number.isInteger(floor) && floor >= 1 && floor <= lift.FLOORS, 'Enter Gmail, name, apartment and floor (1-20).');
    need(!data.users.some(u => u.email === email && u.id !== id), 'That Gmail is already used.');
    const i = data.users.findIndex(u => u.id === id);
    need(i < 0 || data.users[i].role === 'resident', 'That apartment number is reserved.');
    // A pending sign-up is replaced, so its password never gets approved by accident.
    const keep = i >= 0 && data.users[i].approved ? data.users[i] : {};
    const resident = { ...keep, id, role: 'resident', name, unit, floor, email, approved: true };
    if (i >= 0) data.users[i] = resident; else data.users.push(resident);
    note(`Approved Gmail for apartment ${unit}`);
    return {};
  },
  addOwner(body, { user }) {
    need(user.role === 'kone', 'KONE admin only.', 403);
    const email = String(body.email ?? '').trim().toLowerCase().slice(0, 100);
    const name = clean(body.name), building = clean(body.building), id = `owner:${email}`;
    need(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && name && building, 'Enter Gmail, name and building.');
    need(!data.users.some(u => u.email === email || u.id === id), 'That Gmail is already used.');
    data.users.push({ id, role: 'owner', name, building, email, approved: true });
    note(`KONE added an owner for ${building}`);
    return {};
  },
  removeOwner(body, { user }) {
    need(user.role === 'kone', 'KONE admin only.', 403);
    const i = data.users.findIndex(u => u.id === body.id && u.role === 'owner' && u.id !== 'owner');
    need(i >= 0, 'Owner not found.', 404);
    sessions.forEach((id, token) => { if (id === body.id) sessions.delete(token); });
    note(`KONE removed an owner for ${data.users[i].building}`);
    data.users.splice(i, 1);
    save();
    return {};
  },
  logout(body, { token }) { sessions.delete(token); return {}; },
  call(body, { user }) {
    need(user.role === 'resident', 'Residents only.', 403);
    const { dir } = body, pax = Number(body.pax);
    need(['Up', 'Down'].includes(dir) && Number.isInteger(pax) && pax >= 1 && pax <= lift.CAPACITY, 'Invalid request.');
    need(!(dir === 'Up' && user.floor === lift.FLOORS) && !(dir === 'Down' && user.floor === 1), 'No lift goes that way.');
    need(store.used(user.id) < data.limit, 'No requests left today.');
    need(!lift.requests.some(r => r.user === user.id && lift.isActive(r)), 'You already have a request.');
    store.addUse(user.id, 1);
    lift.addRequest(user.id, user.floor, dir, pax);
    note(`Apartment ${user.unit} called a lift (${dir}, ${pax})`);
    return {};
  },
  cancel(body, { user }) {
    lift.requests.filter(r => r.user === user.id && lift.isActive(r)).forEach(lift.cancelRequest);
    return {};
  },
  password(body, { user, ip }) {
    need((attempts.get(ip) || 0) < 5, 'Too many tries. Wait a minute.', 429);
    const next = String(body.next ?? '');
    need(next.length >= 8 && next.length <= 100, 'New password needs at least 8 characters.');
    need(user.password, 'You sign in with Google, so there is no password to change.');
    if (!matches(String(body.current ?? '').slice(0, 100), user.password)) {
      attempts.set(ip, (attempts.get(ip) || 0) + 1);
      throw new Fail(400, 'Current password is wrong.');
    }
    user.password = hash(next);
    save();
    return {};
  },
  remove(body, { user }) {
    need(user.role === 'owner', 'Owner only.', 403);
    const i = data.users.findIndex(u => u.id === body.id && u.role === 'resident');
    need(i >= 0, 'Resident not found.', 404);
    lift.requests.filter(r => r.user === body.id && lift.isActive(r)).forEach(lift.cancelRequest);
    sessions.forEach((id, token) => { if (id === body.id) sessions.delete(token); });
    note(`Removed apartment ${data.users[i].unit}`);
    data.users.splice(i, 1);
    save();
    return {};
  },
  approve: (body, { user }) => decide(body, user, true),
  deny: (body, { user }) => decide(body, user, false),
  limit(body, { user }) {
    need(user.role === 'owner', 'Owner only.', 403);
    need([3, 4].includes(body.limit), 'Limit must be 3 or 4.');
    data.limit = body.limit;
    save();
    return {};
  },
};

function decide(body, user, ok) {
  need(user.role === 'owner', 'Owner only.', 403);
  const i = data.users.findIndex(u => u.id === body.id && !u.approved);
  need(i >= 0, 'Request not found.', 404);
  note(`${ok ? 'Approved' : 'Denied'} apartment ${data.users[i].unit}`);
  if (ok) data.users[i].approved = true; else data.users.splice(i, 1);
  save();
  return {};
}

const files = { '/': ['index.html', 'text/html'], '/style.css': ['style.css', 'text/css'], '/app.js': ['app.js', 'text/javascript'], '/lift3d.js': ['lift3d.js', 'text/javascript'] };

async function handle(req, res) {
  const url = req.url.split('?')[0];
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method === 'GET' && Object.hasOwn(files, url)) {
      const [file, type] = files[url];
      res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` });
      return res.end(fs.readFileSync(path.join(__dirname, file)));
    }
    const token = /(?:^|; )sid=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1];
    const user = data.users.find(u => u.id === sessions.get(token));
    if (req.method === 'GET' && url === '/api/config') return send(200, { googleClientId: CLIENT_ID });
    if (req.method === 'GET' && url === '/api/state') {
      need(user, 'Sign in.', 401);
      return send(200, stateFor(user));
    }
    const name = url.replace('/api/', '');
    need(req.method === 'POST' && url.startsWith('/api/') && Object.hasOwn(routes, name), 'Not found.', 404);
    need(req.headers['content-type'] === 'application/json', 'Send JSON.', 415);
    need(user || name === 'login' || name === 'register' || name === 'google', 'Sign in.', 401);
    let raw = '';
    for await (const chunk of req) { raw += chunk; need(raw.length < 10000, 'Too large.', 413); }
    let body;
    try { body = JSON.parse(raw || '{}') || {}; } catch { throw new Fail(400, 'Bad JSON.'); }
    send(200, await routes[name](body, { user, token, res, ip: req.socket.remoteAddress }));
  } catch (e) {
    if (!e.status) console.error(e);
    send(e.status || 500, { error: e.status ? e.message : 'Server error.' });
  }
}

setInterval(lift.tick, 1000);
setInterval(() => attempts.clear(), 60000);
const PORT = process.env.PORT || 3000;
http.createServer(handle)
  .on('error', e => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.error(`Port ${PORT} is already in use. Stop the other server (Ctrl+C in its terminal) and try again.`);
    process.exit(1);
  })
  .listen(PORT, () => console.log(`ElevateIQ running at http://localhost:${PORT}`));
