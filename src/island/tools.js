// Search with favorites, and the volume of each app. Both only work while you look at them.
const box = $('#search'), icons = new Map(); // shell name -> picture, null while it is on its way
let apps = [], pins = [], results = [], chosen = 0;

const shellName = (p) => (p.kind === 'app' ? 'shell:AppsFolder\\' + p.target : p.kind === 'folder' ? p.target : '');
// A picture that fills in by itself when Windows has delivered it.
function picture(name, fallback) {
  const url = icons.get(name);
  if (!name || !url) { const e = make('i', 'icon', fallback); if (name) e.dataset.icon = name; return e; }
  const img = make('img');
  img.alt = '';
  img.src = url;
  return img;
}
function wantIcons(names) {
  const missing = [...new Set(names)].filter((n) => n && !icons.has(n));
  if (!missing.length) return;
  if (icons.size > 150) icons.clear(); // pictures that are still shown stay
  missing.forEach((n) => icons.set(n, null));
  window.island.icons(missing);
}
const GLYPH = { app: '\uECAA', folder: '\uE8B7', web: '\uE774', find: '\uE721', sum: '\uE8EF', remind: '\uEA8F' };

// ------------------------------------------------------------------ search
function look() {
  const q = box.value.trim(), list = [];
  if (q) {
    const sum = window.search.calc(q), url = window.search.address(q), remind = window.reminders.parse(q);
    if (sum !== null) list.push({ kind: 'sum', target: String(sum), name: '= ' + sum.toLocaleString('en-US', { maximumFractionDigits: 10 }), note: 'Copy' });
    if (url) list.push({ kind: 'web', target: url, name: url.replace(/^https?:\/\/|\/$/g, ''), note: 'Open' });
    const folders = pins.filter((p) => p.kind !== 'app').map((p) => ({ ...p, id: p.target }));
    for (const a of window.search.rank([...apps, ...folders], q)) list.push({ kind: a.kind || 'app', target: a.id, name: a.name });
    if (remind.due && remind.text) list.push({ kind: 'remind', target: q, name: remind.text, note: 'Remind me ' + window.reminders.label(remind.due, state.settings.clock24h) });
    list.push({ kind: 'find', target: q, name: q, note: 'Search the web' });
  }
  results = list;
  chosen = 0;
  if (state.mode === 'open' && state.tab === 'search') { draw.search(); update(); }
}
function go(r) {
  if (!r) return;
  if (r.kind === 'sum') window.island.copy(r.target);
  else if (r.kind === 'remind') addTask(r.target);
  else window.island.launch(r.kind, r.target);
  closeOpen();
  if (r.kind === 'sum') chip('\uE73E', 'Copied ' + r.target, 1500);
  if (r.kind === 'remind') chip('\uEA8F', r.note.replace('Remind me', 'Reminder set:'), 2500);
}
const pinned = (p) => pins.some((x) => x.kind === p.kind && x.target === p.target);
function togglePin(p) {
  window.island.pins(pinned(p) ? pins.filter((x) => x.target !== p.target) : [...pins, { kind: p.kind, target: p.target, name: p.name }]);
}

