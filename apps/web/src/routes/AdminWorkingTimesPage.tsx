import { TrackingPreview } from '../components/team-cockpit/TrackingStart';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  api,
  downloadAuthenticated,
  type WorkingTimeReportDto,
  type WorkingTimeReportRowDto,
  type WorkingTimeReportLocationDto,
  type WorkingTimeComparisonDto,
  type WorkingTimeCoveredAbsenceDayDto,
} from '../api/client';
import { useCurrentUser } from '../app/auth';
import { useI18n } from '../app/i18n';
import {
  CorrectionPromptDialog,
  type PromptBooking,
} from '../components/timeentries/CorrectionPromptDialog';
import {
  HrVoidDialog,
  type VoidBooking,
} from '../components/timeentries/HrVoidDialog';
import { TerminalCaptureDetails } from '../components/timeentries/TerminalCaptureDetails';

interface CsvLabels {
  date: string;
  employee: string;
  start: string;
  clockInLocation: string;
  end: string;
  clockOutLocation: string;
  gross: string;
  break: string;
  net: string;
  status: string;
  total: string;
  creditedGross: string;
  afterRegularEnd: string;
  workdayNotApplicable: string;
}

function csvEscape(value: string): string {
  // Spreadsheet applications may evaluate a formula after leading whitespace.
  const safeValue = /^\s*[=+\-@]/u.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safeValue)
    ? `"${safeValue.replace(/"/g, '""')}"`
    : safeValue;
}

function formatMinutes(minutes: number): string {
  const totalSeconds = Math.round(minutes * 60);
  const hours = Math.floor(totalSeconds / 3600);
  const minutePart = Math.floor((totalSeconds % 3600) / 60)
    .toString()
    .padStart(2, '0');
  const secondPart = totalSeconds % 60;
  return `${hours}:${minutePart}${secondPart ? `:${secondPart.toString().padStart(2, '0')}` : ''}`;
}

function formatWorkdayMinutes(
  minutes: number | null | undefined,
  notApplicable: string,
): string {
  return typeof minutes === 'number' ? formatMinutes(minutes) : notApplicable;
}

function workdayKey(row: WorkingTimeReportRowDto): string {
  return `${row.employeeId}:${row.date}`;
}

function summarizeWorkdayMetrics(rows: WorkingTimeReportRowDto[]) {
  const days = new Map<
    string,
    {
      firstRow: WorkingTimeReportRowDto;
      rowCount: number;
      afterRegularEndMinutes: number;
    }
  >();
  let gross = 0;
  let afterRegularEnd = 0;
  for (const row of rows) {
    if (typeof row.afterRegularEndMinutes !== 'number') continue;
    const key = workdayKey(row);
    const day = days.get(key) ?? {
      firstRow: row,
      rowCount: 0,
      afterRegularEndMinutes: 0,
    };
    day.rowCount += 1;
    day.afterRegularEndMinutes += row.afterRegularEndMinutes;
    days.set(key, day);
    gross += row.creditedGrossMinutes ?? 0;
    afterRegularEnd += row.afterRegularEndMinutes;
  }
  return { days, gross, afterRegularEnd };
}

function formatTime(
  value: string,
  languageTag: string,
  timeZone?: string,
): string {
  return new Date(value).toLocaleTimeString(languageTag, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  });
}

function formatLocation(
  location: WorkingTimeReportLocationDto | null | undefined,
  languageTag: string,
): string {
  if (!location) return '–';
  const coordinates =
    location.latitude !== null && location.longitude !== null
      ? `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}`
      : null;
  const accuracy =
    location.accuracyMeters === null
      ? null
      : `±${new Intl.NumberFormat(languageTag, {
          maximumFractionDigits: 0,
        }).format(location.accuracyMeters)} m`;
  const parts = [location.label, coordinates, accuracy].filter(
    (part): part is string => Boolean(part),
  );
  return parts.length > 0 ? parts.join(' · ') : '–';
}

