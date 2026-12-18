import { useMemo } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useI18n } from '@/app/i18n';
import {
  zonedDateTimeCandidates,
  zonedUtcOffsetLabel,
} from '@/lib/iana-date-time';

const selectClass =
  'flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm';

/**
 * Wall-clock time input that resolves to a real instant in the declared
 * server zone (never the browser zone). DST gaps and ambiguous folds are
 * surfaced so the caller must choose an explicit instant; a unique match
 * resolves automatically and shows its actual ISO instant.
 */
export function ZonedInput({
  id,
  label,
  timeZone,
  value,
  choice,
  onChange,
  onChoose,
}: {
  id: string;
  label: string;
  timeZone: string;
  value: string;
  choice: string;
  onChange: (value: string) => void;
  onChoose: (value: string) => void;
}) {
  const { t } = useI18n();
  const candidates = useMemo(
    () => zonedDateTimeCandidates(value, timeZone),
    [value, timeZone],
  );
  const iso =
    candidates.length === 1
      ? candidates[0]
      : candidates.includes(choice)
        ? choice
        : '';
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="datetime-local"
        step="0.001"
        required
        value={value}
        aria-describedby={`${id}-help`}
        aria-invalid={!!value && !iso}
        onChange={(event) => onChange(event.target.value)}
      />
      <div id={`${id}-help`} className="text-sm text-muted-foreground">
        {value && candidates.length === 0 && (
          <p role="alert">{t('cockpitProxy.gap')}</p>
        )}
        {candidates.length > 1 && (
          <>
            <p>{t('cockpitProxy.fold')}</p>
            <Label htmlFor={`${id}-choice`}>
              {t('cockpitProxy.occurrence', { field: label })}
            </Label>
            <select
              id={`${id}-choice`}
              required
              className={selectClass}
              value={iso}
              onChange={(e) => onChoose(e.target.value)}
            >
              <option value="">{t('cockpitProxy.chooseOccurrence')}</option>
              {candidates.map((candidate) => (
                <option key={candidate} value={candidate}>
                  {zonedUtcOffsetLabel(candidate, timeZone)} · {candidate}
                </option>
              ))}
            </select>
          </>
        )}
        {iso && <p>{t('cockpitProxy.instant', { iso })}</p>}
      </div>
    </div>
  );
}
