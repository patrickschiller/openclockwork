import { directTimeApproval } from '../installation/time-approval';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  type Request,
  type RequestEventKind,
  type RequestType,
} from '@prisma/client';
import {
  assertDurationConfirmed,
  durationWarning,
} from '../time-entries/duration-warning';
import { isISO8601 } from 'class-validator';
import {
  calculateVacationDays,
  calculateWorkingDays,
  deriveStatus,
  InvalidWorkflowTransitionError,
  nextState,
  type WorkflowEvent,
  type WorkflowState,
} from 'shared';
import { VacationBalanceService } from '../accounts/vacation-balance.service';
import { EmployeesService } from '../employees/employees.service';
import { isSupervisorRole } from '../employees/supervisor-role';
import { dateOnly, localDate } from '../installation/installation.service';
import { PrismaService } from '../prisma/prisma.service';
import { RequestNotificationService } from '../notifications/request-notification.service';
import { EventsGateway } from '../events/events.gateway';
import type { JwtUser } from '../auth/jwt.strategy';
import { assertProxyTarget, writeProxyAudit } from '../team-cockpit/team-scope';
import type { ProxyRequestDto } from './proxy-request.dto';
import { TimeAdjustmentsService } from './time-adjustments.service';
import type {
  TimeEntryAuditDto,
  TimeEntryDto,
} from '../time-entries/time-entries.dto';
import { WorkSchedulesService } from '../work-schedules/work-schedules.service';
import {
  toRequestDto,
  ZONED_INSTANT,
  type BulkResult,
  type CreateCorrectionPromptDto,
  type CreateRequestDto,
  type CreateVacationDto,
  type RequestDto,
  type RequestEventDto,
  type UpdateDraftRequestDto,
  type VacationSearchPageDto,
  type VacationSearchQueryDto,
} from './requests.dto';

export interface ListRequestsFilter {
  employeeId?: string;
  status?: string;
  workflowState?: string;
  approverId?: string;
  currentApproverId?: string;
  substituteId?: string;
}

const employeeInclude = {
  employee: { select: { firstName: true, lastName: true, managerId: true } },
} as const;
const MAX_VACATION_SEARCH_DAYS = 1830;
const DAY_MS = 86_400_000;
type RequestWithEmployee = Prisma.RequestGetPayload<{
  include: typeof employeeInclude;
}>;

