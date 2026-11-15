import { trackViewOf } from '../application/editor';
import type { AppSnapshot, EditorIntent } from '../application/interaction';
import {
  pointerButtonMask,
  resolvePointerBinding,
} from '../application/config';
import type {
  MousePreferences,
  PointerButton,
  PointerModifiers,
  ResolvedPointerBinding,
  ShortcutCommand,
} from '../application/config';
import { isPercussionTrack } from '../core/model';
import type { TrackId } from '../core/model';
import type { Point } from '../core/geometry';
import type { EditorRuntimeContext } from './context';
import {
  exceedsDragThreshold,
  findAddedCancelButton,
  pairClickCount,
} from './pointer-press';
import type { CancelledPointerPress } from './pointer-press';
import type { createTracks } from './tracks';

type TrackPress = Readonly<{
  status: 'active';
  trackId: TrackId;
  context: Extract<EditorIntent, { type: 'track-pointer-down' }>['context'];
  pointerId: number;
  button: PointerButton;
  buttons: number;
  point: Point;
  lastPoint: Point;
  modifiers: PointerModifiers;
  mouse: MousePreferences;
  minimized: boolean;
  click: ResolvedPointerBinding | null;
  drag: ResolvedPointerBinding | null;
  dragged: boolean;
  toIndex: number;
}>;

type ReleasedTrackPress = TrackPress;
type TrackPointerPressState = TrackPress | CancelledPointerPress | null;

type TrackPointerDependencies = Readonly<{
  context: EditorRuntimeContext;
  tracks: ReturnType<typeof createTracks>;
  mouse(): MousePreferences;
  trackPanelMinimized(): boolean;
  runShortcut(command: ShortcutCommand): void;
}>;

