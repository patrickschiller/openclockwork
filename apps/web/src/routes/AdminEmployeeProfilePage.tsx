import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  api,
  ApiError,
  type EmployeeDetailDto,
  type EmployeeDto,
  type EmployeeRole,
  type UpdateEmployeePayload,
  type WorkScheduleDto,
} from '../api/client';
import { useI18n } from '../app/i18n';
import { ContractPeriodsPanel } from './ContractPeriodsPanel';
import { TerminalPinDialog } from './TerminalPinDialog';
import {
  EmployeeField,
  EmployeeMasterDataFields,
  EmployeeRoleField,
  EmployeeWorkingTimeFields,
  isMasterDataValid,
  isWorkingTimeValid,
  masterDataDraft,
  masterDataPayload,
  workingTimeDraft,
  workingTimePayload,
} from './EmployeeProfileFields';
import { EmployeeDirectoryBackLink } from './employee-directory-navigation';

const employeeKey = (id: string) => ['employee', { id }];

function useFormOptions() {
  const managers = useQuery({
    queryKey: ['employees', { includeInactive: false }],
    queryFn: () => api.employees(false),
  });
  const schedules = useQuery({
    queryKey: ['work-schedules'],
    queryFn: () => api.workSchedules(),
  });
  return { managers, schedules };
}

async function refreshEmployee(
  queryClient: QueryClient,
  employee: EmployeeDto,
  birthDate?: string | null,
) {
  const detailKey = employeeKey(employee.id);
  await Promise.all([
    queryClient.cancelQueries({ queryKey: detailKey }),
    queryClient.cancelQueries({ queryKey: ['employees'] }),
  ]);
  queryClient.setQueryData<EmployeeDetailDto>(
    detailKey,
    (previous) =>
      previous && {
        ...previous,
        ...employee,
        birthDate: birthDate === undefined ? previous.birthDate : birthDate,
      },
  );
  for (const includeInactive of [false, true]) {
    queryClient.setQueryData<EmployeeDto[]>(
      ['employees', { includeInactive }],
      (previous) => {
        if (!previous) return previous;
        if (!includeInactive && !employee.isActive) {
          return previous.filter(({ id }) => id !== employee.id);
        }
        if (previous.some(({ id }) => id === employee.id)) {
          return previous.map((entry) =>
            entry.id === employee.id ? employee : entry,
          );
        }
        return [...previous, employee];
      },
    );
  }
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: detailKey }),
    queryClient.invalidateQueries({ queryKey: ['employees'] }),
    queryClient.invalidateQueries({ queryKey: ['employee-directory'] }),
  ]);
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function ProfileSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="min-w-0 space-y-4 rounded-lg border bg-card p-4 sm:p-5"
    >
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function FormFeedback({ error, saved }: { error: unknown; saved?: boolean }) {
  const { t } = useI18n();
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>
          {errorMessage(error, t('common.saveFailed'))}
        </AlertDescription>
      </Alert>
    );
  }
  return saved ? (
    <p role="status" className="text-sm">
      {t('employeeProfile.saved')}
    </p>
  ) : null;
}

function LoadOptionsError({
  message,
  retry,
}: {
  message: string;
  retry: () => void;
}) {
  const { t } = useI18n();
  return (
    <Alert variant="destructive">
      <AlertDescription className="space-y-2">
        <p>{message}</p>
        <Button type="button" variant="outline" size="sm" onClick={retry}>
          {t('solo.retry')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export function AdminEmployeeCreatePage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { managers, schedules } = useFormOptions();
  const [master, setMaster] = useState(masterDataDraft);
  const [workingTime, setWorkingTime] = useState(workingTimeDraft);
  const [role, setRole] = useState<EmployeeRole>('Employee');
  const [password, setPassword] = useState('');

  const save = useMutation({
    mutationFn: () =>
      api.createEmployee({
        ...masterDataPayload(master),
        ...(master.birthDateEdit && { birthDate: master.birthDateEdit }),
        ...workingTimePayload(workingTime, schedules.data ?? []),
        role,
        password,
      }),
    onSuccess: (created) => refreshEmployee(queryClient, created),
  });
  const valid =
    isMasterDataValid(master) &&
    isWorkingTimeValid(workingTime) &&
    password.length >= 8;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || save.isPending) return;
    save.mutate(undefined, {
      onSuccess: (created) => {
        navigate(`/admin/employees/${encodeURIComponent(created.id)}`, {
          replace: true,
          state: location.state,
        });
      },
    });
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl space-y-4 [overflow-wrap:anywhere]">
      <EmployeeDirectoryBackLink />
      <h1 className="text-3xl font-semibold tracking-tight">
        {t('employees.new')}
      </h1>
      <form className="space-y-4" onSubmit={submit}>
        <ProfileSection title={t('employeeProfile.masterData')}>
          <fieldset disabled={save.isPending} className="min-w-0 space-y-3">
            <EmployeeMasterDataFields
              draft={master}
              setDraft={setMaster}
              managerOptions={managers.data}
            />
            {managers.isError && (
              <LoadOptionsError
                message={t('employeeProfile.managersLoadFailed')}
                retry={() => void managers.refetch()}
              />
            )}
          </fieldset>
        </ProfileSection>
        <ProfileSection title={t('employeeProfile.workingTime')}>
          <fieldset disabled={save.isPending} className="min-w-0 space-y-3">
            <EmployeeWorkingTimeFields
              draft={workingTime}
              setDraft={setWorkingTime}
              schedules={schedules.data}
            />
            {schedules.isError && (
              <LoadOptionsError
                message={t('employeeProfile.schedulesLoadFailed')}
                retry={() => void schedules.refetch()}
              />
            )}
          </fieldset>
        </ProfileSection>
        <ProfileSection title={t('employeeProfile.accountAccess')}>
          <fieldset
            disabled={save.isPending}
            className="grid min-w-0 gap-3 sm:grid-cols-2"
          >
            <EmployeeRoleField value={role} onChange={setRole} />
            <EmployeeField
              label={t('employees.initialPassword')}
              value={password}
              onChange={setPassword}
              type="password"
            />
          </fieldset>
        </ProfileSection>
        <FormFeedback error={save.error} />
        <Button type="submit" disabled={!valid || save.isPending}>
          {t(save.isPending ? 'common.saving' : 'common.save')}
        </Button>
      </form>
    </div>
  );
}

