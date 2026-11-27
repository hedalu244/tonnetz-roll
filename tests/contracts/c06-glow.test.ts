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
import { buildScene, type SceneInput } from '../../src/application/scene';
import { resolveAppearance } from '../../src/application/config';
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
const C4 = Object.freeze({ two: 5 * 0 - 6 * 0, three: -3 * 0 + 4 * 0 });
const C4_EQUIVALENT = Object.freeze({
  two: 5 * 4 - 6 * -3,
  three: -3 * 4 + 4 * -3,
});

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

function glowsAt(scene: ReturnType<typeof buildScene>, step: number) {
  return scene.tonnetz.nodes
    .filter((node) => node.step === step)
    .map((node) => node.glow);
}

function previewAt(
  project: Project,
  start: number,
  duration: number | null,
  trackId = project.tracks[0]!.id,
) {
  return {
    trackId,
    pitch: C4,
    direction: 'forward' as const,
    start: start as Tick,
    duration: duration === null ? null : (duration as TickDuration),
    velocity: 96 as Note['velocity'],
    sourcePoint: { x: 220, y: 220 },
  };
}

describe('C06 scene glow', () => {
  test('uses active and selected glow levels for notes at the display head', () => {
    const project = createDefaultProject();
    const active = makeNote(project, 'active', C4);
    const selected = makeNote(project, 'selected', {
      two: 5 * 0 - 6 * 1,
      three: -3 * 0 + 4 * 1,
    });
    const scene = makeScene(
      makeInput(
        { ...project, notes: [active, selected] },
        {
          session: {
            ...createDefaultSession(project),
            selection: [selected.id],
          },
        },
      ),
    );

    expect(glowsAt(scene, 0).every((glow) => glow?.level === 'active')).toBe(
      true,
    );
    expect(glowsAt(scene, 4).every((glow) => glow?.level === 'selected')).toBe(
      true,
    );
  });

  test('does not glow a selected note away from the display head', () => {
    const project = createDefaultProject();
    const selected = makeNote(project, 'selected', C4, 120, 120);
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

    expect(glowsAt(scene, 0).every((glow) => glow === null)).toBe(true);
    expect(scene.pitchBands).toEqual([]);
  });

  test('keeps the strongest same-pitch glow and its note color', () => {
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
        makeNote(base, 'selected', C4, 0, 480, base.tracks[0]!.id),
        makeNote(base, 'active', C4_EQUIVALENT, 0, 480, secondTrack.id),
      ],
    };
    const scene = makeScene(
      makeInput(project, {
        session: {
          ...createDefaultSession(project),
          selection: ['selected' as NoteId],
        },
      }),
    );
    const glow = glowsAt(scene, 0)[0];
    const selectedNoteFill = scene.roll.notes.find(
      ({ id }) => id === 'selected',
    )?.colorSegments[0]?.style.fill;

    expect(glow?.level).toBe('selected');
    expect(glow?.style.fill).toEqual(base.tracks[0]!.color);
    expect(glow?.style.fill).not.toEqual(selectedNoteFill);
  });

  test('uses the edit-target note color when active notes share a pitch', () => {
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
        makeNote(base, 'first', C4, 0, 480, base.tracks[0]!.id),
        makeNote(base, 'later', C4_EQUIVALENT, 0, 480, secondTrack.id),
      ],
    };
    const scene = makeScene(makeInput(project));
    const glow = glowsAt(scene, 0)[0];

    expect(glow?.level).toBe('active');
    expect(
      scene.roll.notes.map(({ id, colorSegments }) => [
        id,
        colorSegments[0]?.style.fill,
      ]),
    ).toEqual([
      ['later', secondTrack.color],
      ['first', base.tracks[0]!.color],
    ]);
    expect(glow?.style.fill).toEqual(
      scene.roll.notes.find(({ id }) => id === 'first')?.colorSegments[0]?.style
        .fill,
    );
  });

  test('shows preview layers away from the display head and gives the pitch band two layers', () => {
    const base = createDefaultProject();
    const secondTrack: Track = {
      id: 'track-2' as TrackId,
      name: 'Track 2',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    };
    const project = {
      ...base,
      tracks: [...base.tracks, secondTrack],
      notes: [],
    };
    const scene = makeScene(
      makeInput(project, {
        previews: [previewAt(project, 100, 100, secondTrack.id)],
        displayHead: 1000,
        session: {
          ...createDefaultSession(project),
          editTrackId: secondTrack.id,
        },
      }),
    );
    const nodes = scene.tonnetz.nodes.filter(({ step }) => step === 0);
    const band = scene.pitchBands.find(({ step }) => step === 0);

    expect(nodes.length).toBeGreaterThan(0);
    expect(nodes.every(({ glow }) => glow === null)).toBe(true);
    expect(nodes.map(({ previewGlow }) => previewGlow?.style.fill)).toEqual(
      nodes.map(() => secondTrack.color),
    );
    expect(
      nodes.map(({ previewSubGlow }) => previewSubGlow?.style.fill),
    ).toEqual(nodes.map(() => secondTrack.color));
    expect(band).toBeDefined();
    expect(band?.glow).toBeNull();
    expect(band?.previewGlow?.style.fill).toEqual(secondTrack.color);
    expect(scene.roll.previews[0]?.colorSegments[0]?.style.fill).toEqual(
      secondTrack.color,
    );
  });

  test('keeps active glow and preview tint independent on the same pitch', () => {
    const base = createDefaultProject();
    const secondTrack: Track = {
      id: 'track-2' as TrackId,
      name: 'Track 2',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    };
    const project = {
      ...base,
      tracks: [...base.tracks, secondTrack],
      notes: [makeNote(base, 'active', C4, 0, 480, base.tracks[0]!.id)],
    };
    const scene = makeScene(
      makeInput(project, {
        previews: [previewAt(project, 100, 100, secondTrack.id)],
        displayHead: 0,
        session: {
          ...createDefaultSession(project),
          editTrackId: secondTrack.id,
        },
      }),
    );
    const nodes = scene.tonnetz.nodes.filter(({ step }) => step === 0);
    const band = scene.pitchBands.find(({ step }) => step === 0);

    expect(nodes.every(({ glow }) => glow?.level === 'active')).toBe(true);
    expect(nodes.map(({ glow }) => glow?.style.fill)).toEqual(
      nodes.map(() => base.tracks[0]!.color),
    );
    expect(nodes.map(({ previewGlow }) => previewGlow?.style.fill)).toEqual(
      nodes.map(() => secondTrack.color),
    );
    expect(band?.glow?.level).toBe('active');
    expect(band?.glow?.style.fill).toEqual(base.tracks[0]!.color);
    expect(band?.previewGlow?.style.fill).toEqual(secondTrack.color);
  });

  test('uses the first preview column when several notes share a pitch', () => {
    const base = createDefaultProject();
    const secondTrack: Track = {
      id: 'track-2' as TrackId,
      name: 'Track 2',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    };
    const project = {
      ...base,
      tracks: [...base.tracks, secondTrack],
      notes: [],
    };
    const scene = makeScene(
      makeInput(project, {
        previews: [
          previewAt(project, 100, 100, secondTrack.id),
          previewAt(project, 200, 100, base.tracks[0]!.id),
        ],
        displayHead: 1000,
      }),
    );

    expect(
      scene.roll.previews.map(
        ({ colorSegments }) => colorSegments[0]?.style.fill,
      ),
    ).toEqual([secondTrack.color, base.tracks[0]!.color]);
    const c4Nodes = scene.tonnetz.nodes.filter(({ step }) => step === 0);
    expect(
      c4Nodes.map(({ previewGlow, previewSubGlow }) => [
        previewGlow?.style.fill,
        previewSubGlow?.style.fill,
      ]),
    ).toEqual(c4Nodes.map(() => [secondTrack.color, secondTrack.color]));
  });

  test('shows a preview with null duration when its pitch is known', () => {
    const project = createDefaultProject();
    const scene = makeScene(
      makeInput(project, {
        previews: [previewAt(project, 100, null)],
        displayHead: 1000,
      }),
    );
    const nodes = scene.tonnetz.nodes.filter(({ step }) => step === 0);

    expect(nodes.length).toBeGreaterThan(0);
    expect(nodes.map(({ previewGlow }) => previewGlow?.style.fill)).toEqual(
      nodes.map(() => project.tracks[0]!.color),
    );
    expect(
      scene.pitchBands.find(({ step }) => step === 0)?.previewGlow?.style.fill,
    ).toEqual(project.tracks[0]!.color);
  });

  test('applies the same absolute-pitch glow to every equivalent node only', () => {
    const project = createDefaultProject();
    const scene = makeScene(
      makeInput(
        { ...project, notes: [makeNote(project, 'c4', C4)] },
        {
          tonnetzShape: stretchedResolvedTonnetzShape(0.2),
        },
      ),
    );
    const c4Nodes = scene.tonnetz.nodes.filter(({ step }) => step === 0);

    expect(c4Nodes.length).toBeGreaterThan(1);
    expect(c4Nodes.every(({ glow }) => glow?.level === 'active')).toBe(true);
    expect(
      scene.tonnetz.nodes
        .filter(({ step }) => step === 12)
        .every(({ glow }) => glow === null),
    ).toBe(true);
  });

  test('aligns visible pitch bands with rows and omits offscreen pitches', () => {
    const project = createDefaultProject();
    const scene = makeScene({
      ...makeInput({
        ...project,
        notes: [
          makeNote(project, 'visible', C4),
          makeNote(project, 'offscreen', {
            two: 5 * 8 - 6 * 0,
            three: -3 * 8 + 4 * 0,
          }),
        ],
      }),
      displayHead: 120,
    });
    const row = scene.pitchRows.find(({ step }) => step === 0);

    expect(row).toBeDefined();
    expect(scene.pitchBands).toHaveLength(1);
    expect(scene.pitchBands[0]?.step).toBe(0);
    expect(scene.pitchBands[0]?.y).toBe(row!.rect.y);
    expect(scene.pitchBands[0]?.height).toBe(row!.height);
    expect(scene.pitchBands[0]?.glow?.level).toBe('active');
    expect(scene.pitchBands.some(({ step }) => step === 24)).toBe(false);
  });

  test('filters hidden tracks and percussion from glow and pitch bands', () => {
    const base = createDefaultProject();
    const secondTrack: Track = {
      id: 'track-2' as TrackId,
      name: 'Track 2',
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
      tracks: [...base.tracks, secondTrack, drums],
      notes: [
        makeNote(base, 'hidden', C4, 0, 480, base.tracks[0]!.id),
        makeNote(base, 'shown', C4_EQUIVALENT, 0, 480, secondTrack.id),
        makeNote(
          base,
          'percussion',
          { two: 5 * 0 - 6 * 1, three: -3 * 0 + 4 * 1 },
          0,
          480,
          drums.id,
        ),
      ],
    };
    const scene = makeScene(
      makeInput(project, {
        session: {
          ...createDefaultSession(project),
          editTrackId: secondTrack.id,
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

    expect(glowsAt(scene, 0).every((glow) => glow?.level === 'active')).toBe(
      true,
    );
    expect(glowsAt(scene, 4).every((glow) => glow === null)).toBe(true);
    expect(scene.pitchBands.map(({ step }) => step)).toEqual([0]);

    const allTracksScene = makeScene(
      makeInput(project, {
        tonnetzShape: stretchedResolvedTonnetzShape(0.2),
      }),
    );
    expect(glowsAt(allTracksScene, 4).every((glow) => glow === null)).toBe(
      true,
    );
  });

  test('uses displayHead rather than playHead for the section', () => {
    const project = createDefaultProject();
    const note = makeNote(project, 'future', C4, 120, 120);
    const scene = makeScene(
      makeInput(
        { ...project, notes: [note] },
        { displayHead: 180, playHead: 0 },
      ),
    );

    expect(glowsAt(scene, 0).every((glow) => glow?.level === 'active')).toBe(
      true,
    );
  });

  test('builds the glow scene from deeply frozen inputs', () => {
    const project = createDefaultProject();
    const input = deepFreeze(
      makeInput({ ...project, notes: [makeNote(project, 'c4', C4)] }),
    );

    expect(Object.isFrozen(input.project.notes[0])).toBe(true);
    expect(glowsAt(buildScene(input), 0).every((glow) => glow !== null)).toBe(
      true,
    );
  });
});
