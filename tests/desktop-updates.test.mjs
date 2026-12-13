import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { release, releaseNotes, setupUpdates } from '../electron/updates.mjs';

describe('macOS updates', () => {
  let dir;
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = undefined; vi.useRealTimers(); vi.restoreAllMocks(); });

  function setup(response = 1, name = 'chort', isPackaged = true) {
    vi.useFakeTimers();
    vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
    vi.spyOn(process, 'arch', 'get').mockReturnValue('arm64');
    dir ??= mkdtempSync(join(tmpdir(), 'chort-updates-'));
    const app = { isPackaged, getName: () => name, getVersion: () => release.version, getPath: () => dir };
    const autoUpdater = Object.assign(new EventEmitter(), {
      setFeedURL: vi.fn(), checkForUpdates: vi.fn(), quitAndInstall: vi.fn(),
    });
    const dialog = { showMessageBox: vi.fn().mockResolvedValue({ response }) };
    const closeServer = vi.fn();
    const openChangelog = vi.fn();
    const updates = setupUpdates({ app, autoUpdater, dialog, closeServer, openChangelog });
    return { autoUpdater, dialog, closeServer, openChangelog, ...updates };
  }

  it('bundles the same release shown by the update feed and site', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(pkg.build.files).toContain('src/shared/release.json');
    expect(release.version).toBe(pkg.version);
    expect(releaseNotes).toContain(release.summary);
    for (const item of release.items) expect(releaseNotes).toContain(item);
    expect(releaseNotes.length).toBeLessThanOrEqual(1200);
  });

  it('shows downloaded notes before restarting, including when the user returns after Later', async () => {
    const { autoUpdater, dialog, check, closeServer } = setup();
    autoUpdater.emit('update-downloaded', {}, 'New board exports', '1.2.3');
    await Promise.resolve();
    check();
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(2);
    for (const [options] of dialog.showMessageBox.mock.calls) {
      expect(options.message).toContain('1.2.3');
      expect(options.detail).toContain('New board exports');
      expect(options.buttons).toEqual(['Restart', 'Later', 'Full Changelog']);
    }
    expect(closeServer).not.toHaveBeenCalled();
  });

  it.each(['legacy', 'older'])('shows bundled notes only once after a %s upgrade and on demand', async kind => {
    const first = setup(0);
    if (kind === 'legacy') writeFileSync(join(dir, 'window.json'), '{}');
    else writeFileSync(join(dir, 'last-version'), '0.1.9');
    first.workspaceReady(); first.workspaceReady();
    expect(first.dialog.showMessageBox).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ detail: releaseNotes, message: expect.stringContaining(release.version) }));
    const next = setup();
    next.workspaceReady();
    expect(next.dialog.showMessageBox).not.toHaveBeenCalled();
    await next.showNotes();
    expect(next.openChangelog).toHaveBeenCalledOnce();
  });

  it('keeps a new install and normal launches quiet', () => {
    const fresh = setup();
    fresh.workspaceReady();
    expect(fresh.dialog.showMessageBox).not.toHaveBeenCalled();
    expect(readFileSync(join(dir, 'last-version'), 'utf8')).toBe(release.version);
    const reopened = setup();
    reopened.workspaceReady();
    expect(reopened.dialog.showMessageBox).not.toHaveBeenCalled();
  });

  it('defers a new update prompt until the current notes close', async () => {
    const running = setup(0);
    const notes = running.showNotes();
    running.autoUpdater.emit('update-downloaded', {}, 'An update', '1.0.0');
    expect(running.dialog.showMessageBox).toHaveBeenCalledOnce();
    await notes;
    expect(running.dialog.showMessageBox).toHaveBeenCalledTimes(2);
  });

  it('uses the static feed and avoids overlapping checks', () => {
    const { autoUpdater, dialog, check } = setup();
    expect(autoUpdater.setFeedURL).toHaveBeenCalledWith({ url: 'https://github.com/deeflect/chort/releases/latest/download/mac-arm64.json', serverType: 'json' });
    check(); check();
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    autoUpdater.emit('update-not-available');
    expect(dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({ title: 'chort is up to date' }));
    vi.advanceTimersByTime(10 * 60_000);
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it('gives menu feedback when a background check is already running', () => {
    const { autoUpdater, dialog, check } = setup();
    vi.advanceTimersByTime(10_000);
    check();
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    autoUpdater.emit('update-not-available');
    expect(dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({ title: 'chort is up to date' }));
  });

  it('waits for a successful save before installing, and allows Later', async () => {
    const { autoUpdater, closeServer } = setup(0);
    autoUpdater.emit('update-downloaded');
    await vi.waitFor(() => expect(closeServer).toHaveBeenCalledOnce());
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
    closeServer.mock.calls[0][0]();
    expect(autoUpdater.quitAndInstall).toHaveBeenCalledOnce();

    const later = setup(1);
    later.autoUpdater.emit('update-downloaded');
    await vi.waitFor(() => expect(later.dialog.showMessageBox).toHaveBeenCalledOnce());
    expect(later.closeServer).not.toHaveBeenCalled();
  });

  it.each([['chort', false], ['chort Dev', true]])('disables updates for %s (packaged: %s)', (name, isPackaged) => {
    const { autoUpdater, dialog, check } = setup(0, name, isPackaged);
    vi.advanceTimersByTime(10 * 60_000);
    check(false);
    expect(autoUpdater.setFeedURL).not.toHaveBeenCalled();
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    check(true);
    expect(dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({ title: 'Updates unavailable' }));
  });
});
