import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type UpsertLeaveAllowancePayload } from '../../api/client';
import { useCurrentUser } from '../../app/auth';
import { useI18n } from '../../app/i18n';
import { formatAccountMinutes } from '../../util/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { refreshTeamCockpit } from './cache';

type AccountProps = { employeeId: string; year: number; timeZone: string };

export function CockpitEmployeeAccounts({
  employeeId,
  year,
  timeZone,
}: AccountProps) {
  const user = useCurrentUser();
  const { t, languageTag, formatDateTime } = useI18n();
  const [editing, setEditing] = useState(false);
  const accounts = useQuery({
    queryKey: [
      'team-cockpit',
      user.id,
      user.role,
      'accounts',
      employeeId,
      year,
    ],
    queryFn: async () => {
      // Account and detailed vacation reads can both initialize the annual allowance.
      const account = await api.account(employeeId);
      const vacation = await api.vacationBalance(employeeId, year);
      return { account, vacation };
    },
    refetchInterval: 30_000,
    retry: false,
  });
  const formatDays = (count: number) =>
    t('dashboard.daysValue', {
      count: new Intl.NumberFormat(languageTag, {
        maximumFractionDigits: 2,
      }).format(count),
    });
  return (
    <section className="space-y-3" aria-label={t('cockpit.accounts')}>
      <h3 className="font-semibold">{t('cockpit.accounts')}</h3>
      {accounts.isPending && <p role="status">{t('common.loading')}</p>}
      {accounts.isError && <p role="alert">{t('cockpit.accountsFailed')}</p>}
      {accounts.isSuccess && (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            [
              t('dashboard.overtime'),
              formatAccountMinutes(accounts.data.account.overtimeMinutes),
            ],
            [
              t('cockpit.remainingLeave', { year }),
              formatDays(accounts.data.vacation.remainingDays),
            ],
            [
              t('cockpit.approvedLeave'),
              formatDays(accounts.data.vacation.approvedDays),
            ],
            [
              t('cockpit.pendingLeave'),
              formatDays(accounts.data.vacation.pendingDays),
            ],
          ].map(([label, value]) => (
            <div key={label} className="space-y-1 rounded-md border p-3">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {accounts.data?.account.trackingNotStarted && (
        <p className="text-sm text-muted-foreground">
          {t('cockpit.status.NotStarted')}
        </p>
      )}
      {accounts.isSuccess && (
        <p className="text-sm text-muted-foreground">
          {t('cockpit.accountAsOf', {
            at: formatDateTime(accounts.data.account.asOf, timeZone),
          })}
        </p>
      )}
      {user.role === 'HRAdmin' && accounts.isSuccess && (
        <details
          className="rounded-md border p-3"
          onToggle={(event) => setEditing(event.currentTarget.open)}
        >
          <summary className="cursor-pointer font-medium">
            {t('cockpit.editAccounts')}
          </summary>
          {editing && <AccountEditors employeeId={employeeId} year={year} />}
        </details>
      )}
    </section>
  );
}

function AccountEditors({
  employeeId,
  year,
}: Pick<AccountProps, 'employeeId' | 'year'>) {
  const { t } = useI18n();
  const user = useCurrentUser();
  const qc = useQueryClient();
  const accountSettings = useQuery({
    queryKey: [
      'team-cockpit',
      user.id,
      user.role,
      'account-settings',
      employeeId,
    ],
    queryFn: async () => {
      const [employee, allowances] = await Promise.all([
        api.employee(employeeId),
        api.leaveAllowances(employeeId),
      ]);
      return { employee, allowances };
    },
    staleTime: 0,
    retry: false,
  });
  const data = accountSettings.data;
  if (accountSettings.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 pt-3">
        <p>{t('cockpit.accountsFailed')}</p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void accountSettings.refetch()}
        >
          {t('requests.retry')}
        </Button>
      </div>
    );
  }
  if (!data || !accountSettings.isFetchedAfterMount)
    return <p role="status">{t('common.loading')}</p>;

  const allowance = data.allowances.find((row) => row.year === year);
  const refresh = async () => {
    await Promise.all([
      refreshTeamCockpit(qc),
      qc.invalidateQueries({ queryKey: ['employee', { id: employeeId }] }),
      qc.invalidateQueries({ queryKey: ['employees'] }),
      qc.invalidateQueries({ queryKey: ['employee-directory'] }),
    ]);
  };
  return (
    <div className="grid gap-4 pt-3 lg:grid-cols-2">
      <OpeningBalanceEditor
        employeeId={employeeId}
        startingValue={data.employee.overtimeOpeningBalanceMinutes}
        refresh={refresh}
      />
      <AllowanceEditor
        employeeId={employeeId}
        year={year}
        startingValue={
          allowance ?? {
            baseDays: data.employee.annualLeaveDays,
            carryOverDays: 0,
            carryOverExpiresOn: null,
            adjustmentDays: 0,
            adjustmentReason: null,
          }
        }
        refresh={refresh}
      />
    </div>
  );
}

function OpeningBalanceEditor({
  employeeId,
  startingValue,
  refresh,
}: {
  employeeId: string;
  startingValue: number;
  refresh: () => Promise<void>;
}) {
  const { t } = useI18n();
  const id = useId();
  const [value, setValue] = useState(String(startingValue));
  const save = useMutation({
    mutationFn: (overtimeOpeningBalanceMinutes: number) =>
      api.updateEmployee(employeeId, { overtimeOpeningBalanceMinutes }),
    onSuccess: refresh,
  });
  return (
    <form
      className="space-y-3 rounded-md border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (value !== '' && Number.isInteger(Number(value)) && !save.isPending)
          save.mutate(Number(value));
      }}
    >
      <fieldset disabled={save.isPending} className="space-y-2">
        <Label htmlFor={id}>{t('employees.overtimeBalance')}</Label>
        <Input
          id={id}
          type="number"
          step="1"
          required
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            save.reset();
          }}
        />
        <Button
          type="submit"
          size="sm"
          disabled={Number(value) === startingValue || value === ''}
        >
          {t('cockpit.saveOpeningBalance')}
        </Button>
      </fieldset>
      {save.isError && <p role="alert">{t('common.saveFailed')}</p>}
      {save.isSuccess && <p role="status">{t('cockpit.accountSaved')}</p>}
    </form>
  );
}

