import { useEffect, useRef, useState } from 'react';
import { Delete } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '../app/i18n';
import type { KioskQuantityPrompt } from '../api/terminal-device';

/** No native keyboard, browser form history, account identity or query cache. */
export function KioskQuantityPad({
  segment,
  seconds,
  timeZone,
  onSubmit,
}: {
  segment: Omit<KioskQuantityPrompt, 'permission'>;
  seconds: number;
  timeZone?: string;
  onSubmit: (quantity: number | null) => void;
}) {
  const { t, languageTag } = useI18n();
  const [digits, setDigits] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const valid = Number(digits) > 0 && Number(digits) <= 2147483647;
  const stamp = new Intl.DateTimeFormat(languageTag, {
    timeZone,
    dateStyle: 'short',
    timeStyle: 'medium',
  });
  return (
    <section
      className="space-y-3 text-center"
      aria-labelledby="quantity-heading"
    >
      <div>
        <h2
          tabIndex={-1}
          ref={heading}
          id="quantity-heading"
          className="text-sm font-medium"
        >
          {t('quantities.prompt')}
        </h2>
        <p className="break-words text-lg font-semibold">{segment.activity}</p>
        <p className="text-xs tabular-nums text-slate-600">
          {stamp.format(new Date(segment.clockIn))} –{' '}
          {stamp.format(new Date(segment.clockOut))}
        </p>
      </div>
      <div className="rounded-lg border bg-slate-50 p-2">
        <output
          className="block break-words text-xl font-semibold tabular-nums"
          aria-label={t('quantities.input', { unit: segment.unit })}
        >
          {digits || '—'} {segment.unit}
        </output>
        {digits && !valid && (
          <p role="alert" className="text-sm text-red-800">
            {t('quantities.invalid')}
          </p>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((digit) => (
          <Button
            key={digit}
            type="button"
            variant="outline"
            className="min-h-12 text-xl tabular-nums"
            disabled={digits.length >= 10}
            onClick={() => setDigits((s) => (s === '0' ? '' : s) + digit)}
          >
            {digit}
          </Button>
        ))}
        <Button
          type="button"
          variant="outline"
          className="col-span-2 min-h-12"
          aria-label={t('quantities.erase')}
          disabled={!digits}
          onClick={() => setDigits((s) => s.slice(0, -1))}
        >
          <Delete aria-hidden="true" />
        </Button>
      </div>
      <Button
        type="button"
        className="min-h-12 w-full"
        disabled={!valid}
        onClick={() => onSubmit(Number(digits))}
      >
        {t('quantities.save')}
      </Button>
      <Button
        type="button"
        variant="outline"
        className="min-h-12 w-full"
        onClick={() => onSubmit(null)}
      >
        {t('quantities.skip')}
      </Button>
      <p role="timer" className="text-sm tabular-nums text-slate-600">
        {t('quantities.remaining', { seconds })}
      </p>
    </section>
  );
}
