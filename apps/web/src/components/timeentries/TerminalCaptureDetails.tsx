import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  api,
  type ReviewTerminalCapturePayload,
  type TerminalCaptureDto,
} from '../../api/client';
import { useI18n } from '../../app/i18n';

type ReviewTarget = { id: string; revision: number };

export function TerminalCaptureDetails({
  capture,
  review,
  timeZone,
}: {
  capture: TerminalCaptureDto;
  review?: ReviewTarget;
  timeZone?: string;
}) {
  const { t, formatDateTime } = useI18n();
  const pendingPause =
    capture.originalClockOut &&
    capture.pauses.find((pause) => pause.assessedEnd === null);
  const reviewStart =
    capture.startFinding === 'early' || capture.startFinding === 'ambiguous';
  const startFinding =
    capture.startFinding && t(`terminalBreaks.finding.${capture.startFinding}`);
  const stamps = (from: string, to: string | null) =>
    [from, to]
      .filter((instant): instant is string => Boolean(instant))
      .map((instant) => formatDateTime(instant, timeZone))
      .join(' – ');

  return (
    <details className="mt-1 max-w-sm text-xs">
      <summary className="cursor-pointer font-medium">
        {t('terminalBreaks.details')}
        {startFinding && (
          <span className="ml-2 text-muted-foreground">{startFinding}</span>
        )}
        {pendingPause && (
          <span className="ml-2 text-destructive">
            {t('terminalBreaks.missing')}
          </span>
        )}
      </summary>
      <div className="mt-2 space-y-2 rounded-md border p-2">
        <p>
          {t('terminalBreaks.original')} ·{' '}
          {stamps(capture.originalClockIn, capture.originalClockOut)}
        </p>
        {capture.assessedClockIn !== capture.originalClockIn && (
          <p>
            {t('terminalBreaks.assessed')} ·{' '}
            {stamps(capture.assessedClockIn, capture.originalClockOut)}
          </p>
        )}
        {capture.pauses.length > 0 ? (
          <ul className="space-y-2">
            {capture.pauses.map((pause) => (
              <li key={pause.originalStart} className="border-l pl-2">
                <p>
                  {t('terminalBreaks.original')} ·{' '}
                  {stamps(pause.originalStart, pause.originalEnd)}
                </p>
                {pause.correctedEnd && (
                  <p>
                    {t('terminalBreaks.corrected')} ·{' '}
                    {formatDateTime(pause.correctedEnd, timeZone)}
                  </p>
                )}
                {pause.assessedEnd ? (
                  <p>
                    {t('terminalBreaks.assessed')} ·{' '}
                    {stamps(pause.assessedStart, pause.assessedEnd)}
                    {pause.outsideTolerance &&
                      ` · ${t('terminalBreaks.outsideTolerance')}`}
                  </p>
                ) : (
                  <p>
                    {t(
                      capture.originalClockOut
                        ? 'terminalBreaks.missing'
                        : 'terminalBreaks.open',
                    )}
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          capture.originalClockOut && <p>{t('terminalBreaks.noPauses')}</p>
        )}
        {review && (reviewStart || pendingPause) && (
          <TerminalCaptureReview
            target={review}
            reviewStart={reviewStart}
            pauseStart={pendingPause ? pendingPause.originalStart : undefined}
            clockOut={capture.originalClockOut}
          />
        )}
      </div>
    </details>
  );
}

function TerminalCaptureReview({
  target,
  reviewStart,
  pauseStart,
  clockOut,
}: {
  target: ReviewTarget;
  reviewStart: boolean;
  pauseStart?: string;
  clockOut: string | null;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [start, setStart] =
    useState<ReviewTerminalCapturePayload['startDecision']>();
  const [minutes, setMinutes] = useState('');
  const [reason, setReason] = useState('');
  const pauseEnd =
    pauseStart && minutes !== ''
      ? Date.parse(pauseStart) + Math.round(Number(minutes) * 60_000)
      : undefined;
  const validEnd =
    pauseEnd !== undefined &&
    Boolean(
      pauseStart &&
      clockOut &&
      pauseEnd > Date.parse(pauseStart) &&
      pauseEnd <= Date.parse(clockOut),
    );
  const valid =
    reason.trim().length > 0 &&
    Boolean((reviewStart && start) || validEnd) &&
    (minutes === '' || validEnd);
  const save = useMutation({
    mutationFn: () =>
      api.reviewTerminalCapture(target.id, {
        revision: target.revision,
        reason: reason.trim(),
        ...(reviewStart && start ? { startDecision: start } : {}),
        ...(validEnd && pauseEnd !== undefined
          ? { pauseEnd: new Date(pauseEnd).toISOString() }
          : {}),
      }),
    onSuccess: async () => {
      setStart(undefined);
      setMinutes('');
      setReason('');
      await Promise.all(
        [
          'working-time-report',
          'time-entries',
          'account',
          'time-entry-approvals',
        ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
    },
  });

  return (
    <form
      className="space-y-2 border-t pt-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save.mutate();
      }}
    >
      {reviewStart && (
        <label className="grid gap-1">
          {t('terminalBreaks.assessed')}
          <select
            className="rounded-md border bg-background px-2 py-1"
            value={start ?? ''}
            onChange={(e) =>
              setStart(
                (e.target.value ||
                  undefined) as ReviewTerminalCapturePayload['startDecision'],
              )
            }
          >
            <option value="">{t('terminalBreaks.noStartDecision')}</option>
            <option value="confirm-assessed">
              {t('terminalBreaks.confirmAssessed')}
            </option>
            <option value="use-original">
              {t('terminalBreaks.creditOriginal')}
            </option>
          </select>
        </label>
      )}
      {pauseStart && (
        <label className="grid gap-1">
          {t('terminalBreaks.pauseDuration')}
          <Input
            type="number"
            min={0}
            step="any"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </label>
      )}
      <label className="grid gap-1">
        {t('terminalBreaks.reason')}
        <Input
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {save.isError && (
        <Alert variant="destructive">
          <AlertDescription>{t('terminalBreaks.saveError')}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" size="sm" disabled={!valid || save.isPending}>
        {t('terminalBreaks.review')}
      </Button>
    </form>
  );
}
