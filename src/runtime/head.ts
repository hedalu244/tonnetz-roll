import { clampViewport, pageViewportToHead } from '../application/editor';
import { reduceHeadScrub } from '../application/interaction';
import type { HeadScrubState } from '../application/interaction';
import type { EditorScene } from '../application/scene';
import type { ShortcutCommand } from '../application/config';
import { makeTick } from '../core/model';
import { xToTick } from '../core/geometry';
import type { TimeAxis } from '../core/geometry';
import type { HeadScrubState as HeadScrubReducerState } from '../application/interaction';
import type { Tick } from '../core/model';
import type { RunId } from '../core/model';
import type { PlayingState } from '../application/transport';
import {
  gridLineAfter,
  gridLineBefore,
  gridMap,
  lastNoteEnd,
  barLineAfter,
  barLineBefore,
} from '../core/timeline';
import type { EditorRuntimeContext } from './context';
import { currentSnapPolicy } from './snap-policy';
import { playbackTick } from '../application/transport';

const IDLE_HEAD_SCRUB: HeadScrubState = Object.freeze({ status: 'idle' });

type ActiveHeadScrub = Readonly<{
  reducer: Extract<HeadScrubReducerState, { status: 'active' }>;
  axis: TimeAxis;
  bounds: Readonly<{ left: number; right: number }>;
}>;

type HeadDependencies = Readonly<{
  viewportContext(): Parameters<typeof pageViewportToHead>[1];
  applyViewportResult(result: ReturnType<typeof clampViewport>): void;
  isPlaying(): boolean;
  isFollowPlaybackSuspended(): boolean;
  isGestureActive(): boolean;
  isRecording(): boolean;
  seekPlayback(head: Tick): boolean;
  playbackTransport(): PlayingState | null;
}>;

