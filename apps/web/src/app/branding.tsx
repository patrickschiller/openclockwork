import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { useI18n } from './i18n';
import { APP_VERSION } from './app-version';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

export type Branding = {
  revision: number;
  name: string | null;
  accent: string | null;
  supportUrl: string | null;
  hasLogo: boolean;
};
export const defaultBranding: Branding = {
  revision: 0,
  name: null,
  accent: null,
  supportUrl: null,
  hasLogo: false,
};
export const brandingPath = '/api/installation/branding';
export const brandingKey = ['public-branding'];
const BrandContext = createContext<Branding>(defaultBranding);
export const useBranding = () => useContext(BrandContext);
export function iconUrl(brand: Branding, size = 192) {
  return brand.hasLogo
    ? brandingPath + '/icon/' + size + '?v=' + brand.revision
    : '/icon.svg';
}

function colorValues(hex: string) {
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
  );
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    delta = max - min,
    l = (max + min) / 2;
  const h = !delta
    ? 0
    : max === r
      ? (g - b) / delta
      : max === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4;
  const s = !delta ? 0 : delta / (1 - Math.abs(2 * l - 1));
  const linear = (c: number) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const luminance =
    0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  return {
    primary: [(h * 60 + 360) % 360, s * 100 + '%', l * 100 + '%'].join(' '),
    foreground: luminance > 0.179 ? '0 0% 0%' : '0 0% 100%',
  };
}

export function BrandingProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const kiosk = pathname === '/kiosk' || pathname.startsWith('/kiosk/');
  const { data: brand = defaultBranding } = useQuery({
    queryKey: brandingKey,
    queryFn: async () => {
      const result = await fetch(brandingPath, {
        credentials: 'omit',
        cache: 'no-store',
      });
      if (!result.ok) throw new Error('Branding unavailable');
      return (await result.json()) as Branding;
    },
  });
  useEffect(() => {
    const name = brand.name ?? 'OpenClockwork';
    const custom = brand.name || brand.accent || brand.hasLogo;
    const style = document.documentElement.style;
    if (brand.accent) {
      const { primary, foreground } = colorValues(brand.accent);
      style.setProperty('--primary', primary);
      style.setProperty('--primary-foreground', foreground);
    }
    const original = new Map<Element, string>();
    const replace = (selector: string, attr: string, value: string) => {
      document.querySelectorAll(selector).forEach((el) => {
        original.set(el, el.getAttribute(attr) ?? '');
        el.setAttribute(attr, value);
      });
    };
    document.title = kiosk ? name + ' Terminal' : name;
    // iOS uses the first matching meta tag, including the static kiosk fallback.
    const appleTitle =
      brand.name && !kiosk ? document.createElement('meta') : null;
    if (appleTitle) {
      appleTitle.name = 'apple-mobile-web-app-title';
      appleTitle.content = name;
      document.head.appendChild(appleTitle);
    } else if (brand.name && kiosk) {
      replace(
        'meta[name="apple-mobile-web-app-title"]',
        'content',
        name + ' Terminal',
      );
    }

    if (custom) {
      replace(
        'link[rel="manifest"]',
        'href',
        brandingPath +
          (kiosk ? '/kiosk' : '/app') +
          '.webmanifest?v=' +
          brand.revision,
      );
      if (brand.accent)
        replace('meta[name="theme-color"]', 'content', brand.accent);
      if (brand.hasLogo) {
        // Keep the advertised size and PNG type correct for each candidate.
        // The build-time links also work for installers that never run JS.
        for (const size of [192, 512]) {
          replace(
            `link[rel="icon"][sizes="${size}x${size}"]`,
            'href',
            iconUrl(brand, size),
          );
        }
        replace('link[rel="apple-touch-icon"]', 'href', iconUrl(brand));
      }
    }
    return () => {
      appleTitle?.remove();
      style.removeProperty('--primary');
      style.removeProperty('--primary-foreground');
      original.forEach((value, el) =>
        el.setAttribute(el.tagName === 'LINK' ? 'href' : 'content', value),
      );
    };
  }, [brand, kiosk]);
  return (
    <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>
  );
}

export function BrandLinks({ inMenu = false }: { inMenu?: boolean }) {
  const { t } = useI18n();
  const brand = useBranding();
  const support = brand.supportUrl && (
    <a
      className={inMenu ? undefined : 'underline underline-offset-4'}
      href={brand.supportUrl}
      rel="noreferrer"
      target="_blank"
    >
      {t('brand.support')}
    </a>
  );
  return (
    <div
      className={
        inMenu
          ? undefined
          : 'flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm text-muted-foreground'
      }
    >
      {!inMenu && support}
      <Dialog>
        {inMenu ? (
          <DialogTrigger asChild>
            <DropdownMenuItem onSelect={(event) => event.preventDefault()}>
              {t('brand.about')}
            </DropdownMenuItem>
          </DialogTrigger>
        ) : (
          <DialogTrigger className="underline underline-offset-4">
            {t('brand.about')}
          </DialogTrigger>
        )}
        <DialogContent className="max-w-[min(94vw,28rem)]">
          <DialogHeader>
            <DialogTitle>OpenClockwork {APP_VERSION}</DialogTitle>
            <DialogDescription>{t('brand.origin')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-4 text-sm">
            {['LICENSE', 'NOTICE'].map((file) => (
              <a
                key={file}
                className="underline"
                target="_blank"
                rel="noreferrer"
                href={
                  'https://github.com/patrickschiller/openclockwork/blob/main/' +
                  file
                }
              >
                {file === 'LICENSE' ? 'Apache-2.0' : 'NOTICE'}
              </a>
            ))}
            <a
              className="underline"
              href="https://github.com/patrickschiller/openclockwork"
              target="_blank"
              rel="noreferrer"
            >
              {t('brand.source')}
            </a>
          </div>
        </DialogContent>
      </Dialog>
      {inMenu && support && (
        <DropdownMenuItem asChild>{support}</DropdownMenuItem>
      )}
    </div>
  );
}
