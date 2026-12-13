import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const release = JSON.parse(readFileSync(new URL('../src/shared/release.json', import.meta.url), 'utf8'));
export const releaseNotes = [release.summary, ...release.items.map(text => '• ' + text)].join('\n\n');
const feed = 'https://github.com/deeflect/chort/releases/latest/download/mac-arm64.json';

export function setupUpdates({ app, autoUpdater, dialog, openChangelog, closeServer }) {
  const supported = app.isPackaged && app.getName() !== 'chort Dev' && process.platform === 'darwin' && process.arch === 'arm64';
  let checking = false;
  let downloaded = null;
  let started = false;
  let manual = false;
  let prompting = false;

  const message = (title, detail) => void dialog.showMessageBox({ type: 'info', title, message: title, detail, buttons: ['OK'] });
  const showNotes = async () => {
    if (prompting) return;
    const before = downloaded;
    prompting = true;
    try {
      const { response } = await dialog.showMessageBox({
        type: 'info', title: 'What’s new', message: `What’s new in chort ${app.getVersion()}`,
        detail: releaseNotes, buttons: ['Done', 'Full Changelog'], defaultId: 0, cancelId: 0,
      });
      if (response === 1) await openChangelog();
    } finally {
      prompting = false;
      if (downloaded !== before) void offerRestart();
    }
  };

  const workspaceReady = () => {
    if (!supported || started) return;
    started = true;
    const dir = app.getPath('userData'), marker = join(dir, 'last-version');
    const current = app.getVersion();
    try {
      const previous = existsSync(marker) ? readFileSync(marker, 'utf8').trim() : null;
      // Versions before 0.1.22 saved window bounds but no version marker.
      if (previous === current) return;
      const upgraded = previous ? current.localeCompare(previous, 'en', { numeric: true }) > 0 : existsSync(join(dir, 'window.json'));
      writeFileSync(marker, current);
      if (upgraded) void showNotes();
    } catch (error) { console.warn('Could not record chort version:', error.message); }
  };

  const offerRestart = async () => {
    if (prompting) return;
    prompting = true;
    try {
      const { response } = await dialog.showMessageBox({
        type: 'info', title: 'Update ready', message: downloaded.version ? `chort ${downloaded.version} is ready` : 'A new version of chort is ready.',
        detail: [downloaded.notes, 'Restart now to install it, or install it the next time you open chort.'].filter(Boolean).join('\n\n'),
        buttons: ['Restart', 'Later', 'Full Changelog'], defaultId: 0, cancelId: 1,
      });
      if (response === 2) await openChangelog();
      if (response === 0) closeServer(() => autoUpdater.quitAndInstall());
    } finally { prompting = false; }
  };

  if (supported) {
    autoUpdater.on('update-not-available', () => {
      checking = false;
      if (manual) message('chort is up to date', `Version ${app.getVersion()} is the latest available.`);
      manual = false;
    });
    autoUpdater.on('update-downloaded', (_event, notes, version) => {
      checking = false;
      downloaded = {
        version: typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version : '',
        notes: typeof notes === 'string' ? notes.trim().slice(0, 1200) : '',
      };
      manual = false;
      void offerRestart();
    });
    autoUpdater.on('error', error => {
      checking = false;
      console.error('chort update failed:', error);
      if (manual) message('Could not check for updates', error.message);
      manual = false;
    });
    autoUpdater.setFeedURL({ url: feed, serverType: 'json' });
  }

  const check = (asked = true) => {
    if (!supported) { if (asked) message('Updates unavailable', 'Automatic updates require the installed Apple silicon app.'); return; }
    if (downloaded) { if (asked) void offerRestart(); return; }
    if (checking) { if (asked) manual = true; return; }
    manual = asked;
    checking = true;
    try { autoUpdater.checkForUpdates(); }
    catch (error) { autoUpdater.emit('error', error); }
  };
  if (supported) {
    setTimeout(() => check(false), 10_000);
    setInterval(() => check(false), 10 * 60_000);
  }
  return { check, showNotes, workspaceReady };
}
