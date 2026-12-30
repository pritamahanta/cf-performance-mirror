(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const codeforcesOrigin = 'https://codeforces.com';
  const alarmPrefix = 'cfpm:timer-alert:';
  const notificationPrefix = 'cfpm:timer-done:';
  const desktopAlertsKey = 'cfpm:timer:desktopAlerts';
  const soundKey = 'cfpm:timer:sound';
  const maxDurationMs = (99 * 60 + 59) * 60_000;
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

  function savedDeadline(saved) {
    return typeof saved === 'number' ? saved : saved?.deadline;
  }

  function problemURL(notificationId) {
    if (notificationId.startsWith(notificationPrefix)) {
      const url = notificationId.slice(notificationPrefix.length);
      return url.startsWith(codeforcesOrigin + '/') ? url : null;
    }
    if (!notificationId.startsWith(alarmPrefix)) return null;
    const key = notificationId.slice(alarmPrefix.length);
    const match = /^(contest|gym)\/(\d+)\/([a-z][a-z0-9]*)$/i.exec(key);
    if (match) return `${codeforcesOrigin}/${match[1]}/${match[2]}/problem/${match[3]}`;
    return key.startsWith('/') ? codeforcesOrigin + key : null;
  }

  async function openProblem(url) {
    const target = url.split('#')[0];
    const tabs = await api.tabs.query({ url: target }).catch(() => []);
    const existing = tabs.find(tab => tab.id !== undefined && tab.url?.split('#')[0] === target);
    const active = existing && await api.tabs.update(existing.id, { active: true }).catch(() => undefined);
    const tab = active ?? await api.tabs.create({ url });
    if (tab?.windowId !== undefined) await api.windows.update(tab.windowId, { focused: true });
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
    const saved = (await api.storage.local.get(name))[name];
    const deadline = savedDeadline(saved);
    if (!Number.isFinite(deadline)) return;
    if (deadline > Date.now()) {
      if (!await api.alarms.get(name)) await arm(name, deadline);
      return;
    }

    clearShortTimer(name);
    await api.storage.local.remove(name);
    await api.alarms.clear(name);
    const pageNotificationId = notificationPrefix + saved.url;
    const notificationId = saved.url && pageNotificationId.length <= 500 ? pageNotificationId : name;
    await Promise.allSettled([
      Promise.resolve().then(async () => {
        const preferences = await api.storage.local.get(desktopAlertsKey);
        if (preferences[desktopAlertsKey] === false) return;
        return api.notifications?.create(notificationId, {
          type: 'basic',
          iconUrl: api.runtime.getURL('icons/icon128.png'),
          title: 'CFPM · Time’s up',
          message: 'Your Codeforces timer has finished. Click to open the problem.',
          priority: 1,
        });
      }),
      Promise.resolve().then(async () => {
        const preferences = await api.storage.local.get(soundKey);
        if (preferences[soundKey] !== false) await playChime();
      }),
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

  async function syncAlarm(name, deadline, url) {
    const saved = (await api.storage.local.get(name))[name];
    const previousDeadline = savedDeadline(saved);
    if (deadline === null) {
      clearShortTimer(name);
      await api.storage.local.remove(name);
      await api.alarms.clear(name);
      return;
    }
    if (deadline <= Date.now()) {
      if (previousDeadline === deadline) await alertIfDue(name);
      return;
    }
    if (previousDeadline === deadline && await api.alarms.get(name)) {
      if (!saved.url) await api.storage.local.set({ [name]: { deadline, url } });
      return;
    }

    clearShortTimer(name);
    await api.storage.local.set({ [name]: { deadline, url } });
    await arm(name, deadline);
  }

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== 'CFPM_SYNC_TIMER_ALERT' || !sender.url?.startsWith(codeforcesOrigin + '/')) {
      return false;
    }
    const { problemKey, deadline } = message;
    if (typeof problemKey !== 'string' || problemKey.length === 0 || problemKey.length > 512 ||
        (deadline !== null && (!Number.isSafeInteger(deadline) || deadline < 0 || deadline - Date.now() > maxDurationMs))) {
      return false;
    }

    enqueue(() => syncAlarm(alarmPrefix + problemKey, deadline, sender.url))
      .then(() => sendResponse(true), () => sendResponse(false));
    return true;
  });

  api.alarms.onAlarm.addListener(alarm => {
    if (!alarm.name.startsWith(alarmPrefix)) return;
    enqueue(() => alertIfDue(alarm.name)).catch(() => undefined);
  });

  function onNotificationClicked(notificationId) {
    const url = problemURL(notificationId);
    if (url) openProblem(url).catch(() => undefined);
  }

  function listenForNotificationClicks() {
    const clicked = api.notifications?.onClicked;
    if (clicked && !clicked.hasListener(onNotificationClicked)) {
      clicked.addListener(onNotificationClicked);
    }
  }

  listenForNotificationClicks();
  api.permissions?.onAdded.addListener(listenForNotificationClicks);

  api.runtime.onStartup.addListener(() => {
    enqueue(async () => {
      const saved = await api.storage.local.get(null);
      for (const [name, alarm] of Object.entries(saved)) {
        const deadline = savedDeadline(alarm);
        if (!name.startsWith(alarmPrefix) || !Number.isFinite(deadline)) continue;
        if (deadline <= Date.now()) await alertIfDue(name);
        else if (!await api.alarms.get(name)) await arm(name, deadline);
      }
    }).catch(() => undefined);
  });
})();
