import {
  readAccess,
  refreshBrowser,
  sameBrowserSession,
  securityProfile,
} from './browser-session';
import { responseMessage } from './response-message';
import type { components } from './generated';

const baseUrl = import.meta.env.VITE_API_BASE_URL ?? '';

export type EmployeeRole = 'Employee' | 'Manager' | 'HRAdmin';
export type ThemePreference = 'Light' | 'Dark' | 'System';
export type TimeModel =
  | 'Teilzeit'
  | 'Vollzeit'
  | 'Vertrauensarbeitszeit'
  | 'Gleitzeit';
export type RequestType = components['schemas']['RequestDto']['type'];
// Prompts have their own endpoint and cannot be created via the employee form.
export type CreateRequestType =
  components['schemas']['CreateRequestDto']['type'];
export type RequestStatus = components['schemas']['RequestDto']['status'];
export type WorkflowState =
  components['schemas']['RequestDto']['workflowState'];
export type EntryStatus = 'Open' | 'Pending' | 'Approved' | 'Rejected';
export type RequestEventKind = components['schemas']['RequestEventDto']['kind'];

/** Handwritten Team Cockpit contract; kept aligned with team-cockpit.dto.ts. */
export type AttendanceStatus =
  | 'NotStarted'
  | 'Booked'
  | 'Missing'
  | 'NoCoreNow'
  | 'Flexible'
  | 'Holiday'
  | 'NonWorkingDay'
  | 'ApprovedAbsence'
  | 'PartialAbsenceUnknown'
  | 'UnknownContract'
  | 'UnknownSchedule'
  | 'OutsideEmployment';
export interface CockpitEmployeeDto {
  id: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
}
export interface CockpitAttendanceDto extends CockpitEmployeeDto {
  status: AttendanceStatus;
  obligation: 'RequiredNow' | 'Excused' | 'NotRequiredNow' | 'Unknown';
  obligationReason?:
    | 'NotStarted'
    | 'CoreWindow'
    | 'OutsideCore'
    | 'Flexible'
    | 'Holiday'
    | 'NonWorkingDay'
    | 'ApprovedAbsence'
    | 'PartialDayTimingUnknown'
    | 'UnknownContract'
    | 'UnknownSchedule'
    | 'OutsideEmployment';
  contractKnown: boolean;
  scheduleName: string | null;
  openEntry: {
    id: string;
    clockIn: string;
    requiresApproval: boolean;
    projectName: string | null;
    serviceOrderTitle: string | null;
  } | null;
  coreWindows: { start: string; end: string; label: string | null }[];
  absences: {
    id: string;
    source: 'Request' | 'Absence';
    classification: string;
    status: 'Approved' | 'Recorded';
    coverage: number;
  }[];
}
export interface TeamCockpitDto {
  hrDirect?: boolean;
  trackingStart?: components['schemas']['TrackingStartDto'];
  generatedAt: string;
  today: string;
  timeZone: string;
  nextRefreshAt: string;
  scope: 'Team' | 'Organisation';
  employees: CockpitAttendanceDto[];
}
export interface CockpitHistoryItemDto {
  kind: 'TimeEntry' | 'Request' | 'Absence';
  id: string;
  employeeId: string;
  from: string;
  to: string | null;
  allDay: boolean;
  classification: string;
  status: string;
  workflowState: string | null;
  halfDayStart: boolean;
  halfDayEnd: boolean;
  projectName: string | null;
  serviceOrderTitle: string | null;
  grossMinutes: number | null;
  breakMinutes: number | null;
  netMinutes: number | null;
  requiresApproval: boolean;
  reason: string | null;
  request: RequestDto | null;
  proxyActions: {
    id: string;
    action: string;
    actorId: string | null;
    actorName: string | null;
    at: string;
    reason: string;
  }[];
}
export interface CockpitHistoryDto {
  employee: CockpitEmployeeDto;
  from: string;
  to: string;
  timeZone: string;
  generatedAt: string;
  items: CockpitHistoryItemDto[];
  nextCursor: string | null;
}
export interface ProxyClockInPayload {
  reason: string;
  projectId?: string | null;
  serviceOrderId?: string | null;
  activity?: string | null;
  billable?: boolean;
  note?: string | null;
}
export interface ProxyManualTimeEntryPayload extends ProxyClockInPayload {
  clockIn: string;
  clockOut: string;
}
export interface ProxyAbsencePayload {
  kind: 'Sickness' | 'Training' | 'Flextime';
  from: string;
  to: string;
  proxyReason: string;
}
export interface ProxyRequestPayload {
  type: 'Vacation' | 'HomeOffice' | 'SpecialLeave';
  from: string;
  to: string;
  halfDayStart?: boolean;
  halfDayEnd?: boolean;
  substituteId?: string | null;
  reason?: string | null;
  proxyReason: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  utcTimestamp: string;
}

export type Bundesland =
  | 'BW'
  | 'BY'
  | 'BE'
  | 'BB'
  | 'HB'
  | 'HH'
  | 'HE'
  | 'MV'
  | 'NI'
  | 'NW'
  | 'RP'
  | 'SL'
  | 'SN'
  | 'ST'
  | 'SH'
  | 'TH';

export const BUNDESLAND_LABEL: Record<Bundesland, string> = {
  BW: 'Baden-Württemberg',
  BY: 'Bayern',
  BE: 'Berlin',
  BB: 'Brandenburg',
  HB: 'Bremen',
  HH: 'Hamburg',
  HE: 'Hessen',
  MV: 'Mecklenburg-Vorpommern',
  NI: 'Niedersachsen',
  NW: 'Nordrhein-Westfalen',
  RP: 'Rheinland-Pfalz',
  SL: 'Saarland',
  SN: 'Sachsen',
  ST: 'Sachsen-Anhalt',
  SH: 'Schleswig-Holstein',
  TH: 'Thüringen',
};

export type HolidayCalendar = 'NONE' | `DE-${Bundesland}`;

export interface EmployeeDirectoryDto {
  id: string;
  firstName: string;
  lastName: string;
}

export interface EmployeeDto {
  id: string;
  personalNo: string;
  firstName: string;
  lastName: string;
  email: string | null;
  role: EmployeeRole;
  timeModel: TimeModel;
  weeklyHours: number;
  annualLeaveDays: number;
  startDate: string; // YYYY-MM-DD
  overtimeOpeningBalanceMinutes: number;
  holidayCalendar: HolidayCalendar;
  holidayDates: string[];
  bundesland?: Bundesland | null;
  allowWebTimeBooking: boolean;
  allowDailyBlockBooking: boolean;
  terminalExactStart?: boolean;
  terminalScheduledStart?: string | null;
  managerId: string | null;
  workScheduleId: string | null;
  workScheduleName: string | null;
  isActive: boolean;
}

/**
 * Detail fetch response for GET /api/employees/:id. The full birth date is
 * projected only for the current HRAdmin; every other consumer of the
 * shared employee contract stays free of the field.
 */
export interface EmployeeDetailDto extends EmployeeDto {
  /** Optional birthday as YYYY-MM-DD, or null when unset or not visible to the caller. */
  birthDate: string | null;
}