export function createTrackPointer(
  dependencies: TrackPointerDependencies,
): Readonly<{
  trackDrag(): AppSnapshot['trackDrag'];
  renamingTrackId(): TrackId | null;
  handleIntent(intent: EditorIntent): boolean;
  clear(): void;
  stopForReplacement(): void;
  cancelRename(trackId?: TrackId): void;
}> {
  let press: TrackPointerPressState = null;
  let releasedPress: ReleasedTrackPress | null = null;
  let previousClick: ReleasedTrackPress | null = null;
  let renamingId: TrackId | null = null;

  function trackDrag(): AppSnapshot['trackDrag'] {
    return press !== null &&
      press.status === 'active' &&
      press.dragged &&
      press.drag?.action.kind === 'reorder-track'
      ? Object.freeze({ trackId: press.trackId, toIndex: press.toIndex })
      : null;
  }

  function renamingTrackId(): TrackId | null {
    if (
      renamingId !== null &&
      dependencies.tracks.trackOf(renamingId) === undefined
    )
      renamingId = null;
    return renamingId;
  }

  function clear(): void {
    press = null;
    releasedPress = null;
    previousClick = null;
  }

  function cancelRename(trackId?: TrackId): void {
    if (trackId === undefined || renamingId === trackId) renamingId = null;
  }

  function stopForReplacement(): void {
    clear();
    cancelRename();
  }

  function resolve(
    source: Pick<
      TrackPress,
      'mouse' | 'context' | 'button' | 'modifiers' | 'minimized'
    >,
    kind: 'click' | 'double-click' | 'drag',
  ): ResolvedPointerBinding | null {
    const result = resolvePointerBinding(source.mouse, {
      context: source.context,
      trigger: { kind, button: source.button },
      modifiers: source.modifiers,
    });
    if (!result.ok || result.value === null) return null;
    const binding = result.value;
    if (
      source.minimized &&
      (binding.action.kind === 'reorder-track' ||
        binding.action.kind === 'rename-track')
    )
      return null;
    return binding;
  }

  function executeClickAction(
    binding: ResolvedPointerBinding | null,
    target: TrackPress,
  ): void {
    const action = binding?.action;
    if (action === undefined) return;
    const track = dependencies.tracks.trackOf(target.trackId);
    if (track === undefined) return;

    switch (action.kind) {
      case 'select-track':
        dependencies.tracks.handleIntent({
          type: 'set-edit-track',
          trackId: target.trackId,
        });
        return;
      case 'rename-track':
        if (!isPercussionTrack(track)) renamingId = target.trackId;
        return;
      case 'toggle-track-visibility':
        if (
          isPercussionTrack(track) ||
          dependencies.context.state.editor.session.editTrackId ===
            target.trackId
        )
          return;
        dependencies.tracks.handleIntent({
          type: 'set-track-view',
          trackId: target.trackId,
          changes: {
            visible: !trackViewOf(
              dependencies.context.state.editor.session,
              target.trackId,
            ).visible,
          },
        });
        return;
      case 'show-only-track':
        dependencies.tracks.handleIntent({
          type: 'show-only-track',
          trackId: target.trackId,
        });
        return;
      case 'toggle-track-solo':
        if (isPercussionTrack(track)) return;
        dependencies.tracks.handleIntent({
          type: 'set-track-view',
          trackId: target.trackId,
          changes: {
            soloed: !trackViewOf(
              dependencies.context.state.editor.session,
              target.trackId,
            ).soloed,
          },
        });
        return;
      case 'solo-track':
        dependencies.tracks.handleIntent({
          type: 'set-track-solo-exclusive',
          trackId: target.trackId,
        });
        return;
      case 'command':
        dependencies.runShortcut(action.command);
        return;
      default:
        return;
    }
  }

  function updateButtons(buttons: number, point: Point): void {
    if (press?.status !== 'active') return;
    press = Object.freeze({
      ...press,
      buttons,
      lastPoint: Object.freeze({ ...point }),
    });
  }

  function cancelFromAddedButtons(
    buttons: number,
    point: Point,
    modifiers: PointerModifiers,
  ): boolean {
    if (press?.status !== 'active') return false;
    if (
      findAddedCancelButton(press.mouse, press.buttons, buttons, modifiers) !==
      null
    ) {
      press = Object.freeze({
        status: 'cancelled',
        pointerId: press.pointerId,
        buttons,
      });
      return true;
    }
    updateButtons(buttons, point);
    return false;
  }

  function pointerDown(
    intent: Extract<EditorIntent, { type: 'track-pointer-down' }>,
  ): void {
    const buttonMask = pointerButtonMask(intent.button);
    const freshDown = intent.buttons === buttonMask;
    if (press !== null && press.pointerId === intent.pointerId && freshDown) {
      clear();
    } else if (press !== null && press.pointerId !== intent.pointerId) {
      return;
    }
    if (dependencies.tracks.trackOf(intent.trackId) === undefined) return;
    if (press !== null) {
      if (press.status === 'cancelled') {
        press = Object.freeze({ ...press, buttons: intent.buttons });
        return;
      }
      cancelFromAddedButtons(intent.buttons, intent.point, intent.modifiers);
      return;
    }
    if (dependencies.context.isGestureActive()) return;

    const mouse = dependencies.mouse();
    const source = Object.freeze({
      mouse,
      context: intent.context,
      button: intent.button,
      modifiers: Object.freeze({
        ...intent.modifiers,
        ...(intent.modifiers.keys === undefined
          ? {}
          : { keys: Object.freeze([...intent.modifiers.keys]) }),
      }),
      minimized: dependencies.trackPanelMinimized(),
    });
    press = Object.freeze({
      status: 'active',
      trackId: intent.trackId,
      pointerId: intent.pointerId,
      buttons: intent.buttons,
      point: Object.freeze({ ...intent.point }),
      lastPoint: Object.freeze({ ...intent.point }),
      ...source,
      click: resolve(source, 'click'),
      drag: resolve(source, 'drag'),
      dragged: false,
      toIndex: 0,
    });
    releasedPress = null;
  }

  function move(
    intent: Extract<EditorIntent, { type: 'track-pointer-move' }>,
  ): void {
    if (press === null || press.pointerId !== intent.pointerId) return;
    if (press.status === 'cancelled') {
      if (intent.buttons === 0) clear();
      else press = Object.freeze({ ...press, buttons: intent.buttons });
      return;
    }
    if (cancelFromAddedButtons(intent.buttons, intent.point, intent.modifiers))
      return;
    if ((intent.buttons & pointerButtonMask(press.button)) === 0) {
      pointerUp({ ...intent, type: 'track-pointer-up' });
      return;
    }

    const dragged =
      press.dragged ||
      exceedsDragThreshold(
        press.point,
        intent.point,
        dependencies.context.initial.interaction.dragThresholdPx,
      );
    press = Object.freeze({
      ...press,
      buttons: intent.buttons,
      lastPoint: Object.freeze({ ...intent.point }),
      dragged,
      toIndex: intent.toIndex,
    });
  }

  function pointerUp(
    intent: Extract<EditorIntent, { type: 'track-pointer-up' }>,
  ): void {
    if (press === null || press.pointerId !== intent.pointerId) return;
    if (press.status === 'cancelled') {
      if (intent.buttons === 0) clear();
      else press = Object.freeze({ ...press, buttons: intent.buttons });
      return;
    }
    if ((intent.buttons & pointerButtonMask(press.button)) !== 0) {
      updateButtons(intent.buttons, intent.point);
      return;
    }

    const dragged =
      press.dragged ||
      exceedsDragThreshold(
        press.point,
        intent.point,
        dependencies.context.initial.interaction.dragThresholdPx,
      );
    const released = Object.freeze({
      ...press,
      buttons: intent.buttons,
      lastPoint: Object.freeze({ ...intent.point }),
      dragged,
      toIndex: intent.toIndex,
    });
    press = null;
    if (dragged && released.drag?.action.kind === 'reorder-track') {
      dependencies.tracks.handleIntent({
        type: 'move-track',
        trackId: released.trackId,
        toIndex: released.toIndex,
      });
      releasedPress = null;
      previousClick = null;
    } else if (dragged) {
      releasedPress = null;
      previousClick = null;
    } else if (!dragged && intent.buttons === 0) {
      executeClickAction(released.click, released);
      releasedPress = released;
    } else {
      press = Object.freeze({
        status: 'cancelled',
        pointerId: released.pointerId,
        buttons: intent.buttons,
      });
      releasedPress = null;
      previousClick = null;
    }
  }

  function pointerCancel(
    intent: Extract<EditorIntent, { type: 'track-pointer-cancel' }>,
  ): void {
    if (press?.pointerId !== intent.pointerId) return;
    clear();
  }

  function clickCount(
    intent: Extract<EditorIntent, { type: 'track-click-count' }>,
  ): void {
    if (!Number.isInteger(intent.detail) || intent.detail < 1) return;
    const released = releasedPress;
    releasedPress = null;
    const validRelease =
      released !== null &&
      released.pointerId === intent.pointerId &&
      released.button === intent.button &&
      released.trackId === intent.trackId &&
      released.context === intent.context;
    const pair = pairClickCount(
      previousClick,
      validRelease ? released : null,
      intent.detail,
      (first, second) =>
        first.pointerId === second.pointerId &&
        first.button === second.button &&
        first.trackId === second.trackId &&
        first.context === second.context,
    );
    previousClick = pair.previous;
    const first = pair.doubleClick;
    if (first === null) return;
    executeClickAction(resolve(first, 'double-click'), first);
  }

  function handleIntent(intent: EditorIntent): boolean {
    switch (intent.type) {
      case 'track-pointer-down':
        pointerDown(intent);
        return true;
      case 'track-pointer-move':
        move(intent);
        return true;
      case 'track-pointer-up':
        pointerUp(intent);
        return true;
      case 'track-pointer-cancel':
        pointerCancel(intent);
        return true;
      case 'track-click-count':
        clickCount(intent);
        return true;
      case 'cancel-track-rename':
        cancelRename();
        return true;
      default:
        return false;
    }
  }

  return Object.freeze({
    trackDrag,
    renamingTrackId,
    handleIntent,
    clear,
    stopForReplacement,
    cancelRename,
  });
}
