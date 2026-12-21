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
  submitKioskQuantity,
  type KioskQuantityPrompt,
  type KioskActivitySelectionPayload,
  type KioskActivitySelectionResult,
  type KioskActivityState,
  type KioskBookingPayload,
  type KioskBookingResult,
  type TerminalIdentifyResult,
} from '../api/terminal-device';
import { useI18n } from '../app/i18n';
import { KioskQuantityPad } from './KioskQuantityPad';

type Phase =
  | 'idle'
  | 'entering'
  | 'identifying'
  | 'confirming'
  | 'locating'
  | 'submitting'
  | 'applying-activity'
  | 'uncertain'
  | 'quantity'
  | 'saving-quantity'
  | 'success';
const IDLE_MS = 30_000;
const RETRY_MS = 120_000;

type ActivityProject = KioskActivityState['projects'][number] & {
  activities: KioskActivityState['activities'];
};

type ProjectSelection = {
  project: ActivityProject;
  activityId: string | null;
  chosen: boolean;
};

type ActivityOptions =
  | { state: 'loading' | 'failed' }
  | {
      state: 'ready';
      projects: ActivityProject[];
      rememberedActivityId: string | null;
      selection: ProjectSelection | null;
    };

function groupActivityProjects(
  state: KioskActivityState,
  languageTag: string,
): ActivityProject[] {
  const groups = new Map<string, ActivityProject>(
    state.projects.map((project) => [
      project.id,
      { ...project, activities: [] },
    ]),
  );
  for (const activity of state.activities) {
    groups.get(activity.projectId)?.activities.push(activity);
  }
  const { compare } = new Intl.Collator(languageTag);
  return [...groups.values()].sort(
    (a, b) => compare(a.name, b.name) || compare(a.code, b.code),
  );
}

function openActivityProject(
  project: ActivityProject,
  rememberedActivityId: string | null,
): ProjectSelection {
  const remembered = project.activities.find(
    ({ id }) => id === rememberedActivityId,
  );
  return {
    project: remembered
      ? {
          ...project,
          activities: [
            remembered,
            ...project.activities.filter(({ id }) => id !== remembered.id),
          ],
        }
      : project,
    activityId: remembered?.id ?? null,
    chosen: false,
  };
}

type Submission =
  | { kind: 'booking'; payload: KioskBookingPayload }
  | { kind: 'activity'; payload: KioskActivitySelectionPayload };

