// npm test: checks the logic, then runs the app through every state.
const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const electron = require('electron'); // path of electron.exe

// updater.js needs Electron only for the parts not tested here
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? {} : load(name, ...rest));
const { isNewer, feedUrl } = require('../src/updater');
const settings = require('../src/settings');

assert(isNewer('1.0.1', '1.0.0') && isNewer('1.10.0', '1.9.9') && isNewer('2.0.0', '1.99.99'));
assert(!isNewer('1.0.0', '1.0.0') && !isNewer('1.0.0', '1.0.1') && !isNewer('0.9.0', '1.0.0'));
assert.equal(feedUrl('owner: me\nrepo: app\nprovider: github\n'), 'https://github.com/me/app/releases/latest/download/latest.yml');
assert.equal(feedUrl('provider: generic\nurl: http://localhost:1/x\n'), 'http://localhost:1/x/latest.yml');
const s = settings.clean({ theme: 'pink', scale: 99, clock: 'yes', accent: 'red;}', offsetY: NaN, unknown: 1 });
assert.deepEqual([s.theme, s.scale, s.clock, s.accent, s.offsetY, s.unknown], ['dark', 1.6, true, '#30d158', 6, undefined]);
const file = path.join(os.tmpdir(), `island-test-${process.pid}.json`);
settings.save(file, { ...s, theme: 'light' });
assert.equal(settings.load(file).theme, 'light');
fs.writeFileSync(file, JSON.stringify([{ text: ' buy milk ', done: 1 }, { text: '' }, 'x', null]));
assert.deepEqual(settings.loadTasks(file), [{ text: 'buy milk', done: false }]);
fs.writeFileSync(file, JSON.stringify([{ text: 'a', due: 5, every: 7, rang: true }, { text: 'b', due: 'x', every: 1 }, { text: 'c', due: 9, every: 3 }]));
assert.deepEqual(settings.loadTasks(file), [{ text: 'a', done: false, due: 5, every: 7, rang: true }, { text: 'b', done: false }, { text: 'c', done: false, due: 9 }]);
assert.deepEqual(settings.cleanPins([{ kind: 'app', target: 'x', name: ' X ' }, { kind: 'run', target: 'x', name: 'x' }, { kind: 'app', target: 'a"b', name: '' }, null]), [{ kind: 'app', target: 'x', name: 'X' }]);
fs.writeFileSync(file, '{ broken');
assert.deepEqual(settings.loadTasks(file), []);
assert.equal(settings.load(file).theme, 'dark');
fs.unlinkSync(file);
console.log('PASS  settings and version logic');
require('./logic');

const dir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'island-shots-'));
fs.mkdirSync(dir, { recursive: true });
fs.rmSync(path.join(process.env.APPDATA, 'Isle06-selftest'), { recursive: true, force: true }); // start without old settings and tasks
const run = spawnSync(electron, ['.', `--selftest=${dir}`], { cwd: path.join(__dirname, '..'), timeout: 90000, encoding: 'utf8' });
const log = path.join(dir, 'selftest.txt');
const text = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : 'FAIL  the app wrote no results\n' + run.stderr;
console.log(text + 'Pictures: ' + dir);
process.exit(text.includes('FAIL') ? 1 : 0);
