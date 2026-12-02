import { useCallback, useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ApiError } from '../api/client';
import {
  bookAtKiosk,
  createKioskChallenge,
  identifyAtKiosk,
  loadKioskActivityState,
  selectKioskActivity,
  type KioskActivitySelectionPayload,
  type KioskActivitySelectionResult,
  type KioskActivityState,
  type KioskBookingPayload,
  type KioskBookingResult,
  type TerminalIdentifyResult,
} from '../api/terminal-device';
import { useI18n } from '../app/i18n';

type Phase =
  | 'idle'
  | 'entering'
  | 'identifying'
  | 'confirming'
  | 'locating'
  | 'submitting'
  | 'applying-activity'
  | 'uncertain'
  | 'success';
const IDLE_MS = 30_000;
const RETRY_MS = 120_000;

type ActivityOptions =
  | { state: 'loading' | 'failed' }
  | {
      state: 'ready';
      activities: KioskActivityState['activities'];
      selectedId: string | null;
      chosen: boolean;
    };

type Submission =
  | { kind: 'booking'; payload: KioskBookingPayload }
  | { kind: 'activity'; payload: KioskActivitySelectionPayload };

type Result =
  | { kind: 'booking'; receipt: KioskBookingResult }
  | { kind: 'activity'; outcome: KioskActivitySelectionResult['outcome'] };

function interruptedMessage(
  submission: Submission | null,
  fallback: string | null = null,
) {
  if (submission?.kind === 'activity') return 'terminalPin.activityUncertain';
  return submission ? 'terminalPin.abandoned' : fallback;
}

function locate(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('location'));
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 15_000,
    });
  });
}

function errorKey(error: unknown): string {
  const code = error instanceof ApiError ? error.code : undefined;
  switch (code) {
    case 'TERMINAL_AUTH_RATE_LIMITED':
      return 'terminalPin.rateLimited';
    case 'TERMINAL_GRANT_EXPIRED':
    case 'TERMINAL_GRANT_INVALID':
    case 'TERMINAL_GRANT_REVOKED':
    case 'TERMINAL_CHALLENGE_INVALID':
    case 'TERMINAL_QR_EXPIRED':
      return 'terminalPin.expired';
    case 'TERMINAL_DEVICE_REVOKED':
    case 'TERMINAL_DEVICE_INVALID':
      return 'terminalPin.revoked';
    case 'TERMINAL_METHOD_DISABLED':
    case 'TERMINAL_PIN_UNAVAILABLE':
      return 'terminalPin.unavailable';
    case 'TERMINAL_ACTION_MISMATCH':
    case 'TERMINAL_BOOKING_CONFLICT':
    case 'TERMINAL_GRANT_CONSUMED':
    case 'TERMINAL_CHALLENGE_REPLAYED':
      return 'terminalPin.conflict';
    case 'TERMINAL_OUTSIDE_GEOFENCE':
    case 'TERMINAL_GPS_INACCURATE':
    case 'TERMINAL_POSITION_STALE':
      return 'terminalPin.locationFailed';
    default:
      return 'terminalPin.failed';
  }
}

