// The tabs of the open island. Lists are only drawn while their tab is visible.
const clips = []; // newest first, in memory only
let tasks = [], files = [], monthOffset = 0, brightness = -1, mic = '', lastOutput = null;

const make = (tag, className, text) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};
const closeButton = (label, fn) => {
  const b = make('button', 'x', '\uE711');
  b.setAttribute('aria-label', label);
  b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
  return b;
};

const draw = {
  home() {},
  shelf() {
    $('#files').replaceChildren(...files.map((f) => {
      const e = make('div', 'file');
      e.draggable = true;
      e.title = f.name + '\nDrag it out, or click to show it in its folder';
      const img = make('img');
      img.alt = '';
      if (f.icon.length > 30) img.src = f.icon;
      e.append(img, make('small', '', f.name), closeButton('Remove from shelf', () => window.island.shelf('remove', f.id)));
      e.addEventListener('click', () => window.island.shelf('show', f.id));
      e.addEventListener('dragstart', (ev) => { ev.preventDefault(); window.island.shelf('drag', f.id); });
      return e;
    }));
    show('#files, #shelf-all, #shelf-clear', files.length);
    show('#shelf-empty', !files.length);
  },
  clip() {
    const on = state.settings.clipboard;
    $('#clips').replaceChildren(...clips.map((text, i) => {
      const e = make('div', 'item');
      e.title = 'Click to copy it again';
      e.append(make('span', '', text.trim().replace(/\s+/g, ' ').slice(0, 200)), closeButton('Forget', () => { clips.splice(i, 1); redraw(); }));
      e.addEventListener('click', () => { window.island.copy(text); state.hover = false; chip('\uE73E', 'Copied', 1200); });
      return e;
    }));
    show('#clips, #clip-clear', clips.length);
    show('#clip-empty', !clips.length);
    $('#clip-empty').textContent = on ? 'Text you copy appears here until Isle06 closes.' : 'Clipboard history is turned off in Settings.';
  },
  tasks() {
    $('#tasks').replaceChildren(...tasks.map((t, i) => {
      const e = make('div', t.done ? 'item done' : 'item'), check = make('button', 'check');
      check.setAttribute('aria-label', 'Done');
      e.append(check, make('span', '', t.text));
      if (t.due) e.append(make('small', !t.done && t.due < Date.now() ? 'late' : '', (t.every ? '\u21BB ' : '') + window.reminders.label(t.due, state.settings.clock24h)));
      e.append(closeButton('Delete task', () => { tasks.splice(i, 1); saveTasks(); }));
      e.title = t.text;
      e.addEventListener('click', () => { finish(t); saveTasks(); });
      return e;
    }));
    const left = tasks.filter((t) => !t.done).length;
    show('#task-clear', left < tasks.length);
    hint();
  },
  calendar() {
    const today = new Date(), first = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
    $('#month').textContent = first.toLocaleDateString([], { month: 'long', year: 'numeric' });
    const locale = new Intl.Locale(navigator.language), info = locale.getWeekInfo ? locale.getWeekInfo() : { firstDay: 1 };
    const start = info.firstDay % 7, skip = (first.getDay() - start + 7) % 7, cells = [];
    for (let i = 0; i < 7; i++) cells.push(make('i', '', new Date(2023, 0, 1 + start + i).toLocaleDateString([], { weekday: 'short' }).slice(0, 2)));
    const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    for (let i = 0; i < Math.ceil((skip + length) / 7) * 7; i++) {
      const d = new Date(first.getFullYear(), first.getMonth(), 1 - skip + i);
      const same = d.toDateString() === today.toDateString();
      cells.push(make('span', same ? 'today' : d.getMonth() !== first.getMonth() ? 'other' : '', String(d.getDate())));
    }
    $('#days').replaceChildren(...cells);
    $('#m-today').style.visibility = monthOffset ? '' : 'hidden';
  },
  controls() {
    show('#bright-row', brightness >= 0);
    $('#bright div').style.width = Math.max(0, brightness) + '%';
    $('#bright-num').textContent = String(brightness);
    show('#c-mic', mic);
    $('#c-mic span').textContent = mic === 'off' ? 'Mic muted' : 'Mic on';
    $('#c-mic i').textContent = mic === 'off' ? '\uF781' : '\uE720';
    $('#c-mic').classList.toggle('warn', mic === 'off');
    show('#load', state.settings.systemLoad);
  },
};

