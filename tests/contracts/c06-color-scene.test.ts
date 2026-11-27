import { describe, expect, test } from 'vitest';
import { createSceneBuilder } from '../../src/application/scene';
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

describe('C06 appearance-driven scene values', () => {
  test('builder refreshes affected surface styles without changing other scene data', () => {
    const project = createDefaultProject();
    const config = createDefaultAppConfig();
    const session = createDefaultSession(project);
    const builder = createSceneBuilder();
    const baseInput = {
      project,
      timelineMaps: null,
      timelineDefaults,
      timelineEditor: null,
      appearance: resolveAppearance(config.appearance, createThemePresets()),
      session,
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
      size: { width: 1000, height: 600 },
      layoutPreferences: config.layout,
      layoutAnchor: null,
    } as const;
    const first = builder(deepFreeze(baseInput));
    const palette = config.appearance.pitchClassColors.map((color) => ({
      ...color,
      l: 0.55,
      c: 0.22,
    })) as unknown as typeof config.appearance.pitchClassColors;
    const changedAppearance = resolveAppearance(
      deepFreeze({
        ...config.appearance,
        pitchClassColors: palette,
        keyboard: {
          ...config.appearance.keyboard,
          soundSource: 'pitch-class' as const,
        },
      }),
      createThemePresets(),
    );
    const second = builder(
      deepFreeze({ ...baseInput, appearance: changedAppearance }),
    );
    expect(second.keyboard.keys.map(({ style }) => style)).not.toEqual(
      first.keyboard.keys.map(({ style }) => style),
    );
    expect(
      second.tonnetz.nodes.map(({ center, step }) => ({ center, step })),
    ).toEqual(
      first.tonnetz.nodes.map(({ center, step }) => ({ center, step })),
    );
    expect(second.roll.notes.map(({ id, rect }) => ({ id, rect }))).toEqual(
      first.roll.notes.map(({ id, rect }) => ({ id, rect })),
    );
    expect(project).toEqual(createDefaultProject());
  });

  test('changing every pitch-class color leaves scene DTOs unchanged when no target reads them', () => {
    const project = createDefaultProject();
    const config = createDefaultAppConfig();
    const baseInput = {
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
      size: { width: 1000, height: 600 },
      layoutPreferences: config.layout,
      layoutAnchor: null,
    } as const;
    const builder = createSceneBuilder();
    const first = builder(deepFreeze(baseInput));
    const changedPalette = config.appearance.pitchClassColors.map(
      (color, index) => ({ ...color, h: (color.h + 137 + index) % 360 }),
    ) as unknown as typeof config.appearance.pitchClassColors;
    const appearance = resolveAppearance(
      deepFreeze({ ...config.appearance, pitchClassColors: changedPalette }),
      createThemePresets(),
    );
    const second = builder(deepFreeze({ ...baseInput, appearance }));
    expect(second.keyboard.keys.map(({ style }) => style)).toEqual(
      first.keyboard.keys.map(({ style }) => style),
    );
    expect(second.tonnetz.nodes.map(({ style }) => style)).toEqual(
      first.tonnetz.nodes.map(({ style }) => style),
    );
    expect(second.pitchBands).toEqual(first.pitchBands);
    expect(second.roll).toEqual(first.roll);
  });
});