const allowanceFields = [
  ['baseDays', 'dashboard.baseEntitlement', 'number'],
  ['carryOverDays', 'dashboard.carryOver', 'number'],
  ['carryOverExpiresOn', 'cockpit.carryOverExpiresOn', 'date'],
  ['adjustmentDays', 'dashboard.adjustment', 'number'],
  ['adjustmentReason', 'cockpit.adjustmentReason', 'text'],
] as const;

function AllowanceEditor({
  employeeId,
  year,
  startingValue,
  refresh,
}: {
  employeeId: string;
  year: number;
  startingValue: UpsertLeaveAllowancePayload;
  refresh: () => Promise<void>;
}) {
  const { t } = useI18n();
  const id = useId();
  const [draft, setDraft] = useState({
    baseDays: String(startingValue.baseDays),
    carryOverDays: String(startingValue.carryOverDays),
    carryOverExpiresOn: startingValue.carryOverExpiresOn ?? '',
    adjustmentDays: String(startingValue.adjustmentDays),
    adjustmentReason: startingValue.adjustmentReason ?? '',
  });
  const save = useMutation({
    mutationFn: (payload: UpsertLeaveAllowancePayload) =>
      api.upsertLeaveAllowance(employeeId, year, payload),
    onSuccess: refresh,
  });
  return (
    <form
      className="space-y-3 rounded-md border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (save.isPending) return;
        save.mutate({
          baseDays: Number(draft.baseDays),
          carryOverDays: Number(draft.carryOverDays),
          carryOverExpiresOn: draft.carryOverExpiresOn || null,
          adjustmentDays: Number(draft.adjustmentDays),
          adjustmentReason: draft.adjustmentReason.trim() || null,
        });
      }}
    >
      <fieldset disabled={save.isPending} className="space-y-3">
        <legend className="font-medium">
          {t('cockpit.annualAllowance', { year })}
        </legend>
        {allowanceFields.map(([key, label, type]) => (
          <div className="space-y-1" key={key}>
            <Label htmlFor={`${id}-${key}`}>{t(label)}</Label>
            <Input
              id={`${id}-${key}`}
              type={type}
              step={type === 'number' ? '0.01' : undefined}
              min={
                key === 'baseDays' || key === 'carryOverDays' ? 0 : undefined
              }
              required={type === 'number'}
              value={draft[key]}
              onChange={(event) => {
                setDraft({ ...draft, [key]: event.target.value });
                save.reset();
              }}
            />
          </div>
        ))}
        <Button type="submit" size="sm">
          {t('cockpit.saveAllowance')}
        </Button>
      </fieldset>
      {save.isError && <p role="alert">{t('common.saveFailed')}</p>}
      {save.isSuccess && <p role="status">{t('cockpit.accountSaved')}</p>}
    </form>
  );
}
