import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import { isValidGridSpec } from '../../core/timeline';
import type { GridSpec } from '../../core/timeline';
import { isRecord, issue, unknownKeys } from './config-diagnostics';
import {
  appearanceFrom,
  appearancePatchShapeIssues,
  mergeAppearancePatch,
} from './appearance';
import type {
  AppConfig,
  ConfigIssue,
  ConfigPatch,
  ConfigResolution,
  KeyChord,
  Keymap,
  ShortcutCommand,
  UserPreferences,
  MousePreferences,
  PointerEditingPreferences,
} from './config';
import { normalizeKeyChord, sameKeyChord } from './key-chord';
import {
  mouseBindingsSchema,
  mousePatchSchema,
  mouseSchema,
} from './mouse-schema';
import {
  resolveGestureOptions,
  resolvePointerBinding,
} from './mouse-resolution';

function mouseFrom(
  defaults: MousePreferences,
  input: unknown,
  diagnostics: ConfigIssue[],
): MousePreferences {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(issue('mouse', 'InvalidValue', 'マウス設定が不正です。'));
    return defaults;
  }
  unknownKeys(
    input,
    ['bindings', 'gestureModifiers', 'editing', 'navigation'],
    'mouse',
    diagnostics,
  );
  const freeze = <T>(value: T): T => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      for (const child of Object.values(value)) freeze(child);
      Object.freeze(value);
    }
    return value;
  };
  const rawBindings = {
    bindings: 'bindings' in input ? input.bindings : defaults.bindings,
    gestureModifiers:
      'gestureModifiers' in input
        ? input.gestureModifiers
        : defaults.gestureModifiers,
  };
  const parsedBindings = mouseBindingsSchema.safeParse(rawBindings);
  let bindings = defaults.bindings;
  let gestureModifiers = defaults.gestureModifiers;
  let useParsedBindings = parsedBindings.success;
  if (parsedBindings.success) {
    const modifierOrder = ['ctrl', 'shift', 'alt', 'meta'] as const;
    const normalize = (modifiers: readonly (typeof modifierOrder)[number][]) =>
      Object.freeze(modifierOrder.filter((key) => modifiers.includes(key)));
    const candidateBindings = uniqueBy(
      parsedBindings.data.bindings.map((item) =>
        Object.freeze({ ...item, modifiers: normalize(item.modifiers) }),
      ),
      samePointerBinding,
    );
    const candidateModifiers = uniqueBy(
      parsedBindings.data.gestureModifiers.map((item) =>
        Object.freeze({ ...item, modifiers: normalize(item.modifiers) }),
      ),
      sameGestureBinding,
    );
    const allowedActions: Readonly<Record<string, readonly string[]>> = {
      'roll-empty': [
        'input-note',
        'clear-selection',
        'marquee',
        'pan',
        'zoom',
        'menu',
        'none',
        'command',
      ],
      'note-body': [
        'select',
        'move-note',
        'resize-left',
        'resize-right',
        'marquee',
        'velocity-drag',
        'delete-note',
        'velocity-wheel',
        'pan',
        'zoom',
        'menu',
        'none',
        'command',
      ],
      'note-left-edge': [
        'select',
        'move-note',
        'resize-left',
        'resize-right',
        'marquee',
        'velocity-drag',
        'velocity-wheel',
        'delete-note',
        'pan',
        'zoom',
        'menu',
        'none',
        'command',
      ],
      'note-right-edge': [
        'select',
        'move-note',
        'resize-right',
        'resize-left',
        'marquee',
        'velocity-drag',
        'velocity-wheel',
        'delete-note',
        'pan',
        'zoom',
        'menu',
        'none',
        'command',
      ],
      'velocity-tip': [
        'velocity-drag',
        'velocity-wheel',
        'pan',
        'zoom',
        'menu',
        'none',
        'command',
      ],
      'velocity-background': [
        'velocity-curve',
        'clear-selection',
        'pan',
        'zoom',
        'menu',
        'none',
        'command',
      ],
      'time-axis': [
        'head-scrub',
        'time-range',
        'loop-range',
        'loop-clear',
        'pan',
        'zoom',
        'menu',
        'none',
        'command',
      ],
      'time-marker': [
        'head-scrub',
        'time-range',
        'loop-range',
        'loop-clear',
        'pan',
        'zoom',
        'menu',
        'none',
        'command',
      ],
      keyboard: [
        'input-note',
        'select',
        'pan',
        'zoom',
        'menu',
        'none',
        'command',
      ],
      'tonnetz-node': [
        'input-note',
        'select',
        'pan',
        'zoom',
        'menu',
        'none',
        'command',
      ],
      'track-row': [
        'select-track',
        'rename-track',
        'reorder-track',
        'toggle-track-visibility',
        'toggle-track-solo',
        'solo-track',
        'menu',
        'none',
        'command',
      ],
      'track-visibility': [
        'toggle-track-visibility',
        'show-only-track',
        'menu',
        'none',
        'command',
      ],
      'track-solo': [
        'toggle-track-solo',
        'solo-track',
        'menu',
        'none',
        'command',
      ],
      'active-gesture': ['cancel', 'none'],
    };
    const triggerCompatible = candidateBindings.every(
      ({ context, trigger, action }) => {
        if (!allowedActions[context]?.includes(action.kind)) return false;
        const validContextTriggers: Readonly<
          Record<string, readonly string[]>
        > = {
          'roll-empty': ['click', 'double-click', 'drag', 'wheel'],
          'note-body': ['click', 'double-click', 'drag', 'wheel'],
          'note-left-edge': ['click', 'double-click', 'drag', 'wheel'],
          'note-right-edge': ['click', 'double-click', 'drag', 'wheel'],
          'velocity-tip': ['click', 'double-click', 'drag', 'wheel'],
          'velocity-background': ['click', 'double-click', 'drag', 'wheel'],
          'time-axis': ['click', 'double-click', 'drag', 'wheel'],
          'time-marker': ['click', 'double-click', 'drag', 'wheel'],
          keyboard: ['click', 'double-click', 'drag', 'wheel'],
          'tonnetz-node': ['click', 'double-click', 'drag', 'wheel'],
          'track-row': ['click', 'double-click', 'drag'],
          'track-visibility': ['click', 'double-click'],
          'track-solo': ['click', 'double-click'],
          'active-gesture': ['press'],
        };
        if (!validContextTriggers[context]?.includes(trigger.kind))
          return false;
        if (action.kind === 'pan') {
          if (context === 'keyboard' && action.axis !== 'pitch') return false;
          if (
            context === 'tonnetz-node' &&
            !['pitch', 'tonnetz-x'].includes(action.axis)
          )
            return false;
          if (
            ['time-axis', 'time-marker'].includes(context) &&
            action.axis !== 'time'
          )
            return false;
          if (action.axis === 'tonnetz-x' && context !== 'tonnetz-node')
            return false;
          if (
            action.axis === 'both' &&
            ![
              'roll-empty',
              'note-body',
              'note-left-edge',
              'note-right-edge',
            ].includes(context)
          )
            return false;
        }
        if (action.kind === 'zoom') {
          if (
            ['keyboard', 'tonnetz-node'].includes(context) &&
            action.axis !== 'pitch'
          )
            return false;
          if (
            ['time-axis', 'time-marker'].includes(context) &&
            action.axis !== 'time'
          )
            return false;
        }
        if (trigger.kind === 'wheel') {
          if (trigger.source === 'xy')
            return action.kind === 'pan' && action.axis === 'both';
          return (
            (action.kind === 'pan' ||
              action.kind === 'zoom' ||
              action.kind === 'velocity-wheel' ||
              action.kind === 'none') &&
            !(action.kind === 'pan' && action.axis === 'both') &&
            !(action.kind === 'zoom' && 'inputAxis' in action)
          );
        }
        if (trigger.kind === 'press')
          return (
            context === 'active-gesture' &&
            (action.kind === 'cancel' || action.kind === 'none')
          );
        if (action.kind === 'none') return context !== 'active-gesture';
        if (action.kind === 'pan') return trigger.kind === 'drag';
        if (action.kind === 'zoom')
          return trigger.kind === 'drag' && 'inputAxis' in action;
        if (action.kind === 'velocity-wheel') return false;
        if (action.kind === 'menu') return trigger.kind === 'click';
        if (action.kind === 'command')
          return trigger.kind === 'click' || trigger.kind === 'double-click';
        if (action.kind === 'input-note')
          return ['click', 'double-click', 'drag'].includes(trigger.kind);
        if (
          [
            'move-note',
            'resize-left',
            'resize-right',
            'marquee',
            'velocity-drag',
            'velocity-curve',
            'reorder-track',
            'time-range',
            'loop-range',
          ].includes(action.kind)
        )
          return trigger.kind === 'drag';
        if (
          [
            'delete-note',
            'clear-selection',
            'select-track',
            'rename-track',
            'toggle-track-visibility',
            'toggle-track-solo',
            'solo-track',
            'show-only-track',
            'loop-clear',
            'select',
          ].includes(action.kind)
        )
          return trigger.kind === 'click' || trigger.kind === 'double-click';
        if (action.kind === 'head-scrub')
          return ['click', 'double-click', 'drag'].includes(trigger.kind);
        return (
          trigger.kind === 'click' ||
          trigger.kind === 'double-click' ||
          trigger.kind === 'drag'
        );
      },
    );
    const contexts = new Set(candidateBindings.map(({ context }) => context));
    const triggers = candidateBindings
      .map(({ trigger }) => trigger)
      .filter(
        (item, index, all) =>
          all.findIndex((other) => sameValue(other, item)) === index,
      );
    let conflict = !triggerCompatible;
    let conflictDetail = !triggerCompatible ? 'trigger/action' : 'binding';
    const invalidGestureScope = candidateModifiers.some(({ scope, effect }) =>
      effect.kind === 'duplicate' || effect.kind === 'axis'
        ? scope !== 'move'
        : effect.kind === 'snap'
          ? !['input', 'move', 'resize'].includes(scope)
          : !['marquee', 'time-range'].includes(scope),
    );
    if (invalidGestureScope) {
      conflict = true;
      conflictDetail = 'gesture scope/effect';
    }
    for (const context of contexts)
      for (const trigger of triggers)
        for (const deltas of trigger.kind === 'wheel'
          ? [
              { deltaX: 0, deltaY: 1 },
              { deltaX: 1, deltaY: 0 },
              { deltaX: 1, deltaY: 1 },
            ]
          : [{ deltaX: 1, deltaY: 1 }])
          for (let mask = 0; mask < 16; mask += 1) {
            const modifiers = {
              ctrl: Boolean(mask & 1),
              shift: Boolean(mask & 2),
              alt: Boolean(mask & 4),
              meta: Boolean(mask & 8),
            };
            const result = resolvePointerBinding(candidateBindings, {
              context,
              trigger,
              modifiers,
              ...deltas,
            });
            if (!result.ok) {
              conflict = true;
              conflictDetail = `${context}:${trigger.kind}:${mask}`;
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
    for (const single of candidateBindings) {
      if (single.trigger.kind !== 'click') continue;
      for (const double of candidateBindings) {
        if (
          double.context !== single.context ||
          double.trigger.kind !== 'double-click' ||
          double.trigger.button !== single.trigger.button
        )
          continue;
        for (let mask = 0; mask < 16; mask += 1) {
          const modifiers = {
            ctrl: Boolean(mask & 1),
            shift: Boolean(mask & 2),
            alt: Boolean(mask & 4),
            meta: Boolean(mask & 8),
          };
          const clickResult = resolvePointerBinding(candidateBindings, {
            context: single.context,
            trigger: single.trigger,
            modifiers,
          });
          const doubleResult = resolvePointerBinding(candidateBindings, {
            context: double.context,
            trigger: double.trigger,
            modifiers,
          });
          const clickAction = clickResult.ok ? clickResult.value?.action : null;
          const doubleAction = doubleResult.ok
            ? doubleResult.value?.action
            : null;
          const mutatesProjectOrTrack =
            clickAction !== null &&
            clickAction !== undefined &&
            (mutatingClickKinds.has(clickAction.kind) ||
              (clickAction.kind === 'command' &&
                mutatingCommands.has(clickAction.command)));
          const requiresImmediateRelease =
            clickAction?.kind === 'menu' ||
            (clickAction?.kind === 'command' &&
              ['save-project', 'save-project-as', 'open-project'].includes(
                clickAction.command,
              ));
          const doubleHasAction =
            doubleAction !== null &&
            doubleAction !== undefined &&
            doubleAction.kind !== 'none';
          if (
            (mutatesProjectOrTrack || requiresImmediateRelease) &&
            doubleHasAction
          ) {
            conflict = true;
            conflictDetail = `${single.context}:click/double-click:${mask}`;
          }
        }
      }
    }
    for (const scope of [
      'input',
      'move',
      'resize',
      'marquee',
      'time-range',
    ] as const)
      for (let mask = 0; mask < 16; mask += 1) {
        const modifiers = {
          ctrl: Boolean(mask & 1),
          shift: Boolean(mask & 2),
          alt: Boolean(mask & 4),
          meta: Boolean(mask & 8),
        };
        const result = resolveGestureOptions(candidateModifiers, {
          scope,
          modifiers,
          consumedModifiers: [],
          snapEnabled: true,
          baseAxis: 'free',
          baseSelectionOperation: 'replace',
        });
        if (!result.ok) {
          conflict = true;
          conflictDetail = `${scope}:${mask}`;
        }
      }
    if (conflict) {
      useParsedBindings = false;
      diagnostics.push(
        issue(
          'mouse.bindings',
          'ConflictingPointerBinding',
          `割当が競合しています (${conflictDetail})。`,
        ),
      );
    } else {
      bindings = freeze(candidateBindings);
      gestureModifiers = freeze(candidateModifiers);
    }
  } else if ('bindings' in input || 'gestureModifiers' in input) {
    diagnostics.push(
      issue('mouse.bindings', 'InvalidValue', '割当または補助割当が不正です。'),
    );
  }
  const candidateEditing: Record<string, unknown> = { ...defaults.editing };
  if (input.editing !== undefined && !isRecord(input.editing))
    diagnostics.push(
      issue('mouse.editing', 'InvalidValue', '編集設定が不正です。'),
    );
  if (isRecord(input.editing)) {
    unknownKeys(
      input.editing,
      Object.keys(defaults.editing),
      'mouse.editing',
      diagnostics,
    );
    for (const [key, value] of Object.entries(input.editing)) {
      if (!(key in defaults.editing)) continue;
      if (key === 'fixedLength' && isRecord(value)) {
        unknownKeys(
          value,
          ['noteQuarters', 'kind'],
          'mouse.editing.fixedLength',
          diagnostics,
        );
        const fixedLength = { ...defaults.editing.fixedLength };
        const noteQuarters =
          mouseSchema.shape.editing.shape.fixedLength.shape.noteQuarters.safeParse(
            value.noteQuarters,
          );
        if ('noteQuarters' in value) {
          if (noteQuarters.success)
            fixedLength.noteQuarters = noteQuarters.data;
          else
            diagnostics.push(
              issue(
                'mouse.editing.fixedLength.noteQuarters',
                'InvalidValue',
                '固定音長の値が不正です。',
              ),
            );
        }
        const fixedKind =
          mouseSchema.shape.editing.shape.fixedLength.shape.kind.safeParse(
            value.kind,
          );
        if ('kind' in value) {
          if (fixedKind.success) fixedLength.kind = fixedKind.data;
          else
            diagnostics.push(
              issue(
                'mouse.editing.fixedLength.kind',
                'InvalidValue',
                '固定音長の種類が不正です。',
              ),
            );
        }
        candidateEditing.fixedLength = freeze(fixedLength);
        continue;
      }
      const validator =
        mouseSchema.shape.editing.shape[key as keyof PointerEditingPreferences];
      const parsed = validator.safeParse(value);
      if (parsed.success) candidateEditing[key] = freeze(parsed.data);
      else
        diagnostics.push(
          issue(`mouse.editing.${key}`, 'InvalidValue', '編集設定が不正です。'),
        );
    }
  }
  const candidateNavigation = navigationFrom(
    defaults.navigation,
    input.navigation,
    diagnostics,
  );
  const validEditing = mouseSchema.shape.editing.safeParse(candidateEditing);
  const result = mouseSchema.safeParse({
    bindings,
    gestureModifiers,
    editing: validEditing.success ? candidateEditing : defaults.editing,
    navigation: candidateNavigation,
  });
  if (!result.success) return defaults;
  return freeze({
    ...result.data,
    bindings: useParsedBindings ? result.data.bindings : defaults.bindings,
    gestureModifiers: useParsedBindings
      ? result.data.gestureModifiers
      : defaults.gestureModifiers,
  });
}

function mergeMouseNavigation(
  current: MousePreferences['navigation'],
  patch: unknown,
): MousePreferences['navigation'] {
  if (!isRecord(patch)) return current;
  const axisGroup = (key: 'scroll' | 'pan' | 'wheelZoom' | 'dragZoom') => {
    const currentGroup = current[key] as Record<string, unknown>;
    const patchGroup = isRecord(patch[key]) ? patch[key] : {};
    const next: Record<string, unknown> = { ...currentGroup };
    for (const axis of Object.keys(currentGroup))
      if (isRecord(patchGroup[axis]))
        next[axis] = {
          ...(currentGroup[axis] as object),
          ...(patchGroup[axis] as object),
        };
    return Object.freeze(next);
  };
  return Object.freeze({
    ...current,
    ...patch,
    scroll: axisGroup('scroll'),
    pan: axisGroup('pan'),
    wheelZoom: axisGroup('wheelZoom'),
    dragZoom: axisGroup('dragZoom'),
    autoScroll: Object.freeze({
      ...current.autoScroll,
      ...(isRecord(patch.autoScroll) ? patch.autoScroll : {}),
    }),
  }) as MousePreferences['navigation'];
}

function navigationFrom(
  defaults: MousePreferences['navigation'],
  input: unknown,
  diagnostics: ConfigIssue[],
): MousePreferences['navigation'] {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(
      issue('mouse.navigation', 'InvalidValue', '視点設定が不正です。'),
    );
    return defaults;
  }
  unknownKeys(
    input,
    [
      'scroll',
      'pan',
      'wheelZoom',
      'dragZoom',
      'timeZoomAnchor',
      'pitchZoomAnchor',
      'autoScroll',
      'followResume',
    ],
    'mouse.navigation',
    diagnostics,
  );
  const schemaShape = mouseSchema.shape.navigation.shape;
  const result: Record<string, unknown> = { ...defaults };
  const groups = ['scroll', 'pan', 'wheelZoom', 'dragZoom'] as const;
  const groupAxes: Readonly<
    Record<(typeof groups)[number], readonly string[]>
  > = {
    scroll: ['time', 'pitch', 'tonnetz'],
    pan: ['time', 'pitch', 'tonnetz'],
    wheelZoom: ['time', 'pitch'],
    dragZoom: ['time', 'pitch'],
  };
  for (const group of groups) {
    if (!(group in input)) continue;
    const rawGroup = input[group];
    if (!isRecord(rawGroup)) {
      diagnostics.push(
        issue(
          `mouse.navigation.${group}`,
          'InvalidValue',
          '視点設定が不正です。',
        ),
      );
      continue;
    }
    unknownKeys(
      rawGroup,
      groupAxes[group],
      `mouse.navigation.${group}`,
      diagnostics,
    );
    const fallbackGroup = defaults[group] as Record<string, unknown>;
    const nextGroup: Record<string, unknown> = { ...fallbackGroup };
    for (const axis of groupAxes[group]) {
      if (!(axis in rawGroup)) continue;
      const rawAxis = rawGroup[axis];
      const fallbackAxis = fallbackGroup[axis];
      if (!isRecord(rawAxis) || !isRecord(fallbackAxis)) {
        diagnostics.push(
          issue(
            `mouse.navigation.${group}.${axis}`,
            'InvalidValue',
            '軸の設定が不正です。',
          ),
        );
        continue;
      }
      unknownKeys(
        rawAxis,
        ['gain', 'reverse'],
        `mouse.navigation.${group}.${axis}`,
        diagnostics,
      );
      const nextAxis: Record<string, unknown> = { ...fallbackAxis };
      const axisSchema = mouseSchema.shape.navigation.shape.scroll.shape.time;
      for (const key of ['gain', 'reverse'] as const) {
        if (!(key in rawAxis)) continue;
        const parsed = axisSchema.shape[key].safeParse(rawAxis[key]);
        if (parsed.success) nextAxis[key] = parsed.data;
        else
          diagnostics.push(
            issue(
              `mouse.navigation.${group}.${axis}.${key}`,
              'InvalidValue',
              '軸の設定が不正です。',
            ),
          );
      }
      nextGroup[axis] = Object.freeze(nextAxis);
    }
    result[group] = Object.freeze(nextGroup);
  }
  for (const key of [
    'timeZoomAnchor',
    'pitchZoomAnchor',
    'followResume',
  ] as const) {
    if (!(key in input)) continue;
    const parsed = schemaShape[key].safeParse(input[key]);
    if (parsed.success) result[key] = parsed.data;
    else
      diagnostics.push(
        issue(
          `mouse.navigation.${key}`,
          'InvalidValue',
          '視点設定が不正です。',
        ),
      );
  }
  if ('autoScroll' in input) {
    if (!isRecord(input.autoScroll))
      diagnostics.push(
        issue(
          'mouse.navigation.autoScroll',
          'InvalidValue',
          '自動スクロール設定が不正です。',
        ),
      );
    else {
      const fallback = defaults.autoScroll;
      const next: Record<string, unknown> = { ...fallback };
      const autoShape = schemaShape.autoScroll.shape;
      unknownKeys(
        input.autoScroll,
        Object.keys(fallback),
        'mouse.navigation.autoScroll',
        diagnostics,
      );
      for (const key of Object.keys(fallback) as (keyof typeof fallback)[]) {
        if (!(key in input.autoScroll)) continue;
        const parsed = autoShape[key].safeParse(input.autoScroll[key]);
        if (parsed.success) next[key] = parsed.data;
        else
          diagnostics.push(
            issue(
              `mouse.navigation.autoScroll.${key}`,
              'InvalidValue',
              '自動スクロール設定が不正です。',
            ),
          );
      }
      result.autoScroll = Object.freeze(next);
    }
  }
  return freezeNavigation(result) as MousePreferences['navigation'];
}

