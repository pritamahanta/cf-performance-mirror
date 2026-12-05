import { useEffect, useState } from 'react';
import {
  loadProblemClockVisibility,
  PROBLEM_CLOCK_VISIBILITY_CHANGED,
  PROBLEM_CLOCK_VISIBILITY_KEY,
  saveProblemClockVisibility,
} from '../services/problemClockStore';

export function useProblemClockVisibility() {
  const [visible, setVisible] = useState(loadProblemClockVisibility);

  useEffect(() => {
    const sync = () => setVisible(loadProblemClockVisibility());
    const onStorage = (event: StorageEvent) => {
      if (event.key === PROBLEM_CLOCK_VISIBILITY_KEY || event.key === null) sync();
    };

    window.addEventListener(PROBLEM_CLOCK_VISIBILITY_CHANGED, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(PROBLEM_CLOCK_VISIBILITY_CHANGED, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const update = (next: boolean) => {
    saveProblemClockVisibility(next);
    setVisible(next);
  };

  return [visible, update] as const;
}
