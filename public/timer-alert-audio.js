chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'CFPM_PLAY_TIMER_CHIME' || sender.tab) return false;

  const audio = new Audio(chrome.runtime.getURL('timer-chime.wav'));
  audio.play().then(() => sendResponse(true), () => sendResponse(false));
  return true;
});
