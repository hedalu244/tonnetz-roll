import {
  POINTER_BUTTONS,
  pointerButtonMask,
  resolvePointerBinding,
} from '../application/config';
import type {
  MousePreferences,
  PointerButton,
  PointerContext,
  PointerModifiers,
  ResolvedPointerBinding,
} from '../application/config';
import type { Point } from '../core/geometry';
import type { NoteId } from '../core/model';
import type { TimelinePointRef } from '../application/editor';
import type { EditorSelection } from '../application/interaction';
import type { EditorArea, EditorScene, Hit } from '../application/scene';

export type PointerPress = Readonly<{
  status: 'active';
  pointerId: number;
  area: EditorArea;
  button: PointerButton;
  buttons: number;
  dragged: boolean;
  dragProgress: 'waiting' | 'provisional' | 'started';
  point: Point;
  lastPoint: Point;
  scene: EditorScene;
  hit: Hit | null;
  context: PointerContext;
  selection: readonly NoteId[];
  timelineSelection: readonly TimelinePointRef[];
  mouse: MousePreferences;
  modifiers: PointerModifiers;
  click: ResolvedPointerBinding | null;
  drag: ResolvedPointerBinding | null;
}>;

export function pressSelection(press: PointerPress): EditorSelection {
  return Object.freeze({
    notes: press.selection,
    timelinePoints: press.timelineSelection,
  });
}

export type CancelledPointerPress = Readonly<{
  status: 'cancelled';
  pointerId: number;
  buttons: number;
}>;

export type PointerPressState = PointerPress | CancelledPointerPress | null;

export function pairClickCount<T>(
  previous: T | null,
  released: T | null,
  detail: number,
  samePress: (first: T, second: T) => boolean,
): Readonly<{ previous: T | null; doubleClick: T | null }> {
  if (detail % 2 === 1)
    return Object.freeze({ previous: released, doubleClick: null });
  return Object.freeze({
    previous: null,
    doubleClick:
      previous !== null && released !== null && samePress(previous, released)
        ? previous
        : null,
  });
}

export function pointerContextFor(
  area: EditorArea,
  hit: Hit | null,
): PointerContext {
  if (hit?.kind === 'note')
    return hit.zone === 'start'
      ? 'note-left-edge'
      : hit.zone === 'end'
        ? 'note-right-edge'
        : 'note-body';
  if (hit?.kind === 'velocity-stem') return 'velocity-tip';
  if (area === 'velocity') return 'velocity-background';
  if (hit?.kind === 'loop-edge') return 'loop-edge';
  if (hit?.kind === 'timeline-mark') return 'time-marker';
  if (hit?.kind === 'timeline')
    return hit.row === 'bars' ? 'bar-row' : 'timeline-lane';
  if (area === 'ruler') return 'bar-row';
  if (hit?.kind === 'key' || area === 'keyboard') return 'keyboard';
  if (hit?.kind === 'tonnetz-node' || area === 'tonnetz') return 'tonnetz-node';
  return 'roll-empty';
}

export function exceedsDragThreshold(
  start: Point,
  current: Point,
  thresholdPx: number,
): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) > thresholdPx;
}

export function findAddedCancelButton(
  mouse: MousePreferences,
  previousButtons: number,
  currentButtons: number,
  modifiers: PointerModifiers,
): PointerButton | null {
  const addedButtons = currentButtons & ~previousButtons;
  for (const button of POINTER_BUTTONS) {
    if ((addedButtons & pointerButtonMask(button)) === 0) continue;
    const binding = resolvePointerBinding(mouse, {
      context: 'active-gesture',
      trigger: { kind: 'press', button },
      modifiers,
    });
    if (binding.ok && binding.value?.action.kind === 'cancel') return button;
  }
  return null;
}
