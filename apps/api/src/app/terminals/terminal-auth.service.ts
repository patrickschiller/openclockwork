import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Prisma, TerminalBookingGrant } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { availableTerminalPause, type TerminalBookingAction } from 'shared';
import { PrismaService } from '../prisma/prisma.service';
import { WorkSchedulesService } from '../work-schedules/work-schedules.service';
import { EventsGateway } from '../events/events.gateway';
import { TerminalAuditService } from './terminal-audit.service';
import { TerminalPinService } from './terminal-pin.service';
import { TerminalsService } from './terminals.service';
import {
  assertTerminalTeamMode,
  lockTerminalSecurity,
} from './terminal-security-locks';
import {
  listAssignedTerminalProjects,
  listEligibleTerminalActivities,
  resolveTerminalActivity,
} from './terminal-activity-selection';
import {
  bookTerminalTime,
  findOpenTerminalEntry,
  switchTerminalActivity,
} from './terminal-booking.service';
import {
  consumeQuantity,
  invalidateQuantities,
  invalidQuantity,
  offerQuantity,
  quantityTokenHash,
} from './terminal-quantity';
import type { TerminalDevicePrincipal } from './terminal-device.guard';
import type {
  BookTerminalDto,
  BookTerminalResultDto,
  IdentifyTerminalDto,
  KioskActivityStateDto,
  KioskGrantDto,
  KioskQuantityDto,
  SelectKioskActivityDto,
  SelectKioskActivityResultDto,
} from './terminal-auth.dto';

type AuthenticatedDevice = Prisma.TerminalDeviceGetPayload<{
  include: { terminal: true };
}>;

const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const MINUTE = 60_000;
const PIN_WINDOW = 15 * MINUTE;

@Injectable()
export class TerminalAuthService {
  private hashesInFlight = 0;
  constructor(
    private readonly prisma: PrismaService,
    private readonly pins: TerminalPinService,
    private readonly audit: TerminalAuditService,
    private readonly terminals: TerminalsService,
    private readonly schedules: WorkSchedulesService,
    private readonly events: EventsGateway,
  ) {}

