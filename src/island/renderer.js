const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const setText = (s, value) => $$(s).forEach((e) => { if (e.textContent !== value) e.textContent = value; });
const show = (s, on) => $$(s).forEach((e) => e.classList.toggle('off', !on));
const root = document.documentElement, pill = $('#pill');

const state = {
  settings: null, media: { has: false }, battery: null, level: 0, muted: false, privacy: { mic: '', camera: '' },
  queue: [], note: null, chip: null, hover: false, dragging: null, volumePopup: false, visible: true, mode: '',
  song: { at: 0, position: 0, duration: 0, seek: false }, timer: null, picking: false, tab: 'home', typing: false, byKey: false,
};
const timers = {};
const after = (name, ms, fn) => { clearTimeout(timers[name]); timers[name] = setTimeout(fn, ms); };
const cancel = (name) => clearTimeout(timers[name]);
// Focus time also keeps notifications away, without touching the setting.
const quiet = () => state.settings.doNotDisturb || !!(state.timer && state.timer.phase === 'Focus' && !state.timer.paused);

// ------------------------------------------------------------------ layout
function update() {
  const s = state.settings;
  if (!s) return;
  const mode = state.note ? 'notify' : state.hover || state.dragging ? 'open' : state.chip ? 'chip' : state.volumePopup ? 'volume' : 'idle';
  const music = s.music && state.media.has, playing = music && state.media.playing;
  const mic = s.privacy && state.privacy.mic, cam = s.privacy && state.privacy.camera;
  show('.time, .date', s.clock);
  show('.battery', s.battery && state.battery && state.battery.has);
  show('#idle .music', playing);
  show('#song', music);
  show('.progress', state.song.duration > 0);
  show('.sound', s.volume);
  show('.mic', mic);
  show('.cam', cam);
  show('#idle .dots, .using', mic || cam);
  setText('#using', [mic && `Microphone: ${mic}`, cam && `Camera: ${cam}`].filter(Boolean).join('  ·  '));
  show('#idle .countdown, #running', state.timer);
  show('#presets', state.picking && !state.timer);
  const t = state.timer;
  $('#c-timer').classList.toggle('active', (!!t && !t.up && !t.phase) || state.picking);
  $('#c-stopwatch').classList.toggle('active', !!t && t.up);
  $('#c-focus').classList.toggle('active', !!t && !!t.phase);
  $('#c-dnd').classList.toggle('active', quiet());

  if (mode !== state.mode) {
    if (mode === 'open') { window.island.command('open'); progress(); }
    if (state.mode === 'open') { cancel('progress'); state.picking = false; window.island.closed(); }
    state.mode = mode;
    window.panels.shown(mode === 'open');
    pill.classList.toggle('large', mode === 'open' || mode === 'notify');
    $$('section').forEach((e) => e.classList.toggle('on', e.id === mode));
  }
  const box = $('#' + mode), width = Math.max(60, box.offsetWidth), height = box.offsetHeight;
  reshape(width, height);
  pill.style.width = width + 'px';
  pill.style.height = height + 'px';
  pill.style.borderRadius = Math.min(height / 2, 26) + 'px';
  bars(playing && s.musicBars && state.visible && (mode === 'idle' || mode === 'open'));
}

// While the pill moves, the window must cover both sizes and the small overshoot.
const area = { w: 0, h: 0 };
function reshape(w, h) {
  if (w === area.w && h === area.h) return;
  const now = pill.getBoundingClientRect();
  window.island.shape(Math.max(now.width, area.w, w) * 1.1, Math.max(now.height, area.h, h) * 1.1);
  area.w = w;
  area.h = h;
  after('shape', 450, () => window.island.shape(w, h));
}

// Only the bars you can see move, a few times per second.
function bars(on) {
  if (on === !!timers.bars) return;
  clearInterval(timers.bars);
  timers.bars = null;
  const draw = (e, fn) => e.querySelectorAll('.bars i').forEach((i) => { i.style.transform = `scaleY(${fn()})`; });
  if (on) timers.bars = setInterval(() => draw($('#' + state.mode), () => (0.25 + Math.random() * 0.75).toFixed(2)), 250);
  else draw(document, () => 0.2);
}

