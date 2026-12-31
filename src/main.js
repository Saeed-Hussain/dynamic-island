const { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, Tray, nativeImage, nativeTheme, powerMonitor, powerSaveBlocker, screen, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const settingsStore = require('./settings');
const { createUpdater } = require('./updater');
const { weather } = require('./weather');

const WIDTH = 410, HEIGHT = 360; // room for the largest state; the window is cut down to the pill
const testDir = app.isPackaged ? '' : app.commandLine.getSwitchValue('selftest');

// Fewer processes and smaller caches: the window is tiny, so it needs no GPU.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('in-process-gpu');
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,MediaRouter,HardwareMediaKeyHandling');
app.commandLine.appendSwitch('disable-http-cache');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=64 --max-semi-space-size=1 --optimize-for-size');
app.setPath('userData', path.join(app.getPath('appData'), testDir ? 'Isle06-selftest' : 'Isle06'));
app.setAppUserModelId('com.saeedhussain.isle06');

const settingsFile = path.join(app.getPath('userData'), 'settings.json');
const tasksFile = path.join(app.getPath('userData'), 'tasks.json');
const pinsFile = path.join(app.getPath('userData'), 'pins.json');
const SHORTCUT = 'Control+Alt+Space';
let win, settingsWin, tray, helper, settings, updater;
let quitting = false, restarts = 0, fullscreen = false, locked = false, access = 'unknown', testing = false;
let hoverCheck, awake = null, announced = null, saveTimer;
let shape = { x: 0, y: 0, width: WIDTH, height: HEIGHT };
const shelf = new Map(); // id -> { file, icon }, only paths are kept, never copies
let shelfId = 0, tasks = [], pins = [], weatherTimer, weatherNow = null;
let reminderTimer, trimTimer, typingTimer, appsRead = 0, launched = 0;
const latest = {}; // last message of each kind, replayed when the page (re)loads

function send(message) {
  if (win && !win.isDestroyed()) win.webContents.send('message', message);
}
function sendSettings() {
  send({ type: 'settings', settings, dark: nativeTheme.shouldUseDarkColors, awake: awake !== null });
}
function tellSettingsWindow() {
  if (!settingsWin) return;
  settingsWin.webContents.send('state', {
    settings, access, update: updater.state, weather: weatherNow, dark: nativeTheme.shouldUseDarkColors,
    startup: app.getLoginItemSettings(loginItem()).openAtLogin,
  });
}

// ---------------------------------------------------------------- settings
function changeSettings(change) {
  const before = settings;
  settings = settingsStore.clean({ ...settings, ...change });
  nativeTheme.themeSource = settings.theme;
  if (['scale', 'position', 'offsetY'].some((k) => before[k] !== settings[k])) place();
  applySettings(before);
  sendSettings();
  updateVisibility();
  tellSettingsWindow();
  clearTimeout(saveTimer); // sliders change many times per second
  saveTimer = setTimeout(saveNow, 400);
}
function applySettings(before = {}) {
  if (before.clipboard !== settings.clipboard) command('clip ' + (settings.clipboard ? 'on' : 'off'));
  if (before.shortcut !== settings.shortcut) {
    globalShortcut.unregisterAll();
    if (settings.shortcut) globalShortcut.register(SHORTCUT, () => { if (win.isVisible()) send({ type: 'toggle' }); });
  }
  if (before.city !== settings.city || before.unit !== settings.unit) {
    clearTimeout(weatherTimer);
    if (settings.city) weatherTimer = setTimeout(updateWeather, 800); // wait until typing has stopped
    else showWeather(null);
  }
}
function showWeather(data) {
  weatherNow = data;
  send({ type: 'weather', data: data && !data.error ? data : null });
  tellSettingsWindow();
}
async function updateWeather() {
  const { city, unit } = settings;
  let data;
  try { data = await weather(city, unit); } catch { data = { error: 'The weather is not available right now' }; }
  if (city !== settings.city || unit !== settings.unit) return; // changed meanwhile, a new request is coming
  if (!data.error || !weatherNow || weatherNow.error) showWeather(data); // when offline, keep the last known weather
  clearTimeout(weatherTimer);
  weatherTimer = setTimeout(updateWeather, (data.error ? 10 : 30) * 60000);
}
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try { settingsStore.save(settingsFile, settings); } catch (e) { console.error('settings could not be saved:', e.message); }
}

function loginItem() {
  return app.isPackaged ? { path: process.execPath } : { path: process.execPath, args: [`"${app.getAppPath()}"`] };
}

