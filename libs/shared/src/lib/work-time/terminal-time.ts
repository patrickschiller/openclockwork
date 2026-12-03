const MINUTE = 60_000;
const WALL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export const TERMINAL_BOOKING_ACTIONS = [
  'clock-in',
  'clock-out',
  'pause-start',
  'pause-end',
] as const;
export type TerminalBookingAction = (typeof TERMINAL_BOOKING_ACTIONS)[number];
export type TerminalPauseAction = 'pause-start' | 'pause-end';

export type TerminalRules = {
  startTimes: string[];
  fixedBreaks: { start: string; end: string }[];
  earlyStartMinutes: number;
  breakStartToleranceMinutes: number;
  breakEndToleranceMinutes: number;
  shortBreakMinutes: number;
};

export type TerminalStartFinding =
  | 'early'
  | 'ambiguous'
  | 'late'
  | 'clock-change';

export type TerminalPause = {
  originalStart: string;
  originalEnd: string | null;
  correctedEnd: string | null;
  assessedStart: string;
  assessedEnd: string | null;
  kind: 'fixed' | 'short' | 'actual';
  outsideTolerance: boolean;
};

export type TerminalCapture = {
  rules: TerminalRules;
  originalClockIn: string;
  originalClockOut: string | null;
  assessedClockIn: string;
  startFinding: TerminalStartFinding | null;
  pauses: TerminalPause[];
};

/** Read the application's persisted snapshot. Legacy captures have no snapshot. */
export function readTerminalCapture(value: unknown): TerminalCapture | null {
  return value == null ? null : (value as TerminalCapture);
}

function wallMinutes(value: string): number {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

function localMinutes(value: Date): number {
  return value.getHours() * 60 + value.getMinutes();
}

function validWallTime(value: unknown): value is string {
  return typeof value === 'string' && WALL_TIME.test(value);
}

function inRange(value: unknown, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= max
  );
}

export function parseTerminalRules(value: unknown): TerminalRules | null {
  if (value == null) return null;
  const rule = value as Partial<TerminalRules>;
  if (
    !Array.isArray(rule.startTimes) ||
    rule.startTimes.length > 24 ||
    !rule.startTimes.every(validWallTime) ||
    new Set(rule.startTimes).size !== rule.startTimes.length ||
    !Array.isArray(rule.fixedBreaks) ||
    rule.fixedBreaks.length > 12 ||
    !rule.fixedBreaks.every(
      (slot) =>
        slot &&
        validWallTime(slot.start) &&
        validWallTime(slot.end) &&
        slot.start < slot.end,
    ) ||
    !inRange(rule.earlyStartMinutes, 60) ||
    !inRange(rule.breakStartToleranceMinutes, 60) ||
    !inRange(rule.breakEndToleranceMinutes, 60) ||
    !inRange(rule.shortBreakMinutes, 180)
  ) {
    throw new Error('Invalid terminal timing rules');
  }
  const {
    earlyStartMinutes,
    breakStartToleranceMinutes,
    breakEndToleranceMinutes,
    shortBreakMinutes,
  } = rule;
  const fixedBreaks = rule.fixedBreaks
    .map(({ start, end }) => ({ start, end }))
    .sort((left, right) => left.start.localeCompare(right.start));
  for (let index = 1; index < fixedBreaks.length; index++) {
    if (
      wallMinutes(fixedBreaks[index].start) - breakStartToleranceMinutes <
      wallMinutes(fixedBreaks[index - 1].end)
    ) {
      throw new Error('Fixed terminal break windows overlap');
    }
  }
  return {
    startTimes: [...rule.startTimes].sort(),
    fixedBreaks,
    earlyStartMinutes,
    breakStartToleranceMinutes,
    breakEndToleranceMinutes,
    shortBreakMinutes,
  };
}

/** Resolve a unique minute on the same local date in the installation timezone. */
export function uniqueLocalMinute(
  reference: Date,
  minute: number,
): Date | null {
  const value = new Date(reference);
  value.setHours(0, minute, 0, 0);
  if (localMinutes(value) !== minute) return null;
  const before = new Date(
    value.getTime() - 12 * 60 * MINUTE,
  ).getTimezoneOffset();
  const after = new Date(
    value.getTime() + 12 * 60 * MINUTE,
  ).getTimezoneOffset();
  if (after > before) {
    const alternate = new Date(value.getTime() + (after - before) * MINUTE);
    if (
      localMinutes(alternate) === minute &&
      alternate.getDate() === value.getDate()
    )
      return null;
  }
  return value;
}

