import type { MidiNote, Note, NoteId, Project, Tick } from '../../core/model';
import type { TimelineDefaults } from '../../core/timeline';
import {
  activeNotesAt,
  createActiveNoteIndex,
  effectiveMeterMap,
} from '../../core/timeline';
import { tickToX } from '../../core/geometry';
import type { Rect } from '../../core/geometry';
import {
  sameEditorAreaPreferences,
  scrollExtents,
  velocityLaneDisplay,
} from '../editor';
import type { AreaDisplay, EditorSession, TimelineLane } from '../editor';
import type { TimelineMaps } from '../editor';
import type { ResolvedAppearance, ViewConfig } from '../config';
import type {
  EditorScene,
  PitchBand,
  KeyboardKey,
  RulerBar,
  RulerLaneScene,
  SceneGlow,
  SceneTint,
  SceneGridLine,
  SceneInput,
  SceneNoteEditing,
  SceneNoteRect,
  ScenePreview,
  ScenePreviewLabel,
  TonnetzEdge,
  TonnetzMetrics,
  TonnetzNode,
  VelocityValueLine,
  ViewGeometry,
} from './types';
import { createSceneStyleResolver } from './style-resolver';
import type { SceneStyleResolver } from './style-resolver';
import {
  pitchClass,
  getEligibleNotes,
  scaleClassLookup,
  scaleAtOrDefault,
} from './scene-common';
import { intersectRect, makeViewGeometry } from './geometry';
import { makeActiveSceneState, makePreviewGlow } from './glow';
import {
  tonnetzMetrics,
  buildTonnetzNodes,
  buildTonnetzEdges,
} from './tonnetz';
import { buildPitchRowsAndKeys, buildPitchBands } from './pitch-layout';
import { buildGridLines, buildBaseSceneNotes, buildPreview } from './roll';
import { buildVelocityStems, buildVelocityValueLines } from './velocity';
import { buildRulerBars, buildRulerLanes, buildLoop } from './ruler';
import { timeLabel } from './labels';

function memoizeLast<Args extends readonly unknown[], Value>(
  compute: (...args: Args) => Value,
): (...args: Args) => Value {
  let previousArgs: Args | null = null;
  let previousValue: Value;
  return (...args) => {
    if (
      previousArgs !== null &&
      args.length === previousArgs.length &&
      args.every((argument, index) => Object.is(argument, previousArgs![index]))
    ) {
      return previousValue;
    }
    const value = compute(...args);
    previousArgs = args;
    previousValue = value;
    return previousValue;
  };
}

const EMPTY_SCENE_PREVIEWS: readonly ScenePreview[] = Object.freeze([]);
const EMPTY_SCENE_GLOWS: ReadonlyMap<MidiNote, SceneGlow> = new Map();
const EMPTY_PITCH_CLASS_GLOWS: ReadonlyMap<number, SceneGlow> = new Map();
const EMPTY_PREVIEW_GLOW = Object.freeze({
  byMidi: new Map<MidiNote, SceneTint>(),
  byPitchClass: new Map<number, SceneTint>(),
});

function sameGlow(left: SceneGlow | null, right: SceneGlow | null): boolean {
  return (
    left === right ||
    (left !== null &&
      right !== null &&
      left.level === right.level &&
      left.style === right.style)
  );
}

function sameTint(left: SceneTint | null, right: SceneTint | null): boolean {
  return (
    left === right ||
    (left !== null && right !== null && left.style === right.style)
  );
}

function samePitchBands(
  left: readonly PitchBand[],
  right: readonly PitchBand[],
): boolean {
  return (
    left.length === right.length &&
    left.every((band, index) => {
      const candidate = right[index];
      return (
        candidate !== undefined &&
        band.midi === candidate.midi &&
        band.y === candidate.y &&
        band.height === candidate.height &&
        sameGlow(band.glow, candidate.glow) &&
        sameTint(band.previewGlow, candidate.previewGlow)
      );
    })
  );
}

