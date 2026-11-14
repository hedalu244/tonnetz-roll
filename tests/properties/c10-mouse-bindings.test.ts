import fc from 'fast-check';
import { expect, test } from 'vitest';
import { createDefaultMousePreferences } from '../../src/composition/defaults';
import {
  inspectMouseBindings,
  normalizeGestureModifierBindings,
  normalizePointerBindings,
  resolveGestureOptions as resolveGestureOptionsFromMouse,
  resolvePointerBinding as resolvePointerBindingFromMouse,
} from '../../src/application/config';
import type {
  GestureModifierBinding,
  GestureModifierScope,
  MouseBindingConflict,
  PointerBinding,
  PointerBindingInput,
  PointerContext,
  PointerModifiers,
} from '../../src/application/config';
import { deepFreeze } from '../fixtures/project';

const contexts: readonly PointerContext[] = [
  'roll-empty',
  'note-body',
  'note-left-edge',
  'note-right-edge',
  'velocity-tip',
  'velocity-background',
  'timeline-lane',
  'time-marker',
  'bar-row',
  'loop-edge',
  'keyboard',
  'tonnetz-node',
  'track-row',
  'track-visibility',
  'track-solo',
  'active-gesture',
];
const scopes: readonly GestureModifierScope[] = [
  'input',
  'move',
  'resize',
  'marquee',
  'time-range',
];
const modifierKeys = ['ctrl', 'shift', 'alt', 'meta'] as const;
const modifierStates: readonly PointerModifiers[] = Array.from(
  { length: 16 },
  (_, mask) =>
    deepFreeze({
      ctrl: (mask & 1) !== 0,
      shift: (mask & 2) !== 0,
      alt: (mask & 4) !== 0,
      meta: (mask & 8) !== 0,
    }),
);
const buttons = ['left', 'middle', 'right'] as const;
const wheelDeltas = [
  { deltaX: 1, deltaY: 0 },
  { deltaX: 0, deltaY: 1 },
  { deltaX: 1, deltaY: 1 },
] as const;

const defaults = createDefaultMousePreferences();
const resolvePointerBinding = (
  bindings: readonly PointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
  input: PointerBindingInput,
) =>
  resolvePointerBindingFromMouse(
    { ...defaults, bindings, gestureModifiers },
    input,
  );
const resolveGestureOptions = (
  gestureModifiers: readonly GestureModifierBinding[],
  input: Parameters<typeof resolveGestureOptionsFromMouse>[1],
) => resolveGestureOptionsFromMouse({ ...defaults, gestureModifiers }, input);
const expandedDefaults = defaults.bindings.flatMap((binding) =>
  binding.contexts.map((context) => ({ ...binding, contexts: [context] })),
);
const expandedGestureDefaults = defaults.gestureModifiers.flatMap((binding) =>
  binding.scopes.map((scope) => ({ ...binding, scopes: [scope] })),
);

function groupPointerRows(
  bindings: readonly PointerBinding[],
): PointerBinding[] {
  const grouped = new Map<string, PointerBinding>();
  for (const binding of bindings) {
    const key = JSON.stringify([
      binding.trigger,
      binding.modifiers,
      binding.key,
      binding.exact === true,
      binding.action,
    ]);
    const previous = grouped.get(key);
    if (previous) {
      grouped.set(key, {
        ...previous,
        contexts: [...previous.contexts, ...binding.contexts],
      });
    } else {
      grouped.set(key, { ...binding, contexts: [...binding.contexts] });
    }
  }
  return [...grouped.values()];
}

function groupGestureRows(
  bindings: readonly GestureModifierBinding[],
): GestureModifierBinding[] {
  const grouped = new Map<string, GestureModifierBinding>();
  for (const binding of bindings) {
    const key = JSON.stringify([
      binding.modifiers,
      binding.key,
      binding.effect,
    ]);
    const previous = grouped.get(key);
    if (previous) {
      grouped.set(key, {
        ...previous,
        scopes: [...previous.scopes, ...binding.scopes],
      });
    } else {
      grouped.set(key, { ...binding, scopes: [...binding.scopes] });
    }
  }
  return [...grouped.values()];
}

