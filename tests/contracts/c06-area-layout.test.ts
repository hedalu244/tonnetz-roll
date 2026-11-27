import { describe, expect, test } from 'vitest';
import {
  columnDisplays,
  editorAreaLayout,
  editorMinimumWidth,
  layoutResizeRange,
  visibleTimelineLanes,
  velocityLaneDisplay,
} from '../../src/application/editor';
import { buildScene } from '../../src/application/scene';
import type { LayoutPreferences } from '../../src/application/config';
import {
  createDefaultAppConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  createThemePresets,
  createDefaultPitchSystem,
} from '../../src/composition/defaults';
import { resolveAppearance } from '../../src/application/config';
import { deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';
import { defaultResolvedTonnetzShape } from '../fixtures/tonnetz-shapes';

const SIZE = Object.freeze({ width: 1000, height: 300 });
const VIEW = deepFreeze({
  ...createDefaultViewConfig(),
  rulerBarRowHeightPx: 16,
  rulerLaneHeightPx: 12,
  minimizedAreaSizePx: 20,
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
  trackPanelVisible: true,
  trackPanelMinimized: false,
  tonnetzVisible: true,
  tonnetzMinimized: false,
  keyboardVisible: true,
  keyboardMinimized: false,
  tonnetzSpelledLabels: false,
  tonnetzFifthsStart: -1,
  tempoLaneVisible: true,
  meterLaneVisible: true,
  scaleLaneVisible: true,
});
const VERTICAL_VIEW = deepFreeze({
  ...VIEW,
  rulerBarRowHeightPx: 8,
  rulerLaneHeightPx: 4,
  velocityLaneMinHeightPx: 40,
  rollMinHeightPx: 100,
});

describe('C06 editor area layout', () => {
  test('stacks timeline lanes above the bar row and clips lanes first', () => {
    const areas = editorAreaLayout(VIEW, LAYOUT, SIZE, 'shown');
    expect(areas.rulerRows).toEqual({
      tempo: { x: areas.roll.x, y: 0, width: areas.roll.width, height: 12 },
      meter: { x: areas.roll.x, y: 12, width: areas.roll.width, height: 12 },
      scale: { x: areas.roll.x, y: 24, width: areas.roll.width, height: 12 },
      bars: { x: areas.roll.x, y: 36, width: areas.roll.width, height: 16 },
    });
    expect(areas.roll.y).toBe(52);
    expect(areas.columnHeaders.tonnetz.y).toBe(areas.rulerRows.bars.y);
    expect(areas.columnHeaders.tonnetz.height).toBe(
      areas.rulerRows.bars.height,
    );

    const clipped = editorAreaLayout(
      VIEW,
      LAYOUT,
      { width: SIZE.width, height: 55 },
      'shown',
    );
    expect(clipped.rulerRows).toEqual({
      tempo: { x: clipped.roll.x, y: 0, width: clipped.roll.width, height: 12 },
      meter: {
        x: clipped.roll.x,
        y: 12,
        width: clipped.roll.width,
        height: 12,
      },
      scale: { x: clipped.roll.x, y: 24, width: clipped.roll.width, height: 5 },
      bars: {
        x: clipped.roll.x,
        y: 29,
        width: clipped.roll.width,
        height: 16,
      },
    });
    expect(clipped.ruler.height).toBe(45);
    expect(clipped.roll.y).toBe(45);
    const exhausted = editorAreaLayout(
      VIEW,
      LAYOUT,
      { width: SIZE.width, height: 50 },
      'shown',
    );
    expect(exhausted.rulerRows).toEqual({
      tempo: {
        x: exhausted.roll.x,
        y: 0,
        width: exhausted.roll.width,
        height: 12,
      },
      meter: {
        x: exhausted.roll.x,
        y: 12,
        width: exhausted.roll.width,
        height: 12,
      },
      scale: {
        x: exhausted.roll.x,
        y: 24,
        width: exhausted.roll.width,
        height: 0,
      },
      bars: {
        x: exhausted.roll.x,
        y: 24,
        width: exhausted.roll.width,
        height: 16,
      },
    });
    expect(exhausted.ruler.height).toBe(40);
    expect(exhausted.roll.y).toBe(40);
  });

  test('omits hidden timeline lanes without reserving height', () => {
    const cases = [
      {
        preferences: LAYOUT,
        rows: {
          tempo: [0, 12],
          meter: [12, 12],
          scale: [24, 12],
          bars: [36, 16],
        },
        rollY: 52,
      },
      {
        preferences: deepFreeze({ ...LAYOUT, tempoLaneVisible: false }),
        rows: {
          tempo: [0, 0],
          meter: [0, 12],
          scale: [12, 12],
          bars: [24, 16],
        },
        rollY: 40,
      },
      {
        preferences: deepFreeze({ ...LAYOUT, meterLaneVisible: false }),
        rows: {
          tempo: [0, 12],
          meter: [12, 0],
          scale: [12, 12],
          bars: [24, 16],
        },
        rollY: 40,
      },
      {
        preferences: deepFreeze({
          ...LAYOUT,
          tempoLaneVisible: false,
          meterLaneVisible: false,
          scaleLaneVisible: false,
        }),
        rows: {
          tempo: [0, 0],
          meter: [0, 0],
          scale: [0, 0],
          bars: [0, 16],
        },
        rollY: 16,
      },
    ] as const;

    for (const { preferences, rows, rollY } of cases) {
      const areas = editorAreaLayout(VIEW, preferences, SIZE, 'hidden');
      for (const row of ['tempo', 'meter', 'scale', 'bars'] as const) {
        expect(areas.rulerRows[row]).toEqual({
          x: areas.roll.x,
          y: rows[row][0],
          width: areas.roll.width,
          height: rows[row][1],
        });
      }
      expect(areas.roll.y).toBe(rollY);
      expect(areas.ruler.height).toBe(rollY);
      expect(areas.columnHeaders.tonnetz.y).toBe(areas.rulerRows.bars.y);
      expect(areas.columnHeaders.keyboard.y).toBe(areas.rulerRows.bars.y);
    }

    const allVisible = editorAreaLayout(VIEW, LAYOUT, SIZE, 'hidden');
    const noneVisible = editorAreaLayout(
      VIEW,
      deepFreeze({
        ...LAYOUT,
        tempoLaneVisible: false,
        meterLaneVisible: false,
        scaleLaneVisible: false,
      }),
      SIZE,
      'hidden',
    );
    expect(noneVisible.roll.height).toBe(allVisible.roll.height + 36);
  });

  test('lists visible timeline lanes in display order and freezes the list', () => {
    expect(visibleTimelineLanes(LAYOUT)).toEqual(['tempo', 'meter', 'scale']);
    const meterHidden = visibleTimelineLanes(
      deepFreeze({ ...LAYOUT, meterLaneVisible: false }),
    );
    expect(meterHidden).toEqual(['tempo', 'scale']);
    expect(Object.isFrozen(meterHidden)).toBe(true);
    expect(
      visibleTimelineLanes(
        deepFreeze({
          ...LAYOUT,
          tempoLaneVisible: false,
          meterLaneVisible: false,
          scaleLaneVisible: false,
        }),
      ),
    ).toEqual([]);
  });

  test('resolves area displays with visibility taking precedence', () => {
    expect(
      velocityLaneDisplay({
        velocityLaneVisible: true,
        velocityLaneMinimized: false,
      }),
    ).toBe('shown');
    expect(
      velocityLaneDisplay({
        velocityLaneVisible: true,
        velocityLaneMinimized: true,
      }),
    ).toBe('minimized');
    expect(
      columnDisplays({
        ...LAYOUT,
        tonnetzVisible: false,
        tonnetzMinimized: true,
        keyboardMinimized: true,
      }),
    ).toEqual({
      trackPanel: 'shown',
      tonnetz: 'hidden',
      keyboard: 'minimized',
    });
  });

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
        'shown',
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
      for (const area of [
        areas.tonnetz,
        areas.keyboard,
        areas.roll,
        areas.velocity,
        areas.ruler,
        areas.timeScrollbar,
        areas.pitchScrollbar,
        areas.columnHeaders.tonnetz,
        areas.columnHeaders.keyboard,
        areas.minimizedStrips.tonnetz,
        areas.minimizedStrips.keyboard,
        areas.minimizedStrips.velocity,
        areas.velocityMinimizeButton,
      ]) {
        expect(area.width).toBeGreaterThanOrEqual(0);
        expect(area.height).toBeGreaterThanOrEqual(0);
      }
      expect(input).toEqual(original);
    },
  );

  test.each([
    ['sufficient height', 400, 'shown', 120, 250, 120],
    ['piano roll shrinks first', 230, 'shown', 120, 100, 100],
    ['both reach their minimum', 170, 'shown', 120, 100, 40],
    ['minimum sum does not fit', 150, 'shown', 120, 80, 40],
    ['lane minimum does not fit', 60, 'shown', 120, 0, 30],
    ['lane hidden', 400, 'hidden', 120, 370, 0],
    ['preferred height below minimum', 400, 'shown', 20, 330, 40],
  ] as const)(
    'places areas vertically for %s',
    (
      _name,
      height,
      velocityLane,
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
        velocityLane,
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
      if (velocityLane === 'hidden') {
        expect(areas.minimizedStrips.velocity).toEqual({
          x: areas.roll.x,
          y: areas.velocity.y,
          width: 0,
          height: 0,
        });
        expect(areas.velocityMinimizeButton).toEqual({
          x: areas.roll.x,
          y: areas.velocity.y,
          width: 0,
          height: 0,
        });
      }
      for (const area of [
        areas.tonnetz,
        areas.keyboard,
        areas.roll,
        areas.velocity,
        areas.ruler,
        areas.timeScrollbar,
        areas.pitchScrollbar,
        areas.columnHeaders.tonnetz,
        areas.columnHeaders.keyboard,
        areas.minimizedStrips.tonnetz,
        areas.minimizedStrips.keyboard,
        areas.minimizedStrips.velocity,
        areas.velocityMinimizeButton,
      ]) {
        expect(area.width).toBeGreaterThanOrEqual(0);
        expect(area.height).toBeGreaterThanOrEqual(0);
      }
      expect(input).toEqual(original);
    },
  );

  test('counts only visible area minimums in the editor minimum width', () => {
    expect(editorMinimumWidth(VIEW, LAYOUT)).toBe(300);
    expect(
      editorMinimumWidth(VIEW, { ...LAYOUT, tonnetzMinimized: true }),
    ).toBe(220);
    expect(
      editorMinimumWidth(VIEW, {
        ...LAYOUT,
        tonnetzMinimized: true,
        keyboardMinimized: true,
      }),
    ).toBe(200);
    expect(
      editorMinimumWidth(VIEW, {
        ...LAYOUT,
        tonnetzMinimized: true,
        tonnetzVisible: false,
      }),
    ).toBe(200);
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

  test.each([
    [
      'Tonnetz minimized',
      1000,
      { tonnetzMinimized: true },
      20,
      80,
      0,
      80,
      20,
      100,
      890,
    ],
    [
      'keyboard minimized',
      1000,
      { keyboardMinimized: true },
      300,
      20,
      300,
      0,
      300,
      320,
      670,
    ],
    [
      'both columns minimized',
      1000,
      { tonnetzMinimized: true, keyboardMinimized: true },
      20,
      20,
      0,
      0,
      20,
      40,
      950,
    ],
    [
      'minimized Tonnetz hidden',
      1000,
      { tonnetzMinimized: true, tonnetzVisible: false },
      0,
      80,
      0,
      80,
      0,
      80,
      910,
    ],
    [
      'minimized column stays fixed in a narrow window',
      200,
      { tonnetzMinimized: true },
      20,
      40,
      0,
      40,
      20,
      60,
      130,
    ],
  ] as const)(
    'places minimized columns for %s',
    (
      _name,
      width,
      overrides,
      tonnetzColumnWidth,
      keyboardColumnWidth,
      tonnetzWidth,
      keyboardWidth,
      keyboardX,
      rollX,
      rollWidth,
    ) => {
      const preferences = deepFreeze({ ...LAYOUT, ...overrides });
      const areas = editorAreaLayout(
        VIEW,
        preferences,
        deepFreeze({ width, height: SIZE.height }),
        'shown',
      );
      const pitchHeight = areas.roll.height;
      const pitchY = areas.roll.y;

      expect(areas.tonnetz.width).toBe(tonnetzWidth);
      expect(areas.keyboard.width).toBe(keyboardWidth);
      expect(areas.keyboard.x).toBe(keyboardX);
      expect(areas.roll.x).toBe(rollX);
      expect(areas.roll.width).toBe(rollWidth);
      expect(areas.columnHeaders.tonnetz).toEqual({
        x: 0,
        y: areas.rulerRows.bars.y,
        width: tonnetzColumnWidth,
        height: areas.rulerRows.bars.height,
      });
      expect(areas.columnHeaders.keyboard).toEqual({
        x: keyboardX,
        y: areas.rulerRows.bars.y,
        width: keyboardColumnWidth,
        height: areas.rulerRows.bars.height,
      });
      expect(areas.minimizedStrips.tonnetz).toEqual(
        preferences.tonnetzVisible && preferences.tonnetzMinimized
          ? {
              x: 0,
              y: pitchY,
              width: VIEW.minimizedAreaSizePx,
              height: pitchHeight,
            }
          : { x: 0, y: pitchY, width: 0, height: 0 },
      );
      expect(areas.minimizedStrips.keyboard).toEqual(
        preferences.keyboardVisible && preferences.keyboardMinimized
          ? {
              x: keyboardX,
              y: pitchY,
              width: VIEW.minimizedAreaSizePx,
              height: pitchHeight,
            }
          : { x: keyboardX, y: pitchY, width: 0, height: 0 },
      );
    },
  );

  test.each([
    ['minimized', 400, 350, 0, 370, 20, 390],
    ['minimized in a low window', 60, 10, 0, 30, 20, 50],
  ] as const)(
    'places the minimized velocity lane for %s',
    (
      _name,
      height,
      rollHeight,
      velocityHeight,
      stripY,
      stripHeight,
      scrollbarY,
    ) => {
      const areas = editorAreaLayout(
        VERTICAL_VIEW,
        LAYOUT,
        deepFreeze({ width: 1000, height }),
        'minimized',
      );
      expect(areas.roll.height).toBe(rollHeight);
      expect(areas.velocity.height).toBe(velocityHeight);
      expect(areas.minimizedStrips.velocity).toEqual({
        x: areas.roll.x,
        y: stripY,
        width: areas.roll.width,
        height: stripHeight,
      });
      expect(areas.velocityMinimizeButton).toEqual({
        x: areas.roll.x,
        y: stripY,
        width: 0,
        height: 0,
      });
      expect(areas.timeScrollbar.y).toBe(scrollbarY);
    },
  );

  test('places the shown velocity minimize button at the right edge of the roll', () => {
    const areas = editorAreaLayout(
      VERTICAL_VIEW,
      LAYOUT,
      deepFreeze({ width: 1000, height: 400 }),
      'shown',
    );
    expect(areas.roll.height).toBe(250);
    expect(areas.velocity.height).toBe(120);
    expect(areas.minimizedStrips.velocity).toEqual({
      x: areas.roll.x,
      y: areas.velocity.y,
      width: 0,
      height: 0,
    });
    expect(areas.velocityMinimizeButton).toEqual({
      x: areas.roll.x + areas.roll.width - 20,
      y: 270,
      width: 20,
      height: 20,
    });
    expect(areas.timeScrollbar.y).toBe(390);
  });

  test('places the minimized velocity strip over the roll width', () => {
    const areas = editorAreaLayout(
      VERTICAL_VIEW,
      LAYOUT,
      deepFreeze({ width: 1000, height: 400 }),
      'minimized',
    );
    expect(areas.minimizedStrips.velocity).toEqual({
      x: areas.roll.x,
      y: 370,
      width: areas.roll.width,
      height: VERTICAL_VIEW.minimizedAreaSizePx,
    });
    expect(areas.velocityMinimizeButton).toEqual({
      x: areas.roll.x,
      y: 370,
      width: 0,
      height: 0,
    });
  });

  test('keeps Tonnetz transform and representative projection when hidden', () => {
    const project = createDefaultProject();
    const config = createDefaultAppConfig();
    const input = deepFreeze({
      project,
      timelineMaps: null,
      timelineDefaults,
      timelineEditor: null,
      appearance: resolveAppearance(config.appearance, createThemePresets()),
      session: createDefaultSession(project),
      previews: [],
      hiddenNoteIds: [],
      velocityPreview: new Map(),
      marquee: null,
      displayHead: 0,
      playHead: null,
      view: createDefaultViewConfig(),
      tonnetzShape: defaultResolvedTonnetzShape(),
      tonnetzDisplay: config.tonnetzDisplay,
      noteEditing: config.mouse.editing,
      pitchSystem: createDefaultPitchSystem(project.space),
      size: SIZE,
      layoutPreferences: config.layout,
      layoutAnchor: null,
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
  const areas = deepFreeze(editorAreaLayout(view, LAYOUT, SIZE, 'shown'));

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
      editorAreaLayout(view, LAYOUT, { width: 110, height: 70 }, 'shown'),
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
