import { saveWidgetVisibility, watchWidgetVisibility } from '../services/widgetVisibility';
import type { Widget, WidgetVisibility } from '../services/widgetVisibility';

const switches = Array.from(document.querySelectorAll<HTMLInputElement>('input[role="switch"]'));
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
