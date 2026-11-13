import { describe, expect, test } from 'vitest';
import {
  editorAreaLayout,
  editorMinimumWidth,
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
  rollMinWidthPx: 150,
});
const LAYOUT: LayoutPreferences = deepFreeze({
  trackPanelWidthPx: 200,
  tonnetzWidthPx: 300,
  keyboardWidthPx: 80,
  tonnetzVisible: true,
  keyboardVisible: true,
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
  ] as const)(
    'places all areas for %s',
    (_name, width, overrides, tonnetzWidth, keyboardWidth, rollWidth) => {
      const layout: LayoutPreferences = deepFreeze({ ...LAYOUT, ...overrides });
      const input = deepFreeze({
        view: VIEW,
        layout,
        size: { width, height: SIZE.height },
      });
      const original = structuredClone(input);
      const areas = editorAreaLayout(
        input.view,
        input.layout,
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
      layout: config.layout,
    });
    const visible = buildScene(input);
    const hidden = buildScene(
      deepFreeze({
        ...input,
        layout: { ...input.layout, tonnetzVisible: false },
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
