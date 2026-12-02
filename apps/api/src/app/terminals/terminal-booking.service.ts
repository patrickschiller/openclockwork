import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type {
  Prisma,
  Terminal,
  TerminalChallenge,
  TimeEntry,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  availableTerminalPause,
  closeTerminalCapture,
  createTerminalCapture,
  finishTerminalPause,
  openTerminalPause,
  readTerminalCapture,
  requiresSpecialApproval,
  type TerminalBookingAction,
} from 'shared';
import type { WorkSchedulesService } from '../work-schedules/work-schedules.service';

export type TerminalPosition = {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  positionTimestamp: Date;
  distanceMeters: number;
} | null;
const ENTRY_INCLUDE = {
  project: { select: { code: true, name: true } },
  serviceOrder: { select: { orderNo: true, title: true } },
} as const;

/** Shared QR/PIN write path. Caller owns security locks, validation and audit. */
export async function bookTerminalTime(
  tx: Prisma.TransactionClient,
  employeeId: string,
  challenge: TerminalChallenge & { terminal: Terminal },
  bookingNow: Date,
  schedule: Awaited<ReturnType<WorkSchedulesService['resolveForEmployee']>>,
  position: TerminalPosition,
  expectedAction?: TerminalBookingAction,
  expectedPause?: { id: string | null; revision: number | null },
) {
  const open = await tx.timeEntry.findFirst({
    where: { employeeId, clockOut: null, voidedAt: null },
    orderBy: { clockIn: 'desc' },
  });
  const defaultAction = open ? 'clock-out' : 'clock-in';
  const action = expectedAction ?? defaultAction;
  const isPause = action === 'pause-start' || action === 'pause-end';
  if (
    isPause
      ? !open ||
        action !== availableTerminalPause(open.terminalCapture) ||
        expectedPause?.id !== open.id ||
        expectedPause.revision !== open.revision
      : action !== defaultAction
  ) {
    throw new ConflictException({
      code: 'TERMINAL_ACTION_MISMATCH',
      message: 'The current employee state no longer permits this action',
      action: defaultAction,
    });
  }

  let booked: TimeEntry & {
    project: { code: string; name: string } | null;
    serviceOrder: { orderNo: string; title: string } | null;
  };
  if (action === 'clock-in') {
    const today = localTodayAsUtcDate(bookingNow);
    const dailyBlock = await tx.timeEntry.findFirst({
      where: { employeeId, bookingDate: today, voidedAt: null },
      select: { id: true },
    });
    if (dailyBlock) {
      throw new ConflictException('Today already has a daily-block booking');
    }
    const capture = schedule.terminalRules
      ? createTerminalCapture(
          schedule.terminalRules,
          bookingNow,
          schedule.terminalExactStart,
          schedule.terminalScheduledStart,
        )
      : undefined;
    booked = await tx.timeEntry.create({
      data: {
        employeeId,
        clockIn: bookingNow,
        source: 'Terminal',
        approvalMode: 'Team',
        breakRules: schedule.breakRules,
        captureGroupId: capture ? randomUUID() : null,
        terminalCapture: capture,
        status: 'Open',
        requiresApproval: requiresSpecialApproval(
          bookingNow,
          null,
          schedule.frame,
        ),
        latitude: position?.latitude ?? null,
        longitude: position?.longitude ?? null,
        accuracyMeters: position?.accuracyMeters ?? null,
        terminalDistanceMeters: position?.distanceMeters ?? null,
        terminalRadiusMeters: position ? challenge.terminal.radiusMeters : null,
        terminalMaxAccuracyMeters: position
          ? challenge.terminal.maxAccuracyMeters
          : null,
        positionTimestamp: position?.positionTimestamp ?? null,
        terminalLocationLabel: challenge.terminal.locationLabel,
        terminalId: challenge.terminalId,
        clockInChallengeId: challenge.id,
      },
      include: ENTRY_INCLUDE,
    });
  } else if (isPause && open) {
    const capture = readTerminalCapture(open.terminalCapture);
    if (!capture) throw new ConflictException('Pausable time entry required');
    const previousPause = capture.pauses.at(-1);
    const previousStamp = new Date(
      previousPause?.originalEnd ??
        previousPause?.originalStart ??
        capture.originalClockIn,
    );
    if (bookingNow <= previousStamp) {
      throw new ConflictException('The punch must follow the previous stamp');
    }
    booked = await tx.timeEntry.update({
      where: { id: open.id, clockOut: null, revision: open.revision },
      data: {
        terminalCapture:
          action === 'pause-start'
            ? openTerminalPause(capture, bookingNow)
            : finishTerminalPause(capture, bookingNow),
        revision: { increment: 1 },
      },
      include: ENTRY_INCLUDE,
    });
  } else {
    if (!open) throw new ConflictException('No open entry to close');
    if (bookingNow <= open.clockIn) {
      throw new BadRequestException('Clock-out must be after clock-in');
    }
    const requires = requiresSpecialApproval(
      open.clockIn,
      bookingNow,
      schedule.frame,
    );
    const updated = await tx.timeEntry.updateMany({
      where: { id: open.id, clockOut: null },
      data: {
        clockOut: bookingNow,
        terminalCapture: closeTerminalCapture(open.terminalCapture, bookingNow),
        revision: { increment: 1 },
        status: requires ? 'Pending' : 'Approved',
        requiresApproval: requires,
        frameApproverId: null,
        frameApprovedRevision: null,
        clockOutLatitude: position?.latitude ?? null,
        clockOutLongitude: position?.longitude ?? null,
        clockOutAccuracyMeters: position?.accuracyMeters ?? null,
        clockOutTerminalDistanceMeters: position?.distanceMeters ?? null,
        clockOutTerminalRadiusMeters: position
          ? challenge.terminal.radiusMeters
          : null,
        clockOutTerminalMaxAccuracyMeters: position
          ? challenge.terminal.maxAccuracyMeters
          : null,
        clockOutPositionTimestamp: position?.positionTimestamp ?? null,
        clockOutTerminalLocationLabel: challenge.terminal.locationLabel,
        clockOutTerminalId: challenge.terminalId,
        clockOutChallengeId: challenge.id,
      },
    });
    if (updated.count !== 1) {
      throw new ConflictException('Time entry was already closed');
    }
    const row = await tx.timeEntry.findUnique({
      where: { id: open.id },
      include: ENTRY_INCLUDE,
    });
    if (!row) throw new NotFoundException('Time entry not found');
    booked = row;
  }
  await tx.terminalChallengeRedemption.create({
    data: {
      challengeId: challenge.id,
      employeeId,
      timeEntryId: booked.id,
      action,
    },
  });
  return { entry: booked, action };
}

function localTodayAsUtcDate(now = new Date()): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}
