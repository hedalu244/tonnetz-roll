import { describe, expect, test } from 'vitest';
import type {
  Note,
  NoteId,
  PythagoreanMonzo,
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
import type { Point } from '../../src/core/geometry';
import {
  createDefaultAppConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  createThemePresets,
  createDefaultPitchSystem,
} from '../../src/composition/defaults';
import {
  expandPitchClassPreset,
  resolveAppearance,
} from '../../src/application/config';
import { deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';
import { defaultResolvedTonnetzShape } from '../fixtures/tonnetz-shapes';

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
  pitch: PythagoreanMonzo,
  trackId: TrackId,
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
  test('updates Tonnetz label sizing through display preferences', () => {
    const builder = createSceneBuilder();
    const initial = builder(base);
    const defaults = createDefaultAppConfig().tonnetzDisplay;
    const ratioChangedInput = frozenInput({
      ...base,
      tonnetzDisplay: { ...defaults, labelFontRatio: 0.5 },
    });
    const ratioChanged = builder(ratioChangedInput);
    expect(ratioChanged.tonnetz.metrics.labelFontSize).toBeCloseTo(
      ratioChanged.tonnetz.nodes[0]!.radius * 0.5,
    );
    expect(ratioChanged.tonnetz.metrics.labelFontSize).not.toBe(
      initial.tonnetz.metrics.labelFontSize,
    );

    const boundary = ratioChanged.tonnetz.metrics.labelFontSize;
    const nodeCount = ratioChanged.tonnetz.nodes.length;
    const minimumChanged = builder(
      frozenInput({
        ...ratioChangedInput,
        tonnetzDisplay: {
          ...ratioChangedInput.tonnetzDisplay,
          labelMinFontPx: boundary,
        },
      }),
    );
    expect(minimumChanged.tonnetz.nodes).toHaveLength(nodeCount);
    expect(
      minimumChanged.tonnetz.nodes.every(({ label }) => label !== null),
    ).toBe(true);
    const belowBoundary = builder(
      frozenInput({
        ...ratioChangedInput,
        tonnetzDisplay: {
          ...ratioChangedInput.tonnetzDisplay,
          labelMinFontPx: boundary + 0.01,
        },
      }),
    );
    expect(belowBoundary.tonnetz.nodes).toHaveLength(nodeCount);
    expect(
      belowBoundary.tonnetz.nodes.every(({ label }) => label === null),
    ).toBe(true);
    const zeroMinimum = builder(
      frozenInput({
        ...ratioChangedInput,
        tonnetzDisplay: {
          ...ratioChangedInput.tonnetzDisplay,
          labelMinFontPx: 0,
        },
      }),
    );
    expect(zeroMinimum.tonnetz.nodes.some(({ label }) => label !== null)).toBe(
      true,
    );
    const oversizedRatio = builder(
      frozenInput({
        ...base,
        tonnetzDisplay: { ...defaults, labelFontRatio: Number.MAX_VALUE },
      }),
    );
    expect(Number.isFinite(oversizedRatio.tonnetz.metrics.labelFontSize)).toBe(
      true,
    );
  });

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
      makeNote(
        initialProject,
        'first',
        0,
        96,
        { two: 5 * 0 - 6 * 0, three: -3 * 0 + 4 * 0 },
        firstTrack.id,
      ),
      makeNote(
        initialProject,
        'second',
        96,
        300,
        { two: 5 * 1 - 6 * 0, three: -3 * 1 + 4 * 0 },
        firstTrack.id,
      ),
      makeNote(
        initialProject,
        'third',
        180,
        240,
        { two: 5 * 0 - 6 * 1, three: -3 * 0 + 4 * 1 },
        secondTrack.id,
      ),
      makeNote(
        initialProject,
        'fourth',
        500,
        120,
        { two: 5 * -1 - 6 * 1, three: -3 * -1 + 4 * 1 },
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
    tonnetzShape: defaultResolvedTonnetzShape(),
    tonnetzDisplay: createDefaultAppConfig().tonnetzDisplay,
    noteEditing: createDefaultAppConfig().mouse.editing,
    pitchSystem: createDefaultPitchSystem(project.space),
    size: SIZE,
    layoutPreferences: createDefaultAppConfig().layout,
    layoutAnchor: null,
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
        makeNote(
          project,
          'added',
          720,
          180,
          { two: 5 * 2 - 6 * -1, three: -3 * 2 + 4 * -1 },
          secondTrack.id,
        ),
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

  test('keeps the velocity scene while playback head moves', () => {
    const builder = createSceneBuilder();
    const input = withSession(base, {
      velocityLaneVisible: true,
      velocityLaneMinimized: false,
    });
    const first = builder(input);
    const repeated = builder(input);
    const movedHead = builder(
      frozenInput({ ...input, displayHead: 20, playHead: 20 }),
    );

    expect(first.velocity).not.toBeNull();
    expect(repeated.velocity).toBe(first.velocity);
    expect(movedHead.velocity).toBe(first.velocity);
  });

  test('keeps the velocity scene after an anchored preview repeats', () => {
    const builder = createSceneBuilder();
    const inputA = withSession(base, {
      velocityLaneVisible: true,
      velocityLaneMinimized: false,
    });
    builder(inputA);
    const inputB = frozenInput({
      ...inputA,
      layoutPreferences: {
        ...inputA.layoutPreferences,
        tonnetzWidthPx: inputA.layoutPreferences.tonnetzWidthPx + 40,
      },
      layoutAnchor: {
        layoutPreferences: inputA.layoutPreferences,
        size: inputA.size,
      },
    });
    const firstPreview = builder(inputB);
    const repeatedPreview = builder(inputB);

    expect(firstPreview.velocity).not.toBeNull();
    expect(repeatedPreview.velocity).toBe(firstPreview.velocity);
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
      changedScale.keyboard.keys.find(({ step }) => step === 0)?.inScale,
    ).toBe(false);
    expect(
      changedScale.keyboard.keys.find(({ step }) => step === 0)?.style.fill,
    ).not.toEqual(
      baseline.keyboard.keys.find(({ step }) => step === 0)?.style.fill,
    );
    expect(
      changedScale.tonnetz.nodes.find(({ step }) => step === 0)?.style.fill,
    ).not.toEqual(
      baseline.tonnetz.nodes.find(({ step }) => step === 0)?.style.fill,
    );
    expect(
      changedScale.roll.notes[0]?.colorSegments[0]?.style.fill,
    ).not.toEqual(baseline.roll.notes[0]?.colorSegments[0]?.style.fill);
    expect(
      changedScale.roll.previews[0]?.colorSegments[0]?.style.fill,
    ).not.toEqual(baseline.roll.previews[0]?.colorSegments[0]?.style.fill);
    expect(
      changedScale.pitchBands.find(({ step }) => step === 0)?.glow?.style.fill,
    ).not.toEqual(
      baseline.pitchBands.find(({ step }) => step === 0)?.glow?.style.fill,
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
      appearanceChanged.keyboard.keys.find(({ step }) => step === 0)?.style
        .fill,
    ).not.toEqual(
      baseline.keyboard.keys.find(({ step }) => step === 0)?.style.fill,
    );
    expect(
      appearanceChanged.tonnetz.nodes.find(({ step }) => step === 0)?.style
        .fill,
    ).not.toEqual(
      baseline.tonnetz.nodes.find(({ step }) => step === 0)?.style.fill,
    );
    expect(
      appearanceChanged.roll.notes[0]?.colorSegments[0]?.style.fill,
    ).not.toEqual(baseline.roll.notes[0]?.colorSegments[0]?.style.fill);
    expect(
      appearanceChanged.roll.previews[0]?.colorSegments[0]?.style.fill,
    ).not.toEqual(baseline.roll.previews[0]?.colorSegments[0]?.style.fill);
    expect(
      appearanceChanged.pitchBands.find(({ step }) => step === 0)?.glow?.style
        .fill,
    ).not.toEqual(
      baseline.pitchBands.find(({ step }) => step === 0)?.glow?.style.fill,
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
        `${node.pitch.two},${node.pitch.three}`,
        node,
      ]),
    );
    const unchangedNode = second.tonnetz.nodes.find((node) => {
      const before = firstNodes.get(`${node.pitch.two},${node.pitch.three}`);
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
      firstNodes.get(
        `${unchangedNode!.pitch.two},${unchangedNode!.pitch.three}`,
      ),
    );
  });

  test('shares decorated items while a stopped display head stays in one active set', () => {
    const builder = createSceneBuilder();
    const first = builder(
      frozenInput({ ...base, displayHead: 10, playHead: null }),
    );
    const movedHead = builder(
      frozenInput({ ...base, displayHead: 20, playHead: null }),
    );

    expect(movedHead.roll.notes).toBe(first.roll.notes);
    expect(movedHead.tonnetz.nodes).toBe(first.tonnetz.nodes);
  });

  test('changes only the note that becomes active while stopped', () => {
    const builder = createSceneBuilder();
    const noActiveNote = builder(
      frozenInput({ ...base, displayHead: 450, playHead: null }),
    );
    const oneActiveNote = builder(
      frozenInput({ ...base, displayHead: 520, playHead: null }),
    );
    const beforeById = new Map(
      noActiveNote.roll.notes.map((note) => [note.id, note]),
    );
    const afterById = new Map(
      oneActiveNote.roll.notes.map((note) => [note.id, note]),
    );
    const activeNoteId = project.notes[3]!.id;

    for (const note of noActiveNote.roll.notes) {
      const next = afterById.get(note.id);
      expect(next).toBeDefined();
      if (note.id === activeNoteId) expect(next).not.toBe(note);
      else expect(next).toBe(note);
    }
    expect(afterById.get(activeNoteId)?.active).toBe(true);
    expect(beforeById.get(activeNoteId)?.active).toBe(false);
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

  test('anchors drawing coordinates while keeping display geometry unchanged', () => {
    const noAnchor = buildScene(base);
    expect(noAnchor.geometry.contentOffsets).toEqual({
      tonnetz: { x: 0, y: 0 },
      keyboard: { x: 0, y: 0 },
      roll: { x: 0, y: 0 },
      ruler: { x: 0, y: 0 },
      velocity: { x: 0, y: 0 },
    });
    expect(noAnchor.geometry.contentLayout).toBe(noAnchor.geometry.layout);

    const shownVelocity = withSession(base, {
      velocityLaneVisible: true,
      velocityLaneMinimized: false,
    });
    const cases = [
      {
        input: base,
        preferences: {
          ...base.layoutPreferences,
          tonnetzWidthPx: base.layoutPreferences.tonnetzWidthPx + 40,
        },
        offsets: {
          tonnetz: { x: 20, y: 0 },
          keyboard: { x: 40, y: 0 },
          roll: { x: 40, y: 0 },
          ruler: { x: 40, y: 0 },
          velocity: { x: 40, y: 0 },
        },
      },
      {
        input: base,
        preferences: {
          ...base.layoutPreferences,
          keyboardWidthPx: base.layoutPreferences.keyboardWidthPx + 40,
        },
        offsets: {
          tonnetz: { x: 0, y: 0 },
          keyboard: { x: 0, y: 0 },
          roll: { x: 40, y: 0 },
          ruler: { x: 40, y: 0 },
          velocity: { x: 40, y: 0 },
        },
      },
      {
        input: shownVelocity,
        preferences: {
          ...shownVelocity.layoutPreferences,
          velocityLaneHeightPx:
            shownVelocity.layoutPreferences.velocityLaneHeightPx + 40,
        },
        offsets: {
          tonnetz: { x: 0, y: 0 },
          keyboard: { x: 0, y: 0 },
          roll: { x: 0, y: 0 },
          ruler: { x: 0, y: 0 },
          velocity: { x: 0, y: -40 },
        },
      },
    ] as const;

    function expectTranslation<Item, Key>(
      anchored: readonly Item[],
      displayed: readonly Item[],
      keyOf: (item: Item) => Key,
      pointOf: (item: Item) => Point,
      offset: Point,
    ): void {
      const displayedByKey = new Map(
        displayed.map((item) => [keyOf(item), item]),
      );
      for (const item of anchored) {
        const displayedItem = displayedByKey.get(keyOf(item));
        expect(displayedItem).toBeDefined();
        if (displayedItem === undefined)
          throw new Error('Displayed scene item is missing');
        expect(pointOf(item).x + offset.x).toBe(pointOf(displayedItem).x);
        expect(pointOf(item).y + offset.y).toBe(pointOf(displayedItem).y);
      }
    }

    for (const scenario of cases) {
      const anchor = Object.freeze({
        layoutPreferences: scenario.input.layoutPreferences,
        size: scenario.input.size,
      });
      const display = buildScene(
        frozenInput({
          ...scenario.input,
          layoutPreferences: scenario.preferences,
        }),
      );
      const anchored = buildScene(
        frozenInput({
          ...scenario.input,
          layoutPreferences: scenario.preferences,
          layoutAnchor: anchor,
        }),
      );
      expect(anchored.geometry.contentOffsets).toEqual(scenario.offsets);
      expect(anchored.geometry.layout).toEqual(display.geometry.layout);
      expect(anchored.geometry.pitchAxis).toEqual(display.geometry.pitchAxis);
      expect(anchored.geometry.timeAxis).toEqual(display.geometry.timeAxis);
      expect(anchored.geometry.tonnetz).toEqual(display.geometry.tonnetz);
      expect(anchored.geometry.velocityValueArea).toEqual(
        display.geometry.velocityValueArea,
      );
      expect(anchored.geometry.contentLayout.keyboard.x).toBe(
        buildScene(scenario.input).geometry.layout.keyboard.x,
      );
      expectTranslation(
        anchored.tonnetz.nodes,
        display.tonnetz.nodes,
        ({ pitch }) => `${pitch.two},${pitch.three}`,
        ({ center }) => center,
        scenario.offsets.tonnetz,
      );
      expectTranslation(
        anchored.keyboard.keys,
        display.keyboard.keys,
        ({ step }) => step,
        ({ rect }) => ({ x: rect.x, y: rect.y }),
        scenario.offsets.keyboard,
      );
      expectTranslation(
        anchored.pitchRows,
        display.pitchRows,
        ({ step }) => step,
        ({ rect }) => ({ x: rect.x, y: rect.y }),
        scenario.offsets.roll,
      );
      expectTranslation(
        anchored.roll.notes,
        display.roll.notes,
        ({ id }) => id,
        ({ rect }) => ({ x: rect.x, y: rect.y }),
        scenario.offsets.roll,
      );
      expectTranslation(
        anchored.roll.gridLines,
        display.roll.gridLines,
        ({ kind, tick }) => `${kind}:${tick}`,
        ({ x }) => ({ x, y: 0 }),
        scenario.offsets.roll,
      );
      expectTranslation(
        anchored.ruler.bars,
        display.ruler.bars,
        ({ tick }) => tick,
        ({ x }) => ({ x, y: 0 }),
        scenario.offsets.ruler,
      );
      for (const lane of ['tempo', 'meter', 'scale'] as const)
        expectTranslation(
          anchored.ruler.lanes[lane].marks,
          display.ruler.lanes[lane].marks,
          ({ tick }) => tick,
          ({ x }) => ({ x, y: 0 }),
          scenario.offsets.ruler,
        );
      if (anchored.velocity !== null && display.velocity !== null)
        expectTranslation(
          anchored.velocity.stems,
          display.velocity.stems,
          ({ id }) => id,
          ({ x, y }) => ({ x, y }),
          scenario.offsets.velocity,
        );
    }
  });

  test('reuses equal scene items across anchored layout previews', () => {
    const builder = createSceneBuilder();
    const first = builder(base);
    const tonnetzResize = frozenInput({
      ...base,
      layoutPreferences: {
        ...base.layoutPreferences,
        tonnetzWidthPx: base.layoutPreferences.tonnetzWidthPx + 40,
      },
      layoutAnchor: {
        layoutPreferences: base.layoutPreferences,
        size: base.size,
      },
    });
    const movedTonnetz = builder(tonnetzResize);
    expect(movedTonnetz.keyboard.keys).toBe(first.keyboard.keys);
    const initialNodes = new Map(
      first.tonnetz.nodes.map((node) => [
        `${node.pitch.two},${node.pitch.three}`,
        node,
      ]),
    );
    const sameNode = movedTonnetz.tonnetz.nodes.find(({ pitch }) =>
      initialNodes.has(`${pitch.two},${pitch.three}`),
    );
    expect(sameNode).toBeDefined();
    if (sameNode === undefined)
      throw new Error('A shared Tonnetz node is missing');
    expect(sameNode).toBe(
      initialNodes.get(`${sameNode.pitch.two},${sameNode.pitch.three}`),
    );
    const movedNotes = new Map(
      movedTonnetz.roll.notes.map((note) => [note.id, note]),
    );
    for (const note of first.roll.notes) {
      const movedNote = movedNotes.get(note.id);
      if (movedNote !== undefined) expect(movedNote).toBe(note);
    }

    const keyboardBuilder = createSceneBuilder();
    const keyboardFirst = keyboardBuilder(base);
    const keyboardResize = keyboardBuilder(
      frozenInput({
        ...base,
        layoutPreferences: {
          ...base.layoutPreferences,
          keyboardWidthPx: base.layoutPreferences.keyboardWidthPx + 40,
        },
        layoutAnchor: {
          layoutPreferences: base.layoutPreferences,
          size: base.size,
        },
      }),
    );
    const oldKey = keyboardFirst.keyboard.keys.find(({ step }) => step === 0);
    const newKey = keyboardResize.keyboard.keys.find(({ step }) => step === 0);
    expect(oldKey).toBeDefined();
    expect(newKey).toBeDefined();
    expect(newKey).not.toBe(oldKey);

    const velocityBase = withSession(base, {
      velocityLaneVisible: true,
      velocityLaneMinimized: false,
    });
    const velocityBuilder = createSceneBuilder();
    const velocityFirst = velocityBuilder(velocityBase);
    const velocityResize = velocityBuilder(
      frozenInput({
        ...velocityBase,
        layoutPreferences: {
          ...velocityBase.layoutPreferences,
          velocityLaneHeightPx:
            velocityBase.layoutPreferences.velocityLaneHeightPx + 40,
        },
        layoutAnchor: {
          layoutPreferences: velocityBase.layoutPreferences,
          size: velocityBase.size,
        },
      }),
    );
    expect(velocityResize.ruler.bars).toBe(velocityFirst.ruler.bars);
    const nodesAfter = new Map(
      velocityResize.tonnetz.nodes.map((node) => [
        `${node.pitch.two},${node.pitch.three}`,
        node,
      ]),
    );
    const rowsAfter = new Map(
      velocityResize.pitchRows.map((row) => [row.step, row]),
    );
    for (const node of velocityFirst.tonnetz.nodes) {
      const matchingNode = nodesAfter.get(
        `${node.pitch.two},${node.pitch.three}`,
      );
      if (matchingNode !== undefined) expect(matchingNode).toBe(node);
    }
    for (const row of velocityFirst.pitchRows) {
      const matchingRow = rowsAfter.get(row.step);
      if (matchingRow !== undefined) expect(matchingRow).toBe(row);
    }
  });
});