function clock() {
  const now = new Date(), h24 = state.settings && state.settings.clock24h;
  setText('.time', now.toLocaleTimeString([], { hour: h24 ? '2-digit' : 'numeric', minute: '2-digit', hour12: !h24 }));
  setText('.date', now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }));
  after('clock', 60000 - (Date.now() % 60000) + 30, clock);
  update();
}

const time = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0');
};

// ------------------------------------------------------------------- music
function progress() {
  const { at, position, duration } = state.song;
  if (!duration) return;
  const now = Math.min(duration, position + (state.media.playing ? Date.now() - at : 0));
  if (state.dragging !== 'seek') {
    $('#seek div').style.width = (now / duration) * 100 + '%';
    setText('#elapsed', time(now));
  }
  setText('#total', time(duration));
  if (state.media.playing && (state.mode === 'open' || state.hover)) after('progress', 1000, progress);
}
function setSong(m) { state.song = { at: Date.now(), position: m.position || 0, duration: m.duration || 0, seek: !!m.seek }; progress(); }

function volume() {
  const v = state.muted ? 0 : state.level;
  $$('#volume .track div, #level div').forEach((e) => { e.style.width = v * 100 + '%'; });
  setText('.vol-num', String(Math.round(v * 100)));
  setText('.vol-icon', state.muted ? '\uE74F' : v < 0.01 ? '\uE992' : v < 0.34 ? '\uE993' : v < 0.67 ? '\uE994' : '\uE995');
}

// ------------------------------------------------- notifications and chips
// A new notification waits while you are using the open island, so buttons
// never change under the mouse.
function nextNote() {
  if (state.note || state.hover || !state.queue.length) return;
  const n = state.note = state.queue.shift();
  $('#n-app').textContent = n.app;
  $('#n-title').textContent = n.title;
  $('#n-body').textContent = n.body;
  $('#n-body').hidden = !n.body;
  show('#n-actions', n.reminder);
  if (!n.reminder) after('note', state.settings.notificationSeconds * 1000, closeNote); // a reminder waits for you
  update();
}
function closeNote() {
  if (over && timers.held !== 'done') { timers.held = 'waiting'; return; } // still being read
  state.note = null;
  timers.held = null;
  cancel('note');
  nextNote();
  update();
}
function queueNote(n) {
  const others = state.queue.filter((q) => !q.reminder);
  if (others.length >= 5) state.queue.splice(state.queue.indexOf(others[0]), 1); // keep the newest, a burst must not block the island
  state.queue.push(n);
  nextNote();
}
function chip(icon, text, ms = 3000, click) {
  state.chip = { click };
  $('#chip-icon').textContent = icon;
  $('#chip-text').textContent = text;
  after('chip', ms, closeChip);
  update();
}
function closeChip() { state.chip = null; cancel('chip'); update(); }

const onlyReminders = () => { state.queue = state.queue.filter((q) => q.reminder); };

// ------------------------------------------------------------------- timer
// Without minutes it is a stopwatch, and "end" is when it started. With a
// phase it is a focus timer, which goes from focus to break and back.
function startTimer(minutes, phase = '', round = 1) {
  state.timer = { end: Date.now() + minutes * 60000, left: 0, paused: false, up: !minutes, phase, round };
  if (phase === 'Focus') onlyReminders();
  state.picking = false;
  setText('#phase', phase && `${phase} ${round}`);
  tickTimer();
}
const startFocus = (round = 1) => startTimer(state.settings.focusMinutes, 'Focus', round);
function tickTimer() {
  const t = state.timer;
  cancel('timer');
  if (!t) return update();
  const left = t.paused ? t.left : t.end - Date.now();
  if (left <= 0 && !t.up) {
    state.timer = null;
    window.island.beep();
    if (t.phase === 'Focus') {
      startTimer(state.settings.breakMinutes, 'Break', t.round);
      return chip('\uEC32', `Well done. Take a ${state.settings.breakMinutes} minute break`, 8000);
    }
    if (t.phase) { startFocus(t.round + 1); return chip('\uF272', 'Break is over, back to focus', 8000); }
    return chip('\uE916', 'Time is up', 30000);
  }
  setText('.countdown', t.up ? time(-left) : time(left + 999)); // round up, so 5:00 is shown for the first second
  show('#add', !t.up);
  $('#pause').textContent = t.paused ? 'Resume' : 'Pause';
  if (!t.paused) after('timer', (t.up ? 1000 + (left % 1000) : left % 1000) + 5, tickTimer);
  update();
}