function pointerInputs(): readonly PointerBindingInput[] {
  return contexts.flatMap((context) => [
    ...(['click', 'double-click', 'drag', 'press'] as const).flatMap((kind) =>
      buttons.flatMap((button) =>
        modifierStates.map((modifiers) =>
          deepFreeze({
            context,
            trigger: { kind, button },
            modifiers,
          }),
        ),
      ),
    ),
    ...wheelDeltas.flatMap(({ deltaX, deltaY }) =>
      modifierStates.map((modifiers) =>
        deepFreeze({
          context,
          trigger: { kind: 'wheel' as const },
          modifiers,
          deltaX,
          deltaY,
        }),
      ),
    ),
  ]);
}

function conflictSignatures(
  conflicts: readonly MouseBindingConflict[],
  bindings: readonly PointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
): string[] {
  return conflicts
    .map((conflict) => {
      if (conflict.kind === 'gesture') {
        const rows = conflict.gestureModifiers
          .map((index) => gestureModifiers[index])
          .map((binding) =>
            JSON.stringify({ ...binding, scopes: [conflict.scope] }),
          )
          .sort();
        return JSON.stringify({ ...conflict, gestureModifiers: rows });
      }
      const rows = conflict.bindings
        .map((index) => bindings[index])
        .map((binding) =>
          JSON.stringify({ ...binding, contexts: [conflict.context] }),
        )
        .sort();
      return JSON.stringify({ ...conflict, bindings: rows });
    })
    .sort();
}

test('grouping default pointer places preserves every resolution', () => {
  fc.assert(
    fc.property(
      fc.array(fc.boolean(), {
        minLength: expandedDefaults.length,
        maxLength: expandedDefaults.length,
      }),
      fc.array(fc.boolean(), {
        minLength: expandedDefaults.length,
        maxLength: expandedDefaults.length,
      }),
      (includeRows, exactRows) => {
        const ungrouped = deepFreeze(
          expandedDefaults.flatMap((binding, index) =>
            includeRows[index]
              ? [
                  {
                    ...binding,
                    ...(exactRows[index] ? { exact: true } : {}),
                  },
                ]
              : [],
          ),
        );
        const grouped = deepFreeze(groupPointerRows(ungrouped));
        for (const input of pointerInputs()) {
          expect(
            resolvePointerBinding(grouped, defaults.gestureModifiers, input),
          ).toEqual(
            resolvePointerBinding(ungrouped, defaults.gestureModifiers, input),
          );
        }
      },
    ),
    { numRuns: 20 },
  );
});

test('grouping default gesture scopes preserves every option result', () => {
  const baseAxes = ['free', 'dominant', 'initial', 'time', 'pitch'] as const;
  const selectionOperations = ['replace', 'add', 'remove', 'toggle'] as const;
  fc.assert(
    fc.property(
      fc.array(fc.boolean(), {
        minLength: expandedGestureDefaults.length,
        maxLength: expandedGestureDefaults.length,
      }),
      fc.boolean(),
      fc.constantFrom(...baseAxes),
      fc.constantFrom(...selectionOperations),
      (includeRows, snapEnabled, baseAxis, baseSelectionOperation) => {
        const ungrouped = deepFreeze(
          expandedGestureDefaults.filter((_, index) => includeRows[index]),
        );
        const grouped = deepFreeze(groupGestureRows(ungrouped));
        for (const scope of scopes) {
          for (const modifiers of modifierStates) {
            for (let consumed = 0; consumed < 16; consumed += 1) {
              const consumedModifiers = modifierKeys.filter(
                (_, index) => (consumed & (1 << index)) !== 0,
              );
              const input = deepFreeze({
                scope,
                modifiers,
                consumedModifiers,
                snapEnabled,
                baseAxis,
                baseSelectionOperation,
              });
              expect(resolveGestureOptions(grouped, input)).toEqual(
                resolveGestureOptions(ungrouped, input),
              );
            }
          }
        }
      },
    ),
    { numRuns: 20 },
  );
});

