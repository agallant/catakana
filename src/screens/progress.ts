import type { App, Screen } from '../ui/app';
import { h } from '../ui/dom';
import { LEVELS, LEVEL_BLURB, type StudyLevel } from '../data/journey';
import { ALL_SKILLS, adviceFor, areasOf, lessonsDone, skillKey, skillScore, type Area, type Skill } from '../core/readiness';
import { setPref } from '../core/prefs';
import { unitIndexFor } from '../core/curriculum';
import { STOPS } from '../data/journey';

const SKILL_LABEL: Record<Skill, string> = { reading: '📖 Reading', writing: '✍️ Writing', listening: '👂 Listening', speaking: '🗣️ Speaking' };

const pct = (n: number, total: number): number => (total ? (n / total) * 100 : 0);

/** One labelled meter. The numbers are written beside it, so the bar itself is hidden from screen readers. */
function meter(label: string, value: string, parts: { cls: string; pct: number }[]): HTMLElement {
  return h(
    'div',
    { class: 'meter' },
    h('div', { class: 'meter-head' }, h('strong', null, label), h('span', null, value)),
    h('div', { class: 'meter-bar', 'aria-hidden': 'true' }, parts.filter((p) => p.pct > 0).map((p) => h('div', { class: p.cls, style: `width:${p.pct}%` }))),
  );
}

const areaMeter = (a: Area): HTMLElement =>
  meter(a.label, `${a.solid} of ${a.total} solid${a.learning ? ` · ${a.learning} learning` : ''}`, [
    { cls: 'meter-solid', pct: pct(a.solid, a.total) },
    { cls: 'meter-learning', pct: pct(a.learning, a.total) },
  ]);

/** What to do next at a level, with one button that does it. */
function advice(app: App, level: StudyLevel): HTMLElement {
  const d = app.store.data;
  const a = adviceFor(level, d);
  const card = (title: string, text: string, button: string, go: () => void): HTMLElement =>
    h('section', { class: 'level-card advice' }, h('h3', null, title), h('p', null, text), h('button', { class: 'btn primary', onClick: go }, button));
  const dojo = (): void => app.go(`dojo/${level}`);
  if (LEVELS.indexOf(level) < LEVELS.indexOf(d.level)) return card(`✓ You are past ${level}`, `You study at ${d.level} now. A little practice keeps ${level} fresh.`, 'Practise', dojo);
  switch (a.kind) {
    case 'up':
      return card(`🎉 Ready for ${a.to}`, `You finished the ${level} lessons and most of it has stuck.`, `Move up to ${a.to}`, () => {
        app.store.update((s) => { s.level = a.to; });
        app.go('map');
      });
    case 'test':
      return card('🧭 You may be past this level', `You already know most of ${level}. The placement test can tell, and it never moves you back.`, 'Take the placement test', () => app.go('placement'));
    case 'practise':
      return card('🐾 Let it sink in', `The ${level} lessons are done. ${a.area.label}: ${a.area.solid} of ${a.area.total} solid. Get past half and you are ready to move on.`, 'Practise', dojo);
    case 'finished':
      return card('👑 Every level finished', 'There is nothing harder here. Keep it fresh with a little practice.', 'Practise', dojo);
    case 'lessons':
      return card('▶ Keep going', `${a.done} of ${a.total} ${level} lessons done.`, 'Next lesson', () => {
        const stop = STOPS[unitIndexFor(level, d)]!;
        if (d.level !== level) app.store.update((s) => { s.level = level; });
        app.go(d.stamps.includes(stop.id) ? `stop/${stop.id}` : `travel/${stop.id}`);
      });
  }
}

/** My progress: for one level, what you know, how each skill is going, and whether to move up. */
export function progressScreen(app: App, params: string[]): Screen {
  const d = app.store.data;
  const level = LEVELS.find((l) => l === params[0]) ?? d.level;
  const lessons = lessonsDone(level, d);
  const el = h(
    'div',
    { class: 'screen progress-screen' },
    h('h2', null, '📈 My progress'),
    h('div', { class: 'chips', role: 'group', 'aria-label': 'Level' }, LEVELS.map((l) => h('button', { class: `chip ${l === level ? 'on' : ''}`, 'aria-pressed': String(l === level), onClick: () => app.go(`progress/${l}`) }, l))),
    h('p', { class: 'hint' }, `${level}: ${LEVEL_BLURB[level]}${level === d.level ? ' (your level)' : ''}`),
    advice(app, level),
    h('h3', null, 'What you know'),
    meter('Lessons', `${lessons.done} of ${lessons.total} done`, [{ cls: 'meter-solid', pct: pct(lessons.done, lessons.total) }]),
    areasOf(level, d.srs).map(areaMeter),
    h('p', { class: 'small meter-key' }, h('span', { class: 'key meter-solid' }), 'Solid: right several times in a row. ', h('span', { class: 'key meter-learning' }), 'Learning: you have met it in a game.'),
    h('h3', null, 'How it is going lately'),
    ALL_SKILLS.map((skill) => {
      const score = skillScore(d.skills[skillKey(level, skill)]);
      return h(
        'div',
        { class: 'skill-row' },
        meter(SKILL_LABEL[skill], score === null ? 'not played yet' : `${score}% right`, [{ cls: 'meter-solid', pct: score ?? 0 }]),
        h('button', { class: 'btn ghost small', 'aria-label': `Practise ${skill}`, onClick: () => { setPref('skill', skill); app.go(`dojo/${level}`); } }, 'Practise'),
      );
    }),
    h('p', { class: 'small' }, `From your last rounds of ${level} games.`),
  );
  return { el };
}
