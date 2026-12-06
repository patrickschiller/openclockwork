import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api, ApiError, type RequestDto } from '../api/client';
import { useCurrentUser } from '../app/auth';
import { useI18n } from '../app/i18n';
import { useInstallation } from '../app/installation';
import { formatZonedDateTime } from '../lib/iana-date-time';
import { refreshTeamCockpit } from './team-cockpit/cache';

export function useVacationCancellationDate() {
  const { data } = useInstallation();
  return data?.timeZone
    ? formatZonedDateTime(new Date().toISOString(), data.timeZone).slice(0, 10)
    : undefined;
}

export function canCancelVacation(request: RequestDto, today?: string) {
  if (request.type !== 'Vacation') return false;
  switch (request.workflowState) {
    case 'Submitted':
    case 'PendingSubstitute':
    case 'PendingManager':
    case 'PendingHr':
      return true;
    case 'Approved':
      return today !== undefined && request.from.slice(0, 10) > today;
    default:
      return false;
  }
}

export function VacationCancellationDialog({
  request,
  onClose,
  onCancelled,
}: {
  request: RequestDto;
  onClose: () => void;
  onCancelled: () => void;
}) {
  const actor = useCurrentUser();
  const { t, formatDate, enumLabel } = useI18n();
  const qc = useQueryClient();
  const closeButton = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const cancellation = useMutation({
    mutationFn: () =>
      api.cancelRequest(request.id, actor.id, undefined, request.updatedAt),
    onSuccess: async () => {
      await refreshTeamCockpit(qc);
      onCancelled();
    },
    onError: async (cause) => {
      if (cause instanceof ApiError && [403, 404, 409].includes(cause.status)) {
        await refreshTeamCockpit(qc);
      }
    },
    onSettled: () => {
      submitting.current = false;
    },
  });
  const status =
    cancellation.error instanceof ApiError
      ? cancellation.error.status
      : undefined;
  const mustReopen = status === 403 || status === 404 || status === 409;
  const errorLabel =
    status === 409
      ? 'requests.vacationCancelConflict'
      : mustReopen
        ? 'requests.vacationCancelForbidden'
        : 'requests.vacationCancelFailed';

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !submitting.current && onClose()}
    >
      <DialogContent
        showCloseButton={false}
        aria-busy={cancellation.isPending}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          closeButton.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('requests.vacationCancelTitle')}</DialogTitle>
          <DialogDescription>
            {t('requests.vacationCancelSubject', {
              employee:
                request.employeeName ||
                (request.employeeId === actor.id
                  ? `${actor.firstName} ${actor.lastName}`
                  : t('requests.unknownActor')),
              from: formatDate(request.from.slice(0, 10)),
              to: formatDate(request.to.slice(0, 10)),
              status: enumLabel(request.workflowState),
            })}
          </DialogDescription>
        </DialogHeader>
        {cancellation.isError && (
          <Alert variant="destructive">
            <AlertDescription>{t(errorLabel)}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button
            ref={closeButton}
            variant="outline"
            disabled={cancellation.isPending}
            onClick={onClose}
          >
            {t(mustReopen ? 'common.close' : 'common.cancel')}
          </Button>
          <Button
            variant="destructive"
            disabled={mustReopen || cancellation.isPending}
            onClick={() => {
              if (submitting.current) return;
              submitting.current = true;
              cancellation.mutate();
            }}
          >
            {t('requests.vacationCancelAction')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
