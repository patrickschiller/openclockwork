window.__OPENClockwork_CONFIG__ ??= {
  demoMode: false,
  supportUrl: 'https://github.com/sponsors/patrickschiller',
};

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
