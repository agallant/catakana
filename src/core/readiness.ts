import { ALL_KANA } from '../data/kana';
import { ALL_WORDS } from '../data/vocab';
import { KANJI } from '../data/kanji';
import { PARTICLES } from '../data/particles';
import { keigoRounds } from '../data/keigo';
import { STOP_BY_ID, STOPS, type StudyLevel } from '../data/journey';
import { levelDone, nextLevel, unitsOf } from './curriculum';
import { sentencesThrough } from './sentences';
import type { GameDef } from '../games/types';
import type { SaveData } from './store';
import type { SrsRecord } from './srs';

/** How far along a level is: what you know of its material, how each skill is going, and what to do next. */

export type Skill = GameDef['skill'];
export const ALL_SKILLS: Skill[] = ['reading', 'writing', 'listening', 'speaking'];

export interface Area {
  id: string;
  label: string;
  total: number;
  /** right several times in a row, and now only checked every few days */
  solid: number;
  /** met in a game but not solid yet */
  learning: number;
}

/** From this box an item is solid: it comes back after three days or more. */
export const SOLID_BOX = 3;

const tierOf = (stop: string): string | undefined => STOP_BY_ID.get(stop)?.tier;

/** Record ids of everything a level teaches, by area. Built once per level: it never changes while the app runs. */
const cache = new Map<StudyLevel, { id: string; label: string; ids: string[] }[]>();
function materialOf(level: StudyLevel): { id: string; label: string; ids: string[] }[] {
  const hit = cache.get(level);
  if (hit) return hit;
  const out =
    level === 'Kana'
      ? [
          { id: 'hiragana', label: 'Hiragana', ids: ALL_KANA.filter((k) => k.script === 'hiragana').map((k) => k.id) },
          { id: 'katakana', label: 'Katakana', ids: ALL_KANA.filter((k) => k.script === 'katakana').map((k) => k.id) },
        ]
      : [
          { id: 'words', label: 'Words', ids: ALL_WORDS.filter((w) => w.tier === level).map((w) => w.id) },
          { id: 'kanji', label: 'Kanji', ids: KANJI.filter((k) => tierOf(k.stop) === level).map((k) => `kj:${k.char}`) },
          {
            id: 'grammar',
            label: 'Grammar and sentences',
            ids: [
              ...sentencesThrough(STOPS.length - 1).filter((s) => tierOf(s.stop) === level).map((s) => s.id),
              ...PARTICLES.filter((p) => tierOf(p.from) === level).map((p) => `particle:${p.id}`),
              ...keigoRounds().filter((r) => tierOf(r.verb.from) === level).map((r) => r.id),
            ],
          },
        ];
  cache.set(level, out);
  return out;
}

export function areasOf(level: StudyLevel, srs: Record<string, SrsRecord>): Area[] {
  return materialOf(level).map(({ id, label, ids }) => {
    const met = ids.map((i) => srs[i]).filter((r): r is SrsRecord => !!r && r.seen > 0);
    const solid = met.filter((r) => r.box >= SOLID_BOX).length;
    return { id, label, total: ids.length, solid, learning: met.length - solid };
  });
}

/** Recent answers in one skill at one level. */
export interface SkillRecord {
  correct: number;
  total: number;
}

const RECENT = 60;

export const skillKey = (level: StudyLevel, skill: Skill): string => `${level}:${skill}`;

/** Add a finished round. Older answers fade, so the score follows how you are doing lately. */
export function addRound(rec: SkillRecord | undefined, correct: number, total: number): SkillRecord {
  const sum = { correct: (rec?.correct ?? 0) + correct, total: (rec?.total ?? 0) + total };
  if (sum.total <= RECENT) return sum;
  const keep = RECENT / sum.total;
  // rounding can land a hair above the total, which a save would reject as damaged
  return { correct: Math.min(RECENT, sum.correct * keep), total: RECENT };
}

/** 0..100, or null before the first round. */
export function skillScore(rec: SkillRecord | undefined): number | null {
  return rec && rec.total > 0 ? Math.round((rec.correct / rec.total) * 100) : null;
}

export type Advice =
  /** the level's lessons are done and enough has stuck */
  | { kind: 'up'; to: StudyLevel }
  /** knows most of the level already, with lessons left: the placement test can skip them */
  | { kind: 'test' }
  /** lessons done, but this area hasn't stuck yet */
  | { kind: 'practise'; area: Area }
  | { kind: 'lessons'; done: number; total: number }
  /** everything in the last level is done and solid */
  | { kind: 'finished' };

const READY_SHARE = 0.5;
const TEST_SHARE = 0.6;

const share = (a: { solid: number; total: number }): number => (a.total ? a.solid / a.total : 1);

export function lessonsDone(level: StudyLevel, save: Pick<SaveData, 'stops'>): { done: number; total: number } {
  const units = unitsOf(level);
  return { done: units.filter((i) => (save.stops[STOPS[i]!.id] ?? 0) >= 1).length, total: units.length };
}

export function adviceFor(level: StudyLevel, save: Pick<SaveData, 'stops' | 'srs'>): Advice {
  const areas = areasOf(level, save.srs);
  const all = share({ solid: areas.reduce((n, a) => n + a.solid, 0), total: areas.reduce((n, a) => n + a.total, 0) });
  if (!levelDone(level, save)) return all >= TEST_SHARE ? { kind: 'test' } : { kind: 'lessons', ...lessonsDone(level, save) };
  const weakest = [...areas].sort((a, b) => share(a) - share(b))[0]!;
  if (share(weakest) < READY_SHARE) return { kind: 'practise', area: weakest };
  const to = nextLevel(level);
  return to ? { kind: 'up', to } : { kind: 'finished' };
}
