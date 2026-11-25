import type { Note, Project, Tick } from '../../core/model';
import type { TimelineDefaults } from '../../core/timeline';
import { createActiveNoteIndex, effectiveMeterMap } from '../../core/timeline';
import { nearestNodeDistance, tickToX } from '../../core/geometry';
import {
  sameEditorAreaPreferences,
  scaleAtOrDefault,
  scrollExtents,
  velocityLaneDisplay,
} from '../editor';
import type {
  EditorScene,
  KeyboardKey,
  PitchBand,
  RulerBar,
  SceneGridLine,
  SceneInput,
  SceneNoteRect,
  PitchRow,
  VelocityStem,
  ScenePreview,
  TonnetzEdge,
  TonnetzNode,
  VelocityValueLine,
  ViewGeometry,
} from './types';
import { createSceneStyleResolver } from './style-resolver';
import { getEligibleNotes } from './scene-common';
import type { EligibleNotesInput } from './scene-common';
import { drawingGeometry, intersectRect, makeViewGeometry } from './geometry';
import {
  createItemReuse,
  createPartSharing,
  memoizeInput,
} from './scene-value';
import {
  createNodeDecoration,
  createNoteDecoration,
  makeActiveSceneState,
  makePreviewGlow,
  samePitchBands,
} from './glow';
import {
  tonnetzMetrics,
  buildTonnetzNodes,
  buildTonnetzEdges,
} from './tonnetz';
import { buildPitchRowsAndKeys, buildPitchBands } from './pitch-layout';
import { buildGridLines, buildBaseSceneNotes, buildPreview } from './roll';
import { buildVelocityStems, buildVelocityValueLines } from './velocity';
import {
  buildRulerBars,
  buildRulerEditorTarget,
  buildRulerLanes,
  buildLoop,
} from './ruler';
import { timeLabel } from './labels';

const EMPTY_SCENE_PREVIEWS: readonly ScenePreview[] = Object.freeze([]);
type ActiveNoteIndexInput = Readonly<{ notes: readonly Note[] }>;
type MeterMapInput = Readonly<{
  meterMap: Project['meterMap'];
  defaults: Pick<TimelineDefaults, 'meter'>;
}>;

type VelocityLaneInput = Readonly<{
  lane: ReturnType<typeof buildVelocityStems>;
  valueLines: readonly VelocityValueLine[];
}>;

type SharedVelocityInput = Readonly<{
  content: ReturnType<typeof buildVelocityStems>;
}>;

