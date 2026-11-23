import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, weekday } from './id';

describe('calendar dates (Europe/London)', () => {
  it('adds days across the spring clock change', () => {
    expect(addDays('2027-03-27', 1)).toBe('2027-03-28');
    expect(addDays('2027-03-27', 2)).toBe('2027-03-29');
  });
  it('adds days across the autumn clock change', () => {
    expect(addDays('2026-10-24', 1)).toBe('2026-10-25');
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
  });
  it('counts whole days regardless of DST', () => {
    expect(daysBetween('2027-03-01', '2027-04-01')).toBe(31);
    expect(daysBetween('2026-10-01', '2026-11-01')).toBe(31);
    expect(daysBetween('2026-11-23', '2027-06-07')).toBe(196);
  });
  it('handles month and year ends and negative steps', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });
  it('knows the weekday', () => {
    expect(weekday('2026-11-23')).toBe(1); // Monday
    expect(weekday('2027-03-28')).toBe(0); // Sunday, DST change
  });
});