function freezeNavigation<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeNavigation(child);
    Object.freeze(value);
  }
  return value;
}

function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object')
    return false;
  const leftEntries = Object.entries(left);
  const rightEntries = Object.entries(right);
  return (
    leftEntries.length === rightEntries.length &&
    leftEntries.every(
      ([key, value]) =>
        Object.hasOwn(right, key) &&
        sameValue(value, (right as Record<string, unknown>)[key]),
    )
  );
}

function uniqueBy<T>(items: readonly T[], same: (a: T, b: T) => boolean): T[] {
  return items.filter(
    (item, index) => items.findIndex((other) => same(item, other)) === index,
  );
}

function samePointerBinding(
  a: MousePreferences['bindings'][number],
  b: MousePreferences['bindings'][number],
): boolean {
  if (
    a.context !== b.context ||
    a.modifiers.length !== b.modifiers.length ||
    a.modifiers.some((key, index) => key !== b.modifiers[index])
  )
    return false;
  const sameTrigger =
    a.trigger.kind === 'wheel' && b.trigger.kind === 'wheel'
      ? a.trigger.source === b.trigger.source
      : a.trigger.kind !== 'wheel' &&
        b.trigger.kind !== 'wheel' &&
        a.trigger.kind === b.trigger.kind &&
        a.trigger.button === b.trigger.button;
  if (!sameTrigger || a.action.kind !== b.action.kind) return false;
  switch (a.action.kind) {
    case 'select':
      return (
        b.action.kind === 'select' && a.action.operation === b.action.operation
      );
    case 'pan':
      return b.action.kind === 'pan' && a.action.axis === b.action.axis;
    case 'zoom':
      return (
        b.action.kind === 'zoom' &&
        a.action.axis === b.action.axis &&
        a.action.inputAxis === b.action.inputAxis
      );
    case 'velocity-wheel':
      return (
        b.action.kind === 'velocity-wheel' && a.action.fine === b.action.fine
      );
    case 'command':
      return (
        b.action.kind === 'command' && a.action.command === b.action.command
      );
    default:
      return b.action.kind === a.action.kind;
  }
}

