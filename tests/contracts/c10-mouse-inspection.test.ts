import { describe, expect, test } from 'vitest';
import {
  createDefaultAppConfig,
  createDefaultMousePreferences,
} from '../../src/composition/defaults';
import {
  inspectMouseBindings,
  allowedPointerContexts,
  isAllowedGestureModifierBinding,
  isAllowedPointerBinding,
  normalizeGestureModifierBindings,
  normalizePointerBindings,
  pointerBindingKeys,
  resolveConfig,
} from '../../src/application/config';
import type {
  ButtonPointerAction,
  ButtonPointerBinding,
  ButtonPointerTrigger,
  GestureModifierBinding,
  MouseBindingConflict,
  PointerBinding,
  PointerContext,
  WheelPointerAction,
  WheelPointerBinding,
  WheelPointerTrigger,
} from '../../src/application/config';
import { deepFreeze } from '../fixtures/project';

const inspect = (
  bindings: readonly PointerBinding[] = [],
  gestureModifiers: readonly GestureModifierBinding[] = [],
) => inspectMouseBindings(deepFreeze(bindings), deepFreeze(gestureModifiers));

const pointerFields = (
  modifiers: PointerBinding['modifiers'] = [],
  context: PointerContext = 'roll-empty',
): Pick<PointerBinding, 'contexts' | 'modifiers'> => ({
  contexts: [context],
  modifiers,
});
const pointer = (
  trigger: ButtonPointerTrigger,
  action: ButtonPointerAction,
  modifiers: PointerBinding['modifiers'] = [],
  context: PointerContext = 'roll-empty',
): ButtonPointerBinding => ({
  ...pointerFields(modifiers, context),
  trigger,
  action,
});
const wheelPointer = (
  trigger: WheelPointerTrigger,
  action: WheelPointerAction,
  modifiers: PointerBinding['modifiers'] = [],
  context: PointerContext = 'roll-empty',
): WheelPointerBinding => ({
  ...pointerFields(modifiers, context),
  trigger,
  action,
});