export function workingTimeReportToCsv(
  report: WorkingTimeReportDto,
  labels: CsvLabels,
  languageTag: string,
  statusLabel: (status: string) => string,
  includeLocations = false,
): string {
  const workdays = summarizeWorkdayMetrics(report.rows);
  const includeWorkdayMetrics = workdays.days.size > 0;
  const header = [
    labels.date,
    labels.employee,
    labels.start,
    ...(includeLocations ? [labels.clockInLocation] : []),
    labels.end,
    ...(includeLocations ? [labels.clockOutLocation] : []),
    labels.gross,
    labels.break,
    labels.net,
    labels.status,
    ...(includeWorkdayMetrics
      ? [labels.creditedGross, labels.afterRegularEnd]
      : []),
  ];
  const rows = report.rows.map((row) =>
    [
      row.date,
      row.employeeName,
      formatTime(row.clockIn, languageTag, report.timeZone),
      ...(includeLocations
        ? [formatLocation(row.clockInLocation, languageTag)]
        : []),
      formatTime(row.clockOut, languageTag, report.timeZone),
      ...(includeLocations
        ? [formatLocation(row.clockOutLocation, languageTag)]
        : []),
      formatMinutes(row.grossMinutes),
      formatMinutes(row.breakMinutes),
      formatMinutes(row.netMinutes),
      statusLabel(row.status),
      ...(includeWorkdayMetrics
        ? [
            formatWorkdayMinutes(
              row.creditedGrossMinutes,
              labels.workdayNotApplicable,
            ),
            formatWorkdayMinutes(
              row.afterRegularEndMinutes,
              labels.workdayNotApplicable,
            ),
          ]
        : []),
    ]
      .map(csvEscape)
      .join(';'),
  );
  const total = [
    labels.total,
    ...Array.from({ length: includeLocations ? 5 : 3 }, () => ''),
    formatMinutes(report.totals.grossMinutes),
    formatMinutes(report.totals.breakMinutes),
    formatMinutes(report.totals.netMinutes),
    '',
    ...(includeWorkdayMetrics
      ? [formatMinutes(workdays.gross), formatMinutes(workdays.afterRegularEnd)]
      : []),
  ];
  return '\uFEFF' + [header.join(';'), ...rows, total.join(';')].join('\r\n');
}

