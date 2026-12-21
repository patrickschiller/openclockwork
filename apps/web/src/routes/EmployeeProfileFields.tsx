import { useId, type Dispatch, type SetStateAction } from 'react';
import { ChevronDown } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  BUNDESLAND_LABEL,
  type Bundesland,
  type EmployeeDto,
  type EmployeeRole,
  type HolidayCalendar,
  type TimeModel,
  type WorkScheduleDto,
} from '../api/client';
import { useI18n } from '../app/i18n';

const ROLES: EmployeeRole[] = ['Employee', 'Manager', 'HRAdmin'];
const TIME_MODELS: TimeModel[] = [
  'Vollzeit',
  'Teilzeit',
  'Gleitzeit',
  'Vertrauensarbeitszeit',
];

function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function masterDataDraft(employee?: EmployeeDto) {
  return {
    personalNo: employee?.personalNo ?? '',
    firstName: employee?.firstName ?? '',
    lastName: employee?.lastName ?? '',
    email: employee?.email ?? '',
    startDate: employee?.startDate ?? todayIsoDate(),
    birthDateEdit: undefined as string | undefined,
    managerId: employee?.managerId ?? '',
  };
}

export function workingTimeDraft(employee?: EmployeeDto) {
  return {
    timeModel: employee?.timeModel ?? 'Vollzeit',
    weeklyHours: String(employee?.weeklyHours ?? 40),
    annualLeaveDays: String(employee?.annualLeaveDays ?? 0),
    overtimeOpeningBalanceMinutes: String(
      employee?.overtimeOpeningBalanceMinutes ?? 0,
    ),
    holidayCalendar: employee?.holidayCalendar ?? 'NONE',
    holidayDatesText: (employee?.holidayDates ?? []).join(', '),
    workScheduleId: employee?.workScheduleId ?? '',
    allowWebTimeBooking: employee?.allowWebTimeBooking ?? true,
    allowDailyBlockBooking: employee?.allowDailyBlockBooking ?? false,
    terminalExactStart: employee?.terminalExactStart ?? false,
    terminalScheduledStart: employee?.terminalScheduledStart ?? '',
  };
}

type MasterDataDraft = ReturnType<typeof masterDataDraft>;
type WorkingTimeDraft = ReturnType<typeof workingTimeDraft>;

export function masterDataPayload(
  {
    managerId,
    personalNo,
    firstName,
    lastName,
    email,
    startDate,
  }: MasterDataDraft,
  hasLogin = true,
) {
  return {
    personalNo: personalNo.trim(),
    firstName: firstName.trim(),
    lastName: lastName.trim(),
    ...(hasLogin && { email: email.trim() }),
    startDate,
    managerId: managerId || null,
  };
}

function getHolidayDates(value: string) {
  return [...new Set(value.split(/[\s,;]+/).filter(Boolean))];
}

