import { describe, expect, it, vi } from 'vitest';
import {
  createTerminalCapture,
  finishTerminalPause,
  openTerminalPause,
  parseTerminalRules,
  type TerminalRules,
} from './terminal-time.js';

const rules: TerminalRules = {
  startTimes: ['07:00', '08:00', '09:00', '09:30'],
  fixedBreaks: [
    { start: '09:30', end: '10:00' },
    { start: '13:00', end: '13:30' },
  ],
  earlyStartMinutes: 15,
  breakStartToleranceMinutes: 3,
  breakEndToleranceMinutes: 2,
  shortBreakMinutes: 15,
};

function local(value: string): Date {
  return new Date(`2026-11-25T${value}:00`);
}

describe('terminal timing', () => {
  it.each([
    ['06:48', null, false, '07:00', null],
    ['06:45', null, false, '07:00', null],
    ['06:40', null, false, '07:00', 'early'],
    ['07:06', '07:00', false, '07:06', 'late'],
    ['08:52', null, false, '09:00', null],
    ['09:16', null, false, '09:30', 'ambiguous'],
    ['09:18', '09:30', false, '09:30', null],
    ['06:48', '07:00', true, '06:48', null],
  ])(
    'assesses arrival %s independently of the original punch',
    (punch, scheduled, exact, assessed, finding) => {
      expect(
        createTerminalCapture(rules, local(punch), exact, scheduled),
      ).toMatchObject({
        originalClockIn: local(punch).toISOString(),
        assessedClockIn: local(assessed).toISOString(),
        startFinding: finding,
      });
    },
  );

  it.each([
    ['09:29', '10:01', '09:30', '10:00', 'fixed', false],
    ['12:59', '13:32', '13:00', '13:30', 'fixed', false],
    ['12:59', '13:38', '13:00', '13:38', 'fixed', true],
    ['13:00', '13:41', '13:00', '13:41', 'fixed', true],
    ['14:42', '14:55', '14:42', '14:57', 'short', false],
    ['14:42', '14:58', '14:42', '14:57', 'short', false],
    ['14:42', '15:05', '14:42', '15:05', 'short', true],
  ])(
    'assesses pause %s–%s using the rule for its start',
    (start, end, assessedStart, assessedEnd, kind, outsideTolerance) => {
      const capture = createTerminalCapture(rules, local('06:48'));
      const updated = finishTerminalPause(
        openTerminalPause(capture, local(start)),
        local(end),
      );
      expect(updated.pauses).toEqual([
        {
          originalStart: local(start).toISOString(),
          originalEnd: local(end).toISOString(),
          correctedEnd: null,
          assessedStart: local(assessedStart).toISOString(),
          assessedEnd: local(assessedEnd).toISOString(),
          kind,
          outsideTolerance,
        },
      ]);
    },
  );

  it('preserves both instants and their elapsed duration across a clock change', () => {
    vi.stubEnv('TZ', 'Europe/Berlin');
    try {
      const start = new Date('2026-10-25T00:55:00Z');
      const end = new Date('2026-10-25T01:10:00Z');
      const capture = createTerminalCapture(rules, start, true);
      expect(
        finishTerminalPause(openTerminalPause(capture, start), end).pauses[0],
      ).toMatchObject({
        originalStart: start.toISOString(),
        originalEnd: end.toISOString(),
        assessedStart: start.toISOString(),
        assessedEnd: end.toISOString(),
        outsideTolerance: true,
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('does not turn a corrected end into a recorded punch', () => {
    const capture = createTerminalCapture(rules, local('07:00'));
    const corrected = finishTerminalPause(
      openTerminalPause(capture, local('13:00')),
      local('13:28'),
      true,
    );
    expect(corrected.pauses[0]).toMatchObject({
      originalEnd: null,
      correctedEnd: local('13:28').toISOString(),
      assessedEnd: local('13:30').toISOString(),
    });
  });

  it('rejects ambiguous fixed windows and duplicate starts', () => {
    expect(() =>
      parseTerminalRules({
        ...rules,
        fixedBreaks: [...rules.fixedBreaks, { start: '13:32', end: '14:00' }],
      }),
    ).toThrow('overlap');
    expect(() =>
      parseTerminalRules({
        ...rules,
        startTimes: ['07:00', '07:00'],
      }),
    ).toThrow('Invalid');
  });
});
