/// <reference types="jest" />
import { compareWorkingTime, comparisonStart } from './working-time-comparison';

it('distinguishes no boundary, pre-start, inclusive start and a clipped month', () => {
  expect(comparisonStart('2026-12-01', '2026-12-31')).toBe('2026-12-01');
  expect(comparisonStart('2026-12-01', '2026-12-31', '2027-01-01')).toBeNull();
  expect(comparisonStart('2027-01-01', '2027-01-01', '2027-01-01')).toBe(
    '2027-01-01',
  );
  expect(comparisonStart('2027-01-01', '2027-01-31', '2027-01-12')).toBe(
    '2027-01-12',
  );
});

type ComparisonInput = Parameters<typeof compareWorkingTime>[0];

const weekdayContract: ComparisonInput['snapshots'][number] = {
  effectiveFrom: new Date('2026-07-01'),
  effectiveTo: null,
  employmentStart: new Date('2026-07-01'),
  employmentEnd: null,
  weeklyHours: 40,
  workingDays: 31,
  holidayCalendar: 'NONE',
  holidayDates: [],
};

function compare(overrides: Partial<ComparisonInput>) {
  return compareWorkingTime({
    employeeId: 'employee',
    employeeName: 'Test Employee',
    from: '2026-07-06',
    to: '2026-07-06',
    snapshots: [weekdayContract],
    excused: [],
    actualMinutes: 0,
    actualMinutesByDate: new Map(),
    openEntryCount: 0,
    ...overrides,
  });
}

describe('compareWorkingTime covered absence days', () => {
  it('lists sickness only on contractual workdays that are not holidays', () => {
    const result = compare({
      from: '2026-07-03',
      to: '2026-07-07',
      snapshots: [{ ...weekdayContract, holidayDates: ['2026-07-06'] }],
      excused: [
        {
          from: new Date('2026-07-03'),
          to: new Date('2026-07-07'),
          source: 'Absence',
          classification: 'Sickness',
        },
      ],
    });

    expect(result).toMatchObject({
      targetMinutes: 0,
      actualMinutes: 0,
      differenceMinutes: 0,
    });
    expect(result.coveredAbsenceDays).toEqual(
      ['2026-07-03', '2026-07-07'].map((date) => ({
        date,
        coverage: 1,
        targetMinutes: 0,
        targetReductionMinutes: 480,
        actualMinutes: 0,
        sources: [{ source: 'Absence', classification: 'Sickness' }],
      })),
    );
  });

  it.each<[string, number]>([
    ['2026-07-04', 32],
    ['2026-07-05', 64],
  ])('includes sickness on a scheduled weekend workday (%s)', (date, mask) => {
    const result = compare({
      from: date,
      to: date,
      snapshots: [{ ...weekdayContract, weeklyHours: 8, workingDays: mask }],
      excused: [
        {
          from: new Date(date),
          to: new Date(date),
          source: 'Absence',
          classification: 'Sickness',
        },
      ],
    });

    expect(result.targetMinutes).toBe(0);
    expect(result.coveredAbsenceDays).toEqual([
      {
        date,
        coverage: 1,
        targetMinutes: 0,
        targetReductionMinutes: 480,
        actualMinutes: 0,
        sources: [{ source: 'Absence', classification: 'Sickness' }],
      },
    ]);
  });

  it('uses maximum coverage for overlapping absences and retains booked actual minutes', () => {
    const halfDay: ComparisonInput['excused'][number] = {
      from: new Date('2026-07-06'),
      to: new Date('2026-07-07'),
      halfDayStart: true,
      halfDayEnd: true,
      source: 'Request',
      classification: 'Vacation',
    };

    const result = compare({
      to: '2026-07-07',
      excused: [
        halfDay,
        { ...halfDay },
        { ...halfDay, classification: 'SpecialLeave' },
        {
          from: new Date('2026-07-07'),
          to: new Date('2026-07-07'),
          source: 'Absence',
          classification: 'Sickness',
        },
      ],
      actualMinutes: 180,
      actualMinutesByDate: new Map([['2026-07-06', 180]]),
    });

    expect(result).toMatchObject({
      targetMinutes: 240,
      actualMinutes: 180,
      differenceMinutes: -60,
    });
    expect(result.coveredAbsenceDays).toEqual([
      {
        date: '2026-07-06',
        coverage: 0.5,
        targetMinutes: 240,
        targetReductionMinutes: 240,
        actualMinutes: 180,
        sources: [
          { source: 'Request', classification: 'SpecialLeave' },
          { source: 'Request', classification: 'Vacation' },
        ],
      },
      {
        date: '2026-07-07',
        coverage: 1,
        targetMinutes: 0,
        targetReductionMinutes: 480,
        actualMinutes: 0,
        sources: [
          { source: 'Absence', classification: 'Sickness' },
          { source: 'Request', classification: 'SpecialLeave' },
          { source: 'Request', classification: 'Vacation' },
        ],
      },
    ]);
  });

  it('keeps the comparison unknown through a gap while showing covered dates with a confirmed schedule', () => {
    const result = compare({
      to: '2026-07-07',
      snapshots: [
        { ...weekdayContract, effectiveFrom: new Date('2026-07-07') },
      ],
      excused: [
        {
          from: new Date('2026-07-06'),
          to: new Date('2026-07-07'),
          source: 'Absence',
          classification: 'Training',
        },
      ],
    });

    expect(result).toMatchObject({
      targetStatus: 'Unknown',
      targetMinutes: null,
      differenceMinutes: null,
      unknownDates: ['2026-07-06'],
    });
    expect(result.coveredAbsenceDays).toEqual([
      {
        date: '2026-07-07',
        coverage: 1,
        targetMinutes: 0,
        targetReductionMinutes: 480,
        actualMinutes: 0,
        sources: [{ source: 'Absence', classification: 'Training' }],
      },
    ]);
  });
});