/** Confirmed, self-contained historical facts; never a live schedule reference. */
export interface ContractPeriodDto {
  id: string;
  employeeId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  employmentStart: string;
  employmentEnd: string | null;
  weeklyHours: number;
  timeModel: TimeModel;
  workingDays: number;
  holidayCalendar: HolidayCalendar;
  holidayDates: string[];
  scheduleLabel: string | null;
  confirmationNote: string;
  confirmedById: string | null;
  revision: number;
  createdAt: string;
}

type ContractPeriodSupersession =
  | { supersedesPeriodId: string; expectedRevision: number }
  | { supersedesPeriodId?: never; expectedRevision?: never };

export type CreateContractPeriodPayload = Pick<
  ContractPeriodDto,
  | 'effectiveFrom'
  | 'effectiveTo'
  | 'employmentStart'
  | 'employmentEnd'
  | 'weeklyHours'
  | 'timeModel'
  | 'workingDays'
  | 'holidayCalendar'
  | 'holidayDates'
  | 'scheduleLabel'
  | 'confirmationNote'
> & { confirmed: true } & ContractPeriodSupersession;

export interface CreateEmployeePayload {
  personalNo: string;
  firstName: string;
  lastName: string;
  email?: string;
  password?: string;
  role: EmployeeRole;
  timeModel: TimeModel;
  weeklyHours: number;
  annualLeaveDays: number;
  startDate: string; // YYYY-MM-DD
  overtimeOpeningBalanceMinutes?: number;
  holidayCalendar?: HolidayCalendar;
  holidayDates?: string[];
  bundesland?: Bundesland;
  allowWebTimeBooking?: boolean;
  allowDailyBlockBooking?: boolean;
  terminalExactStart?: boolean;
  terminalScheduledStart?: string | null;
  managerId: string | null;
  workScheduleId: string | null;
  /** Optional birthday as YYYY-MM-DD; omit to create the account without one. */
  birthDate?: string;
}

export interface UpdateEmployeePayload {
  personalNo?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  role?: EmployeeRole;
  timeModel?: TimeModel;
  weeklyHours?: number;
  annualLeaveDays?: number;
  startDate?: string;
  overtimeOpeningBalanceMinutes?: number;
  holidayCalendar?: HolidayCalendar;
  holidayDates?: string[];
  bundesland?: Bundesland;
  allowWebTimeBooking?: boolean;
  allowDailyBlockBooking?: boolean;
  terminalExactStart?: boolean;
  terminalScheduledStart?: string | null;
  managerId?: string | null;
  workScheduleId?: string | null;
  isActive?: boolean;
  /** Optional birthday as YYYY-MM-DD or null to clear it; omit to keep the stored value. */
  birthDate?: string | null;
}

export interface TimeSummaryDto {
  grossMinutes: number;
  breakMinutes: number;
  netMinutes: number;
}

export interface TimeEntryDto {
  quantity?: number | null;
  quantityUnit?: string | null;
  id: string;
  employeeId: string;
  clockIn: string;
  clockOut: string | null;
  revision?: number;
  voidedAt?: string | null;
  source: string;
  status: EntryStatus;
  requiresApproval: boolean;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  terminalDistanceMeters: number | null;
  terminalRadiusMeters: number | null;
  terminalMaxAccuracyMeters: number | null;
  positionTimestamp: string | null;
  clockOutLatitude: number | null;
  clockOutLongitude: number | null;
  clockOutAccuracyMeters: number | null;
  clockOutTerminalDistanceMeters: number | null;
  clockOutTerminalRadiusMeters: number | null;
  clockOutTerminalMaxAccuracyMeters: number | null;
  clockOutPositionTimestamp: string | null;
  terminalId: string | null;
  clockOutTerminalId: string | null;
  clockInChallengeId: string | null;
  clockOutChallengeId: string | null;
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  serviceOrderId: string | null;
  serviceOrderNo: string | null;
  serviceOrderTitle: string | null;
  activity: string | null;
  activityId: string | null;
  catalogActivityName: string | null;
  summary: TimeSummaryDto | null;
  terminalCapture?: TerminalCaptureDto;
}

/** Eligibility and revision are server-authoritative; this endpoint is own-only. */
export interface TimeAdjustmentTargetDto extends TimeEntryDto {
  revision: number;
}

export interface TimeEntryBeforeSnapshot {
  id: string;
  revision: number;
  clockIn: string;
  clockOut: string;
  status: string;
  // Only actual adjustments carry the full booking snapshot.
  projectId?: string | null;
  serviceOrderId?: string | null;
  activity?: string | null;
  breakRules?: unknown;
  captureGroupId?: string | null;
  approvalMode?: string | null;
}

export interface TimeEntryAuditDto {
  actorName?: string | null;
  id: string;
  timeEntryId: string;
  actorId: string | null;
  action: string;
  before: unknown;
  after: unknown;
  reason: string | null;
  occurredAt: string;
  requestId: string | null;
}

export type TimeEntryApprovalState =
  | 'Open'
  | 'BlockedManager'
  | 'PendingManager'
  | 'PendingHr'
  | 'Approved'
  | 'Rejected'
  | 'Voided';

export type DurationWarningDto = components['schemas']['DurationWarningDto'];

export interface TimeEntryApprovalDto {
  hrDirect?: boolean;
  durationWarning?: DurationWarningDto;
  entry: TimeEntryDto;
  revision: number;
  employeeName: string;
  managerId: string | null;
  managerName: string | null;
  state: TimeEntryApprovalState;
  canDecide: boolean;
}

export interface TimeEntryApprovalDecision {
  durationConfirmation?: string;
  revision: number;
  stage: 'Manager' | 'HR';
  outcome: 'Approve' | 'Reject';
  note?: string;
}

export interface TimeEntryApprovalEventDto {
  requestId?: string | null;
  id: string;
  actorId: string | null;
  actorName: string | null;
  action: string;
  reason: string | null;
  occurredAt: string;
}

export interface SplitTimeEntryResult {
  first: TimeEntryDto;
  second: TimeEntryDto;
}

export interface UpdateTimeEntryPayload {
  quantity?: number | null;
  revision?: number;
  projectId?: string | null;
  serviceOrderId?: string | null;
  activity?: string | null;
  activityId?: string | null;
}

export type TimeEntryActivityOptionDto =
  components['schemas']['TimeEntryActivityOptionDto'];

export interface SplitTimeEntryPayload {
  at: string;
  projectId?: string | null;
  serviceOrderId?: string | null;
  activity?: string | null;
}

export interface BookProjectRangePayload {
  employeeId: string;
  from: string;
  to: string;
  projectId: string;
  serviceOrderId?: string | null;
  activity?: string | null;
}

export interface BookProjectRangeResult {
  entries: TimeEntryDto[];
}

export interface DailyBlockOptionDto {
  enabled: boolean;
  dailyNetMinutes: number;
  grossMinutes: number;
  breakMinutes: number;
  workdayCount: number;
}

export interface CreateDailyBlockPayload {
  date: string;
  start: string;
  projectId?: string | null;
  serviceOrderId?: string | null;
  activity?: string | null;
}

export interface ServiceOrderDto {
  id: string;
  projectId: string;
  orderNo: string;
  title: string;
  isActive: boolean;
  planHours: number | null;
  bookedMinutes: number;
}

export type ActivityDto = components['schemas']['ActivityDto'];
export type UpsertActivityPayload = components['schemas']['UpsertActivityDto'];