function sameGestureBinding(
  a: MousePreferences['gestureModifiers'][number],
  b: MousePreferences['gestureModifiers'][number],
): boolean {
  if (
    a.scope !== b.scope ||
    a.modifiers.length !== b.modifiers.length ||
    a.modifiers.some((key, index) => key !== b.modifiers[index]) ||
    a.effect.kind !== b.effect.kind
  )
    return false;
  switch (a.effect.kind) {
    case 'duplicate':
      return b.effect.kind === 'duplicate';
    case 'axis':
      return b.effect.kind === 'axis' && a.effect.value === b.effect.value;
    case 'snap':
      return b.effect.kind === 'snap' && a.effect.value === b.effect.value;
    case 'selection':
      return (
        b.effect.kind === 'selection' &&
        a.effect.operation === b.effect.operation
      );
  }
}

function preferencesFrom(
  defaults: UserPreferences,
  input: unknown,
  diagnostics: ConfigIssue[],
): UserPreferences {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(
      issue('preferences', 'InvalidValue', '設定の形式が不正です。'),
    );
    return defaults;
  }

  const keys = [
    'headAfterInsert',
    'snapEnabled',
    'grid',
    'followPlayback',
    'metronomeEnabled',
    'pasteToSourceTrack',
    'velocityLaneVisible',
  ] as const;
  unknownKeys(input, keys, 'preferences', diagnostics);

  let headAfterInsert = defaults.headAfterInsert;
  if ('headAfterInsert' in input) {
    if (
      input.headAfterInsert === 'drag-start' ||
      input.headAfterInsert === 'drag-end'
    )
      headAfterInsert = input.headAfterInsert;
    else
      diagnostics.push(
        issue(
          'preferences.headAfterInsert',
          'InvalidValue',
          '入力後の編集ヘッド設定が不正です。',
        ),
      );
  }

  const booleanPreference = (
    key:
      | 'snapEnabled'
      | 'followPlayback'
      | 'metronomeEnabled'
      | 'pasteToSourceTrack'
      | 'velocityLaneVisible',
    fallback: boolean,
  ): boolean => {
    if (!(key in input)) return fallback;
    const value = input[key];
    if (typeof value === 'boolean') return value;
    diagnostics.push(
      issue(`preferences.${key}`, 'InvalidValue', '設定値が不正です。'),
    );
    return fallback;
  };

  let grid = defaults.grid;
  if ('grid' in input) {
    const value = input.grid;
    if (isRecord(value)) {
      unknownKeys(
        value,
        ['noteQuarters', 'kind', 'swing'],
        'preferences.grid',
        diagnostics,
      );
      const candidate = { ...defaults.grid, ...value };
      if (isValidGridSpec(candidate as GridSpec)) {
        grid = Object.freeze({
          noteQuarters: candidate.noteQuarters as number,
          kind: candidate.kind as GridSpec['kind'],
          swing: candidate.swing as number,
        });
      } else {
        diagnostics.push(
          issue('preferences.grid', 'InvalidValue', 'グリッド設定が不正です。'),
        );
      }
    } else {
      diagnostics.push(
        issue('preferences.grid', 'InvalidValue', 'グリッド設定が不正です。'),
      );
    }
  }

  return Object.freeze({
    headAfterInsert,
    snapEnabled: booleanPreference('snapEnabled', defaults.snapEnabled),
    grid,
    followPlayback: booleanPreference(
      'followPlayback',
      defaults.followPlayback,
    ),
    metronomeEnabled: booleanPreference(
      'metronomeEnabled',
      defaults.metronomeEnabled,
    ),
    pasteToSourceTrack: booleanPreference(
      'pasteToSourceTrack',
      defaults.pasteToSourceTrack,
    ),
    velocityLaneVisible: booleanPreference(
      'velocityLaneVisible',
      defaults.velocityLaneVisible,
    ),
  });
}

