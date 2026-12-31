const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const COLOURS = { Green: '#30d158', Blue: '#0a84ff', Purple: '#bf5af2', Pink: '#ff375f', Orange: '#ff9f0a', Yellow: '#ffd60a', Teal: '#40c8e0' };
const LABELS = {
  glassOpacity: (v) => 100 - v + '%', scale: (v) => Math.round(v * 100) + '%', offsetY: (v) => v + ' px',
  hoverDelayMs: (v) => (v ? v / 1000 + ' s' : 'at once'), notificationSeconds: (v) => v + ' s', volumePopupMs: (v) => v / 1000 + ' s',
  focusMinutes: (v) => v + ' min', breakMinutes: (v) => v + ' min',
};
const CHECKS = [...$$('input[type=checkbox]')].filter((e) => e.id !== 'startup');

let typing;
const after = (ms, fn) => { clearTimeout(typing); typing = setTimeout(fn, ms); };

function section(name) {
  $$('nav button').forEach((b) => b.classList.toggle('on', b.dataset.section === name));
  $$('section').forEach((s) => s.classList.toggle('on', s.id === name));
}

// "Transparency" is the opposite of the stored opacity.
const convert = (e, v) => ('invert' in e.dataset ? Number(e.min) + Number(e.max) - v : v);

for (const [name, value] of Object.entries(COLOURS)) {
  const b = document.createElement('button');
  b.style.background = b.value = value;
  b.title = name;
  b.setAttribute('aria-label', name);
  b.addEventListener('click', () => window.panel.change({ accent: value }));
  $('#colours').append(b);
}
$$('nav button').forEach((b) => b.addEventListener('click', () => section(b.dataset.section)));
$$('.pick').forEach((p) => p.addEventListener('click', (e) => { if (e.target.value) window.panel.change({ [p.dataset.key]: e.target.value }); }));
CHECKS.forEach((e) => e.addEventListener('change', () => window.panel.change({ [e.id]: e.checked })));
$$('input[type=range]').forEach((e) => e.addEventListener('input', () => window.panel.change({ [e.id]: convert(e, Number(e.value)) })));
$('#city').addEventListener('input', (e) => after(700, () => window.panel.change({ city: e.target.value })));
$('#startup').addEventListener('change', (e) => window.panel.startup(e.target.checked));
$('#allow').addEventListener('click', () => window.panel.privacySettings());
$('#u-action').addEventListener('click', (e) => window.panel.update(e.target.dataset.action));

function showUpdate(u) {
  const views = {
    idle: ['Updates', 'Isle06 looks for a new version every few hours.', 'check', 'Check for updates'],
    checking: ['Checking for updates...', 'This only takes a moment.', '', 'Checking...'],
    none: ['Isle06 is up to date', u.message || 'You have the newest version.', 'check', 'Check again'],
    available: [`Version ${u.version} is available`, 'Download it when it suits you.', 'download', 'Download'],
    downloading: [`Downloading version ${u.version}`, `${u.percent}% done. You can keep working.`, '', 'Downloading...'],
    ready: [`Version ${u.version} is ready`, 'Isle06 restarts by itself. This takes a few seconds.', 'install', 'Restart and install'],
    error: ['The update did not work', u.message, 'check', 'Try again'],
  };
  const [title, text, action, button] = views[u.status];
  $('#u-title').textContent = title;
  $('#u-text').textContent = text;
  $('#u-action').textContent = button;
  $('#u-action').dataset.action = action;
  $('#u-action').disabled = !action;
  $('#u-meter').hidden = u.status !== 'downloading';
  $('#u-meter div').style.width = u.percent + '%';
  $('#badge').hidden = !['available', 'ready'].includes(u.status);
  $('#version').textContent = u.current;
}

window.panel.onSection(section);
window.panel.onState(({ settings: s, update, weather, dark, startup, access }) => {
  document.documentElement.className = dark ? 'dark' : '';
  $$('.pick').forEach((p) => p.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.value === s[p.dataset.key])));
  $$('#colours button').forEach((b) => b.classList.toggle('on', b.value === s.accent));
  CHECKS.forEach((e) => { e.checked = s[e.id]; });
  $$('input[type=range]').forEach((e) => {
    if (document.activeElement !== e || !e.matches(':active')) e.value = convert(e, s[e.id]);
    e.nextElementSibling.textContent = LABELS[e.id](s[e.id]);
  });
  if (document.activeElement !== $('#city')) $('#city').value = s.city;
  $('#weather-text').textContent = !s.city ? 'Enter a city to turn it on. Only the city is sent, to open-meteo.com.'
    : !weather ? 'Looking it up...' : weather.error || `${weather.place}: ${weather.temp}\u00B0, ${weather.text}`;
  $('#glass-line').hidden = s.look !== 'glass';
  $('#startup').checked = startup;
  $('#access').hidden = !s.notifications || access === 'Allowed' || access === 'unknown';
  $('#auto-text').textContent = s.autoUpdate ? 'New versions download by themselves. You choose when to install.' : 'You choose when to download a new version.';
  showUpdate(update);
});