describe('C10 mouse binding inspection', () => {
  test('reports no unsupported rows or conflicts for defaults', () => {
    const defaults = deepFreeze(createDefaultMousePreferences());
    expect(defaults.bindings).toHaveLength(49);
    expect(defaults.gestureModifiers).toHaveLength(9);
    expect(normalizePointerBindings(defaults.bindings)).toEqual(
      defaults.bindings,
    );
    expect(normalizeGestureModifierBindings(defaults.gestureModifiers)).toEqual(
      defaults.gestureModifiers,
    );
    expect(
      new Set(
        defaults.bindings.map(({ trigger, modifiers, exact, action }) =>
          JSON.stringify([trigger, modifiers, exact === true, action]),
        ),
      ).size,
    ).toBe(defaults.bindings.length);
    expect(
      new Set(
        defaults.gestureModifiers.map(({ modifiers, effect }) =>
          JSON.stringify([modifiers, effect]),
        ),
      ).size,
    ).toBe(defaults.gestureModifiers.length);
    const result = inspect(defaults.bindings, defaults.gestureModifiers);
    expect(result).toEqual({
      unsupportedBindings: [],
      unsupportedGestureModifiers: [],
      conflicts: [],
    });
    expect(Object.isFrozen(result.conflicts)).toBe(true);
    const timelineEdit = defaults.bindings.find(
      (binding) => binding.action.kind === 'edit-timeline-point',
    );
    expect(timelineEdit).toMatchObject({
      contexts: ['timeline-lane', 'time-marker'],
      trigger: { kind: 'click', button: 'right' },
    });
    for (const trigger of [
      { kind: 'click', button: 'right' },
      { kind: 'double-click', button: 'right' },
    ] as const)
      expect(
        allowedPointerContexts(
          deepFreeze({
            trigger,
            action: { kind: 'edit-timeline-point' },
          }),
        ),
      ).toEqual(['timeline-lane', 'time-marker']);
    expect(
      allowedPointerContexts(
        deepFreeze({
          trigger: { kind: 'click', button: 'right' },
          action: { kind: 'loop-clear' },
        }),
      ),
    ).toEqual(['timeline-lane', 'time-marker', 'bar-row', 'loop-edge']);
  });

  test('shares the existing location, trigger, and action allow table', () => {
    const allowedBindings: readonly PointerBinding[] = deepFreeze([
      pointer(
        { kind: 'click', button: 'left' },
        { kind: 'select', operation: 'replace' },
        [],
        'keyboard',
      ),
      wheelPointer(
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
      wheelPointer(
        { kind: 'wheel', source: 'y' },
        { kind: 'zoom', axis: 'time' },
        [],
        'keyboard',
      ),
      wheelPointer(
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
    const defaults = createDefaultAppConfig();
    for (const binding of [
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        action: { kind: 'none' },
      },
      {
        ...allowedBindings[0]!,
        exact: 'true',
      },
    ]) {
      const saved = resolveConfig(
        defaults,
        deepFreeze({ version: 0, mouse: { bindings: [binding] } }),
      );
      expect(saved.config.mouse.bindings).toBe(defaults.mouse.bindings);
      expect(saved.diagnostics).toContainEqual(
        expect.objectContaining({
          path: 'mouse.bindings',
          code: 'InvalidValue',
        }),
      );
    }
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

  test('uses key strength to choose between Ctrl and Meta actions without a conflict', () => {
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
    expect(combinedModifiers.conflicts).toEqual([]);

    const resolvedOverlap = inspect(
      deepFreeze([
        pointer({ kind: 'click', button: 'left' }, { kind: 'menu' }, ['ctrl']),
        pointer(
          { kind: 'click', button: 'left' },
          { kind: 'clear-selection' },
          ['meta'],
        ),
      ] satisfies readonly PointerBinding[]),
    );
    expect(resolvedOverlap.conflicts).toEqual([]);

    const sameKeyConflict = inspect(
      deepFreeze([
        pointer({ kind: 'click', button: 'left' }, { kind: 'menu' }, ['ctrl']),
        pointer(
          { kind: 'click', button: 'left' },
          { kind: 'clear-selection' },
          ['ctrl'],
        ),
      ] satisfies readonly PointerBinding[]),
    );
    expect(
      sameKeyConflict.conflicts.some((conflict) => conflict.kind === 'start'),
    ).toBe(true);
  });

  test('reports component-only wheel conflicts hidden by a diagonal higher source', () => {
    const vertical = inspect(
      deepFreeze([
        wheelPointer(
          { kind: 'wheel', source: 'y' },
          { kind: 'zoom', axis: 'time' },
        ),
        wheelPointer(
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
        wheelPointer(
          { kind: 'wheel', source: 'x' },
          { kind: 'pan', axis: 'time' },
        ),
        wheelPointer(
          { kind: 'wheel', source: 'x' },
          { kind: 'pan', axis: 'pitch' },
        ),
        wheelPointer(
          { kind: 'wheel', source: 'y' },
          { kind: 'zoom', axis: 'time' },
        ),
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

  test('distinguishes click and double-click conflicts after exact matching', () => {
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

    const timelineEditAndDouble = inspect(
      deepFreeze([
        pointer(
          { kind: 'click', button: 'left' },
          { kind: 'edit-timeline-point' },
          [],
          'timeline-lane',
        ),
        pointer(
          { kind: 'double-click', button: 'left' },
          { kind: 'head-scrub' },
          [],
          'timeline-lane',
        ),
      ] satisfies readonly PointerBinding[]),
    );
    expect(
      timelineEditAndDouble.conflicts.some(
        ({ kind }) => kind === 'click-double-click',
      ),
    ).toBe(true);

    const exactDouble = inspect(
      deepFreeze([
        {
          ...pointer(
            { kind: 'click', button: 'left' },
            { kind: 'input-note' },
            ['shift'],
          ),
        },
        {
          ...pointer(
            { kind: 'double-click', button: 'left' },
            { kind: 'command', command: 'undo' },
          ),
          exact: true,
        },
      ] satisfies readonly PointerBinding[]),
    );
    expect(exactDouble.unsupportedBindings).toEqual([]);
    expect(exactDouble.conflicts).toEqual([]);

    const nonExactDouble = inspect(
      deepFreeze([
        pointer({ kind: 'click', button: 'left' }, { kind: 'input-note' }, [
          'shift',
        ]),
        pointer(
          { kind: 'double-click', button: 'left' },
          { kind: 'command', command: 'undo' },
        ),
      ] satisfies readonly PointerBinding[]),
    );
    expect(nonExactDouble.unsupportedBindings).toEqual([]);
    expect(
      nonExactDouble.conflicts.some(
        (conflict) =>
          conflict.kind === 'click-double-click' &&
          conflict.context === 'roll-empty' &&
          conflict.button === 'left' &&
          conflict.modifiers.shift,
      ),
    ).toBe(true);
  });

  test('reports gesture effect conflicts and rejects empty or mismatched assignments', () => {
    const gestureModifiers = deepFreeze([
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
    const conflicts = inspect([], gestureModifiers).conflicts;
    expect(conflicts).toHaveLength(8);
    expect(conflicts[0]).toMatchObject({
      kind: 'gesture',
      scope: 'move',
      gestureModifiers: [0, 1],
    });

    const invalid = deepFreeze([
      {
        scopes: ['marquee'],
        modifiers: ['ctrl'],
        effect: { kind: 'duplicate' },
      },
      {
        scopes: ['move'],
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

  test('validates every included context and scope', () => {
    const allowedOnEveryContext: PointerBinding = {
      contexts: ['roll-empty', 'keyboard'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: [],
      action: { kind: 'input-note' },
    };
    const partlyDisallowedContext: PointerBinding = {
      ...allowedOnEveryContext,
      contexts: ['roll-empty', 'track-row'],
    };
    const emptyContexts: PointerBinding = {
      ...allowedOnEveryContext,
      contexts: [],
    };
    expect(isAllowedPointerBinding(allowedOnEveryContext)).toBe(true);
    expect(isAllowedPointerBinding(partlyDisallowedContext)).toBe(false);
    expect(isAllowedPointerBinding(emptyContexts)).toBe(false);

    const allowedScopes: GestureModifierBinding = {
      scopes: ['input', 'move', 'resize'],
      modifiers: ['alt'],
      effect: { kind: 'snap', value: 'off' },
    };
    const partlyDisallowedScope: GestureModifierBinding = {
      ...allowedScopes,
      scopes: ['input', 'marquee'],
    };
    const emptyScopes: GestureModifierBinding = {
      ...allowedScopes,
      scopes: [],
    };
    expect(isAllowedGestureModifierBinding(allowedScopes)).toBe(true);
    expect(isAllowedGestureModifierBinding(partlyDisallowedScope)).toBe(false);
    expect(isAllowedGestureModifierBinding(emptyScopes)).toBe(false);
  });

  test('reports conflicts only for the overlapping context and scope', () => {
    const pointerConflicts = inspect([
      {
        contexts: ['roll-empty', 'keyboard'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: ['ctrl'],
        action: { kind: 'menu' },
      },
      pointer(
        { kind: 'click', button: 'left' },
        { kind: 'clear-selection' },
        ['ctrl'],
        'roll-empty',
      ),
    ]).conflicts.filter(
      (
        conflict,
      ): conflict is Extract<MouseBindingConflict, { kind: 'start' }> =>
        conflict.kind === 'start',
    );
    expect(pointerConflicts.length).toBeGreaterThan(0);
    expect(
      pointerConflicts.every(
        ({ context, bindings }) =>
          context === 'roll-empty' && bindings.join(',') === '0,1',
      ),
    ).toBe(true);

    const gestureConflicts = inspect(
      [],
      [
        {
          scopes: ['input', 'move'],
          modifiers: ['ctrl'],
          effect: { kind: 'snap', value: 'off' },
        },
        {
          scopes: ['input'],
          modifiers: ['ctrl'],
          effect: { kind: 'snap', value: 'on' },
        },
      ],
    ).conflicts.filter(
      (
        conflict,
      ): conflict is Extract<MouseBindingConflict, { kind: 'gesture' }> =>
        conflict.kind === 'gesture',
    );
    expect(gestureConflicts.length).toBeGreaterThan(0);
    expect(
      gestureConflicts.every(
        ({ scope, gestureModifiers }) =>
          scope === 'input' && gestureModifiers.join(',') === '0,1',
      ),
    ).toBe(true);
  });

  test('enumerates single-key and two-key states for conflicts and shortcut keys', () => {
    const keyedClick: PointerBinding = {
      ...pointer({ kind: 'click', button: 'left' }, { kind: 'menu' }),
      key: 'R',
    };
    const sameInputDifferentAction: PointerBinding = {
      ...keyedClick,
      key: 'r',
      action: { kind: 'clear-selection' },
    };
    const sameKeyConflict = inspect(
      deepFreeze([keyedClick, sameInputDifferentAction]),
    ).conflicts.filter((conflict) => conflict.kind === 'start');
    expect(sameKeyConflict.length).toBeGreaterThan(0);
    expect(
      sameKeyConflict.every(({ modifiers }) => modifiers.keys?.[0] === 'r'),
    ).toBe(true);

    const unusedKey = inspect(
      deepFreeze([
        pointer({ kind: 'click', button: 'left' }, { kind: 'menu' }),
        { ...keyedClick, action: { kind: 'clear-selection' } },
      ] satisfies readonly PointerBinding[]),
    );
    expect(unusedKey.conflicts).toEqual([]);

    const clickInput: PointerBinding = {
      contexts: ['roll-empty'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: [],
      key: 'r',
      action: { kind: 'input-note' },
    };
    const doubleCommand: PointerBinding = {
      ...clickInput,
      trigger: { kind: 'double-click', button: 'left' },
      key: 'S',
      action: { kind: 'command', command: 'duplicate' },
    };
    const clickDoubleConflicts = inspect(
      deepFreeze([clickInput, doubleCommand]),
    ).conflicts.filter((conflict) => conflict.kind === 'click-double-click');
    expect(
      clickDoubleConflicts.some(
        (conflict) =>
          conflict.kind === 'click-double-click' &&
          conflict.modifiers.keys?.join(',') === 'r,s',
      ),
    ).toBe(true);
    expect(pointerBindingKeys([clickInput, doubleCommand], [])).toEqual([
      'r',
      's',
    ]);
  });

  test('normalizes each assignment without changing row count or order', () => {
    const pointerInput: readonly PointerBinding[] = deepFreeze([
      {
        contexts: ['keyboard', 'roll-empty', 'keyboard'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: ['meta', 'ctrl', 'meta'],
        action: { kind: 'input-note' },
      },
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: ['ctrl'],
        action: { kind: 'input-note' },
      },
    ]);
    const normalizedPointers = normalizePointerBindings(pointerInput);
    expect(normalizedPointers).toEqual([
      {
        contexts: ['roll-empty', 'keyboard'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: ['ctrl', 'meta'],
        action: { kind: 'input-note' },
      },
      pointerInput[1],
    ]);
    expect(normalizedPointers).toHaveLength(pointerInput.length);
    expect(normalizePointerBindings(normalizedPointers)).toEqual(
      normalizedPointers,
    );
    expect(pointerInput[0]?.contexts).toEqual([
      'keyboard',
      'roll-empty',
      'keyboard',
    ]);
    expect(Object.isFrozen(normalizedPointers[0]?.contexts)).toBe(true);

    const gestureInput: readonly GestureModifierBinding[] = deepFreeze([
      {
        scopes: ['resize', 'input', 'resize'],
        modifiers: ['meta', 'ctrl', 'meta'],
        effect: { kind: 'snap', value: 'off' },
      },
      {
        scopes: ['input'],
        modifiers: ['ctrl'],
        effect: { kind: 'snap', value: 'off' },
      },
    ]);
    const normalizedGestures = normalizeGestureModifierBindings(gestureInput);
    expect(normalizedGestures).toEqual([
      {
        scopes: ['input', 'resize'],
        modifiers: ['ctrl', 'meta'],
        effect: { kind: 'snap', value: 'off' },
      },
      gestureInput[1],
    ]);
    expect(normalizedGestures).toHaveLength(gestureInput.length);
    expect(normalizeGestureModifierBindings(normalizedGestures)).toEqual(
      normalizedGestures,
    );
    expect(gestureInput[0]?.scopes).toEqual(['resize', 'input', 'resize']);
    expect(Object.isFrozen(normalizedGestures[0]?.scopes)).toBe(true);
  });
});