function validHolidayDates(value: string) {
  return getHolidayDates(value).every((date) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T00:00:00Z`);
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === date
    );
  });
}

export function isMasterDataValid(draft: MasterDataDraft, hasLogin = true) {
  return (
    draft.personalNo.trim().length > 0 &&
    draft.firstName.trim().length > 0 &&
    draft.lastName.trim().length > 0 &&
    (!hasLogin || /.+@.+\..+/.test(draft.email))
  );
}

export function isWorkingTimeValid(draft: WorkingTimeDraft) {
  return (
    validHolidayDates(draft.holidayDatesText) &&
    Number(draft.weeklyHours) >= 0 &&
    Number(draft.annualLeaveDays) >= 0
  );
}

function scheduleFor(scheduleId: string, schedules: WorkScheduleDto[]) {
  return schedules.find((schedule) =>
    scheduleId ? schedule.id === scheduleId : schedule.isDefault,
  );
}

export function workingTimePayload(
  draft: WorkingTimeDraft,
  schedules: WorkScheduleDto[],
  employee?: EmployeeDto,
) {
  const terminalRules = scheduleFor(
    draft.workScheduleId,
    schedules,
  )?.terminalRules;
  const scheduleChanged =
    employee && draft.workScheduleId !== (employee.workScheduleId ?? '');

  return {
    timeModel: draft.timeModel,
    weeklyHours: Number(draft.weeklyHours),
    annualLeaveDays: Number(draft.annualLeaveDays),
    overtimeOpeningBalanceMinutes:
      Number(draft.overtimeOpeningBalanceMinutes) || 0,
    holidayCalendar: draft.holidayCalendar,
    holidayDates: getHolidayDates(draft.holidayDatesText),
    workScheduleId: draft.workScheduleId || null,
    ...(employee?.email !== null && {
      allowWebTimeBooking: draft.allowWebTimeBooking,
    }),
    allowDailyBlockBooking: draft.allowDailyBlockBooking,
    ...(terminalRules && { terminalExactStart: draft.terminalExactStart }),
    ...((terminalRules || scheduleChanged) && {
      terminalScheduledStart: terminalRules?.startTimes.includes(
        draft.terminalScheduledStart,
      )
        ? draft.terminalScheduledStart
        : null,
    }),
  };
}

export function EmployeeField({
  label,
  value,
  onChange,
  type = 'text',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        type={type}
        step={type === 'number' ? 'any' : undefined}
        autoComplete={type === 'password' ? 'new-password' : undefined}
        className="min-w-0"
      />
    </div>
  );
}

function EmployeeSelect<T extends string>({
  label,
  value,
  onChange,
  options,
  disabled,
  wrapSelected,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  disabled?: boolean;
  wrapSelected?: boolean;
}) {
  const id = useId();
  const control = (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
      disabled={disabled}
      className={
        wrapSelected
          ? 'absolute inset-0 size-full cursor-pointer opacity-0'
          : 'h-10 w-full min-w-0 text-ellipsis rounded-md border border-input bg-background px-3 py-2 text-sm disabled:opacity-50'
      }
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
  return (
    <div className="min-w-0 space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {wrapSelected ? (
        <div className="relative flex min-h-10 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm focus-within:ring-1 focus-within:ring-ring has-[:disabled]:opacity-50">
          {/* Keep the native picker and keyboard behavior while the selected label wraps. */}
          <span aria-hidden="true" className="min-w-0 [overflow-wrap:anywhere]">
            {options.find((option) => option.value === value)?.label}
          </span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
          {control}
        </div>
      ) : (
        control
      )}
    </div>
  );
}

export function EmployeeRoleField({
  value,
  onChange,
}: {
  value: EmployeeRole;
  onChange: (value: EmployeeRole) => void;
}) {
  const { t, enumLabel } = useI18n();
  return (
    <EmployeeSelect
      label={t('common.role')}
      value={value}
      onChange={onChange}
      options={ROLES.map((role) => ({ value: role, label: enumLabel(role) }))}
    />
  );
}

export function EmployeeMasterDataFields({
  hasLogin = true,
  draft,
  setDraft,
  managerOptions,
  employeeId,
  storedBirthDate,
}: {
  hasLogin?: boolean;
  draft: MasterDataDraft;
  setDraft: Dispatch<SetStateAction<MasterDataDraft>>;
  managerOptions?: EmployeeDto[];
  employeeId?: string;
  storedBirthDate?: string | null;
}) {
  const { t, enumLabel } = useI18n();
  const options =
    managerOptions
      ?.filter(
        (employee) =>
          employee.id !== employeeId &&
          employee.isActive &&
          (employee.role === 'Manager' || employee.role === 'HRAdmin'),
      )
      .map((employee) => ({
        value: employee.id,
        label: `${employee.firstName} ${employee.lastName} (${enumLabel(employee.role)})`,
      })) ?? [];

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <EmployeeField
        label={t('employees.firstName')}
        value={draft.firstName}
        onChange={(firstName) =>
          setDraft((current) => ({ ...current, firstName }))
        }
      />
      <EmployeeField
        label={t('employees.lastName')}
        value={draft.lastName}
        onChange={(lastName) =>
          setDraft((current) => ({ ...current, lastName }))
        }
      />
      <EmployeeField
        label={t('employees.personalNo')}
        value={draft.personalNo}
        onChange={(personalNo) =>
          setDraft((current) => ({ ...current, personalNo }))
        }
      />
      {hasLogin && (
        <EmployeeField
          label={t('common.email')}
          value={draft.email}
          onChange={(email) => setDraft((current) => ({ ...current, email }))}
          type="email"
        />
      )}
      <EmployeeField
        label={t('employees.startDate')}
        value={draft.startDate}
        onChange={(startDate) =>
          setDraft((current) => ({ ...current, startDate }))
        }
        type="date"
      />
      <EmployeeField
        label={t('employees.birthDate')}
        value={draft.birthDateEdit ?? storedBirthDate ?? ''}
        onChange={(birthDateEdit) =>
          setDraft((current) => ({ ...current, birthDateEdit }))
        }
        type="date"
      />
      <EmployeeSelect
        label={t('common.manager')}
        value={draft.managerId}
        onChange={(managerId) =>
          setDraft((current) => ({ ...current, managerId }))
        }
        disabled={!managerOptions}
        options={[
          { value: '', label: t('common.none') },
          ...(draft.managerId &&
          !options.some((option) => option.value === draft.managerId)
            ? [
                {
                  value: draft.managerId,
                  label: t('employeeProfile.managerUnavailable'),
                },
              ]
            : []),
          ...options,
        ]}
      />
    </div>
  );
}

export function EmployeeWorkingTimeFields({
  hasLogin = true,
  draft,
  setDraft,
  schedules,
  scheduleName,
}: {
  hasLogin?: boolean;
  draft: WorkingTimeDraft;
  setDraft: Dispatch<SetStateAction<WorkingTimeDraft>>;
  schedules?: WorkScheduleDto[];
  scheduleName?: string | null;
}) {
  const { t, enumLabel } = useI18n();
  const holidayDatesId = useId();
  const selectedSchedule = scheduleFor(draft.workScheduleId, schedules ?? []);
  const terminalRules = selectedSchedule?.terminalRules;
  const holidayDatesValid = validHolidayDates(draft.holidayDatesText);
  const hasSelectedSchedule = schedules?.some(
    ({ id }) => id === draft.workScheduleId,
  );

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <EmployeeSelect
        label={t('employees.timeModel')}
        value={draft.timeModel}
        onChange={(timeModel) =>
          setDraft((current) => ({ ...current, timeModel }))
        }
        options={TIME_MODELS.map((model) => ({
          value: model,
          label: enumLabel(model),
        }))}
      />
      <EmployeeField
        label={t('employees.weeklyHours')}
        value={draft.weeklyHours}
        onChange={(weeklyHours) =>
          setDraft((current) => ({ ...current, weeklyHours }))
        }
        type="number"
      />
      <EmployeeField
        label={t('employees.annualLeaveDays')}
        value={draft.annualLeaveDays}
        onChange={(annualLeaveDays) =>
          setDraft((current) => ({ ...current, annualLeaveDays }))
        }
        type="number"
      />
      <EmployeeField
        label={t('employees.overtimeBalance')}
        value={draft.overtimeOpeningBalanceMinutes}
        onChange={(overtimeOpeningBalanceMinutes) =>
          setDraft((current) => ({ ...current, overtimeOpeningBalanceMinutes }))
        }
        type="number"
      />
      <EmployeeSelect
        label={t('employees.holidayCalendar')}
        value={draft.holidayCalendar}
        onChange={(holidayCalendar) =>
          setDraft((current) => ({ ...current, holidayCalendar }))
        }
        options={[
          { value: 'NONE', label: t('employees.holidayCalendarNone') },
          ...(Object.keys(BUNDESLAND_LABEL) as Bundesland[]).map((region) => ({
            value: `DE-${region}` as HolidayCalendar,
            label: t('employees.holidayCalendarGermany', {
              region: BUNDESLAND_LABEL[region],
            }),
          })),
        ]}
      />
      <div className="min-w-0 space-y-1 sm:col-span-2">
        <Label htmlFor={holidayDatesId}>{t('employees.holidayDates')}</Label>
        <textarea
          id={holidayDatesId}
          rows={3}
          value={draft.holidayDatesText}
          onChange={(event) =>
            setDraft({ ...draft, holidayDatesText: event.target.value })
          }
          className="w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm"
          aria-describedby={`${holidayDatesId}-hint`}
          aria-invalid={!holidayDatesValid}
        />
        <p
          id={`${holidayDatesId}-hint`}
          className="text-xs text-muted-foreground"
        >
          {t('employees.holidayDatesHint')}
        </p>
        {!holidayDatesValid && (
          <p className="text-xs text-destructive">
            {t('employees.holidayDatesInvalid')}
          </p>
        )}
      </div>
      <EmployeeSelect
        label={t('employees.workSchedule')}
        value={draft.workScheduleId}
        onChange={(workScheduleId) =>
          setDraft((current) => ({
            ...current,
            workScheduleId,
            terminalScheduledStart: '',
          }))
        }
        disabled={!schedules}
        wrapSelected
        options={[
          { value: '', label: t('common.default') },
          ...(draft.workScheduleId && !hasSelectedSchedule
            ? [
                {
                  value: draft.workScheduleId,
                  label:
                    scheduleName ?? t('employeeProfile.scheduleUnavailable'),
                },
              ]
            : []),
          ...(schedules ?? []).map(({ id, name }) => ({
            value: id,
            label: name,
          })),
        ]}
      />
      {selectedSchedule && (
        <dl className="text-sm sm:col-span-2">
          <dt className="font-medium">{t('employeeProfile.terminalPauses')}</dt>
          <dd>
            {t(
              terminalRules
                ? 'employeeProfile.terminalPausesConfigured'
                : 'employeeProfile.terminalPausesNotConfigured',
            )}
            <p className="text-xs text-muted-foreground">
              {t('employeeProfile.terminalPausesHint')}
            </p>
          </dd>
        </dl>
      )}
      {terminalRules && (
        <>
          <EmployeeSelect
            label={t('terminalBreaks.individualStart')}
            value={draft.terminalScheduledStart}
            onChange={(terminalScheduledStart) =>
              setDraft((current) => ({ ...current, terminalScheduledStart }))
            }
            options={[
              { value: '', label: t('terminalBreaks.automaticStart') },
              ...terminalRules.startTimes.map((time) => ({
                value: time,
                label: time,
              })),
            ]}
          />
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              className="mt-0.5 shrink-0"
              checked={draft.terminalExactStart}
              onChange={(event) =>
                setDraft({ ...draft, terminalExactStart: event.target.checked })
              }
            />
            {t('terminalBreaks.exactStart')}
          </label>
        </>
      )}
      <label className="flex items-start gap-2 text-sm sm:col-span-2">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0"
          disabled={!hasLogin}
          checked={hasLogin && draft.allowWebTimeBooking}
          onChange={(event) =>
            setDraft({ ...draft, allowWebTimeBooking: event.target.checked })
          }
        />
        <span>
          <span className="block font-medium">
            {t('employees.webTimeBooking')}
          </span>
          <span className="block text-xs text-muted-foreground">
            {t('employees.webTimeBookingHint')}
          </span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm sm:col-span-2">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0"
          checked={draft.allowDailyBlockBooking}
          onChange={(event) =>
            setDraft({ ...draft, allowDailyBlockBooking: event.target.checked })
          }
        />
        <span>
          <span className="block font-medium">
            {t('employees.dailyBlockBooking')}
          </span>
          <span className="block text-xs text-muted-foreground">
            {t('employees.dailyBlockBookingHint')}
          </span>
        </span>
      </label>
    </div>
  );
}
