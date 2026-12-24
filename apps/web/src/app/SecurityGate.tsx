import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { Button } from '@/components/ui/button';
import { api, type EmployeeProfile } from '../api/client';
import {
  BrowserFailure,
  initBrowser,
  memoryAccess,
  pendingChanged,
  sessionPending,
} from '../api/browser-session';
import { useI18n } from './i18n';

async function bootstrap() {
  const kiosk = /^\/kiosk\/?$/.test(window.location.pathname);
  await initBrowser(kiosk);
  if (kiosk) {
    const { restoreDevice } = await import('../api/terminal-device');
    await restoreDevice();
    return null;
  }
  return memoryAccess() ? api.me() : null;
}
let starting: ReturnType<typeof bootstrap> | undefined;
const CodesContext = createContext<(codes: string[]) => void>(() => undefined);
export const useShowCodes = () => useContext(CodesContext);

export function SecurityGate({
  children,
}: {
  children: (user: EmployeeProfile | null) => ReactNode;
}) {
  const { t } = useI18n();
  const [restored, setRestored] = useState<EmployeeProfile | null>();
  const [error, setError] = useState('');
  const [codes, showCodes] = useState<string[]>();
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const update = () => setPending(sessionPending());
    window.addEventListener(pendingChanged, update);
    starting ??= bootstrap();
    void starting
      .then((user) => {
        setRestored(user);
        update();
      })
      .catch((reason) => {
        setError(reason instanceof BrowserFailure ? reason.reason : 'offline');
      });
    return () => window.removeEventListener(pendingChanged, update);
  }, []);
  if (codes)
    return (
      <main className="mx-auto my-12 max-w-lg space-y-4 rounded-lg border p-6">
        <h1 className="text-xl font-semibold">{t('security.save')}</h1>
        <p>{t('security.once')}</p>
        <ul className="space-y-1 break-all rounded bg-muted p-3 font-mono">
          {codes.map((code, i) => (
            <li key={i}>{code}</li>
          ))}
        </ul>
        <Button onClick={() => window.location.replace('/')}>
          {t('security.saved')}
        </Button>
      </main>
    );
  if (error || restored === undefined)
    return (
      <main className="mx-auto max-w-lg space-y-4 p-6">
        <p role="status">{t(error ? 'security.' + error : 'common.loading')}</p>
        {error && (
          <Button onClick={() => window.location.reload()}>
            {t('security.retry')}
          </Button>
        )}
      </main>
    );
  return (
    <CodesContext.Provider value={showCodes}>
      {pending && (
        <p role="alert" className="bg-muted p-3 text-center">
          {t('security.pending')}
        </p>
      )}
      {children(restored)}
    </CodesContext.Provider>
  );
}