/** A grant lives only in this mounted session, never in a query/mutation cache. */
export function KioskPinPanel({
  deviceToken,
  online,
  serverOffsetMs,
  authConfigVersion = 0,
  onDeviceRevoked,
}: {
  deviceToken: string;
  online: boolean;
  serverOffsetMs: number;
  authConfigVersion?: number;
  onDeviceRevoked: () => void;
}) {
  const { t, formatDateTime } = useI18n();
  const [phase, setPhaseState] = useState<Phase>('idle');
  const phaseRef = useRef<Phase>('idle');
  const [personalNo, setPersonalNo] = useState('');
  const [pin, setPin] = useState('');
  const [identity, setIdentity] = useState<Pick<
    TerminalIdentifyResult,
    'displayName' | 'action'
  > | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [activityOptions, setActivityOptions] =
    useState<ActivityOptions | null>(null);
  const grant = useRef<TerminalIdentifyResult | null>(null);
  const submitted = useRef<Submission | null>(null);
  const epoch = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const activityController = useRef<AbortController | null>(null);
  const activityAt = useRef(Date.now());
  const submittedAt = useRef(0);
  const successAt = useRef(0);
  const busy = useRef(false);
  const version = useRef(authConfigVersion);
  const restoreFocus = useRef(false);
  const personalInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);

  const setPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const forgetActivityOptions = useCallback(() => {
    activityController.current?.abort();
    activityController.current = null;
    setActivityOptions(null);
  }, []);

  const clear = useCallback(
    (message: string | null = null) => {
      epoch.current += 1;
      controller.current?.abort();
      controller.current = null;
      grant.current = null;
      submitted.current = null;
      busy.current = false;
      forgetActivityOptions();
      setPersonalNo('');
      setPin('');
      setIdentity(null);
      setResult(null);
      setError(message);
      setPhase('idle');
    },
    [forgetActivityOptions, setPhase],
  );

  useEffect(() => {
    const forget = () => clear(interruptedMessage(submitted.current));
    const visibility = () => {
      if (document.hidden) forget();
    };
    const pageshow = (event: PageTransitionEvent) => {
      if (event.persisted) forget();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', forget);
    window.addEventListener('pageshow', pageshow);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', forget);
      window.removeEventListener('pageshow', pageshow);
      epoch.current += 1;
      controller.current?.abort();
      activityController.current?.abort();
      grant.current = null;
      submitted.current = null;
    };
  }, [clear]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = phaseRef.current;
      if (current === 'idle') return;
      if (current === 'success') {
        if (Date.now() - successAt.current >= 5_000) clear();
        return;
      }
      const expired =
        grant.current &&
        !submitted.current &&
        Date.now() + serverOffsetMs >= Date.parse(grant.current.expiresAt);
      if (
        expired ||
        Date.now() - activityAt.current >= IDLE_MS ||
        (submitted.current && Date.now() - submittedAt.current >= RETRY_MS)
      ) {
        clear(interruptedMessage(submitted.current, 'terminalPin.expired'));
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [clear, serverOffsetMs]);

  useEffect(() => {
    if (online) return;
    if (submitted.current?.kind === 'booking') {
      // Losing connectivity after dispatch does not establish a failed booking.
      // Invalidate the old response and retain only this request for explicit retry.
      epoch.current += 1;
      controller.current?.abort();
      busy.current = false;
      grant.current = null;
      forgetActivityOptions();
      setIdentity(null);
      setPhase('uncertain');
    } else {
      clear(interruptedMessage(submitted.current, 'terminalPin.offline'));
    }
  }, [online, clear, forgetActivityOptions, setPhase]);

  useEffect(() => {
    if (version.current !== authConfigVersion) {
      version.current = authConfigVersion;
      clear(interruptedMessage(submitted.current, 'terminalPin.expired'));
    }
  }, [authConfigVersion, clear]);

  useEffect(() => {
    if (phase === 'entering') personalInput.current?.focus();
    if (phase === 'confirming') heading.current?.focus();
    if (phase === 'idle' && restoreFocus.current) {
      restoreFocus.current = false;
      startButton.current?.focus();
    }
  }, [phase]);

  const revoked = (caught: unknown) => {
    if (caught instanceof ApiError && caught.code === 'TERMINAL_DEVICE_REVOKED')
      onDeviceRevoked();
  };

  const loadActivityOptions = async (auth: TerminalIdentifyResult) => {
    const request = new AbortController();
    activityController.current = request;
    setActivityOptions({ state: 'loading' });
    const isCurrent = () => grant.current === auth && !request.signal.aborted;
    try {
      const state = await loadKioskActivityState(
        deviceToken,
        auth.grant,
        request.signal,
      );
      if (!isCurrent()) return;
      const selected = state.activities.find(
        ({ id }) => id === state.selectedActivityId,
      );
      setActivityOptions(
        state.enabled &&
          (auth.action === 'clock-in' || state.activities.length > 0)
          ? {
              state: 'ready',
              // Keep the recommendation visible without changing the order on each tap.
              activities: selected
                ? [
                    selected,
                    ...state.activities.filter(({ id }) => id !== selected.id),
                  ]
                : state.activities,
              selectedId: selected?.id ?? null,
              chosen: false,
            }
          : null,
      );
    } catch (caught) {
      if (!isCurrent()) return;
      if (
        caught instanceof ApiError &&
        caught.code === 'TERMINAL_DEVICE_REVOKED'
      ) {
        clear(errorKey(caught));
        revoked(caught);
      } else {
        // The optional catalog is not needed for either physical booking.
        setActivityOptions({ state: 'failed' });
      }
    } finally {
      if (activityController.current === request)
        activityController.current = null;
    }
  };

  const identify = async () => {
    if (busy.current || !online || phaseRef.current !== 'entering') return;
    if (!personalNo || !/^\d{8}$/.test(pin)) return;
    busy.current = true;
    const currentEpoch = ++epoch.current;
    controller.current = new AbortController();
    const signal = controller.current.signal;
    const credentials = { personalNo, pin };
    setPin('');
    setPersonalNo('');
    setError(null);
    setPhase('identifying');
    activityAt.current = Date.now();
    try {
      const challenge = await createKioskChallenge(deviceToken, signal);
      if (epoch.current !== currentEpoch || signal.aborted) return;
      if (Date.parse(challenge.expiresAt) <= Date.now() + serverOffsetMs) {
        clear('terminalPin.expired');
        return;
      }
      const next = await identifyAtKiosk(
        deviceToken,
        {
          method: 'PIN',
          challengePayload: challenge.payload,
          ...credentials,
        },
        signal,
      );
      if (epoch.current !== currentEpoch || signal.aborted) return;
      if (Date.parse(next.expiresAt) <= Date.now() + serverOffsetMs) {
        clear('terminalPin.expired');
        return;
      }
      grant.current = next;
      setIdentity({ displayName: next.displayName, action: next.action });
      activityAt.current = Date.now();
      setPhase('confirming');
      void loadActivityOptions(next);
    } catch (caught) {
      if (epoch.current !== currentEpoch) return;
      clear(errorKey(caught));
      revoked(caught);
    } finally {
      credentials.pin = '';
      credentials.personalNo = '';
      if (epoch.current === currentEpoch) busy.current = false;
    }
  };

  const submit = async (
    intent?:
      | { kind: 'booking'; activityId: string | null }
      | { kind: 'activity'; activityId: string },
  ) => {
    if (busy.current || !online) return;
    const auth = grant.current;
    let request: Submission;
    if (!intent) {
      if (
        submitted.current?.kind !== 'booking' ||
        phaseRef.current !== 'uncertain'
      )
        return;
      request = submitted.current;
    } else {
      if (!auth || phaseRef.current !== 'confirming') return;
      if (Date.now() + serverOffsetMs >= Date.parse(auth.expiresAt)) {
        clear('terminalPin.expired');
        return;
      }
      request =
        intent.kind === 'booking'
          ? {
              kind: 'booking',
              payload: {
                grant: auth.grant,
                action: auth.action,
                ...(auth.action === 'clock-in' && intent.activityId
                  ? { activityId: intent.activityId }
                  : {}),
              },
            }
          : {
              kind: 'activity',
              payload: { grant: auth.grant, activityId: intent.activityId },
            };
    }
    busy.current = true;
    const currentEpoch = ++epoch.current;
    controller.current = new AbortController();
    const signal = controller.current.signal;
    activityAt.current = Date.now();
    setError(null);
    try {
      if (intent && auth?.requiresLocation) {
        setPhase('locating');
        let position: GeolocationPosition;
        try {
          position = await locate();
        } catch {
          if (epoch.current === currentEpoch) {
            setError('terminalPin.locationFailed');
            setPhase('confirming');
          }
          return;
        }
        if (epoch.current !== currentEpoch || signal.aborted) return;
        const location = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
          positionTimestamp: new Date(position.timestamp).toISOString(),
        };
        request.payload = { ...request.payload, ...location };
      }
      if (epoch.current !== currentEpoch || signal.aborted) return;
      if (activityController.current) {
        activityController.current.abort();
        activityController.current = null;
        setActivityOptions((previous) =>
          previous?.state === 'loading' ? null : previous,
        );
      }
      if (intent) submittedAt.current = Date.now();
      submitted.current = request;
      setPhase(request.kind === 'booking' ? 'submitting' : 'applying-activity');
      const completed: Result =
        request.kind === 'booking'
          ? {
              kind: 'booking',
              receipt: await bookAtKiosk(deviceToken, request.payload, signal),
            }
          : {
              kind: 'activity',
              ...(await selectKioskActivity(
                deviceToken,
                request.payload,
                signal,
              )),
            };
      if (epoch.current !== currentEpoch || signal.aborted) return;
      grant.current = null;
      submitted.current = null;
      forgetActivityOptions();
      setIdentity(null);
      setResult(completed);
      successAt.current = Date.now();
      setPhase('success');
    } catch (caught) {
      if (epoch.current !== currentEpoch) return;
      if (
        caught instanceof ApiError &&
        caught.code === 'TERMINAL_GPS_REQUIRED' &&
        auth
      ) {
        submitted.current = null;
        auth.requiresLocation = true;
        setError('terminalPin.locationRequired');
        setPhase('confirming');
      } else if (
        caught instanceof ApiError &&
        (caught.code === 'TERMINAL_ACTIVITY_DISABLED' ||
          caught.code === 'TERMINAL_ACTIVITY_UNAVAILABLE') &&
        auth
      ) {
        submitted.current = null;
        setActivityOptions({ state: 'failed' });
        setPhase('confirming');
      } else if (!(caught instanceof ApiError) || caught.status >= 500) {
        if (request.kind === 'activity') {
          // Unlike booking, a switch has no replayable receipt. Don't retry it.
          clear('terminalPin.activityUncertain');
        } else {
          // Keep the exact booking for receipt retry, with no visible identity.
          grant.current = null;
          forgetActivityOptions();
          setIdentity(null);
          setPhase('uncertain');
        }
      } else {
        clear(errorKey(caught));
        revoked(caught);
      }
    } finally {
      if (epoch.current === currentEpoch) busy.current = false;
    }
  };

  const cancel = () => {
    restoreFocus.current = true;
    clear(interruptedMessage(submitted.current));
  };

  const clockIn = identity?.action === 'clock-in';
  const selectedActivityId =
    activityOptions?.state === 'ready' ? activityOptions.selectedId : null;
  const bookingButton = identity && (
    <Button
      className="min-h-14 w-full text-base"
      disabled={!online}
      onClick={() =>
        void submit({
          kind: 'booking',
          activityId: selectedActivityId,
        })
      }
    >
      {t(clockIn ? 'terminalPin.clockIn' : 'terminalPin.clockOut')}
    </Button>
  );

  return (
    <div
      className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-5 text-slate-950"
      onPointerDown={() => {
        activityAt.current = Date.now();
      }}
      onKeyDown={() => {
        activityAt.current = Date.now();
      }}
    >
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{t(error)}</AlertDescription>
        </Alert>
      )}
      {phase === 'idle' ? (
        <Button
          ref={startButton}
          className="w-full"
          disabled={!online}
          onClick={() => {
            clear();
            activityAt.current = Date.now();
            setPhase('entering');
          }}
        >
          {t('terminalPin.start')}
        </Button>
      ) : phase === 'entering' ? (
        <form
          className="space-y-4"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            void identify();
          }}
        >
          <h2 className="text-xl font-semibold">{t('terminalPin.title')}</h2>
          <p className="text-sm text-slate-600">
            {t('terminalPin.description')}
          </p>
          <div className="space-y-1">
            <Label htmlFor="kiosk-personal-no">
              {t('terminalPin.personalNo')}
            </Label>
            <Input
              ref={personalInput}
              id="kiosk-personal-no"
              value={personalNo}
              maxLength={100}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => setPersonalNo(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="kiosk-pin">{t('terminalPin.pin')}</Label>
            <Input
              id="kiosk-pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={pin}
              maxLength={8}
              onChange={(event) => setPin(event.target.value)}
            />
          </div>
          <Button
            type="submit"
            className="w-full"
            disabled={!online || !personalNo || !/^\d{8}$/.test(pin)}
          >
            {t('terminalPin.identify')}
          </Button>
        </form>
      ) : phase === 'confirming' && identity ? (
        <div className="space-y-4">
          <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">
            {t('terminalPin.confirm', { name: identity.displayName })}
          </h2>
          <p className="text-sm text-slate-600">
            {t('terminalPin.confirmHint')}
          </p>
          {bookingButton}
          {activityOptions?.state === 'loading' && (
            <p className="text-sm text-slate-600" role="status">
              {t('terminalPin.activityLoading')}
            </p>
          )}
          {activityOptions?.state === 'failed' && (
            <p className="text-sm text-slate-600" role="status">
              {t('terminalPin.activityUnavailable')}
            </p>
          )}
          {activityOptions?.state === 'ready' && (
            <KioskActivityPicker
              options={activityOptions}
              clockIn={clockIn}
              onChoose={(selectedId) => {
                if (
                  !online ||
                  busy.current ||
                  phaseRef.current !== 'confirming'
                )
                  return;
                setActivityOptions((previous) =>
                  previous?.state === 'ready'
                    ? { ...previous, selectedId, chosen: true }
                    : previous,
                );
              }}
            />
          )}
          {activityOptions?.state === 'ready' &&
            activityOptions.chosen &&
            selectedActivityId && (
              <div className="space-y-2">
                <Button
                  className="min-h-14 w-full text-base"
                  variant="outline"
                  disabled={!online}
                  onClick={() =>
                    void submit({
                      kind: 'activity',
                      activityId: selectedActivityId,
                    })
                  }
                >
                  {t(
                    clockIn
                      ? 'terminalPin.activityApply'
                      : 'terminalPin.activitySwitch',
                  )}
                </Button>
                <p className="text-sm text-slate-600">
                  {t('terminalPin.activityApplyHint')}
                </p>
              </div>
            )}
        </div>
      ) : phase === 'uncertain' ? (
        <div className="space-y-4" role="status">
          <p>{t('terminalPin.uncertain')}</p>
          <Button
            className="w-full"
            disabled={!online}
            onClick={() => void submit()}
          >
            {t('terminalPin.retry')}
          </Button>
        </div>
      ) : phase === 'success' && result ? (
        <div role="status" className="space-y-2 text-center">
          <p className="text-xl font-semibold">
            {t(
              result.kind === 'activity'
                ? `terminalPin.activityOutcome.${result.outcome}`
                : result.receipt.action === 'clock-in'
                  ? 'terminalPin.successIn'
                  : 'terminalPin.successOut',
            )}
          </p>
          {result.kind === 'booking' && (
            <p className="text-sm">
              {t('terminalPin.successTime', {
                time: formatDateTime(result.receipt.bookedAt),
              })}
            </p>
          )}
        </div>
      ) : (
        <p role="status">
          {t(
            phase === 'identifying'
              ? 'terminalPin.identifying'
              : phase === 'locating'
                ? 'terminalPin.locating'
                : phase === 'applying-activity'
                  ? 'terminalPin.activitySubmitting'
                  : 'terminalPin.submitting',
          )}
        </p>
      )}
      {phase !== 'idle' && (
        <Button
          className="w-full"
          type="button"
          variant="outline"
          onClick={cancel}
        >
          {t('terminalPin.cancel')}
        </Button>
      )}
    </div>
  );
}