// A repeating reminder is never done, it moves on to the next time.
function finish(t) {
  if (t.every && !t.done) { t.due = window.reminders.next(t.due, t.every); delete t.rang; } else t.done = !t.done;
}
// Shows what was understood while you type.
function hint() {
  const r = window.reminders.parse(field.value), left = tasks.filter((t) => !t.done).length;
  const when = r.due && window.reminders.label(r.due, state.settings.clock24h);
  $('#task-count').textContent = when ? `Reminds you: ${/^\d/.test(when) ? 'today ' : ''}${when}${r.every ? (r.every === 1 ? ', every day' : ', every week') : ''}` : tasks.length ? `${left} left` : '';
  $('#task-count').classList.toggle('accent', !!when);
}
function addTask(input) {
  const r = window.reminders.parse(input);
  tasks.unshift({ text: r.text || 'Reminder', done: false, ...(r.due && { due: r.due }), ...(r.every && { every: r.every }) });
  saveTasks();
}

let measuring = false, listening = false;
function redraw() {
  if (!state.settings) return;
  const open = state.mode === 'open', measure = open && state.tab === 'controls' && state.settings.systemLoad;
  if (measure !== measuring) window.island.command((measuring = measure) ? 'load' : 'unload');
  const listen = open && state.tab === 'sound';
  if (listen !== listening) window.island.sound((listening = listen) ? 'on' : 'off');
  $$('.tab').forEach((t) => t.classList.toggle('on', t.id === 't-' + state.tab));
  $$('nav [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === state.tab));
  $('#shelf-count').textContent = files.length || '';
  $('#tasks-left').textContent = tasks.filter((t) => !t.done).length || '';
  if (open) draw[state.tab]();
}
function openTab(name) {
  stopTyping();
  state.tab = name;
  state.picking = false;
  redraw();
  update();
  if (name === 'search') window.tools.start();
}
function saveTasks() { window.island.tasks(tasks); redraw(); update(); }
function closeSoon() { state.hover = false; update(); }

window.panels = {
  open: openTab,
  settings: redraw,
  stopTyping: () => stopTyping(),
  shown(open) { if (!open) { state.tab = 'home'; monthOffset = 0; window.tools.clear(); } redraw(); },
  setBrightness(v) {
    const n = Math.round(v * 100);
    if (n === brightness) return;
    brightness = n;
    draw.controls();
    after('bright', 40, () => window.island.command('brightness', brightness)); // the panel is slow, only send the last value
  },
};

const size = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB/s' : Math.round(n / 1e3) + ' KB/s');
Object.assign(handlers, {
  shelf(m) { files = m.files; redraw(); update(); },
  tasks(m) { tasks = m.tasks; redraw(); update(); },
  reminder({ text, due }) {
    window.island.beep();
    queueNote({ app: 'Reminder  \u00B7  ' + window.reminders.label(due, state.settings && state.settings.clock24h), title: text, body: '', reminder: true, due });
  },
  clip({ text }) {
    if (!state.settings || !state.settings.clipboard) return;
    const old = clips.indexOf(text);
    if (old >= 0) clips.splice(old, 1);
    clips.unshift(text);
    clips.length = Math.min(clips.length, 25);
    if (state.tab === 'clip') { redraw(); update(); }
  },
  controls(m) {
    if (state.dragging !== 'bright') brightness = m.brightness;
    mic = m.mic;
    if (state.tab === 'controls') { redraw(); update(); }
  },
  load({ cpu, ram, down, up }) {
    setText('#s-cpu', `CPU ${cpu}%`);
    setText('#s-ram', `RAM ${ram}%`);
    setText('#s-down', '\u2193 ' + size(down));
    setText('#s-up', '\u2191 ' + size(up));
  },
  weather({ data }) {
    show('.weather', data);
    if (data) {
      setText('.temp', data.temp + '\u00B0');
      setText('#weather', `${data.text}  \u00B7  ${data.high}\u00B0 / ${data.low}\u00B0  \u00B7  ${data.place}`);
    }
    update();
  },
  output({ name }) {
    if (lastOutput && name && name !== lastOutput && state.settings && state.settings.deviceAlerts) {
      chip(/head|ear|bud|airpod/i.test(name) ? '\uE7F6' : '\uE7F5', name);
    }
    lastOutput = name || lastOutput;
  },
});
const oldSettings = handlers.settings;
handlers.settings = (m) => { if (!m.settings.clipboard) clips.length = 0; oldSettings(m); };
show('.weather', false);

$$('nav [data-tab]').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));
click('#shelf-clear', () => window.island.shelf('clear'));
$('#shelf-all').addEventListener('dragstart', (e) => { e.preventDefault(); window.island.shelf('drag', 'all'); });
click('#clip-clear', () => { clips.length = 0; redraw(); update(); });
click('#task-clear', () => { tasks = tasks.filter((t) => !t.done); saveTasks(); });
click('#m-prev', () => { monthOffset--; redraw(); update(); });
click('#m-next', () => { monthOffset++; redraw(); update(); });
click('#m-today', () => { monthOffset = 0; redraw(); update(); });
click('#c-mic', () => window.island.command('micmute'));
click('#c-shot', () => { closeSoon(); window.island.run('screenshot'); });
click('#c-lock', () => { closeSoon(); window.island.run('lock'); });

