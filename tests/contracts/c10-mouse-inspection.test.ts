import { describe, expect, test } from 'vitest';
import { createDefaultMousePreferences } from '../../src/composition/defaults';
import {
  inspectMouseBindings,
  isAllowedGestureModifierBinding,
  isAllowedPointerBinding,
} from '../../src/application/config';
import type {
  GestureModifierBinding,
  MouseBindingConflict,
  PointerBinding,
} from '../../src/application/config';
import { deepFreeze } from '../fixtures/project';

const inspect = (
  bindings: readonly PointerBinding[] = [],
  gestureModifiers: readonly GestureModifierBinding[] = [],
) => inspectMouseBindings(deepFreeze(bindings), deepFreeze(gestureModifiers));

const pointer = (
  trigger: PointerBinding['trigger'],
  action: PointerBinding['action'],
  modifiers: PointerBinding['modifiers'] = [],
  context: PointerBinding['context'] = 'roll-empty',
): PointerBinding => ({ context, trigger, action, modifiers });

describe('C10 mouse binding inspection', () => {
  test('reports no unsupported rows or conflicts for defaults', () => {
    const defaults = deepFreeze(createDefaultMousePreferences());
    const result = inspect(defaults.bindings, defaults.gestureModifiers);
    expect(result).toEqual({
      unsupportedBindings: [],
      unsupportedGestureModifiers: [],
      conflicts: [],
    });
    expect(Object.isFrozen(result.conflicts)).toBe(true);
  });

  test('shares the existing location, trigger, and action allow table', () => {
    const allowedBindings: readonly PointerBinding[] = deepFreeze([
      pointer(
        { kind: 'click', button: 'left' },
        { kind: 'select', operation: 'replace' },
        [],
        'keyboard',
      ),
      pointer(
        { kind: 'wheel', source: 'xy' },
        { kind: 'pan', axis: 'both' },
        [],
        'roll-empty',
      ),
      pointer(
        { kind: 'click', button: 'left' },
        { kind: 'command', command: 'undo' },
      ),
    ]);
    const disallowedBindings: readonly PointerBinding[] = deepFreeze([
      pointer(
        { kind: 'drag', button: 'left' },
        { kind: 'marquee' },
        [],
        'keyboard',
      ),
      pointer(
        { kind: 'wheel', source: 'y' },
        { kind: 'zoom', axis: 'time' },
        [],
        'keyboard',
      ),
      pointer(
        { kind: 'wheel', source: 'xy' },
        { kind: 'zoom', axis: 'pitch' },
        [],
        'roll-empty',
      ),
      pointer(
        { kind: 'drag', button: 'left' },
        { kind: 'velocity-curve' },
        [],
        'note-body',
      ),
      pointer(
        { kind: 'drag', button: 'left' },
        { kind: 'command', command: 'undo' },
        [],
        'roll-empty',
      ),
      pointer(
        { kind: 'click', button: 'right' },
        { kind: 'menu' },
        [],
        'track-row',
      ),
    ]);

    expect(allowedBindings.every(isAllowedPointerBinding)).toBe(true);
    expect(
      disallowedBindings.every((binding) => !isAllowedPointerBinding(binding)),
    ).toBe(true);
    expect(inspect(disallowedBindings).unsupportedBindings).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
  });

  test('reports start conflicts for every active state and the contributing rows', () => {
    const bindings = deepFreeze([
      pointer({ kind: 'click', button: 'left' }, { kind: 'menu' }, ['ctrl']),
      pointer({ kind: 'click', button: 'left' }, { kind: 'clear-selection' }, [
        'ctrl',
      ]),
    ] satisfies readonly PointerBinding[]);
    const result = inspect(bindings);
    const conflicts = result.conflicts.filter(
      (
        conflict,
      ): conflict is Extract<MouseBindingConflict, { kind: 'start' }> =>
        conflict.kind === 'start',
    );
    expect(conflicts).toHaveLength(8);
    expect(
      conflicts.map(
        ({ modifiers }) =>
          (modifiers.ctrl ? 1 : 0) |
          (modifiers.shift ? 2 : 0) |
          (modifiers.alt ? 4 : 0) |
          (modifiers.meta ? 8 : 0),
      ),
    ).toEqual([1, 3, 5, 7, 9, 11, 13, 15]);
    expect(
      conflicts.every(({ bindings: rows }) => rows.join(',') === '0,1'),
    ).toBe(true);
  });

  test('does not conflict equal Ctrl and Meta actions and allows a specific overlap to win', () => {
    const independent = inspect(
      deepFreeze([
        pointer({ kind: 'click', button: 'left' }, { kind: 'menu' }, ['ctrl']),
        pointer({ kind: 'click', button: 'left' }, { kind: 'menu' }, ['meta']),
      ] satisfies readonly PointerBinding[]),
    );
    expect(independent.conflicts).toEqual([]);

    const combinedModifiers = inspect(
      deepFreeze([
        pointer({ kind: 'click', button: 'left' }, { kind: 'menu' }, ['ctrl']),
        pointer(
          { kind: 'click', button: 'left' },
          { kind: 'clear-selection' },
          ['meta'],
        ),
      ] satisfies readonly PointerBinding[]),
    );
    const combinedConflicts = combinedModifiers.conflicts.filter(
      (
        conflict,
      ): conflict is Extract<MouseBindingConflict, { kind: 'start' }> =>
        conflict.kind === 'start',
    );
    expect(combinedConflicts).toHaveLength(4);
    expect(
      combinedConflicts.map(
        ({ modifiers }) =>
          (modifiers.ctrl ? 1 : 0) |
          (modifiers.shift ? 2 : 0) |
          (modifiers.alt ? 4 : 0) |
          (modifiers.meta ? 8 : 0),
      ),
    ).toEqual([9, 11, 13, 15]);
    expect(
      combinedConflicts.every(({ bindings: rows }) => rows.join(',') === '0,1'),
    ).toBe(true);

    const resolvedOverlap = inspect(
      deepFreeze([
        pointer({ kind: 'click', button: 'left' }, { kind: 'menu' }, ['ctrl']),
        pointer(
          { kind: 'click', button: 'left' },
          { kind: 'clear-selection' },
          ['shift'],
        ),
        pointer({ kind: 'click', button: 'left' }, { kind: 'none' }, [
          'ctrl',
          'shift',
        ]),
      ] satisfies readonly PointerBinding[]),
    );
    expect(resolvedOverlap.conflicts).toEqual([]);
  });

  test('reports component-only wheel conflicts hidden by a diagonal higher source', () => {
    const vertical = inspect(
      deepFreeze([
        pointer({ kind: 'wheel', source: 'y' }, { kind: 'zoom', axis: 'time' }),
        pointer(
          { kind: 'wheel', source: 'y' },
          { kind: 'zoom', axis: 'pitch' },
        ),
      ] satisfies readonly PointerBinding[]),
    );
    expect(
      vertical.conflicts.some(
        (conflict) => conflict.kind === 'start' && conflict.wheel === 'y',
      ),
    ).toBe(true);

    const shadowed = inspect(
      deepFreeze([
        pointer({ kind: 'wheel', source: 'x' }, { kind: 'pan', axis: 'time' }),
        pointer({ kind: 'wheel', source: 'x' }, { kind: 'pan', axis: 'pitch' }),
        pointer({ kind: 'wheel', source: 'y' }, { kind: 'zoom', axis: 'time' }),
      ] satisfies readonly PointerBinding[]),
    );
    expect(
      shadowed.conflicts.find(
        (conflict) => conflict.kind === 'start' && conflict.wheel === 'x',
      ),
    ).toMatchObject({ bindings: [0, 1] });
    expect(
      shadowed.conflicts.some(
        (conflict) => conflict.kind === 'start' && conflict.wheel === 'xy',
      ),
    ).toBe(false);
  });

  test('distinguishes mutating click and menu conflicts from defaults and no-op doubles', () => {
    const defaults = deepFreeze(createDefaultMousePreferences());
    expect(
      inspect(defaults.bindings).conflicts.some(
        ({ kind }) => kind === 'click-double-click',
      ),
    ).toBe(false);

    const inputAndDelete = inspect(
      deepFreeze([
        pointer({ kind: 'click', button: 'left' }, { kind: 'input-note' }),
        pointer(
          { kind: 'double-click', button: 'left' },
          { kind: 'command', command: 'undo' },
        ),
      ] satisfies readonly PointerBinding[]),
    );
    expect(
      inputAndDelete.conflicts.filter(
        ({ kind }) => kind === 'click-double-click',
      ),
    ).toHaveLength(16);

    const menuAndDouble = inspect(
      deepFreeze([
        pointer({ kind: 'click', button: 'right' }, { kind: 'menu' }),
        pointer(
          { kind: 'double-click', button: 'right' },
          { kind: 'input-note' },
        ),
      ] satisfies readonly PointerBinding[]),
    );
    expect(
      menuAndDouble.conflicts.some(({ kind }) => kind === 'click-double-click'),
    ).toBe(true);

    const noOpDouble = inspect(
      deepFreeze([
        pointer({ kind: 'click', button: 'left' }, { kind: 'input-note' }),
        pointer({ kind: 'double-click', button: 'left' }, { kind: 'none' }),
      ] satisfies readonly PointerBinding[]),
    );
    expect(noOpDouble.conflicts).toEqual([]);
  });

  test('reports gesture effect conflicts and rejects empty or mismatched assignments', () => {
    const gestureModifiers = deepFreeze([
      {
        scope: 'move',
        modifiers: ['ctrl'],
        effect: { kind: 'axis', value: 'time' },
      },
      {
        scope: 'move',
        modifiers: ['ctrl'],
        effect: { kind: 'axis', value: 'pitch' },
      },
    ] satisfies readonly GestureModifierBinding[]);
    const conflicts = inspect([], gestureModifiers).conflicts;
    expect(conflicts).toHaveLength(8);
    expect(conflicts[0]).toMatchObject({
      kind: 'gesture',
      scope: 'move',
      gestureModifiers: [0, 1],
    });

    const invalid = deepFreeze([
      {
        scope: 'marquee',
        modifiers: ['ctrl'],
        effect: { kind: 'duplicate' },
      },
      {
        scope: 'move',
        modifiers: [],
        effect: { kind: 'axis', value: 'time' },
      },
    ] satisfies readonly GestureModifierBinding[]);
    expect(invalid.every(isAllowedGestureModifierBinding)).toBe(false);
    expect(inspect([], invalid).unsupportedGestureModifiers).toEqual([0, 1]);
  });

  test('orders input rows and modifier states deterministically without duplicate conflicts', () => {
    const bindings = deepFreeze([
      pointer({ kind: 'click', button: 'left' }, { kind: 'menu' }, ['ctrl']),
      pointer({ kind: 'click', button: 'left' }, { kind: 'clear-selection' }, [
        'ctrl',
      ]),
      pointer({ kind: 'click', button: 'left' }, { kind: 'menu' }, ['ctrl']),
    ] satisfies readonly PointerBinding[]);
    const conflicts = inspect(bindings).conflicts.filter(
      (
        conflict,
      ): conflict is Extract<MouseBindingConflict, { kind: 'start' }> =>
        conflict.kind === 'start',
    );
    const stateMasks = conflicts.map(
      ({ modifiers }) =>
        (modifiers.ctrl ? 1 : 0) |
        (modifiers.shift ? 2 : 0) |
        (modifiers.alt ? 4 : 0) |
        (modifiers.meta ? 8 : 0),
    );
    expect(stateMasks).toEqual([1, 3, 5, 7, 9, 11, 13, 15]);
    expect(new Set(stateMasks).size).toBe(stateMasks.length);
    expect(
      conflicts.every(({ bindings: rows }) => rows.join(',') === '0,1,2'),
    ).toBe(true);

    const orderedInputs = inspect(
      deepFreeze([
        pointer(
          { kind: 'click', button: 'left' },
          { kind: 'menu' },
          [],
          'note-body',
        ),
        pointer(
          { kind: 'click', button: 'left' },
          { kind: 'menu' },
          [],
          'roll-empty',
        ),
        pointer(
          { kind: 'click', button: 'left' },
          { kind: 'select', operation: 'replace' },
          [],
          'note-body',
        ),
        pointer(
          { kind: 'click', button: 'left' },
          { kind: 'clear-selection' },
          [],
          'roll-empty',
        ),
      ] satisfies readonly PointerBinding[]),
    ).conflicts.filter(
      (
        conflict,
      ): conflict is Extract<MouseBindingConflict, { kind: 'start' }> =>
        conflict.kind === 'start',
    );
    expect(
      orderedInputs
        .slice(0, 16)
        .every(({ context }) => context === 'note-body'),
    ).toBe(true);
    expect(
      orderedInputs.slice(16).every(({ context }) => context === 'roll-empty'),
    ).toBe(true);
  });
});