function KioskActivityPicker({
  options,
  clockIn,
  onChoose,
}: {
  options: Extract<ActivityOptions, { state: 'ready' }>;
  clockIn: boolean;
  onChoose: (id: string | null) => void;
}) {
  const { t } = useI18n();
  const label = t(
    clockIn
      ? 'terminalPin.activityOptionsIn'
      : 'terminalPin.activityOptionsOut',
  );
  const choiceClass =
    'h-auto min-h-14 w-full justify-between whitespace-normal text-left aria-pressed:border-slate-800 aria-pressed:bg-slate-100 aria-pressed:text-slate-950';
  return (
    <div className="space-y-2" role="group" aria-label={label}>
      <p className="text-sm font-medium">{label}</p>
      {options.activities.length > 0 && (
        <div className="max-h-56 space-y-2 overflow-y-auto p-1">
          {options.activities.map((activity) => (
            <Button
              key={activity.id}
              type="button"
              variant="outline"
              className={choiceClass}
              aria-pressed={options.selectedId === activity.id}
              onClick={() => onChoose(activity.id)}
            >
              <span className="min-w-0 break-words">
                <span className="block text-base">{activity.name}</span>
                <span className="block text-sm font-normal">
                  {activity.projectName}
                </span>
              </span>
              {options.selectedId === activity.id && (
                <Check aria-hidden="true" />
              )}
            </Button>
          ))}
        </div>
      )}
      {clockIn && (
        <Button
          type="button"
          variant="outline"
          className={choiceClass}
          aria-pressed={options.selectedId === null}
          onClick={() => onChoose(null)}
        >
          {t('terminalPin.activityNone')}
          {options.selectedId === null && <Check aria-hidden="true" />}
        </Button>
      )}
    </div>
  );
}