export function AdminEmployeeProfilePage() {
  const { employeeId } = useParams();
  return employeeId ? (
    <EmployeeProfile key={employeeId} id={employeeId} />
  ) : null;
}

function EmployeeProfile({ id }: { id: string }) {
  const { t } = useI18n();
  const detail = useQuery({
    queryKey: employeeKey(id),
    queryFn: () => api.employee(id),
    retry: (count, error) =>
      !(error instanceof ApiError && error.status < 500) && count < 1,
  });
  const { managers, schedules } = useFormOptions();
  const employee = detail.data;

  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl space-y-4 [overflow-wrap:anywhere]">
      <EmployeeDirectoryBackLink />
      {detail.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : detail.error instanceof ApiError && detail.error.status === 404 ? (
        <Alert variant="destructive">
          <AlertDescription>{t('employeeProfile.notFound')}</AlertDescription>
        </Alert>
      ) : detail.isError ? (
        <LoadOptionsError
          message={t('employeeProfile.loadFailed')}
          retry={() => void detail.refetch()}
        />
      ) : (
        employee && (
          <>
            <header className="space-y-1">
              <div className="flex items-start gap-2 sm:items-center">
                <h1 className="min-w-0 text-3xl font-semibold tracking-tight">
                  {employee.firstName} {employee.lastName}
                </h1>
                <Badge
                  variant={employee.isActive ? 'default' : 'secondary'}
                  className="mt-1 shrink-0 sm:mt-0"
                >
                  {t(employee.isActive ? 'common.active' : 'common.inactive')}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {t('employees.personalNo')} {employee.personalNo}
              </p>
            </header>
            <ProfileSection title={t('employeeProfile.masterData')}>
              <MasterDataForm employee={employee} managers={managers.data} />
              {managers.isError && (
                <LoadOptionsError
                  message={t('employeeProfile.managersLoadFailed')}
                  retry={() => void managers.refetch()}
                />
              )}
            </ProfileSection>
            <ProfileSection title={t('employeeProfile.workingTime')}>
              <WorkingTimeForm employee={employee} schedules={schedules.data} />
              {schedules.isError && (
                <LoadOptionsError
                  message={t('employeeProfile.schedulesLoadFailed')}
                  retry={() => void schedules.refetch()}
                />
              )}
            </ProfileSection>
            {schedules.data ? (
              <ContractPeriodsPanel
                employee={employee}
                schedules={schedules.data}
                title={t('employeeProfile.contractHistory')}
              />
            ) : (
              <ProfileSection title={t('employeeProfile.contractHistory')}>
                {schedules.isError ? (
                  <LoadOptionsError
                    message={t('employeeProfile.schedulesLoadFailed')}
                    retry={() => void schedules.refetch()}
                  />
                ) : (
                  <p role="status">{t('common.loading')}</p>
                )}
              </ProfileSection>
            )}
            <ProfileSection title={t('employeeProfile.accountAccess')}>
              <AccountAccess employee={employee} />
            </ProfileSection>
          </>
        )
      )}
    </div>
  );
}