test('inspection conflicts keep the same places, scopes, inputs, and states', () => {
  fc.assert(
    fc.property(
      fc.array(fc.boolean(), {
        minLength: expandedDefaults.length,
        maxLength: expandedDefaults.length,
      }),
      fc.array(fc.boolean(), {
        minLength: expandedGestureDefaults.length,
        maxLength: expandedGestureDefaults.length,
      }),
      (includePointerRows, includeGestureRows) => {
        const ungroupedPointers = deepFreeze([
          ...expandedDefaults.filter((_, index) => includePointerRows[index]),
          {
            contexts: ['roll-empty'],
            trigger: { kind: 'click', button: 'left' },
            modifiers: ['ctrl'],
            action: { kind: 'menu' },
          },
          {
            contexts: ['roll-empty'],
            trigger: { kind: 'click', button: 'left' },
            modifiers: ['ctrl'],
            action: { kind: 'clear-selection' },
          },
        ] satisfies readonly PointerBinding[]);
        const ungroupedGestures = deepFreeze([
          ...expandedGestureDefaults.filter(
            (_, index) => includeGestureRows[index],
          ),
          {
            scopes: ['move'],
            modifiers: ['ctrl'],
            effect: { kind: 'axis', value: 'time' },
          },
          {
            scopes: ['move'],
            modifiers: ['ctrl'],
            effect: { kind: 'axis', value: 'pitch' },
          },
        ] satisfies readonly GestureModifierBinding[]);
        const groupedPointers = deepFreeze(groupPointerRows(ungroupedPointers));
        const groupedGestures = deepFreeze(groupGestureRows(ungroupedGestures));
        const groupedInspection = inspectMouseBindings(
          groupedPointers,
          groupedGestures,
        );
        const ungroupedInspection = inspectMouseBindings(
          ungroupedPointers,
          ungroupedGestures,
        );

        expect(
          conflictSignatures(
            groupedInspection.conflicts,
            groupedPointers,
            groupedGestures,
          ),
        ).toEqual(
          conflictSignatures(
            ungroupedInspection.conflicts,
            ungroupedPointers,
            ungroupedGestures,
          ),
        );
        expect(groupedInspection.conflicts.length).toBeGreaterThan(0);
      },
    ),
    { numRuns: 20 },
  );
});

test('pointer binding order does not change resolution or inspected conflicts', () => {
  fc.assert(
    fc.property(
      fc.array(fc.boolean(), {
        minLength: expandedDefaults.length,
        maxLength: expandedDefaults.length,
      }),
      fc.array(fc.boolean(), {
        minLength: expandedDefaults.length,
        maxLength: expandedDefaults.length,
      }),
      fc.shuffledSubarray(
        expandedDefaults.map((_, index) => index),
        {
          minLength: expandedDefaults.length,
          maxLength: expandedDefaults.length,
        },
      ),
      (includeRows, exactRows, permutation) => {
        const bindings = deepFreeze(
          expandedDefaults.flatMap((binding, index) =>
            includeRows[index]
              ? [
                  {
                    ...binding,
                    ...(exactRows[index] ? { exact: true } : {}),
                  },
                ]
              : [],
          ),
        );
        const permuted = deepFreeze(
          permutation.flatMap((index) =>
            includeRows[index]
              ? [
                  {
                    ...expandedDefaults[index]!,
                    ...(exactRows[index] ? { exact: true } : {}),
                  },
                ]
              : [],
          ),
        );
        for (const input of pointerInputs())
          expect(
            resolvePointerBinding(bindings, defaults.gestureModifiers, input),
          ).toEqual(
            resolvePointerBinding(permuted, defaults.gestureModifiers, input),
          );

        const originalInspection = inspectMouseBindings(
          bindings,
          defaults.gestureModifiers,
        );
        const permutedInspection = inspectMouseBindings(
          permuted,
          defaults.gestureModifiers,
        );
        expect(
          conflictSignatures(
            originalInspection.conflicts,
            bindings,
            defaults.gestureModifiers,
          ),
        ).toEqual(
          conflictSignatures(
            permutedInspection.conflicts,
            permuted,
            defaults.gestureModifiers,
          ),
        );
      },
    ),
    { numRuns: 10 },
  );
});

