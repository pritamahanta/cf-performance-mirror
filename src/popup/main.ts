import { saveWidgetVisibility, watchWidgetVisibility } from '../services/widgetVisibility';
import type { Widget, WidgetVisibility } from '../services/widgetVisibility';

const switches = Array.from(document.querySelectorAll<HTMLInputElement>('input[role="switch"][name]'));
const status = document.querySelector<HTMLElement>('#settings-status');
let saved: WidgetVisibility | undefined;

function showStatus(message: string) {
  if (!status) return;
  status.textContent = message;
  status.hidden = !message;
}

for (const input of switches) {
  const widget = input.name as Widget;
  input.addEventListener('change', async () => {
    input.disabled = true;
    showStatus('');
    const checked = input.checked;
    const before = saved;
    try {
      await saveWidgetVisibility(widget, checked);
      if (saved && saved === before) saved = { ...saved, [widget]: checked };
    } catch {
      input.checked = saved?.[widget] ?? !checked;
      showStatus('Could not save the setting. Try again.');
    } finally {
      input.disabled = !saved;
      updateNotificationSwitch();
    }
  });
}

const stopWatching = watchWidgetVisibility(visibility => {
  saved = visibility;
  for (const input of switches) {
    input.checked = visibility[input.name as Widget];
    input.disabled = false;
  }
  updateNotificationSwitch();
}, () => showStatus('Could not load widget settings.'));

window.addEventListener('pagehide', stopWatching, { once: true });

type PermissionRequest = { permissions: string[] };
type ExtensionApi = {
  runtime?: { getManifest: () => { optional_permissions?: string[]; permissions?: string[] } };
  permissions?: {
    contains: (request: PermissionRequest) => Promise<boolean>;
    request: (request: PermissionRequest) => Promise<boolean>;
    remove: (request: PermissionRequest) => Promise<boolean>;
  };
  storage?: { local: {
    get: (key: string) => Promise<Record<string, unknown>>;
    set: (values: Record<string, unknown>) => Promise<void>;
  } };
};
const extension = globalThis as typeof globalThis & { browser?: ExtensionApi; chrome?: ExtensionApi };
const api = extension.browser ?? extension.chrome;
const notificationSetting = document.querySelector<HTMLElement>('#timer-notifications');
const notificationSwitch = notificationSetting?.querySelector<HTMLInputElement>('input');
const manifest = api?.runtime?.getManifest();
const optional = manifest?.optional_permissions?.includes('notifications') && !!api?.permissions;
const required = manifest?.permissions?.includes('notifications') && !!api?.storage;
const notificationKey = 'cfpm:timer:desktopAlerts';
let notificationReady = false;
let notificationBusy = false;

function updateNotificationSwitch() {
  if (!notificationSetting || !notificationSwitch) return;
  const clockOff = saved?.problemClock === false;
  notificationSetting.dataset.clockOff = String(clockOff);
  notificationSetting.title = clockOff ? 'Enable Problem Clock to change desktop timer alerts. Existing countdowns can still finish.' : '';
  notificationSwitch.disabled = !notificationReady || notificationBusy || !saved?.problemClock;
}

if (notificationSetting && notificationSwitch && api && (optional || required)) {
  const request = { permissions: ['notifications'] };
  // Chrome keeps its existing optional-permission behavior. Firefox already
  // has the permission, so store a preference instead of removing it.
  const readNotification = async () => optional
    ? await api.permissions!.contains(request)
    : (await api.storage!.local.get(notificationKey))[notificationKey] !== false;

  notificationSetting.hidden = false;
  void readNotification().then(enabled => {
    notificationSwitch.checked = enabled;
    notificationReady = true;
    updateNotificationSwitch();
  }).catch(() => showStatus('Could not load desktop timer alerts.'));

  notificationSwitch.addEventListener('change', async () => {
    const enable = notificationSwitch.checked;
    if (!saved?.problemClock || notificationBusy || !notificationReady) {
      notificationSwitch.checked = !enable;
      return;
    }
    notificationBusy = true;
    updateNotificationSwitch();
    showStatus('');
    try {
      if (optional) {
        notificationSwitch.checked = enable
          ? await api.permissions!.request(request)
          : !await api.permissions!.remove(request);
      } else {
        await api.storage!.local.set({ [notificationKey]: enable });
        notificationSwitch.checked = enable;
      }
    } catch {
      notificationSwitch.checked = !enable;
      showStatus('Could not change desktop timer alerts. Try again.');
    } finally {
      notificationBusy = false;
      updateNotificationSwitch();
    }
  });
}

const soundSetting = document.querySelector<HTMLElement>('#timer-sound');
const soundSwitch = soundSetting?.querySelector<HTMLInputElement>('input');
const soundKey = 'cfpm:timer:sound';
const soundStorage = api?.storage?.local;

if (soundSetting && soundSwitch && soundStorage) {
  let savedSound: boolean | undefined;
  let soundBusy = false;
  soundSetting.hidden = false;

  // Keep this available when the clock widget is hidden: existing timers
  // may still finish, and the user can mute them without showing the widget.
  void soundStorage.get(soundKey).then(preferences => {
    savedSound = preferences[soundKey] !== false;
    soundSwitch.checked = savedSound;
    soundSwitch.disabled = false;
  }).catch(() => showStatus('Could not load timer sound settings.'));

  soundSwitch.addEventListener('change', async () => {
    if (savedSound === undefined || soundBusy) {
      soundSwitch.checked = savedSound ?? false;
      return;
    }
    const enable = soundSwitch.checked;
    soundBusy = true;
    soundSwitch.disabled = true;
    showStatus('');
    try {
      await soundStorage.set({ [soundKey]: enable });
      savedSound = enable;
    } catch {
      showStatus('Could not change timer sound. Try again.');
    } finally {
      soundSwitch.checked = savedSound;
      soundBusy = false;
      soundSwitch.disabled = false;
    }
  });
}