// ---------------------------------------------------------------- messages
const handlers = {
  settings({ settings, dark, awake }) {
    state.settings = settings;
    area.w = 0; // the scale may have changed
    root.className = [dark ? 'dark' : 'light', settings.look === 'glass' && 'glass', 'at-' + settings.position].filter(Boolean).join(' ');
    root.style.setProperty('--accent', settings.accent);
    root.style.setProperty('--alpha', settings.look === 'glass' ? settings.glassOpacity / 100 : 1);
    $('#c-awake').classList.toggle('active', awake);
    if (quiet() || !settings.notifications) onlyReminders();
    window.panels.settings();
    clock();
  },
  visible({ on }) { state.visible = on; update(); },
  tick() { clock(); tickTimer(); },
  media(m) {
    state.media = m;
    setText('.title', m.title || '');
    setText('.artist', m.artist || '');
    $('#play').textContent = m.playing ? '\uE769' : '\uE768';
    setSong(m);
    update();
  },
  timeline(m) { if (state.dragging !== 'seek') { setSong(m); update(); } },
  art({ url }) {
    const img = $('.art img');
    img.hidden = !url;
    if (url) img.src = url; else img.removeAttribute('src');
    $('.art .bars').hidden = !!url;
  },
  battery(b) {
    const before = state.battery;
    state.battery = b;
    setText('.pct', b.percent + '%');
    $$('.cell div').forEach((e) => { e.style.width = b.percent + '%'; });
    $$('.battery').forEach((e) => { e.classList.toggle('plugged', b.plugged); e.classList.toggle('low', b.percent <= 20); });
    if (before && before.has && b.has && state.settings && state.settings.battery) {
      if (b.plugged && !before.plugged) chip('\uE945', `Charging  ${b.percent}%`);
      else if (!b.plugged && [20, 10].some((n) => b.percent <= n && before.percent > n)) chip('\uE996', `Low battery  ${b.percent}%`, 6000);
      else if (b.plugged && b.percent === 100 && before.percent < 100) chip('\uE945', 'Fully charged');
    }
    update();
  },
  privacy(p) { state.privacy = p; update(); },
  volume({ level, muted, quiet }) {
    if (state.dragging === 'level') return;
    const changed = Math.abs(level - state.level) > 0.0015 || muted !== state.muted;
    state.level = level;
    state.muted = muted;
    volume();
    if (changed && !quiet && state.settings && state.settings.volume) {
      state.volumePopup = true;
      after('volume', state.settings.volumePopupMs, () => { state.volumePopup = false; update(); });
      update();
    }
  },
  notification(n) {
    if (state.settings && state.settings.notifications && !quiet()) queueNote(n);
  },
  update({ status, version }) {
    const text = status === 'ready' ? `Isle06 ${version} is ready to install` : `Isle06 ${version} is available`;
    chip('\uE896', text, 12000, () => window.island.settings('updates'));
  },
  toggle() { // the keyboard shortcut goes to search, and away again
    if (state.hover && state.typing && state.tab === 'search') return closeOpen();
    if (state.note) {
      if (state.note.reminder) state.queue.unshift(state.note); // comes back afterwards
      state.note = null;
      cancel('note');
    }
    open();
    state.byKey = true;
    window.panels.open('search');
    after('unfocused', 10000, () => { if (state.byKey && !over && !document.hasFocus()) closeOpen(); });
  },
  leave,
};
window.island.onMessage((m) => { if (handlers[m.type]) handlers[m.type](m); });

