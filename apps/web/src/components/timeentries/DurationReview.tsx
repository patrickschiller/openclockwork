import { useState } from 'react';
import { useI18n } from '../../app/i18n';
import type { DurationWarningDto } from '../../api/client';

export function OriginalInterval({
  from,
  to,
  timeZone,
  elapsedMs,
}: {
  from: string;
  to: string;
  timeZone: string;
  elapsedMs: number;
}) {
  const { languageTag, t } = useI18n();
  const format = new Intl.DateTimeFormat(languageTag, {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'shortOffset',
  });
  const hours = Math.floor(elapsedMs / 3600000);
  const minutes = Math.floor(elapsedMs / 60000) % 60;
  const seconds = (elapsedMs % 60000) / 1000;
  return (
    <div className="space-y-1 text-sm tabular-nums">
      <p>
        {format.format(new Date(from))} – {format.format(new Date(to))}
      </p>
      <p>
        {timeZone} ·{' '}
        {t('duration.total', {
          hours,
          minutes,
          seconds: seconds.toLocaleString(languageTag),
        })}
      </p>
    </div>
  );
}

export function useDurationReview(
  warning: DurationWarningDto | undefined,
  from: string,
  to: string | null,
) {
  const [checked, setChecked] = useState<string>();
  const { t } = useI18n();
  // A refetch can replace the interval or advance the same row to HR.
  const confirmed = !!warning && checked === warning.confirmation;
  return {
    blocked: !!warning && !confirmed,
    confirmation: confirmed ? checked : undefined,
    control: warning && to && (
      <div
        role="alert"
        className="my-2 space-y-2 rounded-md border border-amber-500 bg-amber-50 p-3 text-amber-950 dark:bg-amber-950 dark:text-amber-50"
      >
        <p className="font-semibold">{t('duration.warning')}</p>
        <OriginalInterval from={from} to={to} {...warning} />
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={confirmed}
            onChange={(event) =>
              setChecked(
                event.target.checked ? warning.confirmation : undefined,
              )
            }
          />
          {t('duration.confirm')}
        </label>
      </div>
    ),
  };
}
