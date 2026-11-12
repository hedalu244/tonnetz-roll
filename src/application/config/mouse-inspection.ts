import type {
  GestureModifierBinding,
  GestureModifierScope,
  PointerBinding,
  PointerButton,
  PointerContext,
  ShortcutCommand,
} from './config';
import { deepFreeze } from './deep-freeze';
import {
  isAllowedGestureModifierBinding,
  isAllowedPointerBinding,
} from './mouse-binding-rules';
import {
  hasGestureConflict,
  hasPointerConflict,
  normalizedBindingKey,
  resolvePointerCandidates,
  same,
  selectGestureCandidates,
  selectPointerCandidates,
  uniqueBindingKeys,
  type IndexedGestureBinding,
  type IndexedPointerBinding,
  type PointerInputTrigger,
  type PointerModifiers,
} from './mouse-binding-matcher';

export type MouseBindingConflict =
  | Readonly<{
      kind: 'start';
      context: PointerContext;
      trigger: PointerInputTrigger;
      wheel: 'x' | 'y' | 'xy' | null;
      modifiers: PointerModifiers;
      bindings: readonly number[];
    }>
  | Readonly<{
      kind: 'click-double-click';
      context: PointerContext;
      button: PointerButton;
      modifiers: PointerModifiers;
      bindings: readonly number[];
    }>
  | Readonly<{
      kind: 'gesture';
      scope: GestureModifierScope;
      modifiers: PointerModifiers;
      gestureModifiers: readonly number[];
    }>;

export type MouseBindingInspection = Readonly<{
  unsupportedBindings: readonly number[];
  unsupportedGestureModifiers: readonly number[];
  conflicts: readonly MouseBindingConflict[];
}>;

const modifierState = (
  mask: number,
  keys: readonly string[] = [],
): PointerModifiers => ({
  ctrl: Boolean(mask & 1),
  shift: Boolean(mask & 2),
  alt: Boolean(mask & 4),
  meta: Boolean(mask & 8),
  ...(keys.length ? { keys } : {}),
});

function keyStates(keys: readonly string[]): readonly (readonly string[])[] {
  const states: string[][] = [[]];
  for (let index = 0; index < keys.length; index += 1) {
    states.push([keys[index]!]);
    for (let next = index + 1; next < keys.length; next += 1)
      states.push([keys[index]!, keys[next]!]);
  }
  return states;
}

const pointerRows = (
  candidates: readonly IndexedPointerBinding[],
): readonly number[] =>
  [...new Set(candidates.map(({ index }) => index))].sort((a, b) => a - b);

