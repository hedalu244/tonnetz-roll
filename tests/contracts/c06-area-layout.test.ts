import { describe, expect, test } from 'vitest';
import {
  editorAreaLayout,
  editorMinimumWidth,
  layoutResizeRange,
} from '../../src/application/editor';
import { buildScene } from '../../src/application/scene';
import type { LayoutPreferences } from '../../src/application/config';
import {
  createDefaultAppConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  createThemePresets,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { resolveAppearance } from '../../src/application/config';
import { deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';

const SIZE = Object.freeze({ width: 1000, height: 300 });
const VIEW = deepFreeze({
  ...createDefaultViewConfig(),
  scrollbarSizePx: 10,
  tonnetzMinWidthPx: 100,
  keyboardMinWidthPx: 40,
  keyboardMaxWidthPx: 120,
  rollMinWidthPx: 150,
});
const LAYOUT: LayoutPreferences = deepFreeze({
  trackPanelWidthPx: 200,
  tonnetzWidthPx: 300,
  keyboardWidthPx: 80,
  velocityLaneHeightPx: 120,
  tonnetzVisible: true,
  keyboardVisible: true,
});
const VERTICAL_VIEW = deepFreeze({
  ...VIEW,
  rulerHeightPx: 20,
  velocityLaneMinHeightPx: 40,
  rollMinHeightPx: 100,
});

describe('C06 editor area layout', () => {
  test.each([
    ['sufficient width', 1000, {}, 300, 80, 610],
    ['keyboard shrinks', 520, {}, 300, 60, 150],
    ['Tonnetz also shrinks', 410, {}, 210, 40, 150],
    ['minimum sum does not fit', 260, {}, 100, 40, 110],
    ['content is narrower than minimum', 110, {}, 100, 0, 0],
    ['Tonnetz hidden', 1000, { tonnetzVisible: false }, 0, 80, 910],
    ['keyboard hidden', 1000, { keyboardVisible: false }, 300, 0, 690],
    [
      'both hidden',
      1000,
      { tonnetzVisible: false, keyboardVisible: false },
      0,
      0,
      990,
    ],
    [
      'Tonnetz preferred width is below minimum',
      1000,
      { tonnetzWidthPx: 50 },
      100,
      80,
      810,
    ],
    [
      'keyboard preferred width is above maximum',
      1000,
      { keyboardWidthPx: 500 },
      300,
      120,
      570,
    ],
  ] as const)(
    'places all areas for %s',
    (_name, width, overrides, tonnetzWidth, keyboardWidth, rollWidth) => {
      const layout: LayoutPreferences = deepFreeze({ ...LAYOUT, ...overrides });
      const input = deepFreeze({
        view: VIEW,
        layoutPreferences: layout,
        size: { width, height: SIZE.height },
      });
      const original = structuredClone(input);
      const areas = editorAreaLayout(
        input.view,
        input.layoutPreferences,
        input.size,
        true,
      );

      expect(areas.tonnetz.width).toBe(tonnetzWidth);
      expect(areas.keyboard.width).toBe(keyboardWidth);
      expect(areas.roll.width).toBe(rollWidth);
      expect(areas.keyboard.x).toBe(tonnetzWidth);
      expect(areas.roll.x).toBe(tonnetzWidth + keyboardWidth);
      for (const area of [areas.ruler, areas.velocity, areas.timeScrollbar]) {
        expect(area.x).toBe(areas.roll.x);
        expect(area.width).toBe(areas.roll.width);
      }
      for (const area of Object.values(areas)) {
        expect(area.width).toBeGreaterThanOrEqual(0);
      }
      expect(input).toEqual(original);
    },
  );

  test.each([
    ['sufficient height', 400, true, 120, 250, 120],
    ['piano roll shrinks first', 230, true, 120, 100, 100],
    ['both reach their minimum', 170, true, 120, 100, 40],
    ['minimum sum does not fit', 150, true, 120, 80, 40],
    ['lane minimum does not fit', 60, true, 120, 0, 30],
    ['lane hidden', 400, false, 120, 370, 0],
    ['preferred height below minimum', 400, true, 20, 330, 40],
  ] as const)(
    'places areas vertically for %s',
    (
      _name,
      height,
      velocityLaneVisible,
      velocityLaneHeightPx,
      rollHeight,
      velocityHeight,
    ) => {
      const layout: LayoutPreferences = deepFreeze({
        ...LAYOUT,
        velocityLaneHeightPx,
      });
      const input = deepFreeze({
        view: VERTICAL_VIEW,
        layoutPreferences: layout,
        size: { width: 1000, height },
      });
      const original = structuredClone(input);
      const areas = editorAreaLayout(
        input.view,
        input.layoutPreferences,
        input.size,
        velocityLaneVisible,
      );

      expect(areas.ruler.y).toBe(0);
      expect(areas.ruler.height).toBe(20);
      for (const area of [
        areas.roll,
        areas.tonnetz,
        areas.keyboard,
        areas.pitchScrollbar,
      ]) {
        expect(area.y).toBe(20);
        expect(area.height).toBe(rollHeight);
      }
      expect(areas.velocity.y).toBe(20 + rollHeight);
      expect(areas.velocity.height).toBe(velocityHeight);
      expect(areas.timeScrollbar.y).toBe(20 + rollHeight + velocityHeight);
      expect(areas.timeScrollbar.height).toBe(10);
      for (const area of Object.values(areas)) {
        expect(area.height).toBeGreaterThanOrEqual(0);
      }
      expect(input).toEqual(original);
    },
  );

  test('counts only visible area minimums in the editor minimum width', () => {
    expect(editorMinimumWidth(VIEW, LAYOUT)).toBe(300);
    expect(editorMinimumWidth(VIEW, { ...LAYOUT, tonnetzVisible: false })).toBe(
      200,
    );
    expect(
      editorMinimumWidth(VIEW, {
        ...LAYOUT,
        tonnetzVisible: false,
        keyboardVisible: false,
      }),
    ).toBe(160);
  });

  test('keeps Tonnetz transform and representative projection when hidden', () => {
    const project = createDefaultProject();
    const config = createDefaultAppConfig();
    const input = deepFreeze({
      project,
      timelineDefaults,
      appearance: resolveAppearance(config.appearance, createThemePresets()),
      session: createDefaultSession(project),
      previews: [],
      hiddenNoteIds: [],
      velocityPreview: new Map(),
      marquee: null,
      displayHead: 0,
      playHead: null,
      view: createDefaultViewConfig(),
      noteEditing: config.mouse.editing,
      midiReference: DEFAULT_MIDI_REFERENCE,
      size: SIZE,
      layoutPreferences: config.layout,
    });
    const visible = buildScene(input);
    const hidden = buildScene(
      deepFreeze({
        ...input,
        layoutPreferences: {
          ...input.layoutPreferences,
          tonnetzVisible: false,
        },
      }),
    );

    expect(hidden.geometry.tonnetz).not.toBeNull();
    expect(hidden.tonnetz.nodes).toEqual([]);
    expect(hidden.pitchRows.map(({ y }) => y)).toEqual(
      visible.pitchRows.map(({ y }) => y),
    );
    expect(hidden.geometry.timeAxis.pixelsPerTick).toBe(
      visible.geometry.timeAxis.pixelsPerTick,
    );
    expect(hidden.geometry.timeAxis.originTick).toBe(
      visible.geometry.timeAxis.originTick,
    );
    expect(hidden.geometry.timeAxis.originX).toBe(
      hidden.geometry.layout.roll.x,
    );
  });
});

describe('C06 layout resize range', () => {
  const view = deepFreeze(VERTICAL_VIEW);
  const areas = deepFreeze(editorAreaLayout(view, LAYOUT, SIZE, true));

  test.each([
    ['trackPanelWidthPx', 200, 160, 660],
    ['tonnetzWidthPx', 300, 100, 760],
    ['keyboardWidthPx', 80, 40, 120],
    ['velocityLaneHeightPx', 120, 40, 170],
  ] as const)(
    'uses the configured minimum and available range for %s',
    (key, displaySize, min, max) => {
      const input = deepFreeze({ view, areas, key, displaySize });
      const original = structuredClone(input);

      expect(layoutResizeRange(view, areas, key, displaySize)).toEqual({
        min,
        max,
      });
      expect(input).toEqual(original);
    },
  );

  test('does not grow when the roll is already at its minimum size', () => {
    const minimumRollAreas = deepFreeze({
      ...areas,
      roll: {
        ...areas.roll,
        width: view.rollMinWidthPx,
        height: view.rollMinHeightPx,
      },
    });

    for (const [key, displaySize] of [
      ['trackPanelWidthPx', 200],
      ['tonnetzWidthPx', 300],
      ['keyboardWidthPx', 80],
      ['velocityLaneHeightPx', 120],
    ] as const) {
      expect(
        layoutResizeRange(view, minimumRollAreas, key, displaySize).max,
      ).toBe(displaySize);
    }
  });

  test('keeps the maximum at or above the minimum in a narrow window', () => {
    const narrowAreas = deepFreeze(
      editorAreaLayout(view, LAYOUT, { width: 110, height: 70 }, true),
    );

    for (const key of [
      'trackPanelWidthPx',
      'tonnetzWidthPx',
      'keyboardWidthPx',
      'velocityLaneHeightPx',
    ] as const) {
      const range = layoutResizeRange(view, narrowAreas, key, 0);
      expect(range.max).toBeGreaterThanOrEqual(range.min);
    }
  });
});