function chordFrom(value: unknown): KeyChord | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.key !== 'string' ||
    value.key.length === 0 ||
    typeof value.ctrl !== 'boolean' ||
    typeof value.shift !== 'boolean' ||
    typeof value.alt !== 'boolean' ||
    typeof value.meta !== 'boolean'
  )
    return null;
  const normalized = normalizeKeyChord({
    key: value.key,
    ctrl: value.ctrl,
    shift: value.shift,
    alt: value.alt,
    meta: value.meta,
  });
  return normalized.ok ? normalized.value : null;
}

function keymapFrom(
  defaults: Keymap,
  input: unknown,
  diagnostics: ConfigIssue[],
): Keymap {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(
      issue('keymap', 'InvalidValue', 'キーマップの形式が不正です。'),
    );
    return defaults;
  }

  const commands = Object.keys(defaults) as ShortcutCommand[];
  unknownKeys(input, commands, 'keymap', diagnostics);
  const resolved: Partial<Record<ShortcutCommand, readonly KeyChord[]>> = {};
  const customCommands = new Set<ShortcutCommand>();

  for (const command of commands) {
    if (!(command in input)) {
      resolved[command] = defaults[command];
      continue;
    }

    const value = input[command];
    const chords = Array.isArray(value) ? value.map(chordFrom) : null;
    if (chords === null || chords.some((chord) => chord === null)) {
      diagnostics.push(
        issue(
          `keymap.${command}`,
          'InvalidValue',
          'キーの組み合わせが不正です。',
        ),
      );
      resolved[command] = defaults[command];
      continue;
    }

    const validChords = chords as KeyChord[];
    const rawChords = value as unknown[];
    for (let index = 0; index < rawChords.length; index += 1) {
      const chordValue = rawChords[index];
      if (isRecord(chordValue))
        unknownKeys(
          chordValue,
          ['key', 'ctrl', 'shift', 'alt', 'meta'],
          `keymap.${command}.${index}`,
          diagnostics,
        );
    }

    const uniqueChords: KeyChord[] = [];
    for (const chord of validChords)
      if (!uniqueChords.some((existing) => sameKeyChord(chord, existing)))
        uniqueChords.push(chord);
    const frozenChords = Object.freeze(uniqueChords);
    resolved[command] = frozenChords;
    customCommands.add(command);
  }

  while (true) {
    let conflict:
      | Readonly<{ earlier: ShortcutCommand; later: ShortcutCommand }>
      | undefined;
    for (let laterIndex = 1; laterIndex < commands.length; laterIndex += 1) {
      const later = commands[laterIndex];
      if (later === undefined) continue;
      const laterChords = resolved[later] ?? defaults[later];
      for (let earlierIndex = 0; earlierIndex < laterIndex; earlierIndex += 1) {
        const earlier = commands[earlierIndex];
        if (earlier === undefined) continue;
        const earlierChords = resolved[earlier] ?? defaults[earlier];
        if (
          laterChords.some((chord) =>
            earlierChords.some((used) => sameKeyChord(chord, used)),
          )
        ) {
          conflict = Object.freeze({ earlier, later });
          break;
        }
      }
      if (conflict !== undefined) break;
    }
    if (conflict === undefined) break;

    const commandToReset = customCommands.has(conflict.later)
      ? conflict.later
      : customCommands.has(conflict.earlier)
        ? conflict.earlier
        : undefined;
    if (commandToReset === undefined) break;
    diagnostics.push(
      issue(
        `keymap.${commandToReset}`,
        'ConflictingKey',
        'ほかのコマンドと同じキーが使われています。',
      ),
    );
    resolved[commandToReset] = defaults[commandToReset];
    customCommands.delete(commandToReset);
  }

  return Object.freeze(resolved as Keymap);
}

