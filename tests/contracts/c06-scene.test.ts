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
import { VELOCITY_MAX } from '../../src/core/model';
import { resolvePitch } from '../../src/core/pitch';
import {
  gesturePreviews,
  reduceGesture,
} from '../../src/application/interaction';
import {
  buildScene,
  buildViewGeometry,
  createSceneBuilder,
  hitTest,
  SCALE_OPTIONS,
  scaleName,
  type SceneInput,
} from '../../src/application/scene';
import {
  nearestNodeDistance,
  resolveTonnetzShape,
  tickToX,
} from '../../src/core/geometry';
import { editorAreaLayout } from '../../src/application/editor';
import {
  createDefaultAppConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  createThemePresets,
  createDefaultPitchSystem,
  DEFAULT_TONNETZ_DEFORMATION,
  DEFAULT_TONNETZ_SHAPE_PRESETS,
} from '../../src/composition/defaults';
import { resolveAppearance } from '../../src/application/config';
import { deepFreeze } from '../fixtures/project';
import {
  gridMapWithDefaults as gridMap,
  timelineDefaults,
} from '../fixtures/timeline';
import { gestureOptions } from '../fixtures/gesture';
import {
  defaultResolvedTonnetzShape,
  stretchedResolvedTonnetzShape,
} from '../fixtures/tonnetz-shapes';

const SIZE = Object.freeze({ width: 1000, height: 600 });
const APPEARANCE = resolveAppearance(
  createDefaultAppConfig().appearance,
  createThemePresets(),
);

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

function sceneWith(input: SceneInput) {
  return buildScene(deepFreeze(input));
}

function keyFor(scene: ReturnType<typeof buildScene>, step: number) {
  const key = scene.keyboard.keys.find((item) => item.step === step);
  if (key === undefined) throw new Error(`Step ${step} key is not visible`);
  return key;
}