function dateInputValue(date: Date): string {
  const pad = (part: number) => part.toString().padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function defaultRange(): { from: string; to: string } {
  const today = new Date();
  return {
    from: dateInputValue(new Date(today.getFullYear(), today.getMonth(), 1)),
    to: dateInputValue(new Date(today.getFullYear(), today.getMonth() + 1, 0)),
  };
}

type ReportPeriod = 'week' | 'month' | 'custom';

function presetRange(period: Exclude<ReportPeriod, 'custom'>) {
  if (period === 'month') return defaultRange();
  const today = new Date();
  const monday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { from: dateInputValue(monday), to: dateInputValue(sunday) };
}

function CoveredAbsenceDays({
  days,
  hours,
}: {
  days: WorkingTimeCoveredAbsenceDayDto[];
  hours: (minutes: number) => string;
}) {
  const { t, enumLabel, formatDate } = useI18n();
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className="min-w-52"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="w-fit cursor-pointer font-medium">
        {days.length === 1
          ? t('comparison.absences.one')
          : t('comparison.absences.many', { count: days.length })}
      </summary>
      {expanded && (
        <ul className="ml-4 mt-2 list-disc space-y-2">
          {days.map((day) => (
            <li key={day.date}>
              <time className="font-medium" dateTime={day.date}>
                {formatDate(day.date)}
              </time>
              <div>
                {day.sources
                  .map(({ classification }) => enumLabel(classification))
                  .join(', ')}{' '}
                ·{' '}
                {t(
                  day.coverage === 1
                    ? 'comparison.absences.fullDay'
                    : 'comparison.absences.halfDay',
                )}
              </div>
              <div className="text-xs text-muted-foreground">
                {t('comparison.absences.dailyTime', {
                  target: hours(day.targetMinutes),
                  reduction: hours(day.targetReductionMinutes),
                  actual: hours(day.actualMinutes),
                })}
              </div>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

export function ComparisonTable({ report }: { report: WorkingTimeReportDto }) {
  const { t, languageTag, formatDate } = useI18n();
  if (report.comparisonFrom === null && report.trackingStart)
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('cockpit.status.NotStarted')}</CardTitle>
        </CardHeader>
        <CardContent>
          <TrackingPreview tracking={report.trackingStart} />
        </CardContent>
      </Card>
    );
  const hasAbsenceDays = report.comparisons.some(
    ({ coveredAbsenceDays }) => coveredAbsenceDays?.length,
  );
  const hours = (minutes: number, signed = false) =>
    t('comparison.hours', {
      hours: new Intl.NumberFormat(languageTag, {
        maximumFractionDigits: 2,
        ...(signed ? { signDisplay: 'always' as const } : {}),
      }).format(minutes / 60),
    });
  const colors: Record<WorkingTimeComparisonDto['indicator'], string> = {
    Unknown: 'bg-muted text-muted-foreground',
    Negative: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
    Balanced:
      'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100',
    Positive:
      'bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200',
    Excess: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('comparison.title')}</CardTitle>
        <CardDescription>{t('comparison.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {report.trackingStart &&
          report.from <= report.trackingStart.monthEnd && (
            <TrackingPreview tracking={report.trackingStart} />
          )}
        <p className="text-sm font-medium">
          {t('comparison.period', {
            from: formatDate(report.comparisonFrom ?? report.from),
            to: formatDate(report.to),
            timeZone: report.timeZone,
          })}
        </p>
        <p className="text-sm text-muted-foreground">
          {t('comparison.provisional')}
        </p>
        {report.comparisons.length ? (
          <div className="overflow-x-auto">
            <table
              className={`w-full text-sm ${hasAbsenceDays ? 'min-w-[920px]' : 'min-w-[780px]'}`}
              aria-label={t('comparison.title')}
            >
              <thead>
                <tr className="border-b text-left">
                  <th className="p-2">{t('common.employee')}</th>
                  <th className="p-2 text-right">{t('comparison.target')}</th>
                  <th className="p-2 text-right">{t('comparison.actual')}</th>
                  <th className="p-2 text-right">
                    {t('comparison.difference')}
                  </th>
                  {hasAbsenceDays && (
                    <th scope="col" className="p-2">
                      {t('comparison.absences')}
                    </th>
                  )}
                  <th className="p-2">{t('comparison.indicator')}</th>
                  <th className="p-2 text-right">
                    {t('comparison.openEntries')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.comparisons.map((comparison) => {
                  const days = comparison.coveredAbsenceDays ?? [];
                  const unknown = comparison.targetStatus === 'Unknown';
                  const indicator = unknown ? 'Unknown' : comparison.indicator;
                  return (
                    <tr
                      key={comparison.employeeId}
                      className="border-b align-top last:border-0"
                    >
                      <th scope="row" className="p-2 text-left font-medium">
                        {comparison.employeeName}
                      </th>
                      <td className="p-2 text-right tabular-nums">
                        {!unknown && comparison.targetMinutes !== null
                          ? hours(comparison.targetMinutes)
                          : '—'}
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        {hours(comparison.actualMinutes)}
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        {!unknown && comparison.differenceMinutes !== null
                          ? hours(comparison.differenceMinutes, true)
                          : '—'}
                      </td>
                      {hasAbsenceDays && (
                        <td className="p-2">
                          {days.length ? (
                            <CoveredAbsenceDays days={days} hours={hours} />
                          ) : (
                            t('common.none')
                          )}
                        </td>
                      )}
                      <td className="max-w-sm p-2">
                        <span
                          className={`inline-block rounded px-2 py-1 font-medium ${colors[indicator]}`}
                        >
                          {t(`comparison.indicator.${indicator}`)}
                        </span>
                        {unknown && (
                          <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                            <p>{t('comparison.historyGap')}</p>
                            {comparison.unknownDates.length > 0 && (
                              <p>
                                {t('comparison.unknownDates', {
                                  dates: comparison.unknownDates
                                    .map(formatDate)
                                    .join(', '),
                                })}
                              </p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        {new Intl.NumberFormat(languageTag).format(
                          comparison.openEntryCount,
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="py-4 text-center text-sm text-muted-foreground">
            {t('comparison.empty')}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {t('comparison.reviewHint', {
            hours: new Intl.NumberFormat(languageTag).format(
              report.excessThresholdMinutes / 60,
            ),
          })}
        </p>
        <p className="text-sm text-muted-foreground">
          {t('comparison.notAccount')}
        </p>
      </CardContent>
    </Card>
  );
}

const MULTIPLE_EMPLOYEES = '__multiple__';

export function AdminWorkingTimesPage() {
  const user = useCurrentUser();
  const { t, enumLabel, languageTag, locale } = useI18n();
  const initialRange = useMemo(defaultRange, []);
  const [period, setPeriod] = useState<ReportPeriod>('month');
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [employeeId, setEmployeeId] = useState('');
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [includeLocations, setIncludeLocations] = useState(false);
  const [pdfPending, setPdfPending] = useState(false);
  const [pdfFailed, setPdfFailed] = useState(false);
  const [voidBooking, setVoidBooking] = useState<VoidBooking | null>(null);
  const [prompt, setPrompt] = useState<PromptBooking | null>(null);
  const isHr = user.role === 'HRAdmin';
  const isAuthorized = isHr || user.role === 'Manager';
  const orderedRange = from !== '' && to !== '' && from <= to;
  const validRange =
    orderedRange && (Date.parse(to) - Date.parse(from)) / 86_400_000 < 366;
  const multipleEmployees = employeeId === MULTIPLE_EMPLOYEES;
  const employeeIds = multipleEmployees ? selectedEmployeeIds : undefined;
  const singleEmployeeId = multipleEmployees
    ? undefined
    : employeeId || undefined;
  const validSelection = !multipleEmployees || selectedEmployeeIds.length > 0;

  const employees = useQuery({
    queryKey: ['employees', 'working-time-report', user.id, user.role],
    queryFn: () => api.workingTimeReportEmployees(),
    enabled: isAuthorized,
  });
  const availableEmployees = employees.data ?? [];
  const report = useQuery({
    queryKey: [
      'working-time-report',
      user.id,
      user.role,
      from,
      to,
      singleEmployeeId ?? null,
      employeeIds ?? null,
      includeLocations,
    ],
    queryFn: () =>
      api.workingTimeReport(
        from,
        to,
        singleEmployeeId,
        includeLocations,
        employeeIds,
      ),
    enabled: isAuthorized && validRange && validSelection,
  });
  const workdays = useMemo(
    () => summarizeWorkdayMetrics(report.data?.rows ?? []),
    [report.data],
  );
  const showWorkdayMetrics = workdays.days.size > 0;
  const canDownload =
    validRange &&
    validSelection &&
    !report.isFetching &&
    !report.isError &&
    !pdfPending &&
    Boolean(report.data?.rows.length);

  if (!isAuthorized) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('reports.accessDenied')}
      </p>
    );
  }
  const downloadCsv = () => {
    if (!canDownload || !report.data) return;
    const csv = workingTimeReportToCsv(
      report.data,
      {
        date: t('reports.date'),
        employee: t('common.employee'),
        start: t('reports.start'),
        clockInLocation: t('reports.clockInLocation'),
        end: t('reports.end'),
        clockOutLocation: t('reports.clockOutLocation'),
        gross: t('reports.gross'),
        break: t('reports.break'),
        net: t('reports.net'),
        status: t('common.status'),
        total: t('reports.total'),
        creditedGross: t('reports.creditedGross'),
        afterRegularEnd: t('reports.afterRegularEnd'),
        workdayNotApplicable: t('reports.workdayNotApplicable'),
      },
      languageTag,
      enumLabel,
      includeLocations,
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${t('reports.downloadStem')}-${from}-${to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const downloadPdf = async () => {
    if (!canDownload || !isHr) return;
    const params = new URLSearchParams({ from, to, locale });
    if (singleEmployeeId) params.set('employeeId', singleEmployeeId);
    employeeIds?.forEach((id) => params.append('employeeIds', id));
    setPdfFailed(false);
    setPdfPending(true);
    try {
      await downloadAuthenticated(
        `/api/reports/working-times.pdf?${params.toString()}`,
        `${t('reports.downloadStem')}-${from}-${to}.pdf`,
      );
    } catch {
      setPdfFailed(true);
    } finally {
      setPdfPending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t('reports.title')}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('reports.description')}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {t(`reports.scope.${user.role}`)}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('reports.filters')}</CardTitle>
          <CardDescription>{t('reports.rangeHint')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <Label htmlFor="working-time-period">{t('reports.period')}</Label>
              <select
                id="working-time-period"
                className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={period}
                disabled={pdfPending}
                onChange={(event) => {
                  const next = event.target.value as ReportPeriod;
                  setPeriod(next);
                  if (next !== 'custom') {
                    const range = presetRange(next);
                    setFrom(range.from);
                    setTo(range.to);
                  }
                }}
              >
                {(['week', 'month', 'custom'] as const).map((value) => (
                  <option key={value} value={value}>
                    {t(`reports.${value}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="working-time-from">{t('common.from')}</Label>
              <Input
                id="working-time-from"
                type="date"
                value={from}
                max={to || undefined}
                disabled={pdfPending}
                onChange={(event) => {
                  setPeriod('custom');
                  setFrom(event.target.value);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="working-time-to">{t('common.to')}</Label>
              <Input
                id="working-time-to"
                type="date"
                value={to}
                min={from || undefined}
                disabled={pdfPending}
                onChange={(event) => {
                  setPeriod('custom');
                  setTo(event.target.value);
                }}
              />
            </div>
            <div className="min-w-56 space-y-1">
              <Label htmlFor="working-time-employee">
                {t('common.employee')}
              </Label>
              <select
                id="working-time-employee"
                value={employeeId}
                disabled={
                  pdfPending || employees.isPending || employees.isError
                }
                onChange={(event) => setEmployeeId(event.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">{t('common.all')}</option>
                <option value={MULTIPLE_EMPLOYEES}>
                  {t('reports.selectMultiple')}
                </option>
                {availableEmployees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.firstName} {employee.lastName}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex h-10 items-center gap-2">
              <input
                id="working-time-include-locations"
                type="checkbox"
                className="h-4 w-4"
                checked={includeLocations}
                disabled={pdfPending}
                onChange={(event) => setIncludeLocations(event.target.checked)}
              />
              <Label htmlFor="working-time-include-locations">
                {t('reports.includeLocations')}
              </Label>
            </div>
            <Button
              variant="outline"
              disabled={!canDownload}
              onClick={downloadCsv}
            >
              <Download className="mr-2 h-4 w-4" aria-hidden="true" />
              {t('reports.downloadCsv')}
            </Button>
            {isHr && (
              <Button
                variant="outline"
                disabled={!canDownload}
                aria-busy={pdfPending}
                onClick={downloadPdf}
              >
                <Download className="mr-2 h-4 w-4" aria-hidden="true" />
                {t(pdfPending ? 'reports.preparingPdf' : 'reports.downloadPdf')}
              </Button>
            )}
          </div>
          {multipleEmployees && (
            <fieldset
              className="mt-4 rounded-md border p-3"
              disabled={pdfPending}
            >
              <legend className="px-1 text-sm font-medium">
                {t('reports.selectEmployees')}
              </legend>
              <div className="grid max-h-52 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                {availableEmployees.map((employee) => (
                  <label
                    key={employee.id}
                    className="flex items-center gap-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={selectedEmployeeIds.includes(employee.id)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setSelectedEmployeeIds((selected) =>
                          checked
                            ? [...selected, employee.id].sort()
                            : selected.filter((id) => id !== employee.id),
                        );
                      }}
                    />
                    {employee.firstName} {employee.lastName}
                  </label>
                ))}
              </div>
              {!validSelection && (
                <p className="mt-2 text-sm text-muted-foreground">
                  {t('reports.selectionRequired')}
                </p>
              )}
            </fieldset>
          )}
          {isHr && (
            <p className="mt-3 text-sm text-muted-foreground">
              {t('reports.pdfHint')}
            </p>
          )}
          {employees.isError && (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {t('reports.employeesFailed')}
            </p>
          )}
          {!validRange && (
            <p className="mt-3 text-sm text-destructive">
              {t(
                orderedRange ? 'reports.rangeTooLong' : 'reports.invalidRange',
              )}
            </p>
          )}
        </CardContent>
      </Card>

      {pdfFailed && (
        <Alert variant="destructive">
          <AlertTitle>{t('reports.pdfFailed')}</AlertTitle>
          <AlertDescription>{t('reports.pdfRetry')}</AlertDescription>
        </Alert>
      )}

      {report.isError && (
        <Alert variant="destructive">
          <AlertTitle>{t('reports.loadFailed')}</AlertTitle>
          <AlertDescription>{report.error.message}</AlertDescription>
        </Alert>
      )}

      {validRange &&
        validSelection &&
        !report.isFetching &&
        !report.isError &&
        report.data && <ComparisonTable report={report.data} />}

      <Card>
        <CardHeader>
          <CardTitle>{t('reports.result')}</CardTitle>
          <CardDescription>{t('reports.projectIndependent')}</CardDescription>
          {showWorkdayMetrics && (
            <CardDescription>{t('reports.workdayMetricsHint')}</CardDescription>
          )}
        </CardHeader>
        <CardContent>
          {report.isFetching ? (
            <p
              role="status"
              className="py-6 text-center text-sm text-muted-foreground"
            >
              {t('common.loading')}
            </p>
          ) : validRange &&
            validSelection &&
            !report.isError &&
            report.data &&
            report.data.rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table
                className={`w-full ${includeLocations ? 'min-w-[1180px]' : 'min-w-[860px]'} text-sm`}
                aria-label={t('reports.result')}
              >
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="py-2 pr-3">{t('reports.date')}</th>
                    <th className="py-2 pr-3">{t('common.employee')}</th>
                    <th className="py-2 pr-3">{t('reports.start')}</th>
                    {includeLocations && (
                      <th className="py-2 pr-3">
                        {t('reports.clockInLocation')}
                      </th>
                    )}
                    <th className="py-2 pr-3">{t('reports.end')}</th>
                    {includeLocations && (
                      <th className="py-2 pr-3">
                        {t('reports.clockOutLocation')}
                      </th>
                    )}
                    <th className="py-2 pr-3 text-right">
                      {t('reports.gross')}
                    </th>
                    {showWorkdayMetrics && (
                      <th className="py-2 pr-3 text-right">
                        {t('reports.creditedGross')}
                      </th>
                    )}
                    <th className="py-2 pr-3 text-right">
                      {t('reports.break')}
                    </th>
                    <th className="py-2 pr-3 text-right">{t('reports.net')}</th>
                    {showWorkdayMetrics && (
                      <th className="py-2 pr-3 text-right">
                        {t('reports.afterRegularEnd')}
                      </th>
                    )}
                    <th className="py-2">{t('common.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.data.rows.map((row) => {
                    const workday = workdays.days.get(workdayKey(row));
                    return (
                      <tr
                        key={`${row.id}:${row.clockIn}`}
                        className="border-b last:border-0"
                      >
                        <td className="whitespace-nowrap py-2 pr-3">
                          {row.date}
                        </td>
                        <td className="py-2 pr-3">{row.employeeName}</td>
                        <td className="whitespace-nowrap py-2 pr-3">
                          {formatTime(
                            row.clockIn,
                            languageTag,
                            report.data?.timeZone,
                          )}
                        </td>
                        {includeLocations && (
                          <td className="py-2 pr-3">
                            {formatLocation(row.clockInLocation, languageTag)}
                          </td>
                        )}
                        <td className="whitespace-nowrap py-2 pr-3">
                          {formatTime(
                            row.clockOut,
                            languageTag,
                            report.data?.timeZone,
                          )}
                        </td>
                        {includeLocations && (
                          <td className="py-2 pr-3">
                            {formatLocation(row.clockOutLocation, languageTag)}
                          </td>
                        )}
                        <td className="py-2 pr-3 text-right">
                          {formatMinutes(row.grossMinutes)}
                        </td>
                        {showWorkdayMetrics && (
                          <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">
                            {formatWorkdayMinutes(
                              row.creditedGrossMinutes,
                              t('reports.workdayNotApplicable'),
                            )}
                          </td>
                        )}
                        <td className="py-2 pr-3 text-right">
                          {formatMinutes(row.breakMinutes)}
                        </td>
                        <td className="py-2 pr-3 text-right">
                          {formatMinutes(row.netMinutes)}
                        </td>
                        {showWorkdayMetrics && (
                          <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">
                            {formatWorkdayMinutes(
                              row.afterRegularEndMinutes,
                              t('reports.workdayNotApplicable'),
                            )}
                            {workday &&
                              workday.firstRow === row &&
                              workday.rowCount > 1 && (
                                <p className="text-xs text-muted-foreground">
                                  {t('reports.afterRegularEndDay', {
                                    duration: formatMinutes(
                                      workday.afterRegularEndMinutes,
                                    ),
                                  })}
                                </p>
                              )}
                          </td>
                        )}
                        <td className="py-2">
                          {enumLabel(row.status)}
                          {isHr &&
                            row.voidTarget &&
                            row.status === 'Approved' &&
                            user.id !== row.employeeId && (
                              <Button
                                type="button"
                                className="mt-1 block text-destructive"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  if (row.voidTarget && report.data)
                                    setVoidBooking({
                                      ...row.voidTarget,
                                      id: row.id,
                                      employeeName: row.employeeName,
                                      timeZone: report.data.timeZone,
                                    });
                                }}
                              >
                                {t('hrVoid.action')}
                              </Button>
                            )}
                          {row.correctionTarget &&
                            user.id !== row.employeeId &&
                            (row.status === 'Pending' ||
                              row.status === 'Approved') &&
                            (row.correctionTarget.state === 'Available' ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="mt-1 block"
                                aria-haspopup="dialog"
                                onClick={(event) => {
                                  if (!row.correctionTarget || !report.data)
                                    return;
                                  // Pin the exact displayed revision and original interval,
                                  // including the part outside a clipped report period.
                                  setPrompt({
                                    ...row.correctionTarget,
                                    timeZone: report.data.timeZone,
                                    employeeId: row.employeeId,
                                    employeeName: row.employeeName,
                                    targetTimeEntryId: row.id,
                                    trigger: event.currentTarget,
                                  });
                                }}
                              >
                                {t('correction.requestAction')}
                              </Button>
                            ) : (
                              <p
                                className="mt-1 text-xs text-muted-foreground"
                                role="status"
                              >
                                {t(
                                  row.correctionTarget.state ===
                                    'PendingEmployee'
                                    ? 'correction.pendingEmployee'
                                    : 'correction.adjustmentPending',
                                )}
                              </p>
                            ))}
                          {row.terminalCapture && (
                            <TerminalCaptureDetails
                              capture={row.terminalCapture}
                              timeZone={report.data?.timeZone}
                              review={
                                typeof row.terminalRevision === 'number' &&
                                user.id !== row.employeeId
                                  ? {
                                      id: row.id,
                                      revision: row.terminalRevision,
                                    }
                                  : undefined
                              }
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="font-medium">
                    <td
                      className="py-3 pr-3"
                      colSpan={includeLocations ? 6 : 4}
                    >
                      {t('reports.total')}
                    </td>
                    <td className="py-3 pr-3 text-right">
                      {formatMinutes(report.data.totals.grossMinutes)}
                    </td>
                    {showWorkdayMetrics && (
                      <td className="py-3 pr-3 text-right tabular-nums">
                        {formatMinutes(workdays.gross)}
                      </td>
                    )}
                    <td className="py-3 pr-3 text-right">
                      {formatMinutes(report.data.totals.breakMinutes)}
                    </td>
                    <td className="py-3 pr-3 text-right">
                      {formatMinutes(report.data.totals.netMinutes)}
                    </td>
                    {showWorkdayMetrics && (
                      <td className="py-3 pr-3 text-right tabular-nums">
                        {formatMinutes(workdays.afterRegularEnd)}
                      </td>
                    )}
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t('reports.empty')}
            </p>
          )}
        </CardContent>
      </Card>
      {isHr && voidBooking && (
        <HrVoidDialog
          booking={voidBooking}
          onClose={() => setVoidBooking(null)}
        />
      )}
      {prompt && (
        <CorrectionPromptDialog
          booking={prompt}
          onClose={() => setPrompt(null)}
        />
      )}
    </div>
  );
}
