import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { request } from '../api/client';
import { useI18n } from '../app/i18n';
import { isDemoMode } from '../app/runtime-config';
import {
  brandingPath,
  brandingKey,
  iconUrl,
  useBranding,
  type Branding,
} from '../app/branding';

async function resizeLogo(file: File) {
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 2_000_000)
    throw new Error();
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const context = canvas.getContext('2d');
    if (!context) throw new Error();
    const scale = 512 / Math.max(bitmap.width, bitmap.height);
    const w = bitmap.width * scale,
      h = bitmap.height * scale;
    context.drawImage(bitmap, (512 - w) / 2, (512 - h) / 2, w, h);
    const url = canvas.toDataURL('image/png');
    if (url.length > 87000) throw new Error();
    return url;
  } finally {
    bitmap.close();
  }
}

export function BrandingSettings() {
  const brand = useBranding();
  const previewOnly = isDemoMode();
  const { t } = useI18n();
  const cache = useQueryClient();
  const [draft, setDraft] = useState<Branding | null>(null);
  const [logo, setLogo] = useState<string | null | undefined>();
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const value = draft ?? brand;
  const save = useMutation({
    mutationFn: () =>
      request<Branding>(brandingPath, {
        method: 'PUT',
        body: JSON.stringify({
          revision: value.revision,
          name: value.name?.trim() ?? '',
          accent: value.accent ?? '',
          supportUrl: value.supportUrl?.trim() ?? '',
          logo,
        }),
      }),
    onSuccess: (updated) => {
      cache.setQueryData(brandingKey, updated);
      setLogo(undefined);
      setDraft(null);
    },
  });
  const edit = (changes: Partial<Branding>) => {
    save.reset();
    setDraft({ ...value, ...changes });
  };
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!previewOnly && !invalid && !busy && !save.isPending && draft)
      save.mutate();
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('brand.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={submit}>
          <p className="text-sm text-muted-foreground">
            {t(previewOnly ? 'brand.demo' : 'brand.hint')}
          </p>
          <fieldset
            className="grid min-w-0 gap-4 sm:grid-cols-2"
            disabled={busy || save.isPending}
          >
            <label className="space-y-1 text-sm">
              {t('brand.name')}
              <Input
                placeholder="OpenClockwork"
                value={value.name ?? ''}
                maxLength={60}
                onChange={(e) => edit({ name: e.target.value })}
              />
            </label>
            <label className="space-y-1 text-sm">
              {t('brand.url')}
              <Input
                type="url"
                pattern="https://.*"
                placeholder="https://"
                value={value.supportUrl ?? ''}
                maxLength={500}
                onChange={(e) => edit({ supportUrl: e.target.value })}
              />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={!!value.accent}
                  onChange={(e) =>
                    edit({ accent: e.target.checked ? '#156d62' : null })
                  }
                />
                {t('brand.useColor')}
              </label>
              {value.accent && (
                <input
                  aria-label={t('brand.color')}
                  className="h-10 w-14"
                  type="color"
                  value={value.accent}
                  onChange={(e) => edit({ accent: e.target.value })}
                />
              )}
            </div>
            <div className="min-w-0 space-y-2">
              <label className="inline-flex min-h-9 cursor-pointer items-center rounded-md border px-3 py-2 text-sm font-medium focus-within:ring-2 focus-within:ring-ring">
                {t('brand.logo')}
                <input
                  className="sr-only"
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (!file) return;
                    setBusy(true);
                    setInvalid(false);
                    try {
                      setLogo(await resizeLogo(file));
                      edit({ hasLogo: true });
                    } catch {
                      setInvalid(true);
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              </label>
              {(value.hasLogo || invalid) && (
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => {
                    setInvalid(false);
                    setLogo(null);
                    edit({ hasLogo: false });
                  }}
                >
                  {t('brand.remove')}
                </Button>
              )}
            </div>
            <div
              className="flex min-w-0 items-center gap-3 rounded-md border-l-4 bg-muted p-3 sm:col-span-2"
              style={{ borderColor: value.accent ?? undefined }}
            >
              <img
                className="h-12 w-12 object-contain"
                src={logo ?? iconUrl(value)}
                alt=""
              />
              <span className="min-w-0 break-words">
                <span className="block text-xs text-muted-foreground">
                  {t('brand.preview')}
                </span>
                <strong>{value.name || 'OpenClockwork'}</strong>
              </span>
            </div>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              {!previewOnly && (
                <Button type="submit" disabled={!draft || invalid}>
                  {t('brand.save')}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setInvalid(false);
                  setLogo(null);
                  edit({
                    name: null,
                    supportUrl: null,
                    accent: null,
                    hasLogo: false,
                  });
                }}
              >
                {t('brand.reset')}
              </Button>
            </div>
          </fieldset>
          {invalid && <p role="alert">{t('brand.imageError')}</p>}
          {save.isError && <p role="alert">{t('brand.error')}</p>}
          {save.isSuccess && <p role="status">{t('brand.saved')}</p>}
        </form>
      </CardContent>
    </Card>
  );
}