export function createSceneBuilder(): (input: SceneInput) => EditorScene {
  const stylesFor = memoizeLast(createSceneStyleResolver);
  const meterMapFor = memoizeLast(effectiveMeterMap);
  const pitchClassesForScale = scaleClassLookup();
  let previousLayoutPreferences: SceneInput['layoutPreferences'] | null = null;
  const geometryFor = memoizeLast(
    (
      space: Project['space'],
      viewport: EditorSession['viewport'],
      velocityLane: AreaDisplay,
      view: ViewConfig,
      noteEditing: SceneNoteEditing,
      size: SceneInput['size'],
      layoutPreferences: SceneInput['layoutPreferences'],
      midiReference: SceneInput['midiReference'],
    ) =>
      makeViewGeometry(
        space,
        viewport,
        velocityLane,
        view,
        noteEditing,
        size,
        layoutPreferences,
        midiReference,
      ),
  );
  const eligibleNotesFor = memoizeLast(
    (
      notes: Project['notes'],
      tracks: Project['tracks'],
      trackViews: EditorSession['trackViews'],
      editTrackId: EditorSession['editTrackId'],
      hiddenNoteIds: readonly NoteId[],
    ) =>
      getEligibleNotes(notes, tracks, trackViews, editTrackId, hiddenNoteIds),
  );
  const activeIndexFor = memoizeLast((notes: readonly Note[]) =>
    createActiveNoteIndex(notes),
  );
  const staticNodesFor = memoizeLast(
    (
      space: Project['space'],
      geometry: ViewGeometry,
      pitchRowHeight: number,
      view: ViewConfig,
      midiReference: SceneInput['midiReference'],
      scalePitchClasses: ReadonlySet<number>,
      styles: SceneStyleResolver,
    ) =>
      buildTonnetzNodes(
        space,
        geometry,
        pitchRowHeight,
        view,
        midiReference,
        EMPTY_SCENE_GLOWS,
        EMPTY_PITCH_CLASS_GLOWS,
        EMPTY_PREVIEW_GLOW,
        scalePitchClasses,
        styles,
      ),
  );
  const metricsFor = memoizeLast(tonnetzMetrics);
  const edgesFor = memoizeLast(
    (
      space: Project['space'],
      transform: ViewGeometry['tonnetz'],
      nodes: readonly TonnetzNode[],
      midiReference: SceneInput['midiReference'],
    ) => buildTonnetzEdges(space, transform, nodes, midiReference),
  );
  const pitchFor = memoizeLast(
    (
      geometry: ViewGeometry,
      pitchRowHeight: number,
      midiReference: SceneInput['midiReference'],
      scalePitchClasses: ReadonlySet<number>,
      scaleMap: Project['scaleMap'],
      timelineDefaults: TimelineDefaults,
      scaleLookup: typeof pitchClassesForScale,
      styles: SceneStyleResolver,
    ) =>
      buildPitchRowsAndKeys(
        geometry,
        pitchRowHeight,
        midiReference,
        scalePitchClasses,
        scaleMap,
        timelineDefaults,
        scaleLookup,
        styles,
      ),
  );
  const keyboardFor = memoizeLast((keys: readonly KeyboardKey[]) =>
    Object.freeze({ keys }),
  );
  const baseNotesFor = memoizeLast(
    (
      project: Project,
      selection: EditorSession['selection'],
      trackViews: EditorSession['trackViews'],
      editTrackId: EditorSession['editTrackId'],
      geometry: ViewGeometry,
      pitchRowHeight: number,
      eligibleNotes: readonly Note[],
      midiReference: SceneInput['midiReference'],
      timelineDefaults: TimelineDefaults,
      appearance: ResolvedAppearance,
      styles: SceneStyleResolver,
      scaleLookup: typeof pitchClassesForScale,
    ) =>
      buildBaseSceneNotes(
        project,
        selection,
        trackViews,
        editTrackId,
        geometry,
        pitchRowHeight,
        eligibleNotes,
        midiReference,
        timelineDefaults,
        appearance,
        scaleLookup,
        styles,
      ),
  );
  const velocityFor = memoizeLast(
    (
      project: Project,
      velocityLane: AreaDisplay,
      selection: EditorSession['selection'],
      velocityPreview: SceneInput['velocityPreview'],
      trackViews: EditorSession['trackViews'],
      editTrackId: EditorSession['editTrackId'],
      geometry: ViewGeometry,
      eligibleNotes: readonly Note[],
      midiReference: SceneInput['midiReference'],
      timelineDefaults: TimelineDefaults,
      appearance: ResolvedAppearance,
      styles: SceneStyleResolver,
      scaleLookup: typeof pitchClassesForScale,
    ) =>
      buildVelocityStems(
        project,
        velocityLane,
        selection,
        velocityPreview,
        trackViews,
        editTrackId,
        geometry,
        eligibleNotes,
        midiReference,
        timelineDefaults,
        appearance,
        scaleLookup,
        styles,
      ),
  );
  const velocityValueLinesFor = memoizeLast(buildVelocityValueLines);
  const velocityLaneFor = memoizeLast(
    (
      lane: ReturnType<typeof velocityFor>,
      valueLines: readonly VelocityValueLine[],
    ): EditorScene['velocity'] =>
      lane === null ? null : Object.freeze({ ...lane, valueLines }),
  );
  const gridLinesFor = memoizeLast(
    (
      project: Project,
      grid: EditorSession['grid'],
      view: ViewConfig,
      geometry: ViewGeometry,
      timelineDefaults: TimelineDefaults,
      meterMap: Project['meterMap'],
    ) =>
      buildGridLines(project, grid, view, geometry, timelineDefaults, meterMap),
  );
  const rulerBarsFor = memoizeLast(
    (
      project: Project,
      view: ViewConfig,
      geometry: ViewGeometry,
      timelineDefaults: TimelineDefaults,
      meterMap: Project['meterMap'],
    ) => buildRulerBars(project, view, geometry, timelineDefaults, meterMap),
  );
  const rulerLanesFor = memoizeLast(
    (
      maps: TimelineMaps,
      geometry: ViewGeometry,
      defaults: TimelineDefaults,
      view: ViewConfig,
      timelineSelection: EditorSession['timelineSelection'],
    ) => buildRulerLanes(maps, geometry, defaults, view, timelineSelection),
  );
  const loopFor = memoizeLast(buildLoop);
  const tonnetzFor = memoizeLast(
    (
      nodes: readonly TonnetzNode[],
      edges: readonly TonnetzEdge[],
      metrics: TonnetzMetrics,
    ) => Object.freeze({ nodes, edges, metrics }),
  );
  const rulerFor = memoizeLast(
    (
      bars: readonly RulerBar[],
      lanes: Readonly<Record<TimelineLane, RulerLaneScene>>,
      editorTarget: EditorScene['ruler']['editorTarget'],
      loop: ReturnType<typeof buildLoop>,
      labelFontPx: number,
      labelPaddingPx: number,
    ) =>
      Object.freeze({
        bars,
        lanes,
        editorTarget,
        loop,
        labelFontPx,
        labelPaddingPx,
      }),
  );
  const editorTargetFor = memoizeLast(
    (
      target: SceneInput['timelineEditor'],
      project: Project,
      geometry: ViewGeometry,
      defaults: TimelineDefaults,
    ): EditorScene['ruler']['editorTarget'] =>
      target === null
        ? null
        : Object.freeze({
            lane: target.lane,
            tick: target.at,
            x: tickToX(geometry.timeAxis, target.at),
            label: timeLabel(project, target.at, defaults),
          }),
  );
  const rollFor = memoizeLast(
    (
      gridLines: readonly SceneGridLine[],
      notes: readonly SceneNoteRect[],
      previews: readonly ScenePreview[],
      previewLabel: ScenePreviewLabel | null,
      marquee: Rect | null,
    ) => Object.freeze({ gridLines, notes, previews, previewLabel, marquee }),
  );

  let markedNotesFrom: readonly SceneNoteRect[] | null = null;
  let markedNotes: readonly SceneNoteRect[] = Object.freeze([]);
  let markedNodesFrom: readonly TonnetzNode[] | null = null;
  let markedNodes: readonly TonnetzNode[] = Object.freeze([]);
  let previousPitchBands: readonly PitchBand[] = Object.freeze([]);

  return (input) => {
    const { project, session } = input;
    const layoutPreferences =
      previousLayoutPreferences !== null &&
      sameEditorAreaPreferences(
        previousLayoutPreferences,
        input.layoutPreferences,
      )
        ? previousLayoutPreferences
        : input.layoutPreferences;
    previousLayoutPreferences = layoutPreferences;
    const meterMap = meterMapFor(project, input.timelineDefaults);
    const styles = stylesFor(input.appearance);
    const displayScale = scaleAtOrDefault(
      project,
      input.displayHead,
      input.timelineDefaults,
    );
    const displayPitchClasses = pitchClassesForScale(displayScale);
    const geometry = geometryFor(
      project.space,
      session.viewport,
      velocityLaneDisplay(session),
      input.view,
      input.noteEditing,
      input.size,
      layoutPreferences,
      input.midiReference,
    );
    const eligibleNotes = eligibleNotesFor(
      project.notes,
      project.tracks,
      session.trackViews,
      session.editTrackId,
      input.hiddenNoteIds,
    );
    const activeNotes =
      input.playHead === null
        ? activeNotesAt({ ...project, notes: eligibleNotes }, input.displayHead)
        : activeIndexFor(eligibleNotes)(input.displayHead);
    const activeIds = new Set(activeNotes.map(({ id }) => id));
    const active = makeActiveSceneState(
      input,
      activeNotes,
      displayPitchClasses,
      styles,
    );
    const previewGlow = makePreviewGlow(input, displayPitchClasses, styles);

    const baseNodes = staticNodesFor(
      project.space,
      geometry,
      session.viewport.pitchRowHeight,
      input.view,
      input.midiReference,
      displayPitchClasses,
      styles,
    );
    const nodesCandidate = baseNodes.map((node, index) => {
      const previous =
        markedNodesFrom === baseNodes ? (markedNodes[index] ?? node) : node;
      const glow = active.glowByMidi.get(node.midi) ?? null;
      const previewTint = previewGlow.byMidi.get(node.midi) ?? null;
      const pitchClassGlow = active.glowByPitchClass.get(pitchClass(node.midi));
      const subGlow =
        pitchClassGlow === undefined
          ? null
          : Object.freeze({ style: pitchClassGlow.style });
      const previewSubGlow =
        previewGlow.byPitchClass.get(pitchClass(node.midi)) ?? null;
      if (
        sameGlow(previous.glow, glow) &&
        sameTint(previous.previewGlow, previewTint) &&
        sameTint(previous.subGlow, subGlow) &&
        sameTint(previous.previewSubGlow, previewSubGlow)
      ) {
        return previous;
      }
      return Object.freeze({
        ...previous,
        glow,
        previewGlow: previewTint,
        subGlow,
        previewSubGlow,
      });
    });
    const nodesChanged =
      markedNodesFrom !== baseNodes ||
      nodesCandidate.some((node, index) => node !== markedNodes[index]);
    const nodes = nodesChanged ? Object.freeze(nodesCandidate) : markedNodes;
    markedNodesFrom = baseNodes;
    markedNodes = nodes;

    const edges = edgesFor(
      project.space,
      geometry.tonnetz,
      baseNodes,
      input.midiReference,
    );
    const tonnetz = tonnetzFor(
      nodes,
      edges,
      metricsFor(session.viewport.pitchRowHeight, input.view),
    );
    const pitch = pitchFor(
      geometry,
      session.viewport.pitchRowHeight,
      input.midiReference,
      displayPitchClasses,
      project.scaleMap,
      input.timelineDefaults,
      pitchClassesForScale,
      styles,
    );
    const keyboard = keyboardFor(pitch.keys);
    const pitchBandsCandidate = buildPitchBands(
      pitch.pitchRows,
      active.glowByMidi,
      previewGlow,
    );
    const pitchBands = samePitchBands(previousPitchBands, pitchBandsCandidate)
      ? previousPitchBands
      : pitchBandsCandidate;
    previousPitchBands = pitchBands;

    const builtPreviews = input.previews
      .map((preview) =>
        buildPreview(input, geometry, preview, pitchClassesForScale, styles),
      )
      .filter((preview) => preview !== null);
    const previews =
      builtPreviews.length === 0
        ? EMPTY_SCENE_PREVIEWS
        : Object.freeze(builtPreviews.map(({ preview }) => preview));
    const previewLabel =
      builtPreviews.find(({ label }) => label !== null)?.label ?? null;

    const baseNotes = baseNotesFor(
      project,
      session.selection,
      session.trackViews,
      session.editTrackId,
      geometry,
      session.viewport.pitchRowHeight,
      eligibleNotes,
      input.midiReference,
      input.timelineDefaults,
      input.appearance,
      styles,
      pitchClassesForScale,
    );
    const notesCandidate = baseNotes.map((note, index) => {
      const previous =
        markedNotesFrom === baseNotes ? (markedNotes[index] ?? note) : note;
      const activeNote = activeIds.has(note.id);
      const displaySegment = note.colorSegments.find(
        ({ from, to }) => from <= input.displayHead && input.displayHead < to,
      );
      const outline = activeNote
        ? (displaySegment?.style.outline ??
          note.colorSegments[0]?.style.outline ??
          note.outline)
        : (note.colorSegments[0]?.style.outline ?? note.outline);
      return previous.active === activeNote && previous.outline === outline
        ? previous
        : Object.freeze({ ...previous, active: activeNote, outline });
    });
    const notesChanged =
      markedNotesFrom !== baseNotes ||
      notesCandidate.some((note, index) => note !== markedNotes[index]);
    const notes = notesChanged ? Object.freeze(notesCandidate) : markedNotes;
    markedNotesFrom = baseNotes;
    markedNotes = notes;

    const marquee =
      input.marquee === null
        ? null
        : intersectRect(input.marquee, geometry.layout.roll);
    const roll = rollFor(
      gridLinesFor(
        project,
        session.grid,
        input.view,
        geometry,
        input.timelineDefaults,
        meterMap,
      ),
      notes,
      previews,
      previewLabel,
      marquee,
    );
    const velocity = velocityLaneFor(
      velocityFor(
        project,
        velocityLaneDisplay(session),
        session.selection,
        input.velocityPreview,
        session.trackViews,
        session.editTrackId,
        geometry,
        eligibleNotes,
        input.midiReference,
        input.timelineDefaults,
        input.appearance,
        styles,
        pitchClassesForScale,
      ),
      velocityValueLinesFor(
        geometry.velocityValueArea,
        input.view.velocityLaneValueLines,
      ),
    );
    const bars = rulerBarsFor(
      project,
      input.view,
      geometry,
      input.timelineDefaults,
      meterMap,
    );
    const lanes = rulerLanesFor(
      input.timelineMaps ?? project,
      geometry,
      input.timelineDefaults,
      input.view,
      session.timelineSelection,
    );
    const loop = loopFor(session.loop, session.loopEnabled, geometry);
    const editorTarget = editorTargetFor(
      input.timelineEditor,
      project,
      geometry,
      input.timelineDefaults,
    );
    const ruler = rulerFor(
      bars,
      lanes,
      editorTarget,
      loop,
      input.view.rulerLabelFontPx,
      input.view.rulerLabelPaddingPx,
    );
    const viewportContext = {
      project,
      timelineDefaults: input.timelineDefaults,
      editHead: session.editHead,
      view: input.view,
      layoutPreferences,
      size: input.size,
      velocityLane: velocityLaneDisplay(session),
    } as const;
    const extents = scrollExtents(session.viewport, viewportContext);
    return Object.freeze({
      geometry,
      tonnetz,
      keyboard,
      pitchRows: pitch.pitchRows,
      pitchBands,
      roll,
      velocity,
      ruler,
      scroll: extents.ok
        ? Object.freeze({
            ...extents.value,
            timeBar: geometry.layout.timeScrollbar,
            pitchBar: geometry.layout.pitchScrollbar,
          })
        : null,
      editHead: Object.freeze({
        x: tickToX(geometry.timeAxis, session.editHead),
        label: timeLabel(project, session.editHead, input.timelineDefaults),
      }),
      playHeadX:
        input.playHead === null
          ? null
          : tickToX(geometry.timeAxis, input.playHead as Tick),
    });
  };
}

export function buildScene(input: SceneInput): EditorScene {
  return createSceneBuilder()(input);
}
