import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  api,
  ApiError,
  type BookableProjectDto,
  type ClockInPayload,
  type DailyBlockOptionDto,
  type EmployeeDto,
  type TimeEntryDto,
  type UpdateTimeEntryPayload,
} from '../api/client';
import { useCurrentUser } from '../app/auth';
import { useOnline } from '../app/use-online';
import { useI18n } from '../app/i18n';
import { TerminalCaptureDetails } from '../components/timeentries/TerminalCaptureDetails';
import {
  refreshTimeEntryApprovals,
  TimeEntryApprovals,
} from '../components/timeentries/TimeEntryApprovals';

function captureGps(): Promise<{
  latitude: number;
  longitude: number;
  accuracy: number;
} | null> {
  if (!('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 5000, maximumAge: 60_000 },
    );
  });
}

const DAILY_BLOCK_ERROR_KEYS: Record<string, string> = {
  DAILY_BLOCK_INVALID_DATE_TIME: 'booking.dailyBlockErrorInvalidDateTime',
  DAILY_BLOCK_DISABLED: 'booking.dailyBlockErrorDisabled',
  DAILY_BLOCK_FUTURE_DATE: 'booking.dailyBlockErrorFutureDate',
  DAILY_BLOCK_BEFORE_EMPLOYMENT: 'booking.dailyBlockErrorBeforeEmployment',
  DAILY_BLOCK_NO_DAILY_TARGET: 'booking.dailyBlockErrorNoDailyTarget',
  DAILY_BLOCK_NON_WORKING_DAY: 'booking.dailyBlockErrorNonWorkingDay',
  DAILY_BLOCK_PUBLIC_HOLIDAY: 'booking.dailyBlockErrorPublicHoliday',
  DAILY_BLOCK_OUTSIDE_FRAME: 'booking.dailyBlockErrorOutsideFrame',
  DAILY_BLOCK_TIME_ENTRY_CONFLICT: 'booking.dailyBlockErrorTimeEntryConflict',
  DAILY_BLOCK_ABSENCE_CONFLICT: 'booking.dailyBlockErrorAbsenceConflict',
  DAILY_BLOCK_ALREADY_EXISTS: 'booking.dailyBlockErrorAlreadyExists',
};

const LEGACY_DAILY_BLOCK_ERROR_CODES: Record<string, string> = {
  'Selected day already contains a time entry':
    'DAILY_BLOCK_TIME_ENTRY_CONFLICT',
  'Selected day is covered by an absence or active request':
    'DAILY_BLOCK_ABSENCE_CONFLICT',
  'A daily block already exists for the selected day':
    'DAILY_BLOCK_ALREADY_EXISTS',
};

function isWebTimeBookingDisabled(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 403 &&
    error.code === 'WEB_TIME_BOOKING_DISABLED'
  );
}

function dailyBlockErrorKey(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const candidate = error as {
    code?: unknown;
    message?: unknown;
    serverDetail?: string;
  };
  const code =
    typeof candidate.code === 'string'
      ? candidate.code
      : typeof candidate.message === 'string'
        ? LEGACY_DAILY_BLOCK_ERROR_CODES[
            candidate.serverDetail ?? candidate.message
          ]
        : undefined;
  return code ? (DAILY_BLOCK_ERROR_KEYS[code] ?? null) : null;
}

function localDateInputValue(date = new Date()): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatDuration(minutes: number): string {
  const rounded = Math.round(minutes);
  return `${Math.floor(rounded / 60)}h ${String(rounded % 60).padStart(2, '0')}min`;
}

/** ISO timestamp → value for <input type="datetime-local"> in local time. */
function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function entryBadge(e: TimeEntryDto): string | null {
  if (!e.projectCode) return null;
  return e.serviceOrderNo
    ? `${e.projectCode} · ${e.serviceOrderNo}`
    : e.projectCode;
}

function currentBookingTarget(entry: TimeEntryDto): string {
  return [
    [entry.projectCode, entry.projectName].filter(Boolean).join(' · '),
    [entry.serviceOrderNo, entry.serviceOrderTitle].filter(Boolean).join(' · '),
  ]
    .filter(Boolean)
    .join(' / ');
}

/**
 * Shared project / service-order / activity selection. The service-order
 * select only appears when the chosen project has active orders — in that
 * case picking one is mandatory (mirrors the API rule).
 */
interface BookingTargetState {
  projectId: string;
  serviceOrderId: string;
  activity: string;
}

const EMPTY_TARGET: BookingTargetState = {
  projectId: '',
  serviceOrderId: '',
  activity: '',
};

function targetNeedsOrder(
  projects: BookableProjectDto[],
  target: BookingTargetState,
): boolean {
  const project = projects.find((p) => p.id === target.projectId);
  return !!project && project.serviceOrders.length > 0;
}

function switchProjects(projects: BookableProjectDto[], entry: TimeEntryDto) {
  return projects.filter(
    (project) =>
      project.id !== entry.projectId ||
      project.serviceOrders.some((order) => order.id !== entry.serviceOrderId),
  );
}

function targetIsValid(
  projects: BookableProjectDto[],
  target: BookingTargetState,
): boolean {
  return !targetNeedsOrder(projects, target) || target.serviceOrderId !== '';
}