function MasterDataForm({
  employee,
  managers,
}: {
  employee: EmployeeDetailDto;
  managers?: EmployeeDto[];
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => masterDataDraft(employee));
  const save = useMutation({
    mutationFn: (payload: UpdateEmployeePayload) =>
      api.updateEmployee(employee.id, payload),
    onSuccess: async (updated, payload) => {
      await refreshEmployee(queryClient, updated, payload.birthDate);
      setDraft(masterDataDraft(updated));
    },
  });
  const valid = isMasterDataValid(draft);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || save.isPending) return;
    const { managerId, ...master } = masterDataPayload(draft);
    save.mutate({
      ...master,
      ...(managerId !== (employee.managerId ?? null) && { managerId }),
      ...(draft.birthDateEdit !== undefined &&
        draft.birthDateEdit !== (employee.birthDate ?? '') && {
          birthDate: draft.birthDateEdit || null,
        }),
    });
  };

  return (
    <form
      className="space-y-3"
      onSubmit={submit}
      onChange={() => {
        if (save.isSuccess) save.reset();
      }}
    >
      <fieldset disabled={save.isPending} className="min-w-0">
        <EmployeeMasterDataFields
          draft={draft}
          setDraft={setDraft}
          managerOptions={managers}
          employeeId={employee.id}
          storedBirthDate={employee.birthDate}
        />
      </fieldset>
      <FormFeedback error={save.error} saved={save.isSuccess} />
      <Button type="submit" disabled={!valid || save.isPending}>
        {t(save.isPending ? 'common.saving' : 'employeeProfile.saveMasterData')}
      </Button>
    </form>
  );
}

function WorkingTimeForm({
  employee,
  schedules,
}: {
  employee: EmployeeDto;
  schedules?: WorkScheduleDto[];
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => workingTimeDraft(employee));
  const save = useMutation({
    mutationFn: () =>
      api.updateEmployee(
        employee.id,
        workingTimePayload(draft, schedules ?? [], employee),
      ),
    onSuccess: async (updated) => {
      setDraft(workingTimeDraft(updated));
      await refreshEmployee(queryClient, updated);
    },
  });
  const valid = isWorkingTimeValid(draft);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (valid && !save.isPending) save.mutate();
  };
  return (
    <form
      className="space-y-3"
      onSubmit={submit}
      onChange={() => {
        if (save.isSuccess) save.reset();
      }}
    >
      <fieldset disabled={save.isPending} className="min-w-0">
        <EmployeeWorkingTimeFields
          draft={draft}
          setDraft={setDraft}
          schedules={schedules}
          scheduleName={employee.workScheduleName}
        />
      </fieldset>
      <FormFeedback error={save.error} saved={save.isSuccess} />
      <Button type="submit" disabled={!valid || save.isPending}>
        {t(
          save.isPending ? 'common.saving' : 'employeeProfile.saveWorkingTime',
        )}
      </Button>
    </form>
  );
}