// ------------------------------------------------------------------ helper
function command(text) {
  if (helper && helper.stdin.writable) helper.stdin.write(text + '\n');
}
function onHelper(message) {
  if (testing) return;
  if (message.type === 'error') return console.error('helper:', message.where, message.message);
  if (message.type === 'access') { access = message.status; return tellSettingsWindow(); }
  if (message.type === 'fullscreen') { fullscreen = message.on; return updateVisibility(); }
  if (message.type === 'icon') {
    const icon = nativeImage.createFromBitmap(Buffer.from(message.data, 'base64'), { width: message.size, height: message.size });
    return send({ type: 'icon', name: message.name, url: icon.toDataURL() });
  }
  if (message.type === 'apps') { // the Start menu also lists web links and uninstallers
    appsRead = Date.now();
    message.apps = message.apps.filter((a) => !/^https?:/i.test(a.id) && !/^uninstall\b/i.test(a.name));
  }
  if (!['notification', 'timeline', 'load', 'clip', 'controls', 'sound', 'apps'].includes(message.type)) latest[message.type] = message;
  send(message);
}
function startHelper() {
  const file = app.isPackaged ? path.join(process.resourcesPath, 'helper.exe') : path.join(app.getAppPath(), 'native', 'helper.exe');
  helper = spawn(file, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  helper.on('error', (e) => console.error('helper could not start:', e.message));
  helper.stdin.on('error', () => {});
  command('clip ' + (settings.clipboard ? 'on' : 'off'));
  readline.createInterface({ input: helper.stdout }).on('line', (line) => {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    onHelper(message);
  });
  helper.on('exit', () => { if (!quitting && restarts++ < 5) setTimeout(startHelper, 2000); });
}
// Starting up and the settings window need far more memory than resting does.
function trimSoon(ms) {
  clearTimeout(trimTimer);
  trimTimer = setTimeout(() => { if (!settingsWin) command('trim ' + app.getAppMetrics().map((p) => p.pid).join(' ')); }, ms);
}

// -------------------------------------------------------------------- menu
function setAwake(on) {
  if (on === (awake !== null)) return;
  if (on) awake = powerSaveBlocker.start('prevent-display-sleep');
  else { powerSaveBlocker.stop(awake); awake = null; }
  sendSettings();
}
function menu() {
  const check = (label, checked, click) => ({ label, type: 'checkbox', checked, click: (i) => click(i.checked) });
  const radio = (label, key, value) => ({ label, type: 'radio', checked: settings[key] === value, click: () => changeSettings({ [key]: value }) });
  const template = [
    { label: 'Settings...', click: () => openSettings() },
    { type: 'separator' },
    { label: 'Theme', submenu: [radio('Dark', 'theme', 'dark'), radio('Light', 'theme', 'light'), radio('Match Windows', 'theme', 'system')] },
    check('Transparent', settings.look === 'glass', (on) => changeSettings({ look: on ? 'glass' : 'solid' })),
    check('Do not disturb', settings.doNotDisturb, (on) => changeSettings({ doNotDisturb: on })),
    check('Keep screen awake', awake !== null, setAwake),
    { type: 'separator' },
    updater.state.status === 'ready'
      ? { label: `Restart and install ${updater.state.version}`, click: () => updater.install() }
      : { label: 'Check for updates...', click: () => { openSettings('updates'); updater.check(); } },
    { label: 'Exit', click: () => app.quit() },
  ];
  return Menu.buildFromTemplate(template);
}
function trayIcon() {
  const size = 32, px = Buffer.alloc(size * size * 4); // a white pill, drawn here to avoid an image file
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = Math.max(0, Math.abs(x - 15.5) - 7.5), dy = y - 15.5;
    const a = Math.max(0, Math.min(1, 7.5 - Math.hypot(dx, dy)));
    px.fill(Math.round(255 * a), (y * size + x) * 4, (y * size + x) * 4 + 4);
  }
  return nativeImage.createFromBitmap(px, { width: size, height: size, scaleFactor: 2 });
}
function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip('Isle06');
  tray.on('right-click', () => tray.popUpContextMenu(menu()));
  tray.on('click', () => openSettings());
}

