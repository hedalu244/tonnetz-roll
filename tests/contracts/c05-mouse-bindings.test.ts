import { describe, expect, test } from 'vitest';
import { createDefaultMousePreferences } from '../../src/composition/defaults';
import {
  isAllowedGestureModifierBinding,
  isAllowedPointerBinding,
  normalizeBindingKey,
  pointerButtonMask,
  resolveGestureOptions as resolveGestureOptionsFromMouse,
  resolvePointerBinding as resolvePointerBindingFromMouse,
} from '../../src/application/config';
import type {
  ButtonPointerAction,
  GestureModifierBinding,
  PointerBinding,
  PointerBindingInput,
} from '../../src/application/config';
import { deepFreeze } from '../fixtures/project';

const bindings = createDefaultMousePreferences().bindings;
const gestureModifiers = createDefaultMousePreferences().gestureModifiers;
const defaultMouse = createDefaultMousePreferences();
const resolvePointerBinding = (
  pointerBindings: readonly PointerBinding[],
  modifiers: readonly GestureModifierBinding[],
  input: PointerBindingInput,
) =>
  resolvePointerBindingFromMouse(
    { ...defaultMouse, bindings: pointerBindings, gestureModifiers: modifiers },
    input,
  );
const resolveGestureOptions = (
  modifiers: readonly GestureModifierBinding[],
  input: Parameters<typeof resolveGestureOptionsFromMouse>[1],
) =>
  resolveGestureOptionsFromMouse(
    { ...defaultMouse, gestureModifiers: modifiers },
    input,
  );
const resolve = (
  context: Parameters<typeof resolvePointerBinding>[2]['context'],
  trigger: Parameters<typeof resolvePointerBinding>[2]['trigger'],
  modifiers: Partial<
    Parameters<typeof resolvePointerBinding>[2]['modifiers']
  > = {},
  deltaX = 0,
  deltaY = 0,
) =>
  resolvePointerBinding(
    bindings,
    gestureModifiers,
    deepFreeze({
      context,
      trigger,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        ...modifiers,
      },
      deltaX,
      deltaY,
    }),
  );

