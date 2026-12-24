import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { APP_VERSION } from '../app/app-version';
import type { components } from './generated';

type Schema = components['schemas'];
type Session = Schema['SessionDto'];
type Purpose =
  | 'login'
  | 'refresh'
  | 'logout'
  | 'replacement'
  | 'factor'
  | 'pair'
  | 'handover'
  | 'confirm'
  | 'kiosk';
type Proofs = Partial<Record<Purpose, string>>;
const auth = '/api/auth/browser/';
const lockName = 'openclockwork:browser-session';
const pending = 'openclockwork.logoutPending';
const generation = 'openclockwork.sessionGeneration';
export const tokenChanged = 'openclockwork:access-changed';
export const pendingChanged = 'openclockwork:logout-status';
export const securityProfile: Schema['BrowserProfileDto'] = {
  protectedBrowser: false,
  strongPasswords: false,
  passkeys: false,
  version: '',
};

let access: string | null = null;
let epoch: string | null = null;
let timer: number | undefined;
let rotating: Promise<string | null> | undefined;
export class BrowserFailure extends Error {
  constructor(
    public reason:
      | 'version'
      | 'unsupported'
      | 'cookie'
      | 'auth'
      | 'factor'
      | 'offline'
      | 'kiosk'
      | 'pending'
      | 'fresh'
      | 'denied',
  ) {
    super(reason);
  }
}

