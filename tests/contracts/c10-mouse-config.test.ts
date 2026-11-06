import { describe, expect, test } from 'vitest';
import { applyConfigPatch, resolveConfig } from '../../src/application/config';
import { resolveGestureOptions } from '../../src/application/config';
import type { ConfigPatch } from '../../src/application/config';
import type { PointerBinding } from '../../src/application/config';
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
    expect(current.config.mouse.navigation.autoScroll).toMatchObject({
      move: true,
      resize: true,
      marquee: true,
      timeRange: true,
      input: false,
    });
    const legacy = resolveConfig(defaults, deepFreeze({ version: 0 }));
    expect(legacy.diagnostics).toEqual([]);
    expect(legacy.config.mouse).toBe(defaults.mouse);
  });

  test('repairs an invalid binding pair while retaining valid editing leaves', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const invalidUnion = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        mouse: {
          bindings: [
            {
              context: 'roll-empty',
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
        version: 0,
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
        version: 0,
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
    { kind: 'grid' },
    { kind: 'fixed', beats: { numerator: 3, denominator: 4 } },
    { kind: 'remember', from: 'selection' },
  ])('reads click-length variant %j', (clickLength) => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = resolveConfig(
      defaults,
      deepFreeze({ version: 0, mouse: { editing: { clickLength } } }),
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
          version: 0,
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
        version: 0,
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

  test('deduplicates semantically equal bindings and gesture modifiers after normalization', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        mouse: {
          bindings: [
            {
              context: 'roll-empty',
              trigger: { kind: 'drag', button: 'left' },
              modifiers: ['ctrl', 'ctrl'],
              action: { kind: 'pan', axis: 'time' },
            },
            {
              action: { axis: 'time', kind: 'pan' },
              modifiers: ['ctrl'],
              trigger: { button: 'left', kind: 'drag' },
              context: 'roll-empty',
            },
          ],
          gestureModifiers: [
            {
              scope: 'move',
              modifiers: ['shift', 'shift'],
              effect: { kind: 'axis', value: 'time' },
            },
            {
              effect: { value: 'time', kind: 'axis' },
              modifiers: ['shift'],
              scope: 'move',
            },
          ],
        },
      }),
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.config.mouse.bindings).toHaveLength(1);
    expect(result.config.mouse.gestureModifiers).toHaveLength(1);
  });

  test('rejects an editing single click paired with any active double-click action', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const bindings: PointerBinding[] = [
      {
        context: 'roll-empty',
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        action: { kind: 'input-note' },
      },
      {
        context: 'roll-empty',
        trigger: { kind: 'double-click', button: 'left' },
        modifiers: [],
        action: { kind: 'clear-selection' },
      },
    ];
    expect(
      applyConfigPatch(defaults, deepFreeze({ mouse: { bindings } })).ok,
    ).toBe(false);
  });

  test('requires immediate menu and file commands to pair with double-click none', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    for (const action of [
      { kind: 'menu' as const },
      { kind: 'command' as const, command: 'save-project' as const },
      { kind: 'command' as const, command: 'save-project-as' as const },
      { kind: 'command' as const, command: 'open-project' as const },
    ]) {
      const bindings: PointerBinding[] = [
        {
          context: 'roll-empty',
          trigger: { kind: 'click', button: 'right' },
          modifiers: [],
          action,
        },
        {
          context: 'roll-empty',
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
            mouse: {
              bindings: [
                bindings[0]!,
                { ...bindings[1]!, action: { kind: 'none' } },
              ],
            },
          }),
        ).ok,
      ).toBe(true);
    }
  });

  test('allows velocity-wheel on note edges and rejects unknown gesture effect kinds', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          mouse: {
            bindings: [
              {
                context: 'note-left-edge',
                trigger: { kind: 'wheel', source: 'y' },
                modifiers: [],
                action: { kind: 'velocity-wheel', fine: false },
              },
              {
                context: 'note-right-edge',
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
    const invalid = [
      {
        scope: 'marquee',
        modifiers: ['shift'],
        effect: { kind: 'future', operation: 'toggle' },
      },
    ];
    expect(
      resolveGestureOptions(
        invalid as unknown as Parameters<typeof resolveGestureOptions>[0],
        {
          scope: 'marquee',
          modifiers: { ctrl: false, shift: true, alt: false, meta: false },
          consumedModifiers: [],
          snapEnabled: true,
          baseAxis: 'free',
          baseSelectionOperation: 'replace',
        },
      ).ok,
    ).toBe(false);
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
      ({ context, trigger }) =>
        context === 'roll-empty' && trigger.kind === 'click',
    );
    expect(binding).toBeDefined();
    if (!binding) return;
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          mouse: {
            bindings: [
              ...defaults.mouse.bindings,
              { ...binding, action: { kind: 'none' } },
            ],
          },
        }),
      ).ok,
    ).toBe(false);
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
                  context,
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
                context: 'track-row',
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
    const invalidBindings: readonly PointerBinding[][] = [
      [
        {
          context: 'keyboard',
          trigger: { kind: 'wheel', source: 'x' },
          modifiers: [],
          action: { kind: 'pan', axis: 'time' },
        },
      ],
      [
        {
          context: 'roll-empty',
          trigger: { kind: 'click', button: 'left' },
          modifiers: [],
          action: { kind: 'pan', axis: 'time' },
        },
      ],
      [
        {
          context: 'roll-empty',
          trigger: { kind: 'wheel', source: 'xy' },
          modifiers: [],
          action: { kind: 'zoom', axis: 'time' },
        },
      ],
      [
        {
          context: 'tonnetz-node',
          trigger: { kind: 'drag', button: 'left' },
          modifiers: [],
          action: { kind: 'zoom', axis: 'pitch' },
        },
      ],
    ];
    for (const bindings of invalidBindings)
      expect(
        applyConfigPatch(defaults, deepFreeze({ mouse: { bindings } })).ok,
      ).toBe(false);
    const activeGestureNone: PointerBinding[] = [
      {
        context: 'active-gesture',
        trigger: { kind: 'press', button: 'left' },
        modifiers: ['shift'],
        action: { kind: 'none' },
      },
    ];
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings: activeGestureNone } }),
      ).ok,
    ).toBe(true);
    const invalidPress: PointerBinding[] = [
      {
        context: 'roll-empty',
        trigger: { kind: 'press', button: 'left' },
        modifiers: [],
        action: { kind: 'none' },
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
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          mouse: {
            gestureModifiers: [
              {
                scope: 'marquee',
                modifiers: ['ctrl'],
                effect: { kind: 'duplicate' },
              },
            ],
          },
        }),
      ).ok,
    ).toBe(false);
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          mouse: {
            gestureModifiers: [
              {
                scope: 'move',
                modifiers: ['shift'],
                effect: { kind: 'axis', value: 'time' },
              },
              {
                scope: 'move',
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
        context: 'track-row',
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        action: { kind: 'rename-track' },
      },
      {
        context: 'track-row',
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
        context: 'track-row',
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        action: { kind: 'select-track' },
      },
      {
        context: 'track-row',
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
      context: 'roll-empty',
      trigger: { kind: 'click', button: 'left' },
      modifiers: [],
      action: { kind: 'input-note' },
    };
    const doubleInput: PointerBinding = {
      context: 'roll-empty',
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
    const clickNone: PointerBinding = {
      ...clickInput,
      action: { kind: 'none' },
    };
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings: [clickNone, doubleInput] } }),
      ).ok,
    ).toBe(true);
    const maskedDoubleNone: PointerBinding[] = [
      { ...clickInput, modifiers: ['shift'] },
      doubleInput,
      {
        ...doubleInput,
        modifiers: ['shift'],
        action: { kind: 'none' },
      },
    ];
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ mouse: { bindings: maskedDoubleNone } }),
      ).ok,
    ).toBe(true);
  });

  test('detects source conflicts on axis-only wheel events hidden by diagonal priority', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const bindings: PointerBinding[] = [
      {
        context: 'roll-empty',
        trigger: { kind: 'wheel', source: 'x' },
        modifiers: [],
        action: { kind: 'pan', axis: 'time' },
      },
      {
        context: 'roll-empty',
        trigger: { kind: 'wheel', source: 'x' },
        modifiers: [],
        action: { kind: 'pan', axis: 'pitch' },
      },
      {
        context: 'roll-empty',
        trigger: { kind: 'wheel', source: 'y' },
        modifiers: [],
        action: { kind: 'zoom', axis: 'pitch' },
      },
    ];
    expect(
      applyConfigPatch(defaults, deepFreeze({ mouse: { bindings } })).ok,
    ).toBe(false);
  });
});
