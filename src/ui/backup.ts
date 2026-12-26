import type { App } from './app';
import { tr } from '../i18n';
import { fill, h } from './dom';
import { backedUp, remindLater } from '../core/playtime';

/** Download a backup file: one player's progress, or everyone's. False when there was nothing to download. */
function exportSave(app: App, everyone: boolean): boolean {
  const json = everyone ? app.store.exportAllJson() : app.store.exportJson();
  if (json === null) {
    alert(tr('Some progress on this device could not be read, so no backup was made.'));
    return false;
  }
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `catakana-${everyone ? 'everyone-' : ''}${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

interface BackupButton {
  label: string;
  everyone: boolean;
  class?: string;
  /** asked before anything is downloaded */
  allowed?: () => boolean;
  /** after the player says the file is saved */
  onSaved?: () => void;
}

/**
 * A button that downloads a backup, then asks whether the file was saved. The browser doesn't say when a download is
 * cancelled, and a backup that was never saved must not silence the reminder.
 */
export function backupButton(app: App, o: BackupButton): HTMLElement {
  const ask = h('div', { class: 'backup-ask', role: 'status' });
  const saved = (): void => {
    if (o.everyone) for (const p of app.store.players()) app.store.updatePlayer(p.id, backedUp);
    else app.store.update(backedUp);
    fill(ask);
    o.onSaved?.();
  };
  const start = (): void => {
    if ((o.allowed && !o.allowed()) || !exportSave(app, o.everyone)) return;
    fill(
      ask,
      h('p', null, 'Did the backup file save?'),
      h('div', { class: 'row' }, h('button', { class: 'btn primary small', onClick: saved }, 'Yes, it’s saved'), h('button', { class: 'btn ghost small', onClick: () => fill(ask) }, 'No')),
    );
  };
  return h('div', { class: 'backup' }, h('button', { class: o.class ?? 'btn ghost', onClick: start }, o.label), ask);
}

/** "It's been a while since your last backup", with a button that makes one and one that puts it off for a week. */
export function backupCard(app: App): HTMLElement {
  const everyone = app.store.players().length > 1;
  const never = app.store.data.backup.at === 0;
  return h(
    'section',
    { class: 'level-card' },
    h('h3', null, '💾 Time for a backup'),
    h('p', null, `Progress lives only on this device, and ${never ? 'it has never been backed up' : 'the last backup was over a month ago'}. Save a copy somewhere safe.`),
    h(
      'div',
      { class: 'row' },
      backupButton(app, { label: everyone ? 'Back up everyone' : 'Back up now', everyone, class: 'btn primary', onSaved: () => app.render() }),
      h('button', { class: 'btn ghost', onClick: () => { app.store.update(remindLater); app.render(); } }, 'Later'),
    ),
  );
}