// ----------------------------------------------------------------- windows
function lockDown(contents) {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (e) => e.preventDefault());
}
function createWindow() {
  win = new BrowserWindow({
    width: WIDTH, height: HEIGHT, show: false, frame: false, transparent: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, focusable: false, skipTaskbar: true, hasShadow: false,
    alwaysOnTop: true, title: 'Isle06',
    webPreferences: { preload: path.join(__dirname, 'island', 'preload.js'), sandbox: true, contextIsolation: true, spellcheck: false, v8CacheOptions: 'none' },
  });
  lockDown(win.webContents);
  win.webContents.on('did-finish-load', () => {
    place();
    sendSettings();
    Object.values(latest).forEach(send);
    send({ type: 'tasks', tasks });
    send({ type: 'pins', pins });
    appsRead = 0; // a new page has no app list yet
    checkReminders();
    sendShelf();
    if (weatherNow) showWeather(weatherNow);
    updateVisibility();
  });
  win.webContents.on('render-process-gone', () => { if (!quitting) win.reload(); });
  win.loadFile(path.join(__dirname, 'island', 'index.html'));
}
// -------------------------------------------------------------- reminders
// They are kept in the to-do list. One timer waits for the next one.
function saveTasks() {
  try { settingsStore.save(tasksFile, tasks); } catch (e) { console.error('tasks could not be saved:', e.message); }
}
function checkReminders() {
  clearTimeout(reminderTimer);
  const now = Date.now(), waiting = tasks.filter((t) => t.due && !t.done && !t.rang), due = waiting.filter((t) => t.due <= now);
  for (const t of due) t.rang = true;
  if (due.length) { saveTasks(); send({ type: 'tasks', tasks }); }
  for (const t of due) send({ type: 'reminder', text: t.text, due: t.due });
  const next = Math.min(...waiting.filter((t) => t.due > now).map((t) => t.due));
  // look again at least every hour, in case the clock of the PC is changed
  if (Number.isFinite(next)) reminderTimer = setTimeout(checkReminders, Math.min(next - now + 20, 3600000));
}