type Result =
  | { kind: 'booking'; receipt: KioskBookingResult }
  | ({ kind: 'activity' } & KioskActivitySelectionResult);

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
  timeZone,
  authConfigVersion = 0,
  onDeviceRevoked,
}: {
  deviceToken: string;
  online: boolean;
  serverOffsetMs: number;
  timeZone?: string;
  authConfigVersion?: number;
  onDeviceRevoked: () => void;
}) {
  const { t, formatDateTime, languageTag } = useI18n();
  const [phase, setPhaseState] = useState<Phase>('idle');
  const phaseRef = useRef<Phase>('idle');
  const [personalNo, setPersonalNo] = useState('');
  const [pin, setPin] = useState('');
  const [identity, setIdentity] = useState<Pick<
    TerminalIdentifyResult,
    'displayName' | 'action' | 'pauseAction'
  > | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [segment, setSegment] = useState<Omit<
    KioskQuantityPrompt,
    'permission'
  > | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [quantitySaved, setQuantitySaved] = useState(false);
  const quantityAccess = useRef<{
    permission: string;
    deadline: number;
  } | null>(null);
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
  const panel = useRef<HTMLDivElement>(null);
  const primaryAction = useRef<HTMLButtonElement>(null);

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
      quantityAccess.current = null;
      setSegment(null);
      setQuantitySaved(false);
      setError(message);
      setPhase('idle');
    },
    [forgetActivityOptions, setPhase],
  );

  useEffect(() => {
    const forget = () => clear(interruptedMessage(submitted.current));
    const blur = () => {
      if (
        phaseRef.current === 'quantity' ||
        phaseRef.current === 'saving-quantity'
      )
        forget();
    };
    const visibility = () => {
      if (document.hidden) forget();
    };
    const pageshow = (event: PageTransitionEvent) => {
      if (event.persisted) forget();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', forget);
    window.addEventListener('blur', blur);
    window.addEventListener('pageshow', pageshow);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', forget);
      window.removeEventListener('blur', blur);
      quantityAccess.current = null;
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
      if (current === 'quantity') {
        const left =
          (quantityAccess.current?.deadline ?? 0) - Date.now() - serverOffsetMs;
        if (left <= 0 || Date.now() - successAt.current >= 30_000)
          clear('quantities.elapsed');
        else setSeconds(Math.min(30, Math.ceil(left / 1000)));
        return;
      }
      if (current === 'saving-quantity') {
        if (Date.now() - activityAt.current >= 10_000)
          clear('quantities.unconfirmed');
        return;
      }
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
    if (
      phaseRef.current === 'quantity' ||
      phaseRef.current === 'saving-quantity'
    ) {
      clear('quantities.unconfirmed');
      return;
    }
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
    if (Date.now() + serverOffsetMs >= Date.parse(auth.expiresAt)) {
      clear('terminalPin.expired');
      return;
    }
    activityController.current?.abort();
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
      if (
        !state.enabled ||
        (auth.action === 'clock-out' && !state.projects.length)
      ) {
        setActivityOptions(null);
        return;
      }
      setActivityOptions({
        state: 'ready',
        projects: groupActivityProjects(state, languageTag),
        rememberedActivityId: state.selectedActivityId,
        selection: null,
      });
    } catch (caught) {
      if (!isCurrent()) return;
      const message = errorKey(caught);
      if (
        message === 'terminalPin.revoked' ||
        message === 'terminalPin.expired'
      ) {
        clear(message);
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
      setIdentity({
        displayName: next.displayName,
        action: next.action,
        pauseAction: next.pauseAction,
      });
      activityAt.current = Date.now();
      setPhase('confirming');
      if (next.pauseAction !== 'pause-end') void loadActivityOptions(next);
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
      | {
          kind: 'booking';
          action: KioskBookingPayload['action'];
          activityId?: string | null;
        }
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
      if (intent.kind === 'booking') {
        if (intent.action !== auth.action && intent.action !== auth.pauseAction)
          return;
      } else if (auth.pauseAction === 'pause-end') {
        return;
      }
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
                action: intent.action,
                ...(intent.action === 'clock-in' && intent.activityId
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
      // A receipt is final. A quantity failure must never retry the booking.
      const offer =
        completed.kind === 'activity'
          ? completed.quantityPrompt
          : completed.receipt.quantityPrompt;
      setResult(
        completed.kind === 'activity'
          ? { kind: 'activity', outcome: completed.outcome }
          : {
              kind: 'booking',
              receipt: { ...completed.receipt, quantityPrompt: undefined },
            },
      );
      successAt.current = Date.now();
      const left = offer
        ? Date.parse(offer.expiresAt) - Date.now() - serverOffsetMs
        : 0;
      if (offer && left > 0) {
        const { permission, ...details } = offer;
        quantityAccess.current = {
          permission,
          deadline: Date.parse(offer.expiresAt),
        };
        setSegment(details);
        setSeconds(Math.min(30, Math.ceil(left / 1000)));
        setPhase('quantity');
      } else setPhase('success');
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
        setError('terminalPin.activityChanged');
        setPhase('confirming');
        void loadActivityOptions(auth);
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

  const submitQuantity = async (quantity: number | null) => {
    const access = quantityAccess.current;
    if (!access || phaseRef.current !== 'quantity' || busy.current) return;
    if (
      Date.now() + serverOffsetMs >= access.deadline ||
      Date.now() - successAt.current >= 30_000
    ) {
      clear('quantities.elapsed');
      return;
    }
    const currentEpoch = epoch.current;
    quantityAccess.current = null;
    setSegment(null);
    const payload = { permission: access.permission, quantity };
    if (quantity === null) {
      // A missed skip acknowledgement can never cancel the time booking.
      // Forget locally now; the server also invalidates it on the next PIN.
      restoreFocus.current = true;
      clear();
      void submitKioskQuantity(deviceToken, payload).catch(revoked);
      return;
    }
    const request = new AbortController();
    controller.current = request;
    busy.current = true;
    activityAt.current = Date.now();
    setPhase('saving-quantity');
    try {
      await submitKioskQuantity(deviceToken, payload, request.signal);
      if (currentEpoch !== epoch.current || request.signal.aborted) return;
      setQuantitySaved(true);
      successAt.current = Date.now();
      setPhase('success');
    } catch (caught) {
      if (currentEpoch !== epoch.current) return;
      clear('quantities.unconfirmed');
      revoked(caught);
    } finally {
      if (currentEpoch === epoch.current) busy.current = false;
    }
  };

  const cancel = () => {
    restoreFocus.current = true;
    clear(interruptedMessage(submitted.current));
  };

  const updateActivityOptions = (
    update: (
      options: Extract<ActivityOptions, { state: 'ready' }>,
    ) => ActivityOptions,
  ) => {
    if (!online || busy.current || phaseRef.current !== 'confirming') return;
    setActivityOptions((previous) =>
      previous?.state === 'ready' ? update(previous) : previous,
    );
  };

  const clockIn = identity?.action === 'clock-in';
  const selection =
    activityOptions?.state === 'ready' ? activityOptions.selection : null;
  const selectedActivityId = selection?.activityId ?? null;
  const selectedActivity = selection?.project.activities.find(
    ({ id }) => id === selectedActivityId,
  );
  // Keep the one-tap clock-out in its usual place. After opening a project,
  // put clock-in immediately after the choices, before the optional preset.
  const clockInWithPicker = clockIn && !!selection;
  const pauseAction = identity?.pauseAction;
  useEffect(() => {
    // On portrait kiosks the branding panel precedes the controls. Reveal
    // the next action without moving keyboard focus or submitting anything.
    if (phase === 'quantity' || (phase === 'confirming' && selection)) {
      panel.current?.scrollIntoView?.({ block: 'nearest' });
      if (phase === 'confirming' && selection?.chosen)
        primaryAction.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [phase, selection]);
  const bookingButton = identity && (
    <Button
      ref={clockIn ? primaryAction : undefined}
      className="h-auto min-h-14 w-full flex-col gap-0 whitespace-normal text-base"
      aria-labelledby="kiosk-booking-label"
      aria-describedby={
        clockInWithPicker ? 'kiosk-booking-selection' : undefined
      }
      disabled={!online}
      onClick={() =>
        void submit({
          kind: 'booking',
          action: identity.action,
          activityId: selectedActivityId,
        })
      }
    >
      <span id="kiosk-booking-label">
        {t(clockIn ? 'terminalPin.clockIn' : 'terminalPin.clockOut')}
      </span>
      {clockInWithPicker && (
        <span
          id="kiosk-booking-selection"
          className="max-w-full break-words text-sm font-normal"
        >
          {selectedActivity
            ? selection.project.code + ' · ' + selectedActivity.name
            : t('terminalPin.activityNone')}
        </span>
      )}
    </Button>
  );

  return (
    <div
      ref={panel}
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
          {!clockInWithPicker && bookingButton}
          {pauseAction && (
            <Button
              className="min-h-14 w-full text-base"
              variant="outline"
              disabled={!online}
              onClick={() =>
                void submit({ kind: 'booking', action: pauseAction })
              }
            >
              {t(`terminalBreaks.action.${pauseAction}`)}
            </Button>
          )}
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
              onOpenProject={(project) =>
                updateActivityOptions((previous) => ({
                  ...previous,
                  selection:
                    project && !project.unavailableReason
                      ? openActivityProject(
                          project,
                          previous.rememberedActivityId,
                        )
                      : null,
                }))
              }
              onChoose={(activityId) =>
                updateActivityOptions((previous) =>
                  previous.selection
                    ? {
                        ...previous,
                        selection: {
                          ...previous.selection,
                          activityId,
                          chosen: true,
                        },
                      }
                    : previous,
                )
              }
            />
          )}
          {clockInWithPicker && bookingButton}
          {selection?.chosen && selectedActivityId && (
            <div className={clockIn ? 'border-t pt-3' : undefined}>
              <Button
                ref={clockIn ? undefined : primaryAction}
                className="h-auto min-h-14 w-full flex-col gap-1 whitespace-normal text-base"
                variant={clockIn ? 'outline' : 'default'}
                aria-labelledby="kiosk-activity-label"
                aria-describedby={clockIn ? 'kiosk-preset-hint' : undefined}
                disabled={!online}
                onClick={() =>
                  void submit({
                    kind: 'activity',
                    activityId: selectedActivityId,
                  })
                }
              >
                <span id="kiosk-activity-label">
                  {t(
                    clockIn
                      ? 'terminalPin.activityApply'
                      : 'terminalPin.activitySwitch',
                  )}
                </span>
                {clockIn && (
                  <span
                    className="text-sm font-semibold text-slate-700"
                    id="kiosk-preset-hint"
                  >
                    {t('terminalPin.activityApplyHint')}
                  </span>
                )}
              </Button>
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
      ) : (phase === 'success' ||
          phase === 'quantity' ||
          phase === 'saving-quantity') &&
        result ? (
        <div role="status" className="space-y-2 text-center">
          <p className="text-xl font-semibold">
            {t(
              result.kind === 'activity'
                ? `terminalPin.activityOutcome.${result.outcome}`
                : result.receipt.action === 'clock-in'
                  ? 'terminalPin.successIn'
                  : result.receipt.action === 'clock-out'
                    ? 'terminalPin.successOut'
                    : `terminalBreaks.success.${result.receipt.action}`,
            )}
          </p>
          {result.kind === 'activity' && result.outcome === 'remembered' && (
            <p className="font-medium">{t('terminalPin.notClockedIn')}</p>
          )}
          {result.kind === 'booking' && phase !== 'quantity' && (
            <p className="text-sm">
              {t('terminalPin.successTime', {
                time: formatDateTime(result.receipt.bookedAt, timeZone),
              })}
            </p>
          )}
          {quantitySaved && <p>{t('quantities.saved')}</p>}
          {phase === 'saving-quantity' && <p>{t('quantities.saving')}</p>}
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
      {phase === 'quantity' && segment && (
        <KioskQuantityPad
          segment={segment}
          seconds={seconds}
          timeZone={timeZone}
          onSubmit={(value) => void submitQuantity(value)}
        />
      )}
      {phase !== 'idle' &&
        phase !== 'quantity' &&
        phase !== 'saving-quantity' && (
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
  onOpenProject,
  onChoose,
}: {
  options: Extract<ActivityOptions, { state: 'ready' }>;
  clockIn: boolean;
  onOpenProject: (project: ActivityProject | null) => void;
  onChoose: (id: string | null) => void;
}) {
  const { t } = useI18n();
  const { projects, selection } = options;
  const showProjects = projects.length > 0 && !selection;
  const selectedActivityId = selection?.activityId ?? null;
  const label = t(
    showProjects
      ? 'terminalPin.chooseProject'
      : clockIn
        ? 'terminalPin.activityOptionsIn'
        : 'terminalPin.activityOptionsOut',
  );
  const choiceClass =
    'h-auto min-h-14 w-full justify-between whitespace-normal text-left aria-pressed:border-slate-800 aria-pressed:bg-slate-100 aria-pressed:text-slate-950';
  const listClass = 'max-h-56 space-y-2 overflow-y-auto p-1';
  return (
    <div className="space-y-2" role="group" aria-label={label}>
      {selection && (
        <Button
          className="min-h-12 w-full"
          type="button"
          variant="outline"
          onClick={() => onOpenProject(null)}
        >
          {t('terminalPin.backToProjects')}
        </Button>
      )}
      <p className="text-sm font-medium">{label}</p>
      {showProjects && (
        <div className={listClass}>
          {projects.map((project) => {
            const reason = project.unavailableReason;
            const reasonId = 'kiosk-project-reason-' + project.id;
            return (
              <Button
                key={project.id}
                type="button"
                variant="outline"
                className={
                  choiceClass + ' disabled:bg-slate-50 disabled:opacity-100'
                }
                disabled={!!reason}
                aria-label={project.code + ' ' + project.name}
                aria-describedby={reason ? reasonId : undefined}
                onClick={() => onOpenProject(project)}
              >
                <span className="min-w-0 break-words">
                  <span className="block text-sm font-normal">
                    {project.code}
                  </span>
                  <span className="block text-base">{project.name}</span>
                  {reason && (
                    <span
                      id={reasonId}
                      className="block text-sm font-normal text-slate-600"
                    >
                      {t('terminalPin.projectUnavailable.' + reason)}
                    </span>
                  )}
                </span>
              </Button>
            );
          })}
        </div>
      )}
      {selection && (
        <p className="break-words text-sm text-slate-600">
          {selection.project.code} · {selection.project.name}
        </p>
      )}
      {selection && (
        <div className={listClass}>
          {selection.project.activities.map((activity) => (
            <Button
              key={activity.id}
              type="button"
              variant="outline"
              className={choiceClass}
              aria-pressed={selectedActivityId === activity.id}
              onClick={() => onChoose(activity.id)}
            >
              <span className="min-w-0 break-words">
                <span className="block text-base">{activity.name}</span>
                <span className="block text-sm font-normal">
                  {activity.projectName}
                </span>
              </span>
              {selectedActivityId === activity.id && (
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
          aria-pressed={selectedActivityId === null}
          onClick={() => onChoose(null)}
        >
          {t('terminalPin.activityNone')}
          {selectedActivityId === null && <Check aria-hidden="true" />}
        </Button>
      )}
    </div>
  );
}
