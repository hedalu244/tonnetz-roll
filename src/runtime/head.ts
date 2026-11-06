import { clampViewport, pageViewportToHead } from '../application/editor';
import type { EditorIntent } from '../application/interaction';
import { reduceHeadScrub } from '../application/interaction';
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
import type { EditorRuntimeContext } from './context';

type HeadDependencies = Readonly<{
  viewportContext(): Parameters<typeof pageViewportToHead>[1];
  applyViewportResult(result: ReturnType<typeof clampViewport>): void;
}>;

export function createHead(
  context: EditorRuntimeContext,
  dependencies: HeadDependencies,
): Readonly<{
  isScrubbing(): boolean;
  cancelHeadScrub(): void;
  moveScrub(pointerId: number, x: number): boolean;
  endScrub(pointerId: number, x: number): boolean;
  beginScrub(
    pointerId: number,
    hitX: number,
    scene: EditorScene,
    ownerMask?: number,
  ): void;
  moveHead(head: Tick): void;
  revealHead(head: Tick): void;
  pagePlaybackHead(head: Tick): void;
  handleIntent(intent: EditorIntent): boolean;
  handleShortcut(command: string): boolean;
}> {
  let scrubOwnerMask = 1;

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
    const { headScrubAxis, headScrubBounds } = context.state;
    if (headScrubAxis === null || headScrubBounds === null) return null;
    const boundedX = Math.max(
      headScrubBounds.left,
      Math.min(headScrubBounds.right, x),
    );
    return xToTick(headScrubAxis, boundedX, snapPolicy('nearest'));
  }

  function isScrubbing(): boolean {
    return context.state.headScrub.status === 'active';
  }

  function endScrub(pointerId: number, x: number): boolean {
    const headScrub = context.state.headScrub;
    if (headScrub.status !== 'active' || headScrub.pointerId !== pointerId)
      return false;
    const head = tickAtScrubPoint(x);
    if (head !== null) updateHead(head);
    context.state.headScrub = reduceHeadScrub(headScrub, {
      type: 'end',
      pointerId,
    }).state;
    context.state.headScrubAxis = null;
    context.state.headScrubBounds = null;
    scrubOwnerMask = 1;
    return true;
  }

  function moveScrub(pointerId: number, x: number): boolean {
    const headScrub = context.state.headScrub;
    if (headScrub.status !== 'active' || headScrub.pointerId !== pointerId)
      return false;
    const head = tickAtScrubPoint(x);
    if (head !== null) updateHead(head);
    return true;
  }

  function cancelHeadScrub(): void {
    const transition = reduceHeadScrub(context.state.headScrub, {
      type: 'cancel',
    });
    context.state.headScrub = transition.state;
    context.state.headScrubAxis = null;
    context.state.headScrubBounds = null;
    scrubOwnerMask = 1;
    if (transition.restoreHead !== null) updateHead(transition.restoreHead);
  }

  function beginScrub(
    pointerId: number,
    hitX: number,
    scene: EditorScene,
    ownerMask = 1,
  ): void {
    context.state.headScrub = reduceHeadScrub(context.state.headScrub, {
      type: 'begin',
      pointerId,
      originHead: context.editor.session.editHead,
    }).state;
    if (!isScrubbing()) return;
    scrubOwnerMask = ownerMask;
    context.state.headScrubAxis = scene.geometry.timeAxis;
    context.state.headScrubBounds = Object.freeze({
      left: scene.geometry.layout.roll.x,
      right: scene.geometry.layout.roll.x + scene.geometry.layout.roll.width,
    });
    const bounds = context.state.headScrubBounds;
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
        context.state.headScrub.status === 'active' &&
        context.state.headScrub.pointerId === intent.pointerId &&
        (intent.buttons & scrubOwnerMask) === 0
      )
        return endScrub(intent.pointerId, intent.point.x);
      return moveScrub(intent.pointerId, intent.point.x);
    }
    if (intent.type === 'pointer-up') {
      if (
        context.state.headScrub.status === 'active' &&
        context.state.headScrub.pointerId === intent.pointerId &&
        (intent.buttons & scrubOwnerMask) !== 0
      )
        return false;
      return endScrub(intent.pointerId, intent.point.x);
    }
    if (intent.type === 'cancel-gesture' || intent.type === 'app-hidden') {
      if (!isScrubbing()) return false;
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