export function createSceneBuilder(): (input: SceneInput) => EditorScene {
  const stylesFor = memoizeInput(createSceneStyleResolver);
  const meterMapFor = memoizeInput(({ meterMap, defaults }: MeterMapInput) =>
    effectiveMeterMap({ meterMap }, defaults),
  );
  const geometryFor = memoizeInput(makeViewGeometry);
  const contentGeometryFor = memoizeInput(drawingGeometry);
  const eligibleNotesFor = memoizeInput(getEligibleNotes);
  const activeIndexFor = memoizeInput(({ notes }: ActiveNoteIndexInput) =>
    createActiveNoteIndex(notes),
  );
  const staticNodesFor = memoizeInput(buildTonnetzNodes);
  const metricsFor = memoizeInput(tonnetzMetrics);
  const edgesFor = memoizeInput(buildTonnetzEdges);
  const pitchFor = memoizeInput(buildPitchRowsAndKeys);
  const keyboardFor = memoizeInput((keyboard: EditorScene['keyboard']) =>
    Object.freeze(keyboard),
  );
  const baseNotesFor = memoizeInput(buildBaseSceneNotes);
  const velocityFor = memoizeInput(buildVelocityStems);
  const sharedVelocityFor = memoizeInput(({ content }: SharedVelocityInput) => {
    if (content === null) return null;
    const stems = reuseVelocityStems(content.stems);
    return stems === content.stems
      ? content
      : Object.freeze({ ...content, stems });
  });
  const velocityValueLinesFor = memoizeInput(buildVelocityValueLines);
  const velocityLaneFor = memoizeInput(
    ({ lane, valueLines }: VelocityLaneInput): EditorScene['velocity'] =>
      lane === null ? null : Object.freeze({ ...lane, valueLines }),
  );
  const gridLinesFor = memoizeInput(buildGridLines);
  const rulerBarsFor = memoizeInput(buildRulerBars);
  const rulerLanesFor = memoizeInput(buildRulerLanes);
  const loopFor = memoizeInput(buildLoop);
  const tonnetzFor = memoizeInput((tonnetz: EditorScene['tonnetz']) =>
    Object.freeze(tonnetz),
  );
  const rulerFor = memoizeInput((ruler: EditorScene['ruler']) =>
    Object.freeze(ruler),
  );
  const editorTargetFor = memoizeInput(buildRulerEditorTarget);
  const rollFor = memoizeInput((roll: EditorScene['roll']) =>
    Object.freeze(roll),
  );

  const reuseBaseNodes = createItemReuse<TonnetzNode, string>(
    (node) => `${node.pitch.two},${node.pitch.three}`,
  );
  const reuseEdges = createItemReuse<TonnetzEdge, string>(
    (edge) =>
      `${edge.kind}:${edge.fromPitch.two},${edge.fromPitch.three}:${edge.toPitch.two},${edge.toPitch.three}`,
  );
  const reuseKeys = createItemReuse<KeyboardKey, number>((key) => key.step);
  const reusePitchRows = createItemReuse<PitchRow, number>((row) => row.step);
  const reuseBaseNotes = createItemReuse<SceneNoteRect, SceneNoteRect['id']>(
    (note) => note.id,
  );
  const reuseGridLines = createItemReuse<SceneGridLine, string>(
    (line) => `${line.kind}:${line.tick}`,
  );
  const reuseVelocityStems = createItemReuse<VelocityStem, VelocityStem['id']>(
    (stem) => stem.id,
  );
  const reuseBars = createItemReuse<RulerBar, number>((bar) => bar.tick);
  const decorateNodes = createNodeDecoration();
  const decorateNotes = createNoteDecoration();
  const shareContentGeometry = createPartSharing<ViewGeometry>();
  const shareRulerLanes = createPartSharing<EditorScene['ruler']['lanes']>();
  let previousLayoutPreferences: SceneInput['layoutPreferences'] | null = null;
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
    const velocityLane = velocityLaneDisplay(session);
    const meterMap = meterMapFor({
      meterMap: project.meterMap,
      defaults: input.timelineDefaults,
    });
    const styles = stylesFor(input.appearance);
    const displayScale = scaleAtOrDefault(
      project,
      input.displayHead,
      input.timelineDefaults,
    );
    const geometry = geometryFor({
      space: project.space,
      viewport: session.viewport,
      velocityLane,
      view: input.view,
      tonnetzShape: input.tonnetzShape,
      noteEditing: input.noteEditing,
      size: input.size,
      layoutPreferences,
      pitchSystem: input.pitchSystem,
      layoutAnchor: input.layoutAnchor,
    });
    const contentGeometryCandidate = contentGeometryFor({
      space: project.space,
      viewport: session.viewport,
      view: input.view,
      tonnetzShape: input.tonnetzShape,
      noteEditing: input.noteEditing,
      pitchSystem: input.pitchSystem,
      layout: geometry.contentLayout,
      contentOffsets: geometry.contentOffsets,
      velocityValueArea: geometry.velocityValueArea,
    });
    const contentGeometry = shareContentGeometry(contentGeometryCandidate);
    const eligibleNotesInput: EligibleNotesInput = {
      notes: project.notes,
      tracks: project.tracks,
      trackViews: session.trackViews,
      editTrackId: session.editTrackId,
      hiddenNoteIds: input.hiddenNoteIds,
    };
    const eligibleNotes = eligibleNotesFor(eligibleNotesInput);
    const activeNotes = activeIndexFor({ notes: eligibleNotes })(
      input.displayHead,
    );
    const activeIds = new Set(activeNotes.map(({ id }) => id));
    const active = makeActiveSceneState(
      input,
      activeNotes,
      displayScale,
      styles,
    );
    const previewGlow = makePreviewGlow(input, displayScale, styles);

    const nearestDistance =
      contentGeometry.tonnetz === null
        ? null
        : nearestNodeDistance(contentGeometry.tonnetz);
    const nodeSizeBasis =
      nearestDistance === null
        ? 0
        : ((input.tonnetzShape?.nodeSize ?? 0) * nearestDistance) /
          (2 * input.view.tonnetzNodeRadiusRatio);
    const renderedNodeSizeBasis =
      Number.isFinite(nodeSizeBasis) && nodeSizeBasis > 0 ? nodeSizeBasis : 0;
    const metrics = metricsFor({
      pitchRowHeight: renderedNodeSizeBasis,
      edgeWidthRatio: input.view.tonnetzEdgeWidthRatio,
      nodeBorderWidthRatio: input.view.tonnetzNodeBorderWidthRatio,
      ringWidthRatio: input.view.tonnetzRingWidthRatio,
      labelFontRatio: input.view.tonnetzLabelFontRatio,
    });
    const baseNodes = reuseBaseNodes(
      staticNodesFor({
        space: project.space,
        pitchSystem: input.pitchSystem,
        area: contentGeometry.layout.tonnetz,
        transform: contentGeometry.tonnetz,
        pitchRowHeight: renderedNodeSizeBasis,
        nodeRadiusRatio: input.view.tonnetzNodeRadiusRatio,
        ringGapRatio: input.view.tonnetzRingGapRatio,
        labelMinFontPx: input.view.tonnetzLabelMinFontPx,
        spelledLabels: input.layoutPreferences.tonnetzSpelledLabels,
        metrics,
        scale: displayScale,
        styles,
      }),
    );
    const nodes = decorateNodes({
      baseNodes,
      active,
      previewGlow,
    });

    const edges = reuseEdges(
      edgesFor({
        edges: input.tonnetzShape?.edges ?? Object.freeze([]),
        space: project.space,
        transform: contentGeometry.tonnetz,
        nodes: baseNodes,
      }),
    );
    const tonnetz = tonnetzFor({ nodes, edges, metrics });
    const pitch = pitchFor({
      rollArea: contentGeometry.layout.roll,
      keyboardArea: contentGeometry.layout.keyboard,
      pitchAxis: contentGeometry.pitchAxis,
      timeAxis: contentGeometry.timeAxis,
      pitchRowHeight: session.viewport.pitchRowHeight,
      pitchSystem: input.pitchSystem,
      scale: displayScale,
      scaleMap: project.scaleMap,
      timelineDefaults: input.timelineDefaults,
      styles,
    });
    const keys = reuseKeys(pitch.keys);
    const pitchRows = reusePitchRows(pitch.pitchRows);
    const keyboard = keyboardFor({ keys });
    const pitchBandsCandidate = buildPitchBands(
      pitchRows,
      active.glowByStep,
      previewGlow,
    );
    const pitchBands = samePitchBands(previousPitchBands, pitchBandsCandidate)
      ? previousPitchBands
      : pitchBandsCandidate;
    previousPitchBands = pitchBands;

    const builtPreviews = input.previews
      .map((preview) => buildPreview(input, contentGeometry, preview, styles))
      .filter((preview) => preview !== null);
    const previews =
      builtPreviews.length === 0
        ? EMPTY_SCENE_PREVIEWS
        : Object.freeze(builtPreviews.map(({ preview }) => preview));
    const previewLabel =
      builtPreviews.find(({ label }) => label !== null)?.label ?? null;

    const baseNotes = reuseBaseNotes(
      baseNotesFor({
        space: project.space,
        tracks: project.tracks,
        ppq: project.ppq,
        meterMap,
        scaleMap: project.scaleMap,
        selection: session.selection,
        trackViews: session.trackViews,
        editTrackId: session.editTrackId,
        rollArea: contentGeometry.layout.roll,
        pitchAxis: contentGeometry.pitchAxis,
        timeAxis: contentGeometry.timeAxis,
        pitchRowHeight: session.viewport.pitchRowHeight,
        eligibleNotes,
        pitchSystem: input.pitchSystem,
        defaults: input.timelineDefaults,
        textColor: input.appearance.theme.colors.text,
        styles,
      }),
    );
    const notes = decorateNotes({
      baseNotes,
      activeIds,
      displayHead: input.displayHead,
    });

    const marquee =
      input.marquee === null
        ? null
        : intersectRect(input.marquee, geometry.layout.roll);
    const gridLines = reuseGridLines(
      gridLinesFor({
        ppq: project.ppq,
        meterMap,
        gridSpec: session.grid,
        minGridLineSpacingPx: input.view.minGridLineSpacingPx,
        rollArea: contentGeometry.layout.roll,
        timeAxis: contentGeometry.timeAxis,
        defaults: input.timelineDefaults,
      }),
    );
    const roll = rollFor({ gridLines, notes, previews, previewLabel, marquee });

    const sharedVelocityContent = sharedVelocityFor({
      content: velocityFor({
        tracks: project.tracks,
        space: project.space,
        scaleMap: project.scaleMap,
        velocityLane,
        selection: session.selection,
        velocityPreview: input.velocityPreview,
        trackViews: session.trackViews,
        editTrackId: session.editTrackId,
        velocityArea: contentGeometry.layout.velocity,
        valueArea: contentGeometry.velocityValueArea,
        timeAxis: contentGeometry.timeAxis,
        eligibleNotes,
        pitchSystem: input.pitchSystem,
        defaults: input.timelineDefaults,
        styles,
      }),
    });
    const velocity = velocityLaneFor({
      lane: sharedVelocityContent,
      valueLines: velocityValueLinesFor({
        valueArea: contentGeometry.velocityValueArea,
        values: input.view.velocityLaneValueLines,
      }),
    });

    const bars = reuseBars(
      rulerBarsFor({
        ppq: project.ppq,
        meterMap,
        rulerArea: contentGeometry.layout.ruler,
        timeAxis: contentGeometry.timeAxis,
        minBarLabelSpacingPx: input.view.minBarLabelSpacingPx,
        defaults: input.timelineDefaults,
      }),
    );
    const lanesCandidate = rulerLanesFor({
      maps: input.timelineMaps ?? project,
      rulerArea: contentGeometry.layout.ruler,
      rulerRows: contentGeometry.layout.rulerRows,
      timeAxis: contentGeometry.timeAxis,
      defaults: input.timelineDefaults,
      timelineSelection: session.timelineSelection,
      labelFontPx: input.view.rulerLabelFontPx,
      labelPaddingPx: input.view.rulerLabelPaddingPx,
    });
    const lanes = shareRulerLanes(lanesCandidate);
    const loop = loopFor({
      loop: session.loop,
      enabled: session.loopEnabled,
      timeAxis: contentGeometry.timeAxis,
    });
    const editorTarget = editorTargetFor({
      target: input.timelineEditor,
      ppq: project.ppq,
      meterMap: project.meterMap,
      timeAxis: geometry.timeAxis,
      defaultMeter: input.timelineDefaults.meter,
    });
    const ruler = rulerFor({
      bars,
      lanes,
      editorTarget,
      loop,
      labelFontPx: input.view.rulerLabelFontPx,
      labelPaddingPx: input.view.rulerLabelPaddingPx,
    });
    const viewportContext = {
      project,
      timelineDefaults: input.timelineDefaults,
      editHead: session.editHead,
      view: input.view,
      layoutPreferences,
      size: input.size,
      velocityLane,
      pitchSystem: input.pitchSystem,
    } as const;
    const extents = scrollExtents(session.viewport, viewportContext);
    return Object.freeze({
      geometry,
      tonnetz,
      keyboard,
      pitchRows,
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