export interface ProjectDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  planHours: number | null;
  bookedMinutes: number;
  serviceOrders: ServiceOrderDto[];
  activityCount: number;
  assignedEmployeeCount: number;
  updatedAt: string;
}

export interface BookableServiceOrderDto {
  id: string;
  orderNo: string;
  title: string;
}

/** Active project assigned to the current employee — booking selector entry. */
export interface BookableProjectDto {
  id: string;
  code: string;
  name: string;
  /** Active service orders — when non-empty, one MUST be chosen on booking. */
  serviceOrders: BookableServiceOrderDto[];
}

export interface ProjectAssignmentDto {
  employeeId: string;
  projectId: string;
}

export type ProjectReportRow = components['schemas']['ProjectReportRow'];
export type ProjectReportDto = components['schemas']['ProjectReportDto'];
export type QuantitySettingsDto = components['schemas']['QuantitySettingsDto'];

export interface WorkingTimeReportRowDto {
  id: string;
  employeeId: string;
  employeeName: string;
  date: string;
  clockIn: string;
  clockOut: string;
  status: EntryStatus;
  grossMinutes: number;
  creditedGrossMinutes?: number | null;
  afterRegularEndMinutes?: number | null;
  breakMinutes: number;
  netMinutes: number;
  clockInLocation?: WorkingTimeReportLocationDto | null;
  clockOutLocation?: WorkingTimeReportLocationDto | null;
  terminalCapture?: TerminalCaptureDto;
  terminalRevision?: number;
  /** Original, unclipped booking and correction state for an eligible entry. */
  correctionTarget?: WorkingTimeCorrectionTargetDto;
  voidTarget?: components['schemas']['WorkingTimeVoidTargetDto'];
}

/** Original, unclipped booking and correction state of an eligible entry. */
export type WorkingTimeCorrectionTargetDto =
  components['schemas']['WorkingTimeCorrectionTargetDto'];

export interface WorkingTimeReportLocationDto {
  label: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
}

export interface WorkingTimeReportEmployeeDto {
  id: string;
  firstName: string;
  lastName: string;
}

export interface WorkingTimeReportTotalsDto {
  grossMinutes: number;
  breakMinutes: number;
  netMinutes: number;
}

export type WorkingTimeCoveredAbsenceDayDto =
  components['schemas']['WorkingTimeCoveredAbsenceDayDto'];

export interface WorkingTimeComparisonDto {
  employeeId: string;
  employeeName: string;
  targetMinutes: number | null;
  actualMinutes: number;
  differenceMinutes: number | null;
  targetStatus: 'Known' | 'Unknown';
  unknownDates: string[];
  reason: 'CONTRACT_HISTORY_GAP' | null;
  indicator: 'Unknown' | 'Negative' | 'Balanced' | 'Positive' | 'Excess';
  openEntryCount: number;
  coveredAbsenceDays?: WorkingTimeCoveredAbsenceDayDto[];
}

export interface WorkingTimeReportDto {
  trackingStart?: components['schemas']['TrackingStartDto'];
  comparisonFrom?: string | null;
  from: string;
  to: string;
  rows: WorkingTimeReportRowDto[];
  totals: WorkingTimeReportTotalsDto;
  comparisons: WorkingTimeComparisonDto[];
  timeZone: string;
  timeDefinition: 'net_working_time';
  excessThresholdMinutes: 600;
}

export interface UpsertProjectPayload {
  code: string;
  name: string;
  description?: string | null;
  isActive?: boolean;
  planHours?: number | null;
}

export interface UpsertServiceOrderPayload {
  orderNo: string;
  title: string;
  isActive?: boolean;
  planHours?: number | null;
}

export interface AccountDto {
  employeeId: string;
  trackingNotStarted?: boolean;
  overtimeMinutes: number;
  vacationDaysTotal: number;
  vacationDaysUsed: number;
  vacationDaysRemaining: number;
  asOf: string;
}

export interface RequestDto {
  hrDirect?: boolean;
  durationWarning?: DurationWarningDto;
  targetTimeEntryId?: string | null;
  expectedTargetRevision?: number | null;
  targetTimeEntryBefore?: TimeEntryBeforeSnapshot | null;
  id: string;
  employeeId: string;
  employeeName: string;
  updatedAt: string;
  type: RequestType;
  status: RequestStatus;
  workflowState: WorkflowState;
  from: string;
  to: string;
  reason: string | null;
  requiresApproval: boolean;
  approverId: string | null;
  currentApproverId: string | null;
  substituteId: string | null;
  substituteAcceptedAt: string | null;
  hrConfirmedAt: string | null;
  cancelledAt: string | null;
  calculatedDays: number;
  halfDayStart: boolean;
  halfDayEnd: boolean;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  /** Optional non-binding suggested interval of a correction prompt. */
  suggestedFrom?: string | null;
  suggestedTo?: string | null;
  /** Pending CorrectionPrompt this request answers (TimeAdjustment only). */
  correctionPromptId?: string | null;
}

export interface AttachmentDto {
  id: string;
  requestId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedById: string;
  createdAt: string;
}

export interface VacationBalanceDto {
  employeeId: string;
  year: number;
  baseDays: number;
  carryOverDays: number;
  adjustmentDays: number;
  totalEntitlement: number;
  approvedDays: number;
  pendingDays: number;
  remainingDays: number;
  carryOverExpiresOn: string | null;
  adjustmentReason: string | null;
}

export interface LeaveAllowanceDto {
  id: string;
  employeeId: string;
  year: number;
  baseDays: number;
  carryOverDays: number;
  carryOverExpiresOn: string | null;
  adjustmentDays: number;
  adjustmentReason: string | null;
  totalDays: number;
  updatedAt: string;
}

export interface RequestEventDto {
  hrDirect?: boolean;
  id: string;
  requestId: string;
  at: string;
  actorId: string;
  kind: RequestEventKind;
  note: string | null;
}

export interface BulkResult {
  id: string;
  ok: boolean;
  workflowState?: WorkflowState;
  status?: RequestStatus;
  error?: string;
}

export type ViolationKind = 'LateArrival' | 'EarlyDeparture' | 'MidDayGap';

export interface ViolationDto {
  employeeId: string;
  /** Day on which the violation occurred, YYYY-MM-DD. */
  date: string;
  kind: ViolationKind;
  /** Core-time window, formatted as "HH:mm–HH:mm". */
  boundary: string;
  /** Length of the uncovered gap, in minutes. */
  deltaMinutes: number;
  windowLabel?: string;
}

export type AbsenceKind = 'Sickness' | 'Training' | 'Flextime';

export interface AbsenceDto {
  id: string;
  employeeId: string;
  kind: AbsenceKind;
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  certified: boolean;
  note: string | null;
  createdAt: string;
}

export interface CreateAbsencePayload {
  employeeId: string;
  kind?: AbsenceKind;
  from: string;
  to: string;
  certified?: boolean;
  note?: string | null;
}

export interface UpdateAbsencePayload {
  from?: string;
  to?: string;
  certified?: boolean;
  note?: string | null;
}

export interface CoreTimeWindowDto {
  id: string;
  label: string | null;
  start: string;
  end: string;
  weekdays: number;
}

export interface BreakRuleDto {
  afterMinutes: number;
  breakMinutes: number;
}

export interface ScheduledWorkdayDto {
  regularStart: string;
  regularEnd: string;
  breakRules: BreakRuleDto[];
}