test('normalizers are idempotent and preserve row count and order', () => {
  fc.assert(
    fc.property(
      fc.array(fc.boolean(), {
        minLength: defaults.bindings.length,
        maxLength: defaults.bindings.length,
      }),
      fc.array(fc.boolean(), {
        minLength: defaults.bindings.length,
        maxLength: defaults.bindings.length,
      }),
      fc.array(fc.boolean(), {
        minLength: defaults.gestureModifiers.length,
        maxLength: defaults.gestureModifiers.length,
      }),
      (includePointerRows, exactRows, includeGestureRows) => {
        const pointerInput = deepFreeze(
          defaults.bindings.flatMap((binding, index) => {
            if (!includePointerRows[index]) return [];
            const candidate = { ...binding };
            delete candidate.exact;
            return [
              {
                ...candidate,
                contexts: [
                  ...binding.contexts.slice().reverse(),
                  ...binding.contexts,
                ],
                modifiers: [
                  ...binding.modifiers.slice().reverse(),
                  ...binding.modifiers,
                ],
                ...(exactRows[index] ? { exact: true } : {}),
              },
            ];
          }),
        );
        const gestureInput = deepFreeze(
          defaults.gestureModifiers
            .filter((_, index) => includeGestureRows[index])
            .map((binding) => ({
              ...binding,
              scopes: [...binding.scopes.slice().reverse(), ...binding.scopes],
              modifiers: [
                ...binding.modifiers.slice().reverse(),
                ...binding.modifiers,
              ],
            })),
        );
        const normalizedPointers = normalizePointerBindings(pointerInput);
        const normalizedGestures =
          normalizeGestureModifierBindings(gestureInput);

        expect(normalizedPointers).toHaveLength(pointerInput.length);
        expect(normalizedGestures).toHaveLength(gestureInput.length);
        expect(
          normalizedPointers.map(({ action, trigger, exact }) => [
            action,
            trigger,
            exact === true,
          ]),
        ).toEqual(
          pointerInput.map(({ action, trigger, exact }) => [
            action,
            trigger,
            exact === true,
          ]),
        );
        expect(normalizedGestures.map(({ effect }) => effect)).toEqual(
          gestureInput.map(({ effect }) => effect),
        );
        expect(normalizePointerBindings(normalizedPointers)).toEqual(
          normalizedPointers,
        );
        expect(normalizeGestureModifierBindings(normalizedGestures)).toEqual(
          normalizedGestures,
        );
      },
    ),
    { numRuns: 40 },
  );
});

