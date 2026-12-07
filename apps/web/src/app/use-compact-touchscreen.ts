import { useCallback, useMemo, useSyncExternalStore } from 'react';

const compactTouchscreenQuery =
  '(hover: none) and (pointer: coarse) and (width < 48rem), ' +
  '(hover: none) and (pointer: coarse) and (height < 36rem)';

export function useCompactTouchscreen(): boolean {
  const media = useMemo(
    () =>
      typeof window === 'undefined'
        ? undefined
        : window.matchMedia?.(compactTouchscreenQuery),
    [],
  );
  const subscribe = useCallback(
    (onChange: () => void) => {
      media?.addEventListener('change', onChange);
      return () => media?.removeEventListener('change', onChange);
    },
    [media],
  );

  return useSyncExternalStore(
    subscribe,
    () => media?.matches ?? false,
    () => false,
  );
}
