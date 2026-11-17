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
import { pitchToMidi } from '../core/pitch';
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

  function viewportContext() {
    return {
      project: state.editor.project,
      timelineDefaults: initial.timelineDefaults,
      editHead: state.editor.session.editHead,
      view: context.viewConfig(),
      layoutPreferences: context.layoutPreferences(),
      size: state.size,
      velocityLane: velocityLaneDisplay(state.editor.session),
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
    const visiblePitchTrackIds = new Set(
      project.tracks
        .filter(
          (track) => !isPercussionTrack(track) && isTrackShown(session, track),
        )
        .map(({ id }) => id),
    );
    let minMidi = Number.POSITIVE_INFINITY;
    let maxMidi = Number.NEGATIVE_INFINITY;
    for (const note of project.notes) {
      if (!visiblePitchTrackIds.has(note.trackId)) continue;
      const result = pitchToMidi(
        project.space,
        note.pitch,
        initial.midiReference,
      );
      if (!result.ok) continue;
      minMidi = Math.min(minMidi, result.value);
      maxMidi = Math.max(maxMidi, result.value);
    }
    return Number.isFinite(minMidi)
      ? Object.freeze({ min: minMidi, max: maxMidi })
      : null;
  }

  function centeredScrollY(
    project: Project,
    trackViews: Readonly<Record<TrackId, TrackView>>,
  ): number {
    const range = pitchRangeOfVisibleTracks(project, {
      ...state.editor.session,
      trackViews,
    });
    const pitchCenter =
      range === null ? initial.midiReference.note : (range.min + range.max) / 2;
    const rowHeight = state.editor.session.viewport.pitchRowHeight;
    const pitchHeight = editorAreaLayout(
      initial.view,
      context.layoutPreferences(),
      state.size,
      velocityLaneDisplay(state.editor.session),
    ).roll.height;
    return pitchScrollForCenter(pitchCenter, rowHeight, pitchHeight);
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
