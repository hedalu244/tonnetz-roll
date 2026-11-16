import { describe, expect, test } from 'vitest';
import type {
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
import type { EditorSession } from '../../src/application/editor';
import {
  createDefaultAppConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  createThemePresets,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import {
  expandPitchClassPreset,
  resolveAppearance,
} from '../../src/application/config';
import { deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';

const SIZE = Object.freeze({ width: 1000, height: 600 });
const APPEARANCE = resolveAppearance(
  createDefaultAppConfig().appearance,
  createThemePresets(),
);
const DIMMED_APPEARANCE = resolveAppearance(
  {
    ...createDefaultAppConfig().appearance,
    notes: {
      ...createDefaultAppConfig().appearance.notes,
      outsideScale: {
        enabled: true,
        modulation: {
          ...createDefaultAppConfig().appearance.notes.outsideScale.modulation,
          lightnessScale: 0.45,
        },
      },
    },
    glow: {
      ...createDefaultAppConfig().appearance.glow,
      outsideScale: {
        enabled: true,
        modulation: {
          ...createDefaultAppConfig().appearance.glow.outsideScale.modulation,
          lightnessScale: 0.45,
        },
      },
    },
  },
  createThemePresets(),
);

function makeNote(
  project: Project,
  id: string,
  start: number,
  duration: number,
  coord: Readonly<{ u: number; v: number }>,
  trackId: TrackId,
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

function frozenInput(input: SceneInput): SceneInput {
  return deepFreeze(input);
}

function withSession(
  input: SceneInput,
  changes: Partial<EditorSession>,
): SceneInput {
  return frozenInput({ ...input, session: { ...input.session, ...changes } });
}

describe('C06 scene builder', () => {
  test('uses gesture maps for ruler marks and carried values while bars use the project map', () => {
    const projectWithMaps = deepFreeze({
      ...project,
      tempoMap: [
        { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
        { at: 480 as Tick, microsecondsPerQuarter: 400_000 },
      ],
      meterMap: [
        { at: 0 as Tick, numerator: 4, denominator: 4 },
        { at: 480 as Tick, numerator: 3, denominator: 4 },
      ],
      scaleMap: [
        { at: 0 as Tick, scale: { fifths: 0, mode: 'major' as const } },
        { at: 480 as Tick, scale: { fifths: 2, mode: 'minor' as const } },
      ],
    });
    const session = {
      ...createDefaultSession(projectWithMaps),
      viewport: {
        ...createDefaultSession(projectWithMaps).viewport,
        scrollTick: 480 as Tick,
      },
    };
    const input = frozenInput({ ...base, project: projectWithMaps, session });
    const original = buildScene(input);
    const timelineMaps = deepFreeze({
      tempoMap: [
        { at: 0 as Tick, microsecondsPerQuarter: 600_000 },
        { at: 600 as Tick, microsecondsPerQuarter: 300_000 },
      ],
      meterMap: [
        { at: 0 as Tick, numerator: 2, denominator: 4 },
        { at: 600 as Tick, numerator: 5, denominator: 8 },
      ],
      scaleMap: [
        { at: 0 as Tick, scale: { fifths: -2, mode: 'minor' as const } },
        { at: 600 as Tick, scale: { fifths: 3, mode: 'major' as const } },
      ],
    });
    const moving = buildScene({ ...input, timelineMaps });

    expect(original.ruler.lanes.tempo.marks.map(({ tick }) => tick)).toEqual([
      480,
    ]);
    expect(moving.ruler.lanes.tempo.marks.map(({ tick }) => tick)).toEqual([
      600,
    ]);
    expect(moving.ruler.lanes.tempo.carried?.label).toBe('♩=100');
    expect(moving.ruler.lanes.meter.marks.map(({ tick }) => tick)).toEqual([
      600,
    ]);
    expect(moving.ruler.lanes.meter.carried?.label).toBe('2/4');
    expect(moving.ruler.lanes.scale.marks.map(({ tick }) => tick)).toEqual([
      600,
    ]);
    expect(moving.ruler.lanes.scale.carried?.label).not.toBe(
      original.ruler.lanes.scale.carried?.label,
    );
    expect(moving.ruler.bars).toEqual(original.ruler.bars);
  });

  const initialProject = createDefaultProject();
  const firstTrack = initialProject.tracks[0]!;
  const secondTrack: Track = {
    ...firstTrack,
    id: 'track-2' as TrackId,
    name: 'Track 2',
    color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
    midiChannel: 1,
  };
  const project = deepFreeze({
    ...initialProject,
    tracks: [firstTrack, secondTrack],
    notes: [
      makeNote(initialProject, 'first', 0, 96, { u: 0, v: 0 }, firstTrack.id),
      makeNote(
        initialProject,
        'second',
        96,
        300,
        { u: 1, v: 0 },
        firstTrack.id,
      ),
      makeNote(
        initialProject,
        'third',
        180,
        240,
        { u: 0, v: 1 },
        secondTrack.id,
      ),
      makeNote(
        initialProject,
        'fourth',
        500,
        120,
        { u: -1, v: 1 },
        firstTrack.id,
      ),
    ],
  });
  const baseSession = createDefaultSession(project);
  const base = frozenInput({
    project,
    timelineMaps: null,
    timelineDefaults,
    timelineEditor: null,
    appearance: APPEARANCE,
    session: {
      ...baseSession,
      velocityLaneVisible: false,
      velocityLaneMinimized: false,
      trackViews: {
        [secondTrack.id]: {
          visible: true,
          locked: false,
          muted: false,
          soloed: false,
        },
      },
    },
    previews: Object.freeze([]),
    hiddenNoteIds: Object.freeze([]),
    velocityPreview: new Map(),
    marquee: null,
    displayHead: 10,
    playHead: 10,
    view: createDefaultViewConfig(),
    noteEditing: createDefaultAppConfig().mouse.editing,
    midiReference: DEFAULT_MIDI_REFERENCE,
    size: SIZE,
    layoutPreferences: createDefaultAppConfig().layout,
  });

  test('reuses calculations without changing the Scene result', () => {
    const builder = createSceneBuilder();
    const secondNoteId = project.notes[1]!.id;
    const secondTrackView = base.session.trackViews[secondTrack.id]!;
    const velocityLaneVisible = withSession(base, {
      velocityLaneVisible: true,
      velocityLaneMinimized: false,
    });
    const rollArea = buildScene(base).geometry.layout.roll;
    const addedProject = deepFreeze({
      ...project,
      notes: [
        ...project.notes,
        makeNote(project, 'added', 720, 180, { u: 2, v: -1 }, secondTrack.id),
      ],
    });
    const tempoProject = deepFreeze({
      ...project,
      tempoMap: [
        ...project.tempoMap,
        { at: 480 as Tick, microsecondsPerQuarter: 400_000 },
      ],
    });
    const meterProject = deepFreeze({
      ...project,
      meterMap: [
        ...project.meterMap,
        { at: 960 as Tick, numerator: 3, denominator: 4 },
      ],
    });
    const gridBaseline = withSession(base, {
      grid: { ...base.session.grid },
    });
    const changedGrid = withSession(gridBaseline, {
      grid: { ...gridBaseline.session.grid, noteQuarters: 0.5 },
    });
    const changedTrackViews = withSession(base, {
      trackViews: {
        ...base.session.trackViews,
        [secondTrack.id]: { ...secondTrackView, visible: false },
      },
    });
    const lockedTrack = withSession(base, {
      trackViews: {
        ...base.session.trackViews,
        [secondTrack.id]: { ...secondTrackView, locked: true },
      },
    });
    const switchedTrack = withSession(base, { editTrackId: secondTrack.id });
    const scenarios: SceneInput[] = [
      base,
      withSession(base, { editHead: 240 as Tick }),
      frozenInput({ ...base, displayHead: 24, playHead: 24 }),
      frozenInput({ ...base, displayHead: 120, playHead: 120 }),
      withSession(base, { selection: [secondNoteId] }),
      frozenInput({
        ...base,
        marquee: {
          x: rollArea.x + 20,
          y: rollArea.y + 20,
          width: 40,
          height: 30,
        },
      }),
      withSession(base, {
        viewport: {
          ...base.session.viewport,
          scrollTick: 120 as Tick,
          scrollY: base.session.viewport.scrollY + 48,
          pixelsPerTick: base.session.viewport.pixelsPerTick * 1.5,
          pitchRowHeight: base.session.viewport.pitchRowHeight * 1.25,
        },
      }),
      frozenInput({ ...base, size: { width: 1200, height: 720 } }),
      changedTrackViews,
      lockedTrack,
      switchedTrack,
      frozenInput({ ...base, project: addedProject }),
      frozenInput({ ...base, hiddenNoteIds: [secondNoteId] }),
      frozenInput({
        ...base,
        previews: [
          {
            trackId: firstTrack.id,
            pitch: project.notes[0]!.pitch,
            direction: 'forward',
            start: 240 as Tick,
            duration: 120 as TickDuration,
            velocity: 96 as Note['velocity'],
            sourcePoint: { x: 100, y: 100 },
          },
        ],
      }),
      velocityLaneVisible,
      frozenInput({
        ...velocityLaneVisible,
        velocityPreview: new Map([[secondNoteId, 64 as Note['velocity']]]),
      }),
      velocityLaneVisible,
      withSession(velocityLaneVisible, { selection: [secondNoteId] }),
      gridBaseline,
      changedGrid,
      withSession(base, {
        loop: { start: 120 as Tick, end: 720 as Tick },
        loopEnabled: true,
      }),
      withSession(base, { loop: null, loopEnabled: false }),
      frozenInput({ ...base, project: tempoProject }),
      frozenInput({ ...base, project: meterProject }),
      frozenInput({ ...base, displayHead: 120, playHead: null }),
      base,
    ];

    for (const input of scenarios) {
      const frozen = frozenInput(input);
      expect(builder(frozen)).toEqual(buildScene(frozen));
    }
  });

  test('keeps static scene sections when playback stays on the same notes', () => {
    const builder = createSceneBuilder();
    const first = builder(
      frozenInput({ ...base, displayHead: 10, playHead: 10 }),
    );
    const second = builder(
      frozenInput({ ...base, displayHead: 20, playHead: 20 }),
    );

    expect(second.roll).toBe(first.roll);
    expect(second.keyboard).toBe(first.keyboard);
    expect(second.pitchRows).toBe(first.pitchRows);
    expect(second.pitchBands).toBe(first.pitchBands);
    expect(second.tonnetz).toBe(first.tonnetz);
    expect(second.ruler).toBe(first.ruler);
  });

  test('reuses editor scene sections when only track panel layout changes', () => {
    const builder = createSceneBuilder();
    let input = base;
    let previous = builder(input);
    const trackPanelChanges = [
      { trackPanelWidthPx: base.layoutPreferences.trackPanelWidthPx + 20 },
      { trackPanelVisible: false },
      { trackPanelMinimized: !base.layoutPreferences.trackPanelMinimized },
    ] as const;

    for (const change of trackPanelChanges) {
      input = frozenInput({
        ...input,
        layoutPreferences: {
          ...input.layoutPreferences,
          ...change,
        },
      });
      const next = builder(input);
      expect(next.geometry).toBe(previous.geometry);
      expect(next.tonnetz).toBe(previous.tonnetz);
      expect(next.keyboard).toBe(previous.keyboard);
      expect(next.pitchRows).toBe(previous.pitchRows);
      expect(next.pitchBands).toBe(previous.pitchBands);
      expect(next.roll).toBe(previous.roll);
      expect(next.velocity).toBe(previous.velocity);
      expect(next.ruler).toBe(previous.ruler);
      expect(next).toEqual(buildScene(input));
      previous = next;
    }

    input = frozenInput({
      ...input,
      layoutPreferences: {
        ...input.layoutPreferences,
        tonnetzWidthPx: input.layoutPreferences.tonnetzWidthPx + 40,
      },
    });
    const resized = builder(input);
    expect(resized.geometry).not.toBe(previous.geometry);
    expect(resized.geometry.layout.tonnetz.width).toBe(
      input.layoutPreferences.tonnetzWidthPx,
    );
  });

  test('keeps pitch rows when only notes change', () => {
    const builder = createSceneBuilder();
    const first = builder(base);
    const changedProject = deepFreeze({
      ...project,
      notes: project.notes.map((note, index) =>
        index === 0 ? { ...note, velocity: 95 as Note['velocity'] } : note,
      ),
    });
    const second = builder(frozenInput({ ...base, project: changedProject }));
    expect(second.pitchRows).toBe(first.pitchRows);
  });

  test('refreshes scale and appearance colors without carrying cached styles forward', () => {
    const builder = createSceneBuilder();
    const sourceNote = project.notes[0]!;
    const preview = {
      trackId: sourceNote.trackId,
      pitch: sourceNote.pitch,
      direction: 'forward' as const,
      start: sourceNote.start,
      duration: sourceNote.duration,
      velocity: sourceNote.velocity,
      sourcePoint: null,
    };
    const visibleBase = frozenInput({
      ...base,
      appearance: DIMMED_APPEARANCE,
      previews: [preview],
      session: {
        ...base.session,
        velocityLaneVisible: true,
        velocityLaneMinimized: false,
      },
    });
    const baseline = builder(visibleBase);
    const changedScaleProject = deepFreeze({
      ...project,
      scaleMap: [
        { at: 0 as Tick, scale: { fifths: 6, mode: 'major' as const } },
      ],
    });
    const changedScale = builder(
      frozenInput({ ...visibleBase, project: changedScaleProject }),
    );

    expect(
      changedScale.keyboard.keys.find(({ midi }) => midi === 60)?.inScale,
    ).toBe(false);
    expect(
      changedScale.keyboard.keys.find(({ midi }) => midi === 60)?.style.fill,
    ).not.toEqual(
      baseline.keyboard.keys.find(({ midi }) => midi === 60)?.style.fill,
    );
    expect(
      changedScale.tonnetz.nodes.find(({ midi }) => midi === 60)?.style.fill,
    ).not.toEqual(
      baseline.tonnetz.nodes.find(({ midi }) => midi === 60)?.style.fill,
    );
    expect(
      changedScale.roll.notes[0]?.colorSegments[0]?.style.fill,
    ).not.toEqual(baseline.roll.notes[0]?.colorSegments[0]?.style.fill);
    expect(
      changedScale.roll.previews[0]?.colorSegments[0]?.style.fill,
    ).not.toEqual(baseline.roll.previews[0]?.colorSegments[0]?.style.fill);
    expect(
      changedScale.pitchBands.find(({ midi }) => midi === 60)?.glow?.style.fill,
    ).not.toEqual(
      baseline.pitchBands.find(({ midi }) => midi === 60)?.glow?.style.fill,
    );
    expect(changedScale.velocity?.stems[0]?.style.fill).not.toEqual(
      baseline.velocity?.stems[0]?.style.fill,
    );

    const paletteResult = expandPitchClassPreset('chromatic-hues', {
      lightness: 0.72,
      chroma: 0.1,
      startHue: 230,
    });
    if (!paletteResult.ok) throw new Error('test palette is invalid');
    const changedAppearance = resolveAppearance(
      {
        ...createDefaultAppConfig().appearance,
        keyboard: {
          ...createDefaultAppConfig().appearance.keyboard,
          soundSource: 'pitch-class',
        },
        tonnetz: {
          ...createDefaultAppConfig().appearance.tonnetz,
          soundSource: 'pitch-class',
        },
        notes: {
          ...createDefaultAppConfig().appearance.notes,
          soundSource: 'pitch-class',
        },
        glow: {
          ...createDefaultAppConfig().appearance.glow,
          soundSource: 'pitch-class',
        },
        pitchClassColors: paletteResult.value,
      },
      createThemePresets(),
    );
    const appearanceChanged = builder(
      frozenInput({ ...visibleBase, appearance: changedAppearance }),
    );
    expect(
      appearanceChanged.keyboard.keys.find(({ midi }) => midi === 60)?.style
        .fill,
    ).not.toEqual(
      baseline.keyboard.keys.find(({ midi }) => midi === 60)?.style.fill,
    );
    expect(
      appearanceChanged.tonnetz.nodes.find(({ midi }) => midi === 60)?.style
        .fill,
    ).not.toEqual(
      baseline.tonnetz.nodes.find(({ midi }) => midi === 60)?.style.fill,
    );
    expect(
      appearanceChanged.roll.notes[0]?.colorSegments[0]?.style.fill,
    ).not.toEqual(baseline.roll.notes[0]?.colorSegments[0]?.style.fill);
    expect(
      appearanceChanged.roll.previews[0]?.colorSegments[0]?.style.fill,
    ).not.toEqual(baseline.roll.previews[0]?.colorSegments[0]?.style.fill);
    expect(
      appearanceChanged.pitchBands.find(({ midi }) => midi === 60)?.glow?.style
        .fill,
    ).not.toEqual(
      baseline.pitchBands.find(({ midi }) => midi === 60)?.glow?.style.fill,
    );
    expect(appearanceChanged.velocity?.stems[0]?.style.fill).not.toEqual(
      baseline.velocity?.stems[0]?.style.fill,
    );
  });

  test('updates only active note and glow objects when playback changes notes', () => {
    const builder = createSceneBuilder();
    const first = builder(
      frozenInput({ ...base, displayHead: 10, playHead: 10 }),
    );
    const second = builder(
      frozenInput({ ...base, displayHead: 120, playHead: 120 }),
    );

    const firstNotes = new Map(first.roll.notes.map((note) => [note.id, note]));
    const secondNotes = new Map(
      second.roll.notes.map((note) => [note.id, note]),
    );
    expect(secondNotes.get(project.notes[0]!.id)).not.toBe(
      firstNotes.get(project.notes[0]!.id),
    );
    expect(secondNotes.get(project.notes[1]!.id)).not.toBe(
      firstNotes.get(project.notes[1]!.id),
    );
    expect(secondNotes.get(project.notes[2]!.id)).toBe(
      firstNotes.get(project.notes[2]!.id),
    );
    expect(second.roll.gridLines).toBe(first.roll.gridLines);
    expect(second.tonnetz.edges).toBe(first.tonnetz.edges);
    expect(second.tonnetz.metrics).toBe(first.tonnetz.metrics);

    const firstNodes = new Map(
      first.tonnetz.nodes.map((node) => [
        `${node.coord.u},${node.coord.v}`,
        node,
      ]),
    );
    const unchangedNode = second.tonnetz.nodes.find((node) => {
      const before = firstNodes.get(`${node.coord.u},${node.coord.v}`);
      return (
        before !== undefined &&
        before.glow === null &&
        node.glow === null &&
        before.subGlow === null &&
        node.subGlow === null
      );
    });
    expect(unchangedNode).toBeDefined();
    expect(unchangedNode).toBe(
      firstNodes.get(`${unchangedNode!.coord.u},${unchangedNode!.coord.v}`),
    );
  });

  test('reuses the ruler while the edit head moves with a fixed dialog target', () => {
    const builder = createSceneBuilder();
    const target = Object.freeze({ lane: 'tempo' as const, at: 480 as Tick });
    const input = frozenInput({ ...base, timelineEditor: target });
    const first = builder(input);
    const movedHead = builder(
      frozenInput({
        ...input,
        session: { ...input.session, editHead: 960 as Tick },
      }),
    );
    expect(movedHead.editHead.x).not.toBe(first.editHead.x);
    expect(movedHead.ruler).toBe(first.ruler);
    const closed = builder(frozenInput({ ...input, timelineEditor: null }));
    expect(closed.ruler.editorTarget).toBeNull();
    expect(closed.ruler).not.toBe(first.ruler);
  });
});
