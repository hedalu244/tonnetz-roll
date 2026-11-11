import { trackViewOf } from '../application/editor';
import type { AppSnapshot, EditorIntent } from '../application/interaction';
import { resolvePointerBinding } from '../application/config';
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
import type { createTracks } from './tracks';

type TrackPress = Readonly<{
  trackId: TrackId;
  context: Extract<EditorIntent, { type: 'track-pointer-down' }>['context'];
  pointerId: number;
  button: PointerButton;
  buttons: number;
  point: Point;
  lastPoint: Point;
  modifiers: PointerModifiers;
  mouse: MousePreferences;
  click: ResolvedPointerBinding | null;
  drag: ResolvedPointerBinding | null;
  dragged: boolean;
  cancelled: boolean;
  toIndex: number;
}>;

type ReleasedTrackPress = TrackPress;

type TrackPointerDependencies = Readonly<{
  context: EditorRuntimeContext;
  tracks: ReturnType<typeof createTracks>;
  mouse(): MousePreferences;
  runShortcut(command: ShortcutCommand): void;
}>;

const BUTTON_MASK: Readonly<Record<PointerButton, number>> = Object.freeze({
  left: 1,
  right: 2,
  middle: 4,
});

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
  let press: TrackPress | null = null;
  let releasedPress: ReleasedTrackPress | null = null;
  let previousClick: ReleasedTrackPress | null = null;
  let renamingId: TrackId | null = null;

  function trackDrag(): AppSnapshot['trackDrag'] {
    return press !== null &&
      !press.cancelled &&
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
    mouse: MousePreferences,
    trackContext: TrackPress['context'],
    kind: 'click' | 'drag',
    button: PointerButton,
    modifiers: PointerModifiers,
  ): ResolvedPointerBinding | null {
    const result = resolvePointerBinding(
      mouse.bindings,
      mouse.gestureModifiers,
      {
        context: trackContext,
        trigger: { kind, button },
        modifiers,
      },
    );
    return result.ok ? result.value : null;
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
          dependencies.context.editor.session.editTrackId === target.trackId
        )
          return;
        dependencies.tracks.handleIntent({
          type: 'set-track-view',
          trackId: target.trackId,
          changes: {
            visible: !trackViewOf(
              dependencies.context.editor.session,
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
              dependencies.context.editor.session,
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
    if (press === null) return;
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
    if (press === null) return false;
    const addedButtons = buttons & ~press.buttons;
    if (addedButtons === 0) return false;
    for (const [mask, button] of [
      [1, 'left'],
      [2, 'right'],
      [4, 'middle'],
    ] as const) {
      if ((addedButtons & mask) === 0) continue;
      const result = resolvePointerBinding(
        press.mouse.bindings,
        press.mouse.gestureModifiers,
        {
          context: 'active-gesture',
          trigger: { kind: 'press', button },
          modifiers,
        },
      );
      if (result.ok && result.value?.action.kind === 'cancel') {
        press = Object.freeze({
          ...press,
          buttons,
          lastPoint: Object.freeze({ ...point }),
          cancelled: true,
        });
        return true;
      }
    }
    updateButtons(buttons, point);
    return false;
  }

  function pointerDown(
    intent: Extract<EditorIntent, { type: 'track-pointer-down' }>,
  ): void {
    const buttonMask = BUTTON_MASK[intent.button];
    const freshDown = intent.buttons === buttonMask;
    if (press !== null && press.pointerId === intent.pointerId && freshDown) {
      clear();
    } else if (press !== null && press.pointerId !== intent.pointerId) {
      return;
    }
    if (dependencies.tracks.trackOf(intent.trackId) === undefined) return;
    if (press !== null) {
      if (press.cancelled) {
        updateButtons(intent.buttons, intent.point);
        return;
      }
      cancelFromAddedButtons(intent.buttons, intent.point, intent.modifiers);
      return;
    }
    if (dependencies.context.isGestureActive()) return;

    const mouse = dependencies.mouse();
    press = Object.freeze({
      trackId: intent.trackId,
      context: intent.context,
      pointerId: intent.pointerId,
      button: intent.button,
      buttons: intent.buttons,
      point: Object.freeze({ ...intent.point }),
      lastPoint: Object.freeze({ ...intent.point }),
      modifiers: Object.freeze({
        ...intent.modifiers,
        ...(intent.modifiers.keys === undefined
          ? {}
          : { keys: Object.freeze([...intent.modifiers.keys]) }),
      }),
      mouse,
      click: resolve(
        mouse,
        intent.context,
        'click',
        intent.button,
        intent.modifiers,
      ),
      drag: resolve(
        mouse,
        intent.context,
        'drag',
        intent.button,
        intent.modifiers,
      ),
      dragged: false,
      cancelled: false,
      toIndex: 0,
    });
    releasedPress = null;
  }

  function move(
    intent: Extract<EditorIntent, { type: 'track-pointer-move' }>,
  ): void {
    if (press === null || press.pointerId !== intent.pointerId) return;
    if (press.cancelled) {
      if (intent.buttons === 0) clear();
      else updateButtons(intent.buttons, intent.point);
      return;
    }
    if (cancelFromAddedButtons(intent.buttons, intent.point, intent.modifiers))
      return;
    if ((intent.buttons & BUTTON_MASK[press.button]) === 0) {
      pointerUp({ ...intent, type: 'track-pointer-up' });
      return;
    }

    const dragged =
      press.dragged ||
      Math.hypot(
        intent.point.x - press.point.x,
        intent.point.y - press.point.y,
      ) > dependencies.context.initial.interaction.dragThresholdPx;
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
    if (press.cancelled) {
      if (intent.buttons === 0) clear();
      else updateButtons(intent.buttons, intent.point);
      return;
    }
    if ((intent.buttons & BUTTON_MASK[press.button]) !== 0) {
      updateButtons(intent.buttons, intent.point);
      return;
    }

    const dragged =
      press.dragged ||
      Math.hypot(
        intent.point.x - press.point.x,
        intent.point.y - press.point.y,
      ) > dependencies.context.initial.interaction.dragThresholdPx;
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
      press = Object.freeze({ ...released, cancelled: true });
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
    if (
      released === null ||
      released.pointerId !== intent.pointerId ||
      released.button !== intent.button ||
      released.trackId !== intent.trackId ||
      released.context !== intent.context
    )
      return;
    releasedPress = null;
    if (intent.detail % 2 === 1) {
      previousClick = released;
      return;
    }
    const first = previousClick;
    previousClick = null;
    if (
      first === null ||
      first.pointerId !== released.pointerId ||
      first.button !== released.button ||
      first.trackId !== released.trackId ||
      first.context !== released.context
    )
      return;
    const result = resolvePointerBinding(
      first.mouse.bindings,
      first.mouse.gestureModifiers,
      {
        context: first.context,
        trigger: { kind: 'double-click', button: first.button },
        modifiers: first.modifiers,
      },
    );
    if (result.ok) executeClickAction(result.value, first);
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
