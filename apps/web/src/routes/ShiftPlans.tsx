import { useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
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
  downloadAuthenticated,
  type EmployeeDto,
  type ShiftPlanDto,
  type WorkScheduleDto,
} from '../api/client';
import { useI18n } from '../app/i18n';

type Lists = {
  employees: Pick<
    EmployeeDto,
    'id' | 'personalNo' | 'firstName' | 'lastName'
  >[];
  schedules: Pick<WorkScheduleDto, 'id' | 'name'>[];
};
type Action = 'save' | 'import' | 'activate' | 'revoke';

function plus(value: string, days: number) {
  const day = new Date(value + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}
function monday(value: string) {
  return plus(value, -((new Date(value + 'T00:00:00Z').getUTCDay() + 6) % 7));
}
function currentWeek() {
  const now = new Date();
  return monday(
    new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
      .toISOString()
      .slice(0, 10),
  );
}
export function ShiftPlans(props: Lists) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [week, setWeek] = useState(currentWeek);
  const id = useId();
  const plan = useQuery({
    queryKey: ['shift-plans', week],
    queryFn: () => api.shiftPlan(week),
    enabled: expanded,
    refetchOnWindowFocus: false,
  });
  return (
    <Card className="min-w-0">
      <button
        className="flex w-full items-center gap-2 p-5 text-left text-lg font-semibold"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded(!expanded)}
      >
        <CalendarRange className="size-5" />
        {t('shift.title')}
        <ChevronDown
          className={'ml-auto size-5 ' + (expanded ? 'rotate-180' : '')}
        />
      </button>
      <div id={id} hidden={!expanded}>
        {/* Keep the loaded editor mounted: collapsing the card is not a discard action. */}
        {(expanded || plan.data) && (
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">{t('shift.intro')}</p>
            {plan.data ? (
              <Editor
                key={week + ':' + plan.data.revision}
                {...props}
                plan={plan.data}
                onWeek={setWeek}
              />
            ) : plan.isError ? (
              <div role="alert">
                {t('shift.error')}{' '}
                <Button variant="outline" onClick={() => plan.refetch()}>
                  {t('shift.reload')}
                </Button>
              </div>
            ) : (
              <p>{t('common.loading')}</p>
            )}
          </CardContent>
        )}
      </div>
    </Card>
  );
}