export function resolveConfig(
  defaults: AppConfig,
  userInput: unknown,
): ConfigResolution {
  if (userInput === null || userInput === undefined)
    return Object.freeze({ config: defaults, diagnostics: Object.freeze([]) });

  const diagnostics: ConfigIssue[] = [];
  if (!isRecord(userInput)) {
    return Object.freeze({
      config: defaults,
      diagnostics: Object.freeze([
        issue('', 'InvalidConfig', '設定データの形式が不正です。'),
      ]),
    });
  }

  if (userInput.version !== 0) {
    return Object.freeze({
      config: defaults,
      diagnostics: Object.freeze([
        issue(
          'version',
          'UnknownVersion',
          '設定のバージョンに対応していません。',
        ),
      ]),
    });
  }

  unknownKeys(
    userInput,
    ['version', 'preferences', 'keymap', 'appearance', 'mouse'],
    '',
    diagnostics,
  );
  const config: AppConfig = Object.freeze({
    version: 0,
    preferences: preferencesFrom(
      defaults.preferences,
      userInput.preferences,
      diagnostics,
    ),
    keymap: keymapFrom(defaults.keymap, userInput.keymap, diagnostics),
    appearance: appearanceFrom(
      defaults.appearance,
      userInput.appearance,
      diagnostics,
    ),
    mouse: mouseFrom(defaults.mouse, userInput.mouse, diagnostics),
  });
  return Object.freeze({ config, diagnostics: Object.freeze(diagnostics) });
}

