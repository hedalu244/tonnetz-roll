import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import { zoomPitch } from '../../src/application/editor';
import {
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  createDefaultAppConfig,
  createDefaultPitchSystem,
} from '../../src/composition/defaults';
import type { Tick } from '../../src/core/model';
import { deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';

describe('C12 viewport properties', () => {
  test('pitch zoom always returns a valid scale and scroll position', () => {
    const project = deepFreeze(createDefaultProject());
    const view = deepFreeze(createDefaultViewConfig());
    const size = deepFreeze({ width: 1100, height: 640 });
    const session = createDefaultSession(project);
    const context = deepFreeze({
      project,
      timelineDefaults,
      editHead: 0 as Tick,
      view,
      layoutPreferences: createDefaultAppConfig().layout,
      size,
      velocityLane: 'hidden' as const,
      pitchSystem: createDefaultPitchSystem(project.space),
    });
    const editableStepRange = context.pitchSystem.editableStepRange;
    if (editableStepRange === null)
      throw new Error('default pitch system has no discrete edit range');
    const viewport = deepFreeze(session.viewport);

    fc.assert(
      fc.property(
        fc.double({
          min: 0.01,
          max: 100,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        fc.double({
          min: -1000,
          max: 2000,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        (factor, anchorY) => {
          const result = zoomPitch(viewport, context, factor, anchorY);
          expect(result.ok).toBe(true);
          if (!result.ok) return;
          expect(result.value.pitchRowHeight).toBeGreaterThanOrEqual(
            view.minPitchRowHeightPx,
          );
          expect(result.value.pitchRowHeight).toBeLessThanOrEqual(
            view.maxPitchRowHeightPx,
          );
          expect(result.value.scrollY).toBeGreaterThanOrEqual(0);
          expect(result.value.scrollY).toBeLessThanOrEqual(
            Math.max(
              0,
              (editableStepRange.max - editableStepRange.min + 1) *
                result.value.pitchRowHeight -
                (size.height -
                  view.scrollbarSizePx -
                  Math.min(
                    view.rulerBarRowHeightPx + view.rulerLaneHeightPx * 3,
                    size.height - view.scrollbarSizePx,
                  )),
            ),
          );
        },
      ),
    );
  });
});
