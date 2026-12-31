// Updates come from GitHub Releases through electron-updater.
// electron-updater is only loaded once there really is a newer version: the
// regular check just reads the small latest.yml, which keeps memory low.
const { app, net } = require('electron');
const fs = require('fs');
const path = require('path');

function isNewer(a, b) {
  const x = a.split(/[.-]/).map(Number), y = b.split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

// Address of latest.yml, from the config electron-builder puts in the installed app.
function feedUrl(yml) {
  const get = (key) => (yml.match(new RegExp(`^${key}:\\s*['"]?([^'"\\r\\n]+)`, 'm')) || [])[1];
  if (get('provider') === 'github') return `https://github.com/${get('owner')}/${get('repo')}/releases/latest/download/latest.yml`;
  return get('url').replace(/\/?$/, '/') + 'latest.yml';
}

function createUpdater({ autoDownload, onChange }) {
  const state = { status: 'idle', current: app.getVersion(), version: null, percent: 0, message: '' };
  let library;

  function set(change) {
    Object.assign(state, change);
    onChange(state);
  }
  const fail = (e) => set({ status: 'error', message: String((e && e.message) || e).split('\n')[0].slice(0, 200) });

  function load() {
    if (library) return library;
    library = require('electron-updater').autoUpdater;
    library.autoDownload = false;
    library.autoInstallOnAppQuit = true;
    library.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round(p.percent) }));
    library.on('update-downloaded', (info) => set({ status: 'ready', version: info.version, percent: 100 }));
    library.on('error', fail);
    return library;
  }

  async function check() {
    if (['checking', 'downloading', 'ready'].includes(state.status)) return;
    if (!app.isPackaged) return set({ status: 'error', message: 'Updates only work in the installed app.' });
    set({ status: 'checking', message: '' });
    try {
      const url = feedUrl(fs.readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8'));
      const answer = await net.fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
      if (answer.status === 404) return set({ status: 'none', message: 'No release has been published yet.' });
      if (!answer.ok) throw new Error(`The update server answered ${answer.status}.`);
      const version = ((await answer.text()).match(/^version:\s*['"]?([\w.-]+)/m) || [])[1];
      if (!version) throw new Error('The update information could not be read.');
      if (!isNewer(version, state.current)) return set({ status: 'none', message: '' });
      set({ status: 'available', version });
      if (autoDownload()) await download();
    } catch (e) {
      fail(net.isOnline() ? e : new Error('You are offline.'));
    }
  }

  async function download() {
    if (state.status !== 'available') return;
    set({ status: 'downloading', percent: 0 });
    try {
      const found = await load().checkForUpdates();
      if (!found || !isNewer(found.updateInfo.version, state.current)) return set({ status: 'none' });
      await library.downloadUpdate();
    } catch (e) { fail(e); }
  }

  function install() {
    if (state.status === 'ready') library.quitAndInstall(true, true);
  }

  return { state, check, download, install };
}

module.exports = { createUpdater, isNewer, feedUrl };