export type ShiftPlanDto = components['schemas']['ShiftPlanDto'];
export type SaveShiftPlanDto = components['schemas']['SaveShiftPlanDto'];
export type ShiftRowError = {
  line: number;
  code:
    | 'header'
    | 'columns'
    | 'week'
    | 'employee'
    | 'schedule'
    | 'duplicate'
    | 'empty'
    | 'limit';
};
export interface WorkScheduleDto {
  id: string;
  name: string;
  description: string | null;
  frameStart: string;
  frameEnd: string;
  isDefault: boolean;
  workingDays: number;
  breakRules: BreakRuleDto[];
  terminalRules?: TerminalRulesDto | null;
  scheduledWorkday?: ScheduledWorkdayDto | null;
  coreTimes: CoreTimeWindowDto[];
  employeeCount: number;
  updatedAt: string;
}

export interface UpsertWorkSchedulePayload {
  name: string;
  description: string | null;
  frameStart: string;
  frameEnd: string;
  isDefault: boolean;
  workingDays: number;
  breakRules: BreakRuleDto[];
  terminalRules?: TerminalRulesDto | null;
  scheduledWorkday?: ScheduledWorkdayDto | null;
  coreTimes: Array<{
    label: string | null;
    start: string;
    end: string;
    weekdays: number;
  }>;
}

export interface CreateRequestPayload {
  targetTimeEntryId?: string | null;
  expectedTargetRevision?: number | null;
  /** Pending CorrectionPrompt this TimeAdjustment answers. */
  correctionPromptId?: string | null;
  employeeId: string;
  type: CreateRequestType;
  from: string;
  to: string;
  reason: string | null;
}

/** Generated contract for POST /api/requests/correction-prompts. */
export type CreateCorrectionPromptPayload =
  components['schemas']['CreateCorrectionPromptDto'];

export interface CreateVacationPayload {
  employeeId: string;
  from: string;
  to: string;
  substituteId: string | null;
  reason: string | null;
  halfDayStart?: boolean;
  halfDayEnd?: boolean;
}

export interface UpdateDraftRequestPayload extends Omit<
  CreateVacationPayload,
  'employeeId'
> {
  expectedUpdatedAt: string;
  targetTimeEntryId?: string | null;
  expectedTargetRevision?: number | null;
}

export interface UpsertLeaveAllowancePayload {
  baseDays: number;
  carryOverDays: number;
  carryOverExpiresOn: string | null;
  adjustmentDays: number;
  adjustmentReason: string | null;
}

export interface ClockInPayload {
  employeeId: string;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  projectId: string | null;
  serviceOrderId: string | null;
  activity: string | null;
}

export interface TerminalDto {
  id: string;
  name: string;
  displayText: string;
  locationLabel: string;
  logoUrl: string | null;
  timeZone: string;
  allowedAuthMethods?: TerminalAuthMethod[];
  authConfigVersion?: number;
  enforceGeofence: boolean;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number | null;
  maxAccuracyMeters: number | null;
  isActive: boolean;
  activitySelectionEnabled: boolean;
  isPaired: boolean;
  deviceCount: number;
  activatedAt: string | null;
  lastSeenAt: string | null;
  devices: Array<{
    id: string;
    name: string | null;
    createdAt: string;
    lastSeenAt: string | null;
    revokedAt: string | null;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertTerminalPayload {
  name: string;
  displayText: string;
  locationLabel: string;
  logoUrl: string | null;
  timeZone: string;
  allowedAuthMethods?: TerminalAuthMethod[];
  enforceGeofence: boolean;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number | null;
  maxAccuracyMeters: number | null;
  isActive: boolean;
  activitySelectionEnabled?: boolean;
}

export interface TerminalPairingDto {
  pairingCode: string;
  pairingUrl: string;
  expiresAt: string;
}

export interface TerminalSupportPromptDto {
  shownAt: string | null;
}

export type TerminalBookingAction =
  components['schemas']['BookTerminalDto']['action'];
export type TerminalPauseAction = Extract<
  TerminalBookingAction,
  'pause-start' | 'pause-end'
>;
export type TerminalRulesDto = components['schemas']['TerminalRulesDto'];
export type TerminalCaptureDto = components['schemas']['TerminalCaptureDto'];
export type ReviewTerminalCapturePayload =
  components['schemas']['ReviewTerminalCaptureDto'];
export type TerminalAuthMethod = 'QR' | 'PIN';

export interface TerminalPinStatus {
  method: 'PIN';
  isConfigured: boolean;
  enabled: boolean;
  lockedUntil: string | null;
  updatedAt: string | null;
}

export interface TerminalAuditEvent {
  id: string;
  sequence: string;
  occurredAt: string;
  event: string;
  result: string;
  method: TerminalAuthMethod | null;
  action: TerminalBookingAction | null;
  employeeId: string | null;
  actorId: string | null;
  terminalId: string | null;
  deviceId: string | null;
  terminalName: string | null;
  locationLabel: string | null;
  timeEntryId: string | null;
}

export interface TerminalAuditPage {
  items: TerminalAuditEvent[];
  nextCursor: string | null;
}

export interface TerminalBookingPayload {
  qrPayload: string;
  action: TerminalBookingAction;
  pauseEntryId?: string;
  pauseRevision?: number;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  positionTimestamp?: string;
}

export interface TerminalBookingResultDto {
  action: TerminalBookingAction;
  entry: TimeEntryDto;
  distanceMeters: number | null;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface EmployeeProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: EmployeeRole;
  themePreference: ThemePreference;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
  employee: EmployeeProfile;
  /** True when the installation local calendar day matches the account birthday. */
  showBirthdayGreeting?: boolean;
  passwordResetRecommended?: boolean;
}

export interface RefreshResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface LogoutPayload {
  refreshToken: string;
}

export const TOKEN_STORAGE_KEY = 'openclockwork.accessToken';
export const REFRESH_STORAGE_KEY = 'openclockwork.refreshToken';
export const AUTH_SESSION_EXPIRED_EVENT = 'openclockwork:auth-session-expired';

function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readToken(): string | null {
  return readAccess(TOKEN_STORAGE_KEY);
}

function readRefreshToken(): string | null {
  return safeLocalStorage()?.getItem(REFRESH_STORAGE_KEY) ?? null;
}

function notifySessionExpired(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(AUTH_SESSION_EXPIRED_EVENT));
  }
}

function storeTokens(access: string | null, refresh: string | null): void {
  const ls = safeLocalStorage();
  if (!ls) return;
  if (access) ls.setItem(TOKEN_STORAGE_KEY, access);
  else ls.removeItem(TOKEN_STORAGE_KEY);
  if (refresh) ls.setItem(REFRESH_STORAGE_KEY, refresh);
  else ls.removeItem(REFRESH_STORAGE_KEY);

  // `storage` events are only delivered to *other* documents. Notify the
  // current React tree as well when a failed refresh invalidates this tab's
  // session, otherwise the cached profile could keep showing an authenticated
  // shell that can only produce 401 responses.
  if (!access && !refresh) notifySessionExpired();
}

/**
 * Coalesce concurrent refreshes: every 401 that lands while a refresh is
 * already in flight reuses the same promise instead of firing a parallel
 * /auth/refresh.
 */
let refreshInFlight: Promise<string | null> | null = null;
const AUTH_REFRESH_LOCK_NAME = 'openclockwork:refresh-token';