function inspectPointerConflicts(
  bindings: readonly IndexedPointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
): MouseBindingConflict[] {
  const conflicts: MouseBindingConflict[] = [];
  const inputs: {
    context: PointerContext;
    trigger: PointerInputTrigger;
  }[] = [];
  for (const { binding } of bindings) {
    for (const context of binding.contexts) {
      const trigger: PointerInputTrigger =
        'button' in binding.trigger
          ? { kind: binding.trigger.kind, button: binding.trigger.button }
          : { kind: 'wheel' };
      if (
        !inputs.some(
          (input) => input.context === context && same(input.trigger, trigger),
        )
      )
        inputs.push({ context, trigger });
    }
  }

  for (const { context, trigger } of inputs) {
    const keys = uniqueBindingKeys(
      bindings.flatMap(({ binding }) => {
        if (
          !binding.contexts.includes(context) ||
          binding.trigger.kind !== trigger.kind ||
          (trigger.kind !== 'wheel' &&
            binding.trigger.kind !== 'wheel' &&
            !same(binding.trigger, trigger))
        )
          return [];
        const key = normalizedBindingKey(binding.key);
        return key === null ? [] : [key];
      }),
    );
    const wheelInputs =
      trigger.kind === 'wheel'
        ? [
            { wheel: 'y' as const, deltaX: 0, deltaY: 1 },
            { wheel: 'x' as const, deltaX: 1, deltaY: 0 },
            { wheel: 'xy' as const, deltaX: 1, deltaY: 1 },
          ]
        : [{ wheel: null, deltaX: 1, deltaY: 1 }];
    for (const wheelInput of wheelInputs)
      for (const keysForState of keyStates(keys))
        for (let mask = 0; mask < 16; mask += 1) {
          const modifiers = modifierState(mask, keysForState);
          const candidates = selectPointerCandidates(bindings, {
            context,
            trigger,
            modifiers,
            deltaX: wheelInput.deltaX,
            deltaY: wheelInput.deltaY,
          });
          if (!hasPointerConflict(candidates)) continue;
          conflicts.push({
            kind: 'start',
            context,
            trigger,
            wheel: wheelInput.wheel,
            modifiers,
            bindings: pointerRows(candidates),
          });
        }
  }

  const clickInputs: { context: PointerContext; button: PointerButton }[] = [];
  for (const { binding } of bindings) {
    for (const context of binding.contexts) {
      const trigger = binding.trigger;
      if (
        !('button' in trigger) ||
        (trigger.kind !== 'click' && trigger.kind !== 'double-click')
      )
        continue;
      const clickButton = trigger.button;
      if (
        !clickInputs.some(
          (input) => input.context === context && input.button === clickButton,
        )
      )
        clickInputs.push({ context, button: clickButton });
    }
  }
  const mutatingClickKinds = new Set([
    'input-note',
    'delete-note',
    'rename-track',
    'reorder-track',
    'toggle-track-visibility',
    'toggle-track-solo',
    'solo-track',
    'show-only-track',
  ]);
  const mutatingCommands = new Set<ShortcutCommand>([
    'open-project',
    'delete-selection',
    'undo',
    'redo',
    'toggle-edit-track-mute',
    'toggle-edit-track-solo',
    'transpose-up',
    'transpose-down',
    'transpose-octave-up',
    'transpose-octave-down',
    'move-selection-left',
    'move-selection-right',
    'shorten-selection',
    'lengthen-selection',
    'velocity-up',
    'velocity-down',
    'velocity-up-fine',
    'velocity-down-fine',
    'quantize-selection',
    'split-at-head',
    'join-selection',
    'move-selection-to-edit-track',
    'cut',
    'paste',
    'duplicate',
  ]);
  for (const { context, button } of clickInputs) {
    const keys = uniqueBindingKeys(
      bindings.flatMap(({ binding }) => {
        if (
          !binding.contexts.includes(context) ||
          !('button' in binding.trigger) ||
          binding.trigger.button !== button ||
          !['click', 'double-click'].includes(binding.trigger.kind)
        )
          return [];
        const key = normalizedBindingKey(binding.key);
        return key === null ? [] : [key];
      }),
    );
    for (const keysForState of keyStates(keys))
      for (let mask = 0; mask < 16; mask += 1) {
        const modifiers = modifierState(mask, keysForState);
        const clickResolution = resolvePointerCandidates(
          bindings,
          gestureModifiers,
          {
            context,
            trigger: { kind: 'click', button },
            modifiers,
          },
        );
        const doubleResolution = resolvePointerCandidates(
          bindings,
          gestureModifiers,
          {
            context,
            trigger: { kind: 'double-click', button },
            modifiers,
          },
        );
        if (
          clickResolution.kind !== 'resolved' ||
          doubleResolution.kind !== 'resolved'
        )
          continue;
        const clickAction = clickResolution.value.action;
        const mutatesProjectOrTrack =
          mutatingClickKinds.has(clickAction.kind) ||
          (clickAction.kind === 'command' &&
            mutatingCommands.has(clickAction.command));
        const requiresImmediateRelease =
          clickAction.kind === 'menu' ||
          (clickAction.kind === 'command' &&
            ['save-project', 'save-project-as', 'open-project'].includes(
              clickAction.command,
            ));
        if (!mutatesProjectOrTrack && !requiresImmediateRelease) continue;
        conflicts.push({
          kind: 'click-double-click',
          context,
          button,
          modifiers,
          bindings: pointerRows([
            ...clickResolution.candidates,
            ...doubleResolution.candidates,
          ]),
        });
      }
  }
  return conflicts;
}

function inspectGestureConflicts(
  bindings: readonly IndexedGestureBinding[],
): MouseBindingConflict[] {
  const conflicts: MouseBindingConflict[] = [];
  for (const scope of [
    'input',
    'move',
    'resize',
    'marquee',
    'time-range',
  ] as const) {
    const keys = uniqueBindingKeys(
      bindings.flatMap(({ binding }) => {
        if (!binding.scopes.includes(scope)) return [];
        const key = normalizedBindingKey(binding.key);
        return key === null ? [] : [key];
      }),
    );
    for (const keysForState of keyStates(keys))
      for (let mask = 0; mask < 16; mask += 1) {
        const modifiers = modifierState(mask, keysForState);
        const groups = selectGestureCandidates(
          bindings,
          scope,
          modifiers,
          [],
          [],
        );
        const conflictingRows = groups
          .filter(hasGestureConflict)
          .flatMap(({ candidates }) => candidates.map(({ index }) => index));
        if (!conflictingRows.length) continue;
        conflicts.push({
          kind: 'gesture',
          scope,
          modifiers,
          gestureModifiers: [...new Set(conflictingRows)].sort((a, b) => a - b),
        });
      }
  }
  return conflicts;
}

export function inspectMouseBindings(
  bindings: readonly PointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
): MouseBindingInspection {
  const unsupportedBindings = bindings.flatMap((binding, index) =>
    isAllowedPointerBinding(binding) ? [] : [index],
  );
  const unsupportedGestureModifiers = gestureModifiers.flatMap(
    (binding, index) =>
      isAllowedGestureModifierBinding(binding) ? [] : [index],
  );
  const supportedBindings = bindings.flatMap((binding, index) =>
    isAllowedPointerBinding(binding)
      ? binding.contexts.map((context) => ({
          binding: { ...binding, contexts: [context] },
          index,
        }))
      : [],
  );
  const supportedGestureModifiers = gestureModifiers.flatMap(
    (binding, index) =>
      isAllowedGestureModifierBinding(binding)
        ? binding.scopes.map((scope) => ({
            binding: { ...binding, scopes: [scope] },
            index,
          }))
        : [],
  );
  return deepFreeze({
    unsupportedBindings,
    unsupportedGestureModifiers,
    conflicts: [
      ...inspectPointerConflicts(
        supportedBindings,
        supportedGestureModifiers.map(({ binding }) => binding),
      ),
      ...inspectGestureConflicts(supportedGestureModifiers),
    ],
  });
}