function patchShapeIssues(patch: unknown): readonly ConfigIssue[] {
  const diagnostics: ConfigIssue[] = [];
  if (!isRecord(patch))
    return Object.freeze([
      issue('', 'InvalidValue', '設定の更新内容が不正です。'),
    ]);
  unknownKeys(
    patch,
    ['preferences', 'keymap', 'appearance', 'mouse'],
    '',
    diagnostics,
  );
  for (const key of ['preferences', 'keymap', 'appearance', 'mouse'] as const) {
    if (!(key in patch)) continue;
    if (!isRecord(patch[key])) {
      diagnostics.push(
        issue(key, 'InvalidValue', '設定の更新内容が不正です。'),
      );
      continue;
    }
    if (key === 'preferences')
      unknownKeys(
        patch[key],
        [
          'headAfterInsert',
          'snapEnabled',
          'grid',
          'followPlayback',
          'metronomeEnabled',
          'pasteToSourceTrack',
          'velocityLaneVisible',
        ],
        key,
        diagnostics,
      );
    if (key === 'appearance')
      diagnostics.push(...appearancePatchShapeIssues(patch.appearance));
    if (key === 'mouse' && isRecord(patch.mouse))
      if (!mousePatchSchema.safeParse(patch.mouse).success)
        diagnostics.push(
          issue('mouse', 'InvalidValue', 'マウス設定の更新内容が不正です。'),
        );
  }
  return Object.freeze(diagnostics);
}

