import { describe, expect, test } from 'vitest';
import type {
  PythagoreanMonzo,
  Note,
  NoteId,
  Project,
  Tick,
  TickDuration,
  Track,
  TrackId,
} from '../../src/core/model';
import {
  buildScene,
  createSceneBuilder,
  type SceneInput,
} from '../../src/application/scene';
import { resolveAppearance } from '../../src/application/config';
import type { OklchValue } from '../../src/application/config';
import {
  createDefaultAppConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  createThemePresets,
  createDefaultPitchSystem,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';
import {
  defaultResolvedTonnetzShape,
  stretchedResolvedTonnetzShape,
} from '../fixtures/tonnetz-shapes';

const SIZE = Object.freeze({ width: 1000, height: 600 });
const APPEARANCE = resolveAppearance(
  createDefaultAppConfig().appearance,
  createThemePresets(),
);

function expectColors(
  colors: readonly (OklchValue | undefined)[],
  expected: OklchValue,
): void {
  expect(colors).toEqual(colors.map(() => expected));
}
const C4 = Object.freeze({ two: 0, three: 0 });
const C5 = Object.freeze({ two: 20, three: -12 });

function makeNote(
  project: Project,
  id: string,
  pitch: PythagoreanMonzo,
  start = 0,
  duration = 480,
  trackId: TrackId = project.tracks[0]!.id,
): Note {
  return {
    id: id as NoteId,
    trackId,
    pitch,
    start: start as Tick,
    duration: duration as TickDuration,
    velocity: 96 as Note['velocity'],
  };
}

function makeInput(
  project = createDefaultProject(),
  overrides: Partial<SceneInput> = {},
): SceneInput {
  return {
    project,
    timelineMaps: null,
    timelineDefaults,
    timelineEditor: null,
    appearance: APPEARANCE,
    session: createDefaultSession(project),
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

function makeScene(input: SceneInput) {
  return buildScene(deepFreeze(input));
}

function nodesAt(scene: ReturnType<typeof buildScene>, step: number) {
  return scene.tonnetz.nodes.filter((node) => node.step === step);
}

function nodeAt(scene: ReturnType<typeof buildScene>, step: number) {
  const node = scene.tonnetz.nodes.find((candidate) => candidate.step === step);
  if (node === undefined)
    throw new Error(`Tonnetz node at step ${step} is missing`);
  return node;
}

function previewAt(project: Project, pitch: PythagoreanMonzo) {
  return {
    trackId: project.tracks[0]!.id,
    pitch,
    direction: 'forward' as const,
    start: 0 as Tick,
    duration: 480 as TickDuration,
    velocity: 96 as Note['velocity'],
    sourcePoint: { x: 220, y: 220 },
  };
}

describe('C06 sub-glow', () => {
  test('marks every node in an active pitch class with a sub-glow ring', () => {
    const project = createDefaultProject();
    const scene = makeScene(
      makeInput(
        { ...project, notes: [makeNote(project, 'c4', C4)] },
        {
          tonnetzShape: stretchedResolvedTonnetzShape(0.2),
        },
      ),
    );

    expect(nodesAt(scene, 0).length).toBeGreaterThan(1);
    expect(nodesAt(scene, -12).length).toBeGreaterThan(0);
    expect(nodesAt(scene, 12).length).toBeGreaterThan(0);
    expect(nodesAt(scene, -12).every(({ subGlow }) => subGlow !== null)).toBe(
      true,
    );
    expect(nodesAt(scene, 12).every(({ subGlow }) => subGlow !== null)).toBe(
      true,
    );
    expect(
      nodesAt(scene, 0).every(
        ({ glow, subGlow }) =>
          glow?.level === 'active' && subGlow?.style === glow.style,
      ),
    ).toBe(true);
    expect(
      nodesAt(scene, 2).every(
        ({ glow, subGlow }) => glow === null && subGlow === null,
      ),
    ).toBe(true);
    expectColors(
      nodesAt(scene, -12).map(({ subGlow }) => subGlow?.style.fill),
      project.tracks[0]!.color,
    );
  });

  test('keeps each octave lit and uses the edit-target color elsewhere', () => {
    const base = createDefaultProject();
    const secondTrack: Track = {
      id: 'track-2' as TrackId,
      name: 'Track 2',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    };
    const project: Project = {
      ...base,
      tracks: [...base.tracks, secondTrack],
      notes: [
        makeNote(base, 'c4', C4, 0, 480, base.tracks[0]!.id),
        makeNote(base, 'c5', C5, 0, 480, secondTrack.id),
      ],
    };
    const scene = makeScene(makeInput(project));
    const unlitOctaves = scene.tonnetz.nodes.filter(
      ({ stepInPeriod, glow }) => stepInPeriod === 0 && glow === null,
    );

    expectColors(
      nodesAt(scene, 0).map(({ glow }) => glow?.style.fill),
      base.tracks[0]!.color,
    );
    expectColors(
      nodesAt(scene, 12).map(({ glow }) => glow?.style.fill),
      secondTrack.color,
    );
    expect(
      nodesAt(scene, 0).every(
        ({ glow, subGlow }) => glow?.style === subGlow?.style,
      ),
    ).toBe(true);
    expect(unlitOctaves.length).toBeGreaterThan(0);
    expectColors(
      unlitOctaves.map(({ subGlow }) => subGlow?.style.fill),
      base.tracks[0]!.color,
    );
  });

  test('uses the strongest note color when the pitch class has different glow levels', () => {
    const base = createDefaultProject();
    const secondTrack: Track = {
      id: 'track-2' as TrackId,
      name: 'Track 2',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    };
    const project: Project = {
      ...base,
      tracks: [...base.tracks, secondTrack],
      notes: [
        makeNote(base, 'selected-c4', C4, 0, 480, base.tracks[0]!.id),
        makeNote(base, 'active-c5', C5, 0, 480, secondTrack.id),
      ],
    };
    const scene = makeScene(
      makeInput(project, {
        session: {
          ...createDefaultSession(project),
          selection: ['selected-c4' as NoteId],
        },
      }),
    );

    expect(
      nodesAt(scene, 0).every(({ glow }) => glow?.level === 'selected'),
    ).toBe(true);
    expect(
      nodesAt(scene, 12).every(({ glow }) => glow?.level === 'active'),
    ).toBe(true);
    expect(
      scene.tonnetz.nodes
        .filter(({ stepInPeriod, glow }) => stepInPeriod === 0 && glow === null)
        .every(
          ({ subGlow }) => subGlow?.style === nodesAt(scene, 0)[0]?.glow?.style,
        ),
    ).toBe(true);
  });

  test('clears sub-glow off the head even when the note remains selected', () => {
    const project = createDefaultProject();
    const selected = makeNote(project, 'later-c4', C4, 120, 120);
    const scene = makeScene(
      makeInput(
        { ...project, notes: [selected] },
        {
          session: {
            ...createDefaultSession(project),
            selection: [selected.id],
          },
        },
      ),
    );

    expect(scene.tonnetz.nodes.every(({ subGlow }) => subGlow === null)).toBe(
      true,
    );
  });

  test('creates independent preview pitch and pitch-class layers', () => {
    const project = createDefaultProject();
    const previewOnly = makeScene(
      makeInput(project, { previews: [previewAt(project, C4)] }),
    );
    const active = makeNote(project, 'active-c4', C4);
    const activeWithPreview = makeScene(
      makeInput(
        { ...project, notes: [active] },
        { previews: [previewAt(project, C5)] },
      ),
    );

    expect(
      previewOnly.tonnetz.nodes.every(({ subGlow }) => subGlow === null),
    ).toBe(true);
    expect(
      nodesAt(previewOnly, 0).every(
        ({ previewGlow, previewSubGlow }) =>
          previewGlow?.style === previewSubGlow?.style,
      ),
    ).toBe(true);
    expect(
      nodesAt(activeWithPreview, 12).every(
        ({ glow, previewGlow, subGlow, previewSubGlow }) =>
          glow === null &&
          previewGlow?.style === previewSubGlow?.style &&
          subGlow?.style ===
            activeWithPreview.tonnetz.nodes.find(
              ({ step, glow }) => step === 0 && glow !== null,
            )?.glow?.style,
      ),
    ).toBe(true);
    expect(
      nodesAt(activeWithPreview, -12).every(({ subGlow }) => subGlow !== null),
    ).toBe(true);
  });

  test('does not expose saved coordinates in Scene nodes', () => {
    const project = createDefaultProject();
    const scene = makeScene(
      makeInput({ ...project, notes: [makeNote(project, 'c4', C4)] }),
    );

    expect(scene.tonnetz.nodes.every((node) => !('storedCoord' in node))).toBe(
      true,
    );
  });

  test('ignores hidden tracks and percussion when collecting pitch classes', () => {
    const base = createDefaultProject();
    const hiddenTrack: Track = {
      id: 'hidden-track' as TrackId,
      name: 'Hidden',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    };
    const drums: Track = {
      id: 'drums' as TrackId,
      name: 'Drums',
      midiChannel: 9,
      color: { l: 0.73, c: 0.17, h: 265, alpha: 1 },
      passthrough: [],
    };
    const project: Project = {
      ...base,
      tracks: [...base.tracks, hiddenTrack, drums],
      notes: [
        makeNote(base, 'hidden-c4', C4, 0, 480, base.tracks[0]!.id),
        makeNote(base, 'drum-c5', C5, 0, 480, drums.id),
      ],
    };
    const filtered = makeScene(
      makeInput(project, {
        session: {
          ...createDefaultSession(project),
          editTrackId: hiddenTrack.id,
          trackViews: {
            [base.tracks[0]!.id]: {
              visible: false,
              locked: true,
              muted: false,
              soloed: false,
            },
          },
        },
      }),
    );
    const percussionOnly = makeScene(
      makeInput({
        ...project,
        notes: [makeNote(base, 'drum-c4', C4, 0, 480, drums.id)],
      }),
    );

    expect(
      filtered.tonnetz.nodes.every(({ subGlow }) => subGlow === null),
    ).toBe(true);
    expect(
      percussionOnly.tonnetz.nodes.every(
        ({ glow, subGlow }) => glow === null && subGlow === null,
      ),
    ).toBe(true);
  });

  test('does not add octave bands or glow properties to keyboard and roll output', () => {
    const project = createDefaultProject();
    const offHeadC5 = makeNote(project, 'off-head-c5', C5, 120, 120);
    const scene = makeScene(
      makeInput(
        { ...project, notes: [makeNote(project, 'c4', C4), offHeadC5] },
        { displayHead: 0 },
      ),
    );

    expect(scene.pitchBands.map(({ step }) => step)).toEqual([0]);
    expect(nodesAt(scene, 12).every(({ subGlow }) => subGlow !== null)).toBe(
      true,
    );
    expect(scene.keyboard.keys.every((key) => !('glow' in key))).toBe(true);
    expect(scene.keyboard.keys.every((key) => !('subGlow' in key))).toBe(true);
    expect(scene.roll.notes.map(({ step }) => step)).toEqual([0, 12]);
    expect(scene.roll.notes.every((note) => !('subGlow' in note))).toBe(true);
  });

  test('toggles pitch-class rings without changing active or preview glow', () => {
    const project = createDefaultProject();
    const defaults = createDefaultAppConfig();
    const input = deepFreeze(
      makeInput(
        { ...project, notes: [makeNote(project, 'active-c4', C4)] },
        {
          previews: [previewAt(project, C5)],
          tonnetzDisplay: {
            ...defaults.tonnetzDisplay,
            pitchClassGlow: true,
          },
        },
      ),
    );
    const builder = createSceneBuilder();
    const enabled = builder(input);
    const disabled = builder(
      deepFreeze({
        ...input,
        tonnetzDisplay: { ...input.tonnetzDisplay, pitchClassGlow: false },
      }),
    );
    const restored = builder(input);
    const activeNode = nodeAt(enabled, 0);
    const previewNode = nodeAt(enabled, 12);
    const disabledActiveNode = nodeAt(disabled, 0);
    const disabledPreviewNode = nodeAt(disabled, 12);
    const restoredActiveNode = nodeAt(restored, 0);
    const restoredPreviewNode = nodeAt(restored, 12);
    if (
      activeNode.glow === null ||
      activeNode.subGlow === null ||
      activeNode.previewSubGlow === null ||
      previewNode.previewGlow === null ||
      previewNode.previewSubGlow === null ||
      disabledActiveNode.glow === null ||
      disabledPreviewNode.previewGlow === null ||
      restoredActiveNode.subGlow === null ||
      restoredActiveNode.previewSubGlow === null ||
      restoredPreviewNode.previewSubGlow === null
    )
      throw new Error('An expected active or preview glow is missing');
    expect(disabledActiveNode.glow).toEqual(activeNode.glow);
    expect(disabledActiveNode.style).toEqual(activeNode.style);
    expect(disabledPreviewNode.previewGlow).toEqual(previewNode.previewGlow);
    expect(
      disabled.tonnetz.nodes.every(
        ({ subGlow, previewSubGlow }) =>
          subGlow === null && previewSubGlow === null,
      ),
    ).toBe(true);
    expect(disabled.geometry).toBe(enabled.geometry);
    expect(disabled.keyboard.keys).toBe(enabled.keyboard.keys);
    expect(disabled.pitchBands).toEqual(enabled.pitchBands);
    expect(new Set(disabled.pitchBands.map(({ step }) => step))).toEqual(
      new Set([0, 12]),
    );
    expect(restoredActiveNode.subGlow).toEqual(activeNode.subGlow);
    expect(restoredActiveNode.previewSubGlow).toEqual(
      activeNode.previewSubGlow,
    );
    expect(restoredPreviewNode.previewSubGlow).toEqual(
      previewNode.previewSubGlow,
    );
    expect(restored.keyboard.keys).toBe(enabled.keyboard.keys);
    expect(restored.pitchBands).toEqual(enabled.pitchBands);
  });

  test('builds sub-glow from deeply frozen input without mutation', () => {
    const project = createDefaultProject();
    const input = deepFreeze(
      makeInput({ ...project, notes: [makeNote(project, 'c4', C4)] }),
    );

    expect(Object.isFrozen(input.project.notes[0])).toBe(true);
    expect(
      nodesAt(buildScene(input), 12).every(({ subGlow }) => subGlow !== null),
    ).toBe(true);
  });
});