interface TokenIdentity {
  sub: string;
  sid: string;
}

/** Decode only enough unverified JWT payload to correlate browser storage.
 * Authorization still relies exclusively on server-side signature checks. */
function tokenIdentity(token: string): TokenIdentity | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(
      atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')),
    ) as { sub?: unknown; sid?: unknown };
    return typeof decoded.sub === 'string' && typeof decoded.sid === 'string'
      ? { sub: decoded.sub, sid: decoded.sid }
      : null;
  } catch {
    return null;
  }
}

function sameSessionFamily(...tokens: string[]): boolean {
  const identities = tokens.map(tokenIdentity);
  const first = identities[0];
  return Boolean(
    first &&
    identities.every(
      (identity) => identity?.sub === first.sub && identity.sid === first.sid,
    ),
  );
}

async function refreshAfterLock(
  expectedRefreshToken: string,
): Promise<string | null> {
  const refreshToken = readRefreshToken();
  if (!refreshToken) {
    notifySessionExpired();
    return null;
  }
  // Another tab may have completed rotation while this tab waited for the
  // origin-wide Web Lock. Reuse its new access token instead of replaying the
  // now-consumed refresh token.
  if (refreshToken !== expectedRefreshToken) {
    const accessToken = readToken();
    if (
      accessToken &&
      sameSessionFamily(expectedRefreshToken, refreshToken, accessToken)
    ) {
      return accessToken;
    }
    // Storage may instead contain a logout followed by a different user's
    // login. Do not retry the old request under that new identity, and do not
    // clear the unrelated session.
    return null;
  }
  try {
    const res = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) {
      // Refresh itself failed — clear the slate so the user is forced to log in.
      storeTokens(null, null);
      return null;
    }
    const body = (await res.json()) as RefreshResponse;
    storeTokens(body.accessToken, body.refreshToken);
    return body.accessToken;
  } catch {
    storeTokens(null, null);
    return null;
  }
}

