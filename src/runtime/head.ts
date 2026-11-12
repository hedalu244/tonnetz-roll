import { clampViewport, pageViewportToHead } from '../application/editor';
import type { EditorIntent } from '../application/interaction';
import { reduceHeadScrub } from '../application/interaction';
import type { HeadScrubState } from '../application/interaction';
import type { PointerButton } from '../application/config';
import type { EditorScene } from '../application/scene';
import { makeTick } from '../core/model';
import type { Tick } from '../core/model';
import type { SnapPolicy } from '../core/geometry';
import { xToTick } from '../core/geometry';
import {
  gridLineAfter,
  gridLineBefore,
  gridMap,
  lastNoteEnd,
  barLineAfter,
  barLineBefore,
} from '../core/timeline';
import type { ActiveHeadScrub, EditorRuntimeContext } from './context';
import { pointerButtonMask } from './pointer-press';

const IDLE_HEAD_SCRUB: HeadScrubState = Object.freeze({ status: 'idle' });

type HeadDependencies = Readonly<{
  viewportContext(): Parameters<typeof pageViewportToHead>[1];
  applyViewportResult(result: ReturnType<typeof clampViewport>): void;
}>;

export function createHead(
  context: EditorRuntimeContext,
  dependencies: HeadDependencies,
): Readonly<{
  isScrubbing(pointerId?: number): boolean;
  cancelHeadScrub(): void;
  moveScrub(pointerId: number, x: number): boolean;
  endScrub(pointerId: number, x: number): boolean;
  beginScrub(
    pointerId: number,
    hitX: number,
    scene: EditorScene,
    ownerButton: PointerButton,
  ): void;
  moveHead(head: Tick): void;
  revealHead(head: Tick): void;
  pagePlaybackHead(head: Tick): void;
  handleIntent(intent: EditorIntent): boolean;
  handleShortcut(command: string): boolean;
}> {
  function updateHead(head: Tick): void {
    context.updateSession({ editHead: head });
  }

  function snapPolicy(rounding: SnapPolicy['rounding']): SnapPolicy {
    return {
      enabled: context.editor.session.snapEnabled,
      grid: gridMap(
        context.editor.project,
        context.editor.session.grid,
        context.initial.timelineDefaults,
      ),
      rounding,
    };
  }

  function tickAtScrubPoint(x: number): Tick | null {
    const headScrub = context.state.headScrub;
    if (headScrub === null) return null;
    const boundedX = Math.max(
      headScrub.bounds.left,
      Math.min(headScrub.bounds.right, x),
    );
    return xToTick(headScrub.axis, boundedX, snapPolicy('nearest'));
  }

  function isScrubbing(pointerId?: number): boolean {
    const headScrub = context.state.headScrub;
    return (
      headScrub !== null &&
      (pointerId === undefined || headScrub.reducer.pointerId === pointerId)
    );
  }

  function endScrub(pointerId: number, x: number): boolean {
    const headScrub = context.state.headScrub;
    if (headScrub === null || headScrub.reducer.pointerId !== pointerId)
      return false;
    const head = tickAtScrubPoint(x);
    if (head !== null) updateHead(head);
    context.state.headScrub = null;
    return true;
  }

  function moveScrub(pointerId: number, x: number): boolean {
    const headScrub = context.state.headScrub;
    if (headScrub === null || headScrub.reducer.pointerId !== pointerId)
      return false;
    const head = tickAtScrubPoint(x);
    if (head !== null) updateHead(head);
    return true;
  }

  function cancelHeadScrub(): void {
    const headScrub = context.state.headScrub;
    const transition = reduceHeadScrub(headScrub?.reducer ?? IDLE_HEAD_SCRUB, {
      type: 'cancel',
    });
    context.state.headScrub = null;
    if (transition.restoreHead !== null) updateHead(transition.restoreHead);
  }

  function beginScrub(
    pointerId: number,
    hitX: number,
    scene: EditorScene,
    ownerButton: PointerButton,
  ): void {
    const current = context.state.headScrub;
    const reducer = reduceHeadScrub(current?.reducer ?? IDLE_HEAD_SCRUB, {
      type: 'begin',
      pointerId,
      originHead: context.editor.session.editHead,
    }).state;
    if (reducer.status !== 'active') return;
    const active: ActiveHeadScrub = Object.freeze({
      reducer,
      axis: scene.geometry.timeAxis,
      bounds: Object.freeze({
        left: scene.geometry.layout.roll.x,
        right: scene.geometry.layout.roll.x + scene.geometry.layout.roll.width,
      }),
      ownerButton,
    });
    context.state.headScrub = active;
    const bounds = active.bounds;
    const boundedX = Math.max(bounds.left, Math.min(bounds.right, hitX));
    updateHead(
      xToTick(scene.geometry.timeAxis, boundedX, snapPolicy('nearest')),
    );
  }

  function revealHead(head: Tick): void {
    // 追従中に送っても次のフレームで再生ヘッドへ戻り、表示が往復する。
    if (
      context.isPlaying() &&
      context.editor.session.followPlayback &&
      !context.isFollowPlaybackSuspended()
    )
      return;
    dependencies.applyViewportResult(
      pageViewportToHead(
        context.editor.session.viewport,
        dependencies.viewportContext(),
        head,
      ),
    );
  }

  function moveHead(head: Tick): void {
    updateHead(head);
    revealHead(head);
  }

  function seek(direction: -1 | 1): void {
    const current = context.editor.session.editHead;
    const grid = gridMap(
      context.editor.project,
      context.editor.session.grid,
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

  function pagePlaybackHead(head: Tick): void {
    // ジェスチャ中に座標基準が動くと、押した点とノートの対応が崩れる。
    if (
      !context.editor.session.followPlayback ||
      context.isFollowPlaybackSuspended() ||
      context.isGestureActive()
    )
      return;
    dependencies.applyViewportResult(
      pageViewportToHead(
        context.editor.session.viewport,
        dependencies.viewportContext(),
        head,
      ),
    );
  }

  function handleIntent(intent: EditorIntent): boolean {
    if (intent.type === 'pointer-move') {
      if (
        context.state.headScrub !== null &&
        context.state.headScrub.reducer.pointerId === intent.pointerId &&
        (intent.buttons &
          pointerButtonMask(context.state.headScrub.ownerButton)) ===
          0
      )
        return endScrub(intent.pointerId, intent.point.x);
      return moveScrub(intent.pointerId, intent.point.x);
    }
    if (intent.type === 'pointer-up') {
      if (
        context.state.headScrub !== null &&
        context.state.headScrub.reducer.pointerId === intent.pointerId &&
        (intent.buttons &
          pointerButtonMask(context.state.headScrub.ownerButton)) !==
          0
      )
        return false;
      return endScrub(intent.pointerId, intent.point.x);
    }
    if (intent.type === 'cancel-gesture' || intent.type === 'app-hidden') {
      if (context.state.headScrub === null) return false;
      cancelHeadScrub();
      return true;
    }
    return false;
  }

  function handleShortcut(command: string): boolean {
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
      if (context.editor.project.notes.length === 0) return true;
      const end = makeTick(lastNoteEnd(context.editor.project));
      if (end.ok) moveHead(end.value);
      else context.addNotice(end.error.message);
      return true;
    }
    if (command === 'head-previous-bar' || command === 'head-next-bar') {
      const next = makeTick(
        command === 'head-previous-bar'
          ? barLineBefore(
              context.editor.project,
              context.editor.session.editHead,
              context.initial.timelineDefaults,
            )
          : barLineAfter(
              context.editor.project,
              context.editor.session.editHead,
              context.initial.timelineDefaults,
            ),
      );
      if (next.ok) moveHead(next.value);
      else context.addNotice(next.error.message);
      return true;
    }
    return false;
  }

  return Object.freeze({
    isScrubbing,
    cancelHeadScrub,
    moveScrub,
    endScrub,
    beginScrub,
    moveHead,
    revealHead,
    pagePlaybackHead,
    handleIntent,
    handleShortcut,
  });
}
