import { describe, expect, it } from 'vitest';
import { summarizeScheduledWorkday } from './scheduled-workday.js';

const breakRules = [{ afterMinutes: 30, breakMinutes: 30 }];
const time = (value: string) => new Date(`2026-01-05T${value}Z`);
const interval = (id: string, start: string, end: string | null) => ({
  id,
  clockIn: time(start),
  clockOut: end ? time(end) : null,
});
const workday = (...entries: ReturnType<typeof interval>[]) =>
  summarizeScheduledWorkday(
    entries,
    time('07:00:00'),
    time('16:00:00'),
    breakRules,
  );

describe('regular workday accounting', () => {
  it.each([
    ['06:55:00', '16:00:00', 540, 30, 510, 0],
    ['07:05:00', '16:00:00', 535, 30, 505, 0],
    ['07:05:00', '16:05:00', 540, 30, 510, 5],
    ['05:30:00', '07:00:00', 0, 0, 0, 0],
    ['07:30:00', '07:50:00', 20, 0, 20, 0],
    ['16:00:00', '16:30:00', 30, 30, 0, 30],
  ])(
    'calculates %s to %s without changing either punch',
    (
      start,
      end,
      creditedGrossMinutes,
      deduction,
      netMinutes,
      afterRegularEndMinutes,
    ) => {
      const entry = interval('recorded', start, end);
      expect(workday(entry).get(entry.id)).toEqual({
        creditedGrossMinutes,
        breakMinutes: deduction,
        netMinutes,
        afterRegularEndMinutes,
      });
      expect(entry.clockIn).toEqual(time(start));
      expect(entry.clockOut).toEqual(time(end));
    },
  );

  it('retains the first second after scheduled end', () => {
    const row = workday(interval('late', '07:00:00', '16:00:01')).get('late');
    expect(row?.afterRegularEndMinutes).toBe(1 / 60);
  });

  it('deducts once across the day, leaves gaps out, and excludes the open timer', () => {
    const results = workday(
      interval('afternoon', '11:15:00', '16:10:00'),
      interval('open', '16:20:00', null),
      interval('morning', '07:00:00', '11:00:00'),
    );
    expect([...results]).toEqual([
      [
        'morning',
        {
          creditedGrossMinutes: 240,
          breakMinutes: 30,
          netMinutes: 210,
          afterRegularEndMinutes: 0,
        },
      ],
      [
        'afternoon',
        {
          creditedGrossMinutes: 295,
          breakMinutes: 0,
          netMinutes: 295,
          afterRegularEndMinutes: 10,
        },
      ],
    ]);
  });

  it('allocates the deduction to other regular time before using late time', () => {
    const results = workday(
      interval('crosses-end', '15:50:00', '16:10:00'),
      interval('late', '16:20:00', '16:40:00'),
    );
    expect(results.get('crosses-end')).toMatchObject({
      breakMinutes: 20,
      afterRegularEndMinutes: 10,
    });
    expect(results.get('late')).toMatchObject({
      breakMinutes: 10,
      afterRegularEndMinutes: 20,
    });
  });

  it.each([
    ['2026-01-05T06:00:00Z', '2026-01-05T15:00:00Z'],
    ['2026-07-06T05:00:00Z', '2026-07-06T14:00:00Z'],
  ])(
    'uses the supplied local boundaries during winter and summer',
    (from, to) => {
      const start = new Date(from);
      const end = new Date(to);
      const results = summarizeScheduledWorkday(
        [{ id: 'day', clockIn: new Date(+start - 300_000), clockOut: end }],
        start,
        end,
        breakRules,
      );
      expect(results.get('day')?.netMinutes).toBe(510);
    },
  );

  it.each([
    ['13:00:00', 0],
    ['13:01:00', 30],
    ['16:00:00', 30],
    ['16:01:00', 45],
  ])('keeps independently configured break tiers at %s', (end, deduction) => {
    const results = summarizeScheduledWorkday(
      [interval('reference', '07:00:00', end)],
      time('07:00:00'),
      time('16:00:00'),
      [
        { afterMinutes: 361, breakMinutes: 30 },
        { afterMinutes: 541, breakMinutes: 45 },
      ],
    );
    expect(results.get('reference')?.breakMinutes).toBe(deduction);
  });
});
