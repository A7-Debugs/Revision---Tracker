import type { MasteryStatus } from '@/engine/mastery';

export const COLORS = {
  accent: '#7ce281',
  info: '#6ea8fe',
  warn: '#ffb454',
  danger: '#ff6b6b',
  violet: '#b392f0',
  gold: '#e8c872',
  track: '#24252c',
};

export function scoreColor(score: number | null): string {
  if (score === null) return '#4a4b56';
  if (score >= 80) return COLORS.accent;
  if (score >= 60) return COLORS.info;
  if (score >= 40) return COLORS.warn;
  return COLORS.danger;
}

/** Mastery statuses: neutral greys while learning, amber while fragile, blue developing, greens when secure. */
export const STATUS_COLOR: Record<MasteryStatus, string> = {
  'not-started': '#24252c',
  learning: '#4a4b56',
  consolidating: '#ffb454',
  developing: '#6ea8fe',
  strong: '#9ad7a0',
  'exam-ready': '#7ce281',
};
