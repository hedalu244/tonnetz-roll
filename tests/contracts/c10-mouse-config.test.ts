import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  inspectMouseBindings,
  isButtonPointerInput,
  resolvePointerBinding,
  resolveConfig,
} from '../../src/application/config';
import type { ConfigPatch } from '../../src/application/config';
import type {
  GestureModifierBinding,
  PointerBinding,
} from '../../src/application/config';
import {
  createDefaultAppConfig,
  DEFAULT_NOTE_EDGE_HANDLE_PX,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

describe('C10 mouse configuration', () => {
  test('resolves complete defaults and fills missing legacy mouse configuration', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const current = resolveConfig(defaults, defaults);
    expect(current.diagnostics).toEqual([]);
    expect(current.config.mouse.editing.noteEdgeHandlePx).toBe(
      DEFAULT_NOTE_EDGE_HANDLE_PX,
    );
    expect(current.config.mouse.editing.inputDirection).toBe('both');
    expect(current.config.mouse.editing.headAfterEdit).toBe('nearest-grid');
    expect(current.config.mouse.navigation.autoScroll).toMatchObject({
      move: true,
      resize: true,
      marquee: true,
      timeRange: true,
      input: false,
    });
    expect(current.config.mouse.bindings).toHaveLength(49);
    expect(
      current.config.mouse.bindings.filter(({ exact }) => exact === true),
    ).toHaveLength(3);
    expect(
      inspectMouseBindings(
        current.config.mouse.bindings,
        current.config.mouse.gestureModifiers,
      ).conflicts,
    ).toEqual([]);
    const legacy = resolveConfig(defaults, deepFreeze({ version: 1 }));
    expect(legacy.diagnostics).toEqual([]);
    expect(legacy.config.mouse).toBe(defaults.mouse);
  });

  test('adds loop-edge defaults and rejects note input there', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const edgeBindings = defaults.mouse.bindings.filter(({ contexts }) =>
      contexts.includes('loop-edge'),
    );
    expect(edgeBindings).toContainEqual(
      expect.objectContaining({
        trigger: { kind: 'drag', button: 'left' },
        action: { kind: 'loop-range' },
      }),
    );
    expect(
      inspectMouseBindings(
        defaults.mouse.bindings,
        defaults.mouse.gestureModifiers,
      ).conflicts,
    ).toEqual([]);

    const rejected = applyConfigPatch(
      defaults,
      deepFreeze({
        mouse: {
          bindings: [
            {
              contexts: ['loop-edge'],
              trigger: { kind: 'click', button: 'left' },
              modifiers: [],
              action: { kind: 'input-note' },
            },
          ],
        },
      }),
    );
    expect(rejected.ok).toBe(false);

    const rejectedTimelineEdit = applyConfigPatch(
      defaults,
      deepFreeze({
        mouse: {
          bindings: [
            {
              contexts: ['loop-edge'],
              trigger: { kind: 'double-click', button: 'left' },
              modifiers: [],
              action: { kind: 'edit-timeline-point' },
            },
          ],
        },
      }),
    );
    expect(rejectedTimelineEdit.ok).toBe(false);

    const previousBindings = defaults.mouse.bindings
      .filter(
        ({ contexts, trigger, action }) =>
          !(
            contexts.includes('loop-edge') &&
            trigger.kind === 'drag' &&
            trigger.button === 'left' &&
            action.kind === 'loop-range'
          ),
      )
      .map((binding) => ({
        ...binding,
        contexts: binding.contexts.filter((context) => context !== 'loop-edge'),
      }));
    const previousSaved = resolveConfig(
      defaults,
      deepFreeze({ version: 1, mouse: { bindings: previousBindings } }),
    );
    expect(previousSaved.config.mouse.bindings).toHaveLength(48);
    expect(
      previousSaved.config.mouse.bindings.some(({ contexts }) =>
        contexts.includes('loop-edge'),
      ),
    ).toBe(false);
    expect(previousSaved.diagnostics).toEqual([]);
  });

  test('uses timeline defaults by location and resets saved time-axis bindings', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const resolve = (
      context: 'timeline-lane' | 'time-marker' | 'bar-row' | 'loop-edge',
      trigger: Readonly<{
        kind: 'click' | 'double-click' | 'drag';
        button: 'left' | 'right';
      }>,
      modifiers = { ctrl: false, shift: false, alt: false, meta: false },
    ) =>
      resolvePointerBinding(
        defaults.mouse,
        deepFreeze({
          context,
          trigger,
          modifiers,
        }),
      );

    for (const context of [
      'timeline-lane',
      'time-marker',
      'bar-row',
      'loop-edge',
    ] as const)
      expect(
        resolve(context, { kind: 'double-click', button: 'left' }),
      ).toMatchObject({ ok: true, value: null });
    for (const context of ['timeline-lane', 'time-marker'] as const)
      expect(
        resolve(context, { kind: 'click', button: 'right' }),
      ).toMatchObject({
        ok: true,
        value: { action: { kind: 'edit-timeline-point' } },
      });
    for (const context of ['bar-row', 'loop-edge'] as const)
      expect(
        resolve(context, { kind: 'click', button: 'right' }),
      ).toMatchObject({ ok: true, value: { action: { kind: 'loop-clear' } } });
    expect(
      resolve('time-marker', { kind: 'click', button: 'left' }),
    ).toMatchObject({
      ok: true,
      value: { action: { kind: 'select', operation: 'replace' } },
    });
    for (const modifiers of [
      { ctrl: false, shift: true, alt: false, meta: false },
      { ctrl: true, shift: false, alt: false, meta: false },
      { ctrl: false, shift: false, alt: false, meta: true },
    ])
      expect(
        resolve('time-marker', { kind: 'click', button: 'left' }, modifiers),
      ).toMatchObject({
        ok: true,
        value: { action: { kind: 'select', operation: 'toggle' } },
      });
    for (const context of ['timeline-lane', 'bar-row', 'loop-edge'] as const)
      expect(resolve(context, { kind: 'click', button: 'left' })).toMatchObject(
        { ok: true, value: { action: { kind: 'head-scrub' } } },
      );
    expect(
      resolve('timeline-lane', { kind: 'drag', button: 'left' }),
    ).toMatchObject({ ok: true, value: { action: { kind: 'head-scrub' } } });
    expect(resolve('bar-row', { kind: 'drag', button: 'left' })).toMatchObject({
      ok: true,
      value: { action: { kind: 'head-scrub' } },
    });
    expect(
      resolve('time-marker', { kind: 'drag', button: 'left' }),
    ).toMatchObject({
      ok: true,
      value: { action: { kind: 'move-note' } },
    });
    expect(
      resolve('loop-edge', { kind: 'drag', button: 'left' }),
    ).toMatchObject({ ok: true, value: { action: { kind: 'loop-range' } } });

    const saved = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        mouse: {
          bindings: [
            {
              contexts: ['time-axis'],
              trigger: { kind: 'click', button: 'left' },
              modifiers: [],
              action: { kind: 'head-scrub' },
            },
          ],
          gestureModifiers: defaults.mouse.gestureModifiers.slice(1),
        },
      }),
    );
    expect(saved.diagnostics).toContainEqual(
      expect.objectContaining({ path: 'mouse.bindings', code: 'InvalidValue' }),
    );
    expect(saved.config.mouse.bindings).toEqual(defaults.mouse.bindings);
    expect(saved.config.mouse.gestureModifiers).toEqual(
      defaults.mouse.gestureModifiers,
    );
  });

  test('repairs an invalid binding pair while retaining valid editing leaves', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const invalidUnion = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        mouse: {
          bindings: [
            {
              contexts: ['roll-empty'],
              trigger: { kind: 'drag', button: 'left' },
              modifiers: [],
              action: { kind: 'not-an-action' },
            },
          ],
        },
      }),
    );
    expect(
      invalidUnion.diagnostics.some(({ path }) => path === 'mouse.bindings'),
    ).toBe(true);
    expect(invalidUnion.config.mouse.bindings).toBe(defaults.mouse.bindings);
    const partial = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        mouse: { bindings: null, editing: { inputPitch: 'end' } },
      }),
    );
    expect(
      partial.diagnostics.some(({ path }) => path === 'mouse.bindings'),
    ).toBe(true);
    expect(partial.config.mouse.bindings).toBe(defaults.mouse.bindings);
    expect(partial.config.mouse.editing.inputPitch).toBe('end');
  });

  test('repairs invalid editing and navigation leaves independently', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        mouse: {
          editing: { inputPitch: 'end', inputVelocity: 0 },
          navigation: { scroll: { time: { gain: 0, reverse: true } } },
        },
      }),
    );
    expect(result.config.mouse.editing.inputPitch).toBe('end');
    expect(result.config.mouse.editing.inputVelocity).toBe(
      defaults.mouse.editing.inputVelocity,
    );
    expect(result.config.mouse.navigation.scroll.time).toEqual({
      gain: defaults.mouse.navigation.scroll.time.gain,
      reverse: true,
    });
  });

  test.each([
    ['missing', { inputPitch: 'end' }],
    ['invalid', { inputPitch: 'end', headAfterEdit: 'unknown' }],
  ] as const)(
    'repairs a %s head-after-edit leaf while retaining sibling settings',
    (_name, editing) => {
      const defaults = deepFreeze(createDefaultAppConfig());
      const result = resolveConfig(
        defaults,
        deepFreeze({ version: 1, mouse: { editing } }),
      );
      expect(result.config.mouse.editing.headAfterEdit).toBe('nearest-grid');
      expect(result.config.mouse.editing.inputPitch).toBe('end');
      expect(
        result.diagnostics.some(
          ({ path }) => path === 'mouse.editing.headAfterEdit',
        ),
      ).toBe(_name === 'invalid');
    },
  );

  test.each(['position', 'nearest-grid', 'preserve'] as const)(
    'accepts head-after-edit policy %s',
    (headAfterEdit) => {
      const defaults = deepFreeze(createDefaultAppConfig());
      const result = resolveConfig(
        defaults,
        deepFreeze({ version: 1, mouse: { editing: { headAfterEdit } } }),
      );
      expect(result.config.mouse.editing.headAfterEdit).toBe(headAfterEdit);
    },
  );

  test('updates only the head-after-edit editing leaf', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const changed = applyConfigPatch(
      defaults,
      deepFreeze({ mouse: { editing: { headAfterEdit: 'position' } } }),
    );
    expect(changed.ok).toBe(true);
    if (!changed.ok) throw new Error('valid head-after-edit patch rejected');
    expect(changed.value.mouse.editing.headAfterEdit).toBe('position');
    expect(changed.value.mouse.editing.inputPitch).toBe(
      defaults.mouse.editing.inputPitch,
    );
    expect(changed.value.mouse.editing.overlap).toBe(
      defaults.mouse.editing.overlap,
    );
  });

  test('ignores the removed timeline-point-head key and fills the new default', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        mouse: { editing: { timelinePointHead: 'point' } },
      }),
    );
    expect(result.config.mouse.editing.headAfterEdit).toBe('nearest-grid');
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        path: 'mouse.editing.timelinePointHead',
        code: 'UnknownKey',
      }),
    );
  });

  test.each([
    { kind: 'grid' },
    { kind: 'fixed', beats: { numerator: 3, denominator: 4 } },
    { kind: 'remember', from: 'selection' },
  ])('reads click-length variant %j', (clickLength) => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = resolveConfig(
      defaults,
      deepFreeze({ version: 1, mouse: { editing: { clickLength } } }),
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.config.mouse.editing.clickLength).toEqual(clickLength);
  });

  test.each([
    ['unknown kind', { kind: 'other' }],
    ['legacy fixed string', 'fixed'],
    ['legacy grid string', 'grid'],
    ['legacy remember string', 'remember'],
    [
      'zero numerator',
      { kind: 'fixed', beats: { numerator: 0, denominator: 4 } },
    ],
    [
      'zero denominator',
      { kind: 'fixed', beats: { numerator: 1, denominator: 0 } },
    ],
    [
      'negative numerator',
      { kind: 'fixed', beats: { numerator: -1, denominator: 4 } },
    ],
    [
      'negative denominator',
      { kind: 'fixed', beats: { numerator: 1, denominator: -4 } },
    ],
    [
      'fractional numerator',
      { kind: 'fixed', beats: { numerator: 1.5, denominator: 4 } },
    ],
    [
      'fractional denominator',
      { kind: 'fixed', beats: { numerator: 1, denominator: 2.5 } },
    ],
    [
      'unsafe numerator',
      {
        kind: 'fixed',
        beats: { numerator: Number.MAX_SAFE_INTEGER + 1, denominator: 4 },
      },
    ],
    [
      'unsafe denominator',
      {
        kind: 'fixed',
        beats: { numerator: 1, denominator: Number.MAX_SAFE_INTEGER + 1 },
      },
    ],
    ['missing beats', { kind: 'fixed' }],
    ['missing numerator', { kind: 'fixed', beats: { denominator: 4 } }],
    ['missing denominator', { kind: 'fixed', beats: { numerator: 1 } }],
    [
      'grid with beats',
      { kind: 'grid', beats: { numerator: 1, denominator: 4 } },
    ],
    [
      'fixed with from',
      {
        kind: 'fixed',
        from: 'input',
        beats: { numerator: 1, denominator: 4 },
      },
    ],
    [
      'remember with beats',
      {
        kind: 'remember',
        from: 'input',
        beats: { numerator: 1, denominator: 4 },
      },
    ],
    [
      'unknown beats key',
      {
        kind: 'fixed',
        beats: { numerator: 1, denominator: 4, kind: 'straight' },
      },
    ],
  ])(
    'repairs invalid click-length value (%s) as one leaf',
    (_name, clickLength) => {
      const defaults = deepFreeze(createDefaultAppConfig());
      const result = resolveConfig(
        defaults,
        deepFreeze({
          version: 1,
          mouse: { editing: { clickLength, inputPitch: 'end' } },
        }),
      );
      expect(result.config.mouse.editing.clickLength).toEqual({ kind: 'grid' });
      expect(result.config.mouse.editing.inputPitch).toBe('end');
      expect(
        result.diagnostics.some(
          ({ path }) => path === 'mouse.editing.clickLength',
        ),
      ).toBe(true);
    },
  );

  test('reports the removed click-length fields as unknown stored keys', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        mouse: {
          editing: {
            clickLength: 'fixed',
            fixedLength: { noteQuarters: 1, kind: 'straight' },
            rememberLengthFrom: 'selection',
          },
        },
      }),
    );
    expect(result.diagnostics.map(({ path }) => path)).toContain(
      'mouse.editing.clickLength',
    );
    expect(result.diagnostics.map(({ path }) => path)).toContain(
      'mouse.editing.fixedLength',
    );
    expect(result.diagnostics.map(({ path }) => path)).toContain(
      'mouse.editing.rememberLengthFrom',
    );
  });

  test('replaces click-length unions atomically and preserves mouse on equal patches', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const fixed = deepFreeze({
      mouse: {
        editing: {
          clickLength: {
            kind: 'fixed' as const,
            beats: { numerator: 3, denominator: 4 },
          },
        },
      },
    });
    const fixedResult = applyConfigPatch(defaults, fixed);
    expect(fixedResult.ok).toBe(true);
    if (!fixedResult.ok)
      throw new Error('valid fixed click length was rejected');
    expect(fixedResult.value.mouse.editing.clickLength).toEqual(
      fixed.mouse.editing.clickLength,
    );

    const remember = deepFreeze({
      mouse: {
        editing: {
          clickLength: { kind: 'remember' as const, from: 'resize' as const },
        },
      },
    });
    const rememberResult = applyConfigPatch(fixedResult.value, remember);
    expect(rememberResult.ok).toBe(true);
    if (!rememberResult.ok)
      throw new Error('valid remember click length was rejected');
    expect(rememberResult.value.mouse.editing.clickLength).toEqual(
      remember.mouse.editing.clickLength,
    );

    const equal = applyConfigPatch(
      defaults,
      deepFreeze({ mouse: { editing: { clickLength: { kind: 'grid' } } } }),
    );
    expect(equal.ok).toBe(true);
    if (equal.ok) expect(equal.value.mouse).toBe(defaults.mouse);

    for (const clickLength of [
      { kind: 'fixed' },
      { kind: 'grid', beats: { numerator: 1, denominator: 4 } },
      {
        kind: 'remember',
        from: 'selection',
        beats: { numerator: 1, denominator: 4 },
      },
      {
        kind: 'fixed',
        beats: { numerator: Number.MAX_SAFE_INTEGER + 1, denominator: 4 },
      },
    ]) {
      const patch = deepFreeze({ mouse: { editing: { clickLength } } });
      expect(applyConfigPatch(defaults, patch as ConfigPatch).ok).toBe(false);
    }
  });

  test('normalizes list members while retaining repeated assignments and order', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const saved = deepFreeze({
      version: 1,
      mouse: {
        bindings: [
          {
            contexts: ['roll-empty'],
            trigger: { kind: 'click', button: 'left' },
            modifiers: ['shift', 'ctrl', 'shift'],
            exact: true,
            action: { kind: 'input-note' },
          },
          {
            contexts: ['keyboard'],
            trigger: { kind: 'click', button: 'left' },
            modifiers: ['ctrl', 'shift'],
            exact: false,
            action: { kind: 'input-note' },
          },
          {
            contexts: ['keyboard', 'roll-empty', 'keyboard'],
            trigger: { kind: 'click', button: 'left' },
            modifiers: ['shift', 'ctrl'],
            action: { kind: 'input-note' },
          },
          {
            contexts: ['roll-empty'],
            trigger: { kind: 'click', button: 'left' },
            modifiers: ['ctrl', 'shift'],
            action: { kind: 'input-note' },
          },
        ],
        gestureModifiers: [
          {
            scopes: ['input'],
            modifiers: ['meta', 'ctrl', 'ctrl'],
            effect: { kind: 'snap', value: 'off' },
          },
          {
            scopes: ['move'],
            modifiers: ['ctrl', 'meta'],
            effect: { kind: 'snap', value: 'off' },
          },
          {
            scopes: ['move', 'input', 'move'],
            modifiers: ['meta', 'ctrl'],
            effect: { kind: 'snap', value: 'off' },
          },
          {
            scopes: ['input'],
            modifiers: ['ctrl', 'meta'],
            effect: { kind: 'snap', value: 'off' },
          },
        ],
      },
    });
    const result = resolveConfig(defaults, saved);
    expect(result.diagnostics).toEqual([]);
    expect(result.config.mouse.bindings).toHaveLength(4);
    expect(
      result.config.mouse.bindings.map(({ contexts, modifiers, exact }) => ({
        contexts,
        modifiers,
        ...(exact === true ? { exact: true } : {}),
      })),
    ).toEqual([
      { contexts: ['roll-empty'], modifiers: ['ctrl', 'shift'], exact: true },
      { contexts: ['keyboard'], modifiers: ['ctrl', 'shift'] },
      { contexts: ['roll-empty', 'keyboard'], modifiers: ['ctrl', 'shift'] },
      { contexts: ['roll-empty'], modifiers: ['ctrl', 'shift'] },
    ]);
    expect(result.config.mouse.gestureModifiers).toHaveLength(4);
    expect(
      result.config.mouse.gestureModifiers.map(({ scopes, modifiers }) => ({
        scopes,
        modifiers,
      })),
    ).toEqual([
      { scopes: ['input'], modifiers: ['ctrl', 'meta'] },
      { scopes: ['move'], modifiers: ['ctrl', 'meta'] },
      { scopes: ['input', 'move'], modifiers: ['ctrl', 'meta'] },
      { scopes: ['input'], modifiers: ['ctrl', 'meta'] },
    ]);
    expect(saved.mouse.bindings[0]?.contexts).toEqual(['roll-empty']);
    expect(saved.mouse.bindings[0]?.modifiers).toEqual([
      'shift',
      'ctrl',
      'shift',
    ]);
  });

  test('normalizes exact as true only and keeps otherwise identical rows separate', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const sameInput: PointerBinding[] = [
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        exact: true,
        action: { kind: 'input-note' },
      },
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        exact: false,
        action: { kind: 'input-note' },
      },
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        action: { kind: 'input-note' },
      },
    ];
    const result = applyConfigPatch(
      defaults,
      deepFreeze({ mouse: { bindings: sameInput } }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.mouse.bindings).toHaveLength(3);
    expect(result.value.mouse.bindings.map(({ exact }) => exact)).toEqual([
      true,
      undefined,
      undefined,
    ]);
    expect(result.value.mouse.bindings[0]).toHaveProperty('exact', true);
    expect(result.value.mouse.bindings[1]).not.toHaveProperty('exact');
    expect(result.value.mouse.bindings[2]).not.toHaveProperty('exact');
  });

  test('rejects none and malformed exact values in patches and repairs saved bindings', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const savedWithNone = deepFreeze({
      version: 1,
      mouse: {
        bindings: [
          {
            contexts: ['roll-empty'],
            trigger: { kind: 'click', button: 'left' },
            modifiers: [],
            action: { kind: 'none' },
          },
        ],
        gestureModifiers: [],
      },
    });
    const repaired = resolveConfig(defaults, savedWithNone);
    expect(repaired.diagnostics).toContainEqual(
      expect.objectContaining({ path: 'mouse.bindings', code: 'InvalidValue' }),
    );
    expect(repaired.config.mouse.bindings).toBe(defaults.mouse.bindings);
    expect(repaired.config.mouse.gestureModifiers).toBe(
      defaults.mouse.gestureModifiers,
    );

    for (const bindings of [
      [
        {
          contexts: ['roll-empty'],
          trigger: { kind: 'click', button: 'left' },
          modifiers: [],
          exact: 'yes',
          action: { kind: 'input-note' },
        },
      ],
      [
        {
          contexts: ['roll-empty'],
          trigger: { kind: 'click', button: 'left' },
          modifiers: [],
          action: { kind: 'none' },
        },
      ],
    ]) {
      expect(
        applyConfigPatch(
          defaults,
          deepFreeze({ mouse: { bindings } }) as unknown as ConfigPatch,
        ),
      ).toMatchObject({
        ok: false,
        error: [expect.objectContaining({ code: 'InvalidValue' })],
      });
    }
  });

  test('rejects empty, unknown, mixed-allowance, and legacy location lists', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const invalidSavedValues: readonly unknown[] = [
      deepFreeze({
        version: 1,
        mouse: {
          bindings: [
            {
              contexts: [],
              trigger: { kind: 'click', button: 'left' },
              modifiers: [],
              action: { kind: 'input-note' },
            },
          ],
          gestureModifiers: [],
          editing: { inputPitch: 'end' },
        },
      }),
      deepFreeze({
        version: 1,
        mouse: {
          bindings: [
            {
              contexts: ['roll-empty', 'unknown-place'],
              trigger: { kind: 'click', button: 'left' },
              modifiers: [],
              action: { kind: 'input-note' },
            },
          ],
          gestureModifiers: [],
        },
      }),
      deepFreeze({
        version: 1,
        mouse: {
          bindings: [
            {
              contexts: ['roll-empty', 'keyboard'],
              trigger: { kind: 'drag', button: 'left' },
              modifiers: [],
              action: { kind: 'pan', axis: 'time' },
            },
          ],
          gestureModifiers: [],
        },
      }),
      deepFreeze({
        version: 1,
        mouse: {
          bindings: [
            {
              context: 'roll-empty',
              trigger: { kind: 'click', button: 'left' },
              modifiers: [],
              action: { kind: 'input-note' },
            },
          ],
          gestureModifiers: [
            {
              scope: 'move',
              modifiers: ['ctrl'],
              effect: { kind: 'duplicate' },
            },
          ],
        },
      }),
      deepFreeze({
        version: 1,
        mouse: {
          bindings: [],
          gestureModifiers: [
            {
              scopes: [],
              modifiers: ['ctrl'],
              effect: { kind: 'duplicate' },
            },
          ],
        },
      }),
      deepFreeze({
        version: 1,
        mouse: {
          bindings: [],
          gestureModifiers: [
            {
              scopes: ['move', 'marquee'],
              modifiers: ['ctrl'],
              effect: { kind: 'duplicate' },
            },
          ],
        },
      }),
    ];
    for (const [index, saved] of invalidSavedValues.entries()) {
      const result = resolveConfig(defaults, saved);
      expect(
        result.diagnostics.some(({ path }) => path === 'mouse.bindings'),
      ).toBe(true);
      expect(result.config.mouse.bindings).toBe(defaults.mouse.bindings);
      expect(result.config.mouse.gestureModifiers).toBe(
        defaults.mouse.gestureModifiers,
      );
      if (index === 0)
        expect(result.config.mouse.editing.inputPitch).toBe('end');
    }

    const invalidPatch = applyConfigPatch(
      defaults,
      deepFreeze({
        mouse: {
          bindings: [
            {
              contexts: ['roll-empty', 'keyboard'],
              trigger: { kind: 'drag', button: 'left' },
              modifiers: [],
              action: { kind: 'pan', axis: 'time' },
            },
          ],
        },
      }),
    );
    expect(invalidPatch.ok).toBe(false);

    const canonicalEquivalentPatch = applyConfigPatch(
      defaults,
      deepFreeze({
        mouse: {
          bindings: defaults.mouse.bindings.map((binding) => ({
            ...binding,
            contexts: [...binding.contexts].reverse(),
            modifiers: [...binding.modifiers].reverse(),
          })),
          gestureModifiers: defaults.mouse.gestureModifiers.map((binding) => ({
            ...binding,
            scopes: [...binding.scopes].reverse(),
            modifiers: [...binding.modifiers].reverse(),
          })),
        },
      }),
    );
    expect(canonicalEquivalentPatch).toMatchObject({ ok: true });
    if (canonicalEquivalentPatch.ok)
      expect(canonicalEquivalentPatch.value.mouse).toBe(defaults.mouse);
  });

  test('rejects an editing single click paired with any active double-click action', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const bindings: PointerBinding[] = [
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        action: { kind: 'input-note' },
      },
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'double-click', button: 'left' },
        modifiers: [],
        action: { kind: 'clear-selection' },
      },
    ];
    expect(
      applyConfigPatch(defaults, deepFreeze({ mouse: { bindings } })).ok,
    ).toBe(false);
  });

  test('rejects immediate menu and file commands paired with double-click actions', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    for (const action of [
      { kind: 'menu' as const },
      { kind: 'command' as const, command: 'save-project' as const },
      { kind: 'command' as const, command: 'save-project-as' as const },
      { kind: 'command' as const, command: 'open-file' as const },
    ]) {
      const bindings: PointerBinding[] = [
        {
          contexts: ['roll-empty'],
          trigger: { kind: 'click', button: 'right' },
          modifiers: [],
          action,
        },
        {
          contexts: ['roll-empty'],
          trigger: { kind: 'double-click', button: 'right' },
          modifiers: [],
          action: { kind: 'clear-selection' },
        },
      ];
      expect(
        applyConfigPatch(defaults, deepFreeze({ mouse: { bindings } })).ok,
      ).toBe(false);
      expect(
        applyConfigPatch(
          defaults,
          deepFreeze({
            mouse: { bindings: [bindings[0]!] },
          }),
        ).ok,
      ).toBe(true);
    }
  });

  test('allows velocity-wheel on note edges and resets unknown gesture effects from saved configuration', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          mouse: {
            bindings: [
              {
                contexts: ['note-left-edge'],
                trigger: { kind: 'wheel', source: 'y' },
                modifiers: [],
                action: { kind: 'velocity-wheel', fine: false },
              },
              {
                contexts: ['note-right-edge'],
                trigger: { kind: 'wheel', source: 'y' },
                modifiers: [],
                action: { kind: 'velocity-wheel', fine: false },
              },
            ],
            gestureModifiers: [],
          },
        }),
      ).ok,
    ).toBe(true);
    const invalidSavedGesture = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        mouse: {
          gestureModifiers: [
            {
              scopes: ['marquee'],
              modifiers: ['shift'],
              effect: { kind: 'future', operation: 'toggle' },
            },
          ],
        },
      }),
    );
    expect(invalidSavedGesture.config.mouse.bindings).toBe(
      defaults.mouse.bindings,
    );
    expect(invalidSavedGesture.config.mouse.gestureModifiers).toBe(
      defaults.mouse.gestureModifiers,
    );
    expect(invalidSavedGesture.diagnostics).toContainEqual(
      expect.objectContaining({
        path: 'mouse.bindings',
        code: 'InvalidValue',
        message: '開始割当または補助割当に使えない値があります。',
      }),
    );
  });

  test('merges navigation leaf patches, rejects malformed leaves, and preserves equal references', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const changed = applyConfigPatch(
      defaults,
      deepFreeze({
        mouse: { navigation: { scroll: { time: { gain: 2 } } } },
      }),
    );
    expect(changed.ok).toBe(true);
    if (changed.ok) {
      expect(changed.value.mouse.navigation.scroll.time).toEqual({
        gain: 2,
        reverse: false,
      });
      expect(changed.value.mouse.navigation.scroll.pitch).toEqual(
        defaults.mouse.navigation.scroll.pitch,
      );
    }
    const equal = applyConfigPatch(
      defaults,
      deepFreeze({
        mouse: { navigation: { scroll: { time: { gain: 1 } } } },
      }),
    );
    expect(equal.ok).toBe(true);
    if (equal.ok) expect(equal.value.mouse).toBe(defaults.mouse);
    const malformed: readonly unknown[] = [
      deepFreeze({ mouse: { navigation: { scroll: { time: null } } } }),
      deepFreeze({
        mouse: { navigation: { scroll: { unknownAxis: { gain: 1 } } } },
      }),
      deepFreeze({ mouse: { navigation: { autoScroll: null } } }),
    ];
    for (const patch of malformed)
      expect(applyConfigPatch(defaults, patch as ConfigPatch)).toMatchObject({
        ok: false,
      });
  });

  test('rejects conflicting start bindings across modifier states', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const binding = defaults.mouse.bindings.find(
      ({ contexts, trigger }) =>
        contexts.includes('roll-empty') && trigger.kind === 'click',
    );
    expect(binding).toBeDefined();
    if (!binding || !isButtonPointerInput(binding)) return;
    const conflict = applyConfigPatch(
      defaults,
      deepFreeze({
        mouse: {
          bindings: [
            ...defaults.mouse.bindings,
            {
              ...binding,
              contexts: ['roll-empty'],
              action: { kind: 'clear-selection' },
            },
          ],
        },
      }),
    );
    expect(conflict.ok).toBe(false);
    if (!conflict.ok)
      expect(conflict.error).toContainEqual({
        path: 'mouse.bindings',
        code: 'ConflictingPointerBinding',
        message: '開始割当または補助割当が競合しています。',
      });
  });

  test('rejects menus for track contexts and accepts show-only on a track row', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    for (const context of [
      'track-row',
      'track-visibility',
      'track-solo',
    ] as const) {
      expect(
        applyConfigPatch(
          defaults,
          deepFreeze({
            mouse: {
              bindings: [
                {
                  contexts: [context],
                  trigger: { kind: 'click', button: 'right' },
                  modifiers: [],
                  action: { kind: 'menu' },
                },
              ],
            },
          }),
        ).ok,
      ).toBe(false);
    }

    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          mouse: {
            bindings: [
              {
                contexts: ['track-row'],
                trigger: { kind: 'click', button: 'left' },
                modifiers: [],
                action: { kind: 'show-only-track' },
              },
            ],
          },
        }),
      ).ok,
    ).toBe(true);
  });

  test('accepts explicit empty assignments and rejects invalid patches atomically', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const empty = applyConfigPatch(
      defaults,
      deepFreeze({
        mouse: { bindings: [], gestureModifiers: [] },
      }),
    );
    expect(empty.ok).toBe(true);
    if (empty.ok) {
      expect(empty.value.mouse.bindings).toEqual([]);
      expect(empty.value.mouse.gestureModifiers).toEqual([]);
      expect(empty.value.keymap).toEqual(defaults.keymap);
    }
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { editing: { inputVelocity: 0 } } }),
      ).ok,
    ).toBe(false);
  });

  test('rejects invalid location, trigger, axis, and wheel source combinations', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const disallowedBindings: readonly PointerBinding[][] = [
      [
        {
          contexts: ['keyboard'],
          trigger: { kind: 'wheel', source: 'x' },
          modifiers: [],
          action: { kind: 'pan', axis: 'time' },
        },
      ],
      [
        {
          contexts: ['roll-empty'],
          trigger: { kind: 'click', button: 'left' },
          modifiers: [],
          action: { kind: 'pan', axis: 'time' },
        },
      ],
      [
        {
          contexts: ['roll-empty'],
          trigger: { kind: 'wheel', source: 'xy' },
          modifiers: [],
          action: { kind: 'zoom', axis: 'time' },
        },
      ],
    ];
    for (const bindings of disallowedBindings) {
      const patched = applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings } }),
      );
      expect(patched.ok).toBe(false);
      if (!patched.ok)
        expect(patched.error).toContainEqual(
          expect.objectContaining({
            path: 'mouse.bindings',
            code: 'InvalidValue',
            message: '開始割当または補助割当に使えない値があります。',
          }),
        );
    }

    const invalidSavedBindings: readonly unknown[][] = [
      [
        {
          contexts: ['roll-empty'],
          trigger: { kind: 'wheel', source: 'y' },
          modifiers: [],
          action: { kind: 'marquee' },
        },
      ],
      [
        {
          contexts: ['tonnetz-node'],
          trigger: { kind: 'drag', button: 'left' },
          modifiers: [],
          action: { kind: 'zoom', axis: 'pitch' },
        },
      ],
      [
        {
          contexts: ['roll-empty'],
          trigger: { kind: 'wheel', source: 'y' },
          modifiers: [],
          action: { kind: 'zoom', axis: 'time', inputAxis: 'x' },
        },
      ],
      [
        {
          contexts: ['roll-empty'],
          trigger: { kind: 'click', button: 'left' },
          modifiers: [],
          action: { kind: 'cancel' },
        },
      ],
      [
        {
          contexts: ['note-body'],
          trigger: { kind: 'drag', button: 'left' },
          modifiers: [],
          action: { kind: 'velocity-wheel', fine: false },
        },
      ],
    ];
    for (const bindings of invalidSavedBindings) {
      const saved = resolveConfig(
        defaults,
        deepFreeze({ version: 1, mouse: { bindings } }),
      );
      expect(saved.config.mouse.bindings).toBe(defaults.mouse.bindings);
      expect(saved.config.mouse.gestureModifiers).toBe(
        defaults.mouse.gestureModifiers,
      );
      expect(saved.diagnostics).toContainEqual(
        expect.objectContaining({
          path: 'mouse.bindings',
          code: 'InvalidValue',
          message: '開始割当または補助割当に使えない値があります。',
        }),
      );
    }
    const activeGestureCancel: PointerBinding[] = [
      {
        contexts: ['active-gesture'],
        trigger: { kind: 'press', button: 'left' },
        modifiers: ['shift'],
        action: { kind: 'cancel' },
      },
    ];
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings: activeGestureCancel } }),
      ).ok,
    ).toBe(true);
    const invalidPress: PointerBinding[] = [
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'press', button: 'left' },
        modifiers: [],
        action: { kind: 'cancel' },
      },
    ];
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings: invalidPress } }),
      ).ok,
    ).toBe(false);
  });

  test('rejects invalid gesture scopes, modifier conflicts, and click/double edits', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const invalidScopes: readonly GestureModifierBinding[][] = [
      [
        {
          scopes: ['marquee'],
          modifiers: ['ctrl'],
          effect: { kind: 'duplicate' },
        },
      ],
      [
        {
          scopes: ['marquee'],
          modifiers: ['ctrl'],
          effect: { kind: 'snap', value: 'off' },
        },
      ],
    ];
    for (const gestureModifiers of invalidScopes) {
      const patched = applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { gestureModifiers } }),
      );
      expect(patched.ok).toBe(false);
      if (!patched.ok)
        expect(patched.error).toContainEqual(
          expect.objectContaining({
            path: 'mouse.bindings',
            code: 'InvalidValue',
            message: '開始割当または補助割当に使えない値があります。',
          }),
        );
    }
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          mouse: {
            gestureModifiers: [
              {
                scopes: ['move'],
                modifiers: ['shift'],
                effect: { kind: 'axis', value: 'time' },
              },
              {
                scopes: ['move'],
                modifiers: ['shift'],
                effect: { kind: 'axis', value: 'pitch' },
              },
            ],
          },
        }),
      ).ok,
    ).toBe(false);
    const incompatibleClickPair: PointerBinding[] = [
      {
        contexts: ['track-row'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        action: { kind: 'rename-track' },
      },
      {
        contexts: ['track-row'],
        trigger: { kind: 'double-click', button: 'left' },
        modifiers: [],
        action: { kind: 'rename-track' },
      },
    ];
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings: incompatibleClickPair } }),
      ).ok,
    ).toBe(false);
    const selectionClickPair: PointerBinding[] = [
      {
        contexts: ['track-row'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        action: { kind: 'select-track' },
      },
      {
        contexts: ['track-row'],
        trigger: { kind: 'double-click', button: 'left' },
        modifiers: [],
        action: { kind: 'rename-track' },
      },
    ];
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings: selectionClickPair } }),
      ).ok,
    ).toBe(true);
    const clickInput: PointerBinding = {
      contexts: ['roll-empty'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: [],
      action: { kind: 'input-note' },
    };
    const doubleInput: PointerBinding = {
      contexts: ['roll-empty'],
      trigger: { kind: 'double-click', button: 'left' },
      modifiers: [],
      action: { kind: 'input-note' },
    };
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings: [clickInput, doubleInput] } }),
      ).ok,
    ).toBe(false);
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings: [doubleInput] } }),
      ).ok,
    ).toBe(true);
    const exactDoubleInput: PointerBinding[] = [
      { ...clickInput, modifiers: ['shift'] },
      { ...doubleInput, exact: true },
    ];
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings: exactDoubleInput } }),
      ).ok,
    ).toBe(true);
    const nonExactDoubleInput: PointerBinding[] = [
      { ...clickInput, modifiers: ['shift'] },
      { ...doubleInput },
    ];
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings: nonExactDoubleInput } }),
      ).ok,
    ).toBe(false);
  });

  test('detects source conflicts on axis-only wheel events hidden by diagonal priority', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const bindings: PointerBinding[] = [
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'wheel', source: 'x' },
        modifiers: [],
        action: { kind: 'pan', axis: 'time' },
      },
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'wheel', source: 'x' },
        modifiers: [],
        action: { kind: 'pan', axis: 'pitch' },
      },
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'wheel', source: 'y' },
        modifiers: [],
        action: { kind: 'zoom', axis: 'pitch' },
      },
    ];
    expect(
      applyConfigPatch(defaults, deepFreeze({ mouse: { bindings } })).ok,
    ).toBe(false);
  });

  test('normalizes and accepts key-only assignments while rejecting unusable keys', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const bindings: PointerBinding[] = [
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        key: 'R',
        action: { kind: 'clear-selection' },
      },
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        key: 's',
        action: { kind: 'clear-selection' },
      },
    ];
    const gestureModifiers: GestureModifierBinding[] = [
      {
        scopes: ['move'],
        modifiers: [],
        key: 'R',
        effect: { kind: 'duplicate' },
      },
    ];
    const patched = applyConfigPatch(
      defaults,
      deepFreeze({ mouse: { bindings, gestureModifiers } }),
    );
    expect(patched.ok).toBe(true);
    if (patched.ok) {
      expect(patched.value.mouse.bindings.map(({ key }) => key)).toEqual([
        'r',
        's',
      ]);
      expect(patched.value.mouse.gestureModifiers).toMatchObject([
        { modifiers: [], key: 'r', effect: { kind: 'duplicate' } },
      ]);
    }

    const noGestureKey: GestureModifierBinding = {
      scopes: gestureModifiers[0]!.scopes,
      modifiers: gestureModifiers[0]!.modifiers,
      effect: gestureModifiers[0]!.effect,
    };
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings, gestureModifiers: [noGestureKey] } }),
      ).ok,
    ).toBe(false);

    const invalidBinding = { ...bindings[0]!, key: 'Shift' };
    const invalidPatch = applyConfigPatch(
      defaults,
      deepFreeze({ mouse: { bindings: [invalidBinding] } }),
    );
    expect(invalidPatch).toMatchObject({
      ok: false,
      error: [{ code: 'InvalidValue' }],
    });
    const invalidSaved = resolveConfig(
      defaults,
      deepFreeze({ version: 1, mouse: { bindings: [invalidBinding] } }),
    );
    expect(invalidSaved.config.mouse.bindings).toBe(defaults.mouse.bindings);
    expect(invalidSaved.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'InvalidValue' }),
    );
  });
});