// ----------------------------------------------------- search and favorites
const ENGINES = { google: 'https://www.google.com/search?q=', bing: 'https://www.bing.com/search?q=', duckduckgo: 'https://duckduckgo.com/?q=' };
const isFolder = (p) => { try { return path.isAbsolute(p) && fs.statSync(p).isDirectory(); } catch { return false; } };
function launch(kind, target) {
  if (typeof target !== 'string' || !target || target.length > 2000) return;
  launched = Date.now();
  if (kind === 'app' && !/[\r\n"]/.test(target)) spawn('explorer.exe', ['shell:AppsFolder\\' + target], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  if (kind === 'folder' && isFolder(target)) shell.openPath(target);
  if (kind === 'web' && /^https?:\/\//i.test(target)) shell.openExternal(target);
  if (kind === 'find') shell.openExternal(ENGINES[settings.searchEngine] + encodeURIComponent(target));
}
function savePins(list) {
  pins = settingsStore.cleanPins(list);
  try { settingsStore.save(pinsFile, pins); } catch (e) { console.error('favorites could not be saved:', e.message); }
  send({ type: 'pins', pins });
}
async function pinFolder() {
  launched = Date.now();
  const { filePaths } = await dialog.showOpenDialog({ title: 'Choose a folder for your favorites', buttonLabel: 'Add', properties: ['openDirectory'] });
  if (filePaths[0] && !pins.some((p) => p.target === filePaths[0])) savePins([...pins, { kind: 'folder', target: filePaths[0], name: path.basename(filePaths[0]) || filePaths[0] }]);
}

// ------------------------------------------------------------- file shelf
function sendShelf() {
  send({ type: 'shelf', files: [...shelf].map(([id, { file, icon }]) => ({ id, name: path.basename(file), icon: icon.toDataURL() })) });
}
async function addToShelf(files) {
  for (const file of files.slice(0, 50)) {
    if (typeof file !== 'string' || !path.isAbsolute(file) || !fs.existsSync(file)) continue;
    if (shelf.size >= 50 || [...shelf.values()].some((s) => s.file === file)) continue;
    const id = ++shelfId;
    shelf.set(id, { file, icon: nativeImage.createEmpty() });
    try { shelf.get(id).icon = await app.getFileIcon(file, { size: 'normal' }); } catch { /* shown without an icon */ }
  }
  sendShelf();
}
function dragOut(id) {
  const ids = id === 'all' ? [...shelf.keys()] : [id];
  const items = ids.map((i) => shelf.get(i)).filter((s) => s && fs.existsSync(s.file));
  if (!items.length) return;
  const icon = items[0].icon.isEmpty() ? trayIcon() : items[0].icon;
  win.webContents.startDrag({ file: items[0].file, files: items.map((s) => s.file), icon });
}

// Typing needs the keyboard focus, which the island otherwise never takes.
function setTyping(on) {
  clearTimeout(typingTimer);
  const set = () => {
    win.setFocusable(on);
    if (on) { win.focus(); win.webContents.focus(); }
    win.setSkipTaskbar(true);
  };
  // Afterwards the last window gets it back, unless something new is about to open.
  if (on || !win.isFocused() || Date.now() - launched < 1000) return set();
  command('focusback');
  typingTimer = setTimeout(set, 150);
}

function openSettings(section) {
  if (settingsWin) { settingsWin.show(); if (section) settingsWin.webContents.send('section', section); return; }
  settingsWin = new BrowserWindow({
    width: 720, height: 600, minWidth: 560, minHeight: 420, show: false, title: 'Isle06 Settings', autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#f5f5f7',
    webPreferences: { preload: path.join(__dirname, 'settings', 'preload.js'), sandbox: true, contextIsolation: true, spellcheck: false },
  });
  settingsWin.removeMenu();
  lockDown(settingsWin.webContents);
  settingsWin.webContents.on('did-finish-load', () => {
    tellSettingsWindow();
    if (section) settingsWin.webContents.send('section', section);
    settingsWin.show();
  });
  settingsWin.on('closed', () => { settingsWin = null; if (!quitting) trimSoon(3000); });
  settingsWin.loadFile(path.join(__dirname, 'settings', 'index.html'));
}

function place() {
  const { bounds } = screen.getPrimaryDisplay();
  const width = Math.ceil(WIDTH * settings.scale), height = Math.ceil(HEIGHT * settings.scale), margin = 12;
  const x = { left: bounds.x + margin, center: bounds.x + Math.round((bounds.width - width) / 2), right: bounds.x + bounds.width - width - margin }[settings.position];
  win.setBounds({ x, y: bounds.y + Math.round(settings.offsetY), width, height });
  win.webContents.setZoomFactor(settings.scale);
  win.setAlwaysOnTop(true, 'screen-saver');
}
function updateVisibility() {
  const hide = fullscreen && settings.hideInFullscreen;
  if (hide && win.isVisible()) win.hide();
  if (!hide && !win.isVisible()) { win.showInactive(); place(); }
  send({ type: 'visible', on: !hide && !locked });
}

// Cuts the window down to the pill. Clicks elsewhere go to the apps below, and
// Windows only tells us about the mouse while it is on the pill.
function setShape(width, height) {
  const w = Math.min(WIDTH, width) * settings.scale, h = Math.min(HEIGHT, height) * settings.scale, full = WIDTH * settings.scale;
  const x = { left: 0, center: Math.floor((full - w) / 2), right: Math.floor(full - w) }[settings.position];
  shape = { x, y: 0, width: Math.ceil(w) + 1, height: Math.ceil(h) };
  win.setShape([shape]);
}
function setHit(on) {
  if (testing) return;
  clearInterval(hoverCheck);
  if (!on) return;
  hoverCheck = setInterval(() => { // Windows can miss the "mouse left" event on fast moves
    const p = screen.getCursorScreenPoint(), b = win.getBounds();
    const x = p.x - b.x - shape.x, y = p.y - b.y - shape.y;
    if (x < 0 || y < 0 || x >= shape.width || y >= shape.height) send({ type: 'leave' });
  }, 300);
}

// ------------------------------------------------- messages from the pages
const from = (window, fn) => (event, ...args) => { if (window() && event.sender === window().webContents) fn(...args); };
const island = (channel, fn) => ipcMain.on(channel, from(() => win, fn));
const panel = (channel, fn) => ipcMain.on(channel, from(() => settingsWin, fn));

island('hit', (on) => setHit(on === true));
island('shape', (w, h) => { if (w > 0 && h > 0) setShape(w, h); });
island('menu', () => menu().popup({ window: win }));
island('beep', () => shell.beep());
island('settings', (section) => openSettings(section === 'updates' ? section : undefined));
island('toggle', (name) => {
  if (name === 'awake') setAwake(awake === null);
  if (name === 'doNotDisturb') changeSettings({ doNotDisturb: !settings.doNotDisturb });
});
island('command', (name, value) => {
  if (testing) return;
  if (name === 'volume' && Number.isFinite(value)) command('volume ' + Math.min(1, Math.max(0, value)).toFixed(3));
  else if (name === 'seek' && Number.isFinite(value) && value >= 0) command('seek ' + Math.round(value));
  else if (name === 'brightness' && Number.isFinite(value)) command('brightness ' + Math.round(Math.min(100, Math.max(0, value))));
  else if (['mute', 'play', 'next', 'prev', 'open', 'load', 'unload', 'micmute'].includes(name)) command(name);
});
island('typing', (on) => { if (!testing) setTyping(on === true); });
island('closed', () => { if (!testing) trimSoon(20000); }); // search and sound need more memory than resting
island('apps', () => { if (!testing && Date.now() - appsRead > 300000) command('apps'); });
island('icons', (names) => {
  const ok = Array.isArray(names) ? names.filter((n) => typeof n === 'string' && !/[\t\r\n]/.test(n)).slice(0, 40) : [];
  if (ok.length && !testing) command('icons ' + ok.join('\t'));
});
island('launch', (kind, target) => { if (!testing) launch(kind, target); });
island('pins', savePins);
island('pin-folder', () => { if (!testing) pinFolder(); });
island('sound', (action, value, key) => {
  if (testing) return;
  const text = (v) => typeof v === 'string' && v && !/[\r\n]/.test(v);
  if (action === 'on' || action === 'off') command('sound ' + action);
  if (action === 'output' && text(value) && !value.includes(' ')) command('output ' + value);
  if (action === 'level' && Number.isFinite(value) && text(key)) command(`appvolume ${Math.min(1, Math.max(0, value)).toFixed(3)} ${key}`);
  if (action === 'mute' && text(key)) command(`appmute ${value === true ? 'on' : 'off'} ${key}`);
});
island('copy', (text) => { if (typeof text === 'string') clipboard.writeText(text.slice(0, 20000)); });
island('tasks', (list) => {
  tasks = settingsStore.cleanTasks(list);
  saveTasks();
  checkReminders();
});
island('shelf', (action, value) => {
  if (action === 'add' && Array.isArray(value)) addToShelf(value);
  if (action === 'drag') dragOut(value);
  if (action === 'remove') { shelf.delete(value); sendShelf(); }
  if (action === 'clear') { shelf.clear(); sendShelf(); }
  if (action === 'show' && shelf.has(value)) shell.showItemInFolder(shelf.get(value).file);
});
island('run', (name) => {
  if (testing) return;
  if (name === 'screenshot') setTimeout(() => shell.openExternal('ms-screenclip:'), 350); // let the island close first
  if (name === 'lock') spawn('rundll32.exe', ['user32.dll,LockWorkStation'], { stdio: 'ignore' });
});
panel('change', (change) => changeSettings(change));
panel('startup', (on) => { app.setLoginItemSettings({ ...loginItem(), openAtLogin: on === true }); tellSettingsWindow(); });
panel('update', (action) => { if (['check', 'download', 'install'].includes(action)) updater[action](); });
panel('privacy-settings', () => shell.openExternal('ms-settings:privacy-notifications'));

// ------------------------------------------------------------------- start
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  settings = settingsStore.load(settingsFile);
  tasks = settingsStore.loadTasks(tasksFile);
  pins = settingsStore.loadPins(pinsFile);
  nativeTheme.themeSource = settings.theme;
  updater = createUpdater({
    autoDownload: () => settings.autoUpdate,
    onChange: (state) => {
      tellSettingsWindow();
      const news = state.status === 'ready' || (state.status === 'available' && !settings.autoUpdate) ? state.status + state.version : null;
      if (news && news !== announced && !settingsWin) { // say it once, unless the user is already looking at it
        announced = news;
        send({ type: 'update', status: state.status, version: state.version });
      }
    },
  });
  createWindow();
  startHelper();
  applySettings();
  nativeTheme.on('updated', () => { sendSettings(); tellSettingsWindow(); });
  if (testDir) {
    return require('../test/selftest')({
      win, testDir, latest, getAccess: () => access, send, openSettings, changeSettings, getSettingsWindow: () => settingsWin,
      freeze: () => { testing = true; clearInterval(hoverCheck); win.setIgnoreMouseEvents(true); },
    });
  }
  createTray();
  for (const e of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(e, place);
  powerMonitor.on('resume', () => { place(); send({ type: 'tick' }); checkReminders(); if (settings.city) setTimeout(updateWeather, 10000); });
  powerMonitor.on('lock-screen', () => { locked = true; updateVisibility(); });
  powerMonitor.on('unlock-screen', () => { locked = false; updateVisibility(); });
  if (app.isPackaged) {
    setTimeout(() => updater.check(), 15000);
    setInterval(() => updater.check(), 6 * 3600 * 1000);
  }
  trimSoon(25000);
});

app.on('second-instance', () => openSettings());
app.on('before-quit', () => { quitting = true; if (saveTimer) saveNow(); if (helper) helper.stdin.end(); });
app.on('window-all-closed', () => app.quit());
