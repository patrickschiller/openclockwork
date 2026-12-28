import { describe, expect, it } from 'vitest';
import {
  requiresSpecialApproval,
  requiresDurationConfirmation,
} from './request-rules.js';
import type { FrameTimeRule } from '../work-time/core-time.js';

function at(h: number, m = 0): Date {
  const d = new Date('2026-05-04T00:00:00');
  d.setHours(h, m, 0, 0);
  return d;
}

describe('requiresSpecialApproval (default frame 07–23)', () => {
  it('false for normal hours', () => {
    expect(requiresSpecialApproval(at(8), at(17))).toBe(false);
  });
  it('true when start is before 07:00', () => {
    expect(requiresSpecialApproval(at(6, 30), at(15))).toBe(true);
  });
  it('true when end is after 23:00', () => {
    expect(requiresSpecialApproval(at(20), at(23, 30))).toBe(true);
  });
  it('false when end is exactly at 23:00', () => {
    expect(requiresSpecialApproval(at(20), at(23, 0))).toBe(false);
  });
  it('true when crossing midnight', () => {
    const start = new Date('2026-05-04T22:00:00');
    const end = new Date('2026-05-05T01:00:00');
    expect(requiresSpecialApproval(start, end)).toBe(true);
  });
});

describe('requiresSpecialApproval (custom frame 06–20)', () => {
  const frame: FrameTimeRule = {
    startHour: 6,
    startMinute: 0,
    endHour: 20,
    endMinute: 0,
  };
  it('06:30 start within frame is fine', () => {
    expect(requiresSpecialApproval(at(6, 30), at(15), frame)).toBe(false);
  });
  it('20:30 end is outside frame', () => {
    expect(requiresSpecialApproval(at(15), at(20, 30), frame)).toBe(true);
  });
  it('05:30 start is outside frame', () => {
    expect(requiresSpecialApproval(at(5, 30), at(10), frame)).toBe(true);
  });
});

describe('requiresDurationConfirmation', () => {
  it.each([
    ['2026-03-28T12:00:00+01:00', '2026-03-29T12:59:00+02:00', false],
    ['2026-03-28T12:00:00+01:00', '2026-03-29T13:00:00+02:00', false],
    ['2026-03-28T12:00:00+01:00', '2026-03-29T13:01:00+02:00', true],
    ['2026-10-24T12:00:00+02:00', '2026-10-25T10:59:00+01:00', false],
    ['2026-10-24T12:00:00+02:00', '2026-10-25T11:00:00+01:00', false],
    ['2026-10-24T12:00:00+02:00', '2026-10-25T11:00:00.001+01:00', true],
    ['2026-10-24T12:00:00+02:00', '2026-10-25T11:01:00+01:00', true],
  ] as const)('uses elapsed time between %s and %s', (start, end, warn) => {
    expect(requiresDurationConfirmation(new Date(start), new Date(end))).toBe(
      warn,
    );
  });
});