export function acceptsPassword(value: string, self = false) {
  const size = Array.from(value).length;
  return securityProfile.strongPasswords
    ? size >= 15 && size <= 128
    : self
      ? size >= 12 && size <= 72
      : size >= 8 && size <= 120;
}
export async function lockSession<T>(run: () => Promise<T>): Promise<T> {
  if (!navigator.locks) throw new BrowserFailure('unsupported');
  return await navigator.locks.request(lockName, run);
}
export function sessionPending() {
  return securityProfile.protectedBrowser && !!localStorage.getItem(pending);
}
function setPending(value: boolean) {
  if (value) localStorage.setItem(pending, '1');
  else localStorage.removeItem(pending);
  window.dispatchEvent(new Event(pendingChanged));
}
function changeEpoch() {
  epoch = crypto.randomUUID();
  localStorage.setItem(generation, epoch);
}
function unchanged() {
  return epoch === localStorage.getItem(generation) && !sessionPending();
}
export function readAccess(key: string): string | null {
  if (securityProfile.protectedBrowser) return memoryAccess();
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function memoryAccess() {
  return access && unchanged() ? access : null;
}
export function forgetAccess() {
  window.clearTimeout(timer);
  access = null;
  window.dispatchEvent(new Event(tokenChanged));
}
function endLocalSession() {
  forgetAccess();
  window.dispatchEvent(new Event('openclockwork:auth-session-expired'));
}
function install(session: Session) {
  if (!session.accessToken || !unchanged()) throw new BrowserFailure('auth');
  window.clearTimeout(timer);
  access = session.accessToken;
  // Renew even an otherwise idle socket via the same lock as HTTP requests.
  timer = window.setTimeout(
    () => {
      void refreshBrowser(session.accessToken);
    },
    Math.max(1, session.expiresIn - 60) * 1000,
  );
  window.dispatchEvent(new Event(tokenChanged));
  return access;
}
function identity(token: string) {
  try {
    const { sub, sid } = JSON.parse(
      atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')),
    );
    return typeof sub === 'string' && typeof sid === 'string'
      ? JSON.stringify([sub, sid])
      : null;
  } catch {
    return null;
  }
}
export function sameBrowserSession(original: string | null) {
  if (!securityProfile.protectedBrowser || !original) return true;
  const current = memoryAccess();
  return (
    !!current &&
    !!identity(original) &&
    identity(original) === identity(current)
  );
}
const protectedRequest: RequestInit = {
  credentials: 'same-origin',
  cache: 'no-store',
  redirect: 'error',
  mode: 'same-origin',
};
export async function browserContext(): Promise<Proofs> {
  const response = await fetch(auth + 'context', {
    ...protectedRequest,
    headers: { 'X-OCW-Context': '1' },
  });
  if (!response.ok)
    throw new BrowserFailure(response.status >= 500 ? 'offline' : 'cookie');
  return ((await response.json()) as Schema['ContextDto']).proofs;
}
export async function browserPost(
  path: string,
  purpose: Purpose,
  body: unknown,
  token?: string,
  proofs?: Proofs,
) {
  const proof = (proofs ?? (await browserContext()))[purpose];
  if (!proof) throw new BrowserFailure('cookie');
  return fetch(path, {
    ...protectedRequest,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-OCW-CSRF': proof,
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
  });
}
async function submitPending() {
  if (!sessionPending()) return;
  const proofs = await browserContext();
  if (
    proofs.logout &&
    !(await browserPost(auth + 'logout', 'logout', {}, undefined, proofs)).ok
  )
    throw new BrowserFailure('pending');
  setPending(false);
}
export function retryLogout() {
  return lockSession(submitPending);
}
export function browserLogout() {
  forgetAccess();
  changeEpoch();
  setPending(true);
  void retryLogout().catch(() => {
    /* The durable non-secret barrier remains set. */
  });
}
async function rotate(original: string | null, restore: boolean) {
  if (
    !unchanged() ||
    (!restore && (!original || !sameBrowserSession(original)))
  )
    return null;
  if (access && access !== original) return access;
  const proofs = await browserContext();
  if (!proofs.refresh) return null;
  const response = await browserPost(
    auth + 'refresh',
    'refresh',
    {},
    undefined,
    proofs,
  );
  if (!response.ok) {
    if (response.status >= 500) throw new BrowserFailure('offline');
    return null;
  }
  const session: Session = await response.json();
  if (
    !unchanged() ||
    (original && identity(original) !== identity(session.accessToken))
  )
    return null;
  return install(session);
}
export async function refreshBrowser(original: string | null) {
  if (!original || !sameBrowserSession(original)) return null;
  if (!rotating) {
    rotating = lockSession(() => rotate(original, false))
      .catch(() => null)
      .finally(() => {
        rotating = undefined;
      });
  }
  const result = await rotating;
  if (!result && access === original) endLocalSession();
  return result && sameBrowserSession(original) ? result : null;
}

export async function initBrowser(kiosk: boolean) {
  const base = import.meta.env.VITE_API_BASE_URL ?? '';
  const profileUrl =
    !base && window.__OPENClockwork_CONFIG__?.securityRelay === true
      ? '/runtime-security.json'
      : base + auth + 'profile';
  const response = await fetch(profileUrl, {
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
  });
  if (!response.ok)
    throw new BrowserFailure(response.status === 404 ? 'version' : 'offline');
  const profile: Schema['BrowserProfileDto'] = await response.json();
  if (
    profile.version !== APP_VERSION ||
    typeof profile.protectedBrowser !== 'boolean' ||
    typeof profile.strongPasswords !== 'boolean' ||
    typeof profile.passkeys !== 'boolean' ||
    (profile.passkeys && !profile.protectedBrowser)
  )
    throw new BrowserFailure('version');
  Object.assign(securityProfile, profile);
  if (!profile.protectedBrowser) return;
  if (
    new URL(base || window.location.origin, window.location.origin).origin !==
      window.location.origin ||
    window.location.protocol !== 'https:' ||
    !navigator.locks
  )
    throw new BrowserFailure('unsupported');
  try {
    for (const k of [
      'openclockwork.accessToken',
      'openclockwork.refreshToken',
      'openclockwork.user',
    ])
      localStorage.removeItem(k);
    epoch = localStorage.getItem(generation);
    if (!epoch)
      await lockSession(async () => {
        epoch = localStorage.getItem(generation);
        if (!epoch) changeEpoch();
      });
  } catch {
    throw new BrowserFailure('cookie');
  }
  const reconcile = () => {
    if (access && !unchanged()) endLocalSession();
    window.dispatchEvent(new Event(pendingChanged));
  };
  window.addEventListener('storage', reconcile);
  window.addEventListener('pageshow', reconcile);
  window.addEventListener('focus', reconcile);
  window.addEventListener('online', () => {
    if (sessionPending()) void retryLogout().catch(() => undefined);
  });
  if (kiosk) {
    // No employee refresh in the device shell, including on a personal device.
    browserLogout();
    return;
  }
  await lockSession(async () => {
    await submitPending();
    await rotate(null, true);
  });
}

async function register(options: PublicKeyCredentialCreationOptionsJSON) {
  try {
    const { startRegistration } = await import('@simplewebauthn/browser');
    return await startRegistration({ optionsJSON: options });
  } catch {
    throw new BrowserFailure('factor');
  }
}
async function prove(options: PublicKeyCredentialRequestOptionsJSON) {
  try {
    const { startAuthentication } = await import('@simplewebauthn/browser');
    return await startAuthentication({ optionsJSON: options });
  } catch {
    throw new BrowserFailure('factor');
  }
}

export async function browserLogin(
  email: string,
  password: string,
  recoveryCode?: string,
) {
  return lockSession(
    async (): Promise<
      Schema['BrowserLoginResponseDto'] | Schema['CodesDto']
    > => {
      await submitPending();
      const previous = localStorage.getItem(generation);
      const credentials = {
        email,
        password,
        ...(recoveryCode ? { recoveryCode } : {}),
      };
      let response = await browserPost(auth + 'login', 'login', credentials);
      if (response.status === 401) {
        const step = await response.json();
        if (step.code === 'FACTOR_REQUIRED') {
          const assertion = await prove(step.options);
          response = await browserPost(auth + 'login', 'login', {
            email,
            password,
            challengeId: step.challengeId,
            assertion,
          });
        } else if (step.code === 'REGISTER_REPLACEMENT') {
          const attestation = await register(step.options);
          const replacement = await browserPost(
            auth + 'recovery/finish',
            'replacement',
            { challengeId: step.challengeId, attestation },
          );
          if (!replacement.ok) throw new BrowserFailure('denied');
          return await replacement.json();
        }
      }
      if (!response.ok)
        throw new BrowserFailure(
          response.status === 403
            ? 'cookie'
            : response.status >= 500
              ? 'offline'
              : 'auth',
        );
      const session: Schema['BrowserLoginResponseDto'] = await response.json();
      if (!(await browserContext()).refresh) throw new BrowserFailure('cookie');
      if (previous !== localStorage.getItem(generation) || sessionPending())
        throw new BrowserFailure('pending');
      changeEpoch();
      install(session);
      return session;
    },
  );
}
async function factorRequest<T>(path: string, body: unknown): Promise<T> {
  const token = memoryAccess();
  if (!token) throw new BrowserFailure('fresh');
  const response = await browserPost(auth + path, 'factor', body, token);
  if (!response.ok)
    throw new BrowserFailure(response.status === 401 ? 'fresh' : 'denied');
  return response.json();
}
export async function registerPasskey() {
  return lockSession(async () => {
    const flow = await factorRequest<{
      options: PublicKeyCredentialCreationOptionsJSON;
      challengeId: string;
    }>('register/options', {});
    const attestation = await register(flow.options);
    const result = await factorRequest<Schema['CodesDto']>('register/finish', {
      challengeId: flow.challengeId,
      attestation,
    });
    forgetAccess();
    changeEpoch();
    return result.codes;
  });
}
export function verifyBackup(code: string) {
  return lockSession(() =>
    factorRequest<{ verified: boolean }>('recovery/check', { code }),
  );
}
