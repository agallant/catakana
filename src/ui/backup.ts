import type { App } from './app';
import { h } from './dom';
import { backedUp, remindLater } from '../core/playtime';

/** Download a backup file: one player's progress, or everyone's. */
export function exportSave(app: App, everyone: boolean): void {
  const json = everyone ? app.store.exportAllJson() : app.store.exportJson();
  if (json === null) return alert('Some progress on this device could not be read, so no backup was made.');
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `catakana-${everyone ? 'everyone-' : ''}${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  if (everyone) for (const p of app.store.players()) app.store.updatePlayer(p.id, backedUp);
  else app.store.update(backedUp);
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
      h('button', { class: 'btn primary', onClick: () => { exportSave(app, everyone); app.render(); } }, everyone ? 'Back up everyone' : 'Back up now'),
      h('button', { class: 'btn ghost', onClick: () => { app.store.update((d) => remindLater(d)); app.render(); } }, 'Later'),
    ),
  );
}
