import { useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type WorkingTimeCorrectionTargetDto } from '../../api/client';
import { useI18n } from '../../app/i18n';
import { useOnline } from '../../app/use-online';
import {
  formatZonedDateTime,
  zonedDateTimeCandidates,
  zonedUtcOffsetLabel,
} from '../../lib/iana-date-time';
import { ZonedInput } from '../shared/ZonedInput';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Label } from '../ui/label';

export type PromptBooking = WorkingTimeCorrectionTargetDto & {
  employeeId: string;
  employeeName: string;
  targetTimeEntryId: string;
  timeZone: string;
  trigger: HTMLButtonElement;
};

function useSuggestedTime(original: string, timeZone: string) {
  const [value, setValue] = useState(() =>
    formatZonedDateTime(original, timeZone),
  );
  // An unchanged instant already identifies the correct side of a DST fold.
  const [choice, setChoice] = useState(original);
  const candidates = useMemo(
    () => zonedDateTimeCandidates(value, timeZone),
    [value, timeZone],
  );
  return {
    iso:
      candidates.length === 1
        ? candidates[0]
        : candidates.find((candidate) => candidate === choice),
    input: {
      value,
      choice,
      timeZone,
      onChoose: setChoice,
      onChange: (next: string) => {
        setValue(next);
        setChoice('');
      },
    },
  };
}

export function CorrectionPromptDialog({
  booking,
  onClose,
}: {
  booking: PromptBooking;
  onClose: () => void;
}) {
  const { t, formatDateTime } = useI18n();
  const qc = useQueryClient();
  const id = useId();
  const online = useOnline();
  const locked = useRef(false);
  const {
    timeZone,
    employeeName,
    employeeId,
    targetTimeEntryId,
    revision,
    clockIn,
    clockOut,
  } = booking;
  const [reason, setReason] = useState('');
  const [suggest, setSuggest] = useState(false);
  const start = useSuggestedTime(clockIn, timeZone);
  const end = useSuggestedTime(clockOut, timeZone);
  const invalidOrder =
    suggest &&
    start.iso &&
    end.iso &&
    (Date.parse(end.iso) <= Date.parse(start.iso) ||
      Date.parse(end.iso) > Date.now());
  const valid =
    online &&
    !!reason.trim() &&
    reason.length <= 2000 &&
    (!suggest || (start.iso && end.iso && !invalidOrder));
  const refresh = () =>
    Promise.all(
      ['working-time-report', 'requests', 'team-cockpit'].map((key) =>
        qc.invalidateQueries({ queryKey: [key] }),
      ),
    );
  const send = useMutation({
    mutationFn: () =>
      api.createCorrectionPrompt({
        employeeId,
        targetTimeEntryId,
        expectedTargetRevision: revision,
        reason: reason.trim(),
        ...(suggest ? { suggestedFrom: start.iso, suggestedTo: end.iso } : {}),
      }),
    onSuccess: async () => {
      await refresh();
      onClose();
    },
    onError: async (error: Error & { status?: number }) => {
      if (error.status === 403 || error.status === 409) await refresh();
      locked.current = false;
    },
  });
  const status = send.error?.status;
  const errorLabel =
    status === 409
      ? 'correction.conflict'
      : status === 403
        ? 'correction.forbidden'
        : status === 400
          ? 'correction.invalid'
          : 'correction.failed';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !locked.current) onClose();
      }}
    >
      <DialogContent
        className="max-h-[92dvh] w-[calc(100%-1rem)] gap-3 overflow-y-auto rounded-lg p-4 sm:p-6"
        showCloseButton={!send.isPending}
        onCloseAutoFocus={(event) => {
          if (booking.trigger.isConnected) {
            event.preventDefault();
            booking.trigger.focus();
          }
        }}
      >
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t('correction.requestAction')}</DialogTitle>
          <DialogDescription>{t('correction.nonBinding')}</DialogDescription>
        </DialogHeader>
        <div className="min-w-0 rounded-md bg-muted p-3 text-sm [overflow-wrap:anywhere]">
          <p className="font-medium">{employeeName}</p>
          <p className="mt-1">
            {t('correction.originalBooking')} · {timeZone}
          </p>
          {[clockIn, clockOut].map((instant) => (
            <time
              key={instant}
              dateTime={instant}
              className="block tabular-nums"
            >
              {formatDateTime(instant, timeZone)} (
              {zonedUtcOffsetLabel(instant, timeZone)})
            </time>
          ))}
        </div>
        <form
          className="min-w-0 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid || locked.current) return;
            locked.current = true;
            send.mutate();
          }}
        >
          <fieldset disabled={send.isPending} className="min-w-0 space-y-3">
            <div className="space-y-1">
              <Label htmlFor={id}>{t('common.reason')}</Label>
              <textarea
                id={id}
                className="block min-h-20 w-full rounded-md border border-input bg-background p-2 text-sm"
                required
                maxLength={2000}
                value={reason}
                aria-describedby={id + '-hint'}
                onChange={(event) => setReason(event.target.value)}
              />
              <p id={id + '-hint'} className="text-sm text-muted-foreground">
                {t('correction.reasonHint')}
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={suggest}
                onChange={(event) => setSuggest(event.target.checked)}
              />
              {t('correction.suggestToggle')}
            </label>
            {suggest && (
              <>
                <p className="text-sm text-muted-foreground">
                  {t('correction.suggestHint')} ({timeZone})
                </p>
                <ZonedInput
                  id={id + '-start'}
                  label={t('correction.suggestedFrom')}
                  {...start.input}
                />
                <ZonedInput
                  id={id + '-end'}
                  label={t('correction.suggestedTo')}
                  {...end.input}
                />
                {invalidOrder && (
                  <p role="alert" className="text-sm text-destructive">
                    {t('correction.suggestionOrder')}
                  </p>
                )}
              </>
            )}
          </fieldset>
          {!online && <p role="status">{t('common.offline')}</p>}
          {send.isError && (
            <p role="alert" className="text-sm text-destructive">
              {t(errorLabel)}
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={send.isPending}
              onClick={onClose}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={!valid || send.isPending}>
              {t(send.isPending ? 'correction.saving' : 'correction.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
