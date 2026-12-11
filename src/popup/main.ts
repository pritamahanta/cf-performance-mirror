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
    }
  });
}

const stopWatching = watchWidgetVisibility(visibility => {
  saved = visibility;
  for (const input of switches) {
    input.checked = visibility[input.name as Widget];
    input.disabled = false;
  }
}, () => showStatus('Could not load widget settings.'));

window.addEventListener('pagehide', stopWatching, { once: true });

type PermissionRequest = { permissions: string[] };
const extension = globalThis as typeof globalThis & {
  chrome?: {
    runtime?: { getManifest: () => { optional_permissions?: string[] } };
    permissions?: {
      contains: (request: PermissionRequest) => Promise<boolean>;
      request: (request: PermissionRequest) => Promise<boolean>;
      remove: (request: PermissionRequest) => Promise<boolean>;
    };
  };
};
const notificationSetting = document.querySelector<HTMLElement>('#timer-notifications');
const notificationSwitch = notificationSetting?.querySelector<HTMLInputElement>('input');
const permissions = extension.chrome?.permissions;

if (notificationSetting && notificationSwitch && permissions &&
    extension.chrome?.runtime?.getManifest().optional_permissions?.includes('notifications')) {
  const request = { permissions: ['notifications'] };

  void permissions.contains(request).then(granted => {
    notificationSwitch.checked = granted;
    notificationSwitch.disabled = false;
    notificationSetting.hidden = false;
  }).catch(() => showStatus('Could not load desktop timer alerts.'));

  notificationSwitch.addEventListener('change', async () => {
    const enable = notificationSwitch.checked;
    notificationSwitch.disabled = true;
    showStatus('');
    try {
      notificationSwitch.checked = enable
        ? await permissions.request(request)
        : !await permissions.remove(request);
    } catch {
      notificationSwitch.checked = !enable;
      showStatus('Could not change desktop timer alerts. Try again.');
    } finally {
      notificationSwitch.disabled = false;
    }
  });
}
