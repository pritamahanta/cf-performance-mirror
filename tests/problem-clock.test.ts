import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createProblemClock,
  formatClockTime,
  parseTimerDuration,
  problemClockKey,
  problemClockReading,
  updateProblemClock,
} from '../src/domain/problemClock.ts';
import {
  loadProblemClock,
  loadProblemClockVisibility,
  problemClockStorageKey,
  saveProblemClock,
  saveProblemClockVisibility,
} from '../src/services/problemClockStore.ts';

test('contest and problemset links use one clock for the same problem', () => {
  assert.equal(problemClockKey('/contest/2123/problem/a'), 'contest/2123/A');
  assert.equal(problemClockKey('/problemset/problem/2123/A/'), 'contest/2123/A');
  assert.equal(problemClockKey('/gym/100001/problem/B'), problemClockKey('/problemset/gymProblem/100001/b'));
  assert.ok(problemClockKey('/group/abc/contest/100001/problem/C'));
  assert.equal(problemClockKey('/contest/2123/problems'), null);
  assert.equal(problemClockKey('/profile/handle'), null);
});

test('duration accepts minutes or min:sec and rejects zero or invalid seconds', () => {
  assert.equal(parseTimerDuration('25'), 1500);
  assert.equal(parseTimerDuration('00025'), 1500);
  assert.equal(parseTimerDuration('0:05'), 5);
  assert.equal(parseTimerDuration('00:010'), 10);
  assert.equal(parseTimerDuration('000999:0059'), 59999);
  assert.equal(parseTimerDuration('999:59'), 59999);
  assert.equal(formatClockTime(5), '00:05');
  for (const input of ['', '0', '0:00', '00:000', '-1', '2:60', '2:060', '1000:00', '25.5', '2:99']) {
    assert.equal(parseTimerDuration(input), null, input);
  }
});

test('stopwatch measures elapsed wall time across pause and resume', () => {
  let clock = updateProblemClock(createProblemClock(), { type: 'select', mode: 'stopwatch' }, 1000);
  clock = updateProblemClock(clock, { type: 'start', mode: 'stopwatch' }, 1000);
  assert.equal(problemClockReading(clock, 66999).seconds, 65);
  clock = updateProblemClock(clock, { type: 'pause', mode: 'stopwatch' }, 67000);
  assert.equal(problemClockReading(clock, 90000).seconds, 66);
  clock = updateProblemClock(clock, { type: 'start', mode: 'stopwatch' }, 90000);
  assert.equal(problemClockReading(clock, 95000).seconds, 71);
  clock = updateProblemClock(clock, { type: 'reset', mode: 'stopwatch' }, 95000);
  assert.deepEqual(problemClockReading(clock, 150000), {
    elapsedMs: 0, complete: false, running: false, started: false, seconds: 0,
  });
});

test('countdown pauses, ends at zero after a gap, and restarts at the selected duration', () => {
  let clock = updateProblemClock(createProblemClock(), { type: 'start', mode: 'timer', durationSeconds: 10 }, 1000);
  clock = updateProblemClock(clock, { type: 'pause', mode: 'timer' }, 4000);
  assert.equal(problemClockReading(clock, 50000).seconds, 7);
  clock = updateProblemClock(clock, { type: 'start', mode: 'timer' }, 50000);
  assert.equal(problemClockReading(clock, 56999).seconds, 1);
  assert.deepEqual(problemClockReading(clock, 80000), {
    elapsedMs: 10000, complete: true, running: false, started: true, seconds: 0,
  });
  clock = updateProblemClock(clock, { type: 'start', mode: 'timer' }, 80000);
  assert.equal(problemClockReading(clock, 80000).seconds, 10);
  assert.equal(problemClockReading(clock, 80000).running, true);
});

test('switching modes pauses the old clock and preserves both readings', () => {
  let clock = updateProblemClock(createProblemClock(), { type: 'start', mode: 'timer' }, 1000);
  clock = updateProblemClock(clock, { type: 'select', mode: 'stopwatch' }, 41000);
  clock = updateProblemClock(clock, { type: 'start', mode: 'stopwatch' }, 41000);
  clock = updateProblemClock(clock, { type: 'select', mode: 'timer' }, 56000);
  assert.equal(problemClockReading(clock, 90000).seconds, 1460);
  assert.equal(problemClockReading(clock, 90000).running, false);
  assert.equal(clock.stopwatch.elapsedMs, 15000);
  assert.equal(clock.stopwatch.startedAt, null);
  assert.equal(updateProblemClock(clock, { type: 'start', mode: 'stopwatch' }, 91000), clock);
});

test('setting a new duration resets the countdown and preserves stopwatch progress', () => {
  let clock = updateProblemClock(createProblemClock(), { type: 'select', mode: 'stopwatch' }, 1000);
  clock = updateProblemClock(clock, { type: 'start', mode: 'stopwatch' }, 1000);
  clock = updateProblemClock(clock, { type: 'select', mode: 'timer' }, 4000);
  clock = updateProblemClock(clock, { type: 'start', mode: 'timer' }, 4000);
  clock = updateProblemClock(clock, { type: 'configure', mode: 'timer', durationSeconds: 45 }, 5000);
  assert.equal(problemClockReading(clock, 5000).seconds, 45);
  assert.equal(problemClockReading(clock, 5000).running, false);
  assert.equal(clock.stopwatch.elapsedMs, 3000);
  assert.equal(updateProblemClock(clock, { type: 'configure', mode: 'timer', durationSeconds: 0 }, 5000), clock);
});

test('saved progress restores the running clock without leaking to other problems', () => {
  const values = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  try {
    const key = problemClockStorageKey('contest/2123/A');
    const state = updateProblemClock(createProblemClock(), { type: 'start', mode: 'timer' }, 1000);
    assert.equal(saveProblemClock(key, state), true);
    const restored = loadProblemClock(key);
    assert.ok(restored);
    assert.equal(problemClockReading(restored, 11000).seconds, 1490);
    assert.equal(loadProblemClockVisibility(), true);
    saveProblemClockVisibility(false);
    assert.equal(loadProblemClockVisibility(), false);
    assert.deepEqual(loadProblemClock(key), state);
    assert.equal(loadProblemClock(problemClockStorageKey('contest/2123/B')), null);
    values.set(key, '{"mode":"timer","durationSeconds":-5}');
    assert.equal(loadProblemClock(key), null);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