function Editor({
  employees,
  schedules,
  plan,
  onWeek,
}: Lists & { plan: ShiftPlanDto; onWeek: (week: string) => void }) {
  const { t, formatDate, formatDateTime } = useI18n();
  const qc = useQueryClient();
  const { weekStart: week, revision, status } = plan;
  const [name, setName] = useState(plan.name);
  const [chosen, setChosen] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      plan.assignments.map((a) => [a.employeeId, a.workScheduleId]),
    ),
  );
  const [search, setSearch] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [confirm, setConfirm] = useState<Action | null>(null);
  const [downloadError, setDownloadError] = useState(false);
  const [dirty, setDirty] = useState(false);
  const csvInput = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const id = useId();
  const assignments = employees.flatMap(({ id }) =>
    chosen[id] ? [{ employeeId: id, workScheduleId: chosen[id] }] : [],
  );
  const unavailable = plan.assignments.some(
    (a) => !employees.some((e) => e.id === a.employeeId),
  );
  const missing = assignments.some(
    (a) => !schedules.some((s) => s.id === a.workScheduleId),
  );
  const end = plus(week, 6);
  const earliest = plan.events.some((e) => e.effectiveOn)
    ? plus(plan.today, 1)
    : plan.today;
  const from = week > earliest ? week : earliest;
  const closed = from > end;
  const active = status === 'Active';
  const mutation = useMutation({
    mutationFn: async (action: Action) => {
      if (action === 'activate' || action === 'revoke')
        return api.confirmShiftPlan(week, action, revision);
      const common = { name: name.trim(), revision, replace: revision > 0 };
      if (action === 'import' && file) {
        if (file.size > 320000)
          throw new ApiError(400, 'CSV', 'SHIFT_ROWS', [
            { line: 1, code: 'limit' },
          ]);
        const csv = await file.text();
        if (csv.length > 80000)
          throw new ApiError(400, 'CSV', 'SHIFT_ROWS', [
            { line: 1, code: 'limit' },
          ]);
        return api.saveShiftPlan(week, { ...common, csv });
      }
      return api.saveShiftPlan(week, { ...common, assignments });
    },
    onSuccess: (next) => {
      qc.setQueryData(['shift-plans', week], next);
      void qc.invalidateQueries();
    },
    onSettled: () => {
      busy.current = false;
      setConfirm(null);
    },
  });
  const pending = mutation.isPending;
  const error = mutation.error;
  const send = (action: Action) => {
    if (busy.current) return;
    busy.current = true;
    mutation.mutate(action);
  };
  const submit = (action: 'save' | 'import') =>
    revision ? setConfirm(action) : send(action);
  const changeWeek = (next: string) => {
    if (!next || next === week || pending) return;
    if ((dirty || file) && !window.confirm(t('shift.discard') + '?')) return;
    onWeek(next);
  };
  const confirmation =
    confirm === 'activate'
      ? 'shift.confirmActivate'
      : confirm === 'revoke'
        ? 'shift.confirmRevoke'
        : active
          ? 'shift.confirmActive'
          : 'shift.confirmReplace';
  const actionKey =
    confirm === 'activate'
      ? 'shift.activate'
      : confirm === 'revoke'
        ? 'shift.revoke'
        : 'shift.replace';
  const term = search.trim().toLocaleLowerCase();
  const filtered = employees.filter((e) =>
    (e.personalNo + ' ' + e.firstName + ' ' + e.lastName)
      .toLocaleLowerCase()
      .includes(term),
  );
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="icon"
          variant="outline"
          aria-label={t('shift.previous')}
          disabled={pending}
          onClick={() => changeWeek(plus(week, -7))}
        >
          <ChevronLeft />
        </Button>
        <Input
          type="date"
          min="0001-01-01"
          max="9998-12-31"
          className="w-40"
          aria-label={t('shift.week')}
          disabled={pending}
          value={week}
          onChange={(e) => {
            if (e.target.value && e.target.validity.valid)
              changeWeek(monday(e.target.value));
          }}
        />
        <Button
          size="icon"
          variant="outline"
          aria-label={t('shift.next')}
          disabled={pending}
          onClick={() => changeWeek(plus(week, 7))}
        >
          <ChevronRight />
        </Button>
        <Button
          variant="ghost"
          disabled={pending}
          onClick={() => changeWeek(monday(plan.today))}
        >
          {t('shift.current')}
        </Button>
        <strong className="text-sm">
          {formatDate(week)} – {formatDate(end)}
        </strong>
        <Badge variant={active ? 'default' : 'secondary'}>
          {t('shift.' + status)}
        </Badge>
      </div>
      {closed && <p className="text-sm">{t('shift.readOnly')}</p>}
      <fieldset className="grid min-w-0 gap-3" disabled={pending || closed}>
        <Label htmlFor={id + '-name'}>{t('shift.name')}</Label>
        <Input
          id={id + '-name'}
          maxLength={100}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setDirty(true);
          }}
        />
        {!closed && (
          <details className="rounded-md border p-3 text-sm">
            <summary className="cursor-pointer font-medium">
              {t('shift.csv')}
            </summary>
            <p className="my-2">{t('shift.csvHelp', { week })}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setDownloadError(false);
                  void downloadAuthenticated(
                    '/api/shift-plans/template.csv',
                    'shift-plan.csv',
                  ).catch(() => setDownloadError(true));
                }}
              >
                {t('shift.template')}
              </Button>
              <label className="inline-flex min-h-9 min-w-0 cursor-pointer items-center rounded-md border px-3 py-2 font-medium focus-within:ring-2 focus-within:ring-ring">
                <span className="max-w-full break-all">
                  {file?.name ?? t('shift.file')}
                </span>
                <input
                  className="sr-only"
                  ref={csvInput}
                  type="file"
                  accept=".csv,text/csv"
                  aria-label={t('shift.file')}
                  onChange={(e) => {
                    setFile(e.target.files?.[0] ?? null);
                    mutation.reset();
                  }}
                />
              </label>
              <Button
                disabled={!file || !name.trim()}
                onClick={() => submit('import')}
              >
                {t('shift.import')}
              </Button>
            </div>
          </details>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Input
            type="search"
            className="max-w-sm"
            aria-label={t('shift.search')}
            placeholder={t('shift.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="text-sm text-muted-foreground">
            {t('shift.count', { count: assignments.length })}
          </span>
        </div>
        {unavailable && <p role="alert">{t('shift.unavailable')}</p>}
        <div className="max-h-80 divide-y overflow-y-auto rounded-md border">
          {filtered.map((e) => (
            <label
              key={e.id}
              className="grid items-center gap-2 p-3 text-sm sm:grid-cols-2"
            >
              <span>
                {e.lastName}, {e.firstName} · {e.personalNo}
              </span>
              <select
                className="h-10 min-w-0 rounded-md border bg-background px-2"
                value={chosen[e.id] ?? ''}
                onChange={(ev) => {
                  setChosen({ ...chosen, [e.id]: ev.target.value });
                  setDirty(true);
                }}
              >
                <option value="">{t('shift.default')}</option>
                {chosen[e.id] &&
                  !schedules.some((s) => s.id === chosen[e.id]) && (
                    <option disabled value={chosen[e.id]}>
                      {t('shift.missing')}
                    </option>
                  )}
                {schedules.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        {!closed && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant={revision ? 'outline' : 'default'}
              disabled={
                !!file ||
                !name.trim() ||
                !assignments.length ||
                missing ||
                (!dirty && !unavailable && status !== 'Revoked')
              }
              onClick={() => submit('save')}
            >
              {t(revision ? 'shift.replace' : 'shift.save')}
            </Button>
            {status === 'Draft' && (
              <Button
                disabled={dirty || !!file || missing || unavailable}
                onClick={() => setConfirm('activate')}
              >
                {t('shift.activate')}
              </Button>
            )}
            {active && (
              <Button
                variant="destructive"
                disabled={dirty || !!file}
                onClick={() => setConfirm('revoke')}
              >
                {t('shift.revoke')}
              </Button>
            )}
            {(dirty || file) && (
              <Button
                variant="ghost"
                onClick={() => {
                  setName(plan.name);
                  setChosen(
                    Object.fromEntries(
                      plan.assignments.map((a) => [
                        a.employeeId,
                        a.workScheduleId,
                      ]),
                    ),
                  );
                  setDirty(false);
                  setFile(null);
                  if (csvInput.current) csvInput.current.value = '';
                  mutation.reset();
                }}
              >
                {t('shift.discard')}
              </Button>
            )}
          </div>
        )}
      </fieldset>
      {(error || downloadError) && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>
            {error instanceof ApiError && error.rows?.length ? (
              <ul>
                {error.rows.map((r, i) => (
                  <li key={i}>
                    {t('shift.line', {
                      line: r.line,
                      reason: t('shift.error.' + r.code),
                    })}
                  </li>
                ))}
              </ul>
            ) : error instanceof ApiError && error.status === 409 ? (
              <>
                {t('shift.conflict')}{' '}
                <Button
                  variant="outline"
                  onClick={() =>
                    qc.invalidateQueries({ queryKey: ['shift-plans', week] })
                  }
                >
                  {t('shift.reload')}
                </Button>
              </>
            ) : (
              t('shift.error')
            )}
          </AlertDescription>
        </Alert>
      )}
      {!!plan.events.length && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">
            {t('shift.history')}
          </summary>
          <ol className="mt-2 space-y-1 text-muted-foreground">
            {plan.events.map((event) => (
              <li key={event.revision}>
                {formatDateTime(event.occurredAt)} · {event.actor} ·{' '}
                {t('shift.' + event.action)}{' '}
                {event.effectiveOn &&
                  t('shift.from', { date: formatDate(event.effectiveOn) })}
              </li>
            ))}
          </ol>
        </details>
      )}
      <Dialog
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open && !pending) setConfirm(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(actionKey)}</DialogTitle>
            <DialogDescription>
              {name.trim()}{' '}
              {confirm === 'import' && file ? ' · ' + file.name : ''} —{' '}
              {t(confirmation, { from: formatDate(from), to: formatDate(end) })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => setConfirm(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              disabled={pending}
              variant={confirm === 'revoke' ? 'destructive' : 'default'}
              onClick={() => confirm && send(confirm)}
            >
              {t(actionKey)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
