import { resolvePointerBinding } from '../application/config';
import type { MousePreferences } from '../application/config';
import type { EditorIntent, AppSnapshot } from '../application/interaction';
import type { Hit } from '../application/scene';
import { hitTest } from '../application/scene';
import type { NoteId } from '../core/model';
import type { EditorRuntimeContext } from './context';
import { pointerContextFor } from './pointer-press';
import type { createNoteCommands } from './note-commands';
import type { createPointerNavigation } from './pointer-navigation';

type VelocityWheelState =
  | Readonly<{ kind: 'idle' }>
  | Readonly<{
      kind: 'active';
      remainder: number;
      direction: -1 | 1 | null;
      target: readonly NoteId[];
      fine: boolean;
    }>;

type WheelIntent = Extract<EditorIntent, { type: 'pointer-wheel' }>;

type WheelDependencies = Readonly<{
  getSnapshot(): AppSnapshot;
  mouse(): MousePreferences;
  navigation: Pick<ReturnType<typeof createPointerNavigation>, 'wheel'>;
  notes: Pick<ReturnType<typeof createNoteCommands>, 'changeVelocity'>;
}>;

function sameNoteSet(
  left: readonly NoteId[],
  right: readonly NoteId[],
): boolean {
  return left.length === right.length && left.every((id) => right.includes(id));
}

export function createPointerWheel(
  context: EditorRuntimeContext,
  dependencies: WheelDependencies,
): Readonly<{
  handle(intent: WheelIntent): void;
  reset(): void;
}> {
  let state: VelocityWheelState = Object.freeze({ kind: 'idle' });

  function reset(): void {
    state = Object.freeze({ kind: 'idle' });
  }

  function velocityWheelTargets(hit: Hit | null): readonly NoteId[] | null {
    const noteId =
      hit?.kind === 'note' || hit?.kind === 'velocity-stem' ? hit.id : null;
    if (noteId === null) return null;
    const selection = context.editor.session.selection;
    if (selection.includes(noteId)) {
      const selected = new Set(selection);
      return Object.freeze(
        context.editor.project.notes
          .filter(({ id }) => selected.has(id))
          .map(({ id }) => id),
      );
    }
    return Object.freeze([noteId]);
  }

  function applyVelocityWheel(
    hit: Hit | null,
    fine: boolean,
    delta: number,
  ): void {
    const targets = velocityWheelTargets(hit);
    if (targets === null || targets.length === 0) {
      reset();
      return;
    }
    let active = state;
    if (
      active.kind === 'idle' ||
      active.fine !== fine ||
      !sameNoteSet(active.target, targets)
    )
      active = {
        kind: 'active',
        remainder: 0,
        direction: null,
        target: targets,
        fine,
      };

    const direction: -1 | 1 | null = delta < 0 ? 1 : delta > 0 ? -1 : null;
    let remainder = active.remainder;
    let nextDirection = active.direction;
    if (
      direction !== null &&
      nextDirection !== null &&
      direction !== nextDirection
    )
      remainder = 0;
    if (direction !== null) nextDirection = direction;

    const total =
      remainder - delta / context.initial.interaction.velocityWheelStepPx;
    const steps = Math.trunc(total);
    remainder = total - steps;
    state = Object.freeze({ ...active, remainder, direction: nextDirection });
    if (steps === 0) return;
    const increment = fine ? 1 : context.initial.interaction.velocityKeyStep;
    dependencies.notes.changeVelocity(targets, steps * increment);
  }

  function handle(intent: WheelIntent): void {
    if (context.isGestureActive()) return;
    const scene = dependencies.getSnapshot().scene;
    const hit = hitTest(scene, intent.area, intent.point);
    const mouse = dependencies.mouse();
    const resolved = resolvePointerBinding(mouse, {
      context: pointerContextFor(intent.area, hit),
      trigger: { kind: 'wheel' },
      modifiers: intent.modifiers,
      deltaX: intent.deltaX,
      deltaY: intent.deltaY,
    });
    if (!resolved.ok || resolved.value === null) return;
    const { action, trigger } = resolved.value;
    if (trigger.kind !== 'wheel') return;
    const source = trigger.source;
    if (action.kind !== 'velocity-wheel') reset();
    if (action.kind === 'pan' || action.kind === 'zoom')
      context.suspendFollowPlayback();
    const deltaFor = (axis: 'x' | 'y' | 'y-or-x' | 'xy'): number =>
      axis === 'x'
        ? intent.deltaX
        : axis === 'y'
          ? intent.deltaY
          : axis === 'y-or-x'
            ? intent.deltaY === 0
              ? intent.deltaX
              : intent.deltaY
            : 0;
    if (action.kind === 'velocity-wheel') {
      applyVelocityWheel(hit, action.fine, deltaFor(source));
      return;
    }
    if (action.kind === 'pan' || action.kind === 'zoom')
      dependencies.navigation.wheel(action, source, intent, mouse, scene);
  }

  return Object.freeze({ handle, reset });
}