@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly employees: EmployeesService,
    private readonly notifications: RequestNotificationService,
    private readonly vacationBalance: VacationBalanceService,
    private readonly schedules: WorkSchedulesService,
    private readonly adjustments: TimeAdjustmentsService,
    private readonly eventsGateway: EventsGateway,
  ) {}

  async list(
    filter: ListRequestsFilter,
    actorId: string,
  ): Promise<RequestDto[]> {
    const where: Prisma.RequestWhereInput = {};
    if (filter.employeeId) where.employeeId = filter.employeeId;
    if (filter.status)
      where.status = filter.status as Prisma.RequestWhereInput['status'];
    if (filter.workflowState)
      where.workflowState =
        filter.workflowState as Prisma.RequestWhereInput['workflowState'];
    if (filter.approverId) where.approverId = filter.approverId;
    if (filter.currentApproverId)
      where.currentApproverId = filter.currentApproverId;
    if (filter.substituteId) where.substituteId = filter.substituteId;
    const rows = await this.prisma.request.findMany({
      where: { AND: [where, await this.visibilityWhere(actorId)] },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: employeeInclude,
    });
    return rows.map(toRequestDto);
  }

  async searchVacations(
    query: VacationSearchQueryDto,
    actor: JwtUser,
  ): Promise<VacationSearchPageDto> {
    if (actor.role !== 'HRAdmin')
      throw new ForbiddenException('Only HR admins may search vacations');
    await this.adjustments.assertTeam(this.prisma);

    const from = dateOnly(query.from);
    const toExclusive = dateOnly(query.to);
    toExclusive.setUTCDate(toExclusive.getUTCDate() + 1);
    const days = (toExclusive.getTime() - from.getTime()) / DAY_MS;
    if (days < 1 || days > MAX_VACATION_SEARCH_DAYS)
      throw new BadRequestException(
        'Search range must be 1 to 1830 calendar days',
      );

    const limit = query.limit ?? 100;
    const where: Prisma.RequestWhereInput = {
      employeeId: query.employeeId,
      type: 'Vacation',
      from: { lt: toExclusive },
      to: { gte: from },
    };
    if (query.cursor) {
      const anchor = await this.prisma.request.findFirst({
        where: { ...where, id: query.cursor },
        select: { id: true, createdAt: true },
      });
      if (!anchor)
        throw new BadRequestException(
          'Cursor does not match the vacation search',
        );
      where.OR = [
        { createdAt: { lt: anchor.createdAt } },
        { createdAt: anchor.createdAt, id: { lt: anchor.id } },
      ];
    }

    const rows = await this.prisma.request.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: employeeInclude,
    });
    const items = rows.slice(0, limit).map(toRequestDto);
    return {
      items,
      nextCursor: rows.length > limit ? rows[limit - 1].id : null,
    };
  }

  async getById(id: string, actorId: string): Promise<RequestDto> {
    const request = await this.assertRequest(id);
    await this.assertCanView(request, actorId);
    return toRequestDto(request);
  }

  async events(id: string, actorId: string): Promise<RequestEventDto[]> {
    const request = await this.assertRequest(id);
    await this.assertCanView(request, actorId);
    const rows = await this.prisma.requestEvent.findMany({
      where: { requestId: id },
      orderBy: { occurredAt: 'asc' },
    });
    return rows.map((e) => ({
      id: e.id,
      requestId: e.requestId,
      at: e.occurredAt.toISOString(),
      ...(e.hrDirect ? { hrDirect: true } : {}),
      actorId: e.actorId,
      kind: e.kind,
      note: e.note,
    }));
  }

  // Creation and revision deliberately share validation. Serializing per employee
  // keeps simultaneous resubmissions/creations from spending the same balance or
  // passing the same overlap check. No request is deleted/recreated on revision.
  async create(dto: CreateRequestDto): Promise<RequestDto> {
    return this.createValidated(dto.type, dto);
  }

  async createVacation(dto: CreateVacationDto): Promise<RequestDto> {
    return this.createValidated('Vacation', dto);
  }

  /** Submit for the beneficiary, never approve on behalf of the proxy actor. */
  async createProxy(
    employeeId: string,
    dto: ProxyRequestDto,
    actor: JwtUser,
  ): Promise<RequestDto> {
    const created = await this.prisma.$transaction(async (tx) => {
      await this.lockEmployee(tx, employeeId);
      const target = await assertProxyTarget(tx, actor, employeeId);
      if (!['Vacation', 'HomeOffice', 'SpecialLeave'].includes(dto.type)) {
        throw new BadRequestException(
          'Only absence applications may be submitted by proxy',
        );
      }
      const proxyReason =
        typeof dto.proxyReason === 'string' ? dto.proxyReason.trim() : '';
      if (!proxyReason || proxyReason.length < 5 || proxyReason.length > 1000) {
        throw new BadRequestException(
          'proxyReason must contain 5 to 1000 characters',
        );
      }
      if (
        !isISO8601(dto.from, { strict: true }) ||
        !isISO8601(dto.to, { strict: true })
      ) {
        throw new BadRequestException(
          'Request dates must be valid ISO calendar dates',
        );
      }
      // Explicit values only: neither a body owner nor approval/correction data
      // may become authoritative when this service is called without an HTTP pipe.
      const values = await this.validateValues(
        dto.type,
        {
          employeeId,
          from: dto.from,
          to: dto.to,
          halfDayStart: dto.halfDayStart,
          halfDayEnd: dto.halfDayEnd,
          substituteId: dto.substituteId,
          reason: dto.reason,
        },
        tx,
      );
      const request = await tx.request.create({
        data: {
          ...values,
          employeeId,
          type: dto.type,
          status: 'Submitted',
          workflowState: values.substituteId
            ? 'PendingSubstitute'
            : 'PendingManager',
        },
        include: employeeInclude,
      });
      await tx.requestEvent.create({
        data: {
          requestId: request.id,
          kind: 'Submitted',
          actorId: target.actor.id,
          note: proxyReason,
        },
      });
      await writeProxyAudit(tx, {
        ...target,
        resourceKind: 'Request',
        resourceId: request.id,
        action: 'RequestSubmitted',
        reason: proxyReason,
        values: {
          before: null,
          after: {
            employeeId: request.employeeId,
            type: request.type,
            from: request.from.toISOString(),
            to: request.to.toISOString(),
            reason: request.reason,
            halfDayStart: request.halfDayStart,
            halfDayEnd: request.halfDayEnd,
            calculatedDays: Number(request.calculatedDays),
            substituteId: request.substituteId,
            status: request.status,
            workflowState: request.workflowState,
            currentApproverId: request.currentApproverId,
            requiresApproval: request.requiresApproval,
            createdAt: request.createdAt.toISOString(),
          },
        },
      });
      return request;
    });
    this.notifications.notifyTransitioned(created, 'Submitted', actor.id);
    return toRequestDto(created);
  }

  private async lockEmployee(
    tx: Prisma.TransactionClient,
    employeeId: string,
  ): Promise<void> {
    // Same order as TimeEntriesService, terminal booking, #41 decisions and
    // installation mode changes: global → employee advisory → employee row.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7261500)`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${employeeId}, 0))`;
    await tx.$queryRaw`SELECT "id" FROM "Employee" WHERE "id" = ${employeeId}::uuid FOR NO KEY UPDATE`;
  }

  private async createValidated(
    type: RequestType,
    dto: CreateVacationDto & Pick<CreateRequestDto, 'correctionPromptId'>,
  ): Promise<RequestDto> {
    const created = await this.prisma.$transaction(async (tx) => {
      await this.lockEmployee(tx, dto.employeeId);
      const correctionPromptId = dto.correctionPromptId ?? null;
      let prompt: Request | null = null;
      if (correctionPromptId) {
        if (type !== 'TimeAdjustment')
          throw new BadRequestException(
            'correctionPromptId is only valid for TimeAdjustment responses',
          );
        if (
          ![dto.from, dto.to].every(
            (value) =>
              isISO8601(value, { strict: true, strictSeparator: true }) &&
              ZONED_INSTANT.test(value),
          )
        )
          throw new BadRequestException(
            'Correction responses require date-times with a UTC offset',
          );
        prompt = await tx.request.findUnique({
          where: { id: correctionPromptId },
        });
        if (!prompt || prompt.type !== 'CorrectionPrompt')
          throw new NotFoundException(
            `Correction prompt ${correctionPromptId} not found`,
          );
        if (prompt.employeeId !== dto.employeeId)
          throw new ForbiddenException(
            'Only the affected employee may respond to a correction prompt',
          );
        if (prompt.workflowState !== 'PendingEmployee')
          throw new ConflictException(
            'Correction prompt is no longer pending; reload before answering',
          );
        if (
          prompt.targetTimeEntryId !== (dto.targetTimeEntryId ?? null) ||
          prompt.expectedTargetRevision !== (dto.expectedTargetRevision ?? null)
        )
          throw new ConflictException(
            'Correction prompt target binding does not match the supplied correction',
          );
      }
      const values = await this.validateValues(type, dto, tx);
      const request = await tx.request.create({
        data: {
          ...values,
          employeeId: dto.employeeId,
          type,
          status: 'Submitted',
          workflowState: values.hrDirect
            ? 'PendingHr'
            : values.substituteId
              ? 'PendingSubstitute'
              : 'PendingManager',
          correctionPromptId,
        },
        include: employeeInclude,
      });
      await tx.requestEvent.create({
        data: {
          requestId: request.id,
          kind: 'Submitted',
          actorId: dto.employeeId,
          hrDirect: request.hrDirect,
        },
      });
      if (prompt) {
        // CAS-mark the prompt answered in the same transaction; a concurrent
        // answer/resubmission fails the version check and rolls everything back.
        await this.updateVersion(tx, prompt, {
          status: 'Answered',
          workflowState: 'Answered',
        });
        await tx.requestEvent.create({
          data: {
            requestId: prompt.id,
            kind: 'CorrectionAnswered',
            actorId: dto.employeeId,
          },
        });
      }
      return request;
    });
    this.notifications.notifyTransitioned(created, 'Submitted', dto.employeeId);
    return toRequestDto(created);
  }

  /** Ask the employee to review a booking, without deciding or changing it. */
  async createCorrectionPrompt(
    dto: CreateCorrectionPromptDto,
    actor: JwtUser,
  ): Promise<RequestDto> {
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('A reason is required');
    if ((dto.suggestedFrom == null) !== (dto.suggestedTo == null))
      throw new BadRequestException('Supply both suggested times or neither');
    const suggestedFrom = dto.suggestedFrom
      ? new Date(dto.suggestedFrom)
      : null;
    const suggestedTo = dto.suggestedTo ? new Date(dto.suggestedTo) : null;

    const created = await this.prisma.$transaction(async (tx) => {
      await this.lockEmployee(tx, dto.employeeId);
      // Re-read the active Team actor, auth version and assignment under lock.
      const { employee } = await assertProxyTarget(tx, actor, dto.employeeId);
      const target = await this.adjustments.requireTarget(
        tx,
        employee.id,
        dto.targetTimeEntryId,
        dto.expectedTargetRevision,
        await directTimeApproval(tx),
      );
      if (
        target.clockOut <= target.clockIn ||
        target.clockOut.getTime() > Date.now()
      )
        throw new ConflictException('A completed booking is required');
      if (suggestedFrom && suggestedTo) {
        await this.adjustments.assertInterval(
          tx,
          employee.id,
          suggestedFrom,
          suggestedTo,
          target.id,
        );
        await this.assertNoActiveOverlap(
          employee.id,
          suggestedFrom,
          suggestedTo,
          tx,
          undefined,
          true,
        );
      }

      // Draft corrections also have Submitted status. Do not start a second
      // review of the same revision, even if its proposed interval differs.
      const pending = await tx.request.findFirst({
        where: {
          employeeId: employee.id,
          targetTimeEntryId: target.id,
          expectedTargetRevision: target.revision,
          status: 'Submitted',
        },
        select: { id: true },
      });
      if (pending)
        throw new ConflictException(
          'A prompt or correction for this booking is already pending',
        );

      const request = await tx.request.create({
        data: {
          employeeId: employee.id,
          type: 'CorrectionPrompt',
          status: 'Submitted',
          workflowState: 'PendingEmployee',
          from: target.clockIn,
          to: target.clockOut,
          reason,
          suggestedFrom,
          suggestedTo,
          targetTimeEntryId: target.id,
          expectedTargetRevision: target.revision,
          // Minimal original snapshot only: never note, location or project.
          targetTimeEntryBefore: {
            id: target.id,
            revision: target.revision,
            clockIn: target.clockIn.toISOString(),
            clockOut: target.clockOut.toISOString(),
            status: target.status,
          },
          requiresApproval: false,
          currentApproverId: null,
          substituteId: null,
        },
        include: employeeInclude,
      });
      await tx.requestEvent.create({
        data: {
          requestId: request.id,
          kind: 'CorrectionRequested',
          actorId: actor.id,
        },
      });
      return request;
    });
    this.notifications.notifyTransitioned(
      created,
      'CorrectionRequested',
      actor.id,
    );
    return toRequestDto(created);
  }

  async updateDraft(
    id: string,
    actorId: string,
    dto: UpdateDraftRequestDto,
    resubmit: boolean,
  ): Promise<RequestDto> {
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.lockEmployee(tx, actorId);
      const request = await tx.request.findUnique({ where: { id } });
      if (!request) throw new NotFoundException(`Request ${id} not found`);
      if (request.employeeId !== actorId) {
        throw new ForbiddenException('Only the requester may edit or resubmit');
      }
      if (
        request.workflowState !== 'Draft' ||
        request.updatedAt.toISOString() !==
          new Date(dto.expectedUpdatedAt).toISOString()
      ) {
        throw new ConflictException(
          'Request changed or is no longer a draft; reload before editing',
        );
      }
      const values = await this.validateValues(
        request.type,
        {
          ...dto,
          employeeId: actorId,
          targetTimeEntryId:
            dto.targetTimeEntryId === undefined
              ? request.targetTimeEntryId
              : dto.targetTimeEntryId,
          expectedTargetRevision:
            dto.expectedTargetRevision === undefined
              ? request.expectedTargetRevision
              : dto.expectedTargetRevision,
        },
        tx,
        id,
        request,
      );
      const data: Prisma.RequestUncheckedUpdateInput = {
        ...values,
        // A saved draft is not assigned until it is actually submitted.
        hrDirect: resubmit && values.hrDirect,
        currentApproverId: resubmit ? values.currentApproverId : null,
        workflowState: resubmit
          ? values.hrDirect
            ? 'PendingHr'
            : nextState('Draft', 'submit', {
                hasSubstitute: !!values.substituteId,
              })
          : 'Draft',
        status: 'Submitted', // legacy display status; workflowState gates writes
        approverId: null,
        substituteAcceptedAt: null,
        hrConfirmedAt: null,
        cancelledAt: null,
        decidedAt: null,
        // Keep the revision reason visible until submission; history always keeps it.
        decisionNote: resubmit ? null : request.decisionNote,
      };
      const saved = await this.updateVersion(tx, request, data);
      if (resubmit) {
        await tx.requestEvent.create({
          data: {
            requestId: id,
            kind: 'Resubmitted',
            actorId,
            hrDirect: saved.hrDirect,
          },
        });
      }
      return saved;
    });
    if (resubmit)
      this.notifications.notifyTransitioned(updated, 'Resubmitted', actorId);
    return toRequestDto(updated);
  }

  private async validateValues(
    type: RequestType,
    dto: CreateVacationDto,
    tx: Prisma.TransactionClient,
    excludeRequestId?: string,
    original?: Request,
  ) {
    const employee = await this.employees.getById(dto.employeeId);
    const from = new Date(dto.from);
    const to = new Date(dto.to);
    if (
      !Number.isFinite(from.getTime()) ||
      !Number.isFinite(to.getTime()) ||
      to < from
    ) {
      throw new BadRequestException('"to" must be on/after a valid "from"');
    }
    const vacation = type === 'Vacation';
    if (
      type !== 'TimeAdjustment' &&
      (dto.targetTimeEntryId != null || dto.expectedTargetRevision != null)
    )
      throw new BadRequestException(
        'Only TimeAdjustment supports a correction target',
      );
    if (vacation && from.getUTCFullYear() !== to.getUTCFullYear()) {
      throw new BadRequestException(
        'Vacation must lie within a single calendar year — split into two requests',
      );
    }
    if (!vacation && (dto.substituteId || dto.halfDayStart || dto.halfDayEnd)) {
      throw new BadRequestException(
        'Substitute and half-days are only supported for Vacation',
      );
    }
    const substituteId = vacation ? (dto.substituteId ?? null) : null;
    if (substituteId) {
      const substitute = await tx.employee.findUnique({
        where: { id: substituteId },
      });
      if (substituteId === employee.id || !substitute?.isActive) {
        throw new BadRequestException(
          'Substitute must be a different active employee',
        );
      }
    }
    const { base: schedule, workingDaysAt } = await this.schedules.calendar(
      employee.id,
      from,
      to,
      tx,
    );
    const halfDayStart = vacation && !!dto.halfDayStart;
    const halfDayEnd = vacation && !!dto.halfDayEnd;
    const options = {
      workingDays: schedule.workingDays,
      workingDaysAt,
      holidayProvider: schedule.holidayProvider,
      halfDayStart,
      halfDayEnd,
    };
    const calculatedDays = vacation
      ? calculateVacationDays(from, to, options)
      : calculateWorkingDays(from, to, options);
    if (vacation && calculatedDays <= 0)
      throw new BadRequestException('Vacation range covers no working days');
    await this.assertNoActiveOverlap(
      employee.id,
      from,
      to,
      tx,
      excludeRequestId,
      type === 'TimeAdjustment',
    );
    let requiresApproval = false;
    const hrDirect =
      type === 'TimeAdjustment' && (await directTimeApproval(tx));
    let targetValues:
      | Awaited<ReturnType<TimeAdjustmentsService['validate']>>
      | undefined;
    if (type === 'TimeAdjustment') {
      if (to <= from)
        throw new BadRequestException(
          'TimeAdjustment "to" must be after "from"',
        );
      targetValues = await this.adjustments.validate(
        tx,
        employee.id,
        from,
        to,
        dto,
        original,
        hrDirect,
      );
      requiresApproval = targetValues.requiresApproval;
    }
    if (vacation) {
      const balance = await this.vacationBalance.compute(
        employee.id,
        from.getUTCFullYear(),
        excludeRequestId,
        tx,
      );
      if (balance.remainingDays < calculatedDays) {
        throw new ConflictException(
          `Not enough vacation days remaining (${balance.remainingDays} < ${calculatedDays})`,
        );
      }
    }
    return {
      ...(targetValues ?? {
        targetTimeEntryId: null,
        expectedTargetRevision: null,
        targetTimeEntryBefore: Prisma.DbNull,
      }),
      from,
      to,
      reason: dto.reason ?? null,
      calculatedDays,
      halfDayStart,
      halfDayEnd,
      substituteId,
      requiresApproval,
      hrDirect,
      currentApproverId: substituteId || hrDirect ? null : employee.managerId,
    };
  }

  private assertExpectedVersion(
    request: Request,
    expectedUpdatedAt?: string,
  ): void {
    if (expectedUpdatedAt === undefined) return;
    const expected = new Date(expectedUpdatedAt);
    if (!Number.isFinite(expected.getTime()))
      throw new BadRequestException('Invalid displayed request version');
    if (expected.getTime() !== request.updatedAt.getTime())
      throw new ConflictException(
        'Request changed; reload and review the current values before deciding',
      );
  }

  /** Compare-and-swap protects transitions too, including Draft → pending → Draft ABA races. */
  private async updateVersion(
    tx: Prisma.TransactionClient,
    request: Request,
    data: Prisma.RequestUncheckedUpdateInput,
  ): Promise<RequestWithEmployee> {
    const changed = await tx.request.updateMany({
      where: {
        id: request.id,
        workflowState: request.workflowState,
        updatedAt: request.updatedAt,
      },
      data: {
        ...data,
        updatedAt: new Date(
          Math.max(Date.now(), request.updatedAt.getTime() + 1),
        ),
      },
    });
    if (changed.count !== 1)
      throw new ConflictException('Request changed; reload before continuing');
    return tx.request.findUniqueOrThrow({
      where: { id: request.id },
      include: employeeInclude,
    });
  }

  // ----- Generic approve / reject (legacy path for non-Vacation) -----

  async approve(
    id: string,
    actorId: string,
    note: string | null,
    expectedUpdatedAt?: string,
    durationConfirmation?: string,
  ): Promise<RequestDto> {
    const request = await this.assertRequest(id);
    if (request.type === 'TimeAdjustment') {
      await this.assertApprover(request, actorId);
      this.assertExpectedVersion(request, expectedUpdatedAt);
      return this.approveTimeAdjustment(
        request,
        requiresTwoStageApproval(request)
          ? 'manager_approve_with_hr'
          : 'manager_approve',
        actorId,
        note,
        durationConfirmation,
      );
    }
    if (request.type === 'Vacation') {
      // Vacation must use the multi-stage workflow.
      await this.assertApprover(request, actorId);
      this.assertExpectedVersion(request, expectedUpdatedAt);
      return this.transitionVacation(request, 'manager_approve', actorId, note);
    }
    await this.assertApprover(request, actorId);
    this.assertExpectedVersion(request, expectedUpdatedAt);
    if (request.workflowState !== 'PendingManager')
      throw new ConflictException('Request is not pending manager approval');
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.assertTransitionAuthority(
        tx,
        request,
        'manager_approve',
        actorId,
      );
      const updated = await this.updateVersion(tx, request, {
        status: 'Approved',
        workflowState: 'Approved',
        approverId: actorId,
        currentApproverId: null,
        decidedAt: new Date(),
        decisionNote: note,
      });
      await tx.requestEvent.create({
        data: { requestId: id, kind: 'ManagerApproved', actorId, note },
      });
      return updated;
    });
    this.notifications.notifyTransitioned(updated, 'ManagerApproved', actorId);
    return toRequestDto(updated);
  }

  async reject(
    id: string,
    actorId: string,
    note: string | null,
    expectedUpdatedAt?: string,
  ): Promise<RequestDto> {
    const request = await this.assertRequest(id);
    if (request.type === 'Vacation') {
      await this.assertApprover(request, actorId);
      this.assertExpectedVersion(request, expectedUpdatedAt);
      return this.transitionVacation(request, 'manager_reject', actorId, note);
    }
    await this.assertApprover(request, actorId);
    this.assertExpectedVersion(request, expectedUpdatedAt);
    if (request.workflowState !== 'PendingManager')
      throw new ConflictException('Request is not pending manager approval');
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.assertTransitionAuthority(
        tx,
        request,
        'manager_reject',
        actorId,
      );
      const updated = await this.updateVersion(tx, request, {
        status: 'Rejected',
        workflowState: 'Rejected',
        approverId: actorId,
        currentApproverId: null,
        decidedAt: new Date(),
        decisionNote: note,
      });
      await tx.requestEvent.create({
        data: { requestId: id, kind: 'ManagerRejected', actorId, note },
      });
      return updated;
    });
    this.notifications.notifyTransitioned(updated, 'ManagerRejected', actorId);
    return toRequestDto(updated);
  }

  // ----- Vacation workflow transitions -----

  async managerApprove(
    id: string,
    actorId: string,
    note: string | null,
    requiresHrConfirmation: boolean,
    expectedUpdatedAt?: string,
    durationConfirmation?: string,
  ): Promise<RequestDto> {
    const request = await this.assertRequest(id);
    await this.assertApprover(request, actorId);
    this.assertExpectedVersion(request, expectedUpdatedAt);
    // Off-hours TimeAdjustments always need HR confirmation, regardless of the
    // flag set by the manager — the spec calls for a "Sondergenehmigung" first,
    // then the actual time correction.
    const forced = requiresTwoStageApproval(request);
    const event: WorkflowEvent =
      requiresHrConfirmation || forced
        ? 'manager_approve_with_hr'
        : 'manager_approve';
    return this.transitionVacation(
      request,
      event,
      actorId,
      note,
      expectedUpdatedAt,
      durationConfirmation,
    );
  }

  async managerReject(
    id: string,
    actorId: string,
    note: string | null,
    expectedUpdatedAt?: string,
  ): Promise<RequestDto> {
    const request = await this.assertRequest(id);
    await this.assertApprover(request, actorId);
    this.assertExpectedVersion(request, expectedUpdatedAt);
    return this.transitionVacation(request, 'manager_reject', actorId, note);
  }

  async hrConfirm(
    id: string,
    actorId: string,
    note: string | null,
    expectedUpdatedAt?: string,
    durationConfirmation?: string,
  ): Promise<RequestDto> {
    const request = await this.assertRequest(id);
    await this.assertHrAdminRole(actorId);
    this.assertExpectedVersion(request, expectedUpdatedAt);
    return this.transitionVacation(
      request,
      'hr_confirm',
      actorId,
      note,
      expectedUpdatedAt,
      durationConfirmation,
    );
  }

  async hrReject(
    id: string,
    actorId: string,
    note: string,
    expectedUpdatedAt?: string,
  ): Promise<RequestDto> {
    const request = await this.assertRequest(id);
    await this.assertHrAdminRole(actorId);
    this.assertExpectedVersion(request, expectedUpdatedAt);
    return this.transitionVacation(request, 'hr_reject', actorId, note);
  }

  async substituteAccept(
    id: string,
    actorId: string,
    note: string | null,
    expectedUpdatedAt?: string,
  ): Promise<RequestDto> {
    const request = await this.assertRequest(id);
    if (request.substituteId !== actorId) {
      throw new ForbiddenException('Only the chosen substitute can accept');
    }
    this.assertExpectedVersion(request, expectedUpdatedAt);
    return this.transitionVacation(request, 'substitute_accept', actorId, note);
  }

  async substituteDecline(
    id: string,
    actorId: string,
    note: string,
    expectedUpdatedAt?: string,
  ): Promise<RequestDto> {
    const request = await this.assertRequest(id);
    if (request.substituteId !== actorId) {
      throw new ForbiddenException('Only the chosen substitute can decline');
    }
    this.assertExpectedVersion(request, expectedUpdatedAt);
    return this.transitionVacation(
      request,
      'substitute_decline',
      actorId,
      note,
    );
  }

  async returnForRevision(
    id: string,
    actorId: string,
    note: string,
    expectedUpdatedAt?: string,
  ): Promise<RequestDto> {
    const request = await this.assertRequest(id);
    await this.assertApprover(request, actorId);
    this.assertExpectedVersion(request, expectedUpdatedAt);
    return this.transitionVacation(request, 'manager_return', actorId, note);
  }

  // ----- Bulk operations -----

  /**
   * Approve a batch of requests. Each ID is dispatched to the right transition
   * based on its current `workflowState`:
   * - `PendingManager` → manager_approve (or manager_approve_with_hr if the
   *    request is `requiresApproval`-flagged or the caller asked for HR review)
   * - `PendingHr`      → hr_confirm
   *
   * Errors per ID are captured so a single broken row does not abort the batch.
   */
  async bulkApprove(
    actorId: string,
    ids: string[],
    note: string | null,
    requiresHrConfirmation: boolean,
  ): Promise<BulkResult[]> {
    const out: BulkResult[] = [];
    const processed = new Set<string>();
    for (const id of ids) {
      // Advance a request at most one stage per batch, even when the actor
      // is eligible to make both decisions in separate calls.
      if (processed.has(id)) {
        out.push({
          id,
          ok: false,
          error: 'Request already included in this batch',
        });
        continue;
      }
      processed.add(id);
      try {
        const request = await this.assertRequest(id);
        if (request.workflowState === 'PendingManager') {
          await this.assertApprover(request, actorId);
          const forced = requiresTwoStageApproval(request);
          const event: WorkflowEvent =
            requiresHrConfirmation || forced
              ? 'manager_approve_with_hr'
              : 'manager_approve';
          const updated = await this.transitionVacation(
            request,
            event,
            actorId,
            note,
          );
          out.push({
            id,
            ok: true,
            workflowState: updated.workflowState,
            status: updated.status,
          });
        } else if (request.workflowState === 'PendingHr') {
          await this.assertHrAdminRole(actorId);
          const updated = await this.transitionVacation(
            request,
            'hr_confirm',
            actorId,
            note,
          );
          out.push({
            id,
            ok: true,
            workflowState: updated.workflowState,
            status: updated.status,
          });
        } else {
          out.push({
            id,
            ok: false,
            error: `Request is in state "${request.workflowState}" — not approvable in bulk`,
          });
        }
      } catch (err) {
        out.push({
          id,
          ok: false,
          error: err instanceof Error ? err.message : 'unknown error',
        });
      }
    }
    return out;
  }

  /**
   * Reject a batch of requests. Note is required (passed to every ID).
   * - `PendingManager` → manager_reject
   * - `PendingHr`      → hr_reject
   */
  async bulkReject(
    actorId: string,
    ids: string[],
    note: string,
  ): Promise<BulkResult[]> {
    const out: BulkResult[] = [];
    for (const id of ids) {
      try {
        const request = await this.assertRequest(id);
        if (request.workflowState === 'PendingManager') {
          await this.assertApprover(request, actorId);
          const updated = await this.transitionVacation(
            request,
            'manager_reject',
            actorId,
            note,
          );
          out.push({
            id,
            ok: true,
            workflowState: updated.workflowState,
            status: updated.status,
          });
        } else if (request.workflowState === 'PendingHr') {
          await this.assertHrAdminRole(actorId);
          const updated = await this.transitionVacation(
            request,
            'hr_reject',
            actorId,
            note,
          );
          out.push({
            id,
            ok: true,
            workflowState: updated.workflowState,
            status: updated.status,
          });
        } else {
          out.push({
            id,
            ok: false,
            error: `Request is in state "${request.workflowState}" — not rejectable in bulk`,
          });
        }
      } catch (err) {
        out.push({
          id,
          ok: false,
          error: err instanceof Error ? err.message : 'unknown error',
        });
      }
    }
    return out;
  }

  async cancel(
    id: string,
    actorId: string,
    note: string | null,
    expectedUpdatedAt?: string,
  ): Promise<RequestDto> {
    const request = await this.assertRequest(id);
    if (request.employeeId !== actorId) {
      // HR/Manager may also cancel — check role.
      const actor = await this.employees.getById(actorId);
      if (actor.role === 'Manager' && request.currentApproverId !== actorId) {
        throw new ForbiddenException(
          'Managers may only cancel assigned requests',
        );
      }
      if (actor.role !== 'Manager' && actor.role !== 'HRAdmin') {
        throw new ForbiddenException(
          'Only the requester or a Manager/HRAdmin may cancel',
        );
      }
    }
    return this.transitionVacation(
      request,
      'cancel',
      actorId,
      note,
      expectedUpdatedAt,
    );
  }

  // ----- Internal -----

  private async assertTransitionAuthority(
    tx: Prisma.TransactionClient,
    expected: Request,
    event: WorkflowEvent,
    actorId: string,
  ): Promise<Request> {
    await this.lockEmployee(tx, expected.employeeId);
    await this.adjustments.assertTeam(tx);
    const [request, actor, employee] = await Promise.all([
      tx.request.findUniqueOrThrow({ where: { id: expected.id } }),
      tx.employee.findUnique({ where: { id: actorId } }),
      tx.employee.findUnique({ where: { id: expected.employeeId } }),
    ]);
    if (
      request.updatedAt.getTime() !== expected.updatedAt.getTime() ||
      request.workflowState !== expected.workflowState
    )
      throw new ConflictException('Request changed; reload before continuing');
    if (!actor?.isActive || !employee?.isActive)
      throw new ForbiddenException('Active employee and reviewer required');
    if (event.startsWith('manager_')) {
      if (request.hrDirect)
        throw new ForbiddenException('Direct time review requires HR');
      if (!isSupervisorRole(actor.role))
        throw new ForbiddenException('Manager review required');
      if (actor.id === employee.id)
        throw new ForbiddenException('You cannot review your own request');
      if (
        (actor.role === 'Manager' || request.targetTimeEntryId) &&
        (employee.managerId !== actor.id ||
          request.currentApproverId !== actor.id)
      )
        throw new ForbiddenException(
          'Only the current assigned manager may review this request',
        );
    } else if (event === 'hr_confirm' || event === 'hr_reject') {
      if (actor.role !== 'HRAdmin')
        throw new ForbiddenException('HR review required');
      if (actor.id === employee.id)
        throw new ForbiddenException('You cannot review your own request');
    } else if (
      event === 'substitute_accept' ||
      event === 'substitute_decline'
    ) {
      if (request.substituteId !== actor.id || actor.id === employee.id)
        throw new ForbiddenException('Only the selected substitute may decide');
    } else if (event === 'cancel') {
      if (
        actor.id !== employee.id &&
        actor.role !== 'HRAdmin' &&
        !(
          actor.role === 'Manager' &&
          request.workflowState !== 'Approved' &&
          employee.managerId === actor.id &&
          request.currentApproverId === actor.id
        )
      )
        throw new ForbiddenException('Cancellation is no longer authorized');
    }
    return request;
  }

  private now(): Date {
    return new Date();
  }

  private async transitionVacation(
    request: Request,
    event: WorkflowEvent,
    actorId: string,
    note: string | null,
    expectedUpdatedAt?: string,
    durationConfirmation?: string,
  ): Promise<RequestDto> {
    if (
      request.type === 'TimeAdjustment' &&
      (event === 'manager_approve' ||
        event === 'manager_approve_with_hr' ||
        event === 'hr_confirm')
    )
      return this.approveTimeAdjustment(
        request,
        event,
        actorId,
        note,
        durationConfirmation,
      );
    if (request.type === 'CorrectionPrompt' && event !== 'cancel')
      throw new ConflictException(
        'Correction prompts are answered by the affected employee, not decided in the approval workflow',
      );
    const data: Prisma.RequestUncheckedUpdateInput = {};
    const eventKind = mapEventToKind(event);
    const employeeId = request.employeeId;

    // Side effects per transition.
    if (event === 'submit') {
      // Creation and resubmission have their own validated paths.
    }
    if (event === 'substitute_accept') {
      data.substituteAcceptedAt = new Date();
      // Move approver to manager.
      const employee = await this.employees.getById(employeeId);
      data.currentApproverId = employee.managerId;
    }
    if (event === 'substitute_decline') {
      data.decisionNote = note;
      data.currentApproverId = null;
    }
    if (event === 'manager_approve' || event === 'manager_approve_with_hr') {
      data.approverId = actorId;
      data.decidedAt = event === 'manager_approve' ? new Date() : null;
      data.decisionNote = event === 'manager_approve' ? note : null;
      if (event === 'manager_approve_with_hr') {
        data.currentApproverId = null;
      } else {
        data.currentApproverId = null;
      }
    }
    if (event === 'manager_reject' || event === 'manager_return') {
      data.approverId = actorId;
      data.decidedAt = event === 'manager_reject' ? new Date() : null;
      data.decisionNote = note;
      data.currentApproverId = null;
    }
    if (event === 'hr_confirm' || event === 'hr_reject') {
      if (request.hrDirect && event === 'hr_reject' && !note?.trim())
        throw new BadRequestException('A rejection reason is required');
      data.hrConfirmedAt = event === 'hr_confirm' ? new Date() : null;
      data.decidedAt = new Date();
      data.decisionNote = note;
      data.currentApproverId = null;
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await this.assertTransitionAuthority(
        tx,
        request,
        event,
        actorId,
      );
      let approvedVacation: { from: Date; today: string } | undefined;
      if (event === 'cancel') {
        this.assertExpectedVersion(current, expectedUpdatedAt);
        if (current.targetTimeEntryId && current.workflowState === 'Approved') {
          throw new ConflictException(
            'An applied correction cannot be undone by cancelling its request; submit a new correction',
          );
        }
        const now = this.now();
        if (
          current.type === 'Vacation' &&
          current.workflowState === 'Approved'
        ) {
          approvedVacation = { from: current.from, today: localDate(now) };
        }
        data.cancelledAt = now;
        data.currentApproverId = null;
      }

      let target: WorkflowState;
      try {
        target = nextState(current.workflowState, event, {
          hasSubstitute: !!current.substituteId,
          approvedVacation,
        });
      } catch (error) {
        if (
          event === 'cancel' &&
          error instanceof InvalidWorkflowTransitionError
        )
          throw new ConflictException(
            approvedVacation
              ? 'Approved vacation can only be cancelled before it starts'
              : error.message,
          );
        throw error;
      }
      data.workflowState = target;
      data.status = deriveStatus(target);

      if (event === 'substitute_accept') {
        const employee = await tx.employee.findUniqueOrThrow({
          where: { id: employeeId },
        });
        data.currentApproverId = employee.managerId;
      }
      const u = await this.updateVersion(tx, request, data);
      await tx.requestEvent.create({
        data: {
          requestId: request.id,
          kind: eventKind,
          actorId,
          note,
          hrDirect: current.hrDirect,
        },
      });
      return u;
    });
    this.notifications.notifyTransitioned(updated, eventKind, actorId);
    return toRequestDto(updated);
  }

  async timeAdjustmentTargets(
    actorId: string,
    from?: Date,
    to?: Date,
  ): Promise<TimeEntryDto[]> {
    return this.adjustments.targets(actorId, from, to);
  }

  async timeEntryAudit(
    id: string,
    actorId: string,
  ): Promise<TimeEntryAuditDto[]> {
    const request = await this.assertRequest(id);
    await this.assertCanView(request, actorId);
    const rows = await this.prisma.timeEntryAudit.findMany({
      where: { requestId: id },
      include: { actor: { select: { firstName: true, lastName: true } } },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(({ actor, ...row }) => ({
      ...row,
      actorName: actor ? `${actor.firstName} ${actor.lastName}` : null,
      occurredAt: row.occurredAt.toISOString(),
    }));
  }

  private async approveTimeAdjustment(
    expected: Request,
    event: WorkflowEvent,
    actorId: string,
    note: string | null,
    durationConfirmation?: string,
  ): Promise<RequestDto> {
    const result = await this.prisma.$transaction(async (tx) => {
      await this.lockEmployee(tx, expected.employeeId);
      await this.adjustments.assertTeam(tx);
      const request = await tx.request.findUniqueOrThrow({
        where: { id: expected.id },
      });
      if (
        request.updatedAt.getTime() !== expected.updatedAt.getTime() ||
        request.workflowState !== expected.workflowState
      )
        throw new ConflictException(
          'Request changed; reload before continuing',
        );
      const employee = await tx.employee.findUniqueOrThrow({
        where: { id: request.employeeId },
      });
      const ids = [
        ...new Set(
          [actorId, employee.managerId].filter((id): id is string => !!id),
        ),
      ].sort();
      if (ids.length)
        await tx.$queryRaw(
          Prisma.sql`SELECT "id" FROM "Employee" WHERE "id" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY "id" FOR SHARE`,
        );
      const actor = await tx.employee.findUniqueOrThrow({
        where: { id: actorId },
      });
      if (!actor.isActive || !employee.isActive)
        throw new ForbiddenException('Active employee and reviewer required');
      const hr = event === 'hr_confirm';
      if (request.workflowState !== (hr ? 'PendingHr' : 'PendingManager'))
        throw new ConflictException(
          'Request is not awaiting this approval stage',
        );
      if (hr) {
        if (actor.role !== 'HRAdmin')
          throw new ForbiddenException('HR confirmation required');
      } else if (!isSupervisorRole(actor.role)) {
        throw new ForbiddenException('Manager approval required');
      }
      if (actor.id === employee.id)
        throw new ForbiddenException('You cannot approve your own request');
      if (request.targetTimeEntryId) {
        if (
          !hr &&
          (actorId !== employee.managerId ||
            request.currentApproverId !== employee.managerId)
        )
          throw new ForbiddenException(
            'Only the current assigned manager may approve this correction',
          );
        if (
          hr &&
          !request.hrDirect &&
          request.approverId !== employee.managerId
        )
          throw new ConflictException(
            'Assigned manager changed; cancel and create a new correction request',
          );
      } else if (
        !hr &&
        actor.role === 'Manager' &&
        request.currentApproverId !== actorId
      ) {
        throw new ForbiddenException(
          'Managers may only approve assigned requests',
        );
      }
      // Bulk paths intentionally supply no confirmation. Check the locked version.
      assertDurationConfirmed(
        durationWarning(
          request.id,
          request.updatedAt.toISOString(),
          request.workflowState,
          request.from,
          request.to,
        ),
        durationConfirmation,
      );
      const values = await this.adjustments.validate(
        tx,
        request.employeeId,
        request.from,
        request.to,
        request,
        request,
        request.hrDirect,
      );
      await this.assertNoActiveOverlap(
        request.employeeId,
        request.from,
        request.to,
        tx,
        request.id,
        true,
      );
      const needsHr =
        !hr &&
        (values.requiresApproval ||
          request.requiresApproval ||
          event === 'manager_approve_with_hr');
      const target = needsHr ? 'PendingHr' : 'Approved';
      const u = await this.updateVersion(tx, request, {
        status: needsHr ? 'Submitted' : 'Approved',
        workflowState: target,
        requiresApproval: values.requiresApproval || request.requiresApproval,
        ...(hr ? { hrConfirmedAt: new Date() } : { approverId: actorId }),
        decidedAt: needsHr ? null : new Date(),
        decisionNote: needsHr ? null : note,
        currentApproverId: null,
      });
      const kind = hr ? 'HrConfirmed' : 'ManagerApproved';
      await tx.requestEvent.create({
        data: {
          requestId: request.id,
          kind,
          actorId,
          note,
          hrDirect: request.hrDirect,
        },
      });
      const entry =
        target === 'Approved'
          ? await this.adjustments.apply(
              tx,
              request,
              actorId,
              values.requiresApproval,
            )
          : null;
      return { request: u, entry, kind };
    });
    this.notifications.notifyTransitioned(result.request, result.kind, actorId);
    if (result.entry)
      this.eventsGateway.broadcast(
        expected.targetTimeEntryId
          ? 'time-entry:updated'
          : 'time-entry:created',
        {
          id: result.entry.id,
          employeeId: result.entry.employeeId,
          clockOut: result.entry.clockOut?.toISOString() ?? null,
        },
      );
    return toRequestDto(result.request);
  }

  private async assertRequest(id: string): Promise<RequestWithEmployee> {
    const request = await this.prisma.request.findUnique({
      where: { id },
      include: employeeInclude,
    });
    if (!request) throw new NotFoundException(`Request ${id} not found`);
    return request;
  }

  private async assertApprover(
    request: Request,
    actorId: string,
  ): Promise<void> {
    const actor = await this.employees.getById(actorId);
    if (actor.role !== 'Manager' && actor.role !== 'HRAdmin') {
      throw new ForbiddenException(
        'Only Manager or HRAdmin may approve/reject',
      );
    }
    if (actor.role === 'Manager' && request.currentApproverId !== actorId) {
      throw new ForbiddenException(
        'Managers may only transition assigned requests',
      );
    }
  }

  private async visibilityWhere(
    actorId: string,
  ): Promise<Prisma.RequestWhereInput> {
    const actor = await this.employees.getById(actorId);
    if (actor.role === 'HRAdmin') return {};
    const OR: Prisma.RequestWhereInput[] = [
      { employeeId: actorId },
      { approverId: actorId },
      { currentApproverId: actorId },
      { substituteId: actorId },
    ];
    // Prompts have no approver. Match the current cockpit scope, not the
    // historical actor: moving an employee must also move read access.
    if (actor.role === 'Manager')
      OR.push({ type: 'CorrectionPrompt', employee: { managerId: actorId } });
    return { OR };
  }

  private async assertCanView(
    request: RequestWithEmployee,
    actorId: string,
  ): Promise<void> {
    const actor = await this.employees.getById(actorId);
    if (
      actor.role === 'Manager' &&
      request.type === 'CorrectionPrompt' &&
      request.employee.managerId === actorId
    )
      return;
    if (
      actor.role !== 'HRAdmin' &&
      request.employeeId !== actorId &&
      request.approverId !== actorId &&
      request.currentApproverId !== actorId &&
      request.substituteId !== actorId
    ) {
      throw new ForbiddenException('Not permitted to view this request');
    }
  }

  private async assertHrAdminRole(actorId: string): Promise<void> {
    const actor = await this.employees.getById(actorId);
    if (actor.role !== 'HRAdmin') {
      throw new ForbiddenException('Only HRAdmin may HR-confirm/-reject');
    }
  }

  private async assertNoActiveOverlap(
    employeeId: string,
    from: Date,
    to: Date,
    db: Prisma.TransactionClient = this.prisma,
    excludeRequestId?: string,
    timeAdjustment = false,
  ): Promise<void> {
    const overlap = await db.request.findFirst({
      where: {
        employeeId,
        status: { notIn: ['Rejected', 'Cancelled'] },
        // Correction prompts are non-binding suggestions; they never block
        // responses or unrelated requests.
        type: { not: 'CorrectionPrompt' },
        ...(timeAdjustment
          ? { NOT: { type: 'TimeAdjustment', status: 'Approved' } }
          : {}),
        ...(excludeRequestId ? { id: { not: excludeRequestId } } : {}),
        from: { lte: to },
        to: { gte: from },
      },
      select: { id: true },
    });
    if (overlap) {
      throw new ConflictException(
        'Request overlaps an active request for this employee',
      );
    }
  }
}

function requiresTwoStageApproval(request: Request): boolean {
  // Off-hours TimeAdjustment must be approved twice: manager confirms the
  // Sondergenehmigung for working outside 07:00–23:00, HR finalises the
  // actual time correction.
  return request.type === 'TimeAdjustment' && request.requiresApproval;
}

function mapEventToKind(event: WorkflowEvent): RequestEventKind {
  switch (event) {
    case 'submit':
      return 'Submitted';
    case 'substitute_accept':
      return 'SubstituteAccepted';
    case 'substitute_decline':
      return 'SubstituteDeclined';
    case 'manager_approve':
    case 'manager_approve_with_hr':
      return 'ManagerApproved';
    case 'manager_reject':
      return 'ManagerRejected';
    case 'manager_return':
      return 'Returned';
    case 'hr_confirm':
      return 'HrConfirmed';
    case 'hr_reject':
      return 'HrRejected';
    case 'cancel':
      return 'Cancelled';
  }
}
