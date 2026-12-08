import type { Prisma } from '@prisma/client';
import {
  calculateBreakMinutes,
  parseBreakRules,
  readTerminalCapture,
  summarize,
  type TerminalCapture,
  type TimeSummary,
} from 'shared';

export interface CaptureSummaryEntry {
  id: string;
  employeeId: string;
  clockIn: Date;
  clockOut: Date | null;
  breakRules: unknown;
  source?: string;
  approvalMode?: string | null;
  terminalCapture?: unknown;
  captureGroupId?: string | null;
  voidedAt?: Date | null;
  status?: string;
}

const MINUTE = 60_000;

function overlapMinutes(
  capture: TerminalCapture,
  from: number,
  to: number,
  basis: 'assessed' | 'recorded' | 'corrected',
): number {
  const intervals = capture.pauses
    .flatMap((pause) => {
      const end =
        basis === 'assessed'
          ? pause.assessedEnd
          : basis === 'recorded'
            ? pause.originalEnd
            : pause.correctedEnd;
      if (!end) return [];
      const start =
        basis === 'assessed' ? pause.assessedStart : pause.originalStart;
      const first = Math.max(from, Date.parse(start));
      const last = Math.min(to, Date.parse(end));
      return first < last ? [{ first, last }] : [];
    })
    .sort((left, right) => left.first - right.first);

  let through = from;
  let minutes = 0;
  for (const { first, last } of intervals) {
    if (last > through) {
      minutes += (last - Math.max(through, first)) / MINUTE;
      through = last;
    }
  }
  return minutes;
}

/** Measured and later completed pauses are distinct from the assessed deduction. */
export function terminalBreakEvidence(entry: CaptureSummaryEntry) {
  const capture = readTerminalCapture(entry.terminalCapture);
  if (!capture?.pauses.length || !entry.clockOut) return undefined;
  const from = +entry.clockIn;
  const to = +entry.clockOut;
  return {
    recordedMinutes: overlapMinutes(capture, from, to, 'recorded'),
    correctedMinutes: overlapMinutes(capture, from, to, 'corrected'),
    incomplete: capture.pauses.some(
      (p) =>
        p.assessedEnd === null &&
        Date.parse(p.originalStart) >= from &&
        Date.parse(p.originalStart) < to,
    ),
  };
}

function terminalGrossMinutes(
  capture: TerminalCapture,
  from: number,
  to: number,
) {
  return (
    Math.max(0, to - Math.max(from, Date.parse(capture.assessedClockIn))) /
    MINUTE
  );
}

function terminalSummary(
  capture: TerminalCapture,
  from: number,
  to: number,
  automaticMinutes: number,
): TimeSummary {
  const grossMinutes = terminalGrossMinutes(capture, from, to);
  const breakMinutes = capture.pauses.length
    ? Math.min(
        grossMinutes,
        overlapMinutes(capture, to - grossMinutes * MINUTE, to, 'assessed'),
      )
    : Math.min(grossMinutes, automaticMinutes);
  return {
    grossMinutes,
    breakMinutes,
    netMinutes: grossMinutes - breakMinutes,
  };
}

/** Use exact break overlap for a report slice of a terminal capture. */
export function terminalSummaryForRange(
  entry: CaptureSummaryEntry,
  full: TimeSummary,
  from: number,
  to: number,
): TimeSummary | undefined {
  const capture = readTerminalCapture(entry.terminalCapture);
  if (!capture) return undefined;
  const portion = full.grossMinutes
    ? terminalGrossMinutes(capture, from, to) / full.grossMinutes
    : 0;
  return terminalSummary(capture, from, to, full.breakMinutes * portion);
}

/**
 * Supply every member of each capture group, including members outside a report
 * filter. A project split never starts a new break threshold. Solo durations keep
 * millisecond precision; rounding belongs to presentation. Historical ungrouped
 * team entries retain their existing per-entry calculation.
 * Pass `now` only for an explicitly provisional view of an open timer.
 */