// ------------------------------------------------------------------ typing
const field = $('#task-new');
function startTyping(el) {
  if (!state.typing) { state.typing = true; window.island.typing(true); }
  if (document.activeElement !== el) el.focus();
}
function stopTyping() {
  if (!state.typing) return;
  state.typing = false;
  document.activeElement.blur();
  window.island.typing(false);
}
// Buttons do not take the keyboard away from what you are typing.
pill.addEventListener('mousedown', (e) => { if (state.typing && !e.target.closest('.field')) e.preventDefault(); });
for (const el of $$('.field')) {
  el.addEventListener('pointerdown', () => startTyping(el));
  el.addEventListener('blur', () => { // also when you click another window
    if (!state.typing) return;
    stopTyping();
    if (pill.matches(':hover')) return;
    if (over) leave(); else after('leave', 250, closeOpen);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (el.value) { el.value = ''; el.dispatchEvent(new Event('input')); } else closeOpen();
  });
}
field.addEventListener('input', () => { hint(); update(); });
field.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !field.value.trim()) return;
  const input = field.value;
  field.value = '';
  addTask(input);
});

// The buttons of a reminder that pops up.
const answer = (change) => (e) => {
  e.stopPropagation();
  const n = state.note, t = n && tasks.find((x) => x.text === n.title && x.due === n.due);
  if (t) { change(t); saveTasks(); }
  dismiss();
};
click('#n-done', answer((t) => { if (!t.done) finish(t); }));
click('#n-snooze', answer((t) => {
  const later = Date.now() + 10 * 60000;
  if (!t.every) { t.due = later; delete t.rang; return; }
  tasks.unshift({ text: t.text, done: false, due: later }); // the repeating one keeps its own time
  finish(t);
}));

// ----------------------------------------------------- dropping files on it
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
document.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  root.classList.add('dropping');
  enter();
  open();
  if (state.mode === 'open' && state.tab !== 'shelf') openTab('shelf');
});
document.addEventListener('dragover', (e) => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = hasFiles(e) ? 'copy' : 'none'; });
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) { root.classList.remove('dropping'); leave(); } });
document.addEventListener('drop', (e) => {
  e.preventDefault();
  root.classList.remove('dropping');
  if (hasFiles(e)) window.island.dropped([...e.dataTransfer.files]);
});
