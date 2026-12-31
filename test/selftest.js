// Run by test/run.js. Walks through every state with demo data and saves a
// picture of each. Real songs and notifications are never recorded.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

module.exports = async ({ win, testDir, latest, getAccess, send, freeze, openSettings, changeSettings, getSettingsWindow }) => {
  const log = [];
  const check = (what, ok) => log.push(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const run = (code) => win.webContents.executeJavaScript(code);
  const mouse = (x, y) => win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
  win.webContents.on('console-message', (e) => check('page says: ' + e.message, false));
  const save = async (w, name) => fs.writeFileSync(path.join(testDir, name + '.png'), (await w.webContents.capturePage()).toPNG());

  // The pill must be in the right state, exactly as large as its content, and inside the window.
  async function shot(name, mode) {
    await wait(700);
    const r = await run(`(() => { const p = pill.getBoundingClientRect(), b = $('#' + state.mode).getBoundingClientRect();
      return { mode: state.mode, l: p.left, w: p.width, h: p.height, bw: Math.max(60, b.width), bh: b.height, max: innerWidth, maxH: innerHeight }; })()`);
    check(`${name}: ${r.mode} ${r.w.toFixed(0)}x${r.h.toFixed(0)}`,
      r.mode === mode && Math.abs(r.w - r.bw) < 1.5 && Math.abs(r.h - r.bh) < 1.5 && r.l >= 0 && r.l + r.w <= r.max && r.h * 1.02 <= r.maxH);
    await save(win, name);
  }
  const click = (id) => run(`$('${id}').click()`);

  try {
    await wait(4000);
    check('volume read', !!latest.volume);
    check('music service answered', !!latest.media);
    check('battery read', !!latest.battery);
    check('microphone and camera state read', !!latest.privacy);
    check(`notification access: ${getAccess()}`, getAccess() === 'Allowed');
    freeze();
    await run('over = state.hover = false; cancel("hover"); state.queue = []; state.note = null; update();');
    changeSettings({ theme: 'dark', look: 'solid', position: 'center', doNotDisturb: false, scale: 1, notificationSeconds: 3 });
    send({ type: 'visible', on: true });
    send({ type: 'media', has: false });
    send({ type: 'art', url: '' });
    send({ type: 'privacy', mic: '', camera: '' });
    await run('state.battery = null;');
    send({ type: 'battery', has: true, percent: 76, plugged: false });
    send({ type: 'volume', level: 0.4, muted: false, quiet: true });
    await shot('01-idle', 'idle');

    send({ type: 'battery', has: true, percent: 76, plugged: true });
    await shot('02-charging', 'chip');
    await click('#chip');
    send({ type: 'media', has: true, playing: true, title: 'A Demo Song With A Fairly Long Title', artist: 'Demo Artist', position: 61000, duration: 245000, seek: true });
    send({ type: 'privacy', mic: 'Demo Call', camera: 'Demo Call' });
    await shot('03-music-and-privacy', 'idle');

    mouse(205, 15);
    await shot('04-open', 'open');
    const tab = (name) => run(`openTab('${name}')`);
    send({ type: 'weather', data: { temp: 21, text: 'Partly cloudy', high: 24, low: 13, place: 'Demo City' } });
    await shot('04b-weather', 'open');

    const demo = [path.join(testDir, 'Report 2026.txt'), path.join(testDir, 'Photo.png'), path.join(testDir, 'A very long file name.xlsx')];
    demo.forEach((f) => fs.writeFileSync(f, 'demo'));
    await run(`window.island.shelf('add', ${JSON.stringify([...demo, demo[0], 'relative.txt', 'C:\\does-not-exist.txt'])})`);
    await tab('shelf');
    await shot('05a-shelf', 'open');
    check('shelf keeps 3 files, no doubles or missing ones', await run('files.length === 3'));
    await run(`document.querySelector('.file .x').click()`);
    await wait(200);
    check('a file can be taken off the shelf', await run('files.length === 2'));
    await click('#shelf-clear');
    await shot('05b-shelf-empty', 'open');

    for (const text of ['first', 'https://example.com/a/long/address/that/does/not/fit/in/one/line/at/all', 'second', 'first']) send({ type: 'clip', text });
    await tab('clip');
    await shot('05c-clipboard', 'open');
    check('clipboard: newest first, no doubles', await run(`clips.length === 3 && clips[0] === 'first'`));

    await tab('tasks');
    await run(`for (const t of ['Send the invoice', 'Call the printer', 'Book tickets']) { field.value = t; field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); } $('#tasks .item').click();`);
    await shot('05d-tasks', 'open');
    const saved = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'tasks.json'), 'utf8'));
    check('tasks are saved', saved.length === 3 && saved[0].text === 'Book tickets' && saved[0].done && !saved[1].done);
    await click('#task-clear');
    check('done tasks can be removed', await run('tasks.length === 2'));

    await run(`field.value = 'Call Ali tomorrow at 5pm'; field.dispatchEvent(new Event('input'));`);
    check('the time is shown while typing', (await run(`$('#task-count').textContent`)).startsWith('Reminds you: Tomorrow 5:00'));
    await run(`field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); addTask('Take a break every day at 11pm');`);
    await shot('05d-reminders', 'open');
    check('reminders are saved', JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'tasks.json'), 'utf8')).filter((t) => t.due > Date.now()).length === 2);

    // search and favorites
    const names = ['Google Chrome', 'Calculator', 'Notepad', 'Paint', 'Settings', 'Calendar', 'Visual Studio Code'];
    send({ type: 'apps', apps: names.map((name) => ({ id: 'demo.' + name, name })) });
    const type = (text) => run(`$('#search').value = ${JSON.stringify(text)}; $('#search').dispatchEvent(new Event('input'));`);
    const key = (name) => run(`$('#search').dispatchEvent(new KeyboardEvent('keydown', { key: '${name}' }))`);
    const top = () => run(`results.map((r) => r.kind + ':' + r.name).join('|')`);
    await tab('search');
    await shot('14a-search-empty', 'open');
    await type('cal');
    send({ type: 'icon', name: 'shell:AppsFolder\\demo.Calculator', url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' });
    await shot('14b-search-apps', 'open');
    check('apps are found: ' + await top(), await top() === 'app:Calendar|app:Calculator|find:cal');
    check('an icon that arrives later is shown', await run(`document.querySelectorAll('#results img').length === 1`));
    await key('ArrowDown');
    check('arrow keys choose a result', await run(`$('#results .on span').textContent === 'Calculator'`));
    await run(`document.querySelectorAll('#results .pin')[1].click()`);
    await type('github.com');
    check('a web address is offered: ' + await top(), (await top()).startsWith('web:github.com|'));
    await run(`$('#results .pin').click()`);
    await type('');
    await shot('14c-favorites', 'open');
    check('favorites are saved', JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'pins.json'), 'utf8')).map((p) => p.kind + p.name).join() === 'appCalculator,webgithub.com');
    await type('1,250 * 3 + 10%');
    await shot('14d-sum', 'open');
    check('a sum is worked out: ' + await top(), (await top()).startsWith('sum:= 4,125'));
    await type('call the bank in 20 minutes');
    check('a reminder is offered', (await top()).startsWith('remind:call the bank|'));
    await key('Enter');
    await shot('14e-reminder-set', 'chip');
    check('and added', await run(`tasks[0].text === 'call the bank' && Math.abs(tasks[0].due - Date.now() - 1200000) < 5000`));
    await click('#chip');

    // the reminder pops up by itself, and waits
    await run(`tasks = [{ text: 'Call Ali', done: false, due: Date.now() + 900 }, { text: 'Medicine', done: false, due: Date.now() + 1000, every: 1 }]; saveTasks();`);
    await wait(1000);
    await shot('15-reminder', 'notify');
    await wait(1800);
    check('a reminder stays until it is answered', await run(`state.note.title === 'Call Ali'`));
    await click('#n-snooze');
    await wait(100);
    check('snooze: again in 10 minutes', await run(`tasks[0].due - Date.now() > 590000 && !tasks[0].rang && state.note.title === 'Medicine'`));
    await click('#n-done');
    await wait(100);
    check('a daily reminder moves to tomorrow', await run(`!tasks[1].done && !tasks[1].rang && tasks[1].due - Date.now() > 86000000 && state.note === null`));

    // sound of each app
    send({ type: 'toggle' });
    await wait(200);
    const system = { key: 'system', name: 'System sounds', level: 1, muted: false }, browser = { key: 'C:\\demo\\b.exe', name: 'Demo Browser', level: 0.8, muted: true };
    const player = (level) => ({ key: 'C:\\demo\\a.exe', name: 'Demo Player With A Long Name', level, muted: false });
    send({ type: 'sound', outputs: [{ id: 'a', name: 'Speakers (Demo)', on: true }, { id: 'b', name: 'Headphones (Demo)', on: false }], apps: [system, player(0.4), browser] });
    await tab('sound');
    await shot('16-sound', 'open');
    await run(`globalThis.kept = $('#apps').children[1]; kept.querySelector('button').click()`);
    check('an app can be muted', await run(`kept.classList.contains('muted')`));
    send({ type: 'sound', outputs: [], apps: [system, player(0.65), browser] });
    await wait(100);
    check('levels follow Windows without rebuilding the list', await run(`$('#apps').children[1] === kept && kept.querySelector('.vol-num').textContent === '65'`));

    await tab('calendar');
    await shot('05e-calendar', 'open');
    const days = await run(`[...document.querySelectorAll('#days span')].filter((d) => !d.classList.contains('other')).map((d) => +d.textContent)`);
    const now = new Date(), last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    check('calendar shows the whole month and today', days.length === last && days[last - 1] === last && await run(`$('#days .today').textContent === '${now.getDate()}'`));
    await click('#m-next');
    check('next month', await run(`$('#month').textContent`) === new Date(now.getFullYear(), now.getMonth() + 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }));

    await tab('controls');
    send({ type: 'controls', brightness: 65, mic: 'on' });
    send({ type: 'load', cpu: 7, ram: 48, down: 2400000, up: 130000 });
    await shot('05f-controls', 'open');
    check('CPU, RAM and network are shown', await run(`$('#load').offsetHeight > 0 && $('#s-down').textContent.includes('2.4 MB/s')`));
    send({ type: 'controls', brightness: 65, mic: 'off' });
    await click('#c-timer');
    await shot('05g-timer-choices-mic-muted', 'open');
    await run(`$('#presets [data-min="30"]').click()`);
    await shot('06-timer-running', 'open');
    send({ type: 'notification', app: 'Demo App', title: 'Waits', body: '' });
    await wait(100);
    check('a notification waits while the island is in use', await run(`state.mode === 'open' && state.queue.length === 1`));
    mouse(3, 355);
    await shot('07-waiting-notification', 'notify');
    await click('#notify');
    await shot('08-countdown', 'idle');
    await run('state.timer = null; startTimer(0); state.timer.end -= 65000; tickTimer();');
    check('stopwatch counts up', await run(`/^1:0[5-9]$/.test($('#idle .countdown').textContent)`));
    await run('startTimer(1); state.timer.end = Date.now() + 300; tickTimer();');
    await shot('09-time-is-up', 'chip');
    await click('#chip');

    // focus, break, focus
    await run('startFocus()');
    send({ type: 'notification', app: 'Demo App', title: 'Hidden', body: '' });
    await wait(100);
    check('focus time keeps notifications away', await run(`state.note === null && state.queue.length === 0 && !state.settings.doNotDisturb`));
    await run(`state.timer.end = Date.now() + 200; tickTimer();`);
    await shot('09a-break', 'chip');
    check('then the break starts', await run(`state.timer.phase === 'Break' && Math.round((state.timer.end - Date.now()) / 60000) === 5 && !quiet()`));
    await click('#chip');
    await run(`state.timer.end = Date.now() + 100; tickTimer();`);
    await wait(300);
    check('and the next round', await run(`state.timer.phase === 'Focus' && state.timer.round === 2`));
    await click('#chip');
    mouse(205, 15);
    await shot('09b-focus', 'open');
    await click('#cancel');
    mouse(3, 355);
    await wait(500);

    send({ type: 'output', name: 'Speakers' });
    send({ type: 'output', name: 'Headphones' });
    await shot('09c-headphones', 'chip');
    await click('#chip');
    send({ type: 'toggle' });
    await wait(300);
    check('the shortcut opens the island', await run(`state.mode === 'open'`));
    send({ type: 'toggle' });
    await wait(300);
    check('and closes it', await run(`state.mode === 'idle'`));

    send({ type: 'volume', level: 0.7, muted: false, quiet: false });
    await shot('10-volume', 'volume');
    send({ type: 'notification', app: 'Demo App', title: 'Demo title', body: 'This is the body of a demo notification that is long enough to need a second line.' });
    await shot('11-notification', 'notify');
    await wait(3000);
    check('a notification closes by itself', await run('state.note === null'));

    changeSettings({ doNotDisturb: true });
    send({ type: 'notification', app: 'Demo App', title: 'Hidden', body: '' });
    await wait(300);
    check('do not disturb hides notifications', await run('state.note === null && state.queue.length === 0'));
    changeSettings({ doNotDisturb: false });

    for (const [name, change] of Object.entries({
      light: { theme: 'light' }, 'dark-transparent': { theme: 'dark', look: 'glass' }, 'light-transparent': { theme: 'light', look: 'glass' },
    })) {
      changeSettings(change);
      mouse(205, 15);
      await shot('12-' + name, 'open');
      mouse(3, 355);
      await wait(500);
    }
    changeSettings({ theme: 'dark', look: 'solid', position: 'right', scale: 1.3 });
    await shot('13-right-and-larger', 'idle');
    changeSettings({ position: 'center', scale: 1 });

    openSettings();
    await wait(1500);
    const panel = getSettingsWindow();
    panel.webContents.on('console-message', (e) => check('settings page says: ' + e.message, false));
    const inPanel = (code) => panel.webContents.executeJavaScript(code);
    const unknown = await inPanel(`new Promise((r) => { window.panel.onState((s) => r([...document.querySelectorAll('input[type=checkbox], input[type=range], #city')].map((e) => e.id).filter((id) => id !== 'startup' && !(id in s.settings)))); window.panel.change({}); })`);
    check('every switch has a setting ' + unknown, unknown.length === 0);
    await save(panel, '20-settings-dark');
    await inPanel(`document.querySelector('[data-key=theme] [value=light]').click()`);
    await wait(500);
    await save(panel, '21-settings-light');
    check('choosing Light in settings changes the island', await run(`document.documentElement.classList.contains('light')`));
    await inPanel(`document.querySelector('#clock').click()`);
    await wait(300);
    check('switching the clock off hides it', await run(`$('#idle .time').classList.contains('off')`));
    await inPanel(`document.querySelector('#clock').click(); section('show')`);
    await wait(300);
    await save(panel, '22-settings-show');
    await inPanel(`section('updates')`);
    await wait(200);
    await save(panel, '23-settings-updates');
    const text = await inPanel(`document.querySelector('#u-action').click(); new Promise((r) => setTimeout(() => r(document.querySelector('#u-text').textContent), 500))`);
    check('update check answers: ' + text, text.includes('installed app'));
    panel.close();
    await wait(800);
    check('settings file saved', JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8')).theme === 'light');
    check('closing settings keeps the island', !win.isDestroyed() && getSettingsWindow() === null);
  } catch (e) {
    check('self test: ' + e.stack, false);
  }
  fs.writeFileSync(path.join(testDir, 'selftest.txt'), log.join('\n') + '\n');
  app.quit();
};