export function calculateCaptureSummaries(
  entries: readonly CaptureSummaryEntry[],
  now?: Date,
): Map<string, TimeSummary> {
  const result = new Map<string, TimeSummary>();
  const groups = new Map<string, CaptureSummaryEntry[]>();
  for (const entry of entries) {
    if (entry.voidedAt || entry.status === 'Rejected') continue;
    const end = entry.clockOut ?? now;
    if (!end || end <= entry.clockIn) continue;
    if (!entry.captureGroupId && !entry.terminalCapture) {
      result.set(
        entry.id,
        summarize(entry.clockIn, end, parseBreakRules(entry.breakRules)),
      );
      continue;
    }
    const key = `${entry.employeeId}:${entry.captureGroupId ?? entry.id}`;
    const group = groups.get(key) ?? [];
    group.push(entry);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.sort(
      (a, b) =>
        a.clockIn.getTime() - b.clockIn.getTime() || a.id.localeCompare(b.id),
    );
    const capture = readTerminalCapture(group[0].terminalCapture);
    if (capture) {
      const segments = group.map((entry) => ({
        entry,
        from: +entry.clockIn,
        to: +(entry.clockOut ?? (now as Date)),
      }));
      const totalGross = segments.reduce(
        (total, part) =>
          total + terminalGrossMinutes(capture, part.from, part.to),
        0,
      );
      const deduction = capture.pauses.length
        ? 0
        : calculateBreakMinutes(
            totalGross,
            parseBreakRules(group[0].breakRules),
          );
      for (const { entry, from, to } of segments) {
        const portion = totalGross
          ? terminalGrossMinutes(capture, from, to) / totalGross
          : 0;
        result.set(
          entry.id,
          terminalSummary(capture, from, to, deduction * portion),
        );
      }
      continue;
    }
    const durations = group.map(
      (entry) =>
        (entry.clockOut ?? (now as Date)).getTime() - entry.clockIn.getTime(),
    );
    const totalMs = durations.reduce((sum, duration) => sum + duration, 0);
    const grossMinutes = totalMs / MINUTE;
    const first = group[0];
    // Team web bookings apply their break thresholds to whole minutes.
    // Preserve that basis when a live booking becomes several segments.
    const breakBasis =
      first.source === 'Pwa' && first.approvalMode !== 'Solo'
        ? Math.floor(grossMinutes)
        : grossMinutes;
    const totalBreak = calculateBreakMinutes(
      breakBasis,
      parseBreakRules(first.breakRules),
    );
    let cumulativeMs = 0;
    let allocatedBreak = 0;
    group.forEach((entry, index) => {
      cumulativeMs += durations[index];
      const throughBreak =
        index === group.length - 1
          ? totalBreak
          : (totalBreak * cumulativeMs) / totalMs;
      const breakMinutes = throughBreak - allocatedBreak;
      allocatedBreak = throughBreak;
      const grossMinutes = durations[index] / 60_000;
      result.set(entry.id, {
        grossMinutes,
        breakMinutes,
        netMinutes: grossMinutes - breakMinutes,
      });
    });
  }
  return result;
}

/** Load the other segments used in a capture's break calculation. */
export async function loadCaptureSummaries(
  db: Pick<Prisma.TransactionClient, 'timeEntry'>,
  entries: readonly CaptureSummaryEntry[],
): Promise<Map<string, TimeSummary>> {
  const groups = new Map<
    string,
    { employeeId: string; captureGroupId: string }
  >();
  for (const { employeeId, captureGroupId } of entries) {
    if (captureGroupId) {
      groups.set(`${employeeId}:${captureGroupId}`, {
        employeeId,
        captureGroupId,
      });
    }
  }
  const siblings = groups.size
    ? await db.timeEntry.findMany({ where: { OR: [...groups.values()] } })
    : [];
  const byId = new Map(
    [...entries, ...siblings].map((entry) => [entry.id, entry]),
  );
  return calculateCaptureSummaries([...byId.values()]);
}
