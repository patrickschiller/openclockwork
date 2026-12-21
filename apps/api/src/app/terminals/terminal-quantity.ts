import { ConflictException } from '@nestjs/common';
import type { Prisma, TerminalBookingGrant } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { terminalActivityEligibility } from './terminal-activity-selection';
import type { KioskQuantityPromptDto } from './terminal-auth.dto';

const WINDOW_MS = 30_000;

export const quantityTokenHash = (value: string) =>
  createHash('sha256').update(value).digest('hex');

export const discardQuantity = {
  quantityTokenHash: null,
  quantityEntryId: null,
  quantityActivityId: null,
  quantityRevision: null,
  quantityUnit: null,
} as const;

export function invalidateQuantities(
  tx: Prisma.TransactionClient,
  where: Prisma.TerminalBookingGrantWhereInput,
) {
  return tx.terminalBookingGrant.updateMany({
    where: { ...where, quantityTokenHash: { not: null } },
    data: discardQuantity,
  });
}

async function captureEnabled(tx: Prisma.TransactionClient) {
  const settings = await tx.installationSettings.findUnique({
    where: { id: 1 },
    select: { mode: true, quantityCaptureEnabled: true },
  });
  return settings?.mode === 'Team' && settings.quantityCaptureEnabled;
}

/** Only an actual close can produce this continuation. It is not a second PIN
 * booking grant: no employee identifiers or selectable target go to the client. */
export async function offerQuantity(
  tx: Prisma.TransactionClient,
  employeeId: string,
  entryId: string,
  at: Date,
) {
  if (!(await captureEnabled(tx))) return;
  const entry = await tx.timeEntry.findFirst({
    where: {
      id: entryId,
      employeeId,
      clockOut: at,
      voidedAt: null,
      status: { not: 'Rejected' },
      serviceOrderId: null,
      quantity: null,
      catalogActivity: {
        ...terminalActivityEligibility(employeeId),
        quantityUnit: { not: null },
      },
    },
    select: {
      clockIn: true,
      revision: true,
      catalogActivity: { select: { id: true, name: true, quantityUnit: true } },
    },
  });
  const activity = entry?.catalogActivity;
  if (!entry || !activity?.quantityUnit) return;
  const permission = `octq_${randomBytes(32).toString('base64url')}`;
  const prompt: KioskQuantityPromptDto = {
    permission,
    activity: activity.name,
    unit: activity.quantityUnit,
    clockIn: entry.clockIn.toISOString(),
    clockOut: at.toISOString(),
    expiresAt: new Date(at.getTime() + WINDOW_MS).toISOString(),
  };
  return {
    prompt,
    data: {
      quantityTokenHash: quantityTokenHash(permission),
      quantityEntryId: entryId,
      quantityRevision: entry.revision,
      quantityActivityId: activity.id,
      quantityUnit: activity.quantityUnit,
    },
  };
}

export function invalidQuantity(): never {
  throw new ConflictException({
    code: 'TERMINAL_QUANTITY_UNAVAILABLE',
    message: 'The optional quantity permission is no longer available',
  });
}

/** Caller holds the installation and employee locks and has revalidated the
 * paired device and PIN. An explicit skip consumes the permission without
 * touching a time entry. Roll back together if the user-visible facts changed. */
export async function consumeQuantity(
  tx: Prisma.TransactionClient,
  grant: TerminalBookingGrant,
  quantity: number | null,
) {
  const {
    quantityEntryId: id,
    quantityActivityId: activityId,
    quantityRevision: revision,
    quantityUnit: unit,
    employeeId,
    consumedAt,
  } = grant;
  if (
    !consumedAt ||
    !id ||
    !activityId ||
    revision === null ||
    !unit ||
    Date.now() >= consumedAt.getTime() + WINDOW_MS ||
    (grant.action !== 'activity' && grant.action !== 'clock-out')
  )
    invalidQuantity();

  const consumed = await tx.terminalBookingGrant.updateMany({
    where: { id: grant.id, quantityTokenHash: grant.quantityTokenHash },
    data: discardQuantity,
  });
  if (consumed.count !== 1) invalidQuantity();
  if (quantity === null) return null;
  if (!(await captureEnabled(tx))) invalidQuantity();

  const where: Prisma.TimeEntryWhereInput = {
    id,
    employeeId,
    revision,
    activityId,
    clockOut: consumedAt,
    quantity: null,
    voidedAt: null,
    status: { not: 'Rejected' },
    serviceOrderId: null,
    catalogActivity: {
      ...terminalActivityEligibility(employeeId),
      quantityUnit: unit,
    },
  };
  const entry = await tx.timeEntry.findFirst({
    where,
    select: { frameApprovedRevision: true },
  });
  if (!entry) invalidQuantity();
  const saved = await tx.timeEntry.updateMany({
    where,
    data: {
      quantity,
      quantityUnit: unit,
      revision: { increment: 1 },
      ...(entry.frameApprovedRevision === revision
        ? { frameApprovedRevision: revision + 1 }
        : {}),
    },
  });
  if (saved.count !== 1) invalidQuantity();
  return { id, employeeId, clockOut: consumedAt.toISOString() };
}
