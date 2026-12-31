// Settings live in the user's app data folder, so updates never touch them.
const fs = require('fs');

const bool = (fallback) => ({ fallback, clean: (v) => (typeof v === 'boolean' ? v : fallback) });
const number = (fallback, min, max) => ({ fallback, clean: (v) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback) });
const choice = (fallback, ...options) => ({ fallback, clean: (v) => (options.includes(v) ? v : fallback) });

const FIELDS = {
  theme: choice('dark', 'dark', 'light', 'system'),
  look: choice('solid', 'solid', 'glass'),
  glassOpacity: number(55, 15, 95),
  accent: { fallback: '#30d158', clean: (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : '#30d158') },
  scale: number(1, 0.8, 1.6),
  position: choice('center', 'left', 'center', 'right'),
  offsetY: number(6, 0, 400),
  clock: bool(true),
  clock24h: bool(false),
  battery: bool(true),
  music: bool(true),
  musicBars: bool(true),
  volume: bool(true),
  notifications: bool(true),
  doNotDisturb: bool(false),
  privacy: bool(true),
  systemLoad: bool(true),
  clipboard: bool(true),
  deviceAlerts: bool(true),
  shortcut: bool(true),
  searchEngine: choice('google', 'google', 'bing', 'duckduckgo'),
  focusMinutes: number(25, 5, 120),
  breakMinutes: number(5, 1, 60),
  city: { fallback: '', clean: (v) => (typeof v === 'string' ? v.trim().slice(0, 80) : '') },
  unit: choice('C', 'C', 'F'),
  hideInFullscreen: bool(true),
  hoverDelayMs: number(150, 0, 2000),
  volumePopupMs: number(1500, 300, 10000),
  notificationSeconds: number(5, 2, 60),
  autoUpdate: bool(false),
};

function clean(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return Object.fromEntries(Object.entries(FIELDS).map(([key, f]) => [key, f.clean(source[key])]));
}

function load(file) {
  try {
    return clean(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return clean({}); // first start, or a damaged file
  }
}

// The to-do list is kept next to the settings.
function cleanTasks(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((t) => t && typeof t.text === 'string' && t.text.trim()).slice(0, 200)
    .map((t) => ({
      text: t.text.trim().slice(0, 300), done: t.done === true,
      // a reminder: when, every how many days, and whether it has already popped up
      ...(Number.isFinite(t.due) && t.due > 0 && { due: t.due, ...([1, 7].includes(t.every) && { every: t.every }), ...(t.rang === true && { rang: true }) }),
    }));
}
// Favorites in the search tab.
function cleanPins(list) {
  if (!Array.isArray(list)) return [];
  const ok = (p) => p && ['app', 'folder', 'web'].includes(p.kind) && typeof p.target === 'string' && p.target && p.target.length < 1000 && !/[\t\r\n"]/.test(p.target) && typeof p.name === 'string';
  return list.filter(ok).slice(0, 24).map((p) => ({ kind: p.kind, target: p.target, name: p.name.trim().slice(0, 80) || p.target }));
}
function loadList(file, clean) {
  try { return clean(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { return []; }
}
const loadTasks = (file) => loadList(file, cleanTasks);
const loadPins = (file) => loadList(file, cleanPins);

function save(file, data) {
  fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2) + '\n'); // never leave a half-written file
  fs.renameSync(file + '.tmp', file);
}

module.exports = { clean, load, save, cleanTasks, loadTasks, cleanPins, loadPins };
