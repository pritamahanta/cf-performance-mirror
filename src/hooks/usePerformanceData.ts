import { useMemo } from 'react';
import type { DeltaInfo, ModeData, ResolvedTimeline } from '../types/performance';
import type { Category, Mode } from '../types/settings';
import { PerformanceEngine } from '../domain/performanceEngine';

interface Result {
  modeData: ModeData;
  deltaInfoByCategory: Record<Category, DeltaInfo>;
}

export function usePerformanceData(
  engine: PerformanceEngine,
  mode: Mode,
  timeline: ResolvedTimeline,
): Result {
  return useMemo(() => {
    const modeData = engine.recalc(mode, timeline);
    return { modeData, deltaInfoByCategory: modeData.deltaInfoByCategory };
  }, [engine, mode, timeline]);
}
