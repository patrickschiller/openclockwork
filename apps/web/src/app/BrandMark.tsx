import { cn } from '@/lib/utils';

import { iconUrl, useBranding } from './branding';

type BrandMarkProps = {
  className?: string;
  iconClassName?: string;
  textClassName?: string;
};

export function BrandMark({
  className,
  iconClassName,
  textClassName,
}: BrandMarkProps) {
  const brand = useBranding();
  return (
    <div className={cn('flex min-w-0 items-center gap-3', className)}>
      <img
        src={iconUrl(brand)}
        alt=""
        aria-hidden="true"
        className={cn('h-9 w-9 shrink-0 object-contain', iconClassName)}
      />
      <span
        className={cn(
          'min-w-0 truncate text-lg font-semibold tracking-tight text-foreground',
          textClassName,
        )}
      >
        {brand.name ?? 'OpenClockwork'}
      </span>
    </div>
  );
}