describe('C05 mouse binding resolution', () => {
  test('maps pointer buttons to their DOM buttons masks', () => {
    expect(pointerButtonMask('left')).toBe(1);
    expect(pointerButtonMask('right')).toBe(2);
    expect(pointerButtonMask('middle')).toBe(4);
  });

  test('selects a stable wheel source for equal zoom actions regardless of row order', () => {
    const x: PointerBinding = {
      contexts: ['roll-empty'],
      trigger: { kind: 'wheel', source: 'x' },
      modifiers: [],
      action: { kind: 'zoom', axis: 'time' },
    };
    const y: PointerBinding = {
      contexts: ['roll-empty'],
      trigger: { kind: 'wheel', source: 'y' },
      modifiers: [],
      action: { kind: 'zoom', axis: 'time' },
    };
    const input = deepFreeze({
      context: 'roll-empty' as const,
      trigger: { kind: 'wheel' as const },
      modifiers: { ctrl: false, shift: false, alt: false, meta: false },
      deltaX: 2,
      deltaY: 5,
    });
    expect(resolvePointerBinding([x, y], [], input)).toMatchObject({
      ok: true,
      value: {
        action: { kind: 'zoom', axis: 'time' },
        trigger: { source: 'x' },
      },
    });
    expect(resolvePointerBinding([y, x], [], input)).toMatchObject({
      ok: true,
      value: {
        action: { kind: 'zoom', axis: 'time' },
        trigger: { source: 'x' },
      },
    });
  });

  test('counts duplicated modifier keys once when selecting the strongest combination', () => {
    const duplicateCtrl: PointerBinding = {
      contexts: ['roll-empty'],
      trigger: { kind: 'click', button: 'middle' },
      modifiers: ['ctrl', 'ctrl'],
      action: { kind: 'command', command: 'undo' },
    };
    const shift: PointerBinding = {
      contexts: ['roll-empty'],
      trigger: { kind: 'click', button: 'middle' },
      modifiers: ['shift'],
      action: { kind: 'input-note' },
    };
    const result = resolvePointerBinding(
      deepFreeze([duplicateCtrl, shift]),
      [],
      deepFreeze({
        context: 'roll-empty' as const,
        trigger: { kind: 'click' as const, button: 'middle' as const },
        modifiers: { ctrl: true, shift: true, alt: false, meta: false },
        deltaX: 0,
        deltaY: 0,
      }),
    );

    expect(result).toMatchObject({
      ok: true,
      value: { action: { kind: 'input-note' } },
    });
  });

  test.each([
    ['roll-empty', { kind: 'drag', button: 'left' }, {}, 'input-note'],
    ['roll-empty', { kind: 'drag', button: 'left' }, { ctrl: true }, 'marquee'],
    ['roll-empty', { kind: 'drag', button: 'right' }, {}, 'marquee'],
    ['roll-empty', { kind: 'click', button: 'right' }, {}, 'menu'],
    ['note-left-edge', { kind: 'drag', button: 'left' }, {}, 'resize-left'],
    ['note-right-edge', { kind: 'drag', button: 'left' }, {}, 'resize-right'],
  ] as const)(
    'resolves %s pointer bindings',
    (context, trigger, modifiers, kind) => {
      const result = resolve(context, trigger, modifiers);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value?.action.kind).toBe(kind);
    },
  );

  test('allows move-note on time markers and resolves the default left drag there', () => {
    const binding = defaultMouse.bindings.find(
      ({ action }) => action.kind === 'move-note',
    );
    expect(binding?.contexts).toEqual(['note-body', 'time-marker']);
    expect(
      binding === undefined ? false : isAllowedPointerBinding(binding),
    ).toBe(true);
    const result = resolve('time-marker', {
      kind: 'drag',
      button: 'left',
    });
    expect(result).toMatchObject({
      ok: true,
      value: { action: { kind: 'move-note' } },
    });
  });

  test('pans the Tonnetz on pitch and its own horizontal axis by default middle drag', () => {
    const middleDrag = { kind: 'drag', button: 'middle' } as const;
    expect(resolve('tonnetz-node', middleDrag)).toMatchObject({
      ok: true,
      value: { action: { kind: 'pan', axis: 'tonnetz-both' } },
    });
    expect(resolve('keyboard', middleDrag)).toMatchObject({
      ok: true,
      value: { action: { kind: 'pan', axis: 'pitch' } },
    });
    expect(resolve('roll-empty', middleDrag)).toMatchObject({
      ok: true,
      value: { action: { kind: 'pan', axis: 'both' } },
    });

    const action = { kind: 'pan', axis: 'tonnetz-both' } as const;
    const drag = (contexts: PointerBinding['contexts']) =>
      deepFreeze({ contexts, modifiers: [], trigger: middleDrag, action });
    const wheel = (source: 'x' | 'y' | 'y-or-x' | 'xy') =>
      deepFreeze({
        contexts: ['tonnetz-node'] as const,
        modifiers: [],
        trigger: { kind: 'wheel', source } as const,
        action,
      });
    expect(isAllowedPointerBinding(drag(['tonnetz-node']))).toBe(true);
    expect(isAllowedPointerBinding(drag(['keyboard']))).toBe(false);
    expect(isAllowedPointerBinding(drag(['roll-empty']))).toBe(false);
    expect(isAllowedPointerBinding(wheel('xy'))).toBe(true);
    for (const source of ['x', 'y', 'y-or-x'] as const)
      expect(isAllowedPointerBinding(wheel(source))).toBe(false);
  });

  test.each([
    ['roll-empty', {}, 0, 1, 'pan', 'pitch', 'y'],
    ['roll-empty', {}, 1, 0, 'pan', 'time', 'x'],
    ['roll-empty', { shift: true }, 1, 1, 'pan', 'time', 'y-or-x'],
    ['roll-empty', { ctrl: true }, 0, 1, 'zoom', 'time', 'y'],
    ['roll-empty', { ctrl: true }, 1, 0, 'pan', 'time', 'x'],
    [
      'roll-empty',
      { ctrl: true, shift: true },
      1,
      1,
      'zoom',
      'pitch',
      'y-or-x',
    ],
    ['keyboard', {}, 0, 1, 'pan', 'pitch', 'y'],
    ['keyboard', {}, 1, 0, undefined, undefined, undefined],
    ['keyboard', { shift: true }, 1, 1, 'pan', 'pitch', 'y'],
    ['keyboard', { ctrl: true }, 1, 1, 'zoom', 'pitch', 'y-or-x'],
    ['keyboard', { ctrl: true, shift: true }, 1, 1, 'zoom', 'pitch', 'y-or-x'],
    ['tonnetz-node', {}, 0, 1, 'pan', 'pitch', 'y'],
    ['tonnetz-node', {}, 1, 0, 'pan', 'tonnetz-x', 'x'],
    ['tonnetz-node', { shift: true }, 1, 1, 'pan', 'tonnetz-x', 'y-or-x'],
    ['tonnetz-node', { ctrl: true }, 1, 1, 'zoom', 'pitch', 'y-or-x'],
  ] as const)(
    'resolves %s wheel source and action',
    (context, modifiers, deltaX, deltaY, kind, axis, source) => {
      const result = resolve(
        context,
        { kind: 'wheel' },
        modifiers,
        deltaX,
        deltaY,
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      if (kind === undefined) {
        expect(result.value).toBeNull();
        return;
      }
      expect(result.value?.action.kind).toBe(kind);
      expect(result.value?.trigger).toEqual({ kind: 'wheel', source });
      if (
        axis &&
        (result.value?.action.kind === 'pan' ||
          result.value?.action.kind === 'zoom')
      )
        expect(result.value.action.axis).toBe(axis);
    },
  );

  test('preserves start-time selection, time range, and solo defaults', () => {
    expect(
      resolve('roll-empty', { kind: 'click', button: 'left' }, { ctrl: true }),
    ).toMatchObject({ ok: true, value: { action: { kind: 'input-note' } } });
    expect(
      resolve(
        'note-body',
        { kind: 'click', button: 'left' },
        { ctrl: true, shift: true },
      ),
    ).toMatchObject({
      ok: true,
      value: { action: { kind: 'select', operation: 'toggle' } },
    });
    expect(
      resolve(
        'note-left-edge',
        { kind: 'click', button: 'left' },
        { shift: true },
      ),
    ).toMatchObject({
      ok: true,
      value: { action: { kind: 'select', operation: 'toggle' } },
    });
    expect(
      resolve(
        'note-right-edge',
        { kind: 'drag', button: 'left' },
        { shift: true },
      ),
    ).toMatchObject({ ok: true, value: null });
    expect(
      resolve('keyboard', { kind: 'click', button: 'left' }, { ctrl: true }),
    ).toMatchObject({
      ok: true,
      value: { action: { kind: 'select', operation: 'replace' } },
    });
    expect(
      resolve(
        'keyboard',
        { kind: 'click', button: 'left' },
        { ctrl: true, shift: true },
      ),
    ).toMatchObject({
      ok: true,
      value: { action: { kind: 'select', operation: 'add' } },
    });
    expect(
      resolve('keyboard', { kind: 'drag', button: 'left' }, { meta: true }),
    ).toMatchObject({ ok: true, value: { action: { kind: 'input-note' } } });
    expect(
      resolve(
        'timeline-lane',
        { kind: 'drag', button: 'left' },
        { ctrl: true },
      ),
    ).toMatchObject({ ok: true, value: { action: { kind: 'time-range' } } });
    expect(
      resolve('track-solo', { kind: 'click', button: 'left' }, { alt: true }),
    ).toMatchObject({ ok: true, value: { action: { kind: 'solo-track' } } });
  });

  test('resolves gesture modifiers by specificity and preserves base options', () => {
    const modifiers = createDefaultMousePreferences().gestureModifiers;
    const resolved = resolveGestureOptions(
      modifiers,
      deepFreeze({
        scope: 'move',
        modifiers: { ctrl: true, shift: true, alt: false, meta: false },
        consumedModifiers: [],
        snapEnabled: true,
        baseAxis: 'time',
        baseSelectionOperation: 'replace',
      }),
    );
    expect(resolved).toEqual({
      ok: true,
      value: {
        duplicate: true,
        axis: 'dominant',
        snap: true,
        selectionOperation: 'replace',
      },
    });
    expect(
      resolve('time-marker', { kind: 'drag', button: 'right' }, {}),
    ).toMatchObject({ ok: true, value: { action: { kind: 'loop-range' } } });
    const consumed = resolveGestureOptions(
      modifiers,
      deepFreeze({
        scope: 'move',
        modifiers: { ctrl: true, shift: false, alt: false, meta: false },
        consumedModifiers: ['ctrl'],
        snapEnabled: true,
        baseAxis: 'pitch',
        baseSelectionOperation: 'add',
      }),
    );
    expect(consumed).toEqual({
      ok: true,
      value: {
        duplicate: false,
        axis: 'pitch',
        snap: true,
        selectionOperation: 'add',
      },
    });
    const selection = resolveGestureOptions(
      modifiers,
      deepFreeze({
        scope: 'marquee',
        modifiers: { ctrl: true, shift: true, alt: false, meta: false },
        consumedModifiers: [],
        snapEnabled: true,
        baseAxis: 'free',
        baseSelectionOperation: 'replace',
      }),
    );
    expect(selection).toEqual({
      ok: true,
      value: {
        duplicate: false,
        axis: 'free',
        snap: true,
        selectionOperation: 'add',
      },
    });
  });

  test('keeps Ctrl and Meta independent while composing different gesture effects', () => {
    const preferences = createDefaultMousePreferences();
    const bindings = [
      { scopes: ['move'], modifiers: ['ctrl'], effect: { kind: 'duplicate' } },
      {
        scopes: ['move'],
        modifiers: ['meta'],
        effect: { kind: 'snap', value: 'off' },
      },
    ] as const;
    const resolveMove = (ctrl: boolean, meta: boolean) =>
      resolveGestureOptions(
        bindings,
        deepFreeze({
          scope: 'move',
          modifiers: { ctrl, meta, shift: false, alt: false },
          consumedModifiers: [],
          snapEnabled: true,
          baseAxis: preferences.editing.moveAxis,
          baseSelectionOperation: 'replace',
        }),
      );

    expect(resolveMove(true, false)).toMatchObject({
      ok: true,
      value: { duplicate: true, snap: true },
    });
    expect(resolveMove(false, true)).toMatchObject({
      ok: true,
      value: { duplicate: false, snap: false },
    });
    expect(resolveMove(true, true)).toMatchObject({
      ok: true,
      value: { duplicate: true, snap: false },
    });
  });

  test('prefers the strongest modifier key for equal-specificity actions and is order independent', () => {
    const shift: PointerBinding = {
      contexts: ['note-body'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: ['shift'],
      action: { kind: 'select', operation: 'replace' },
    };
    const ctrl: PointerBinding = {
      contexts: ['note-body'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: ['ctrl'],
      action: { kind: 'select', operation: 'toggle' },
    };
    const input = deepFreeze({
      context: 'note-body' as const,
      trigger: { kind: 'click' as const, button: 'left' as const },
      modifiers: { ctrl: true, shift: true, alt: false, meta: false },
    });
    for (const candidates of [
      [shift, ctrl],
      [ctrl, shift],
    ] as const)
      expect(
        resolvePointerBinding(deepFreeze(candidates), [], input),
      ).toMatchObject({
        ok: true,
        value: {
          action: { kind: 'select', operation: 'replace' },
          consumedModifiers: ['shift'],
        },
      });
  });

  test('uses specificity before key strength, conflicts only for the same key set, and unions same-action keys', () => {
    const ctrlAlt: PointerBinding = {
      contexts: ['note-body'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: ['ctrl', 'alt'],
      action: { kind: 'select', operation: 'replace' },
    };
    const shift: PointerBinding = {
      contexts: ['note-body'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: ['shift'],
      action: { kind: 'select', operation: 'toggle' },
    };
    const input = deepFreeze({
      context: 'note-body' as const,
      trigger: { kind: 'click' as const, button: 'left' as const },
      modifiers: { ctrl: true, shift: true, alt: true, meta: false },
    });
    expect(resolvePointerBinding([shift, ctrlAlt], [], input)).toMatchObject({
      ok: true,
      value: {
        action: { kind: 'select', operation: 'replace' },
        consumedModifiers: ['ctrl', 'alt'],
      },
    });

    const ctrl: PointerBinding = {
      ...ctrlAlt,
      modifiers: ['ctrl'],
    };
    const meta: PointerBinding = {
      ...ctrlAlt,
      modifiers: ['meta'],
      action: { kind: 'select', operation: 'toggle' },
    };
    expect(
      resolvePointerBinding([meta, ctrl], [], {
        ...input,
        modifiers: { ctrl: true, shift: false, alt: false, meta: true },
      }),
    ).toMatchObject({
      ok: true,
      value: {
        action: { kind: 'select', operation: 'replace' },
        consumedModifiers: ['ctrl'],
      },
    });
    expect(
      resolvePointerBinding(
        [ctrl, { ...ctrl, action: { kind: 'select', operation: 'toggle' } }],
        [],
        {
          ...input,
          modifiers: { ctrl: true, shift: false, alt: false, meta: false },
        },
      ),
    ).toMatchObject({
      ok: false,
      error: { code: 'ConflictingPointerBinding' },
    });
    expect(
      resolvePointerBinding(
        [ctrl, { ...meta, action: { kind: 'select', operation: 'replace' } }],
        [],
        {
          ...input,
          modifiers: { ctrl: true, shift: false, alt: false, meta: true },
        },
      ),
    ).toMatchObject({
      ok: true,
      value: { consumedModifiers: ['ctrl', 'meta'] },
    });
  });

  test('exact bindings allow only consumed and operation-specific auxiliary modifiers', () => {
    const resize: PointerBinding = {
      contexts: ['note-left-edge'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: [],
      exact: true,
      action: { kind: 'resize-left' },
    };
    const snap: GestureModifierBinding = {
      scopes: ['resize'],
      modifiers: ['alt'],
      effect: { kind: 'snap', value: 'off' },
    };
    expect(
      resolvePointerBinding(
        [resize],
        [snap],
        deepFreeze({
          context: 'note-left-edge',
          trigger: { kind: 'drag', button: 'left' },
          modifiers: { ctrl: false, shift: false, alt: true, meta: false },
        }),
      ),
    ).toMatchObject({
      ok: true,
      value: { action: { kind: 'resize-left' }, consumedModifiers: [] },
    });
    expect(
      resolvePointerBinding([resize], [snap], {
        context: 'note-left-edge',
        trigger: { kind: 'drag', button: 'left' },
        modifiers: { ctrl: true, shift: false, alt: false, meta: false },
      }),
    ).toEqual({ ok: true, value: null });

    const click: PointerBinding = {
      contexts: ['note-body'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: [],
      action: { kind: 'select', operation: 'replace' },
    };
    const exactDrag: PointerBinding = {
      contexts: ['note-body'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: ['ctrl'],
      exact: true,
      action: { kind: 'move-note' },
    };
    expect(
      resolvePointerBinding([click, exactDrag], [], {
        context: 'note-body',
        trigger: { kind: 'drag', button: 'left' },
        modifiers: { ctrl: true, shift: true, alt: false, meta: false },
      }),
    ).toEqual({ ok: true, value: null });

    const deleteNote: PointerBinding = {
      contexts: ['note-body'],
      trigger: { kind: 'double-click', button: 'left' },
      modifiers: [],
      exact: true,
      action: { kind: 'delete-note' },
    };
    expect(
      resolvePointerBinding([deleteNote], [], {
        context: 'note-body',
        trigger: { kind: 'double-click', button: 'left' },
        modifiers: { ctrl: false, shift: false, alt: true, meta: false },
      }),
    ).toEqual({ ok: true, value: null });
  });

  test('applies wheel source priority before key strength and checks auxiliary scope permission', () => {
    const diagonal: PointerBinding = {
      contexts: ['roll-empty'],
      trigger: { kind: 'wheel', source: 'y-or-x' },
      modifiers: [],
      action: { kind: 'pan', axis: 'time' },
    };
    const vertical: PointerBinding = {
      contexts: ['roll-empty'],
      trigger: { kind: 'wheel', source: 'y' },
      modifiers: [],
      action: { kind: 'pan', axis: 'pitch' },
    };
    expect(
      resolvePointerBinding(
        [vertical, diagonal],
        [],
        deepFreeze({
          context: 'roll-empty',
          trigger: { kind: 'wheel' },
          modifiers: { ctrl: false, shift: false, alt: false, meta: false },
          deltaX: 1,
          deltaY: 1,
        }),
      ),
    ).toMatchObject({
      ok: true,
      value: {
        action: { kind: 'pan', axis: 'time' },
        trigger: { kind: 'wheel', source: 'y-or-x' },
      },
    });

    const invalid: GestureModifierBinding = {
      scopes: ['marquee'],
      modifiers: ['ctrl'],
      effect: { kind: 'snap', value: 'off' },
    };
    expect(isAllowedGestureModifierBinding(invalid)).toBe(false);
  });

  test('chooses the strongest auxiliary effect and rejects a same-key conflict', () => {
    const add: GestureModifierBinding = {
      scopes: ['marquee'],
      modifiers: ['shift'],
      effect: { kind: 'selection', operation: 'add' },
    };
    const toggle: GestureModifierBinding = {
      scopes: ['marquee'],
      modifiers: ['ctrl'],
      effect: { kind: 'selection', operation: 'toggle' },
    };
    const input = deepFreeze({
      scope: 'marquee' as const,
      modifiers: { ctrl: true, shift: true, alt: false, meta: false },
      consumedModifiers: [],
      snapEnabled: true,
      baseAxis: 'free' as const,
      baseSelectionOperation: 'replace' as const,
    });
    expect(resolveGestureOptions([toggle, add], input)).toMatchObject({
      ok: true,
      value: { selectionOperation: 'add' },
    });
    expect(
      resolveGestureOptions(
        [
          { ...add, modifiers: ['ctrl', 'shift'] },
          { ...toggle, modifiers: ['ctrl', 'shift'] },
        ],
        input,
      ),
    ).toMatchObject({
      ok: false,
      error: { code: 'ConflictingPointerBinding' },
    });
  });

  test('resolves a binding only at its included contexts and scopes', () => {
    const binding: PointerBinding = {
      contexts: ['roll-empty', 'keyboard'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: [],
      action: { kind: 'input-note' },
    };
    expect(
      resolvePointerBinding([binding], [], {
        context: 'keyboard',
        trigger: { kind: 'drag', button: 'left' },
        modifiers: { ctrl: false, shift: false, alt: false, meta: false },
      }),
    ).toMatchObject({ ok: true, value: { action: { kind: 'input-note' } } });
    expect(
      resolvePointerBinding([binding], [], {
        context: 'tonnetz-node',
        trigger: { kind: 'drag', button: 'left' },
        modifiers: { ctrl: false, shift: false, alt: false, meta: false },
      }),
    ).toMatchObject({ ok: true, value: null });

    const scoped = [
      {
        scopes: ['input', 'move'] as const,
        modifiers: ['ctrl'] as const,
        effect: { kind: 'snap', value: 'off' } as const,
      },
    ];
    const resolveScope = (scope: 'input' | 'resize') =>
      resolveGestureOptions(scoped, {
        scope,
        modifiers: { ctrl: true, shift: false, alt: false, meta: false },
        consumedModifiers: [],
        snapEnabled: true,
        baseAxis: 'free',
        baseSelectionOperation: 'replace',
      });
    expect(resolveScope('input')).toMatchObject({
      ok: true,
      value: { snap: false },
    });
    expect(resolveScope('resize')).toMatchObject({
      ok: true,
      value: { snap: true },
    });
  });

  test('normalizes and resolves one non-modifier key with shared specificity and strength', () => {
    expect(normalizeBindingKey(' ')).toEqual({ ok: true, value: 'Space' });
    expect(normalizeBindingKey('R')).toEqual({ ok: true, value: 'r' });
    expect(normalizeBindingKey('ArrowUp')).toEqual({
      ok: true,
      value: 'ArrowUp',
    });
    for (const key of ['Shift', 'Dead', ''])
      expect(normalizeBindingKey(key).ok).toBe(false);

    const bind = (
      key: string | undefined,
      modifiers: PointerBinding['modifiers'],
      action: ButtonPointerAction,
    ): PointerBinding => ({
      contexts: ['roll-empty'],
      trigger: { kind: 'click', button: 'left' },
      modifiers,
      ...(key === undefined ? {} : { key }),
      action,
    });
    const input = (
      modifiers: Partial<PointerBindingInput['modifiers']> = {},
      keys: readonly string[] = [],
    ): PointerBindingInput =>
      deepFreeze({
        context: 'roll-empty',
        trigger: { kind: 'click', button: 'left' },
        modifiers: {
          ctrl: false,
          shift: false,
          alt: false,
          meta: false,
          ...modifiers,
          ...(keys.length ? { keys } : {}),
        },
      });
    const panTime = { kind: 'pan', axis: 'time' } as const;
    const panPitch = { kind: 'pan', axis: 'pitch' } as const;
    const space = bind(' ', [], panTime);
    expect(
      resolvePointerBinding([space], [], input({}, ['Space'])),
    ).toMatchObject({
      ok: true,
      value: { action: panTime, consumedKeys: ['Space'] },
    });
    expect(resolvePointerBinding([space], [], input())).toMatchObject({
      ok: true,
      value: null,
    });

    const ctrl = bind(undefined, ['ctrl'], panPitch);
    expect(
      resolvePointerBinding(
        [space, ctrl],
        [],
        input({ ctrl: true }, ['Space']),
      ),
    ).toMatchObject({
      ok: true,
      value: {
        action: panPitch,
        consumedModifiers: ['ctrl'],
        consumedKeys: [],
      },
    });

    const letter = bind('r', [], panPitch);
    for (const rows of [
      [space, letter],
      [letter, space],
    ] as const)
      expect(
        resolvePointerBinding(rows, [], input({}, ['R', ' '])),
      ).toMatchObject({
        ok: true,
        value: { action: panTime, consumedKeys: ['Space'] },
      });

    const ctrlSpace = bind('Space', ['ctrl'], panTime);
    const ctrlShift = bind(undefined, ['ctrl', 'shift'], panPitch);
    expect(
      resolvePointerBinding(
        [ctrlSpace, ctrlShift],
        [],
        input({ ctrl: true, shift: true }, ['Space']),
      ),
    ).toMatchObject({ ok: true, value: { action: panPitch } });

    const menu = bind('r', [], { kind: 'menu' });
    const clear = bind('R', [], { kind: 'clear-selection' });
    expect(
      resolvePointerBinding([menu, clear], [], input({}, ['R'])),
    ).toMatchObject({
      ok: false,
      error: { code: 'ConflictingPointerBinding' },
    });

    const exactMove: PointerBinding = {
      contexts: ['note-body'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: [],
      key: 'Space',
      exact: true,
      action: { kind: 'move-note' },
    };
    expect(
      resolvePointerBinding(
        [exactMove],
        [],
        deepFreeze({
          context: 'note-body',
          trigger: { kind: 'drag', button: 'left' },
          modifiers: {
            ctrl: false,
            shift: false,
            alt: false,
            meta: false,
            keys: ['Space', 'R'],
          },
        }),
      ),
    ).toMatchObject({ ok: true, value: null });

    const duplicateR: GestureModifierBinding = {
      scopes: ['move'],
      modifiers: [],
      key: 'r',
      effect: { kind: 'duplicate' },
    };
    expect(
      resolvePointerBinding(
        [exactMove],
        [duplicateR],
        deepFreeze({
          context: 'note-body',
          trigger: { kind: 'drag', button: 'left' },
          modifiers: {
            ctrl: false,
            shift: false,
            alt: false,
            meta: false,
            keys: ['Space', 'R'],
          },
        }),
      ),
    ).toMatchObject({
      ok: true,
      value: { action: { kind: 'move-note' }, consumedKeys: ['Space'] },
    });

    const auxiliaryInput = deepFreeze({
      scope: 'move' as const,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space', 'R'],
      },
      consumedModifiers: [],
      consumedKeys: ['Space'],
      snapEnabled: true,
      baseAxis: 'free' as const,
      baseSelectionOperation: 'replace' as const,
    });
    const snapSpace: GestureModifierBinding = {
      scopes: ['move'],
      modifiers: [],
      key: 'Space',
      effect: { kind: 'snap', value: 'on' },
    };
    const snapR: GestureModifierBinding = {
      scopes: ['move'],
      modifiers: [],
      key: 'r',
      effect: { kind: 'snap', value: 'off' },
    };
    expect(
      resolveGestureOptions([snapSpace, snapR], auxiliaryInput),
    ).toMatchObject({ ok: true, value: { snap: false } });

    const keyAxis: GestureModifierBinding = {
      scopes: ['move'],
      modifiers: [],
      key: 'r',
      effect: { kind: 'axis', value: 'time' },
    };
    const shiftAxis: GestureModifierBinding = {
      scopes: ['move'],
      modifiers: ['shift'],
      effect: { kind: 'axis', value: 'pitch' },
    };
    expect(
      resolveGestureOptions([keyAxis, shiftAxis], {
        ...auxiliaryInput,
        consumedKeys: [],
        modifiers: { ...auxiliaryInput.modifiers, shift: true },
        baseAxis: 'free',
      }),
    ).toMatchObject({ ok: true, value: { axis: 'pitch' } });
  });

  test.each([
    { keys: [1] },
    { keys: ['Shift'] },
    { keys: ['Dead'] },
    { keys: [''] },
  ])('rejects invalid pressed non-modifier keys %#', (keyState) => {
    expect(
      resolvePointerBinding(
        [],
        [],
        deepFreeze({
          context: 'roll-empty',
          trigger: { kind: 'click', button: 'left' },
          modifiers: {
            ctrl: false,
            shift: false,
            alt: false,
            meta: false,
            ...keyState,
          } as unknown as PointerBindingInput['modifiers'],
        }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidPointerInput' } });
  });
});
