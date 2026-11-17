import {
  clampViewport,
  editorAreaLayout,
  fitViewportToSong,
  isTrackShown,
  panTonnetz,
  pitchScrollForCenter,
  scrollPitch,
  scrollTime,
  scrollToRatio,
  velocityLaneDisplay,
  zoomPitch,
  zoomTime,
} from '../application/editor';
import type { EditorSession, TrackView } from '../application/editor';
import type { EditorIntent } from '../application/interaction';
import type { SceneSize } from '../application/scene';
import { isPercussionTrack } from '../core/model';
import type { Project, TrackId } from '../core/model';
import { buildPitchSystem, resolvePitch } from '../core/pitch';
import type { PitchSystem } from '../core/pitch';
import type { EditorRuntimeContext } from './context';

type ViewportDependencies = Readonly<{
  context: EditorRuntimeContext;
  isGestureActive(): boolean;
}>;

export function sameSize(left: SceneSize, right: SceneSize): boolean {
  return left.width === right.width && left.height === right.height;
}

export function createViewportCommands(dependencies: ViewportDependencies) {
  const { context } = dependencies;
  const { initial, state } = context;

  function pitchSystemFor(project: Project): PitchSystem {
    if (project === state.editor.project) return context.pitchSystem();
    const result = buildPitchSystem(
      project.space,
      initial.pitchSystemDefinition,
    );
    if (!result.ok) {
      throw new Error(
        `音高の体系を構築できません (${result.error.code}): ${result.error.message}`,
      );
    }
    return result.value;
  }

  function viewportContext(
    project: Project = state.editor.project,
    session: EditorSession = state.editor.session,
  ) {
    return {
      project,
      timelineDefaults: initial.timelineDefaults,
      editHead: session.editHead,
      view: context.viewConfig(),
      layoutPreferences: context.layoutPreferences(),
      size: state.size,
      velocityLane: velocityLaneDisplay(session),
      pitchSystem: pitchSystemFor(project),
    } as const;
  }

  function applyViewportResult(result: ReturnType<typeof clampViewport>): void {
    if (result.ok) context.updateSession({ viewport: result.value });
    else context.addNotice(result.error.message);
  }

  function clampToArea(): void {
    applyViewportResult(
      clampViewport(state.editor.session.viewport, viewportContext()),
    );
  }

  function setVelocityLane(
    patch: Partial<
      Pick<EditorSession, 'velocityLaneVisible' | 'velocityLaneMinimized'>
    >,
  ): void {
    const session = state.editor.session;
    if (
      ((patch.velocityLaneVisible === undefined ||
        patch.velocityLaneVisible === session.velocityLaneVisible) &&
        (patch.velocityLaneMinimized === undefined ||
          patch.velocityLaneMinimized === session.velocityLaneMinimized)) ||
      dependencies.isGestureActive()
    )
      return;
    const candidate = { ...session, ...patch };
    const viewport = clampViewport(state.editor.session.viewport, {
      ...viewportContext(),
      velocityLane: velocityLaneDisplay(candidate),
    });
    if (!viewport.ok) {
      context.addNotice(viewport.error.message);
      return;
    }
    context.updateSession({ ...patch, viewport: viewport.value });
  }

  function pitchRangeOfVisibleTracks(
    project: Project,
    session: EditorSession,
  ): Readonly<{ min: number; max: number }> | null {
    const editableStepRange = pitchSystemFor(project).editableStepRange;
    if (editableStepRange === null) return null;
    const visiblePitchTrackIds = new Set(
      project.tracks
        .filter(
          (track) => !isPercussionTrack(track) && isTrackShown(session, track),
        )
        .map(({ id }) => id),
    );
    let minStep = Number.POSITIVE_INFINITY;
    let maxStep = Number.NEGATIVE_INFINITY;
    for (const note of project.notes) {
      if (!visiblePitchTrackIds.has(note.trackId)) continue;
      const result = resolvePitch(project.space, note.pitch);
      if (!result.ok || result.value.stepFromOrigin === null) continue;
      if (
        result.value.stepFromOrigin < editableStepRange.min ||
        result.value.stepFromOrigin > editableStepRange.max
      )
        continue;
      minStep = Math.min(minStep, result.value.stepFromOrigin);
      maxStep = Math.max(maxStep, result.value.stepFromOrigin);
    }
    return Number.isFinite(minStep)
      ? Object.freeze({ min: minStep, max: maxStep })
      : null;
  }

  function centeredScrollY(
    project: Project,
    trackViews: Readonly<Record<TrackId, TrackView>>,
  ): number {
    const pitchSystem = pitchSystemFor(project);
    const editableStepRange = pitchSystem.editableStepRange;
    if (
      editableStepRange === null ||
      pitchSystem.stepsPerPeriod === null ||
      pitchSystem.log2HzPerStep === null
    )
      return state.editor.session.viewport.scrollY;
    const range = pitchRangeOfVisibleTracks(project, {
      ...state.editor.session,
      trackViews,
    });
    const referenceStep =
      (Math.log2(pitchSystem.definition.nameReference.frequencyHz) -
        Math.log2(pitchSystem.originHz)) /
      pitchSystem.log2HzPerStep;
    if (!Number.isFinite(referenceStep))
      return state.editor.session.viewport.scrollY;
    const pitchCenter =
      range === null ? referenceStep : (range.min + range.max) / 2;
    const rowHeight = state.editor.session.viewport.pitchRowHeight;
    const pitchHeight = editorAreaLayout(
      initial.view,
      context.layoutPreferences(),
      state.size,
      velocityLaneDisplay(state.editor.session),
    ).roll.height;
    return pitchScrollForCenter(
      pitchCenter,
      editableStepRange,
      rowHeight,
      pitchHeight,
    );
  }

  function fitSong(): void {
    if (dependencies.isGestureActive()) return;
    applyViewportResult(
      fitViewportToSong(
        state.editor.session.viewport,
        viewportContext(),
        pitchRangeOfVisibleTracks(state.editor.project, state.editor.session),
      ),
    );
  }

  function handleIntent(intent: EditorIntent): boolean {
    switch (intent.type) {
      case 'set-velocity-lane-visible':
        setVelocityLane({ velocityLaneVisible: intent.value });
        return true;
      case 'set-velocity-lane-minimized':
        setVelocityLane({ velocityLaneMinimized: intent.value });
        return true;
      case 'zoom-time':
        if (dependencies.isGestureActive()) return true;
        applyViewportResult(
          zoomTime(
            state.editor.session.viewport,
            viewportContext(),
            intent.factor,
            intent.anchorX,
          ),
        );
        return true;
      case 'zoom-pitch':
        if (dependencies.isGestureActive()) return true;
        applyViewportResult(
          zoomPitch(
            state.editor.session.viewport,
            viewportContext(),
            intent.factor,
            intent.anchorY,
          ),
        );
        return true;
      case 'scroll-pitch':
        if (dependencies.isGestureActive()) return true;
        applyViewportResult(
          scrollPitch(
            state.editor.session.viewport,
            viewportContext(),
            intent.deltaY,
          ),
        );
        return true;
      case 'scroll-time':
        if (dependencies.isGestureActive()) return true;
        applyViewportResult(
          scrollTime(
            state.editor.session.viewport,
            viewportContext(),
            intent.deltaX,
          ),
        );
        return true;
      case 'scroll-to':
        if (dependencies.isGestureActive()) return true;
        applyViewportResult(
          scrollToRatio(
            state.editor.session.viewport,
            viewportContext(),
            intent.axis,
            intent.ratio,
          ),
        );
        return true;
      case 'pan-tonnetz':
        if (dependencies.isGestureActive()) return true;
        applyViewportResult(
          panTonnetz(state.editor.session.viewport, intent.deltaX),
        );
        return true;
      case 'resize':
        if (sameSize(state.size, intent.size)) return true;
        state.size = Object.freeze({ ...intent.size });
        clampToArea();
        return true;
      default:
        return false;
    }
  }

  return Object.freeze({
    viewportContext,
    applyViewportResult,
    clampToArea,
    centeredScrollY,
    fitSong,
    handleIntent,
  });
}