draw.search = () => {
  $('#results').replaceChildren(...results.map((r, i) => {
    const e = make('div', i === chosen ? 'item on' : 'item');
    e.append(picture(shellName(r), GLYPH[r.kind]), make('span', '', r.name));
    if (r.note) e.append(make('small', '', r.note));
    if (r.kind === 'app' || r.kind === 'web') {
      const b = make('button', pinned(r) ? 'icon pin active' : 'icon pin', pinned(r) ? '\uE735' : '\uE734');
      b.title = pinned(r) ? 'Remove from favorites' : 'Add to favorites';
      b.setAttribute('aria-label', b.title);
      b.addEventListener('click', (ev) => { ev.stopPropagation(); togglePin(r); });
      e.append(b);
    }
    e.addEventListener('click', () => go(r));
    return e;
  }));
  $('#pins').replaceChildren(...pins.map((p) => {
    const e = make('div', 'file');
    e.title = p.name;
    e.append(picture(shellName(p), GLYPH[p.kind]), make('small', '', p.name), closeButton('Remove from favorites', () => togglePin(p)));
    e.addEventListener('click', () => go(p));
    return e;
  }));
  const typed = results.length > 0;
  show('#results', typed);
  show('#pins', !typed && pins.length);
  show('#pin-row', !typed);
  setText('#pin-hint', pins.length ? '' : 'Find an app or website, then click its star');
  wantIcons((typed ? results : pins).map(shellName));
};
box.addEventListener('input', look);
box.addEventListener('keydown', (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (step && results.length) {
    e.preventDefault();
    chosen = (chosen + step + results.length) % results.length;
    [...$('#results').children].forEach((r, i) => r.classList.toggle('on', i === chosen));
    $('#results').children[chosen].scrollIntoView({ block: 'nearest' });
  }
  if (e.key === 'Enter') go(results[chosen]);
});
click('#pin-folder', () => { window.island.pinFolder(); closeOpen(); });

// ------------------------------------------------------------------- sound
let sound = { outputs: [], apps: [] }, rows = new Map();
function appRow(a) {
  const e = make('div', 'app'), mute = make('button', 'icon'), name = make('span', '', a.name), track = make('div', 'track slider'), number = make('span', 'vol-num');
  mute.append(a.key === 'system' ? make('i', 'icon', '\uE770') : picture(a.key, GLYPH.app));
  mute.title = 'Mute or unmute';
  mute.setAttribute('aria-label', 'Mute ' + a.name);
  name.title = a.name;
  track.append(make('div'));
  e.append(mute, name, track, number);
  const row = { e, level: a.level, muted: a.muted, paint() {
    e.classList.toggle('muted', row.muted);
    track.firstChild.style.width = row.level * 100 + '%';
    number.textContent = String(Math.round(row.level * 100));
  } };
  mute.addEventListener('click', () => { row.muted = !row.muted; row.paint(); window.island.sound('mute', row.muted, a.key); });
  slider('app ' + a.key, (v) => {
    row.level = v;
    row.muted = false;
    row.paint();
    after('app volume', 30, () => window.island.sound('level', row.level, a.key));
  }, null, track);
  return row;
}
draw.sound = () => {
  $('#outputs').replaceChildren(...sound.outputs.map((o) => {
    const e = make('div', o.on ? 'item on' : 'item');
    e.append(make('i', 'icon', /head|ear|bud|airpod/i.test(o.name) ? '\uE7F6' : '\uE7F5'), make('span', '', o.name));
    if (o.on) e.append(make('i', 'icon accent', '\uE73E'));
    e.title = o.name;
    e.addEventListener('click', () => { if (!o.on) window.island.sound('output', o.id); });
    return e;
  }));
  // rows stay in place while only their level changes, so a slider is never pulled away
  if (sound.apps.map((a) => a.key).join('\n') !== [...rows.keys()].join('\n')) {
    rows = new Map(sound.apps.map((a) => [a.key, rows.get(a.key) || appRow(a)]));
    $('#apps').replaceChildren(...[...rows.values()].map((r) => r.e));
  }
  for (const a of sound.apps) Object.assign(rows.get(a.key), { level: a.level, muted: a.muted }).paint();
  show('#no-apps', !sound.apps.length);
  wantIcons(sound.apps.map((a) => a.key).filter((k) => k !== 'system'));
};

window.tools = {
  start() { window.island.apps(); look(); startTyping(box); },
  clear() { box.value = ''; results = []; },
};
Object.assign(handlers, {
  apps(m) { apps = m.apps; if (box.value) look(); },
  pins(m) { pins = m.pins; if (state.tab === 'search') { redraw(); update(); } },
  icon({ name, url }) {
    icons.set(name, url);
    for (const e of $$('i[data-icon]')) if (e.dataset.icon === name) e.replaceWith(picture(name));
  },
  sound(m) {
    if (state.dragging && state.dragging.startsWith('app ')) return;
    sound = m;
    if (state.tab === 'sound') { redraw(); update(); }
  },
});