function BookingTargetFields({
  idPrefix,
  projects,
  target,
  onChange,
  noProjectLabel,
  currentEntry,
}: {
  idPrefix: string;
  projects: BookableProjectDto[];
  target: BookingTargetState;
  onChange: (next: BookingTargetState) => void;
  noProjectLabel?: string;
  currentEntry?: TimeEntryDto;
}) {
  const { t } = useI18n();
  const resolvedNoProjectLabel = noProjectLabel ?? t('booking.noProject');
  const project = projects.find((p) => p.id === target.projectId);
  const needsOrder = !!project && project.serviceOrders.length > 0;
  const historicalProject =
    !project &&
    target.projectId !== '' &&
    target.projectId === currentEntry?.projectId;
  const historicalOrder =
    target.serviceOrderId !== '' &&
    target.serviceOrderId === currentEntry?.serviceOrderId &&
    !project?.serviceOrders.some((order) => order.id === target.serviceOrderId);
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-project`}>{t('common.project')}</Label>
        <select
          id={`${idPrefix}-project`}
          value={target.projectId}
          onChange={(e) =>
            onChange({
              projectId: e.target.value,
              serviceOrderId: '',
              activity: target.activity,
            })
          }
          className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
        >
          <option value="">{resolvedNoProjectLabel}</option>
          {historicalProject && (
            <option value={target.projectId} disabled>
              {currentEntry.projectName ??
                currentEntry.projectCode ??
                t('common.project')}
            </option>
          )}
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} · {p.name}
            </option>
          ))}
        </select>
      </div>
      {(needsOrder || historicalOrder) && (
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-order`}>
            {t(
              needsOrder &&
                !(
                  target.projectId === currentEntry?.projectId &&
                  !currentEntry.serviceOrderId
                )
                ? 'booking.serviceOrderRequired'
                : 'booking.serviceOrder',
            )}
          </Label>
          <select
            id={`${idPrefix}-order`}
            value={target.serviceOrderId}
            onChange={(e) =>
              onChange({ ...target, serviceOrderId: e.target.value })
            }
            className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">{t('booking.chooseOrder')}</option>
            {historicalOrder && (
              <option disabled value={target.serviceOrderId}>
                {currentEntry.serviceOrderTitle ??
                  currentEntry.serviceOrderNo ??
                  t('booking.serviceOrder')}
              </option>
            )}
            {project?.serviceOrders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.orderNo} · {o.title}
              </option>
            ))}
          </select>
        </div>
      )}
      {target.projectId !== '' && (
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-activity`}>
            {t('booking.activityForReport')}
          </Label>
          <Input
            id={`${idPrefix}-activity`}
            value={target.activity}
            maxLength={500}
            placeholder={t('booking.activityPlaceholder')}
            onChange={(e) => onChange({ ...target, activity: e.target.value })}
          />
        </div>
      )}
    </div>
  );
}

export function BookingPage() {
  const user = useCurrentUser();
  const { t, enumLabel, formatDate, formatDateTime } = useI18n();
  const employeeId = user.id;
  const qc = useQueryClient();
  const online = useOnline();
  const [useGps, setUseGps] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clockInTarget, setClockInTarget] =
    useState<BookingTargetState>(EMPTY_TARGET);
  const [editDialogEntry, setEditDialogEntry] = useState<TimeEntryDto | null>(
    null,
  );
  const [splitDialogEntry, setSplitDialogEntry] = useState<TimeEntryDto | null>(
    null,
  );
  const [switchDialogEntry, setSwitchDialogEntry] =
    useState<TimeEntryDto | null>(null);
  const [bookRangeOpen, setBookRangeOpen] = useState(false);
  const [dailyBlockOpen, setDailyBlockOpen] = useState(false);

  const employeeKey = ['employee', employeeId];
  const entriesKey = ['time-entries', employeeId];
  const dailyBlockKey = ['daily-block-option', employeeId];
  const year = new Date().getFullYear();
  const yearStart = new Date(year, 0, 1).toISOString();
  const entriesQuery = useQuery({
    queryKey: entriesKey,
    queryFn: () => api.timeEntries(employeeId),
  });
  const employeeQuery = useQuery({
    queryKey: employeeKey,
    queryFn: () => api.employee(employeeId),
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
  const webBookingAllowed = employeeQuery.data?.allowWebTimeBooking === true;
  const terminalOnly = employeeQuery.data?.allowWebTimeBooking === false;
  const dailyBlockOptionQuery = useQuery({
    queryKey: dailyBlockKey,
    queryFn: () => api.dailyBlockOption(),
    enabled: webBookingAllowed,
    staleTime: 0,
  });
  const violationsQuery = useQuery({
    queryKey: ['violations', employeeId, year],
    queryFn: () => api.violations(employeeId, yearStart),
  });
  const bookableQuery = useQuery({
    queryKey: ['bookable-projects', employeeId],
    queryFn: () => api.bookableProjects(employeeId),
  });
  const bookable = useMemo(
    () => bookableQuery.data ?? [],
    [bookableQuery.data],
  );
  const open = entriesQuery.data?.find((e) => !e.clockOut) ?? null;
  const clockInTargetValid = targetIsValid(bookable, clockInTarget);
  const canSwitchProject =
    open &&
    typeof open.revision === 'number' &&
    switchProjects(bookable, open).length > 0;

  useEffect(() => {
    if (terminalOnly) {
      setDailyBlockOpen(false);
      setSwitchDialogEntry(null);
    }
  }, [terminalOnly]);

  const showTerminalRequirement = () => {
    setError(null);
    qc.setQueryData<EmployeeDto>(employeeKey, (employee) =>
      employee ? { ...employee, allowWebTimeBooking: false } : employee,
    );
    void qc.invalidateQueries({ queryKey: employeeKey });
    void qc.invalidateQueries({ queryKey: dailyBlockKey });
  };

  const clockInMutation = useMutation<
    TimeEntryDto,
    Error,
    void,
    { previous?: TimeEntryDto[] }
  >({
    mutationFn: async () => {
      const gps = useGps ? await captureGps() : null;
      const project =
        bookable.find((p) => p.id === clockInTarget.projectId) ?? null;
      const payload: ClockInPayload = {
        employeeId,
        latitude: gps?.latitude ?? null,
        longitude: gps?.longitude ?? null,
        accuracyMeters: gps?.accuracy ?? null,
        projectId: project?.id ?? null,
        serviceOrderId: clockInTarget.serviceOrderId || null,
        activity: project ? clockInTarget.activity.trim() || null : null,
      };
      return api.clockIn(payload);
    },
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: entriesKey });
      const previous = qc.getQueryData<TimeEntryDto[]>(entriesKey);
      const project =
        bookable.find((p) => p.id === clockInTarget.projectId) ?? null;
      const order =
        project?.serviceOrders.find(
          (o) => o.id === clockInTarget.serviceOrderId,
        ) ?? null;
      const optimistic: TimeEntryDto = {
        id: `optimistic-${Date.now()}`,
        employeeId,
        clockIn: new Date().toISOString(),
        clockOut: null,
        source: 'web',
        status: 'Open',
        requiresApproval: false,
        latitude: null,
        longitude: null,
        accuracyMeters: null,
        terminalDistanceMeters: null,
        terminalRadiusMeters: null,
        terminalMaxAccuracyMeters: null,
        positionTimestamp: null,
        clockOutLatitude: null,
        clockOutLongitude: null,
        clockOutAccuracyMeters: null,
        clockOutTerminalDistanceMeters: null,
        clockOutTerminalRadiusMeters: null,
        clockOutTerminalMaxAccuracyMeters: null,
        clockOutPositionTimestamp: null,
        terminalId: null,
        clockOutTerminalId: null,
        clockInChallengeId: null,
        clockOutChallengeId: null,
        projectId: project?.id ?? null,
        projectCode: project?.code ?? null,
        projectName: project?.name ?? null,
        serviceOrderId: order?.id ?? null,
        serviceOrderNo: order?.orderNo ?? null,
        serviceOrderTitle: order?.title ?? null,
        activity: project ? clockInTarget.activity.trim() || null : null,
        activityId: null,
        catalogActivityName: null,
        summary: null,
      };
      qc.setQueryData<TimeEntryDto[]>(entriesKey, (old) => [
        optimistic,
        ...(old ?? []),
      ]);
      return { previous };
    },
    onError: (e, _v, context) => {
      if (context) qc.setQueryData(entriesKey, context.previous ?? []);
      if (isWebTimeBookingDisabled(e)) showTerminalRequirement();
      else setError(e instanceof Error ? e.message : t('booking.failed'));
    },
    onSettled: () => refreshTimeEntryApprovals(qc),
  });

  const clockOutMutation = useMutation<
    TimeEntryDto,
    Error,
    TimeEntryDto,
    { previous?: TimeEntryDto[] }
  >({
    mutationFn: (entry) => api.clockOut(entry.id, entry.revision),
    onMutate: async (entry) => {
      await qc.cancelQueries({ queryKey: entriesKey });
      const previous = qc.getQueryData<TimeEntryDto[]>(entriesKey);
      const now = new Date().toISOString();
      qc.setQueryData<TimeEntryDto[]>(entriesKey, (old) =>
        (old ?? []).map((e) =>
          e.id === entry.id ? { ...e, clockOut: now } : e,
        ),
      );
      return { previous };
    },
    onError: (e, _v, context) => {
      if (context) qc.setQueryData(entriesKey, context.previous ?? []);
      if (isWebTimeBookingDisabled(e)) showTerminalRequirement();
      else
        setError(e instanceof Error ? e.message : t('booking.clockOutFailed'));
    },
    onSettled: () => refreshTimeEntryApprovals(qc),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">
          {t('booking.title')}
        </h1>
        {webBookingAllowed && (
          <p className="text-sm text-muted-foreground">
            {t('booking.description')}
          </p>
        )}
      </div>

      {!online && (
        <Alert variant="destructive">
          <AlertTitle>{t('common.offline')}</AlertTitle>
          <AlertDescription>{t('booking.offlineDescription')}</AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>
            {open ? t('booking.clockedIn') : t('booking.notClockedIn')}
          </CardTitle>
          {(open || webBookingAllowed) && (
            <CardDescription>
              {open ? (
                <>
                  {t('booking.since', { date: formatDateTime(open.clockIn) })}
                  <span className="mt-1 block font-medium text-foreground [overflow-wrap:anywhere]">
                    {t('booking.currentProject', {
                      project:
                        currentBookingTarget(open) || t('booking.noProject'),
                    })}
                  </span>
                  {(open.catalogActivityName || open.activity) && (
                    <span className="mt-1 block [overflow-wrap:anywhere]">
                      {t('booking.currentActivity', {
                        activity:
                          open.catalogActivityName || open.activity || '',
                      })}
                    </span>
                  )}
                </>
              ) : (
                t('booking.startHint')
              )}
            </CardDescription>
          )}
        </CardHeader>
        {terminalOnly && (
          <CardContent>
            <Alert>
              <AlertTitle>{t('booking.terminalOnlyTitle')}</AlertTitle>
              <AlertDescription>
                <p>{t('booking.terminalOnlyDescription')}</p>
                <Button asChild variant="outline" size="sm" className="mt-2">
                  <Link to="/terminal">{t('nav.terminalScan')}</Link>
                </Button>
              </AlertDescription>
            </Alert>
          </CardContent>
        )}
        <CardContent className="space-y-4" hidden={terminalOnly}>
          {online && !webBookingAllowed && employeeQuery.isError && (
            <Alert variant="destructive">
              <AlertDescription>
                {t('booking.policyLoadFailed')}
              </AlertDescription>
            </Alert>
          )}
          <div className="flex items-center gap-3">
            <input
              id="use-gps"
              type="checkbox"
              className="h-4 w-4"
              checked={useGps}
              onChange={(e) => setUseGps(e.target.checked)}
            />
            <Label htmlFor="use-gps" className="text-sm">
              {t('booking.sendLocation')}
            </Label>
          </div>
          {bookable.length > 0 && !open && (
            <div className="max-w-md">
              <BookingTargetFields
                idPrefix="clock-in"
                projects={bookable}
                target={clockInTarget}
                onChange={setClockInTarget}
              />
              {!clockInTargetValid && (
                <p className="mt-1 text-xs text-destructive">
                  {t('booking.orderRequired')}
                </p>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <Button
              size="lg"
              disabled={
                !webBookingAllowed ||
                !!open ||
                clockInMutation.isPending ||
                !online ||
                !clockInTargetValid
              }
              onClick={() => {
                setError(null);
                clockInMutation.mutate();
              }}
            >
              {clockInMutation.isPending
                ? t('common.saving')
                : t('booking.clockIn')}
            </Button>
            <Button
              size="lg"
              variant="secondary"
              disabled={
                !webBookingAllowed ||
                !open ||
                clockInMutation.isPending ||
                clockOutMutation.isPending ||
                !!switchDialogEntry ||
                !online
              }
              onClick={() => {
                setError(null);
                if (open) clockOutMutation.mutate(open);
              }}
            >
              {clockOutMutation.isPending
                ? t('common.saving')
                : t('booking.clockOut')}
            </Button>
            {webBookingAllowed && canSwitchProject && (
              <Button
                size="lg"
                variant="outline"
                disabled={
                  !online ||
                  clockInMutation.isPending ||
                  clockOutMutation.isPending
                }
                onClick={() => setSwitchDialogEntry(open)}
              >
                {t('booking.switchProject')}
              </Button>
            )}
          </div>
          {webBookingAllowed && dailyBlockOptionQuery.data?.enabled && (
            <div className="border-t pt-4">
              <p className="mb-3 text-sm text-muted-foreground">
                {t('booking.dailyBlockHint', {
                  net: formatDuration(
                    dailyBlockOptionQuery.data.dailyNetMinutes,
                  ),
                })}
              </p>
              <Button
                variant="outline"
                disabled={
                  !!open ||
                  !online ||
                  dailyBlockOptionQuery.data.dailyNetMinutes <= 0
                }
                onClick={() => setDailyBlockOpen(true)}
              >
                {t('booking.dailyBlockAction')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            {t('booking.violations', {
              count: violationsQuery.data?.length ?? 0,
            })}
          </CardTitle>
          <CardDescription>{t('booking.violationDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {violationsQuery.data && violationsQuery.data.length > 0 ? (
            <ul className="divide-y text-sm">
              {violationsQuery.data.map((violation) => (
                <li
                  key={`${violation.date}-${violation.boundary}-${violation.kind}`}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <p className="font-medium">
                      {formatDate(violation.date)} ·{' '}
                      {violation.windowLabel ?? t('booking.coreTime')}{' '}
                      {violation.boundary}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {enumLabel(violation.kind)} ·{' '}
                      {t('booking.minutesUncovered', {
                        count: violation.deltaMinutes,
                      })}
                    </p>
                  </div>
                  <Badge variant="destructive">{t('booking.violation')}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('booking.noViolations')}
            </p>
          )}
        </CardContent>
      </Card>

      {switchDialogEntry && typeof switchDialogEntry.revision === 'number' && (
        <SwitchProjectDialog
          entry={switchDialogEntry}
          revision={switchDialogEntry.revision}
          projects={bookable}
          online={online}
          onClose={() => setSwitchDialogEntry(null)}
          onPermissionRevoked={showTerminalRequirement}
        />
      )}

      <TimeEntryApprovals scope="own" />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>{t('booking.lastEntries')}</CardTitle>
          {bookable.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setBookRangeOpen(true)}
            >
              {t('booking.rangeAction')}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {entriesQuery.data && entriesQuery.data.length > 0 ? (
            <ul className="divide-y text-sm">
              {entriesQuery.data.slice(0, 20).map((e) => (
                <li
                  key={e.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="font-medium">
                      {formatDateTime(e.clockIn)}
                      {e.clockOut
                        ? ` – ${formatDateTime(e.clockOut)}`
                        : ` – ${t('booking.open')}`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {e.voidedAt
                        ? t('frameApproval.state.Voided')
                        : e.status === 'Rejected'
                          ? enumLabel(e.status)
                          : e.summary
                            ? t('booking.summary', {
                                gross: formatDuration(e.summary.grossMinutes),
                                break: Math.round(e.summary.breakMinutes),
                                net: formatDuration(e.summary.netMinutes),
                              })
                            : `— ${t('booking.open')}`}
                    </p>
                    {e.terminalCapture && (
                      <TerminalCaptureDetails capture={e.terminalCapture} />
                    )}
                    {e.activity && (
                      <p className="text-xs italic text-muted-foreground">
                        {e.activity}
                      </p>
                    )}
                  </div>
                  <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
                    {entryBadge(e) && (
                      <Badge
                        variant="outline"
                        className="max-w-full [overflow-wrap:anywhere]"
                        title={
                          e.serviceOrderTitle ?? e.projectName ?? undefined
                        }
                      >
                        {entryBadge(e)}
                      </Badge>
                    )}
                    {e.quantity != null && e.quantityUnit && (
                      <Badge variant="outline">
                        {e.quantity} {e.quantityUnit}
                      </Badge>
                    )}
                    {e.source === 'DailyBlock' && (
                      <Badge variant="outline">
                        {t('booking.dailyBlockSource')}
                      </Badge>
                    )}
                    {e.requiresApproval &&
                      (e.status === 'Pending' || e.status === 'Open') && (
                        <Badge variant="destructive">
                          {t('booking.approval')}
                        </Badge>
                      )}
                    <Badge
                      variant={
                        !e.voidedAt && e.status === 'Approved'
                          ? 'default'
                          : 'secondary'
                      }
                    >
                      {e.voidedAt
                        ? t('frameApproval.state.Voided')
                        : enumLabel(e.status)}
                    </Badge>
                    {!e.voidedAt &&
                      !e.id.startsWith('optimistic-') &&
                      (e.employeeId === employeeId ||
                        user.role === 'Manager' ||
                        user.role === 'HRAdmin') && (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditDialogEntry(e)}
                          >
                            {t('common.project')}
                          </Button>
                          {e.clockOut && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setSplitDialogEntry(e)}
                            >
                              {t('booking.splitAction')}
                            </Button>
                          )}
                        </>
                      )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('booking.noEntries')}
            </p>
          )}
        </CardContent>
      </Card>

      {editDialogEntry && (
        <EntryEditDialog
          entry={
            entriesQuery.data?.find((e) => e.id === editDialogEntry.id) ??
            editDialogEntry
          }
          projects={bookable}
          onClose={() => setEditDialogEntry(null)}
          onSaved={() => {
            setEditDialogEntry(null);
            void refreshTimeEntryApprovals(qc);
          }}
        />
      )}
      {splitDialogEntry && (
        <SplitEntryDialog
          entry={splitDialogEntry}
          projects={bookable}
          onClose={() => setSplitDialogEntry(null)}
          onSaved={() => {
            setSplitDialogEntry(null);
            void refreshTimeEntryApprovals(qc);
          }}
        />
      )}
      {bookRangeOpen && (
        <BookProjectDialog
          employeeId={employeeId}
          projects={bookable}
          onClose={() => setBookRangeOpen(false)}
          onSaved={() => {
            setBookRangeOpen(false);
            void refreshTimeEntryApprovals(qc);
          }}
        />
      )}
      {webBookingAllowed && dailyBlockOpen && dailyBlockOptionQuery.data && (
        <DailyBlockDialog
          option={dailyBlockOptionQuery.data}
          projects={bookable}
          onClose={() => setDailyBlockOpen(false)}
          onWebBookingDisabled={showTerminalRequirement}
          onSaved={() => {
            setDailyBlockOpen(false);
            void refreshTimeEntryApprovals(qc);
          }}
        />
      )}
    </div>
  );
}

function DailyBlockDialog({
  option,
  projects,
  onClose,
  onSaved,
  onWebBookingDisabled,
}: {
  option: DailyBlockOptionDto;
  projects: BookableProjectDto[];
  onClose: () => void;
  onSaved: () => void;
  onWebBookingDisabled: () => void;
}) {
  const { t, languageTag } = useI18n();
  const today = localDateInputValue();
  const [date, setDate] = useState(today);
  const [start, setStart] = useState('08:00');
  const [target, setTarget] = useState<BookingTargetState>(EMPTY_TARGET);
  const [error, setError] = useState<string | null>(null);

  const startDate = new Date(`${date}T${start}:00`);
  const endDate = new Date(startDate.getTime() + option.grossMinutes * 60_000);
  const previewValid =
    date !== '' &&
    start !== '' &&
    !Number.isNaN(startDate.getTime()) &&
    !Number.isNaN(endDate.getTime());
  const end = previewValid
    ? endDate.toLocaleTimeString(languageTag, {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
  const targetValid = targetIsValid(projects, target);

  const create = useMutation({
    mutationFn: () =>
      api.createDailyBlock({
        date,
        start,
        projectId: target.projectId || null,
        serviceOrderId: target.serviceOrderId || null,
        activity: target.projectId ? target.activity.trim() || null : null,
      }),
    onSuccess: onSaved,
    onError: (e) => {
      if (isWebTimeBookingDisabled(e)) onWebBookingDisabled();
      else {
        const key = dailyBlockErrorKey(e);
        setError(t(key ?? 'booking.dailyBlockFailed'));
      }
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('booking.dailyBlockTitle')}</DialogTitle>
          <DialogDescription>
            {t('booking.dailyBlockDescription')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="daily-block-date">
                {t('booking.dailyBlockDate')}
              </Label>
              <Input
                id="daily-block-date"
                type="date"
                value={date}
                max={today}
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="daily-block-start">
                {t('booking.dailyBlockStart')}
              </Label>
              <Input
                id="daily-block-start"
                type="time"
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
            </div>
          </div>
          <div className="rounded-md border bg-muted/30 p-3 text-sm">
            <p className="font-medium">
              {t('booking.dailyBlockPreview', {
                start: start || '—',
                end,
              })}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t('booking.dailyBlockCalculation', {
                gross: formatDuration(option.grossMinutes),
                break: formatDuration(option.breakMinutes),
                net: formatDuration(option.dailyNetMinutes),
              })}
            </p>
          </div>
          {projects.length > 0 && (
            <BookingTargetFields
              idPrefix="daily-block"
              projects={projects}
              target={target}
              onChange={setTarget}
            />
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={!previewValid || !targetValid || create.isPending}
            onClick={() => {
              setError(null);
              create.mutate();
            }}
          >
            {create.isPending
              ? t('booking.dailyBlockSaving')
              : t('booking.dailyBlockSubmit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface EntryDialogProps {
  entry: TimeEntryDto;
  projects: BookableProjectDto[];
  onClose: () => void;
  onSaved: () => void;
}

export function EntryEditDialog({
  entry,
  projects,
  onClose,
  onSaved,
}: EntryDialogProps) {
  const { t, formatDateTime } = useI18n();
  const currentUser = useCurrentUser();
  const originalTarget: BookingTargetState = {
    projectId: entry.projectId ?? '',
    serviceOrderId: entry.serviceOrderId ?? '',
    activity: entry.activity ?? '',
  };
  const originalActivityId = entry.activityId ?? '';
  const [target, setTarget] = useState(originalTarget);
  const [activityId, setActivityId] = useState(originalActivityId);
  const [error, setError] = useState<string | null>(null);
  const catalog = useQuery({
    queryKey: [
      'time-entry-activity-options',
      currentUser.id,
      entry.id,
      target.projectId,
    ],
    queryFn: () => api.timeEntryActivityOptions(entry.id, target.projectId),
    enabled: target.projectId !== '',
  });
  const options = catalog.data ?? [];
  const selectedActivity = options.find((option) => option.id === activityId);
  const projectChanged = target.projectId !== originalTarget.projectId;
  const orderChanged = target.serviceOrderId !== originalTarget.serviceOrderId;
  const activityChanged = activityId !== originalActivityId;
  const [quantity, setQuantity] = useState<string | null>(null);
  const unit =
    entry.clockOut && activityId
      ? (!activityChanged && !projectChanged && entry.quantityUnit) ||
        selectedActivity?.quantityUnit
      : null;
  const currentQuantity =
    !activityChanged && !projectChanged && entry.quantity != null
      ? String(entry.quantity)
      : '';
  const value = quantity ?? currentQuantity;
  const validQuantity =
    !unit ||
    value === '' ||
    (/^[1-9]\d{0,9}$/.test(value) && Number(value) <= 2147483647);

  const payload: UpdateTimeEntryPayload = {};
  if (projectChanged) payload.projectId = target.projectId || null;
  if (projectChanged || orderChanged)
    payload.serviceOrderId = target.serviceOrderId || null;
  if (target.activity !== originalTarget.activity)
    payload.activity = target.activity.trim() || null;
  if (activityChanged) payload.activityId = activityId || null;
  if (unit && value !== currentQuantity) {
    payload.quantity = value ? Number(value) : null;
    payload.revision = entry.revision;
  }

  const canSave =
    validQuantity &&
    Object.keys(payload).length > 0 &&
    ((!projectChanged && !orderChanged) || targetIsValid(projects, target)) &&
    (!activityChanged || activityId === '' || !!selectedActivity);

  const save = useMutation({
    mutationFn: () => api.updateTimeEntry(entry.id, payload),
    onSuccess: onSaved,
    onError: () =>
      setError(
        t(
          payload.quantity !== undefined
            ? 'quantities.stale'
            : 'common.saveFailed',
        ),
      ),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('booking.edit')}</DialogTitle>
          <DialogDescription>
            {formatDateTime(entry.clockIn)}
            {entry.clockOut
              ? ` – ${formatDateTime(entry.clockOut)}`
              : ` (${t('booking.open')})`}
          </DialogDescription>
        </DialogHeader>
        <BookingTargetFields
          idPrefix="entry-edit"
          projects={projects}
          target={target}
          currentEntry={entry}
          onChange={(next) => {
            if (next.projectId !== target.projectId) {
              const backToOriginal =
                next.projectId === originalTarget.projectId;
              setQuantity(null);
              setActivityId(backToOriginal ? originalActivityId : '');
              if (backToOriginal)
                next.serviceOrderId = originalTarget.serviceOrderId;
            }
            setTarget(next);
          }}
        />
        {target.projectId !== '' && (
          <div className="space-y-1">
            <Label htmlFor="entry-edit-catalog-activity">
              {t('booking.catalogActivity')}
            </Label>
            <select
              id="entry-edit-catalog-activity"
              value={activityId}
              onChange={(event) => {
                setQuantity(null);
                setActivityId(event.target.value);
              }}
              disabled={activityId === '' && options.length === 0}
              className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="">{t('booking.noCatalogActivity')}</option>
              {activityId !== '' && !selectedActivity && (
                <option disabled value={activityId}>
                  {activityId === originalActivityId &&
                  entry.catalogActivityName
                    ? t('booking.currentCatalogActivity', {
                        name: entry.catalogActivityName,
                      })
                    : t('booking.unavailableCatalogActivity')}
                </option>
              )}
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
            {(catalog.isPending || catalog.isError || options.length === 0) && (
              <p className="text-xs text-muted-foreground" role="status">
                {t(
                  catalog.isError
                    ? 'booking.catalogActivitiesFailed'
                    : catalog.isPending
                      ? 'common.loading'
                      : 'booking.catalogActivitiesEmpty',
                )}
              </p>
            )}
          </div>
        )}
        {activityChanged && entry.quantity != null && (
          <p className="text-sm">{t('quantities.changed')}</p>
        )}
        {unit && (
          <div className="space-y-1">
            <Label htmlFor="quantity-value">
              {t('quantities.input', { unit })}
            </Label>
            <Input
              id="quantity-value"
              inputMode="numeric"
              autoComplete="off"
              maxLength={10}
              value={value}
              aria-invalid={!validQuantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t(validQuantity ? 'quantities.clear' : 'quantities.invalid')}
            </p>
          </div>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={save.isPending || !canSave}
            onClick={() => {
              setError(null);
              save.mutate();
            }}
          >
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SwitchProjectDialog({
  entry,
  revision,
  projects,
  online,
  onClose,
  onPermissionRevoked,
}: {
  entry: TimeEntryDto;
  revision: number;
  projects: BookableProjectDto[];
  online: boolean;
  onClose: () => void;
  onPermissionRevoked: () => void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [target, setTarget] = useState<BookingTargetState>(EMPTY_TARGET);
  const available = switchProjects(projects, entry);
  const project = available.find((item) => item.id === target.projectId);
  const orderIsValid = project?.serviceOrders.length
    ? project.serviceOrders.some((order) => order.id === target.serviceOrderId)
    : target.serviceOrderId === '';
  const canSwitch =
    !!project &&
    orderIsValid &&
    (target.projectId !== entry.projectId ||
      target.serviceOrderId !== (entry.serviceOrderId ?? ''));
  const save = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: () =>
      api.switchTimeEntryProject(entry.id, {
        revision,
        projectId: target.projectId,
        serviceOrderId: target.serviceOrderId || null,
        activity: target.activity.trim() || null,
      }),
    onSuccess: async () => {
      await refreshTimeEntryApprovals(qc);
      onClose();
    },
    onError: (error) => {
      if (isWebTimeBookingDisabled(error)) onPermissionRevoked();
      void qc.invalidateQueries({
        queryKey: ['time-entries', entry.employeeId],
      });
      void qc.invalidateQueries({
        queryKey: ['bookable-projects', entry.employeeId],
      });
    },
  });
  const switchError =
    save.error instanceof ApiError && save.error.status === 409
      ? 'booking.switchProjectConflict'
      : 'booking.switchProjectFailed';

  return (
    <Dialog open onOpenChange={(next) => !next && !save.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('booking.switchProject')}</DialogTitle>
          <DialogDescription>
            {t('booking.switchProjectDescription')}
          </DialogDescription>
        </DialogHeader>
        <BookingTargetFields
          idPrefix="switch-project"
          projects={available}
          target={target}
          onChange={setTarget}
          noProjectLabel={t('booking.chooseProject')}
        />
        {save.isError && (
          <Alert variant="destructive">
            <AlertDescription>{t(switchError)}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={save.isPending} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={!canSwitch || !online || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? t('common.saving') : t('booking.switchProject')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SplitEntryDialog({
  entry,
  projects,
  onClose,
  onSaved,
}: EntryDialogProps) {
  const { t, formatDateTime } = useI18n();
  // clockOut is guaranteed: the split action is only offered on closed entries.
  const clockOut = entry.clockOut as string;
  const midpoint = new Date(
    (new Date(entry.clockIn).getTime() + new Date(clockOut).getTime()) / 2,
  ).toISOString();
  const [at, setAt] = useState(toLocalInputValue(midpoint));
  // '' = inherit from first segment, 'none' = explicitly without project.
  const [mode, setMode] = useState('');
  const [target, setTarget] = useState<BookingTargetState>(EMPTY_TARGET);
  const [error, setError] = useState<string | null>(null);

  const atDate = new Date(at);
  const atValid =
    !Number.isNaN(atDate.getTime()) &&
    atDate.getTime() > new Date(entry.clockIn).getTime() &&
    atDate.getTime() < new Date(clockOut).getTime();
  const targetValid =
    mode !== 'project' ||
    (target.projectId !== '' && targetIsValid(projects, target));

  const save = useMutation({
    mutationFn: () => {
      const base = { at: atDate.toISOString() };
      if (mode === '') return api.splitTimeEntry(entry.id, base);
      if (mode === 'none')
        return api.splitTimeEntry(entry.id, { ...base, projectId: null });
      return api.splitTimeEntry(entry.id, {
        ...base,
        projectId: target.projectId,
        serviceOrderId: target.serviceOrderId || null,
        activity: target.activity.trim() || null,
      });
    },
    onSuccess: onSaved,
    onError: (e) =>
      setError(e instanceof Error ? e.message : t('booking.splitFailed')),
  });

  const inheritLabel = entryBadge(entry)
    ? t('booking.inheritProject', { project: entryBadge(entry) ?? '' })
    : t('booking.inheritNoProject');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('booking.split')}</DialogTitle>
          <DialogDescription>
            {t('booking.splitDescription', {
              from: formatDateTime(entry.clockIn),
              to: formatDateTime(clockOut),
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="split-at">{t('booking.splitAt')}</Label>
            <Input
              id="split-at"
              type="datetime-local"
              value={at}
              min={toLocalInputValue(entry.clockIn)}
              max={toLocalInputValue(clockOut)}
              onChange={(e) => setAt(e.target.value)}
            />
            {!atValid && (
              <p className="text-xs text-destructive">
                {t('booking.splitInvalid')}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="split-mode">{t('booking.splitProject')}</Label>
            <select
              id="split-mode"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value);
                setTarget(EMPTY_TARGET);
              }}
              className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="">{inheritLabel}</option>
              <option value="none">{t('booking.noProject')}</option>
              <option value="project">{t('booking.splitOtherProject')}</option>
            </select>
          </div>
          {mode === 'project' && (
            <BookingTargetFields
              idPrefix="split"
              projects={projects}
              target={target}
              onChange={setTarget}
              noProjectLabel={t('booking.chooseProject')}
            />
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={!atValid || !targetValid || save.isPending}
            onClick={() => {
              setError(null);
              save.mutate();
            }}
          >
            {save.isPending
              ? t('booking.splitPending')
              : t('booking.splitAction')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BookProjectDialog({
  employeeId,
  projects,
  onClose,
  onSaved,
}: {
  employeeId: string;
  projects: BookableProjectDto[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const today = new Date();
  const defaultFrom = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
    9,
    0,
  );
  const defaultTo = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
    10,
    0,
  );
  const [from, setFrom] = useState(
    toLocalInputValue(defaultFrom.toISOString()),
  );
  const [to, setTo] = useState(toLocalInputValue(defaultTo.toISOString()));
  const [target, setTarget] = useState<BookingTargetState>(EMPTY_TARGET);
  const [error, setError] = useState<string | null>(null);

  const fromDate = new Date(from);
  const toDate = new Date(to);
  const rangeValid =
    !Number.isNaN(fromDate.getTime()) &&
    !Number.isNaN(toDate.getTime()) &&
    fromDate.getTime() < toDate.getTime();
  const targetValid =
    target.projectId !== '' && targetIsValid(projects, target);

  const save = useMutation({
    mutationFn: () =>
      api.bookProjectRange({
        employeeId,
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        projectId: target.projectId,
        serviceOrderId: target.serviceOrderId || null,
        activity: target.activity.trim() || null,
      }),
    onSuccess: onSaved,
    onError: (e) =>
      setError(e instanceof Error ? e.message : t('booking.rangeFailed')),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('booking.bookProjectTime')}</DialogTitle>
          <DialogDescription>{t('booking.rangeDescription')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="range-from">{t('common.from')}</Label>
              <Input
                id="range-from"
                type="datetime-local"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="range-to">{t('common.to')}</Label>
              <Input
                id="range-to"
                type="datetime-local"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </div>
          </div>
          {!rangeValid && (
            <p className="text-xs text-destructive">
              {t('requests.invalidTimeRange')}
            </p>
          )}
          <BookingTargetFields
            idPrefix="range"
            projects={projects}
            target={target}
            onChange={setTarget}
            noProjectLabel={t('booking.chooseProject')}
          />
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={!rangeValid || !targetValid || save.isPending}
            onClick={() => {
              setError(null);
              save.mutate();
            }}
          >
            {save.isPending
              ? t('booking.dailyBlockSaving')
              : t('booking.rangeAction')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