export function applyConfigPatch(
  config: AppConfig,
  patch: ConfigPatch,
): Result<AppConfig, readonly ConfigIssue[]> {
  const shapeIssues = patchShapeIssues(patch);
  if (shapeIssues.length > 0) return err(shapeIssues);

  const patchedMouse =
    patch.mouse === undefined
      ? config.mouse
      : {
          ...config.mouse,
          ...patch.mouse,
          editing: {
            ...config.mouse.editing,
            ...patch.mouse.editing,
            fixedLength: {
              ...config.mouse.editing.fixedLength,
              ...patch.mouse.editing?.fixedLength,
            },
          },
          navigation: mergeMouseNavigation(
            config.mouse.navigation,
            patch.mouse.navigation,
          ),
        };
  const hasMouseChange = !sameValue(patchedMouse, config.mouse);
  const resolved = resolveConfig(config, {
    version: 0,
    preferences: { ...config.preferences, ...patch.preferences },
    keymap: { ...config.keymap, ...patch.keymap },
    appearance: mergeAppearancePatch(config.appearance, patch.appearance),
    ...(hasMouseChange ? { mouse: patchedMouse } : {}),
  });
  if (resolved.diagnostics.length > 0) return err(resolved.diagnostics);
  if (sameValue(resolved.config.mouse, config.mouse))
    return ok(Object.freeze({ ...resolved.config, mouse: config.mouse }));
  return ok(resolved.config);
}