describe('C06 scene', () => {
  test('publishes frozen scale options in standard key-signature order', () => {
    const fifths = [-7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7];
    expect(SCALE_OPTIONS).toEqual([
      ...fifths.map((value) => ({ fifths: value, mode: 'major' })),
      ...fifths.map((value) => ({ fifths: value, mode: 'minor' })),
    ]);
    expect(Object.isFrozen(SCALE_OPTIONS)).toBe(true);
    expect(SCALE_OPTIONS.every((scale) => Object.isFrozen(scale))).toBe(true);
  });

  test('names standard major and minor keys from their key signatures', () => {
    expect(scaleName({ fifths: -7, mode: 'major' })).toBe('C♭メジャー');
    expect(scaleName({ fifths: 7, mode: 'major' })).toBe('C♯メジャー');
    expect(scaleName({ fifths: 0, mode: 'major' })).toBe('Cメジャー');
    expect(scaleName({ fifths: 0, mode: 'minor' })).toBe('Aマイナー');
    expect(scaleName({ fifths: 6, mode: 'major' })).toBe('F♯メジャー');
    expect(scaleName({ fifths: 6, mode: 'minor' })).toBe('D♯マイナー');
    expect(scaleName({ fifths: -7, mode: 'minor' })).toBe('A♭マイナー');
    expect(scaleName({ fifths: 7, mode: 'minor' })).toBe('A♯マイナー');
  });

  test('shows default meter bars without implicit ruler marks', () => {
    const project = deepFreeze(createDefaultProject());
    const input = makeInput(project);
    const scene = sceneWith(input);
    expect(scene.ruler.bars[0]).toMatchObject({ tick: 0, bar: 1, label: '1' });
    expect(
      scene.roll.gridLines.some(
        ({ tick, kind }) => tick === 0 && kind === 'bar',
      ),
    ).toBe(true);
    expect(scene.ruler.lanes.tempo.marks).toEqual([]);
    expect(scene.ruler.lanes.meter.marks).toEqual([]);
    expect(scene.ruler.lanes.scale.marks).toEqual([]);

    const changed = deepFreeze({
      ...project,
      meterMap: [{ at: 3840 as Tick, numerator: 3, denominator: 4 }],
    });
    const changedSession = {
      ...createDefaultSession(changed),
      viewport: {
        ...createDefaultSession(changed).viewport,
        pixelsPerTick: 0.05,
      },
    };
    const changedScene = sceneWith(
      makeInput(changed, { session: changedSession }),
    );
    expect(
      changedScene.ruler.lanes.meter.marks.map(({ tick }) => tick),
    ).toEqual([3840]);
  });

  test('hides marks, carried labels and hit targets for a hidden lane', () => {
    const project = deepFreeze({
      ...createDefaultProject(),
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
    const config = createDefaultAppConfig();
    const visibleScene = sceneWith(makeInput(project));
    const scene = sceneWith(
      makeInput(project, {
        layoutPreferences: {
          ...config.layout,
          tempoLaneVisible: false,
        },
      }),
    );

    expect(scene.ruler.lanes.tempo).toEqual({ marks: [], carried: null });
    expect(
      scene.ruler.lanes.meter.marks.map(({ tick, label }) => ({ tick, label })),
    ).toEqual(
      visibleScene.ruler.lanes.meter.marks.map(({ tick, label }) => ({
        tick,
        label,
      })),
    );
    expect(
      scene.ruler.lanes.scale.marks.map(({ tick, label }) => ({ tick, label })),
    ).toEqual(
      visibleScene.ruler.lanes.scale.marks.map(({ tick, label }) => ({
        tick,
        label,
      })),
    );
    for (let y = 0; y < scene.geometry.layout.ruler.height; y += 1) {
      const hit = hitTest(scene, 'ruler', {
        x: scene.geometry.layout.ruler.x + 10,
        y,
      });
      expect(
        hit?.kind === 'timeline-mark'
          ? hit.lane === 'tempo'
          : hit?.kind === 'timeline' && hit.row === 'tempo',
      ).toBe(false);
    }

    const meterHit = hitTest(scene, 'ruler', {
      x: scene.geometry.layout.ruler.x + 10,
      y: 6,
    });
    expect(
      meterHit?.kind === 'timeline-mark'
        ? meterHit.lane === 'meter'
        : meterHit?.kind === 'timeline' && meterHit.row === 'meter',
    ).toBe(true);
  });

  test('keeps scrollbar rectangles in view geometry', () => {
    const input = deepFreeze(makeInput());
    const scene = buildScene(input);
    const areas = editorAreaLayout(
      input.view,
      input.layoutPreferences,
      input.size,
      input.session.velocityLaneVisible ? 'shown' : 'hidden',
    );

    expect(Object.keys(scene.geometry.layout).sort()).toEqual(
      [
        'columnHeaders',
        'keyboard',
        'minimizedStrips',
        'pitchScrollbar',
        'rulerRows',
        'roll',
        'ruler',
        'timeScrollbar',
        'tonnetz',
        'velocity',
        'velocityMinimizeButton',
      ].sort(),
    );
    expect(scene.geometry.layout).toEqual(areas);
    expect(scene.scroll?.timeBar).toEqual(areas.timeScrollbar);
    expect(scene.scroll?.pitchBar).toEqual(areas.pitchScrollbar);
  });

  test('reserves a velocity lane below the aligned pitch areas', () => {
    const project = createDefaultProject();
    const view = createDefaultViewConfig();
    const layout = createDefaultAppConfig().layout;
    const hidden = editorAreaLayout(view, layout, SIZE, 'hidden');
    const visible = editorAreaLayout(view, layout, SIZE, 'shown');
    const scene = sceneWith(
      makeInput(project, {
        session: {
          ...createDefaultSession(project),
          velocityLaneVisible: true,
          velocityLaneMinimized: false,
        },
      }),
    );

    expect(visible.tonnetz.y).toBe(visible.keyboard.y);
    expect(visible.keyboard.y).toBe(visible.roll.y);
    expect(visible.roll.height).toBe(
      hidden.roll.height - layout.velocityLaneHeightPx,
    );
    expect(visible.velocity).toEqual({
      x: visible.roll.x,
      y: visible.roll.y + visible.roll.height,
      width: visible.roll.width,
      height: layout.velocityLaneHeightPx,
    });
    expect(visible.timeScrollbar.y).toBe(
      visible.velocity.y + visible.velocity.height,
    );
    expect(scene.geometry.layout.velocity).toEqual(visible.velocity);
    expect(scene.geometry.layout.tonnetz.y).toBe(scene.geometry.layout.roll.y);
  });

  test('keeps the visible velocity value area when the lane is hidden', () => {
    const project = createDefaultProject();
    const hiddenInput = deepFreeze(
      makeInput(project, {
        session: {
          ...createDefaultSession(project),
          velocityLaneVisible: false,
        },
      }),
    );
    const visibleInput = deepFreeze({
      ...hiddenInput,
      session: {
        ...hiddenInput.session,
        velocityLaneVisible: true,
        velocityLaneMinimized: false,
      },
    });
    const hiddenScene = buildScene(hiddenInput);
    const visibleScene = buildScene(visibleInput);

    expect(hiddenScene.geometry.velocityValueArea).toEqual(
      visibleScene.geometry.velocityValueArea,
    );
    expect(hiddenScene.velocity).toBeNull();
  });

  test('does not publish velocity scene data while the lane is minimized', () => {
    const project = createDefaultProject();
    const scene = sceneWith(
      makeInput(project, {
        session: {
          ...createDefaultSession(project),
          velocityLaneVisible: true,
          velocityLaneMinimized: true,
        },
      }),
    );

    expect(scene.velocity).toBeNull();
  });

  test('keeps velocity values below the lane boundary hit area', () => {
    const project = createDefaultProject();
    const view = createDefaultViewConfig();
    const high = {
      ...makeNote(project, 'high', { two: 0, three: 0 }),
      velocity: VELOCITY_MAX as Note['velocity'],
    };
    const low = {
      ...makeNote(project, 'low', { two: 0, three: 0 }, 240),
      velocity: 1 as Note['velocity'],
    };
    const scene = sceneWith(
      makeInput(
        { ...project, notes: [high, low] },
        {
          session: {
            ...createDefaultSession(project),
            velocityLaneVisible: true,
            velocityLaneMinimized: false,
          },
          view,
        },
      ),
    );
    const velocity = scene.velocity;
    const highStem = velocity?.stems.find(({ id }) => id === 'high');
    const lowStem = velocity?.stems.find(({ id }) => id === 'low');
    if (velocity === null || highStem === undefined || lowStem === undefined)
      throw new Error('velocity stem fixture is missing');

    expect(velocity.area).toEqual(scene.geometry.layout.velocity);
    expect(scene.geometry.velocityValueArea).toEqual({
      x: velocity.area.x,
      y: velocity.area.y + view.velocityLaneTopMarginPx,
      width: velocity.area.width,
      height: velocity.area.height - view.velocityLaneTopMarginPx,
    });
    expect(highStem.y).toBe(velocity.area.y + view.velocityLaneTopMarginPx);
    expect(lowStem.y).toBeCloseTo(
      scene.geometry.velocityValueArea.y +
        scene.geometry.velocityValueArea.height * (1 - 1 / VELOCITY_MAX),
      10,
    );
    expect(
      hitTest(scene, 'velocity', {
        x: highStem.x,
        y: velocity.area.y + 2,
      }),
    ).toBeNull();
    expect(
      hitTest(scene, 'velocity', { x: highStem.x, y: highStem.y }),
    ).toEqual({ kind: 'velocity-stem', id: 'high' });
  });

  test('publishes default velocity value lines at the stem positions', () => {
    const project = createDefaultProject();
    const notes = [
      {
        ...makeNote(project, 'velocity-31', { two: 0, three: 0 }),
        velocity: 31 as Note['velocity'],
      },
      {
        ...makeNote(project, 'velocity-63', { two: 0, three: 0 }, 240),
        velocity: 63 as Note['velocity'],
      },
    ];
    const scene = sceneWith(
      makeInput(
        { ...project, notes },
        {
          session: {
            ...createDefaultSession(project),
            velocityLaneVisible: true,
            velocityLaneMinimized: false,
          },
        },
      ),
    );
    const velocity = scene.velocity;
    if (velocity === null) throw new Error('velocity lane fixture is missing');
    const line31 = velocity.valueLines.find(({ value }) => value === 31);
    const line63 = velocity.valueLines.find(({ value }) => value === 63);
    const stem31 = velocity.stems.find(({ id }) => id === 'velocity-31');
    const stem63 = velocity.stems.find(({ id }) => id === 'velocity-63');
    if (
      line31 === undefined ||
      line63 === undefined ||
      stem31 === undefined ||
      stem63 === undefined
    ) {
      throw new Error('velocity value line fixture is missing');
    }

    expect(velocity.valueLines.map(({ value }) => value)).toEqual([
      31, 63, 95, 127,
    ]);
    expect(Object.isFrozen(velocity.valueLines)).toBe(true);
    expect(velocity.valueLines.every((line) => Object.isFrozen(line))).toBe(
      true,
    );
    expect(velocity.valueLines.find(({ value }) => value === 127)?.y).toBe(
      scene.geometry.velocityValueArea.y,
    );
    expect(line31.y).toBe(stem31.y);
    expect(line63.y).toBe(stem63.y);
  });

  test('uses the configured velocity lane value lines', () => {
    const project = createDefaultProject();
    const note = {
      ...makeNote(project, 'velocity-50', { two: 0, three: 0 }),
      velocity: 50 as Note['velocity'],
    };
    const scene = sceneWith(
      makeInput(
        { ...project, notes: [note] },
        {
          session: {
            ...createDefaultSession(project),
            velocityLaneVisible: true,
            velocityLaneMinimized: false,
          },
          view: {
            ...createDefaultViewConfig(),
            velocityLaneValueLines: [50],
          },
        },
      ),
    );
    const velocity = scene.velocity;
    const stem = velocity?.stems.find(({ id }) => id === 'velocity-50');
    if (velocity === null || stem === undefined)
      throw new Error('velocity stem fixture is missing');

    expect(velocity.valueLines).toHaveLength(1);
    expect(velocity.valueLines[0]?.value).toBe(50);
    expect(velocity.valueLines[0]?.y).toBe(stem.y);
  });

  test('hits only the velocity tip circle and prioritizes distance, selection, then front', () => {
    const project = createDefaultProject();
    const first = makeNote(project, 'first', { two: 0, three: 0 });
    const second = makeNote(project, 'second', { two: 0, three: 0 });
    const faster = { ...first, velocity: 100 as Note['velocity'] };
    const velocityPreview = new Map([
      ['first' as NoteId, 100 as Note['velocity']],
    ]);
    const input = makeInput(
      { ...project, notes: [faster, second] },
      {
        session: {
          ...createDefaultSession(project),
          velocityLaneVisible: true,
          velocityLaneMinimized: false,
          selection: ['first' as NoteId],
        },
        velocityPreview,
      },
    );
    const scene = sceneWith(input);
    const firstStem = scene.velocity?.stems.find(({ id }) => id === 'first');
    const secondStem = scene.velocity?.stems.find(({ id }) => id === 'second');
    if (scene.velocity === null || firstStem === undefined)
      throw new Error('velocity stem fixture is missing');
    expect(firstStem.x).toBe(scene.roll.notes[0]?.rect.x);
    expect(firstStem.velocity).toBe(100);
    expect(firstStem.y).toBeCloseTo(
      scene.geometry.velocityValueArea.y +
        scene.geometry.velocityValueArea.height * (1 - 100 / 127),
      10,
    );
    expect(firstStem.previewLabelPosition).not.toBeNull();
    expect(secondStem?.previewLabelPosition).toBeNull();
    expect(secondStem?.velocity).toBe(96);

    const isolatedScene = sceneWith(
      makeInput(
        { ...project, notes: [faster] },
        {
          session: {
            ...createDefaultSession(project),
            velocityLaneVisible: true,
            velocityLaneMinimized: false,
          },
        },
      ),
    );
    const isolatedTip = isolatedScene.velocity?.stems[0];
    if (isolatedTip === undefined)
      throw new Error('isolated velocity stem is missing');
    expect(
      hitTest(isolatedScene, 'velocity', {
        x: isolatedTip.x,
        y: isolatedTip.y,
      }),
    ).toEqual({
      kind: 'velocity-stem',
      id: 'first',
    });
    expect(
      hitTest(isolatedScene, 'velocity', {
        x: isolatedTip.x + 3,
        y: isolatedTip.y + 3,
      }),
    ).not.toBeNull();
    expect(
      hitTest(isolatedScene, 'velocity', {
        x: isolatedTip.x + 6.1,
        y: isolatedTip.y,
      }),
    ).toBeNull();
    expect(
      hitTest(isolatedScene, 'velocity', {
        x: isolatedTip.x,
        y: isolatedTip.y + 6.1,
      }),
    ).toBeNull();
    expect(
      hitTest(isolatedScene, 'velocity', {
        x: isolatedTip.x,
        y: isolatedTip.y + 14,
      }),
    ).toBeNull();

    const nearestScene = sceneWith(
      makeInput(
        { ...project, notes: [faster, second] },
        {
          session: {
            ...createDefaultSession(project),
            velocityLaneVisible: true,
            velocityLaneMinimized: false,
          },
        },
      ),
    );
    const nearestTip = nearestScene.velocity?.stems[0];
    if (nearestTip === undefined)
      throw new Error('nearest velocity stem is missing');
    expect(
      hitTest(nearestScene, 'velocity', {
        x: nearestTip.x,
        y: nearestTip.y + 1,
      }),
    ).toEqual({ kind: 'velocity-stem', id: 'first' });

    const overlapProject = { ...project, notes: [first, second] };
    const frontScene = sceneWith(
      makeInput(overlapProject, {
        session: {
          ...createDefaultSession(project),
          velocityLaneVisible: true,
          velocityLaneMinimized: false,
          selection: ['first' as NoteId],
        },
      }),
    );
    const front = frontScene.velocity?.stems[1];
    if (front === undefined) throw new Error('front stem is missing');
    expect(
      hitTest(frontScene, 'velocity', {
        x: front.x,
        y: front.y,
      }),
    ).toEqual({ kind: 'velocity-stem', id: 'first' });

    const unselectedScene = sceneWith(
      makeInput(overlapProject, {
        session: {
          ...createDefaultSession(project),
          velocityLaneVisible: true,
          velocityLaneMinimized: false,
        },
      }),
    );
    const unselectedFront = unselectedScene.velocity?.stems[1];
    if (unselectedFront === undefined)
      throw new Error('unselected front stem is missing');
    expect(
      hitTest(unselectedScene, 'velocity', {
        x: unselectedFront.x,
        y: unselectedFront.y,
      }),
    ).toEqual({ kind: 'velocity-stem', id: 'second' });
  });

  test('ignores locked velocity tips and stems that start before the lane', () => {
    const project = createDefaultProject();
    const first = makeNote(project, 'first', { two: 0, three: 0 });
    const lockedTrack: Track = {
      id: 'locked-track' as TrackId,
      name: 'Locked Track',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    };
    const lockedProject = {
      ...project,
      tracks: [...project.tracks, lockedTrack],
      notes: [{ ...first, trackId: lockedTrack.id }],
    };
    const lockedScene = sceneWith(
      makeInput(lockedProject, {
        session: {
          ...createDefaultSession(lockedProject),
          velocityLaneVisible: true,
          velocityLaneMinimized: false,
          trackViews: {
            [lockedTrack.id]: {
              visible: true,
              locked: true,
              muted: false,
              soloed: false,
            },
          },
        },
      }),
    );
    const lockedTip = lockedScene.velocity?.stems[0];
    if (lockedTip === undefined) throw new Error('locked stem is missing');
    expect(lockedTip.editable).toBe(false);
    expect(
      hitTest(lockedScene, 'velocity', {
        x: lockedTip.x,
        y: lockedTip.y,
      }),
    ).toBeNull();

    const scrolledSession = createDefaultSession(project);
    const scrolledScene = sceneWith(
      makeInput(
        { ...project, notes: [first] },
        {
          session: {
            ...scrolledSession,
            velocityLaneVisible: true,
            velocityLaneMinimized: false,
            viewport: { ...scrolledSession.viewport, scrollTick: 240 as Tick },
          },
        },
      ),
    );
    const partiallyVisible = scrolledScene.roll.notes[0];
    expect(partiallyVisible?.rect.x).toBeLessThan(
      scrolledScene.velocity!.area.x,
    );
    expect(
      partiallyVisible!.rect.x + partiallyVisible!.rect.width,
    ).toBeGreaterThan(scrolledScene.velocity!.area.x);
    expect(scrolledScene.velocity?.stems).toEqual([]);
  });

  test('keeps velocity stems for notes outside the visible pitch rows', () => {
    const project = createDefaultProject();
    const note = makeNote(project, 'offscreen-pitch', { two: 0, three: 0 });
    const visibleSession = {
      ...createDefaultSession(project),
      velocityLaneVisible: true,
      velocityLaneMinimized: false,
    };
    const visibleScene = sceneWith(
      makeInput({ ...project, notes: [note] }, { session: visibleSession }),
    );
    const visibleStem = visibleScene.velocity?.stems[0];
    if (visibleStem === undefined)
      throw new Error('visible velocity stem is missing');

    const scrolledScene = sceneWith(
      makeInput(
        { ...project, notes: [note] },
        {
          session: {
            ...visibleSession,
            viewport: { ...visibleSession.viewport, scrollY: 1200 },
          },
        },
      ),
    );
    expect(scrolledScene.roll.notes.some(({ id }) => id === note.id)).toBe(
      false,
    );
    const stem = scrolledScene.velocity?.stems.find(({ id }) => id === note.id);
    if (stem === undefined)
      throw new Error('offscreen velocity stem is missing');
    expect(stem.x).toBe(tickToX(scrolledScene.geometry.timeAxis, note.start));
    expect(stem.x).toBe(visibleStem.x);
    expect(stem.editable).toBe(true);
    expect(
      hitTest(scrolledScene, 'velocity', { x: stem.x, y: stem.y }),
    ).toEqual({ kind: 'velocity-stem', id: note.id });
  });

  test('clips the marquee rectangle to the roll scene', () => {
    const input = makeInput();
    const roll = buildViewGeometry(input).layout.roll;
    const marquee = {
      x: roll.x - 10,
      y: roll.y + 5,
      width: 40,
      height: 25,
    };
    const scene = sceneWith({ ...input, marquee });

    expect(scene.roll.marquee).toEqual({
      x: roll.x,
      y: roll.y + 5,
      width: 30,
      height: 25,
    });
  });

  test('keeps grid lines with snapping disabled and hides cells below minimum spacing', () => {
    const project = createDefaultProject();
    const session = createDefaultSession(project);
    const unsnapped = sceneWith(
      makeInput(project, { session: { ...session, snapEnabled: false } }),
    );
    expect(
      unsnapped.roll.gridLines.some(
        ({ kind, tick }) => kind === 'grid' && tick === 240,
      ),
    ).toBe(true);

    const narrow = sceneWith(
      makeInput(project, {
        session: {
          ...session,
          viewport: { ...session.viewport, pixelsPerTick: 0.01 },
        },
      }),
    );
    expect(narrow.roll.gridLines.some(({ kind }) => kind === 'grid')).toBe(
      false,
    );
  });

  test('keeps a step row aligned across Tonnetz, keyboard, roll, and notes', () => {
    const project = createDefaultProject();
    const note = makeNote(project, 'c4', { two: 0, three: 0 });
    const e4 = makeNote(project, 'e4', { two: 13, three: -8 });
    const input = makeInput({ ...project, notes: [note, e4] });
    const scene = sceneWith(input);
    const node = scene.tonnetz.nodes.find(
      ({ step, pitch }) => step === 0 && pitch.two === 0 && pitch.three === 0,
    );
    const e4Node = scene.tonnetz.nodes.find(
      ({ step, pitch }) => step === 4 && pitch.two === 13 && pitch.three === -8,
    );
    const row = scene.pitchRows.find(({ step }) => step === 0);
    const e4Row = scene.pitchRows.find(({ step }) => step === 4);
    const rect = scene.roll.notes.find(({ id }) => id === note.id)?.rect;
    const e4Note = scene.roll.notes.find(({ id }) => id === e4.id);

    expect(node).toBeDefined();
    expect(row).toBeDefined();
    expect(e4Row).toBeDefined();
    expect(rect).toBeDefined();
    expect(node!.step).toBe(0);
    expect(row!.step).toBe(0);
    expect(e4Note?.step).toBe(4);
    expect(keyFor(scene, 4).noteName).toBe('E4');
    expect(e4Node?.noteName).toBe('E4');
    expect(node!.center.y).toBeCloseTo(keyFor(scene, 0).centerY, 10);
    expect(
      keyFor(scene, 0).centerRect.y + keyFor(scene, 0).centerRect.height / 2,
    ).toBeCloseTo(keyFor(scene, 0).centerY, 10);
    expect(node!.center.y).toBeCloseTo(row!.y, 10);
    expect(row!.rect.y + row!.rect.height / 2).toBeCloseTo(row!.y, 10);
    expect(node!.center.y).toBeCloseTo(rect!.y + rect!.height / 2, 10);

    const c5 = scene.pitchRows.find(({ step }) => step === 12);
    expect(c5).toBeDefined();
    expect(row!.y - c5!.y).toBeCloseTo(192, 10);
  });

  test('switches Tonnetz spelling labels without changing other node values', () => {
    const project = createDefaultProject();
    const shape = resolveTonnetzShape(
      project.space,
      deepFreeze(DEFAULT_TONNETZ_SHAPE_PRESETS['wicki-hayden']),
      DEFAULT_TONNETZ_DEFORMATION,
    );
    if (!shape.ok) throw new Error('Wicki–Hayden fixture shape is invalid');
    const regularInput = deepFreeze(
      makeInput(project, { tonnetzShape: shape.value }),
    );
    const view = createDefaultViewConfig();
    const spelledInput = deepFreeze({
      ...regularInput,
      layoutPreferences: {
        ...regularInput.layoutPreferences,
        tonnetzSpelledLabels: true,
      },
    });
    const build = createSceneBuilder();
    const regular = build(regularInput);
    const spelled = build(spelledInput);
    const regularNode = regular.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 4 && pitch.three === -2,
    );
    const spelledNode = spelled.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 4 && pitch.three === -2,
    );

    expect(regularNode?.label).toBe('A♯');
    expect(spelledNode?.label).toBe('B♭');
    const withoutLabels = (nodes: typeof regular.tonnetz.nodes) =>
      nodes.map((node) =>
        Object.fromEntries(
          Object.entries(node).filter(([key]) => key !== 'label'),
        ),
      );
    expect(withoutLabels(regular.tonnetz.nodes)).toEqual(
      withoutLabels(spelled.tonnetz.nodes),
    );

    const hiddenLabelsDisplay = {
      ...createDefaultAppConfig().tonnetzDisplay,
      labelMinFontPx: Number.MAX_SAFE_INTEGER,
    };
    const hiddenRegular = buildScene(
      deepFreeze(
        makeInput(project, {
          view,
          tonnetzDisplay: hiddenLabelsDisplay,
          tonnetzShape: shape.value,
        }),
      ),
    );
    const hiddenSpelled = buildScene(
      deepFreeze(
        makeInput(project, {
          view,
          tonnetzDisplay: hiddenLabelsDisplay,
          tonnetzShape: shape.value,
          layoutPreferences: {
            ...createDefaultAppConfig().layout,
            tonnetzSpelledLabels: true,
          },
        }),
      ),
    );
    expect(
      hiddenRegular.tonnetz.nodes.find(
        ({ pitch }) => pitch.two === 4 && pitch.three === -2,
      )?.label,
    ).toBeNull();
    expect(
      hiddenSpelled.tonnetz.nodes.find(
        ({ pitch }) => pitch.two === 4 && pitch.three === -2,
      )?.label,
    ).toBeNull();
  });

  test('closes Tonnetz labels in a non-twelve-step tuning without adding pitch metadata', () => {
    const base = createDefaultProject();
    const space: Project['space'] = {
      ...base.space,
      tuning: {
        kind: 'equal-step',
        originHz: base.space.tuning.originHz,
        periodRatio: { numerator: 2, denominator: 1 },
        stepsPerPeriod: 19,
        generatorSteps: [19, 30],
      },
    };
    const project = { ...base, space };
    const scene = sceneWith(
      makeInput(project, {
        tonnetzShape: stretchedResolvedTonnetzShape(0.1),
        tonnetzDisplay: {
          ...createDefaultAppConfig().tonnetzDisplay,
          labelMinFontPx: 0,
        },
      }),
    );
    const node = scene.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 4 && pitch.three === -2,
    );
    expect(node).toBeDefined();
    expect(node?.label).toBe('A♯♯');
    expect(node).toMatchObject({
      colorIndex: null,
      noteName: null,
      keyShape: null,
      inScale: null,
    });
  });

  test('updates only Tonnetz labels when the fifth-chain start changes', () => {
    const base = createDefaultProject();
    const space: Project['space'] = {
      ...base.space,
      tuning: {
        kind: 'equal-step',
        originHz: base.space.tuning.originHz,
        periodRatio: { numerator: 2, denominator: 1 },
        stepsPerPeriod: 19,
        generatorSteps: [19, 30],
      },
    };
    const project = { ...base, space };
    const input = makeInput(project, {
      tonnetzShape: stretchedResolvedTonnetzShape(0.1),
      tonnetzDisplay: {
        ...createDefaultAppConfig().tonnetzDisplay,
        labelMinFontPx: 0,
      },
    });
    const build = createSceneBuilder();
    const first = build(
      deepFreeze({
        ...input,
        layoutPreferences: {
          ...input.layoutPreferences,
          tonnetzFifthsStart: -1,
        },
      }),
    );
    const second = build(
      deepFreeze({
        ...input,
        layoutPreferences: {
          ...input.layoutPreferences,
          tonnetzFifthsStart: -13,
        },
      }),
    );
    expect(first.geometry).toBe(second.geometry);
    expect(first.pitchRows).toBe(second.pitchRows);
    expect(first.keyboard).toBe(second.keyboard);
    const firstClosed = first.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 4 && pitch.three === -2,
    );
    const secondClosed = second.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 4 && pitch.three === -2,
    );
    expect(firstClosed?.label).toBe('A♯♯');
    expect(secondClosed?.label).toBe('B♭');
    expect(first.tonnetz.nodes.map(({ pitch }) => pitch)).toEqual(
      second.tonnetz.nodes.map(({ pitch }) => pitch),
    );
    const clamped = build(
      deepFreeze({
        ...input,
        layoutPreferences: {
          ...input.layoutPreferences,
          tonnetzFifthsStart: Number.MAX_SAFE_INTEGER,
        },
      }),
    );
    expect(
      clamped.tonnetz.nodes.find(
        ({ pitch }) => pitch.two === 4 && pitch.three === -2,
      )?.label,
    ).toBe('A♯♯');

    const spelledAtStart = build(
      deepFreeze({
        ...input,
        layoutPreferences: {
          ...input.layoutPreferences,
          tonnetzSpelledLabels: true,
          tonnetzFifthsStart: -1,
        },
      }),
    );
    const spelledAtOtherStart = build(
      deepFreeze({
        ...input,
        layoutPreferences: {
          ...input.layoutPreferences,
          tonnetzSpelledLabels: true,
          tonnetzFifthsStart: -13,
        },
      }),
    );
    expect(
      spelledAtStart.tonnetz.nodes.map(({ pitch, label }) => [pitch, label]),
    ).toEqual(
      spelledAtOtherStart.tonnetz.nodes.map(({ pitch, label }) => [
        pitch,
        label,
      ]),
    );
  });

  test('builds generic step rows without requiring a MIDI alias', () => {
    const base = createDefaultProject();
    const space: Project['space'] = {
      ...base.space,
      tuning: {
        kind: 'equal-step',
        originHz: base.space.tuning.originHz,
        periodRatio: { numerator: 2, denominator: 1 },
        stepsPerPeriod: 19,
        generatorSteps: [19, 30],
      },
    };
    const note = makeNote(base, 'step-zero', { two: 0, three: 0 });
    const project = { ...base, space, notes: [note] };
    const step19Pitch = Object.freeze({ two: 1, three: 0 });
    const preview = {
      trackId: project.tracks[0]!.id,
      pitch: step19Pitch,
      direction: 'forward' as const,
      start: 0 as Tick,
      duration: 480 as TickDuration,
      velocity: 96 as Note['velocity'],
      sourcePoint: null,
    };
    const scene = sceneWith(
      makeInput(project, {
        previews: [preview],
        tonnetzShape: stretchedResolvedTonnetzShape(0.1),
      }),
    );
    const row = scene.pitchRows.find(({ step }) => step === 0);
    const row19 = scene.pitchRows.find(({ step }) => step === 19);
    const noteRect = scene.roll.notes.find(({ id }) => id === note.id);
    const node = scene.tonnetz.nodes.find(
      ({ step, pitch }) => step === 0 && pitch.two === 0 && pitch.three === 0,
    );
    const node19 = scene.tonnetz.nodes.find(
      ({ step, pitch }) => step === 19 && pitch.two === 1 && pitch.three === 0,
    );

    expect(row).toMatchObject({
      step: 0,
      inScale: null,
    });
    expect(row19).toMatchObject({ step: 19, inScale: null });
    expect(noteRect).toMatchObject({ step: 0 });
    expect(node).toMatchObject({
      step: 0,
      colorIndex: null,
      noteName: null,
      keyShape: null,
      inScale: null,
    });
    expect(node19).toMatchObject({
      step: 19,
      stepInPeriod: 0,
      colorIndex: null,
      noteName: null,
      keyShape: null,
      inScale: null,
    });
    expect(node19!.center.y - node!.center.y).toBeCloseTo(
      -19 * createDefaultSession(project).viewport.pitchRowHeight,
      10,
    );
    expect(node!.glow?.level).toBe('active');
    expect(node19!.subGlow).not.toBeNull();
    expect(node19!.previewGlow).not.toBeNull();
    expect(node!.previewSubGlow).not.toBeNull();
    expect(scene.roll.previews[0]).toMatchObject({ step: 19 });
    expect(scene.keyboard.keys).toEqual([]);
    expect(
      scene.tonnetz.nodes.some(
        ({ step, colorIndex, noteName, keyShape, inScale }) =>
          step === 0 &&
          colorIndex === null &&
          noteName === null &&
          keyShape === null &&
          inScale === null,
      ),
    ).toBe(true);
    const backgroundHit = hitTest(scene, 'roll', {
      x: scene.geometry.layout.roll.x + scene.geometry.layout.roll.width - 1,
      y: row!.y,
    });
    expect(backgroundHit).toMatchObject({
      kind: 'roll-background',
      step: 0,
    });
  });

  test('enumerates the primitive unison cycle when generator steps share a gcd', () => {
    const base = createDefaultProject();
    const space: Project['space'] = {
      ...base.space,
      tuning: {
        kind: 'equal-step',
        originHz: base.space.tuning.originHz,
        periodRatio: { numerator: 2, denominator: 1 },
        stepsPerPeriod: 24,
        generatorSteps: [6, 8],
      },
    };
    const project = { ...base, space };
    const scene = sceneWith(
      makeInput(project, {
        tonnetzShape: stretchedResolvedTonnetzShape(0.1),
      }),
    );
    const origin = scene.tonnetz.nodes.find(
      ({ step, pitch }) => step === 0 && pitch.two === 0 && pitch.three === 0,
    );
    const primitiveUnison = scene.tonnetz.nodes.find(
      ({ step, pitch }) => step === 0 && pitch.two === 4 && pitch.three === -3,
    );

    expect(origin).toBeDefined();
    expect(primitiveUnison).toBeDefined();
    expect(primitiveUnison?.center.y).toBeCloseTo(origin?.center.y ?? 0, 10);
  });

  test('divides white key heights evenly within the CDE and FGAB groups', () => {
    const scene = sceneWith(makeInput());
    const semitoneHeight = keyFor(scene, 0).centerRect.height;

    for (const step of [0, 2, 4]) {
      expect(keyFor(scene, step).rect.height).toBeCloseTo(
        (5 / 3) * semitoneHeight,
        10,
      );
    }
    for (const step of [5, 7, 9, 11]) {
      expect(keyFor(scene, step).rect.height).toBeCloseTo(
        (7 / 4) * semitoneHeight,
        10,
      );
    }

    const c = keyFor(scene, 0);
    const d = keyFor(scene, 2);
    const e = keyFor(scene, 4);
    const f = keyFor(scene, 5);
    const g = keyFor(scene, 7);
    const a = keyFor(scene, 9);
    const b = keyFor(scene, 11);
    const nextC = keyFor(scene, 12);
    expect(c.rect.y).toBeCloseTo(d.rect.y + d.rect.height, 10);
    expect(d.rect.y).toBeCloseTo(e.rect.y + e.rect.height, 10);
    expect(e.rect.y).toBeCloseTo(f.rect.y + f.rect.height, 10);
    expect(f.rect.y).toBeCloseTo(g.rect.y + g.rect.height, 10);
    expect(g.rect.y).toBeCloseTo(a.rect.y + a.rect.height, 10);
    expect(a.rect.y).toBeCloseTo(b.rect.y + b.rect.height, 10);
    expect(b.rect.y).toBeCloseTo(nextC.rect.y + nextC.rect.height, 10);

    const whitePoint = {
      x: c.rect.x + c.rect.width * 0.9,
      y: c.rect.y + c.rect.height / 2,
    };
    expect(hitTest(scene, 'keyboard', whitePoint)).toEqual({
      kind: 'key',
      step: 0,
    });
    expect(
      hitTest(scene, 'keyboard', {
        x: c.rect.x + c.rect.width * 0.9,
        y: c.centerY - semitoneHeight * 1.1,
      }),
    ).toEqual({ kind: 'key', step: 0 });
    expect(
      hitTest(scene, 'keyboard', {
        x: c.rect.x + c.rect.width * 0.9,
        y: c.centerY - semitoneHeight * 1.2,
      }),
    ).toEqual({ kind: 'key', step: 2 });

    const black = keyFor(scene, 1);
    expect(black.rect.height).toBe(black.centerRect.height);
    expect(
      hitTest(scene, 'keyboard', {
        x: black.rect.x + black.rect.width * 0.9,
        y: black.centerY,
      }),
    ).toEqual({ kind: 'key', step: 1 });
  });

  test('keeps the endpoint white keys valid when scrolled into view', () => {
    const project = createDefaultProject();
    const session = createDefaultSession(project);
    const referenceScene = sceneWith(makeInput(project));
    const referenceKey = keyFor(referenceScene, 9);
    const rowHeight = referenceKey.centerRect.height;
    const targetY =
      referenceScene.geometry.layout.keyboard.y +
      referenceScene.geometry.layout.keyboard.height / 2;

    const minStep = createDefaultPitchSystem(project.space).editableStepRange!
      .min;
    const maxStep = createDefaultPitchSystem(project.space).editableStepRange!
      .max;
    for (const step of [minStep, maxStep]) {
      const scrollY =
        session.viewport.scrollY +
        referenceKey.centerY +
        (9 - step) * rowHeight -
        targetY;
      const scene = sceneWith(
        makeInput(project, {
          session: {
            ...session,
            viewport: { ...session.viewport, scrollY },
          },
        }),
      );
      const key = keyFor(scene, step);

      expect(Number.isFinite(key.rect.y)).toBe(true);
      expect(Number.isFinite(key.rect.height)).toBe(true);
      expect(key.rect.height).toBeGreaterThan(0);
      expect(key.centerRect.y).toBeGreaterThanOrEqual(key.rect.y);
      expect(key.centerRect.y + key.centerRect.height).toBeLessThanOrEqual(
        key.rect.y + key.rect.height,
      );
      expect(
        scene.keyboard.keys.every(
          ({ step: value }) => value >= minStep && value <= maxStep,
        ),
      ).toBe(true);
    }
  });

  test('scales Tonnetz node radius and spacing with pitch rows', () => {
    const project = createDefaultProject();
    const session = createDefaultSession(project);
    const normal = sceneWith(makeInput(project));
    const halfHeight = sceneWith(
      makeInput(project, {
        session: {
          ...session,
          viewport: {
            ...session.viewport,
            pitchRowHeight: 8,
            scrollY: session.viewport.scrollY / 2,
          },
        },
      }),
    );
    const defaultNode = normal.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 0 && pitch.three === 0,
    );
    const halfNode = halfHeight.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 0 && pitch.three === 0,
    );
    const neighbor = normal.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 5 && pitch.three === -3,
    );
    const halfNeighbor = halfHeight.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 5 && pitch.three === -3,
    );
    expect(defaultNode).toBeDefined();
    expect(halfNode).toBeDefined();
    expect(neighbor).toBeDefined();
    expect(halfNeighbor).toBeDefined();
    expect(halfNode!.radius).toBeCloseTo(defaultNode!.radius / 2, 10);
    const defaultSpacing = Math.hypot(
      neighbor!.center.x - defaultNode!.center.x,
      neighbor!.center.y - defaultNode!.center.y,
    );
    const halfSpacing = Math.hypot(
      halfNeighbor!.center.x - halfNode!.center.x,
      halfNeighbor!.center.y - halfNode!.center.y,
    );
    expect(halfNode!.radius / halfSpacing).toBeCloseTo(
      defaultNode!.radius / defaultSpacing,
      10,
    );
  });

  test('scales Tonnetz rings, strokes, and labels with pitch rows', () => {
    const project = createDefaultProject();
    const session = createDefaultSession(project);
    const sceneAt = (pitchRowHeight: number) =>
      sceneWith(
        makeInput(project, {
          session: {
            ...session,
            viewport: {
              ...session.viewport,
              pitchRowHeight,
              scrollY: session.viewport.scrollY * (pitchRowHeight / 16),
            },
          },
        }),
      );
    const expected = [
      {
        height: 16,
        ringGap: 2,
        ringWidth: 2.8,
        nodeBorderWidth: 1,
        edgeWidth: 1,
        labelFontSize: 13,
      },
      {
        height: 8,
        ringGap: 1,
        ringWidth: 1.4,
        nodeBorderWidth: 0.5,
        edgeWidth: 0.5,
        labelFontSize: 6.5,
      },
      {
        height: 32,
        ringGap: 4,
        ringWidth: 5.6,
        nodeBorderWidth: 2,
        edgeWidth: 2,
        labelFontSize: 26,
      },
    ];

    for (const values of expected) {
      const scene = sceneAt(values.height);
      const node = scene.tonnetz.nodes.find(
        ({ pitch }) => pitch.two === 0 && pitch.three === 0,
      );
      expect(node).toBeDefined();
      expect(
        node!.emphasisRadii.ringRadius -
          scene.tonnetz.metrics.ringWidth / 2 -
          node!.radius,
      ).toBeCloseTo(values.ringGap, 10);
      expect(scene.tonnetz.metrics.ringWidth).toBeCloseTo(values.ringWidth, 10);
      expect(scene.tonnetz.metrics.nodeBorderWidth).toBe(
        values.nodeBorderWidth,
      );
      expect(scene.tonnetz.metrics.edgeWidth).toBe(values.edgeWidth);
      expect(scene.tonnetz.metrics.labelFontSize).toBe(values.labelFontSize);
    }
  });

  test('hides every Tonnetz label below the minimum font size', () => {
    const project = createDefaultProject();
    const session = createDefaultSession(project);
    const sceneAt = (
      pitchRowHeight: number,
      displayChanges: Partial<
        ReturnType<typeof createDefaultAppConfig>['tonnetzDisplay']
      > = {},
    ) =>
      sceneWith(
        makeInput(project, {
          session: {
            ...session,
            viewport: {
              ...session.viewport,
              pitchRowHeight,
              scrollY: session.viewport.scrollY * (pitchRowHeight / 16),
            },
          },
          tonnetzDisplay: {
            ...createDefaultAppConfig().tonnetzDisplay,
            ...displayChanges,
          },
        }),
      );

    const readable = sceneAt(24);
    expect(readable.tonnetz.nodes.length).toBeGreaterThan(0);
    expect(readable.tonnetz.metrics.labelFontSize).toBe(19.5);
    expect(readable.tonnetz.nodes.every(({ label }) => label !== null)).toBe(
      true,
    );

    for (const height of [11, 6]) {
      const small = sceneAt(height);
      expect(small.tonnetz.nodes.length).toBeGreaterThan(0);
      expect(small.tonnetz.nodes.every(({ label }) => label === null)).toBe(
        true,
      );
    }

    const atMinimum = sceneAt(32, {
      labelFontRatio: 13 / 28,
      labelMinFontPx: 26,
    });
    expect(atMinimum.tonnetz.nodes.every(({ label }) => label !== null)).toBe(
      true,
    );
    const belowMinimum = sceneAt(32, {
      labelFontRatio: 13 / 28,
      labelMinFontPx: 26.5,
    });
    expect(
      belowMinimum.tonnetz.nodes.every(({ label }) => label === null),
    ).toBe(true);
  });

  test('lists nodes whose ring reaches the area and keeps the hit area on the circle', () => {
    const project = createDefaultProject();
    const baseInput = makeInput(project, {
      tonnetzDisplay: {
        ...createDefaultAppConfig().tonnetzDisplay,
        ringWidthRatio: 0.25,
      },
    });
    const baseScene = sceneWith(baseInput);
    const baseNode = baseScene.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 0 && pitch.three === 0,
    );
    expect(baseNode).toBeDefined();
    expect(baseNode!.radius).toBe(28);
    expect(baseNode!.emphasisRadii.ringRadius).toBe(33.5);
    expect(baseScene.tonnetz.metrics.ringWidth).toBe(7);
    const ringOuterRadius =
      baseNode!.emphasisRadii.ringRadius +
      baseScene.tonnetz.metrics.ringWidth / 2;
    expect(ringOuterRadius).toBe(37);
    const area = baseScene.geometry.layout.tonnetz;
    const buildWithNodeAboveArea = (distanceAbove: number) => {
      const scrollDelta = baseNode!.center.y - area.y + distanceAbove;
      return sceneWith({
        ...baseInput,
        session: {
          ...baseInput.session,
          viewport: {
            ...baseInput.session.viewport,
            scrollY: baseInput.session.viewport.scrollY + scrollDelta,
          },
        },
      });
    };

    const ringAtOuterEdge = buildWithNodeAboveArea(ringOuterRadius - 0.01);
    const ringNode = ringAtOuterEdge.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 0 && pitch.three === 0,
    );
    expect(ringNode).toBeDefined();
    const hit = hitTest(ringAtOuterEdge, 'tonnetz', {
      x: ringNode!.center.x,
      y: ringAtOuterEdge.geometry.layout.tonnetz.y + 0.5,
    });
    expect(hit).not.toEqual(
      expect.objectContaining({
        kind: 'tonnetz-node',
        pitch: { two: 0, three: 0 },
      }),
    );

    const ringOutside = buildWithNodeAboveArea(ringOuterRadius + 0.01);
    expect(
      ringOutside.tonnetz.nodes.some(
        ({ pitch }) => pitch.two === 0 && pitch.three === 0,
      ),
    ).toBe(false);
  });

  test('uses the supplied pitch system for view geometry', () => {
    const project = createDefaultProject();
    const input = deepFreeze(makeInput(project));
    const geometry = buildViewGeometry(input);
    const scene = buildScene(input);

    expect(geometry.pitchAxis.referenceHz).toBe(input.pitchSystem.originHz);
    expect(geometry.pitchAxis.referenceY).toBeCloseTo(264, 10);
    expect(scene.geometry.pitchAxis).toEqual(geometry.pitchAxis);
  });

  test('glows every visible lattice coordinate of an active absolute pitch', () => {
    const project = createDefaultProject();
    const note = makeNote(project, 'c4', { two: 0, three: 0 });
    const input = makeInput(
      { ...project, notes: [note] },
      {
        tonnetzShape: stretchedResolvedTonnetzShape(0.2),
        displayHead: 120,
      },
    );
    const scene = sceneWith(input);
    const equivalent = scene.tonnetz.nodes.filter(({ step }) => step === 0);

    expect(equivalent.length).toBeGreaterThan(1);
    expect(equivalent.every(({ glow }) => glow?.level === 'active')).toBe(true);
    expect(
      scene.tonnetz.nodes
        .filter(({ step }) => step === 12)
        .every(({ glow }) => glow === null),
    ).toBe(true);

    const remaining = sceneWith({
      ...input,
      project: { ...input.project, notes: [] },
    });
    expect(remaining.tonnetz.nodes.every(({ glow }) => glow === null)).toBe(
      true,
    );
  });

  test('limits visible rows, notes, and lattice nodes to their viewports', () => {
    const project = createDefaultProject();
    const outsideRange = makeNote(project, 'too-high', {
      two: 5000,
      three: -3000,
    });
    const outsideTime = makeNote(project, 'earlier', { two: 0, three: 0 }, 0);
    const outsidePitch = makeNote(
      project,
      'offscreen-pitch',
      { two: 0, three: 0 },
      960,
    );
    const input = makeInput(
      { ...project, notes: [outsideRange, outsideTime, outsidePitch] },
      {
        session: {
          ...createDefaultSession(project),
          viewport: {
            ...createDefaultSession(project).viewport,
            scrollTick: 960 as Tick,
            scrollY: 0,
          },
        },
      },
    );
    const scene = sceneWith(input);

    expect(scene.roll.notes).toEqual([]);
    const range = input.pitchSystem.editableStepRange;
    expect(range).not.toBeNull();
    expect(
      scene.pitchRows.every(
        ({ step }) => range !== null && step >= range.min && step <= range.max,
      ),
    ).toBe(true);
    expect(
      scene.tonnetz.nodes.every(
        ({ step }) => range !== null && step >= range.min && step <= range.max,
      ),
    ).toBe(true);
    expect(
      scene.keyboard.keys.every(
        ({ step }) => range !== null && step >= range.min && step <= range.max,
      ),
    ).toBe(true);

    const unscrolled = sceneWith(makeInput(project));
    const scrolled = sceneWith(
      makeInput(project, {
        session: {
          ...createDefaultSession(project),
          viewport: {
            ...createDefaultSession(project).viewport,
            scrollY: 0,
            tonnetzPanX: 500,
          },
        },
      }),
    );
    expect(scrolled.pitchRows.map(({ step }) => step)).not.toEqual(
      unscrolled.pitchRows.map(({ step }) => step),
    );
    expect(
      scrolled.tonnetz.nodes.map(({ pitch }) => `${pitch.two},${pitch.three}`),
    ).not.toEqual(
      unscrolled.tonnetz.nodes.map(
        ({ pitch }) => `${pitch.two},${pitch.three}`,
      ),
    );
  });

  test('uses visible key and note shapes for hit testing', () => {
    const project = createDefaultProject();
    const first = makeNote(project, 'first', { two: 0, three: 0 });
    const second = makeNote(project, 'second', { two: 0, three: 0 });
    const scene = sceneWith(makeInput({ ...project, notes: [first, second] }));
    const node = scene.tonnetz.nodes.find(
      ({ step, pitch }) => step === 0 && pitch.two === 0 && pitch.three === 0,
    )!;
    const outsideNode = hitTest(scene, 'tonnetz', {
      x: node.center.x + node.radius + 1,
      y: node.center.y,
    });
    expect(outsideNode).toBeNull();

    const blackKey = keyFor(scene, 1);
    const rightSide = hitTest(scene, 'keyboard', {
      x: blackKey.rect.x + blackKey.rect.width + 1,
      y: blackKey.centerY,
    });
    expect(rightSide).toMatchObject({ kind: 'key' });
    if (rightSide?.kind === 'key') expect(rightSide.step).not.toBe(1);

    const noteHit = hitTest(scene, 'roll', {
      x: scene.roll.notes[0]!.rect.x + 1,
      y: scene.roll.notes[0]!.rect.y + 1,
    });
    expect(noteHit).toEqual({
      kind: 'note',
      step: 0,
      id: 'second',
      candidates: ['second', 'first'],
      zone: 'start',
    });
  });

  test('uses edge zones while keeping the center of a short note grabbable', () => {
    const project = createDefaultProject();
    const short = makeNote(project, 'short', { two: 0, three: 0 }, 0, 16);
    const scene = sceneWith(makeInput({ ...project, notes: [short] }));
    const rect = scene.roll.notes[0]!.rect;
    const at = (x: number) =>
      hitTest(scene, 'roll', { x, y: rect.y + rect.height / 2 });

    expect(at(rect.x + rect.width * 0.1)).toMatchObject({ zone: 'start' });
    expect(at(rect.x + rect.width / 2)).toMatchObject({ zone: 'body' });
    expect(at(rect.x + rect.width * 0.9)).toMatchObject({ zone: 'end' });
  });

  test('uses the configured edge width with a one-third cap and can disable the left edge', () => {
    const project = createDefaultProject();
    const longNote = makeNote(
      project,
      'wide-handle',
      { two: 0, three: 0 },
      0,
      960,
    );
    const narrowHandleScene = sceneWith(
      makeInput(
        { ...project, notes: [longNote] },
        {
          noteEditing: {
            ...createDefaultAppConfig().mouse.editing,
            noteEdgeHandlePx: 24,
          },
        },
      ),
    );
    const rect = narrowHandleScene.roll.notes[0]!.rect;
    const at = (scene: ReturnType<typeof buildScene>, x: number) =>
      hitTest(scene, 'roll', { x, y: rect.y + rect.height / 2 });
    expect(narrowHandleScene.geometry.noteEdgeHandlePx).toBe(24);
    expect(at(narrowHandleScene, rect.x + 12)).toMatchObject({ zone: 'start' });

    const cappedScene = sceneWith(
      makeInput(
        {
          ...project,
          notes: [
            makeNote(project, 'short-handle', { two: 0, three: 0 }, 0, 16),
          ],
        },
        {
          noteEditing: {
            ...createDefaultAppConfig().mouse.editing,
            noteEdgeHandlePx: 100,
          },
        },
      ),
    );
    const shortRect = cappedScene.roll.notes[0]!.rect;
    const shortAt = (ratio: number) =>
      hitTest(cappedScene, 'roll', {
        x: shortRect.x + shortRect.width * ratio,
        y: shortRect.y + shortRect.height / 2,
      });
    expect(shortAt(0.2)).toMatchObject({ zone: 'start' });
    expect(shortAt(0.4)).toMatchObject({ zone: 'body' });

    const leftDisabledScene = sceneWith(
      makeInput(
        { ...project, notes: [longNote] },
        {
          noteEditing: {
            ...createDefaultAppConfig().mouse.editing,
            noteEdgeHandlePx: 24,
            resizeLeftEnabled: false,
          },
        },
      ),
    );
    const disabledRect = leftDisabledScene.roll.notes[0]!.rect;
    expect(
      hitTest(leftDisabledScene, 'roll', {
        x: disabledRect.x + 12,
        y: disabledRect.y + disabledRect.height / 2,
      }),
    ).toMatchObject({ zone: 'body' });
    expect(
      hitTest(leftDisabledScene, 'roll', {
        x: disabledRect.x + disabledRect.width - 12,
        y: disabledRect.y + disabledRect.height / 2,
      }),
    ).toMatchObject({ zone: 'end' });
  });

  test('hides moved source notes before calculating active cross-section glow', () => {
    const project = createDefaultProject();
    const active = makeNote(project, 'hidden-source', { two: 0, three: 0 });
    const scene = sceneWith(
      makeInput(
        { ...project, notes: [active] },
        { hiddenNoteIds: [active.id] },
      ),
    );

    expect(scene.roll.notes).toHaveLength(0);
    expect(
      scene.tonnetz.nodes
        .filter(({ step }) => step === 0)
        .every(({ glow }) => glow === null),
    ).toBe(true);
  });

  test('shows an invisible edit target last and omits GM percussion', () => {
    const base = createDefaultProject();
    const selectedTrack = {
      id: 'track-2' as TrackId,
      name: 'Other',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    };
    const drums = {
      id: 'drums' as TrackId,
      name: 'Drums',
      midiChannel: 9,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    };
    const tracks: readonly Track[] = [...base.tracks, selectedTrack, drums];
    const project: Project = {
      ...base,
      tracks,
      notes: [
        makeNote(base, 'left-track', { two: 0, three: 0 }),
        makeNote(
          base,
          'selected-track',
          { two: 38, three: -24 },
          0,
          480,
          selectedTrack.id,
        ),
        makeNote(base, 'drums-note', { two: -18, three: 12 }, 0, 480, drums.id),
      ],
    };
    const input = deepFreeze(
      makeInput(project, {
        session: {
          ...createDefaultSession(project),
          editTrackId: selectedTrack.id,
          trackViews: {
            [base.tracks[0]!.id]: {
              visible: false,
              locked: true,
              muted: false,
              soloed: false,
            },
            [selectedTrack.id]: {
              visible: false,
              locked: true,
              muted: false,
              soloed: false,
            },
          },
        },
        tonnetzShape: stretchedResolvedTonnetzShape(0.2),
      }),
    );
    const scene = buildScene(input);

    expect(scene.roll.notes.map(({ id }) => id)).toEqual(['selected-track']);
    expect(scene.roll.notes[0]?.editable).toBe(true);
    expect(scene.roll.notes[0]?.colorSegments[0]?.style.fill).toEqual(
      selectedTrack.color,
    );
    expect(scene.roll.notes.every(({ id }) => id !== 'drums-note')).toBe(true);
    expect(
      scene.tonnetz.nodes
        .filter(({ step }) => step === 0)
        .every(({ glow }) => glow?.level === 'active'),
    ).toBe(true);
    expect(
      scene.tonnetz.nodes
        .filter(({ step }) => step === 12)
        .every(({ glow }) => glow === null),
    ).toBe(true);
    expect(input.project).toBe(project);
  });

  test('treats locked non-target notes as background until they are unlocked', () => {
    const base = createDefaultProject();
    const other = {
      id: 'other' as TrackId,
      name: 'Other',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    };
    const note = makeNote(
      base,
      'locked-note',
      { two: 0, three: 0 },
      0,
      480,
      other.id,
    );
    const project: Project = {
      ...base,
      tracks: [...base.tracks, other],
      notes: [note],
    };
    const locked = sceneWith(makeInput(project));
    const rect = locked.roll.notes[0]?.rect;
    if (rect === undefined) throw new Error('fixture note is not visible');
    const point = {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    };
    expect(hitTest(locked, 'roll', point)).toMatchObject({
      kind: 'roll-background',
    });

    const unlocked = sceneWith(
      makeInput(project, {
        session: {
          ...createDefaultSession(project),
          trackViews: {
            [other.id]: {
              visible: true,
              locked: false,
              muted: false,
              soloed: false,
            },
          },
        },
      }),
    );
    const unlockedRect = unlocked.roll.notes[0]?.rect;
    if (unlockedRect === undefined)
      throw new Error('fixture note is not visible');
    expect(
      hitTest(unlocked, 'roll', {
        x: unlockedRect.x + unlockedRect.width / 2,
        y: unlockedRect.y + unlockedRect.height / 2,
      }),
    ).toMatchObject({ kind: 'note', id: 'locked-note' });
  });

  test('renders preview, ruler heads, and only grid tiers that fit', () => {
    const project = createDefaultProject();
    const input = makeInput(project, {
      previews: [
        {
          trackId: project.tracks[0]!.id,
          pitch: { two: 0, three: 0 },
          direction: 'forward',
          start: 0 as Tick,
          duration: null,
          velocity: 96 as Note['velocity'],
          sourcePoint: { x: 220, y: 220 },
        },
      ],
      playHead: 960,
      view: {
        ...createDefaultViewConfig(),
        minGridLineSpacingPx: 150,
        minBarLabelSpacingPx: 500,
      },
    });
    const scene = sceneWith(input);

    expect(scene.roll.previews[0]).toMatchObject({
      valid: false,
      rect: { width: 0 },
    });
    expect(scene.roll.previewLabel).toMatchObject({
      lengthLabel: '作成できません',
      endLabel: '作成できません',
    });
    expect(scene.editHead.label).toBe('1.1.0');
    expect(scene.playHeadX).toBeGreaterThan(scene.editHead.x);
    expect(scene.ruler.bars.some(({ label }) => label !== null)).toBe(true);
    expect(scene.roll.gridLines.every(({ kind }) => kind === 'bar')).toBe(true);

    const backward = sceneWith(
      makeInput(project, {
        previews: [
          {
            trackId: project.tracks[0]!.id,
            pitch: { two: 0, three: 0 },
            direction: 'backward',
            start: 240 as Tick,
            duration: 120 as TickDuration,
            velocity: 96 as Note['velocity'],
            sourcePoint: { x: 220, y: 220 },
          },
        ],
      }),
    );
    expect(backward.roll.previews[0]).toMatchObject({
      rect: {
        x: tickToX(backward.geometry.timeAxis, 240 as Tick),
        width: 120 * backward.geometry.timeAxis.pixelsPerTick,
      },
    });
    expect(backward.roll.previewLabel?.endLabel).toBe('開始 1.1.240');
  });

  test('labels the moving edge after a reversed right-edge resize', () => {
    const project = createDefaultProject();
    const target = makeNote(
      project,
      'reversed-edge',
      { two: 0, three: 0 },
      240,
      240,
    );
    const resolved = resolvePitch(project.space, target.pitch);
    if (!resolved.ok || resolved.value.stepFromOrigin === null)
      throw new Error('scene note step fixture is invalid');
    const begun = reduceGesture(
      { status: 'idle' },
      deepFreeze({
        type: 'begin',
        context: {
          kind: 'resize-end',
          timelineMaps: {
            tempoMap: project.tempoMap,
            meterMap: project.meterMap,
            scaleMap: project.scaleMap,
          },
          pointerId: 1,
          startPoint: { x: 0, y: 0 },
          grabbedId: target.id,
          targets: [{ note: target, step: resolved.value.stepFromOrigin }],
          clickSelection: null,
          pixelsPerTick: 1,
          grid: gridMap(project, {
            noteQuarters: 120 / project.ppq,
            kind: 'straight',
            swing: 0,
          }),
          dragThresholdPx: 0,
          headAfterInsert: 'drag-end',
          headAfterEdit: 'position',
          resizeSnap: 'absolute',
          resizeCrossing: 'reverse',
          resizeMinimum: 'individual',
          minDuration: 1 as TickDuration,
        },
      }),
    );
    const moved = reduceGesture(
      begun.state,
      deepFreeze({
        type: 'move',
        pointerId: 1,
        point: { x: -360, y: 0 },
        options: gestureOptions({ snap: true }),
      }),
    );
    const preview = gesturePreviews(moved.state)[0];
    if (preview === undefined)
      throw new Error('resized note preview is missing');
    const scene = sceneWith(
      makeInput(
        { ...project, notes: [target] },
        { previews: [preview], hiddenNoteIds: [target.id] },
      ),
    );

    expect(scene.roll.previewLabel?.endLabel).toBe('開始 1.1.120');
  });

  test('includes edge kinds with their default step intervals', () => {
    const scene = sceneWith(makeInput(createDefaultProject()));
    const expected = new Map([
      [0, 3],
      [1, 4],
      [2, 7],
    ]);

    for (const edge of scene.tonnetz.edges) {
      if (edge.fromStep === null || edge.toStep === null) continue;
      expect(edge.toStep - edge.fromStep).toBe(expected.get(edge.kind));
    }
    expect(new Set(scene.tonnetz.edges.map(({ kind }) => kind))).toEqual(
      new Set([0, 1, 2]),
    );
  });

  test('builds the configured number of edges and scales nodes and labels', () => {
    const project = createDefaultProject();
    const input = makeInput(project);
    const build = createSceneBuilder();
    const noEdges = build(
      deepFreeze({
        ...input,
        tonnetzShape: { ...input.tonnetzShape!, edges: [] },
      }),
    );
    expect(noEdges.tonnetz.edges).toEqual([]);

    const fourEdges = build(
      deepFreeze({
        ...input,
        tonnetzShape: {
          ...input.tonnetzShape!,
          edges: [...input.tonnetzShape!.edges, { two: 2, three: 0 }],
        },
      }),
    );
    expect(new Set(fourEdges.tonnetz.edges.map(({ kind }) => kind))).toEqual(
      new Set([0, 1, 2, 3]),
    );

    const small = build(
      deepFreeze({
        ...input,
        tonnetzDisplay: { ...input.tonnetzDisplay, nodeSize: 0.5 },
      }),
    );
    const large = build(
      deepFreeze({
        ...input,
        tonnetzDisplay: { ...input.tonnetzDisplay, nodeSize: 1 },
      }),
    );
    const smallNode = small.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 0 && pitch.three === 0,
    );
    const largeNode = large.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 0 && pitch.three === 0,
    );
    expect(smallNode).toBeDefined();
    expect(largeNode?.radius).toBeCloseTo(smallNode!.radius * 2, 10);
    expect(large.tonnetz.metrics.labelFontSize).toBeCloseTo(
      small.tonnetz.metrics.labelFontSize * 2,
      10,
    );
  });

  test('sets the node diameter from the nearest lattice interval and scales with zoom', () => {
    const input = deepFreeze(makeInput());
    const geometry = buildViewGeometry(input);
    if (geometry.tonnetz === null)
      throw new Error('default Tonnetz geometry is unavailable');
    const distance = nearestNodeDistance(geometry.tonnetz);
    if (distance === null) throw new Error('nearest node distance is invalid');
    const node = buildScene(input).tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 0 && pitch.three === 0,
    );
    expect(node).toBeDefined();
    expect(node!.radius).toBeCloseTo(
      (input.tonnetzDisplay.nodeSize * distance) / 2,
      10,
    );
    expect(node!.radius).toBeCloseTo(28, 10);

    const zoomed = deepFreeze({
      ...input,
      session: {
        ...input.session,
        viewport: {
          ...input.session.viewport,
          pitchRowHeight: 32,
          scrollY: input.session.viewport.scrollY * 2,
        },
      },
    });
    const zoomedNode = buildScene(zoomed).tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 0 && pitch.three === 0,
    );
    expect(zoomedNode?.radius).toBeCloseTo(node!.radius * 2, 10);
  });

  test('keeps frozen inputs unchanged and marks degenerate Tonnetz geometry', () => {
    const project = createDefaultProject();
    const input = deepFreeze(
      makeInput(project, {
        tonnetzShape: null,
      }),
    );
    const geometry = buildViewGeometry(input);
    const scene = buildScene(input);

    expect(geometry.tonnetz).toBeNull();
    expect(scene.tonnetz.nodes).toEqual([]);
    expect(scene.pitchRows.length).toBeGreaterThan(0);
    expect(scene.keyboard.keys.length).toBeGreaterThan(0);
    expect(Object.isFrozen(input.project)).toBe(true);
    expect(Object.isFrozen(input.session.viewport)).toBe(true);
    expect(Object.isFrozen(input.view)).toBe(true);
  });

  test('keeps pitch rows and keys when the Tonnetz projection is degenerate', () => {
    const project = createDefaultProject();
    const input = deepFreeze(
      makeInput(project, {
        tonnetzShape: {
          ...defaultResolvedTonnetzShape(),
          horizontalForm: { two: 12, three: 19 },
        },
      }),
    );
    const scene = buildScene(input);
    const row = scene.pitchRows.find(({ step }) => step === 0);
    const key = scene.keyboard.keys.find(({ step }) => step === 0);

    expect(scene.geometry.tonnetz).toBeNull();
    expect(scene.tonnetz.nodes).toEqual([]);
    expect(row).toMatchObject({ step: 0 });
    expect(key).toMatchObject({ step: 0 });
  });

  test('builds lane marks, carried values, labels and row-aware ruler hits', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tempoMap: [
        { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
        { at: 1920 as Tick, microsecondsPerQuarter: 666_667 },
      ],
      meterMap: [
        { at: 0 as Tick, numerator: 4, denominator: 4 },
        { at: 1920 as Tick, numerator: 3, denominator: 4 },
      ],
    });
    const scene = sceneWith(makeInput(project));
    const tempoMarks = scene.ruler.lanes.tempo.marks;
    const meterMarks = scene.ruler.lanes.meter.marks;
    const ruler = scene.geometry.layout.ruler;

    expect(tempoMarks.map(({ label }) => label)).toEqual(['♩=120', '♩=90']);
    expect(meterMarks.map(({ label }) => label)).toEqual(['4/4', '3/4']);
    expect(tempoMarks.map(({ x }) => x)).toEqual(meterMarks.map(({ x }) => x));
    expect(scene.ruler.lanes.tempo.carried).toBeNull();
    expect(scene.ruler.lanes.meter.carried).toBeNull();
    expect(scene.ruler.lanes.scale.carried).toMatchObject({
      tick: null,
      label: 'Cメジャー',
    });
    expect(tempoMarks[0]?.labelRect).toMatchObject({
      x: tempoMarks[0]!.x,
      y: scene.geometry.layout.rulerRows.tempo.y,
      height: scene.geometry.layout.rulerRows.tempo.height,
    });
    expect(tempoMarks[0]?.labelRect.width).toBeCloseTo(
      Math.min(
        46.8,
        tempoMarks[1]!.x - tempoMarks[0]!.x,
        ruler.x + ruler.width - tempoMarks[0]!.x,
      ),
      10,
    );
    expect(
      hitTest(scene, 'ruler', {
        x: tempoMarks[1]!.x + 4,
        y: scene.geometry.layout.rulerRows.tempo.y + 5,
      }),
    ).toEqual({ kind: 'timeline-mark', tick: 1920, lane: 'tempo' });
    expect(
      hitTest(scene, 'ruler', {
        x: tempoMarks[1]!.x + 4,
        y: scene.geometry.layout.rulerRows.meter.y + 5,
      }),
    ).toEqual({ kind: 'timeline-mark', tick: 1920, lane: 'meter' });
    expect(
      hitTest(scene, 'ruler', {
        x: tempoMarks[1]!.x + 4,
        y: scene.geometry.layout.rulerRows.scale.y + 5,
      }),
    ).toEqual({
      kind: 'timeline',
      x: tempoMarks[1]!.x + 4,
      row: 'scale',
    });

    const scrolledProject = deepFreeze({
      ...project,
      tempoMap: [
        { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
        { at: 1920 as Tick, microsecondsPerQuarter: 666_667 },
      ],
    });
    const scrolledSession = {
      ...createDefaultSession(scrolledProject),
      viewport: {
        ...createDefaultSession(scrolledProject).viewport,
        scrollTick: 2400 as Tick,
      },
    };
    const scrolled = sceneWith(
      makeInput(scrolledProject, { session: scrolledSession }),
    );
    expect(scrolled.ruler.lanes.tempo.marks).toEqual([]);
    expect(scrolled.ruler.lanes.tempo.carried).toMatchObject({
      tick: 1920,
      label: '♩=90',
    });
    const carriedLabel = scrolled.ruler.lanes.tempo.carried!;
    expect(
      hitTest(scrolled, 'ruler', {
        x: carriedLabel.labelRect.x + 4,
        y: carriedLabel.labelRect.y + 5,
      }),
    ).toEqual({ kind: 'timeline-mark', tick: 1920, lane: 'tempo' });
    const defaultCarried = scrolled.ruler.lanes.scale.carried!;
    expect(
      hitTest(scrolled, 'ruler', {
        x: defaultCarried.labelRect.x + 4,
        y: defaultCarried.labelRect.y + 5,
      }),
    ).toEqual({
      kind: 'timeline',
      x: defaultCarried.labelRect.x + 4,
      row: 'scale',
    });

    const closeProject = deepFreeze({
      ...base,
      tempoMap: [
        { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
        { at: 10 as Tick, microsecondsPerQuarter: 666_667 },
      ],
    });
    const closeSession = {
      ...createDefaultSession(closeProject),
      viewport: {
        ...createDefaultSession(closeProject).viewport,
        pixelsPerTick: 1,
      },
    };
    const closeMarks = sceneWith(
      makeInput(closeProject, { session: closeSession }),
    ).ruler.lanes.tempo.marks;
    expect(closeMarks[0]!.labelRect.x + closeMarks[0]!.labelRect.width).toBe(
      closeMarks[1]!.x,
    );
  });

  test('hits loop endpoints within their configured width only on the bar row', () => {
    const project = createDefaultProject();
    const baseSession = createDefaultSession(project);
    const session = deepFreeze({
      ...baseSession,
      loop: { start: 960 as Tick, end: 2880 as Tick },
      viewport: { ...baseSession.viewport, pixelsPerTick: 0.075 },
    });
    const input = deepFreeze(makeInput(project, { session }));
    const before = structuredClone(input);
    const scene = buildScene(input);
    const loop = scene.ruler.loop;
    if (loop === null) throw new Error('Loop range is missing');
    const y = scene.geometry.layout.rulerRows.bars.y + 5;
    const startX = loop.x;
    const endX = loop.x + loop.width;
    expect(hitTest(scene, 'ruler', { x: startX + 3, y })).toEqual({
      kind: 'loop-edge',
      edge: 'start',
      tick: 960,
    });
    expect(hitTest(scene, 'ruler', { x: endX - 3, y })).toEqual({
      kind: 'loop-edge',
      edge: 'end',
      tick: 2880,
    });
    expect(
      hitTest(scene, 'ruler', {
        x: startX + scene.geometry.loopEdgeHitPx / 2 + 0.01,
        y,
      }),
    ).toMatchObject({ kind: 'timeline', row: 'bars' });
    expect(
      hitTest(scene, 'ruler', {
        x: startX,
        y: scene.geometry.layout.rulerRows.tempo.y + 5,
      })?.kind,
    ).not.toBe('loop-edge');
    expect(input).toEqual(before);

    const closeBase = createDefaultSession(project);
    const closeSession = deepFreeze({
      ...closeBase,
      loop: { start: 0 as Tick, end: 4 as Tick },
      viewport: { ...closeBase.viewport, pixelsPerTick: 1 },
    });
    const closeScene = sceneWith(makeInput(project, { session: closeSession }));
    const closeLoop = closeScene.ruler.loop;
    if (closeLoop === null) throw new Error('Close loop range is missing');
    expect(
      hitTest(closeScene, 'ruler', {
        x: closeLoop.x + closeLoop.width / 2,
        y: closeScene.geometry.layout.rulerRows.bars.y + 5,
      }),
    ).toEqual({ kind: 'loop-edge', edge: 'end', tick: 4 });
  });

  test('builds an unclipped editor target with the edit head label format', () => {
    const project = createDefaultProject();
    const baseSession = createDefaultSession(project);
    const session = deepFreeze({
      ...baseSession,
      editHead: 1920 as Tick,
      viewport: { ...baseSession.viewport, scrollTick: 1920 as Tick },
    });
    const scene = sceneWith(
      makeInput(project, {
        session,
        timelineEditor: { lane: 'tempo', at: 0 as Tick },
      }),
    );
    const target = scene.ruler.editorTarget;
    if (target === null) throw new Error('Timeline editor target is missing');
    expect(target).toEqual({
      lane: 'tempo',
      tick: 0,
      x: tickToX(scene.geometry.timeAxis, 0 as Tick),
      label: '1.1.0',
    });
    expect(target.x).toBeLessThan(scene.geometry.layout.ruler.x);
    expect(scene.editHead.label).toBe('1.3.0');
  });
});
