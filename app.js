// Screens and buttons. All data and rules live on the server.
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const put = (sel, html) => { const el = $(sel); if (el.innerHTML !== html) el.innerHTML = html; };
let mode = 'login', role = null, pax = 1;

async function api(route, body) {
  const res = await fetch('/api/' + route, body && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const out = await res.json();
  if (!res.ok) throw Object.assign(new Error(out.error), { status: res.status });
  return out;
}

function show(id) {
  ['login', 'resident', 'owner', 'kone'].forEach(s => $('#' + s).hidden = s !== id);
  $('#account').hidden = id === 'login';
}

function doors() {
  $('#doors').classList.remove('open');
  setTimeout(() => $('#doors').classList.add('open'), 900);
}

async function refresh() {
  try {
    const state = await api('state');
    if (role !== state.role) { if (!role) doors(); role = state.role; show(role); }
    render(state);
  } catch (e) {
    if (e.status === 401) { role = null; show('login'); }
  }
}

function render(s) {
  window.lift3d?.update(s);
  if (s.role === 'kone') {
    put('#owners', s.owners.map(o =>
      `<div class="item"><span>${esc(o.name || 'Main owner')}${o.building ? ', ' + esc(o.building) : ''}<br><small class="muted">${esc(o.email || 'password login')}</small></span>${o.id === 'owner' ? '' : `<button data-drop="${esc(o.id)}">Remove</button>`}</div>`
    ).join(''));
    return;
  }
  if (s.role === 'owner') {
    put('#approvals', s.pending.map(r =>
      `<div class="item"><span>${esc(r.name)}, ${esc(r.unit)}, floor ${r.floor}</span>
       <span><button data-approve="${esc(r.id)}">Approve</button> <button data-deny="${esc(r.id)}">Deny</button></span></div>`
    ).join('') || '<p class="muted">No one is waiting.</p>');
    put('#residents', s.residents.map(r =>
      `<div class="item"><span>${esc(r.name)}, ${esc(r.unit)}, floor ${r.floor}<br><small class="muted">${esc(r.email || 'password login')}</small></span><button data-remove="${esc(r.id)}">Remove</button></div>`
    ).join('') || '<p class="muted">No residents yet.</p>');
    put('#log', s.log.slice(0, 8).map(l =>
      `<div class="item"><span>${esc(l.text)}</span><small class="muted">${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></div>`
    ).join('') || '<p class="muted">Nothing yet.</p>');
    put('#health', s.cars.map(c =>
      `<div class="item"><span>${c.name}, floor ${c.floor}<br><small class="muted">${c.trips} stops</small></span>
       <span class="${c.brake >= 70 ? 'warn' : ''}">Brake wear ${c.brake.toFixed(0)}%${c.brake >= 70 ? ', book service' : ''}</span></div>`
    ).join(''));
    document.querySelectorAll('[data-limit]').forEach(b => b.classList.toggle('on', +b.dataset.limit === s.limit));
    return;
  }
  const busy = s.requests.some(r => r.status === 'waiting' || r.status === 'coming');
  $('#who').textContent = `Apartment ${s.unit}, floor ${s.floor}`;
  put('#lifts', s.cars.map(c =>
    `<div>${c.name}<b>${c.floor}</b><small class="muted">${c.free} of 8 seats free</small></div>`).join(''));
  $('#pax').textContent = pax;
  $('#up').disabled = !s.left || busy || s.floor === 20;
  $('#down').disabled = !s.left || busy || s.floor === 1;
  $('#left').textContent = s.left ? `${s.left} requests left today` : 'No requests left today. Use the hall buttons.';
  const away = name => Math.abs(s.cars.find(c => c.name === name).floor - s.floor);
  const label = r => ({
    waiting: 'Waiting for free seats', coming: `${r.car} is on the way, ${away(r.car)} floors away`,
    arrived: 'Lift arrived', cancelled: 'Cancelled, request refunded',
  })[r.status];
  put('#mine', s.requests.map(r =>
    `<div class="item"><span>${r.dir}, ${r.pax} rider${r.pax > 1 ? 's' : ''}<br><small class="muted">${label(r)}</small></span>
     ${r.status === 'waiting' || r.status === 'coming' ? '<button data-cancel>Cancel</button>' : ''}</div>`
  ).join('') || '<p class="muted">Nothing yet. Choose a direction above.</p>');
}

async function submit() {
  const password = $('#password').value, username = $('#username').value;
  if (mode === 'login') {
    await api('login', { username, password });
    $('#password').value = '';
    $('#msg').textContent = '';
  } else {
    const out = await api('register', { name: $('#name').value, floor: $('#floor').value, unit: username, password });
    $('#msg').textContent = out.message;
  }
}

document.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  try {
    if (d.mode) {
      mode = d.mode;
      document.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === b));
      $('#extra').hidden = mode !== 'register';
      $('#msg').textContent = '';
      return;
    }
    if (b.id === 'enter') await submit();
    if (b.classList.contains('out')) { await api('logout', {}); doors(); pax = 1; }
    if (b.id === 'less') pax = Math.max(1, pax - 1);
    if (b.id === 'more') pax = Math.min(8, pax + 1);
    if (b.id === 'up') await api('call', { dir: 'Up', pax });
    if (b.id === 'down') await api('call', { dir: 'Down', pax });
    if ('cancel' in d) await api('cancel', {});
    if (d.approve) await api('approve', { id: d.approve });
    if (d.deny) await api('deny', { id: d.deny });
    if (d.remove && confirm('Remove this resident?')) await api('remove', { id: d.remove });
    if (d.drop && confirm('Remove this owner?')) await api('removeOwner', { id: d.drop });
    if (b.id === 'addowner') {
      await api('addOwner', { email: $('#oemail').value, name: $('#oname').value, building: $('#obuilding').value });
      $('#oemail').value = $('#oname').value = $('#obuilding').value = '';
    }
    if (b.id === 'invite') {
      await api('invite', { email: $('#iemail').value, name: $('#iname').value, unit: $('#iunit').value, floor: $('#ifloor').value });
      $('#iemail').value = $('#iname').value = $('#iunit').value = $('#ifloor').value = '';
    }
    if (b.id === 'save') {
      await api('password', { current: $('#current').value, next: $('#next').value });
      $('#current').value = $('#next').value = '';
      alert('Password changed.');
    }
    if (d.limit) await api('limit', { limit: +d.limit });
  } catch (err) {
    if (role) alert(err.message); else $('#msg').textContent = err.message;
  }
  refresh();
});

async function initGoogle() {
  const { googleClientId } = await api('config');
  if (!googleClientId || !window.google) {
    $('#ghint').textContent = 'Google sign-in is not set up yet.';
    return;
  }
  google.accounts.id.initialize({
    client_id: googleClientId,
    callback: async ({ credential }) => {
      try { await api('google', { credential }); $('#msg').textContent = ''; refresh(); }
      catch (err) { $('#msg').textContent = err.message; }
    },
  });
  google.accounts.id.renderButton($('#google'), { theme: 'filled_blue', size: 'large', width: 280, text: 'signin_with' });
}

window.addEventListener('load', initGoogle);
setInterval(refresh, 1000);
refresh();
