import { useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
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
  type CockpitAttendanceDto,
  type TimeEntryDto,
  type UpdateTimeEntryPayload,
} from '../../api/client';
import { useCurrentUser } from '../../app/auth';
import { useI18n } from '../../app/i18n';
import { useOnline } from '../../app/use-online';
import { refreshTeamCockpit } from './cache';

const selectClass =
  'w-full min-w-0 rounded-md border border-input bg-background p-2 text-sm';

export function CockpitRunningBooking({
  employeeId,
  booking,
  stale,
}: {
  employeeId: string;
  stale: boolean;
  booking: NonNullable<CockpitAttendanceDto['openEntry']>;
}) {
  const { t } = useI18n();
  const user = useCurrentUser();
  const online = useOnline();
  const qc = useQueryClient();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useQuery({
    queryKey: [
      'team-cockpit',
      user.id,
      user.role,
      'live-booking',
      employeeId,
      booking.id,
    ],
    queryFn: async () => {
      const entries = await api.timeEntries(
        employeeId,
        booking.clockIn,
        booking.clockIn,
      );
      return (
        entries.find(
          (entry): entry is TimeEntryDto & { revision: number } =>
            entry.id === booking.id &&
            entry.employeeId === employeeId &&
            entry.clockOut === null &&
            !entry.voidedAt &&
            entry.status === 'Open' &&
            typeof entry.revision === 'number',
        ) ?? null
      );
    },
    enabled: open && online,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const targets = useQuery({
    queryKey: [
      'team-cockpit',
      user.id,
      user.role,
      'booking-targets',
      employeeId,
    ],
    queryFn: () => api.teamCockpitBookingTargets(employeeId),
    enabled: open && online,
    retry: false,
  });
  const [failed, setFailed] = useState(false);
  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: (payload: UpdateTimeEntryPayload) =>
      api.updateTimeEntry(booking.id, payload),
    onSuccess: async () => {
      setOpen(false);
      await refreshTeamCockpit(qc);
    },
    onError: (error) => {
      if (
        error instanceof ApiError &&
        [401, 403, 404, 409].includes(error.status)
      ) {
        setFailed(true);
        void qc.invalidateQueries({
          queryKey: ['team-cockpit', user.id, user.role, 'overview'],
        });
      }
    },
  });
  const close = () => {
    if (!mutation.isPending) setOpen(false);
  };
  return (
    <>
      <Button
        ref={trigger}
        type="button"
        variant="outline"
        size="sm"
        disabled={!online || stale}
        onClick={() => {
          mutation.reset();
          setFailed(false);
          void timer.refetch();
          setOpen(true);
        }}
      >
        {t('cockpit.editRunningBooking')}
      </Button>
      <Dialog open={open} onOpenChange={(value) => !value && close()}>
        <DialogContent
          className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] grid-cols-1 overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            trigger.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('cockpit.editRunningBooking')}</DialogTitle>
            <DialogDescription>
              {t('cockpit.editRunningBookingDescription')}
            </DialogDescription>
          </DialogHeader>
          {failed || timer.isError || targets.isError || timer.data === null ? (
            <p role="alert">{t('cockpit.runningBookingUnavailable')}</p>
          ) : !online ? (
            <p role="alert">{t('booking.offlineDescription')}</p>
          ) : timer.data && targets.data ? (
            <AllocationForm
              entry={timer.data}
              projects={targets.data}
              saving={mutation.isPending}
              refreshing={stale || timer.isFetching || targets.isFetching}
              submitFailed={mutation.isError}
              onSubmit={(payload) => mutation.mutate(payload)}
              onClose={close}
            />
          ) : (
            <p role="status">{t('common.loading')}</p>
          )}
          {(failed ||
            timer.isError ||
            targets.isError ||
            timer.data === null ||
            !online) && (
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                {t('common.cancel')}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function AllocationForm({
  entry,
  projects,
  saving,
  refreshing,
  submitFailed,
  onSubmit,
  onClose,
}: {
  entry: TimeEntryDto & { revision: number };
  projects: BookableProjectDto[];
  saving: boolean;
  refreshing: boolean;
  submitFailed: boolean;
  onSubmit: (payload: UpdateTimeEntryPayload) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const user = useCurrentUser();
  const prefix = useId();
  const [revision] = useState(entry.revision);
  const stale = revision !== entry.revision;
  const [projectId, setProjectId] = useState(entry.projectId ?? '');
  const [orderId, setOrderId] = useState(entry.serviceOrderId ?? '');
  const [catalogId, setCatalogId] = useState(entry.activityId ?? '');
  const [description, setDescription] = useState(entry.activity ?? '');
  const project = projects.find((item) => item.id === projectId);
  const order = project?.serviceOrders.find((item) => item.id === orderId);
  const catalog = useQuery({
    queryKey: [
      'time-entry-activity-options',
      user.id,
      user.role,
      entry.id,
      projectId,
    ],
    queryFn: () => api.timeEntryActivityOptions(entry.id, projectId),
    enabled: !!project,
    retry: false,
  });
  const options = catalog.data ?? [];
  const selectedCatalog = options.find((item) => item.id === catalogId);
  const targetChanged =
    projectId !== (entry.projectId ?? '') ||
    orderId !== (entry.serviceOrderId ?? '');
  const catalogChanged = catalogId !== (entry.activityId ?? '');
  const cleanDescription = description.trim();
  const descriptionChanged =
    cleanDescription !== (entry.activity?.trim() ?? '');
  const validTarget =
    projectId === '' ||
    (!!project && (project.serviceOrders.length ? !!order : orderId === ''));
  const ready =
    (targetChanged || catalogChanged || descriptionChanged) &&
    (!targetChanged || validTarget) &&
    (!catalogChanged || !catalogId || !!selectedCatalog);

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!saving && !refreshing && !stale && ready) {
          onSubmit({
            revision: entry.revision,
            ...(targetChanged && {
              projectId: projectId || null,
              serviceOrderId: orderId || null,
            }),
            ...(catalogChanged && { activityId: catalogId || null }),
            ...(descriptionChanged && { activity: cleanDescription || null }),
          });
        }
      }}
    >
      <div className="space-y-1">
        <Label htmlFor={`${prefix}-project`}>{t('common.project')}</Label>
        <select
          id={`${prefix}-project`}
          className={selectClass}
          value={projectId}
          disabled={saving || stale}
          onChange={(event) => {
            const next = event.target.value;
            const original = next === (entry.projectId ?? '');
            setProjectId(next);
            setOrderId(original ? (entry.serviceOrderId ?? '') : '');
            setCatalogId(original ? (entry.activityId ?? '') : '');
          }}
        >
          <option value="">{t('booking.noProject')}</option>
          {projectId && !project && (
            <option value={projectId} disabled>
              {entry.projectName ?? entry.projectCode}
            </option>
          )}
          {projects.map(({ id, code, name }) => (
            <option key={id} value={id}>
              {code} · {name}
            </option>
          ))}
        </select>
      </div>
      {(!!project?.serviceOrders.length || orderId) && (
        <div className="space-y-1">
          <Label htmlFor={`${prefix}-order`}>{t('booking.serviceOrder')}</Label>
          <select
            id={`${prefix}-order`}
            className={selectClass}
            value={orderId}
            disabled={saving || stale}
            onChange={(event) => setOrderId(event.target.value)}
          >
            <option value="">{t('booking.chooseOrder')}</option>
            {orderId && !order && (
              <option value={orderId} disabled>
                {entry.serviceOrderTitle ?? entry.serviceOrderNo}
              </option>
            )}
            {project?.serviceOrders.map(({ id, orderNo, title }) => (
              <option key={id} value={id}>
                {orderNo} · {title}
              </option>
            ))}
          </select>
        </div>
      )}
      {(options.length > 0 || catalogId) && (
        <div className="space-y-1">
          <Label htmlFor={`${prefix}-catalog`}>
            {t('booking.catalogActivity')}
          </Label>
          <select
            id={`${prefix}-catalog`}
            className={selectClass}
            value={catalogId}
            disabled={saving || stale}
            onChange={(event) => setCatalogId(event.target.value)}
          >
            <option value="">{t('booking.noCatalogActivity')}</option>
            {catalogId && !selectedCatalog && (
              <option value={catalogId} disabled>
                {entry.catalogActivityName ??
                  t('booking.unavailableCatalogActivity')}
              </option>
            )}
            {options.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor={`${prefix}-activity`}>
          {t('booking.activityForReport')}
        </Label>
        <Input
          id={`${prefix}-activity`}
          disabled={saving || stale}
          value={description}
          maxLength={500}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
      {stale && <p role="alert">{t('cockpit.runningBookingUnavailable')}</p>}
      {submitFailed && !stale && <p role="alert">{t('common.saveFailed')}</p>}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={saving}
          onClick={onClose}
        >
          {t('common.cancel')}
        </Button>
        <Button
          type="submit"
          disabled={saving || refreshing || stale || !ready}
        >
          {t(saving ? 'common.saving' : 'common.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}
