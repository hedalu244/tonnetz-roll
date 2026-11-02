import { describe, expect, test } from 'vitest';
import type {
  LatticeCoord,
  Note,
  NoteId,
  Project,
  Tick,
  TickDuration,
  Track,
  TrackId,
} from '../../src/core/model';
import { buildScene, type SceneInput } from '../../src/application/scene';
import {
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';

const SIZE = Object.freeze({ width: 1000, height: 600 });
const C4 = Object.freeze({ u: 0, v: 0 });
const C5 = Object.freeze({ u: 4, v: 0 });

function makeNote(
  project: Project,
  id: string,
  coord: LatticeCoord,
  start = 0,
  duration = 480,
  trackId: TrackId = project.tracks[0]!.id,
): Note {
  return {
    id: id as NoteId,
    trackId,
    pitch: { basisId: project.space.basis.id, coord },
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
    timelineDefaults,
    session: createDefaultSession(project),
    previews: [],
    hiddenNoteIds: [],
    velocityPreview: new Map(),
    marquee: null,
    displayHead: 0,
    playHead: null,
    view: createDefaultViewConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
    size: SIZE,
    ...overrides,
  };
}

function makeScene(input: SceneInput) {
  return buildScene(deepFreeze(input));
}

function nodesAt(scene: ReturnType<typeof buildScene>, midi: number) {
  return scene.tonnetz.nodes.filter((node) => node.midi === midi);
}

function previewAt(project: Project, coord: LatticeCoord) {
  return {
    trackId: project.tracks[0]!.id,
    pitch: { basisId: project.space.basis.id, coord },
    direction: 'forward' as const,
    start: 0 as Tick,
    duration: 480 as TickDuration,
    sourcePoint: { x: 220, y: 220 },
  };
}

describe('C06 sub-glow', () => {
  test('marks every node in an active pitch class with a sub-glow ring', () => {
    const project = createDefaultProject();
    const scene = makeScene(
      makeInput(
        { ...project, notes: [makeNote(project, 'c4', C4)] },
        { view: { ...createDefaultViewConfig(), tonnetzHorizontalRatio: 0.2 } },
      ),
    );

    expect(nodesAt(scene, 60).length).toBeGreaterThan(1);
    expect(nodesAt(scene, 48).length).toBeGreaterThan(0);
    expect(nodesAt(scene, 72).length).toBeGreaterThan(0);
    expect(nodesAt(scene, 48).every(({ subGlow }) => subGlow !== null)).toBe(
      true,
    );
    expect(nodesAt(scene, 72).every(({ subGlow }) => subGlow !== null)).toBe(
      true,
    );
    expect(
      nodesAt(scene, 60).every(
        ({ glow, subGlow }) =>
          glow?.level === 'active' && subGlow?.colorIndex === 0,
      ),
    ).toBe(true);
    expect(
      nodesAt(scene, 62).every(
        ({ glow, subGlow }) => glow === null && subGlow === null,
      ),
    ).toBe(true);
    expect(
      nodesAt(scene, 48).every(({ subGlow }) => subGlow?.colorIndex === 0),
    ).toBe(true);
  });

  test('keeps each octave lit and uses the edit-target color elsewhere', () => {
    const base = createDefaultProject();
    const secondTrack: Track = {
      id: 'track-2' as TrackId,
      name: 'Track 2',
      midiChannel: 1,
      colorIndex: 1,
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
      ({ midi, glow }) => midi % 12 === 0 && glow === null,
    );

    expect(nodesAt(scene, 60).every(({ glow }) => glow?.colorIndex === 0)).toBe(
      true,
    );
    expect(nodesAt(scene, 72).every(({ glow }) => glow?.colorIndex === 1)).toBe(
      true,
    );
    expect(
      nodesAt(scene, 60).every(({ subGlow }) => subGlow?.colorIndex === 0),
    ).toBe(true);
    expect(unlitOctaves.length).toBeGreaterThan(0);
    expect(unlitOctaves.every(({ subGlow }) => subGlow?.colorIndex === 0)).toBe(
      true,
    );
  });

  test('uses the strongest note color when the pitch class has different glow levels', () => {
    const base = createDefaultProject();
    const secondTrack: Track = {
      id: 'track-2' as TrackId,
      name: 'Track 2',
      midiChannel: 1,
      colorIndex: 1,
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
      nodesAt(scene, 60).every(({ glow }) => glow?.level === 'selected'),
    ).toBe(true);
    expect(
      nodesAt(scene, 72).every(({ glow }) => glow?.level === 'active'),
    ).toBe(true);
    expect(
      scene.tonnetz.nodes
        .filter(({ midi, glow }) => midi % 12 === 0 && glow === null)
        .every(({ subGlow }) => subGlow?.colorIndex === 0),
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
      nodesAt(previewOnly, 60).every(
        ({ previewGlow, previewSubGlow }) =>
          previewGlow?.colorIndex === 0 && previewSubGlow?.colorIndex === 0,
      ),
    ).toBe(true);
    expect(
      nodesAt(activeWithPreview, 72).every(
        ({ glow, previewGlow, subGlow, previewSubGlow }) =>
          glow === null &&
          previewGlow?.colorIndex === 0 &&
          subGlow?.colorIndex === 0 &&
          previewSubGlow?.colorIndex === 0,
      ),
    ).toBe(true);
    expect(
      nodesAt(activeWithPreview, 48).every(({ subGlow }) => subGlow !== null),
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
      colorIndex: 1,
      passthrough: [],
    };
    const drums: Track = {
      id: 'drums' as TrackId,
      name: 'Drums',
      midiChannel: 9,
      colorIndex: 2,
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

    expect(scene.pitchBands.map(({ midi }) => midi)).toEqual([60]);
    expect(nodesAt(scene, 72).every(({ subGlow }) => subGlow !== null)).toBe(
      true,
    );
    expect(scene.keyboard.keys.every((key) => !('glow' in key))).toBe(true);
    expect(scene.keyboard.keys.every((key) => !('subGlow' in key))).toBe(true);
    expect(scene.roll.notes.map(({ midi }) => midi)).toEqual([60, 72]);
    expect(scene.roll.notes.every((note) => !('subGlow' in note))).toBe(true);
  });

  test('builds sub-glow from deeply frozen input without mutation', () => {
    const project = createDefaultProject();
    const input = deepFreeze(
      makeInput({ ...project, notes: [makeNote(project, 'c4', C4)] }),
    );

    expect(Object.isFrozen(input.project.notes[0])).toBe(true);
    expect(
      nodesAt(buildScene(input), 72).every(({ subGlow }) => subGlow !== null),
    ).toBe(true);
  });
});