  private async device(
    tx: Prisma.TransactionClient,
    principal: TerminalDevicePrincipal,
  ): Promise<AuthenticatedDevice> {
    const device = await tx.terminalDevice.findUnique({
      where: { id: principal.id },
      include: { terminal: true },
    });
    if (
      !device ||
      device.terminalId !== principal.terminalId ||
      device.revokedAt ||
      !device.terminal.isActive
    )
      throw new UnauthorizedException({
        code: 'TERMINAL_DEVICE_REVOKED',
        message: 'Terminal device is inactive or revoked',
      });
    return device;
  }
  private method(methods: string[]) {
    if (!methods.includes('PIN'))
      throw new ForbiddenException({
        code: 'TERMINAL_METHOD_DISABLED',
        message: 'Terminal method is disabled',
      });
    this.pins.assertAvailable();
  }
  private limited() {
    return new HttpException(
      {
        code: 'TERMINAL_AUTH_RATE_LIMITED',
        message: 'Too many terminal requests; try again shortly',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  /** Caller holds installation lock. Increment is committed even for denial. */
  private async budget(
    tx: Prisma.TransactionClient,
    key: string,
    limit: number,
    windowMs: number,
    now: Date,
  ) {
    const row = await tx.terminalAuthAttemptState.findUnique({
      where: { key },
    });
    const resets =
      !row || now.getTime() - row.windowStartedAt.getTime() >= windowMs;
    const counter = resets ? 1 : Math.min(row.counter + 1, limit + 2);
    await tx.terminalAuthAttemptState.upsert({
      where: { key },
      create: {
        key,
        counter,
        windowStartedAt: now,
        expiresAt: new Date(now.getTime() + windowMs),
      },
      update: {
        counter,
        ...(resets
          ? {
              windowStartedAt: now,
              expiresAt: new Date(now.getTime() + windowMs),
            }
          : {}),
      },
    });
    return counter <= limit;
  }
  private async reserve(
    principal: TerminalDevicePrincipal,
    kind: 'challenge' | 'identify' | 'book' | 'activity-state',
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockTerminalSecurity(tx);
      const device = await this.device(tx, principal);
      const now = new Date();
      const deviceAllowed = await this.budget(
        tx,
        `${kind}:device:${device.id}`,
        kind === 'book' ? 120 : 60,
        MINUTE,
        now,
      );
      const terminalAllowed = await this.budget(
        tx,
        `${kind}:terminal:${device.terminalId}`,
        kind === 'book' ? 240 : 120,
        MINUTE,
        now,
      );
      const burstAllowed = await this.budget(
        tx,
        `${kind}:burst:${device.id}`,
        20,
        10_000,
        now,
      );
      let error: HttpException | null =
        deviceAllowed && terminalAllowed && burstAllowed
          ? null
          : this.limited();
      if (!error && kind !== 'book') {
        try {
          this.method(device.terminal.allowedAuthMethods);
        } catch (failure) {
          if (failure instanceof HttpException) error = failure;
          else throw failure;
        }
      }
      if (error) {
        // One durable event per device/kind/minute prevents rejected traffic
        // from becoming an unbounded audit write amplifier. Counters still persist.
        if (
          await this.budget(
            tx,
            `admission:${kind}:${device.id}`,
            1,
            MINUTE,
            now,
          )
        ) {
          await this.audit.append(
            tx,
            {
              event: 'AdmissionRejected',
              result:
                error.getStatus() === 429
                  ? 'RATE_LIMITED'
                  : 'METHOD_UNAVAILABLE',
              method: 'PIN',
              terminalId: device.terminalId,
              deviceId: device.id,
              terminalName: device.terminal.name,
              locationLabel: device.terminal.locationLabel,
            },
            false,
          );
        }
      }
      return { error, device };
    });
    if (result.error) throw result.error;
    return result.device;
  }

  private async hashAdmissionRejected(principal: TerminalDevicePrincipal) {
    await this.prisma.$transaction(async (tx) => {
      await lockTerminalSecurity(tx);
      const device = await this.device(tx, principal);
      if (
        await this.budget(
          tx,
          `hash-admission:${device.id}`,
          1,
          MINUTE,
          new Date(),
        )
      )
        await this.audit.append(tx, {
          event: 'AdmissionRejected',
          result: 'HASH_BUSY',
          method: 'PIN',
          terminalId: device.terminalId,
          deviceId: device.id,
          terminalName: device.terminal.name,
          locationLabel: device.terminal.locationLabel,
        });
    });
  }

  async challenge(principal: TerminalDevicePrincipal) {
    await this.reserve(principal, 'challenge');
    return this.prisma.$transaction(async (tx) => {
      await lockTerminalSecurity(tx);
      const device = await this.device(tx, principal);
      this.method(device.terminal.allowedAuthMethods);
      const now = new Date();
      const payload = `ocpi_${randomBytes(32).toString('base64url')}`;
      const expiresAt = new Date(
        Math.min(
          now.getTime() + 45_000,
          this.terminals
            .nextLocalMidnight(now, device.terminal.timeZone)
            .getTime(),
        ),
      );
      await tx.terminalChallenge.create({
        data: {
          terminalId: device.terminalId,
          deviceId: device.id,
          tokenHash: hash(payload),
          purpose: 'KioskIdentify',
          authConfigVersion: device.terminal.authConfigVersion,
          rootDate: new Date(
            `${this.terminals.dateKey(now, device.terminal.timeZone)}T00:00:00.000Z`,
          ),
          expiresAt,
        },
      });
      // Only ephemeral records are cleaned. Audit has a separate approved retention path.
      await tx.terminalAuthAttemptState.deleteMany({
        where: { expiresAt: { lt: new Date(now.getTime() - MINUTE) } },
      });
      await tx.terminalBookingGrant.deleteMany({
        where: { expiresAt: { lt: new Date(now.getTime() - 3 * MINUTE) } },
      });
      await tx.terminalChallenge.deleteMany({
        where: {
          deviceId: device.id,
          expiresAt: { lt: new Date(now.getTime() - 3 * MINUTE) },
          redemptions: { none: { timeEntryId: { not: null } } },
          clockInTimeEntries: { none: {} },
          clockOutTimeEntries: { none: {} },
        },
      });
      return { payload, expiresAt: expiresAt.toISOString() };
    });
  }

  private async validChallenge(
    tx: Prisma.TransactionClient,
    tokenHash: string,
    principal: TerminalDevicePrincipal,
    now: Date,
    configVersion: number,
    timeZone: string,
  ) {
    const challenge = await tx.terminalChallenge.findUnique({
      where: { tokenHash },
    });
    if (
      !challenge ||
      challenge.purpose !== 'KioskIdentify' ||
      challenge.deviceId !== principal.id ||
      challenge.terminalId !== principal.terminalId ||
      challenge.authConfigVersion !== configVersion ||
      challenge.expiresAt <= now ||
      challenge.rootDate.toISOString().slice(0, 10) !==
        this.terminals.dateKey(now, timeZone)
    )
      throw new ConflictException({
        code: 'TERMINAL_CHALLENGE_INVALID',
        message: 'Identification challenge is invalid or expired',
      });
    return challenge;
  }

  async identify(dto: IdentifyTerminalDto, principal: TerminalDevicePrincipal) {
    const reservedDevice = await this.reserve(principal, 'identify');
    if (this.hashesInFlight >= 4) {
      await this.hashAdmissionRejected(principal);
      throw this.limited();
    }
    this.hashesInFlight += 1;
    try {
      const initial = await this.prisma.$transaction(async (tx) => {
        await lockTerminalSecurity(tx);
        const device = await this.device(tx, principal);
        this.method(device.terminal.allowedAuthMethods);
        await this.validChallenge(
          tx,
          hash(dto.challengePayload),
          principal,
          new Date(),
          device.terminal.authConfigVersion,
          device.terminal.timeZone,
        );
        const employee = await tx.employee.findUnique({
          where: { personalNo: dto.personalNo },
          include: { terminalCredential: true },
        });
        const attempt = employee
          ? await tx.terminalAuthAttemptState.findUnique({
              where: { key: `pin:${employee.id}` },
            })
          : null;
        const eligible =
          !!employee?.isActive &&
          !!employee.terminalCredential &&
          !employee.terminalCredential.revokedAt &&
          !(attempt?.lockedUntil && attempt.lockedUntil > new Date());
        return {
          employee,
          credential: eligible ? (employee?.terminalCredential ?? null) : null,
        };
      });
      const matches = await this.pins.verify(
        dto.pin,
        initial.credential?.pinHash,
        initial.credential?.pepperVersion,
      );
      const result = await this.prisma.$transaction(async (tx) => {
        await lockTerminalSecurity(tx, initial.employee?.id);
        const device = await this.device(tx, principal);
        this.method(device.terminal.allowedAuthMethods);
        const now = new Date();
        const challenge = await this.validChallenge(
          tx,
          hash(dto.challengePayload),
          principal,
          now,
          device.terminal.authConfigVersion,
          device.terminal.timeZone,
        );
        const employee = initial.employee
          ? await tx.employee.findUnique({
              where: { id: initial.employee.id },
              include: { terminalCredential: true },
            })
          : null;
        const credential = employee?.terminalCredential;
        const key = employee ? `pin:${employee.id}` : null;
        const state = key
          ? await tx.terminalAuthAttemptState.findUnique({ where: { key } })
          : null;
        const locked = !!state?.lockedUntil && state.lockedUntil > now;
        const accepted =
          matches &&
          employee?.isActive &&
          !locked &&
          credential &&
          !credential.revokedAt &&
          credential.version === initial.credential?.version &&
          employee.personalNo === dto.personalNo;
        const auditContext = {
          method: 'PIN' as const,
          employeeId: employee?.id,
          terminalId: device.terminalId,
          deviceId: device.id,
          terminalName: device.terminal.name,
          locationLabel: device.terminal.locationLabel,
        };
        if (!accepted) {
          let newlyLocked = false;
          // An in-flight verification of an old PIN must not penalize its replacement.
          if (
            key &&
            credential &&
            !credential.revokedAt &&
            employee?.isActive &&
            !locked &&
            credential.version === initial.credential?.version
          ) {
            const counter =
              !state ||
              state.windowStartedAt.getTime() + PIN_WINDOW <= now.getTime()
                ? 1
                : state.counter + 1;
            newlyLocked = counter >= 5;
            await tx.terminalAuthAttemptState.upsert({
              where: { key },
              create: {
                key,
                counter,
                windowStartedAt: now,
                lockedUntil: newlyLocked
                  ? new Date(now.getTime() + PIN_WINDOW)
                  : null,
                expiresAt: new Date(now.getTime() + 2 * PIN_WINDOW),
              },
              update: {
                counter,
                ...(!state ||
                state.windowStartedAt.getTime() + PIN_WINDOW <= now.getTime()
                  ? { windowStartedAt: now }
                  : {}),
                lockedUntil: newlyLocked
                  ? new Date(now.getTime() + PIN_WINDOW)
                  : null,
                expiresAt: new Date(now.getTime() + 2 * PIN_WINDOW),
              },
            });
          }
          await this.audit.append(tx, {
            ...auditContext,
            event: 'IdentificationRejected',
            result: 'AUTH_FAILED',
          });
          if (newlyLocked)
            await this.audit.append(tx, {
              ...auditContext,
              event: 'PinLocked',
              result: 'LOCKED',
            });
          return null;
        }
        if (key)
          await tx.terminalAuthAttemptState.deleteMany({ where: { key } });
        const grant = `octg_${randomBytes(32).toString('base64url')}`;
        const expiresAt = new Date(
          Math.min(now.getTime() + 30_000, challenge.expiresAt.getTime()),
        );
        const open = await tx.timeEntry.findFirst({
          where: { employeeId: employee.id, clockOut: null, voidedAt: null },
          select: { id: true, revision: true, terminalCapture: true },
        });
        const pauseAction = availableTerminalPause(open?.terminalCapture);
        // Never carry an optional follow-up into the next PIN session.
        await invalidateQuantities(tx, {
          OR: [{ deviceId: device.id }, { employeeId: employee.id }],
        });
        await tx.terminalBookingGrant.create({
          data: {
            tokenHash: hash(grant),
            employeeId: employee.id,
            credentialId: credential.id,
            credentialVersion: credential.version,
            terminalId: device.terminalId,
            deviceId: device.id,
            challengeId: challenge.id,
            authConfigVersion: device.terminal.authConfigVersion,
            expiresAt,
            pauseEntryId: pauseAction ? open?.id : undefined,
            pauseRevision: pauseAction ? open?.revision : undefined,
          },
        });
        await this.audit.append(tx, {
          ...auditContext,
          event: 'IdentificationAccepted',
          result: 'SUCCESS',
        });
        return {
          grant,
          expiresAt: expiresAt.toISOString(),
          displayName: `${employee.firstName} ${Array.from(employee.lastName)[0] ?? ''}.`,
          action: open ? ('clock-out' as const) : ('clock-in' as const),
          ...(pauseAction ? { pauseAction } : {}),
          requiresLocation: device.terminal.enforceGeofence,
        };
      });
      if (!result)
        throw new UnauthorizedException({
          code: 'TERMINAL_AUTH_FAILED',
          message: 'Identification failed',
        });
      return result;
    } catch (error) {
      // Credential rejections have already committed their counter and event.
      const response =
        error instanceof HttpException ? error.getResponse() : null;
      if (
        !(
          response &&
          typeof response === 'object' &&
          'code' in response &&
          response.code === 'TERMINAL_AUTH_FAILED'
        )
      ) {
        await this.audit.failure({
          event: 'IdentificationRejected',
          result: 'REQUEST_REJECTED',
          method: 'PIN',
          terminalId: reservedDevice.terminalId,
          deviceId: reservedDevice.id,
          terminalName: reservedDevice.terminal.name,
          locationLabel: reservedDevice.terminal.locationLabel,
        });
      }
      throw error;
    } finally {
      this.hashesInFlight -= 1;
    }
  }

  private receipt(grant: TerminalBookingGrant): BookTerminalResultDto {
    if (!grant.bookedAt || !grant.action)
      throw new ConflictException('Incomplete booking receipt');
    return {
      code: 'TERMINAL_BOOKED',
      action: grant.action as TerminalBookingAction,
      bookedAt: grant.bookedAt.toISOString(),
      receiptId: grant.id,
    };
  }

  private async deviceGrant(
    tx: Prisma.TransactionClient,
    device: AuthenticatedDevice,
    grantToken: string,
  ): Promise<TerminalBookingGrant> {
    const grant = await tx.terminalBookingGrant.findUnique({
      where: { tokenHash: hash(grantToken) },
    });
    if (
      !grant ||
      grant.deviceId !== device.id ||
      grant.terminalId !== device.terminalId
    )
      throw new ConflictException({
        code: 'TERMINAL_GRANT_INVALID',
        message: 'Booking permission is invalid',
      });
    return grant;
  }

  private assertGrantEmployeeActive(employee: { isActive: boolean } | null) {
    if (!employee?.isActive)
      throw new ConflictException({
        code: 'TERMINAL_GRANT_INVALID',
        message: 'Booking permission is no longer valid',
      });
  }

  private async validateGrantIdentity(
    tx: Prisma.TransactionClient,
    device: AuthenticatedDevice,
    grant: TerminalBookingGrant,
    now: Date,
  ) {
    this.method(device.terminal.allowedAuthMethods);
    const credential = await tx.terminalCredential.findUnique({
      where: { employeeId: grant.employeeId },
    });
    const pinState = await tx.terminalAuthAttemptState.findUnique({
      where: { key: `pin:${grant.employeeId}` },
    });
    if (
      (pinState?.lockedUntil && pinState.lockedUntil > now) ||
      !credential ||
      credential.revokedAt ||
      credential.id !== grant.credentialId ||
      credential.version !== grant.credentialVersion ||
      grant.authConfigVersion !== device.terminal.authConfigVersion
    )
      throw new ConflictException({
        code: 'TERMINAL_GRANT_REVOKED',
        message: 'Booking permission was revoked',
      });
  }

  private async validateFreshGrant(
    tx: Prisma.TransactionClient,
    device: AuthenticatedDevice,
    grant: TerminalBookingGrant,
    now: Date,
  ) {
    await this.validateGrantIdentity(tx, device, grant, now);
    if (grant.expiresAt <= now)
      throw new ConflictException({
        code: 'TERMINAL_GRANT_EXPIRED',
        message: 'Booking permission expired',
      });
    const challenge = await tx.terminalChallenge.findUnique({
      where: { id: grant.challengeId },
      include: { terminal: true },
    });
    if (
      !challenge ||
      challenge.purpose !== 'KioskIdentify' ||
      challenge.deviceId !== device.id ||
      challenge.terminalId !== device.terminalId ||
      challenge.expiresAt <= now ||
      challenge.rootDate.toISOString().slice(0, 10) !==
        this.terminals.dateKey(now, device.terminal.timeZone)
    )
      throw new ConflictException({
        code: 'TERMINAL_GRANT_EXPIRED',
        message: 'Booking challenge expired',
      });
    if (
      await tx.terminalChallengeRedemption.findUnique({
        where: {
          challengeId_employeeId: {
            challengeId: challenge.id,
            employeeId: grant.employeeId,
          },
        },
      })
    )
      throw new ConflictException({
        code: 'TERMINAL_CHALLENGE_REPLAYED',
        message: 'Identification challenge was already used',
      });
    return challenge;
  }

  async activityState(
    dto: KioskGrantDto,
    principal: TerminalDevicePrincipal,
  ): Promise<KioskActivityStateDto> {
    await this.reserve(principal, 'activity-state');
    // Authorization and the catalog belong to one fresh snapshot. Do not
    // hold the installation/employee locks across an optional catalog read.
    return this.prisma.$transaction(
      async (tx) => {
        await assertTerminalTeamMode(tx);
        const device = await this.device(tx, principal);
        const grant = await this.deviceGrant(tx, device, dto.grant);
        const employee = await tx.employee.findUnique({
          where: { id: grant.employeeId },
          select: { isActive: true, lastTerminalActivityId: true },
        });
        this.assertGrantEmployeeActive(employee);
        if (grant.consumedAt)
          throw new ConflictException({
            code: 'TERMINAL_GRANT_CONSUMED',
            message: 'Booking permission was already used',
          });
        await this.validateFreshGrant(tx, device, grant, new Date());
        if (!device.terminal.activitySelectionEnabled)
          return {
            enabled: false,
            projects: [],
            activities: [],
            selectedActivityId: null,
          };
        const activities = await listEligibleTerminalActivities(
          tx,
          grant.employeeId,
        );
        const projects = await listAssignedTerminalProjects(
          tx,
          grant.employeeId,
          activities,
        );
        const remembered = employee?.lastTerminalActivityId ?? null;
        return {
          enabled: true,
          projects,
          activities,
          selectedActivityId: activities.some(({ id }) => id === remembered)
            ? remembered
            : null,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async selectActivity(
    dto: SelectKioskActivityDto,
    principal: TerminalDevicePrincipal,
  ): Promise<SelectKioskActivityResultDto> {
    // An alternate PIN write action must not double the booking write budget.
    const reservedDevice = await this.reserve(principal, 'book');
    let employeeId: string | undefined;
    let result: SelectKioskActivityResultDto & {
      switched: {
        previousId: string;
        nextId: string;
        employeeId: string;
        at: Date;
      } | null;
    };
    try {
      result = await this.prisma.$transaction(
        async (tx) => {
          await lockTerminalSecurity(tx);
          const device = await this.device(tx, principal);
          const grant = await this.deviceGrant(tx, device, dto.grant);
          employeeId = grant.employeeId;
          await lockTerminalSecurity(tx, employeeId);
          const employee = await tx.employee.findUnique({
            where: { id: employeeId },
            select: { isActive: true, lastTerminalActivityId: true },
          });
          this.assertGrantEmployeeActive(employee);
          if (grant.consumedAt)
            throw new ConflictException({
              code: 'TERMINAL_GRANT_CONSUMED',
              message: 'Booking permission was already used',
            });

          const now = new Date();
          const challenge = await this.validateFreshGrant(
            tx,
            device,
            grant,
            now,
          );
          // Enforce the physical presence policy without storing coordinates
          // or turning a virtual segment boundary into a physical punch.
          this.terminals.evaluateTerminalPosition(dto, device.terminal, now);
          const open = await findOpenTerminalEntry(tx, employeeId);
          if (availableTerminalPause(open?.terminalCapture) === 'pause-end')
            throw new ConflictException({
              code: 'TERMINAL_ACTIVITY_PAUSED',
              message: 'End the open pause before selecting an activity',
            });
          const activity = await resolveTerminalActivity(
            tx,
            employeeId,
            dto.activityId,
            device.terminal.activitySelectionEnabled,
          );
          const next =
            open && open.activityId !== activity.activityId
              ? await switchTerminalActivity(
                  tx,
                  open,
                  activity,
                  now,
                  (
                    await this.schedules.resolveForEmployee(
                      employeeId,
                      tx,
                      open.clockIn,
                    )
                  ).frame,
                  (await this.schedules.resolveForEmployee(employeeId, tx, now))
                    .frame,
                )
              : null;
          const outcome: SelectKioskActivityResultDto['outcome'] = next
            ? 'switched'
            : open
              ? 'unchanged'
              : 'remembered';
          if (employee?.lastTerminalActivityId !== activity.activityId)
            await tx.employee.update({
              where: { id: employeeId },
              data: { lastTerminalActivityId: activity.activityId },
            });

          await tx.terminalChallengeRedemption.create({
            data: {
              challengeId: challenge.id,
              employeeId,
              timeEntryId: next?.id ?? null,
              action: 'activity',
            },
          });
          const offer =
            next && open?.activityId && device.terminal.activitySelectionEnabled
              ? await offerQuantity(tx, employeeId, open.id, now)
              : undefined;
          await tx.terminalBookingGrant.update({
            where: { id: grant.id },
            data: {
              consumedAt: now,
              action: 'activity',
              timeEntryId: next?.id ?? null,
              ...offer?.data,
            },
          });
          await this.audit.append(tx, {
            event: 'ActivitySelectionAccepted',
            result: 'SUCCESS',
            method: 'PIN',
            employeeId,
            terminalId: device.terminalId,
            deviceId: device.id,
            terminalName: device.terminal.name,
            locationLabel: device.terminal.locationLabel,
            timeEntryId: next?.id,
          });
          return {
            outcome,
            quantityPrompt: offer?.prompt,
            switched:
              next && open
                ? { previousId: open.id, nextId: next.id, employeeId, at: now }
                : null,
          };
        },
        { isolationLevel: 'ReadCommitted' },
      );
    } catch (error) {
      await this.audit.failure({
        event: 'ActivitySelectionRejected',
        result: 'REQUEST_REJECTED',
        method: 'PIN',
        employeeId,
        terminalId: reservedDevice.terminalId,
        deviceId: reservedDevice.id,
        terminalName: reservedDevice.terminal.name,
        locationLabel: reservedDevice.terminal.locationLabel,
      });
      if (
        ['P2002', 'P2003', 'P2034'].includes(
          (error as { code?: string }).code ?? '',
        )
      )
        throw new ConflictException({
          code: 'TERMINAL_BOOKING_CONFLICT',
          message: 'Booking state changed',
        });
      throw error;
    }

    if (result.switched) {
      const { previousId, nextId, employeeId, at } = result.switched;
      this.events.broadcast('time-entry:updated', {
        id: previousId,
        employeeId,
        clockOut: at.toISOString(),
      });
      this.events.broadcast('time-entry:created', {
        id: nextId,
        employeeId,
        clockIn: at.toISOString(),
      });
    }
    return { outcome: result.outcome, quantityPrompt: result.quantityPrompt };
  }

  async quantity(
    dto: KioskQuantityDto,
    principal: TerminalDevicePrincipal,
  ): Promise<void> {
    // Share the existing write limit. A continuation can never book time.
    await this.reserve(principal, 'book');
    const changed = await this.prisma.$transaction(async (tx) => {
      await lockTerminalSecurity(tx);
      const device = await this.device(tx, principal);
      const grant = await tx.terminalBookingGrant.findUnique({
        where: { quantityTokenHash: quantityTokenHash(dto.permission) },
      });
      if (
        !grant ||
        grant.deviceId !== device.id ||
        grant.terminalId !== device.terminalId ||
        !device.terminal.activitySelectionEnabled
      )
        invalidQuantity();
      await lockTerminalSecurity(tx, grant.employeeId);
      this.assertGrantEmployeeActive(
        await tx.employee.findUnique({
          where: { id: grant.employeeId },
          select: { isActive: true },
        }),
      );
      await this.validateGrantIdentity(tx, device, grant, new Date());
      const entry = await consumeQuantity(tx, grant, dto.quantity);
      if (entry)
        await this.audit.append(tx, {
          event: 'QuantityAccepted',
          result: 'SUCCESS',
          method: 'PIN',
          terminalId: device.terminalId,
          deviceId: device.id,
          terminalName: device.terminal.name,
          locationLabel: device.terminal.locationLabel,
          employeeId: entry.employeeId,
          timeEntryId: entry.id,
        });
      return entry;
    });
    if (changed) this.events.broadcast('time-entry:updated', changed);
  }

  async book(
    dto: BookTerminalDto,
    principal: TerminalDevicePrincipal,
  ): Promise<BookTerminalResultDto> {
    const reservedDevice = await this.reserve(principal, 'book');
    let employeeId: string | undefined;
    try {
      const result = await this.prisma.$transaction(
        async (tx) => {
          await lockTerminalSecurity(tx);
          const device = await this.device(tx, principal);
          const grant = await this.deviceGrant(tx, device, dto.grant);
          employeeId = grant.employeeId;
          await lockTerminalSecurity(tx, employeeId);
          const employee = await tx.employee.findUnique({
            where: { id: employeeId },
            select: { isActive: true },
          });
          this.assertGrantEmployeeActive(employee);
          const now = new Date();
          if (dto.action !== 'clock-in' && dto.activityId !== undefined)
            throw new BadRequestException({
              code: 'TERMINAL_ACTIVITY_CLOCK_IN_ONLY',
              message: 'Only clock-in accepts an activity selection',
            });
          if (grant.consumedAt) {
            if (
              grant.action !== dto.action ||
              now.getTime() > grant.consumedAt.getTime() + 2 * MINUTE
            )
              throw new ConflictException({
                code: 'TERMINAL_GRANT_CONSUMED',
                message: 'Booking permission was already used',
              });
            return {
              response: this.receipt(grant),
              entry: null,
              action: dto.action,
            };
          }
          const challenge = await this.validateFreshGrant(
            tx,
            device,
            grant,
            now,
          );
          const position = this.terminals.evaluateTerminalPosition(
            dto,
            device.terminal,
            now,
          );
          const activity =
            dto.activityId === undefined
              ? undefined
              : await resolveTerminalActivity(
                  tx,
                  employeeId,
                  dto.activityId,
                  device.terminal.activitySelectionEnabled,
                );
          const booked = await bookTerminalTime(
            tx,
            employeeId,
            challenge,
            now,
            this.schedules,
            position,
            dto.action,
            { id: grant.pauseEntryId, revision: grant.pauseRevision },
            activity,
          );
          if (activity)
            await tx.employee.update({
              where: { id: employeeId },
              data: { lastTerminalActivityId: activity.activityId },
            });
          const offer =
            dto.action === 'clock-out' &&
            booked.entry.activityId &&
            device.terminal.activitySelectionEnabled
              ? await offerQuantity(tx, employeeId, booked.entry.id, now)
              : undefined;
          const consumed = await tx.terminalBookingGrant.update({
            where: { id: grant.id },
            data: {
              consumedAt: now,
              action: dto.action,
              timeEntryId: booked.entry.id,
              bookedAt: now,
              ...offer?.data,
            },
          });
          await this.audit.append(tx, {
            event: 'BookingAccepted',
            result: 'SUCCESS',
            method: 'PIN',
            action: dto.action,
            employeeId,
            terminalId: device.terminalId,
            deviceId: device.id,
            terminalName: device.terminal.name,
            locationLabel: device.terminal.locationLabel,
            timeEntryId: booked.entry.id,
          });
          return {
            response: {
              ...this.receipt(consumed),
              quantityPrompt: offer?.prompt,
            },
            entry: booked.entry,
            action: booked.action,
          };
        },
        { isolationLevel: 'ReadCommitted' },
      );
      if (result.entry)
        this.events.broadcast(
          result.action === 'clock-in'
            ? 'time-entry:created'
            : 'time-entry:updated',
          {
            id: result.entry.id,
            employeeId: result.entry.employeeId,
            ...(result.action === 'clock-in'
              ? { clockIn: result.entry.clockIn.toISOString() }
              : { clockOut: result.entry.clockOut?.toISOString() ?? null }),
          },
        );
      return result.response;
    } catch (error) {
      await this.audit.failure({
        event: 'BookingRejected',
        result: 'REQUEST_REJECTED',
        method: 'PIN',
        action: dto.action,
        employeeId,
        terminalId: reservedDevice.terminalId,
        deviceId: reservedDevice.id,
        terminalName: reservedDevice.terminal.name,
        locationLabel: reservedDevice.terminal.locationLabel,
      });
      const code = (error as { code?: string }).code;
      // A concurrent database change can still invalidate the catalog FK.
      if (
        code === 'P2002' ||
        (dto.activityId !== undefined && (code === 'P2003' || code === 'P2034'))
      )
        throw new ConflictException({
          code: 'TERMINAL_BOOKING_CONFLICT',
          message: 'Booking state changed',
        });
      throw error;
    }
  }
}