async function tryRefreshOnce(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  const expectedRefreshToken = readRefreshToken();
  if (!expectedRefreshToken) {
    notifySessionExpired();
    return null;
  }
  refreshInFlight = (async () => {
    try {
      const locks =
        typeof navigator !== 'undefined' ? navigator.locks : undefined;
      if (locks) {
        return await locks.request(AUTH_REFRESH_LOCK_NAME, () =>
          refreshAfterLock(expectedRefreshToken),
        );
      }
      // Older browsers retain the existing per-tab coalescing. The server's
      // single-use rotation remains authoritative if two such tabs race.
      return await refreshAfterLock(expectedRefreshToken);
    } catch {
      // A present-but-unusable LockManager must not make offline recovery
      // worse; fall back to the same guarded refresh path.
      return refreshAfterLock(expectedRefreshToken);
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(
    status: number,
    message: string,
    code?: string,
    readonly rows?: ShiftRowError[],
    readonly serverDetail?: string,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = 'ApiError';
  }
}

async function attempt(
  path: string,
  init: RequestInit | undefined,
  token: string | null,
): Promise<Response> {
  const isFormData =
    typeof FormData !== 'undefined' && init?.body instanceof FormData;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    // FormData sets its own multipart boundary — don't fight it.
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    return await fetch(`${baseUrl}${path}`, { ...init, headers });
  } catch (error) {
    if (error instanceof TypeError)
      throw new ApiError(0, responseMessage(0, ''), 'NETWORK_ERROR');
    throw error;
  }
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const original = readToken();
  let response = await attempt(path, init, original);

  // 401 → try to refresh once, then retry the original request.
  // /auth/refresh and /auth/login are excluded — they can't refresh themselves.
  if (
    response.status === 401 &&
    !path.startsWith('/api/auth/refresh') &&
    !path.startsWith('/api/auth/login')
  ) {
    const fresh = securityProfile.protectedBrowser
      ? await refreshBrowser(original)
      : await tryRefreshOnce();
    if (fresh) response = await attempt(path, init, fresh);
  }

  if (!sameBrowserSession(original)) throw new ApiError(401, 'Session changed');
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    let code: string | undefined;
    let rows: ShiftRowError[] | undefined;
    try {
      const body = (await response.json()) as {
        code?: string;
        message?: string | string[];
        errors?: ShiftRowError[];
        error?: string;
      };
      code = body.code;
      if (code === 'SHIFT_ROWS' && Array.isArray(body.errors))
        rows = body.errors;
      if (Array.isArray(body?.message)) message = body.message.join('; ');
      else if (typeof body?.message === 'string') message = body.message;
      else if (body?.error) message = body.error;
    } catch {
      // body not JSON
    }
    throw new ApiError(
      response.status,
      responseMessage(response.status, message, code),
      code,
      rows,
      message,
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function downloadAuthenticated(
  path: string,
  fileName: string,
): Promise<void> {
  const fetchOnce = (token: string | null) =>
    fetch(`${baseUrl}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  const original = readToken();
  let response = await fetchOnce(original);
  if (response.status === 401) {
    const fresh = securityProfile.protectedBrowser
      ? await refreshBrowser(original)
      : await tryRefreshOnce();
    if (fresh) response = await fetchOnce(fresh);
  }
  if (!response.ok)
    throw new ApiError(response.status, `Download failed (${response.status})`);
  const blob = await response.blob();
  if (!sameBrowserSession(original)) throw new ApiError(401, 'Session changed');
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const api = {
  teamCockpit: () => request<TeamCockpitDto>('/api/team-cockpit'),
  setTimeApproval: (hrDirect: boolean) =>
    request<{ hrDirect: boolean }>('/api/team-cockpit/time-approval', {
      method: 'PUT',
      body: JSON.stringify({ hrDirect }),
    }),
  setTrackingStart: (date: string | null) =>
    request<{ date: string | null }>('/api/team-cockpit/tracking-start', {
      method: 'PUT',
      body: JSON.stringify({ date }),
    }),
  teamCockpitApprovalRequests: () =>
    request<RequestDto[]>('/api/team-cockpit/approval-requests'),
  teamCockpitHistory: (
    employeeId: string,
    params: { from: string; to: string; limit?: number; cursor?: string },
  ) => {
    const query = new URLSearchParams({
      from: params.from,
      to: params.to,
      limit: String(params.limit ?? 200),
    });
    if (params.cursor) query.set('cursor', params.cursor);
    return request<CockpitHistoryDto>(
      `/api/team-cockpit/employees/${encodeURIComponent(employeeId)}/history?${query}`,
    );
  },
  teamCockpitBookingTargets: (employeeId: string) =>
    request<BookableProjectDto[]>(
      `/api/team-cockpit/employees/${encodeURIComponent(employeeId)}/booking-targets`,
    ),
  teamCockpitClockIn: (employeeId: string, payload: ProxyClockInPayload) =>
    request<TimeEntryDto>(
      `/api/team-cockpit/employees/${encodeURIComponent(employeeId)}/clock-in`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  teamCockpitManual: (
    employeeId: string,
    payload: ProxyManualTimeEntryPayload,
  ) =>
    request<TimeEntryDto>(
      `/api/team-cockpit/employees/${encodeURIComponent(employeeId)}/manual`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  teamCockpitRecordAbsence: (
    employeeId: string,
    payload: ProxyAbsencePayload,
  ) =>
    request<AbsenceDto>(
      `/api/team-cockpit/employees/${encodeURIComponent(employeeId)}/absences`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  teamCockpitRequestAbsence: (
    employeeId: string,
    payload: ProxyRequestPayload,
  ) =>
    request<RequestDto>(
      `/api/team-cockpit/employees/${encodeURIComponent(employeeId)}/requests`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  health: () => request<HealthResponse>('/api/health'),
  login: (payload: LoginPayload) =>
    request<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: (payload: LogoutPayload) =>
    request<void>('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  me: () => request<EmployeeProfile>('/api/auth/me'),
  updatePreferences: (themePreference: ThemePreference) =>
    request<EmployeeProfile>('/api/auth/me/preferences', {
      method: 'PATCH',
      body: JSON.stringify({ themePreference }),
    }),
  employees: (includeInactive = false) =>
    request<EmployeeDto[]>(
      `/api/employees${includeInactive ? '?includeInactive=true' : ''}`,
    ),
  employee: (id: string) =>
    request<EmployeeDetailDto>(`/api/employees/${encodeURIComponent(id)}`),
  employeeDirectory: () =>
    request<EmployeeDirectoryDto[]>('/api/employees/directory'),
  createEmployee: (payload: CreateEmployeePayload) =>
    request<EmployeeDto>('/api/employees', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateEmployee: (id: string, payload: UpdateEmployeePayload) =>
    request<EmployeeDto>(`/api/employees/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  contractPeriods: (employeeId: string) =>
    request<ContractPeriodDto[]>(
      `/api/employees/${employeeId}/contract-periods`,
    ),
  createContractPeriod: (
    employeeId: string,
    payload: CreateContractPeriodPayload,
  ) =>
    request<ContractPeriodDto>(
      `/api/employees/${employeeId}/contract-periods`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  changeEmployeeLogin: (
    id: string,
    credentials: { email: string; password: string } | null,
  ) =>
    request<EmployeeDto>(
      '/api/employees/' + encodeURIComponent(id) + '/login',
      credentials
        ? { method: 'PUT', body: JSON.stringify(credentials) }
        : { method: 'DELETE' },
    ),
  setEmployeePassword: (id: string, password: string) =>
    request<void>(`/api/employees/${id}/password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  deactivateEmployee: (id: string) =>
    request<EmployeeDto>(`/api/employees/${id}`, { method: 'DELETE' }),
  reactivateEmployee: (id: string) =>
    request<EmployeeDto>(`/api/employees/${id}/reactivate`, { method: 'POST' }),
  account: (employeeId: string) =>
    request<AccountDto>(`/api/accounts/${employeeId}`),
  timeEntry: (id: string) =>
    request<TimeEntryDto>('/api/timeentries/' + encodeURIComponent(id)),
  timeEntries: (employeeId: string, from?: string, to?: string) => {
    const params = new URLSearchParams({ employeeId });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    return request<TimeEntryDto[]>(`/api/timeentries?${params.toString()}`);
  },
  timeEntryApprovals: (scope: 'own' | 'review' = 'review') =>
    request<TimeEntryApprovalDto[]>(
      `/api/timeentries/approvals?scope=${scope}`,
    ),
  voidApprovedTeamEntry: (
    id: string,
    payload: components['schemas']['HrVoidTimeEntryDto'],
  ) =>
    request<TimeEntryDto>(`/api/timeentries/${id}/hr-void`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  decideTimeEntryApproval: (id: string, payload: TimeEntryApprovalDecision) =>
    request<TimeEntryApprovalDto>(`/api/timeentries/${id}/approval`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  timeEntryApprovalHistory: (id: string) =>
    request<TimeEntryApprovalEventDto[]>(
      `/api/timeentries/${id}/approval-history`,
    ),
  clockIn: (payload: ClockInPayload) =>
    request<TimeEntryDto>('/api/timeentries/clock-in', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  clockOut: (id: string, revision?: number) =>
    request<TimeEntryDto>('/api/timeentries/clock-out', {
      method: 'POST',
      body: JSON.stringify({ id, revision }),
    }),
  switchTimeEntryProject: (
    id: string,
    payload: Pick<
      ClockInPayload,
      'projectId' | 'serviceOrderId' | 'activity'
    > & {
      revision: number;
    },
  ) =>
    request<SplitTimeEntryResult>(`/api/timeentries/${id}/switch-project`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  reviewTerminalCapture: (id: string, payload: ReviewTerminalCapturePayload) =>
    request<TimeEntryDto>(`/api/timeentries/${id}/terminal-review`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  dailyBlockOption: () =>
    request<DailyBlockOptionDto>('/api/timeentries/daily-block/option'),
  createDailyBlock: (payload: CreateDailyBlockPayload) =>
    request<TimeEntryDto>('/api/timeentries/daily-block', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  timeEntryActivityOptions: (id: string, projectId: string) =>
    request<TimeEntryActivityOptionDto[]>(
      `/api/timeentries/${id}/activity-options?${new URLSearchParams({ projectId })}`,
    ),
  updateTimeEntry: (id: string, payload: UpdateTimeEntryPayload) =>
    request<TimeEntryDto>(`/api/timeentries/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  splitTimeEntry: (id: string, payload: SplitTimeEntryPayload) =>
    request<SplitTimeEntryResult>(`/api/timeentries/${id}/split`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  bookProjectRange: (payload: BookProjectRangePayload) =>
    request<BookProjectRangeResult>('/api/timeentries/book-project', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  projectReport: (id: string, from?: string, to?: string) => {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const qs = params.toString();
    return request<ProjectReportDto>(
      `/api/projects/${id}/report${qs ? `?${qs}` : ''}`,
    );
  },
  workingTimeReport: (
    from: string,
    to: string,
    employeeId?: string,
    includeLocations = false,
    employeeIds?: string[],
  ) => {
    const params = new URLSearchParams({ from, to });
    if (employeeId) params.set('employeeId', employeeId);
    if (!employeeId) {
      employeeIds?.forEach((id) => params.append('employeeIds', id));
    }
    if (includeLocations) params.set('includeLocations', 'true');
    return request<WorkingTimeReportDto>(
      `/api/reports/working-times?${params.toString()}`,
    );
  },
  workingTimeReportEmployees: () =>
    request<WorkingTimeReportEmployeeDto[]>(
      '/api/reports/working-times/employees',
    ),
  projects: (includeInactive = false) =>
    request<ProjectDto[]>(
      `/api/projects${includeInactive ? '?includeInactive=true' : ''}`,
    ),
  bookableProjects: (employeeId: string) =>
    request<BookableProjectDto[]>(
      `/api/projects/bookable?employeeId=${employeeId}`,
    ),
  projectAssignments: () =>
    request<ProjectAssignmentDto[]>('/api/projects/assignments'),
  createProject: (payload: UpsertProjectPayload) =>
    request<ProjectDto>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateProject: (id: string, payload: UpsertProjectPayload) =>
    request<ProjectDto>(`/api/projects/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteProject: (id: string) =>
    request<void>(`/api/projects/${id}`, { method: 'DELETE' }),
  quantitySettings: () =>
    request<QuantitySettingsDto>('/api/projects/quantity-settings'),
  setQuantitySettings: (enabled: boolean) =>
    request<QuantitySettingsDto>('/api/projects/quantity-settings', {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    }),
  projectActivities: (projectId: string) =>
    request<ActivityDto[]>(`/api/projects/${projectId}/activities`),
  createActivity: (projectId: string, payload: UpsertActivityPayload) =>
    request<ActivityDto>(`/api/projects/${projectId}/activities`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateActivity: (
    projectId: string,
    activityId: string,
    payload: UpsertActivityPayload,
  ) =>
    request<ActivityDto>(
      `/api/projects/${projectId}/activities/${activityId}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),
  deleteActivity: (projectId: string, activityId: string) =>
    request<void>(`/api/projects/${projectId}/activities/${activityId}`, {
      method: 'DELETE',
    }),
  createServiceOrder: (projectId: string, payload: UpsertServiceOrderPayload) =>
    request<ServiceOrderDto>(`/api/projects/${projectId}/service-orders`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateServiceOrder: (
    projectId: string,
    orderId: string,
    payload: UpsertServiceOrderPayload,
  ) =>
    request<ServiceOrderDto>(
      `/api/projects/${projectId}/service-orders/${orderId}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    ),
  deleteServiceOrder: (projectId: string, orderId: string) =>
    request<void>(`/api/projects/${projectId}/service-orders/${orderId}`, {
      method: 'DELETE',
    }),
  assignProject: (projectId: string, employeeId: string) =>
    request<void>(`/api/projects/${projectId}/assignments/${employeeId}`, {
      method: 'PUT',
    }),
  unassignProject: (projectId: string, employeeId: string) =>
    request<void>(`/api/projects/${projectId}/assignments/${employeeId}`, {
      method: 'DELETE',
    }),
  listRequests: (
    filters: {
      employeeId?: string;
      status?: RequestStatus;
      workflowState?: WorkflowState;
      approverId?: string;
      currentApproverId?: string;
      substituteId?: string;
    } = {},
  ) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters))
      if (v) params.set(k, String(v));
    const qs = params.toString();
    return request<RequestDto[]>(`/api/requests${qs ? `?${qs}` : ''}`);
  },
  searchVacations: (filters: {
    employeeId: string;
    from: string;
    to: string;
    cursor?: string;
  }) => {
    const params = new URLSearchParams({
      employeeId: filters.employeeId,
      from: filters.from,
      to: filters.to,
    });
    if (filters.cursor) params.set('cursor', filters.cursor);
    return request<{ items: RequestDto[]; nextCursor: string | null }>(
      `/api/requests/vacation-search?${params}`,
    );
  },
  timeAdjustmentTargets: () =>
    request<TimeAdjustmentTargetDto[]>('/api/requests/time-adjustment-targets'),
  requestTimeEntryAudit: (id: string) =>
    request<TimeEntryAuditDto[]>(`/api/requests/${id}/time-entry-audit`),
  getRequest: (id: string) => request<RequestDto>(`/api/requests/${id}`),
  getRequestEvents: (id: string) =>
    request<RequestEventDto[]>(`/api/requests/${id}/events`),
  createRequest: (payload: CreateRequestPayload) =>
    request<RequestDto>('/api/requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createVacationRequest: (payload: CreateVacationPayload) =>
    request<RequestDto>('/api/requests/vacation', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createCorrectionPrompt: (payload: CreateCorrectionPromptPayload) =>
    request<RequestDto>('/api/requests/correction-prompts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDraftRequest: (id: string, payload: UpdateDraftRequestPayload) =>
    request<RequestDto>(`/api/requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  resubmitRequest: (id: string, payload: UpdateDraftRequestPayload) =>
    request<RequestDto>(`/api/requests/${id}/resubmit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  approveRequest: (id: string, actorId: string, note?: string) =>
    request<RequestDto>(`/api/requests/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ actorId, note: note ?? null }),
    }),
  rejectRequest: (id: string, actorId: string, note?: string) =>
    request<RequestDto>(`/api/requests/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ actorId, note: note ?? null }),
    }),
  managerApprove: (
    id: string,
    actorId: string,
    note?: string,
    requiresHrConfirmation = false,
    expectedUpdatedAt?: string,
    durationConfirmation?: string,
  ) =>
    request<RequestDto>(`/api/requests/${id}/manager-approve`, {
      method: 'POST',
      body: JSON.stringify({
        actorId,
        note: note ?? null,
        requiresHrConfirmation,
        expectedUpdatedAt,
        durationConfirmation,
      }),
    }),
  managerReject: (
    id: string,
    actorId: string,
    note?: string,
    expectedUpdatedAt?: string,
  ) =>
    request<RequestDto>(`/api/requests/${id}/manager-reject`, {
      method: 'POST',
      body: JSON.stringify({ actorId, note: note ?? null, expectedUpdatedAt }),
    }),
  hrConfirm: (
    id: string,
    actorId: string,
    note?: string,
    expectedUpdatedAt?: string,
    durationConfirmation?: string,
  ) =>
    request<RequestDto>(`/api/requests/${id}/hr-confirm`, {
      method: 'POST',
      body: JSON.stringify({
        actorId,
        note: note ?? null,
        expectedUpdatedAt,
        durationConfirmation,
      }),
    }),
  hrReject: (
    id: string,
    actorId: string,
    note: string,
    expectedUpdatedAt?: string,
  ) =>
    request<RequestDto>(`/api/requests/${id}/hr-reject`, {
      method: 'POST',
      body: JSON.stringify({ actorId, note, expectedUpdatedAt }),
    }),
  substituteAccept: (id: string, actorId: string, note?: string) =>
    request<RequestDto>(`/api/requests/${id}/substitute/accept`, {
      method: 'POST',
      body: JSON.stringify({ actorId, note: note ?? null }),
    }),
  substituteDecline: (id: string, actorId: string, note: string) =>
    request<RequestDto>(`/api/requests/${id}/substitute/decline`, {
      method: 'POST',
      body: JSON.stringify({ actorId, note }),
    }),
  returnRequest: (
    id: string,
    actorId: string,
    note: string,
    expectedUpdatedAt?: string,
  ) =>
    request<RequestDto>(`/api/requests/${id}/return`, {
      method: 'POST',
      body: JSON.stringify({ actorId, note, expectedUpdatedAt }),
    }),
  cancelRequest: (
    id: string,
    actorId: string,
    note?: string,
    expectedUpdatedAt?: string,
  ) =>
    request<RequestDto>(`/api/requests/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ actorId, note: note ?? null, expectedUpdatedAt }),
    }),
  bulkApproveRequests: (
    actorId: string,
    ids: string[],
    note?: string,
    requiresHrConfirmation = false,
  ) =>
    request<BulkResult[]>('/api/requests/bulk-approve', {
      method: 'POST',
      body: JSON.stringify({
        actorId,
        ids,
        note: note ?? null,
        requiresHrConfirmation,
      }),
    }),
  bulkRejectRequests: (actorId: string, ids: string[], note: string) =>
    request<BulkResult[]>('/api/requests/bulk-reject', {
      method: 'POST',
      body: JSON.stringify({ actorId, ids, note }),
    }),
  vacationBalance: (employeeId: string, year?: number) => {
    const qs = year ? `?year=${year}` : '';
    return request<VacationBalanceDto>(
      `/api/accounts/${employeeId}/vacation${qs}`,
    );
  },
  leaveAllowances: (employeeId: string) =>
    request<LeaveAllowanceDto[]>(
      `/api/employees/${employeeId}/leave-allowances`,
    ),
  upsertLeaveAllowance: (
    employeeId: string,
    year: number,
    payload: UpsertLeaveAllowancePayload,
  ) =>
    request<LeaveAllowanceDto>(
      `/api/employees/${employeeId}/leave-allowances/${year}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    ),
  violations: (employeeId: string, from?: string, to?: string) => {
    const params = new URLSearchParams({ employeeId });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    return request<ViolationDto[]>(`/api/violations?${params.toString()}`);
  },
  absences: (
    filters: { employeeId?: string; from?: string; to?: string } = {},
  ) => {
    const params = new URLSearchParams();
    if (filters.employeeId) params.set('employeeId', filters.employeeId);
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    const qs = params.toString();
    return request<AbsenceDto[]>(`/api/absences${qs ? `?${qs}` : ''}`);
  },
  createAbsence: (payload: CreateAbsencePayload) =>
    request<AbsenceDto>('/api/absences', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAbsence: (id: string, payload: UpdateAbsencePayload) =>
    request<AbsenceDto>(`/api/absences/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteAbsence: (id: string) =>
    request<void>(`/api/absences/${id}`, { method: 'DELETE' }),
  shiftPlan: (week: string) =>
    request<ShiftPlanDto>('/api/shift-plans/' + week),
  saveShiftPlan: (week: string, data: SaveShiftPlanDto) =>
    request<ShiftPlanDto>('/api/shift-plans/' + week, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  confirmShiftPlan: (
    week: string,
    action: 'activate' | 'revoke',
    revision: number,
  ) =>
    request<ShiftPlanDto>('/api/shift-plans/' + week + '/' + action, {
      method: 'PUT',
      body: JSON.stringify({ revision, confirmed: true }),
    }),
  workSchedules: () => request<WorkScheduleDto[]>('/api/work-schedules'),
  workSchedule: (id: string) =>
    request<WorkScheduleDto>(`/api/work-schedules/${id}`),
  createWorkSchedule: (payload: UpsertWorkSchedulePayload) =>
    request<WorkScheduleDto>('/api/work-schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateWorkSchedule: (id: string, payload: UpsertWorkSchedulePayload) =>
    request<WorkScheduleDto>(`/api/work-schedules/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteWorkSchedule: (id: string) =>
    request<void>(`/api/work-schedules/${id}`, { method: 'DELETE' }),
  assignSchedule: (id: string, employeeId: string) =>
    request<void>(`/api/work-schedules/${id}/assign`, {
      method: 'POST',
      body: JSON.stringify({ employeeId }),
    }),
  bulkAssignSchedule: (
    id: string,
    timeModel: TimeModel,
    overrideExisting: boolean,
  ) =>
    request<{ scheduleId: string; assigned: number; skipped: number }>(
      `/api/work-schedules/${id}/bulk-assign`,
      {
        method: 'POST',
        body: JSON.stringify({ timeModel, overrideExisting }),
      },
    ),

  terminals: () => request<TerminalDto[]>('/api/terminals'),
  terminalCredentials: (employeeId: string, signal?: AbortSignal) =>
    request<TerminalPinStatus>(
      `/api/employees/${employeeId}/terminal-credentials`,
      { cache: 'no-store', signal },
    ),
  resetTerminalPin: (employeeId: string, signal?: AbortSignal) =>
    request<{ pin: string; credential: TerminalPinStatus }>(
      `/api/employees/${employeeId}/terminal-credentials/pin/reset`,
      { method: 'POST', cache: 'no-store', signal, body: '{}' },
    ),
  disableTerminalPin: (employeeId: string, signal?: AbortSignal) =>
    request<TerminalPinStatus>(
      `/api/employees/${employeeId}/terminal-credentials/pin`,
      { method: 'DELETE', cache: 'no-store', signal },
    ),
  unlockTerminalPin: (employeeId: string, signal?: AbortSignal) =>
    request<TerminalPinStatus>(
      `/api/employees/${employeeId}/terminal-credentials/pin/unlock`,
      { method: 'POST', cache: 'no-store', signal, body: '{}' },
    ),
  terminalAuditEvents: (
    filters: {
      terminalId?: string;
      method?: TerminalAuthMethod;
      cursor?: string;
    },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({ limit: '25' });
    for (const [key, value] of Object.entries(filters))
      if (value) params.set(key, value);
    return request<TerminalAuditPage>(`/api/terminals/audit-events?${params}`, {
      cache: 'no-store',
      signal,
    });
  },
  createTerminal: (payload: UpsertTerminalPayload) =>
    request<TerminalDto>('/api/terminals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTerminal: (id: string, payload: Partial<UpsertTerminalPayload>) =>
    request<TerminalDto>(`/api/terminals/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deactivateTerminal: (id: string) =>
    request<TerminalDto>(`/api/terminals/${id}`, { method: 'DELETE' }),
  deleteTerminalPermanently: (id: string) =>
    request<void>(`/api/terminals/${id}/permanent`, { method: 'DELETE' }),
  createTerminalPairing: (id: string) =>
    request<TerminalPairingDto>(`/api/terminals/${id}/pairing`, {
      method: 'POST',
    }),
  revokeTerminalDevice: (terminalId: string, deviceId: string) =>
    request<TerminalDto>(`/api/terminals/${terminalId}/devices/${deviceId}`, {
      method: 'DELETE',
    }),
  terminalSupportPrompt: () =>
    request<TerminalSupportPromptDto>('/api/terminals/support-prompt'),
  dismissTerminalSupportPrompt: () =>
    request<TerminalSupportPromptDto>('/api/terminals/support-prompt/dismiss', {
      method: 'POST',
    }),
  bookAtTerminal: (payload: TerminalBookingPayload) =>
    request<TerminalBookingResultDto>('/api/terminals/scan', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listAttachments: (requestId: string) =>
    request<AttachmentDto[]>(`/api/requests/${requestId}/attachments`),
  uploadAttachment: (requestId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file, file.name);
    return request<AttachmentDto>(`/api/requests/${requestId}/attachments`, {
      method: 'POST',
      body: fd,
    });
  },
  deleteAttachment: (attachmentId: string) =>
    request<void>(`/api/attachments/${attachmentId}`, { method: 'DELETE' }),
  /**
   * Downloads the attachment as a Blob and triggers a browser save dialog.
   * Returns nothing — the side effect is the save. Uses `request`'s auth
   * + refresh handling implicitly by going through a custom raw fetch path
   * because we need binary, not JSON.
   */
  downloadAttachment: async (
    attachmentId: string,
    fileName: string,
  ): Promise<void> => {
    const token = readToken();
    const fetchOnce = async (t: string | null) =>
      fetch(`${baseUrl}/api/attachments/${attachmentId}`, {
        headers: t ? { Authorization: `Bearer ${t}` } : undefined,
      });
    let res = await fetchOnce(token);
    if (res.status === 401) {
      const fresh = securityProfile.protectedBrowser
        ? await refreshBrowser(token)
        : await tryRefreshOnce();
      if (fresh) res = await fetchOnce(fresh);
    }
    if (!res.ok)
      throw new ApiError(res.status, `Download failed (${res.status})`);
    const blob = await res.blob();
    if (!sameBrowserSession(token)) throw new ApiError(401, 'Session changed');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};

export async function fetchHealth(): Promise<HealthResponse> {
  return api.health();
}
