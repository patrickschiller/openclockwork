import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type TeamCockpitDto } from '../../api/client';
import { useI18n } from '../../app/i18n';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function TrackingDateForm({ date }: { date?: string }) {
  const { t } = useI18n();
  const cache = useQueryClient();
  const [value, setValue] = useState(date ?? '');
  const save = useMutation({
    mutationFn: api.setTrackingStart,
    onSuccess: async () => {
      await Promise.all(
        ['team-cockpit', 'working-time-report', 'account'].map((key) =>
          cache.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(value || null);
      }}
    >
      <label htmlFor="tracking-start">{t('tracking.label')}</label>
      <p className="text-sm text-muted-foreground">{t('tracking.hint')}</p>
      <div className="flex flex-wrap gap-2">
        <Input
          className="max-w-48"
          type="date"
          id="tracking-start"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            save.reset();
          }}
          disabled={save.isPending}
        />
        <Button
          type="submit"
          disabled={save.isPending || value === (date ?? '')}
        >
          {t('tracking.save')}
        </Button>
      </div>
      {save.isError && <p role="alert">{t('tracking.failed')}</p>}
    </form>
  );
}

export function TrackingPreview({
  tracking,
  employeeId,
}: {
  tracking: NonNullable<TeamCockpitDto['trackingStart']>;
  employeeId?: string;
}) {
  const { t, formatDate } = useI18n();
  const rows = tracking.coverage.filter(
    (e) => !employeeId || employeeId === e.employeeId,
  );
  return (
    <div className="space-y-1 text-sm">
      <p className="font-medium">
        {t('tracking.start', { date: formatDate(tracking.date) })}
      </p>
      {rows.length > 0 && (
        <details>
          <summary className="cursor-pointer">
            {t('tracking.preview', { date: formatDate(tracking.monthEnd) })} ·{' '}
            {rows.some((e) => e.unknownDates.length)
              ? t('tracking.gap')
              : t('tracking.covered')}
          </summary>
          <ul>
            {rows.map((e) => (
              <li key={e.employeeId}>
                {e.employeeName}:{' '}
                {e.unknownDates.length ? (
                  <span className="text-destructive">
                    {t('tracking.gap')}:{' '}
                    {e.unknownDates.map((d) => formatDate(d)).join(', ')}
                  </span>
                ) : (
                  t('tracking.covered')
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