export function createTerminalCapture(
  rules: TerminalRules,
  original: Date,
  exactStart = false,
  scheduledStart: string | null = null,
): TerminalCapture {
  const capture: TerminalCapture = {
    rules,
    originalClockIn: original.toISOString(),
    originalClockOut: null,
    assessedClockIn: original.toISOString(),
    startFinding: null,
    pauses: [],
  };
  if (exactStart || rules.startTimes.length === 0) return capture;

  const minute = localMinutes(original);
  const starts = rules.startTimes.map(wallMinutes);
  const assigned =
    scheduledStart && rules.startTimes.includes(scheduledStart)
      ? wallMinutes(scheduledStart)
      : null;
  const previous = starts.filter((time) => time <= minute).at(-1);
  const upcoming = starts.find((time) => time >= minute);
  const inWindow =
    upcoming !== undefined && upcoming - minute <= rules.earlyStartMinutes;
  const target = assigned ?? (inWindow ? upcoming : (previous ?? starts[0]));
  const instant = uniqueLocalMinute(original, target);
  if (!instant || !uniqueLocalMinute(original, minute)) {
    return { ...capture, startFinding: 'clock-change' };
  }
  if (minute > target) return { ...capture, startFinding: 'late' };
  if (minute === target) return capture;
  let finding: TerminalStartFinding | null = null;
  if (target - minute > rules.earlyStartMinutes) finding = 'early';
  else if (
    assigned === null &&
    previous !== undefined &&
    target - previous <= 2 * rules.earlyStartMinutes
  ) {
    finding = 'ambiguous';
  }
  return {
    ...capture,
    assessedClockIn: instant.toISOString(),
    startFinding: finding,
  };
}

export function openTerminalPause(
  capture: TerminalCapture,
  start: Date,
): TerminalCapture {
  const iso = start.toISOString();
  return {
    ...capture,
    pauses: [
      ...capture.pauses,
      {
        originalStart: iso,
        originalEnd: null,
        correctedEnd: null,
        assessedStart: iso,
        assessedEnd: null,
        kind: 'actual',
        outsideTolerance: false,
      },
    ],
  };
}

export function hasOpenTerminalPause(capture: TerminalCapture): boolean {
  return capture.pauses.at(-1)?.assessedEnd === null;
}

export function availableTerminalPause(
  value: unknown,
): TerminalPauseAction | null {
  const capture = readTerminalCapture(value);
  if (!capture || capture.originalClockOut) return null;
  return hasOpenTerminalPause(capture) ? 'pause-end' : 'pause-start';
}

export function closeTerminalCapture(value: unknown, end: Date) {
  const capture = readTerminalCapture(value);
  return capture
    ? { ...capture, originalClockOut: end.toISOString() }
    : undefined;
}

export function finishTerminalPause(
  capture: TerminalCapture,
  end: Date,
  correction = false,
): TerminalCapture {
  const pending = capture.pauses.at(-1);
  if (!pending || pending.assessedEnd !== null)
    throw new Error('No open terminal pause');
  const start = new Date(pending.originalStart);
  if (end <= start)
    throw new Error('Terminal pause must have a positive duration');
  const {
    fixedBreaks,
    breakStartToleranceMinutes,
    breakEndToleranceMinutes,
    shortBreakMinutes,
  } = capture.rules;
  const minute = localMinutes(start);
  const fixed = fixedBreaks.find(
    ({ start: from, end: to }) =>
      minute >= wallMinutes(from) - breakStartToleranceMinutes &&
      minute < wallMinutes(to),
  );
  const targetStart =
    fixed && uniqueLocalMinute(start, wallMinutes(fixed.start));
  const targetEnd = fixed && uniqueLocalMinute(start, wallMinutes(fixed.end));
  const clockChange =
    start.getTimezoneOffset() !== end.getTimezoneOffset() ||
    Boolean(fixed && (!targetStart || !targetEnd));
  let assessedStart = start;
  let assessedEnd = end;
  let kind: TerminalPause['kind'] = 'actual';
  let outsideTolerance = clockChange;

  if (!clockChange && fixed && targetStart && targetEnd) {
    kind = 'fixed';
    const startFits =
      Math.abs(minute - wallMinutes(fixed.start)) <= breakStartToleranceMinutes;
    const endFits =
      Math.abs(
        Math.floor(end.getTime() / MINUTE) - targetEnd.getTime() / MINUTE,
      ) <= breakEndToleranceMinutes;
    if (startFits) assessedStart = targetStart;
    if (endFits) assessedEnd = targetEnd;
    outsideTolerance = !startFits || !endFits;
  } else if (!clockChange && shortBreakMinutes > 0) {
    kind = 'short';
    const target = start.getTime() + shortBreakMinutes * MINUTE;
    outsideTolerance =
      Math.abs(end.getTime() - target) > breakEndToleranceMinutes * MINUTE;
    if (!outsideTolerance) assessedEnd = new Date(target);
  }
  if (assessedEnd <= assessedStart) {
    assessedStart = start;
    assessedEnd = end;
    outsideTolerance = true;
  }
  return {
    ...capture,
    pauses: [
      ...capture.pauses.slice(0, -1),
      {
        ...pending,
        originalEnd: correction ? null : end.toISOString(),
        correctedEnd: correction ? end.toISOString() : null,
        assessedStart: assessedStart.toISOString(),
        assessedEnd: assessedEnd.toISOString(),
        kind,
        outsideTolerance,
      },
    ],
  };
}
