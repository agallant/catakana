import type { App, Screen } from '../ui/app';
import { h, raw } from '../ui/dom';
import { catSvg, FUR_PRESETS } from '../ui/cat';
import { HATS, npcCats } from '../core/cats';
import { sfx } from '../core/audio';
import { checkAchievements } from '../core/progress';

export function catsScreen(app: App): Screen {
  const d = app.store.data;
  const owned = new Set(d.unlockedHats);
  const preview = h('div', { class: 'welcome-cat' }, catSvg(d.look, 'smile', 170));
  const hats = HATS.map((hat) => {
    const have = owned.has(hat.id) || hat.cost === 0;
    return h(
      'button',
      {
        class: `chip ${d.look.hat === hat.id ? 'on' : ''}`,
        onClick: () => {
          if (!have) {
            if (d.fish < hat.cost) return void sfx.wrong();
            if (!app.store.buy('unlockedHats', hat.id, hat.cost)) return app.render();
            // the 8th outfit unlocks Fashionista right away
            checkAchievements(app.store);
          }
          app.store.update((s) => {
            if (hat.cost === 0 || s.unlockedHats.includes(hat.id)) s.look.hat = hat.id;
          });
          sfx.coin();
          app.render();
        },
      },
      hat.name, have ? null : ` 🐟${hat.cost}`,
    );
  });
  const furs = FUR_PRESETS.map((p) =>
    h('button', {
      class: 'swatch',
      style: `background:${p.pattern === 'tuxedo' ? `linear-gradient(135deg, ${p.fur} 62%, #fff 62%)` : p.fur};border-color:${p.accent}`,
      'aria-label': `Fur ${p.pattern} ${p.fur}`,
      onClick: () => {
        app.store.update((s) => Object.assign(s.look, { fur: p.fur, accent: p.accent, pattern: p.pattern }));
        sfx.tap();
        app.render();
      },
    }),
  );
  const all = npcCats();
  const grid = all.map((c) => {
    const got = d.cats.includes(c.id);
    return h('div', { class: `cat-card ${got ? '' : 'unseen'}` }, h('div', null, catSvg(c.look, 'smile', 72)), h('strong', null, got ? c.name : '???'), h('small', null, got ? c.from : 'Not met yet'));
  });
  const el = h(
    'div',
    { class: 'screen cats' },
    h('h2', null, raw(`😺 ${d.name}`)),
    preview,
    h('div', { class: 'swatches' }, furs),
    h('h3', null, 'Wardrobe'),
    h('div', { class: 'chips' }, hats),
    h('h3', null, `Cat collection (${d.cats.length}/${all.length})`),
    h('div', { class: 'cat-grid' }, grid),
  );
  return { el };
}
