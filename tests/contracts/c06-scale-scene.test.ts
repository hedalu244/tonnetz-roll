import { describe, expect, test } from 'vitest';
import type {
  MidiNote,
  Note,
  NoteId,
  Project,
  Tick,
  TickDuration,
  Velocity,
} from '../../src/core/model';
import { pitchFromMidi } from '../../src/core/midi';
import {
  hitTest,
  buildScene,
  type SceneInput,
} from '../../src/application/scene';
import {
  createDefaultAppConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  createThemePresets,
  DEFAULT_MIDI_REFERENCE,
  createDefaultPitchSystem,
} from '../../src/composition/defaults';
import {
  expandPitchClassPreset,
  resolveAppearance,
} from '../../src/application/config';
import { deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';
import {
  defaultResolvedTonnetzShape,
  SPELLED_ORTHOGONAL_HORIZONTAL_FORM,
} from '../fixtures/tonnetz-shapes';

const SIZE = Object.freeze({ width: 1600, height: 800 });
const PRESETS = createThemePresets();
const DEFAULT_APPEARANCE = resolveAppearance(
  createDefaultAppConfig().appearance,
  PRESETS,
);
const DIMMED_APPEARANCE = resolveAppearance(
  {
    ...createDefaultAppConfig().appearance,
    notes: {
      ...createDefaultAppConfig().appearance.notes,
      outsideScale: {
        enabled: true,
        modulation: {
          lightnessScale: 0.45,
          chromaScale: 1,
        },
      },
    },
    glow: {
      ...createDefaultAppConfig().appearance.glow,
      outsideScale: {
        enabled: true,
        modulation: {
          lightnessScale: 0.45,
          chromaScale: 1,
        },
      },
    },
  },
  PRESETS,
);
const PITCH_CLASS_APPEARANCE = resolveAppearance(
  {
    ...createDefaultAppConfig().appearance,
    keyboard: {
      ...createDefaultAppConfig().appearance.keyboard,
      soundSource: 'pitch-class',
      outsideScale: {
        enabled: true,
        modulation: {
          lightnessScale: 0.45,
          chromaScale: 1,
        },
      },
    },
    tonnetz: {
      ...createDefaultAppConfig().appearance.tonnetz,
      soundSource: 'pitch-class',
      outsideScale: {
        enabled: true,
        modulation: {
          lightnessScale: 0.45,
          chromaScale: 1,
        },
      },
    },
  },
  PRESETS,
);

function pitch(project: Project, midi: number) {
  const result = pitchFromMidi(
    project.space,
    midi as MidiNote,
    DEFAULT_MIDI_REFERENCE,
    {
      horizontalForm: SPELLED_ORTHOGONAL_HORIZONTAL_FORM,
    },
  );
  if (!result.ok) throw new Error(`MIDI ${midi} cannot be mapped`);
  return result.value;
}

function note(
  project: Project,
  id: string,
  midi: number,
  start: number,
  duration: number,
  velocity = 96,
): Note {
  return {
    id: id as NoteId,
    trackId: project.tracks[0]!.id,
    pitch: pitch(project, midi),
    start: start as Tick,
    duration: duration as TickDuration,
    velocity: velocity as Velocity,
  };
}

function input(
  project = createDefaultProject(),
  overrides: Partial<SceneInput> = {},
): SceneInput {
  return {
    project,
    timelineMaps: null,
    timelineDefaults,
    timelineEditor: null,
    appearance: DEFAULT_APPEARANCE,
    session: {
      ...createDefaultSession(project),
      velocityLaneVisible: false,
      velocityLaneMinimized: false,
    },
    previews: [],
    hiddenNoteIds: [],
    velocityPreview: new Map(),
    marquee: null,
    displayHead: 0,
    playHead: null,
    view: createDefaultViewConfig(),
    tonnetzShape: defaultResolvedTonnetzShape(),
    tonnetzDisplay: createDefaultAppConfig().tonnetzDisplay,
    noteEditing: createDefaultAppConfig().mouse.editing,
    pitchSystem: createDefaultPitchSystem(project.space),
    size: SIZE,
    layoutPreferences: createDefaultAppConfig().layout,
    layoutAnchor: null,
    ...overrides,
  };
}

function scene(value: SceneInput) {
  return buildScene(deepFreeze(value));
}

function scaledProject(notes: readonly Note[] = []): Project {
  const project = createDefaultProject();
  return deepFreeze({
    ...project,
    notes,
    scaleMap: [
      { at: 1920 as Tick, scale: { fifths: 1, mode: 'major' as const } },
    ],
  });
}

function keyAt(value: ReturnType<typeof buildScene>, step: number) {
  const found = value.keyboard.keys.find((key) => key.step === step);
  if (found === undefined) throw new Error(`Step ${step} key is not visible`);
  return found;
}

function nodeAt(value: ReturnType<typeof buildScene>, step: number) {
  const found = value.tonnetz.nodes.find((node) => node.step === step);
  if (found === undefined) throw new Error(`Step ${step} node is not visible`);
  return found;
}

describe('C06 Scene scale-aware drawing DTOs', () => {
  test('uses the display tick scale for matching keyboard keys and Tonnetz nodes', () => {
    const project = scaledProject();
    const before = scene(
      input(project, { displayHead: 1919, appearance: PITCH_CLASS_APPEARANCE }),
    );
    const boundary = scene(
      input(project, { displayHead: 1920, appearance: PITCH_CLASS_APPEARANCE }),
    );

    expect(keyAt(before, 5).inScale).toBe(true);
    expect(nodeAt(before, 5).inScale).toBe(true);
    expect(keyAt(before, 6).inScale).toBe(false);
    expect(nodeAt(before, 6).inScale).toBe(false);
    expect(keyAt(boundary, 5).inScale).toBe(false);
    expect(nodeAt(boundary, 5).inScale).toBe(false);
    expect(keyAt(boundary, 6).inScale).toBe(true);
    expect(nodeAt(boundary, 6).inScale).toBe(true);
    expect(keyAt(boundary, 5).style.fill.l).toBeCloseTo(
      DEFAULT_APPEARANCE.pitchClassColors[5]!.l * 0.45,
    );
    expect(keyAt(boundary, 5).style).toEqual(nodeAt(boundary, 5).style);
  });

  test('splits visible row backgrounds at scale changes and clips their rectangles', () => {
    const project = deepFreeze({
      ...createDefaultProject(),
      scaleMap: [
        { at: 1920 as Tick, scale: { fifths: -1, mode: 'major' as const } },
      ],
    });
    const first = scene(input(project));
    const b = first.pitchRows.find((row) => row.step === 11);
    const bb = first.pitchRows.find((row) => row.step === 10);
    if (b === undefined || bb === undefined)
      throw new Error('visible B rows are missing');
    const visibleEnd =
      first.geometry.timeAxis.originTick +
      first.geometry.layout.roll.width / first.geometry.timeAxis.pixelsPerTick;

    expect(b.inScale).toBe(true);
    expect(
      b.colorSegments.map(({ from, to, inScale }) => [from, to, inScale]),
    ).toEqual([
      [0, 1920, true],
      [1920, visibleEnd, false],
    ]);
    expect(bb.colorSegments.map(({ inScale }) => inScale)).toEqual([
      false,
      true,
    ]);
    for (const row of [b, bb]) {
      for (const segment of row.colorSegments) {
        expect(segment.to).toBeGreaterThan(segment.from);
        expect(segment.rect.width).toBeGreaterThan(0);
        expect(segment.rect.x).toBeGreaterThanOrEqual(
          first.geometry.layout.roll.x,
        );
        expect(segment.rect.x + segment.rect.width).toBeLessThanOrEqual(
          first.geometry.layout.roll.x +
            first.geometry.layout.roll.width +
            1e-8,
        );
      }
    }
  });

  test('uses preceding scales at a scrolled left edge, handles exact boundaries, and supports empty maps', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      scaleMap: [
        { at: 1920 as Tick, scale: { fifths: -1, mode: 'major' as const } },
        { at: 4000 as Tick, scale: { fifths: 0, mode: 'major' as const } },
      ],
    });
    const session = createDefaultSession(project);
    const scrolled = scene(
      input(project, {
        session: {
          ...session,
          viewport: { ...session.viewport, scrollTick: 2400 as Tick },
        },
      }),
    );
    const b = scrolled.pitchRows.find((row) => row.step === 11);
    if (b === undefined) throw new Error('visible B row is missing');
    expect(
      b.colorSegments.map(({ from, to, inScale }) => [from, to, inScale]),
    ).toEqual([
      [2400, 4000, false],
      [
        4000,
        2400 +
          scrolled.geometry.layout.roll.width /
            scrolled.geometry.timeAxis.pixelsPerTick,
        true,
      ],
    ]);

    const zoomed = scene(
      input(project, {
        session: {
          ...session,
          viewport: {
            ...session.viewport,
            scrollTick: 2400 as Tick,
            pixelsPerTick: session.viewport.pixelsPerTick * 2,
          },
        },
      }),
    );
    const zoomedB = zoomed.pitchRows.find((row) => row.step === 11);
    if (zoomedB === undefined) throw new Error('visible B row is missing');
    expect(zoomedB.colorSegments.map(({ inScale }) => inScale)).toEqual([
      false,
      true,
    ]);
    expect(
      zoomedB.colorSegments.at(-1)!.rect.x +
        zoomedB.colorSegments.at(-1)!.rect.width,
    ).toBeLessThanOrEqual(
      zoomed.geometry.layout.roll.x + zoomed.geometry.layout.roll.width + 1e-8,
    );

    const exactBoundary = scene(
      input(project, {
        session: {
          ...session,
          viewport: { ...session.viewport, scrollTick: 4000 as Tick },
        },
      }),
    );
    const exactB = exactBoundary.pitchRows.find((row) => row.step === 11);
    if (exactB === undefined) throw new Error('visible B row is missing');
    expect(exactB.colorSegments[0]?.from).toBe(4000);
    expect(exactB.colorSegments[0]?.inScale).toBe(true);
    expect(exactB.colorSegments.every(({ to, from }) => to > from)).toBe(true);

    const empty = scene(input(base));
    const defaultB = empty.pitchRows.find((row) => row.step === 11);
    if (defaultB === undefined) throw new Error('visible B row is missing');
    expect(defaultB.colorSegments).toHaveLength(1);
    expect(defaultB.colorSegments[0]?.inScale).toBe(true);
  });

  test('splits notes at scale changes and dims each segment independently', () => {
    const fProject = scaledProject([
      note(createDefaultProject(), 'f', 65, 960, 1920),
    ]);
    const fsProject = scaledProject([
      note(createDefaultProject(), 'fs', 66, 960, 1920),
    ]);
    const dimF = scene(input(fProject, { appearance: DIMMED_APPEARANCE }));
    const dimFs = scene(input(fsProject, { appearance: DIMMED_APPEARANCE }));
    const plainF = scene(input(fProject));
    const fSegments = dimF.roll.notes[0]!.colorSegments;
    const fsSegments = dimFs.roll.notes[0]!.colorSegments;

    expect(fSegments.map(({ from, to }) => [from, to])).toEqual([
      [960, 1920],
      [1920, 2880],
    ]);
    expect(fSegments[0]!.style.fill.l).toBeGreaterThan(
      fSegments[1]!.style.fill.l,
    );
    expect(fsSegments[0]!.style.fill.l).toBeLessThan(
      fsSegments[1]!.style.fill.l,
    );
    expect(plainF.roll.notes[0]?.colorSegments[0]?.style).toEqual(
      plainF.roll.notes[0]?.colorSegments[1]?.style,
    );
  });

  test('keeps boundaries half-open and spans several changes without gaps', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      notes: [
        note(base, 'starts-at-change', 65, 1920, 480),
        note(base, 'ends-at-change', 65, 960, 960),
        note(base, 'spans-changes', 65, 0, 3840),
      ],
      scaleMap: [
        { at: 960 as Tick, scale: { fifths: 1, mode: 'major' as const } },
        { at: 1920 as Tick, scale: { fifths: 2, mode: 'major' as const } },
        { at: 2880 as Tick, scale: { fifths: -1, mode: 'minor' as const } },
      ],
    });
    const result = scene(input(project));
    const byId = new Map(result.roll.notes.map((item) => [item.id, item]));

    expect(
      byId
        .get('starts-at-change' as NoteId)
        ?.colorSegments.map(({ from, to }) => [from, to]),
    ).toEqual([[1920, 2400]]);
    expect(
      byId
        .get('ends-at-change' as NoteId)
        ?.colorSegments.map(({ from, to }) => [from, to]),
    ).toEqual([[960, 1920]]);
    const spanning = byId.get('spans-changes' as NoteId)!.colorSegments;
    expect(spanning.map(({ from, to }) => [from, to])).toEqual([
      [0, 960],
      [960, 1920],
      [1920, 2880],
      [2880, 3840],
    ]);
    expect(
      spanning.every(
        (segment, index) =>
          index === 0 || spanning[index - 1]!.to === segment.from,
      ),
    ).toBe(true);
  });

  test('uses earlier scale changes for segments crossing the visible left edge', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      notes: [note(base, 'long', 65, 0, 5000)],
      scaleMap: [
        { at: 1920 as Tick, scale: { fifths: 1, mode: 'major' as const } },
        { at: 2880 as Tick, scale: { fifths: 2, mode: 'major' as const } },
      ],
    });
    const session = createDefaultSession(project);
    const result = scene(
      input(project, {
        appearance: DIMMED_APPEARANCE,
        session: {
          ...session,
          viewport: { ...session.viewport, scrollTick: 2400 as Tick },
        },
      }),
    );
    const segments = result.roll.notes[0]!.colorSegments;
    expect(segments[0]).toMatchObject({ from: 1920, to: 2880 });
    expect(segments[0]!.style.fill.l).toBeCloseTo(
      project.tracks[0]!.color.l *
        DIMMED_APPEARANCE.notes.outsideScale.modulation.lightnessScale,
    );
    expect(segments.every(({ rect }) => rect.width > 0)).toBe(true);
  });

  test('recomputes active and preview glows from the displayed scale', () => {
    const base = createDefaultProject();
    const project = scaledProject([note(base, 'f', 65, 960, 1920)]);
    const preview = {
      trackId: project.tracks[0]!.id,
      pitch: pitch(project, 65),
      direction: 'forward' as const,
      start: 960 as Tick,
      duration: 1920 as TickDuration,
      velocity: 96 as Velocity,
      sourcePoint: null,
    };
    const result = scene(
      input(project, {
        appearance: DIMMED_APPEARANCE,
        displayHead: 1920,
        previews: [preview],
      }),
    );
    const node = nodeAt(result, 5);
    const band = result.pitchBands.find((item) => item.step === 5);
    expect(node.glow?.style.fill).toEqual(band?.glow?.style.fill);
    expect(node.previewGlow?.style.fill.l).toBeLessThan(
      project.tracks[0]!.color.l,
    );
    expect(node.subGlow?.style).toEqual(node.glow?.style);
    expect(band?.glow?.style).toEqual(node.glow?.style);
  });

  test('splits preview ghosts and leaves durationless previews without segments', () => {
    const project = scaledProject();
    const basePreview = {
      trackId: project.tracks[0]!.id,
      pitch: pitch(project, 65),
      direction: 'forward' as const,
      start: 960 as Tick,
      velocity: 96 as Velocity,
      sourcePoint: null,
    };
    const result = scene(
      input(project, {
        previews: [
          { ...basePreview, duration: 1920 as TickDuration },
          { ...basePreview, duration: null },
        ],
      }),
    );
    expect(
      result.roll.previews[0]?.colorSegments.map(({ from, to }) => [from, to]),
    ).toEqual([
      [960, 1920],
      [1920, 2880],
    ]);
    expect(result.roll.previews[1]?.colorSegments).toEqual([]);
  });

  test('keeps a split note as one hit target and derives stem style at its start', () => {
    const base = createDefaultProject();
    const target = note(base, 'one-note', 65, 960, 1920, 72);
    const project = deepFreeze({
      ...base,
      notes: [target],
      scaleMap: [
        { at: 1920 as Tick, scale: { fifths: 1, mode: 'major' as const } },
      ],
    });
    const session = createDefaultSession(project);
    const result = scene(
      input(project, {
        appearance: DIMMED_APPEARANCE,
        displayHead: 2000,
        session: {
          ...session,
          velocityLaneVisible: true,
          velocityLaneMinimized: false,
        },
      }),
    );
    const rendered = result.roll.notes[0]!;
    const middle = {
      x: rendered.rect.x + rendered.rect.width / 2,
      y: rendered.rect.y + rendered.rect.height / 2,
    };
    const hit = hitTest(result, 'roll', middle);
    const leftHit = hitTest(result, 'roll', {
      ...middle,
      x: rendered.rect.x + 1,
    });
    const rightHit = hitTest(result, 'roll', {
      ...middle,
      x: rendered.rect.x + rendered.rect.width - 1,
    });

    expect(result.roll.notes).toHaveLength(1);
    expect(rendered.id).toBe(target.id);
    expect(rendered.colorSegments).toHaveLength(2);
    expect(hit).toMatchObject({ kind: 'note', id: target.id, zone: 'body' });
    expect(leftHit).toMatchObject({
      kind: 'note',
      id: target.id,
      zone: 'start',
    });
    expect(rightHit).toMatchObject({
      kind: 'note',
      id: target.id,
      zone: 'end',
    });
    expect(result.velocity?.stems[0]?.style.fill.l).toBeGreaterThan(
      result.roll.notes[0]!.colorSegments[1]!.style.fill.l,
    );
  });

  test('keeps the selected outline and active outline tied to their scene segment styles', () => {
    const base = createDefaultProject();
    const activeNote = note(base, 'active', 65, 960, 1920);
    const project = deepFreeze({
      ...base,
      notes: [activeNote],
      scaleMap: [
        { at: 1920 as Tick, scale: { fifths: 1, mode: 'major' as const } },
      ],
    });
    const active = scene(
      input(project, {
        appearance: DIMMED_APPEARANCE,
        displayHead: 1920,
      }),
    ).roll.notes[0]!;
    const selected = scene(
      input(project, {
        appearance: DIMMED_APPEARANCE,
        displayHead: 1920,
        session: {
          ...createDefaultSession(project),
          selection: [activeNote.id],
        },
      }),
    ).roll.notes[0]!;

    expect(active.active).toBe(true);
    expect(active.outline).toEqual(active.colorSegments[1]?.style.outline);
    expect(selected.outline).toEqual(
      DIMMED_APPEARANCE.theme.colors.selectionOutline,
    );
  });

  test('changes note color source independently from glow and geometry', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      notes: [note(base, 'c', 60, 0, 960)],
    });
    const palette = expandPitchClassPreset('fifths-hues', {
      lightness: 0.7,
      chroma: 0.12,
      startHue: 25,
    });
    if (!palette.ok) throw new Error('test palette is invalid');
    const pitchClassAppearance = resolveAppearance(
      {
        ...createDefaultAppConfig().appearance,
        notes: {
          ...createDefaultAppConfig().appearance.notes,
          soundSource: 'pitch-class',
        },
        pitchClassColors: palette.value,
      },
      PRESETS,
    );
    const trackScene = scene(input(project));
    const pitchClassScene = scene(
      input(project, { appearance: pitchClassAppearance }),
    );
    const trackNode = nodeAt(trackScene, 0);
    const pitchClassNode = nodeAt(pitchClassScene, 0);
    const trackBand = trackScene.pitchBands.find(({ step }) => step === 0);
    const pitchClassBand = pitchClassScene.pitchBands.find(
      ({ step }) => step === 0,
    );

    expect(pitchClassNode.center).toEqual(trackNode.center);
    expect(pitchClassNode.glow?.level).toBe(trackNode.glow?.level);
    expect(pitchClassBand?.y).toBe(trackBand?.y);
    expect(pitchClassBand?.height).toBe(trackBand?.height);
    expect(pitchClassNode.glow?.style.fill).toEqual(trackNode.glow?.style.fill);
    expect(pitchClassNode.glow?.level).toBe('active');
  });
});
