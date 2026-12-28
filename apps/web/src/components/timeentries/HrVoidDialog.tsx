import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type WorkingTimeReportRowDto } from '../../api/client';
import { useI18n } from '../../app/i18n';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { OriginalInterval } from './DurationReview';
import { refreshTimeEntryApprovals } from './TimeEntryApprovals';

export type VoidBooking = NonNullable<WorkingTimeReportRowDto['voidTarget']> & {
  id: string;
  employeeName: string;
  timeZone: string;
};

export function HrVoidDialog({
  booking,
  onClose,
}: {
  booking: VoidBooking;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const cancel = useMutation({
    mutationFn: () =>
      api.voidApprovedTeamEntry(booking.id, {
        revision: booking.revision,
        reason: reason.trim(),
        confirmed,
      }),
    onSuccess: async () => {
      await refreshTimeEntryApprovals(qc);
      onClose();
    },
    onError: () => refreshTimeEntryApprovals(qc),
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !cancel.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('hrVoid.action')}</DialogTitle>
          <DialogDescription>{t('hrVoid.effect')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1 rounded-md bg-muted p-3">
          <p className="font-semibold">{booking.employeeName}</p>
          <OriginalInterval
            from={booking.clockIn}
            to={booking.clockOut}
            timeZone={booking.timeZone}
            elapsedMs={
              Date.parse(booking.clockOut) - Date.parse(booking.clockIn)
            }
          />
        </div>
        <label className="space-y-2 text-sm font-medium">
          {t('hrVoid.reason')}
          <textarea
            className="block w-full rounded-md border bg-background p-2"
            required
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <label className="flex gap-2 text-sm">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          {t('hrVoid.confirm')}
        </label>
        {cancel.isError && (
          <p role="alert" className="text-sm text-destructive">
            {t('hrVoid.failed')}
          </p>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={cancel.isPending}
            onClick={onClose}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="destructive"
            disabled={
              !reason.trim() || !confirmed || cancel.isPending || cancel.isError
            }
            onClick={() => cancel.mutate()}
          >
            {t('hrVoid.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
