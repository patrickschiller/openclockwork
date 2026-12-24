import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { request } from '../api/client';
import {
  BrowserFailure,
  registerPasskey,
  verifyBackup,
  securityProfile,
} from '../api/browser-session';
import { useShowCodes } from './SecurityGate';
import { useI18n } from './i18n';
import { isDemoMode } from './runtime-config';

import type { components } from '../api/generated';
type Status = components['schemas']['FactorStatusDto'];
export function SecurityDialog({ close }: { close: () => void }) {
  const { t, formatDateTime } = useI18n();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const showCodes = useShowCodes();
  const status = useQuery({
    queryKey: ['account-security'],
    queryFn: () => request<Status>('/api/auth/browser/factors'),
    retry: false,
    staleTime: 0,
  });
  const data = status.data;
  const demo =
    isDemoMode() ||
    (securityProfile.protectedBrowser && !securityProfile.passkeys);
  async function act(run: () => Promise<void>) {
    setError('');
    setBusy(true);
    try {
      await run();
    } catch (error) {
      setError(error instanceof BrowserFailure ? error.reason : 'offline');
    } finally {
      setCode('');
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto text-sm">
        <DialogHeader>
          <DialogTitle>{t('security.title')}</DialogTitle>
          <DialogDescription>
            {t(
              securityProfile.protectedBrowser
                ? 'security.protected'
                : 'security.legacy',
            )}
          </DialogDescription>
        </DialogHeader>
        {demo && <p>{t('security.demo')}</p>}
        {(status.isError || error) && (
          <p role="alert" className="text-destructive">
            {t('security.' + (error || 'denied'))}
          </p>
        )}
        {data && securityProfile.passkeys && !demo && (
          <>
            <div>
              <h3 className="font-semibold">
                {t('security.keys')}: {data.credentials.length}
              </h3>
              {data.credentials.map((key, i) => (
                <p key={i}>
                  {key.rpId} · {formatDateTime(key.createdAt)}
                </p>
              ))}
              {data.enabled && (
                <p>
                  {t('security.codes')}: {data.codesRemaining}
                </p>
              )}
            </div>
            {data.confirmed ? (
              <p role="status">{t('security.ready')}</p>
            ) : (
              data.enabled && (
                <form
                  className="space-y-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void act(async () => {
                      await verifyBackup(code.trim());
                      await status.refetch();
                    });
                  }}
                >
                  <label>
                    {t('security.code')}
                    <Input
                      type="password"
                      autoComplete="off"
                      value={code}
                      required
                      onChange={(event) => setCode(event.target.value)}
                    />
                  </label>
                  <Button type="submit" variant="outline" disabled={busy}>
                    {t('security.check')}
                  </Button>
                </form>
              )
            )}
            <p>{t('security.notice')}</p>
            <Button
              disabled={busy || data.credentials.length >= 8}
              onClick={() =>
                void act(async () => showCodes(await registerPasskey()))
              }
            >
              {t('security.enroll')}
            </Button>
            {data.events.length > 0 && (
              <div>
                <h3 className="font-semibold">{t('security.events')}</h3>
                {data.events.map((event, i) => (
                  <p key={i}>
                    {formatDateTime(event.occurredAt)} ·{' '}
                    {t(
                      'security.' +
                        ([
                          'PasskeyRegistered',
                          'FactorsReplaced',
                          'RecoveryTested',
                          'RecoveryStarted',
                        ].includes(event.kind)
                          ? event.kind
                          : 'emergency'),
                    )}
                  </p>
                ))}
              </div>
            )}
          </>
        )}
        {data?.controls && (
          <section>
            <h3 className="font-semibold">{t('security.controls')}</h3>
            {Object.entries(data.controls).map(([key, value]) => (
              <p key={key}>
                {t('security.' + key)}:{' '}
                {typeof value === 'number'
                  ? value
                  : t(value ? 'security.active' : 'security.inactive')}
              </p>
            ))}
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