export function createHead(
  context: EditorRuntimeContext,
  dependencies: HeadDependencies,
): Readonly<{
  headScrubState(): ActiveHeadScrub | null;
  isScrubbing(pointerId?: number): boolean;
  cancelHeadScrub(): void;
  moveScrub(pointerId: number, x: number): boolean;
  endScrub(pointerId: number, x: number): boolean;
  beginScrub(pointerId: number, hitX: number, scene: EditorScene): void;
  moveHead(head: Tick): void;
  revealHead(head: Tick): void;
  pagePlaybackHead(head: Tick): void;
  resetNavigationRepeat(): void;
  handleShortcut(command: string): boolean;
}> {
  let headScrub: ActiveHeadScrub | null = null;
  let repeat: Readonly<{
    direction: -1 | 1;
    tick: Tick;
    at: number;
    runId: RunId;
    project: EditorRuntimeContext['state']['editor']['project'];
    loopKey: string | null;
  }> | null = null;

  function updateHead(head: Tick): void {
    context.updateSession({ editHead: head });
  }

  function tickAtScrubPoint(x: number): Tick | null {
    const headScrub = headScrubState();
    if (headScrub === null) return null;
    const boundedX = Math.max(
      headScrub.bounds.left,
      Math.min(headScrub.bounds.right, x),
    );
    return xToTick(
      headScrub.axis,
      boundedX,
      currentSnapPolicy(context, 'nearest'),
    );
  }

  function isScrubbing(pointerId?: number): boolean {
    const headScrub = headScrubState();
    return (
      headScrub !== null &&
      (pointerId === undefined || headScrub.reducer.pointerId === pointerId)
    );
  }

  function endScrub(pointerId: number, x: number): boolean {
    const current = headScrubState();
    if (current === null || current.reducer.pointerId !== pointerId)
      return false;
    const head = tickAtScrubPoint(x);
    if (head !== null) {
      repeat = null;
      updateHead(head);
      maybeSeek(head);
    }
    headScrub = null;
    return true;
  }

  function moveScrub(pointerId: number, x: number): boolean {
    const headScrub = headScrubState();
    if (headScrub === null || headScrub.reducer.pointerId !== pointerId)
      return false;
    const head = tickAtScrubPoint(x);
    if (head !== null) updateHead(head);
    return true;
  }

  function cancelHeadScrub(): void {
    const current = headScrubState();
    const transition = reduceHeadScrub(current?.reducer ?? IDLE_HEAD_SCRUB, {
      type: 'cancel',
    });
    headScrub = null;
    if (transition.restoreHead !== null) updateHead(transition.restoreHead);
  }

  function beginScrub(
    pointerId: number,
    hitX: number,
    scene: EditorScene,
  ): void {
    const current = headScrubState();
    const reducer = reduceHeadScrub(current?.reducer ?? IDLE_HEAD_SCRUB, {
      type: 'begin',
      pointerId,
      originHead: context.state.editor.session.editHead,
    }).state;
    if (reducer.status !== 'active') return;
    const active: ActiveHeadScrub = Object.freeze({
      reducer,
      axis: scene.geometry.timeAxis,
      bounds: Object.freeze({
        left: scene.geometry.layout.roll.x,
        right: scene.geometry.layout.roll.x + scene.geometry.layout.roll.width,
      }),
    });
    headScrub = active;
    const bounds = active.bounds;
    const boundedX = Math.max(bounds.left, Math.min(bounds.right, hitX));
    updateHead(
      xToTick(
        scene.geometry.timeAxis,
        boundedX,
        currentSnapPolicy(context, 'nearest'),
      ),
    );
  }

  function revealHead(head: Tick): void {
    // 追従中に送っても次のフレームで再生ヘッドへ戻り、表示が往復する。
    if (
      dependencies.isPlaying() &&
      context.state.editor.session.followPlayback &&
      !dependencies.isFollowPlaybackSuspended()
    )
      return;
    dependencies.applyViewportResult(
      pageViewportToHead(
        context.state.editor.session.viewport,
        dependencies.viewportContext(),
        head,
      ),
    );
  }

  function moveHead(head: Tick): void {
    repeat = null;
    updateHead(head);
    revealHead(head);
    maybeSeek(head);
  }

  function maybeSeek(head: Tick): boolean {
    if (
      context.state.editor.session.seekPlaybackOnHeadMove &&
      dependencies.isPlaying() &&
      !dependencies.isRecording()
    )
      return dependencies.seekPlayback(head);
    return false;
  }

  function seek(direction: -1 | 1): void {
    repeat = null;
    const current = context.state.editor.session.editHead;
    const grid = gridMap(
      context.state.editor.project,
      context.state.editor.session.grid,
      context.initial.timelineDefaults,
    );
    const next = makeTick(
      direction < 0
        ? gridLineBefore(grid, current)
        : gridLineAfter(grid, current),
    );
    if (!next.ok) {
      context.addNotice(next.error.message);
      return;
    }
    moveHead(next.value);
  }

  function seekBar(direction: -1 | 1): void {
    const session = context.state.editor.session;
    const project = context.state.editor.project;
    const transport = dependencies.playbackTransport();
    const now = context.ports.audio.now();
    const playingFromClock =
      session.barNavigationFromPlaybackHead &&
      dependencies.isPlaying() &&
      transport !== null;
    let base = session.editHead;
    if (playingFromClock && transport !== null) {
      const tick = playbackTick(transport, now);
      const canRepeat =
        session.seekPlaybackOnHeadMove &&
        !dependencies.isRecording() &&
        repeat !== null &&
        repeat.direction === direction &&
        repeat.runId === transport.runId &&
        repeat.project === project &&
        repeat.loopKey ===
          (session.loopEnabled
            ? session.loop === null
              ? 'whole-song'
              : `${session.loop.start}:${session.loop.end}`
            : null) &&
        now >= repeat.at &&
        (now - repeat.at) * 1000 <=
          context.initial.interaction.barNavigationRepeatMs;
      if (canRepeat && repeat !== null) base = repeat.tick;
      else if (tick !== null) {
        const converted = makeTick(Math.floor(tick));
        if (converted.ok) base = converted.value;
      }
    }
    const destination = makeTick(
      direction < 0
        ? barLineBefore(project, base, context.initial.timelineDefaults)
        : barLineAfter(project, base, context.initial.timelineDefaults),
    );
    if (!destination.ok) {
      context.addNotice(destination.error.message);
      repeat = null;
      return;
    }
    updateHead(destination.value);
    revealHead(destination.value);
    const didSeek = maybeSeek(destination.value);
    const nextTransport = dependencies.playbackTransport();
    if (
      didSeek &&
      playingFromClock &&
      session.seekPlaybackOnHeadMove &&
      nextTransport !== null
    )
      repeat = Object.freeze({
        direction,
        tick: nextTransport.startTick,
        at: context.ports.audio.now(),
        runId: nextTransport.runId,
        project,
        loopKey: session.loopEnabled
          ? session.loop === null
            ? 'whole-song'
            : `${session.loop.start}:${session.loop.end}`
          : null,
      });
    else repeat = null;
  }

  function pagePlaybackHead(head: Tick): void {
    // ジェスチャ中に座標基準が動くと、押した点とノートの対応が崩れる。
    if (
      !context.state.editor.session.followPlayback ||
      dependencies.isFollowPlaybackSuspended() ||
      dependencies.isGestureActive()
    )
      return;
    dependencies.applyViewportResult(
      pageViewportToHead(
        context.state.editor.session.viewport,
        dependencies.viewportContext(),
        head,
      ),
    );
  }

  function resetNavigationRepeat(): void {
    repeat = null;
  }

  function handleShortcut(command: ShortcutCommand): boolean {
    if (command === 'seek-previous-grid') {
      seek(-1);
      return true;
    }
    if (command === 'seek-next-grid') {
      seek(1);
      return true;
    }
    if (command === 'head-start') {
      moveHead(0 as Tick);
      return true;
    }
    if (command === 'head-end') {
      if (context.state.editor.project.notes.length === 0) return true;
      const end = makeTick(lastNoteEnd(context.state.editor.project));
      if (end.ok) moveHead(end.value);
      else context.addNotice(end.error.message);
      return true;
    }
    if (command === 'head-previous-bar' || command === 'head-next-bar') {
      seekBar(command === 'head-previous-bar' ? -1 : 1);
      return true;
    }
    return false;
  }

  return Object.freeze({
    headScrubState: headScrubState,
    isScrubbing,
    cancelHeadScrub,
    moveScrub,
    endScrub,
    beginScrub,
    moveHead,
    revealHead,
    pagePlaybackHead,
    resetNavigationRepeat,
    handleShortcut,
  });

  function headScrubState(): ActiveHeadScrub | null {
    return headScrub;
  }
}
