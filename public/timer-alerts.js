(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const alarmPrefix = 'cfpm:timer-alert:';
  const offscreenPage = 'timer-alert-audio.html';
  const shortTimers = new Map();
  let queue = Promise.resolve();

  function enqueue(work) {
    const result = queue.then(work);
    queue = result.catch(() => undefined);
    return result;
  }

  function clearShortTimer(name) {
    clearTimeout(shortTimers.get(name));
    shortTimers.delete(name);
  }

  async function playChime() {
    if (!api.offscreen) {
      await new Audio(api.runtime.getURL('timer-chime.wav')).play();
      return;
    }

    const url = api.runtime.getURL(offscreenPage);
    const open = api.runtime.getContexts
      ? (await api.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url] })).length > 0
      : (await clients.matchAll()).some(client => client.url === url);
    if (!open) {
      await api.offscreen.createDocument({
        url: offscreenPage,
        reasons: ['AUDIO_PLAYBACK'],
        justification: 'Play a chime when a Codeforces countdown finishes.',
      });
    }
    await api.runtime.sendMessage({ type: 'CFPM_PLAY_TIMER_CHIME' });
  }

  async function alertIfDue(name) {
    const deadline = (await api.storage.local.get(name))[name];
    if (!Number.isFinite(deadline)) return;
    if (deadline > Date.now()) {
      if (!await api.alarms.get(name)) await arm(name, deadline);
      return;
    }

    clearShortTimer(name);
    await api.storage.local.remove(name);
    await api.alarms.clear(name);
    await Promise.allSettled([
      Promise.resolve().then(() => api.notifications.create(name, {
        type: 'basic',
        iconUrl: api.runtime.getURL('icons/icon128.png'),
        title: 'CFPM · Time’s up',
        message: 'Your Codeforces timer has finished.',
        priority: 1,
      })),
      playChime(),
    ]);
  }

  async function arm(name, deadline) {
    await api.alarms.create(name, { when: deadline });
    const wait = deadline - Date.now();
    /* Older Chrome versions impose a 30-second minimum on browser alarms. */
    if (wait > 0 && wait < 29_000) {
      clearShortTimer(name);
      shortTimers.set(name, setTimeout(() => {
        enqueue(() => alertIfDue(name)).catch(() => undefined);
      }, wait));
    }
  }

  async function syncAlarm(name, deadline) {
    const saved = (await api.storage.local.get(name))[name];
    if (deadline === null) {
      clearShortTimer(name);
      await api.storage.local.remove(name);
      await api.alarms.clear(name);
      return;
    }
    if (deadline <= Date.now()) {
      if (saved === deadline) await alertIfDue(name);
      return;
    }
    if (saved === deadline && await api.alarms.get(name)) return;

    clearShortTimer(name);
    await api.storage.local.set({ [name]: deadline });
    await arm(name, deadline);
  }

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== 'CFPM_SYNC_TIMER_ALERT' || !sender.url?.startsWith('https://codeforces.com/')) {
      return false;
    }
    const { problemKey, deadline } = message;
    if (typeof problemKey !== 'string' || problemKey.length === 0 || problemKey.length > 512 ||
        (deadline !== null && (!Number.isSafeInteger(deadline) || deadline < 0 || deadline - Date.now() > 60_000_000))) {
      return false;
    }

    enqueue(() => syncAlarm(alarmPrefix + problemKey, deadline))
      .then(() => sendResponse(true), () => sendResponse(false));
    return true;
  });

  api.alarms.onAlarm.addListener(alarm => {
    if (!alarm.name.startsWith(alarmPrefix)) return;
    enqueue(() => alertIfDue(alarm.name)).catch(() => undefined);
  });

  api.runtime.onStartup.addListener(() => {
    enqueue(async () => {
      const saved = await api.storage.local.get(null);
      for (const [name, deadline] of Object.entries(saved)) {
        if (!name.startsWith(alarmPrefix) || !Number.isFinite(deadline)) continue;
        if (deadline <= Date.now()) await alertIfDue(name);
        else if (!await api.alarms.get(name)) await arm(name, deadline);
      }
    }).catch(() => undefined);
  });
})();
