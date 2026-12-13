/** Own a single mounted widget and dispose it before permitting a remount. */
export function createToggleableMount(mount: () => (() => void) | undefined): (enabled: boolean) => void {
  let cleanup: (() => void) | undefined;
  return enabled => {
    if (enabled) {
      if (!cleanup) cleanup = mount();
    } else if (cleanup) {
      const dispose = cleanup;
      cleanup = undefined;
      dispose();
    }
  };
}