test('keyed assignment grouping and row order preserve resolution and inspection', () => {
  const keys = [
    [],
    ['Space'],
    ['r'],
    ['s'],
    ['Space', 'r'],
    ['Space', 's'],
    ['r', 's'],
  ] as const;
  const pointerRows: readonly PointerBinding[] = [
    {
      contexts: ['roll-empty'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: [],
      action: { kind: 'menu' },
    },
    {
      contexts: ['note-body'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: [],
      action: { kind: 'menu' },
    },
    {
      contexts: ['note-body'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: [],
      action: { kind: 'move-note' },
    },
  ];
  const gestureRows: readonly GestureModifierBinding[] = [
    {
      scopes: ['move'],
      modifiers: ['ctrl'],
      effect: { kind: 'snap', value: 'off' },
    },
    {
      scopes: ['resize'],
      modifiers: ['ctrl'],
      effect: { kind: 'snap', value: 'off' },
    },
    {
      scopes: ['move'],
      modifiers: ['alt'],
      effect: { kind: 'snap', value: 'off' },
    },
  ];
  const modifierStates: readonly PointerModifiers[] = Array.from(
    { length: 16 },
    (_, mask) => ({
      ctrl: (mask & 1) !== 0,
      shift: (mask & 2) !== 0,
      alt: (mask & 4) !== 0,
      meta: (mask & 8) !== 0,
    }),
  );

  fc.assert(
    fc.property(
      fc.array(fc.constantFrom(undefined, 'Space', 'r', 's'), {
        minLength: pointerRows.length,
        maxLength: pointerRows.length,
      }),
      fc.array(fc.constantFrom(undefined, 'Space', 'r', 's'), {
        minLength: gestureRows.length,
        maxLength: gestureRows.length,
      }),
      (pointerKeys, gestureKeys) => {
        const pointers = deepFreeze(
          pointerRows.map((binding, index) => ({
            ...binding,
            ...(pointerKeys[index] === undefined
              ? {}
              : { key: pointerKeys[index] }),
          })),
        );
        const gestures = deepFreeze(
          gestureRows.map((binding, index) => ({
            ...binding,
            ...(gestureKeys[index] === undefined
              ? {}
              : { key: gestureKeys[index] }),
          })),
        );
        const groupedPointers = deepFreeze(groupPointerRows(pointers));
        const groupedGestures = deepFreeze(groupGestureRows(gestures));
        const reversedPointers = deepFreeze([...pointers].reverse());
        const reversedGestures = deepFreeze([...gestures].reverse());
        const pointerVariants = [
          [groupedPointers, groupedGestures],
          [pointers, gestures],
          [reversedPointers, reversedGestures],
        ] as const;

        for (const context of ['roll-empty', 'note-body'] as const)
          for (const trigger of [
            { kind: 'click', button: 'left' },
            { kind: 'double-click', button: 'left' },
            { kind: 'drag', button: 'left' },
          ] as const)
            for (const modifiers of modifierStates)
              for (const pressedKeys of keys) {
                const input = deepFreeze({
                  context,
                  trigger,
                  modifiers: {
                    ...modifiers,
                    ...(pressedKeys.length ? { keys: pressedKeys } : {}),
                  },
                });
                const expected = resolvePointerBinding(
                  pointerVariants[0][0],
                  pointerVariants[0][1],
                  input,
                );
                expect(
                  resolvePointerBinding(
                    pointerVariants[1][0],
                    pointerVariants[1][1],
                    input,
                  ),
                ).toEqual(expected);
                expect(
                  resolvePointerBinding(
                    pointerVariants[2][0],
                    pointerVariants[2][1],
                    input,
                  ),
                ).toEqual(expected);
              }

        const gestureInput = (
          scope: 'move' | 'resize',
          modifiers: PointerModifiers,
          keysPressed: readonly string[],
        ) =>
          deepFreeze({
            scope,
            modifiers: {
              ...modifiers,
              ...(keysPressed.length ? { keys: keysPressed } : {}),
            },
            consumedModifiers: [],
            consumedKeys: [],
            snapEnabled: true,
            baseAxis: 'free' as const,
            baseSelectionOperation: 'replace' as const,
          });
        for (const scope of ['move', 'resize'] as const)
          for (const modifiers of modifierStates)
            for (const pressedKeys of keys) {
              const input = gestureInput(scope, modifiers, pressedKeys);
              const expected = resolveGestureOptions(
                pointerVariants[0][1],
                input,
              );
              expect(
                resolveGestureOptions(pointerVariants[1][1], input),
              ).toEqual(expected);
              expect(
                resolveGestureOptions(pointerVariants[2][1], input),
              ).toEqual(expected);
            }

        const signatures = pointerVariants.map(
          ([currentPointers, currentGestures]) =>
            conflictSignatures(
              inspectMouseBindings(currentPointers, currentGestures).conflicts,
              currentPointers,
              currentGestures,
            ),
        );
        expect(signatures[1]).toEqual(signatures[0]);
        expect(signatures[2]).toEqual(signatures[0]);
      },
    ),
    { numRuns: 30 },
  );
});