function AccountAccess({ employee }: { employee: EmployeeDto }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [roleDraft, setRoleDraft] = useState<EmployeeRole | null>(null);
  const [dialog, setDialog] = useState<
    'password' | 'pin' | 'deactivate' | null
  >(null);
  const passwordButton = useRef<HTMLButtonElement>(null);
  const pinButton = useRef<HTMLButtonElement>(null);
  const statusButton = useRef<HTMLButtonElement>(null);
  const statusToFocus = useRef<boolean | null>(null);
  const saveRole = useMutation({
    mutationFn: (role: EmployeeRole) =>
      api.updateEmployee(employee.id, { role }),
    onSuccess: async (updated) => {
      await refreshEmployee(queryClient, updated);
      setRoleDraft(null);
    },
  });
  const changeStatus = useMutation({
    mutationFn: (active: boolean) =>
      active
        ? api.reactivateEmployee(employee.id)
        : api.deactivateEmployee(employee.id),
    onSuccess: async (updated) => {
      statusToFocus.current = updated.isActive;
      await refreshEmployee(queryClient, updated);
      setDialog(null);
    },
  });
  useEffect(() => {
    if (changeStatus.isSuccess && statusToFocus.current === employee.isActive) {
      statusButton.current?.focus();
      statusToFocus.current = null;
    }
  }, [changeStatus.isSuccess, employee.isActive]);
  const name = `${employee.firstName} ${employee.lastName}`;

  return (
    <div className="space-y-4">
      <form
        className="space-y-3"
        onChange={() => {
          if (saveRole.isSuccess) saveRole.reset();
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (roleDraft && roleDraft !== employee.role && !saveRole.isPending)
            saveRole.mutate(roleDraft);
        }}
      >
        <fieldset disabled={saveRole.isPending} className="min-w-0 sm:max-w-xs">
          <EmployeeRoleField
            value={roleDraft ?? employee.role}
            onChange={setRoleDraft}
          />
        </fieldset>
        <FormFeedback error={saveRole.error} saved={saveRole.isSuccess} />
        <Button
          variant="outline"
          type="submit"
          disabled={
            !roleDraft || roleDraft === employee.role || saveRole.isPending
          }
        >
          {t(saveRole.isPending ? 'common.saving' : 'employeeProfile.saveRole')}
        </Button>
      </form>
      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button
          variant="outline"
          ref={passwordButton}
          onClick={() => setDialog('password')}
        >
          {t('employees.password')}
        </Button>
        <Button
          variant="outline"
          ref={pinButton}
          onClick={() => setDialog('pin')}
        >
          {t('terminalPin.manage')}
        </Button>
        {employee.isActive ? (
          <Dialog
            open={dialog === 'deactivate'}
            onOpenChange={(open) => {
              if (changeStatus.isPending) return;
              changeStatus.reset();
              setDialog(open ? 'deactivate' : null);
            }}
          >
            <DialogTrigger asChild>
              <Button ref={statusButton} variant="destructive">
                {t('common.deactivate')}
              </Button>
            </DialogTrigger>
            <DialogContent className="grid-cols-1 w-[calc(100%-1rem)] max-w-md max-h-[calc(100dvh-1rem)] overflow-y-auto p-4 [overflow-wrap:anywhere] sm:p-6">
              <DialogHeader className="pr-6">
                <DialogTitle>
                  {t('employees.deactivateConfirm', { name })}
                </DialogTitle>
                <DialogDescription>
                  {t('employeeProfile.deactivateImpact', { name })}
                </DialogDescription>
              </DialogHeader>
              {changeStatus.isError && (
                <Alert variant="destructive">
                  <AlertDescription>
                    {errorMessage(
                      changeStatus.error,
                      t('employeeProfile.statusFailed'),
                    )}
                  </AlertDescription>
                </Alert>
              )}
              <DialogFooter className="gap-2">
                <Button
                  variant="outline"
                  disabled={changeStatus.isPending}
                  onClick={() => setDialog(null)}
                >
                  {t('common.cancel')}
                </Button>
                <Button
                  variant="destructive"
                  disabled={changeStatus.isPending}
                  onClick={() => changeStatus.mutate(false)}
                >
                  {t(
                    changeStatus.isPending
                      ? 'common.saving'
                      : 'common.deactivate',
                  )}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ) : (
          <Button
            ref={statusButton}
            variant="outline"
            disabled={changeStatus.isPending}
            onClick={() => changeStatus.mutate(true)}
          >
            {t(changeStatus.isPending ? 'common.saving' : 'common.reactivate')}
          </Button>
        )}
      </div>
      {!employee.isActive && changeStatus.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            {errorMessage(
              changeStatus.error,
              t('employeeProfile.statusFailed'),
            )}
          </AlertDescription>
        </Alert>
      )}
      {dialog === 'password' && (
        <PasswordDialog
          employee={employee}
          onClose={() => setDialog(null)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            passwordButton.current?.focus();
          }}
        />
      )}
      {dialog === 'pin' && (
        <TerminalPinDialog
          employee={employee}
          onClose={() => setDialog(null)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            pinButton.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function PasswordDialog({
  employee,
  onClose,
  onCloseAutoFocus,
}: {
  employee: EmployeeDto;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const set = useMutation({
    mutationFn: () => api.setEmployeePassword(employee.id, password),
    onSuccess: () => setPassword(''),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        onCloseAutoFocus={onCloseAutoFocus}
        className="grid-cols-1 w-[calc(100%-1rem)] max-w-md max-h-[calc(100dvh-1rem)] overflow-y-auto p-4 [overflow-wrap:anywhere] sm:p-6"
      >
        <DialogHeader className="pr-6">
          <DialogTitle>{t('employees.password')}</DialogTitle>
          <DialogDescription>
            {t('employees.passwordFor', {
              name: `${employee.firstName} ${employee.lastName}`,
              email: employee.email,
            })}
          </DialogDescription>
        </DialogHeader>
        {set.isSuccess ? (
          <>
            <Alert>
              <AlertDescription>
                {t('employees.passwordUpdated')}
              </AlertDescription>
            </Alert>
            <DialogFooter>
              <Button variant="ghost" onClick={onClose}>
                {t('common.close')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className="min-w-0 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (password.length >= 8 && !set.isPending) set.mutate();
            }}
          >
            <fieldset disabled={set.isPending} className="min-w-0">
              <EmployeeField
                label={t('employees.newPassword')}
                value={password}
                onChange={setPassword}
                type="password"
              />
            </fieldset>
            {set.isError && (
              <Alert variant="destructive">
                <AlertDescription>
                  {errorMessage(set.error, t('employees.passwordFailed'))}
                </AlertDescription>
              </Alert>
            )}
            <DialogFooter className="gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={password.length < 8 || set.isPending}
              >
                {t(
                  set.isPending
                    ? 'employees.passwordSetting'
                    : 'employees.passwordSet',
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
