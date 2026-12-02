import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { Terminal, TerminalChallenge, TimeEntry } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { requiresSpecialApproval, type FrameTimeRule } from 'shared';
import type { WorkSchedulesService } from '../work-schedules/work-schedules.service';
import {
  TIME_ENTRY_ALLOCATION_INCLUDE as ENTRY_INCLUDE,
  type TimeEntryWithAllocation,
} from '../time-entries/time-entries.dto';
import type { TerminalActivityTarget } from './terminal-activity-selection';

export type TerminalPosition = {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  positionTimestamp: Date;
  distanceMeters: number;
} | null;
export function findOpenTerminalEntry(
  tx: Prisma.TransactionClient,
  employeeId: string,
) {
  return tx.timeEntry.findFirst({
    where: { employeeId, clockOut: null, voidedAt: null },
    orderBy: { clockIn: 'desc' },
  });
}

/** A virtual boundary, not two physical terminal bookings. */
export async function switchTerminalActivity(
  tx: Prisma.TransactionClient,
  open: TimeEntry,
  activity: TerminalActivityTarget,
  at: Date,
  frame: FrameTimeRule,
) {
  if (at <= open.clockIn)
    throw new ConflictException({
      code: 'TERMINAL_ACTIVITY_SWITCH_TOO_EARLY',
      message: 'Clock has not advanced; retry the activity switch',
    });

  const captureGroupId = open.captureGroupId ?? randomUUID();
  const start = open.captureGroupId
    ? await tx.timeEntry.findFirst({
        where: { employeeId: open.employeeId, captureGroupId },
        orderBy: [{ clockIn: 'asc' }, { id: 'asc' }],
        select: { breakRules: true },
      })
    : open;
  const requiresApproval = requiresSpecialApproval(open.clockIn, at, frame);
  const closed = await tx.timeEntry.updateMany({
    where: {
      id: open.id,
      clockOut: null,
      voidedAt: null,
      revision: open.revision,
    },
    data: {
      captureGroupId,
      clockOut: at,
      revision: { increment: 1 },
      status: requiresApproval ? 'Pending' : 'Approved',
      requiresApproval,
      frameApproverId: null,
      frameApprovedRevision: null,
    },
  });
  if (closed.count !== 1)
    throw new ConflictException('Time entry was already changed');

  return tx.timeEntry.create({
    data: {
      ...activity,
      employeeId: open.employeeId,
      clockIn: at,
      source: 'Terminal',
      status: 'Open',
      approvalMode: open.approvalMode,
      captureGroupId,
      breakRules: (start ?? open).breakRules ?? Prisma.JsonNull,
      requiresApproval: requiresSpecialApproval(at, null, frame),
    },
    select: { id: true },
  });
}

/** Shared QR/PIN write path. Caller owns security locks, validation and audit. */
export async function bookTerminalTime(
  tx: Prisma.TransactionClient,
  employeeId: string,
  challenge: TerminalChallenge & { terminal: Terminal },
  bookingNow: Date,
  schedule: Awaited<ReturnType<WorkSchedulesService['resolveForEmployee']>>,
  position: TerminalPosition,
  expectedAction?: 'clock-in' | 'clock-out',
  activity?: TerminalActivityTarget,
) {
  const open = await findOpenTerminalEntry(tx, employeeId);
  const action = open ? 'clock-out' : 'clock-in';
  if (expectedAction && expectedAction !== action) {
    throw new ConflictException({
      code: 'TERMINAL_ACTION_MISMATCH',
      message: `Current employee state requires ${action}`,
      action,
    });
  }

  let booked: TimeEntryWithAllocation;
  if (action === 'clock-in') {
    const today = localTodayAsUtcDate(bookingNow);
    const dailyBlock = await tx.timeEntry.findFirst({
      where: { employeeId, bookingDate: today, voidedAt: null },
      select: { id: true },
    });
    if (dailyBlock) {
      throw new ConflictException('Today already has a daily-block booking');
    }
    booked = await tx.timeEntry.create({
      data: {
        ...activity,
        employeeId,
        clockIn: bookingNow,
        source: 'Terminal',
        approvalMode: 'Team',
        breakRules: schedule.breakRules,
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
  return { entry: booked, action: action as 'clock-in' | 'clock-out' };
}

function localTodayAsUtcDate(now = new Date()): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}