// ------------------------------------------------------------------- mouse
let over = false;
function closeOpen() {
  window.panels.stopTyping();
  state.byKey = false;
  state.hover = false;
  nextNote();
  update();
}
function open() {
  cancel('hover');
  if (state.note || state.hover) return;
  state.hover = true;
  update();
}
function enter() {
  if (over) return;
  over = true;
  window.island.hit(true);
  cancel('leave');
  if (!state.chip) after('hover', state.settings ? state.settings.hoverDelayMs : 150, open);
}
function leave() {
  // half-typed text, and search opened with the keyboard, do not depend on the mouse
  if (!over || state.dragging || (state.typing && (state.byKey || document.activeElement.value))) return;
  over = false;
  window.island.hit(false);
  cancel('hover');
  if (state.note && timers.held === 'waiting') after('note', 600, closeNote);
  after('leave', 250, closeOpen);
}
document.addEventListener('mousemove', (e) => (pill.contains(e.target) ? enter() : leave()));
root.addEventListener('mouseleave', leave);
document.addEventListener('contextmenu', (e) => { e.preventDefault(); window.island.menu(); });

function setLevel(v) {
  state.level = Math.min(1, Math.max(0, v));
  state.muted = false;
  volume();
  window.island.command('volume', state.level);
}
document.addEventListener('wheel', (e) => {
  if (!e.target.closest('.list') && state.settings && state.settings.volume && e.deltaY) setLevel(state.level - Math.sign(e.deltaY) * 0.02);
}, { passive: true });

function slider(id, move, done, el = $('#' + id)) {
  const at = (e) => { const r = el.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  let last = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (id === 'seek' && !state.song.seek)) return;
    state.dragging = id;
    el.setPointerCapture(e.pointerId);
    move(last = at(e));
  });
  el.addEventListener('pointermove', (e) => { if (state.dragging === id) move(last = at(e)); });
  el.addEventListener('lostpointercapture', (e) => {
    state.dragging = null;
    if (done) done(last);
    if (!pill.contains(document.elementFromPoint(e.clientX, e.clientY))) leave();
    update();
  });
}
slider('level', setLevel);
slider('bright', (v) => window.panels.setBrightness(v));
slider('seek', (v) => {
  $('#seek div').style.width = v * 100 + '%';
  setText('#elapsed', time(v * state.song.duration));
}, (v) => {
  setSong({ ...state.song, position: v * state.song.duration });
  window.island.command('seek', v * state.song.duration);
});

const click = (s, fn) => $(s).addEventListener('click', fn);
for (const id of ['prev', 'play', 'next', 'mute']) click('#' + id, () => window.island.command(id));
click('#idle', open);
click('#volume', open);
const dismiss = () => { timers.held = 'done'; closeNote(); };
click('#notify', dismiss);
click('#chip', () => { const c = state.chip; closeChip(); if (c && c.click) c.click(); });
click('#c-timer', () => { if (state.timer) window.panels.open('home'); else { state.picking = !state.picking; update(); } });
click('#c-stopwatch', () => { if (!state.timer) startTimer(0); window.panels.open('home'); });
click('#c-focus', () => { if (!state.timer) startFocus(); window.panels.open('home'); });
click('#c-dnd', () => window.island.toggle('doNotDisturb'));
click('#c-awake', () => window.island.toggle('awake'));
click('#a-settings', () => window.island.settings());
$$('#presets button').forEach((b) => b.addEventListener('click', () => { startTimer(Number(b.dataset.min)); window.panels.open('home'); }));
click('#add', () => { const t = state.timer; if (!t) return; t.end += 60000; t.left += 60000; tickTimer(); });
click('#cancel', () => { state.timer = null; tickTimer(); });
click('#pause', () => {
  const t = state.timer;
  if (!t) return;
  if (t.paused) { t.end = Date.now() + t.left; t.paused = false; } else { t.left = t.end - Date.now(); t.paused = true; }
  tickTimer();
});
