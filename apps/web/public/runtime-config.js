window.__OPENClockwork_CONFIG__ ??= {
  demoMode: false,
  supportUrl: 'https://github.com/sponsors/patrickschiller',
};

// A cached 2.10 shell still loads this network-only script before React.
// Only recover a stale document during startup. Never reload an active form
// in another tab, bypass the profile check, or clear a paired device.
((script) => {
  if (script?.dataset.ocwSecurity !== '1') return;
  const { securityRelay, webVersion } = window.__OPENClockwork_CONFIG__;
  if (!securityRelay || !webVersion) return;
  const attempted = 'openclockwork.shellReload';
  const shellVersion = script.dataset.ocwVersion;
  try {
    if (shellVersion === webVersion) {
      sessionStorage.removeItem(attempted);
      return;
    }
    if (sessionStorage.getItem(attempted)) return;
  } catch {
    return;
  }
  // 2.10.0 and 2.10.1 predate the version attribute.
  if (!shellVersion && ['2.10.0', '2.10.1'].includes(webVersion)) return;
  const workers = navigator.serviceWorker;
  const initial = workers?.controller;
  if (!initial || /^\/kiosk(?:\/|\.html$|$)/.test(window.location.pathname))
    return;

  async function recover() {
    const response = await fetch('/runtime-security.json', {
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    });
    if (!response.ok) return;
    const profile = await response.json();
    if (
      profile.version !== webVersion ||
      typeof profile.protectedBrowser !== 'boolean' ||
      typeof profile.strongPasswords !== 'boolean' ||
      typeof profile.passkeys !== 'boolean' ||
      (profile.passkeys && !profile.protectedBrowser)
    )
      return;

    const registration = await workers.getRegistration();
    if (!registration) return;
    const finish = () => {
      if (!workers.controller || workers.controller === initial) return;
      stop();
      try {
        sessionStorage.setItem(attempted, webVersion);
      } catch {
        return;
      }
      window.location.reload();
    };
    const stop = () => {
      clearTimeout(timeout);
      workers.removeEventListener('controllerchange', finish);
    };
    const timeout = setTimeout(stop, 15000);
    workers.addEventListener('controllerchange', finish);
    // The automatic registration may have activated during the profile read.
    if (workers.controller !== initial) finish();
    else await registration.update();
  }
  void recover().catch(() => {
    // Offline or blocked updates keep the existing manual retry available.
  });
})(document.currentScript);

// This non-precacheable, parser-blocking resource is also requested by
// previously installed 2.9 shells. Do not mount that shell with stale HR
// data or submit an old refresh after the server profile has changed.
((script) => {
  if (!script || script.dataset.ocwSecurity === '1') return;
  const root = document.getElementById('root');
  if (!root || !navigator.serviceWorker?.controller) return;
  // Keep the worker's load/update lifecycle intact; the old login surface
  // must be inert even if the updater is offline. Never clear all storage:
  // a terminal in this context must retain its independent binding.
  root.hidden = true;
  root.inert = true;
  try {
    for (const field of ['accessToken', 'refreshToken', 'user']) {
      localStorage.removeItem('openclockwork.' + field);
    }
  } catch {
    // A denied storage context cannot resurrect an employee from it.
  }
  const panel = document.createElement('main');
  const message = document.createElement('p');
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.textContent = '↻';
  panel.append(message, reload);
  document.body.prepend(panel);
  const registration = navigator.serviceWorker.getRegistration();
  const update = () =>
    registration.then((r) => r?.update()).catch(() => undefined);
  void update();
  reload.onclick = async () => {
    reload.disabled = true;
    await update();
    window.location.reload();
  };
  fetch('/shell-update.json', {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
  })
    .then((r) => r.json())
    .then((strings) => {
      const language = navigator.language.split('-')[0];
      const [text, action] = strings[language] ?? strings.en;
      message.textContent = text;
      reload.textContent = action;
    })
    .catch(() => {
      /* Keep the retry control available even if offline. */
    });
})(document.currentScript);
