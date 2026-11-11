import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  WheelEvent as ReactWheelEvent,
} from 'react';
import type {
  GestureModifierBinding,
  GestureModifierEffect,
  GestureModifierScope,
  ModifierKey,
  MousePreferences,
  PointerAction,
  PointerBinding,
  PointerContext,
  PointerTrigger,
  ShortcutCommand,
} from '../application/config';
import {
  inspectMouseBindings,
  isAllowedGestureModifierBinding,
  isAllowedPointerBinding,
  normalizeBindingKey,
  normalizeGestureModifierBindings,
  normalizePointerBindings,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';
import {
  AssignmentTable,
  type AssignmentColumn,
  type AssignmentTableAction,
  type AssignmentTableGroup,
  type AssignmentTableRow,
} from './AssignmentTable';
import { SHORTCUT_COMMANDS } from './shortcutCommands';
import { displayBindingKey } from './keyLabel';

type Props = Readonly<{
  mouse: MousePreferences;
  defaultMouse: MousePreferences;
  dragThresholdPx: number;
  onIntent: (intent: EditorIntent) => void;
}>;
type Choice<T> = Readonly<{ value: T; label: string }>;
type PointerEntry = Readonly<{
  binding: PointerBinding;
  sourceIndex: number | null;
}>;
type IndexedPointerEntry = Readonly<{
  binding: PointerBinding;
  sourceIndex: number;
}>;
type GestureEntry = Readonly<{
  binding: GestureModifierBinding;
  sourceIndex: number | null;
}>;
type IndexedGestureEntry = Readonly<{
  binding: GestureModifierBinding;
  sourceIndex: number;
}>;
type CandidateOperation = Readonly<{
  kind: 'candidate';
  target: 'pointer' | 'gesture';
  mode: 'add' | 'replace';
  context: PointerContext | null;
  scope: GestureModifierScope | null;
  sourceIndex: number | null;
  action: PointerAction | null;
  effect: GestureModifierEffect | null;
  key?: string;
}>;
type DeleteOperation = Readonly<{
  kind: 'delete';
  target: 'pointer' | 'gesture';
  context: PointerContext | null;
  scope: GestureModifierScope | null;
  sourceIndex: number;
  remaining: readonly PointerEntry[] | readonly GestureEntry[];
}>;
type Operation = CandidateOperation | DeleteOperation;
type ActionChoice = Readonly<{
  key: string;
  label: string;
  action: PointerAction;
}>;
type EffectChoice = Readonly<{
  key: string;
  label: string;
  effect: GestureModifierEffect;
}>;
type PointerRemovalChoice = Readonly<{
  sourceIndex: number;
  binding: PointerBinding;
  contexts: readonly PointerContext[];
  label: string;
}>;
type GestureRemovalChoice = Readonly<{
  sourceIndex: number;
  scopes: readonly GestureModifierScope[];
  label: string;
}>;
type GestureConflict = Extract<
  ReturnType<typeof inspectMouseBindings>['conflicts'][number],
  { kind: 'gesture' }
>;
type GestureConflictRow = Readonly<{
  conflict: GestureConflict;
  indices: readonly number[];
}>;

const withoutPointerContexts = (
  binding: PointerBinding,
  contexts: ReadonlySet<PointerContext>,
): PointerBinding | null => {
  const remaining = binding.contexts.filter(
    (context) => !contexts.has(context),
  );
  return remaining.length ? { ...binding, contexts: remaining } : null;
};
const withoutGestureScopes = (
  binding: GestureModifierBinding,
  scopesToRemove: ReadonlySet<GestureModifierScope>,
): GestureModifierBinding | null => {
  const scopes = binding.scopes.filter((value) => !scopesToRemove.has(value));
  return scopes.length ? { ...binding, scopes } : null;
};
const sameGestureBinding = (
  left: GestureModifierBinding,
  right: GestureModifierBinding,
): boolean =>
  JSON.stringify(normalizeGestureModifierBindings([left])) ===
  JSON.stringify(normalizeGestureModifierBindings([right]));
const sameGestureEffectModifiers = (
  left: GestureModifierBinding,
  right: GestureModifierBinding,
): boolean => {
  const normalizedLeft = normalizeGestureModifierBindings([left])[0];
  const normalizedRight = normalizeGestureModifierBindings([right])[0];
  return (
    normalizedLeft !== undefined &&
    normalizedRight !== undefined &&
    normalizedLeft.effect.kind === normalizedRight.effect.kind &&
    JSON.stringify(normalizedLeft.effect) ===
      JSON.stringify(normalizedRight.effect) &&
    JSON.stringify(normalizedLeft.modifiers) ===
      JSON.stringify(normalizedRight.modifiers) &&
    normalizedLeft.key === normalizedRight.key
  );
};

const MODIFIERS: readonly Readonly<{ value: ModifierKey; label: string }>[] = [
  { value: 'ctrl', label: 'Ctrl' },
  { value: 'shift', label: 'Shift' },
  { value: 'alt', label: 'Alt' },
  { value: 'meta', label: 'Meta' },
];
const CONTEXTS: readonly Choice<PointerContext>[] = [
  { value: 'roll-empty', label: 'ピアノロールの空白' },
  { value: 'note-body', label: 'ノート本体' },
  { value: 'note-left-edge', label: 'ノートの左端' },
  { value: 'note-right-edge', label: 'ノートの右端' },
  { value: 'velocity-tip', label: 'ベロシティの先端' },
  { value: 'velocity-background', label: 'ベロシティの背景' },
  { value: 'time-axis', label: '時間軸' },
  { value: 'time-marker', label: '時間軸の印' },
  { value: 'keyboard', label: '鍵盤' },
  { value: 'tonnetz-node', label: 'トネッツのノード' },
  { value: 'track-row', label: 'トラック行' },
  { value: 'track-visibility', label: 'トラックの表示' },
  { value: 'track-solo', label: 'トラックのソロ' },
  { value: 'active-gesture', label: '操作中' },
];
type EditablePointerContext = Exclude<PointerContext, 'active-gesture'>;
const POINTER_TABLES: readonly Readonly<{
  key: 'surface' | 'tracks';
  title: string;
  ariaLabel: string;
  groups: readonly Readonly<{
    title: string | null;
    contexts: readonly EditablePointerContext[];
  }>[];
}>[] = [
  {
    key: 'surface',
    title: '編集面',
    ariaLabel: '編集面の開始割当',
    groups: [
      { title: 'ピアノロール', contexts: ['roll-empty'] },
      {
        title: 'ノート',
        contexts: ['note-body', 'note-left-edge', 'note-right-edge'],
      },
      {
        title: 'ベロシティ',
        contexts: ['velocity-tip', 'velocity-background'],
      },
      { title: '時間軸', contexts: ['time-axis', 'time-marker'] },
      { title: '鍵盤', contexts: ['keyboard'] },
      { title: 'トネッツ', contexts: ['tonnetz-node'] },
    ],
  },
  {
    key: 'tracks',
    title: 'トラック一覧',
    ariaLabel: 'トラック一覧の開始割当',
    groups: [
      {
        title: null,
        contexts: ['track-row', 'track-visibility', 'track-solo'],
      },
    ],
  },
];
const POINTER_CONTEXTS = POINTER_TABLES.flatMap((table) =>
  table.groups.flatMap((group) => group.contexts),
);
const POINTER_CONTEXT_HEADERS: Readonly<
  Record<EditablePointerContext, string>
> = {
  'roll-empty': '空白',
  'note-body': '本体',
  'note-left-edge': '左端',
  'note-right-edge': '右端',
  'velocity-tip': '先端',
  'velocity-background': '背景',
  'time-axis': '空白',
  'time-marker': '印',
  keyboard: '鍵盤',
  'tonnetz-node': 'ノード',
  'track-row': '行',
  'track-visibility': '表示',
  'track-solo': 'ソロ',
};
const SCOPES: readonly Choice<GestureModifierScope>[] = [
  { value: 'input', label: 'ノートの入力' },
  { value: 'move', label: 'ノートの移動' },
  { value: 'resize', label: 'ノートのリサイズ' },
  { value: 'marquee', label: '矩形選択' },
  { value: 'time-range', label: '時間範囲選択' },
];
const GESTURE_TABLES: readonly Readonly<{
  key: 'note' | 'selection';
  title: string;
  ariaLabel: string;
  columns: readonly Readonly<{
    value: GestureModifierScope;
    shortLabel: string;
  }>[];
}>[] = [
  {
    key: 'note',
    title: 'ノートの操作',
    ariaLabel: 'ノートの操作の補助割当',
    columns: [
      { value: 'input', shortLabel: '入力' },
      { value: 'move', shortLabel: '移動' },
      { value: 'resize', shortLabel: 'リサイズ' },
    ],
  },
  {
    key: 'selection',
    title: '範囲選択',
    ariaLabel: '範囲選択の補助割当',
    columns: [
      { value: 'marquee', shortLabel: '矩形選択' },
      { value: 'time-range', shortLabel: '時間範囲選択' },
    ],
  },
];
const BUTTONS: readonly Choice<'left' | 'middle' | 'right'>[] = [
  { value: 'left', label: '左' },
  { value: 'middle', label: '中' },
  { value: 'right', label: '右' },
];
const WHEEL_SOURCES: readonly Choice<'y' | 'x' | 'y-or-x' | 'xy'>[] = [
  { value: 'y', label: '縦' },
  { value: 'x', label: '横' },
  { value: 'y-or-x', label: '縦か横' },
  { value: 'xy', label: '縦横' },
];
const TRIGGER_KINDS: readonly Choice<
  Exclude<PointerTrigger['kind'], 'press'>
>[] = [
  { value: 'click', label: 'クリック' },
  { value: 'double-click', label: 'ダブルクリック' },
  { value: 'drag', label: 'ドラッグ' },
  { value: 'wheel', label: 'ホイール' },
];
type SimplePointerActionKind = Exclude<
  PointerAction['kind'],
  'select' | 'pan' | 'zoom' | 'velocity-wheel' | 'command'
>;
const SIMPLE_ACTIONS: readonly Readonly<{
  kind: SimplePointerActionKind;
  label: string;
}>[] = [
  { kind: 'input-note', label: 'ノート入力' },
  { kind: 'clear-selection', label: '選択解除' },
  { kind: 'marquee', label: '矩形選択' },
  { kind: 'move-note', label: 'ノート移動' },
  { kind: 'resize-left', label: '左端リサイズ' },
  { kind: 'resize-right', label: '右端リサイズ' },
  { kind: 'delete-note', label: 'ノート削除' },
  { kind: 'velocity-drag', label: 'ベロシティ変更' },
  { kind: 'velocity-curve', label: 'ベロシティカーブ入力' },
  { kind: 'head-scrub', label: '再生位置を移動' },
  { kind: 'time-range', label: '時間範囲選択' },
  { kind: 'loop-range', label: 'ループ範囲選択' },
  { kind: 'loop-clear', label: 'ループ解除' },
  { kind: 'menu', label: 'メニュー' },
  { kind: 'cancel', label: '操作を取り消す' },
  { kind: 'select-track', label: '編集対象トラックを選択' },
  { kind: 'rename-track', label: 'トラック名を変更' },
  { kind: 'reorder-track', label: 'トラックを並べ替え' },
  { kind: 'toggle-track-visibility', label: 'トラックの表示切替' },
  { kind: 'toggle-track-solo', label: 'トラックのソロ切替' },
  { kind: 'solo-track', label: 'このトラックだけをソロ' },
  { kind: 'show-only-track', label: 'このトラックだけを表示' },
];
const ACTION_VALUES = [
  { value: 'replace', label: '置換' },
  { value: 'add', label: '追加' },
  { value: 'remove', label: '除外' },
  { value: 'toggle', label: '反転' },
] as const;
const AXIS_VALUES = [
  { value: 'time', label: '時間' },
  { value: 'pitch', label: '音高' },
  { value: 'both', label: '時間と音高' },
  { value: 'tonnetz-x', label: 'トネッツの横' },
] as const;
type GestureAxis = Extract<GestureModifierEffect, { kind: 'axis' }>['value'];
type WheelTrigger = Extract<PointerTrigger, { kind: 'wheel' }>;
const BUTTON_ORDER = { left: 0, middle: 1, right: 2 } as const;
const TRIGGER_ORDER = {
  click: 0,
  'double-click': 1,
  drag: 2,
  wheel: 3,
  press: 4,
} as const;
const MODIFIER_ORDER: Readonly<Record<ModifierKey, number>> = {
  ctrl: 0,
  shift: 1,
  alt: 2,
  meta: 3,
};

const contextLabel = (context: PointerContext): string =>
  CONTEXTS.find((choice) => choice.value === context)?.label ?? context;
const scopeLabel = (scope: GestureModifierScope): string =>
  SCOPES.find((choice) => choice.value === scope)?.label ?? scope;
const modifierLabel = (
  modifiers: readonly ModifierKey[],
  keys: readonly string[] = [],
): string => {
  const values = [...new Set(modifiers)].sort(
    (left, right) => MODIFIER_ORDER[left] - MODIFIER_ORDER[right],
  );
  const labels = values.length
    ? values.map(
        (modifier) => MODIFIERS.find(({ value }) => value === modifier)?.label,
      )
    : [];
  labels.push(...[...keys].sort().map(displayBindingKey));
  return labels.length ? labels.join('+') : 'なし';
};
const pointerTriggerLabel = (trigger: PointerTrigger): string => {
  if (trigger.kind === 'wheel')
    return `ホイール${WHEEL_SOURCES.find(({ value }) => value === trigger.source)?.label ?? trigger.source}`;
  const button =
    BUTTONS.find(({ value }) => value === trigger.button)?.label ??
    trigger.button;
  if (trigger.kind === 'press') return `${button}ボタンを押す`;
  const kind =
    trigger.kind === 'double-click'
      ? 'ダブルクリック'
      : trigger.kind === 'drag'
        ? 'ドラッグ'
        : 'クリック';
  return `${button}${kind}`;
};
const pointerInputLabel = (binding: PointerBinding): string => {
  const modifiers = [...binding.modifiers]
    .sort((left, right) => MODIFIER_ORDER[left] - MODIFIER_ORDER[right])
    .map(
      (modifier) =>
        MODIFIERS.find(({ value }) => value === modifier)?.label ?? modifier,
    );
  if (binding.key !== undefined) modifiers.push(displayBindingKey(binding.key));
  const axis =
    binding.trigger.kind === 'drag' &&
    binding.action.kind === 'zoom' &&
    binding.action.inputAxis
      ? `（${binding.action.inputAxis === 'x' ? '横' : '縦'}）`
      : '';
  const exact = binding.exact === true ? '（完全一致）' : '';
  return `${modifiers.length ? `${modifiers.join('+')}+` : ''}${pointerTriggerLabel(binding.trigger)}${axis}${exact}`;
};
const pointerActionLabel = (action: PointerAction): string => {
  if (action.kind === 'select')
    return `選択（${ACTION_VALUES.find(({ value }) => value === action.operation)?.label ?? action.operation}）`;
  if (action.kind === 'pan')
    return `パン（${AXIS_VALUES.find(({ value }) => value === action.axis)?.label ?? action.axis}）`;
  if (action.kind === 'zoom')
    return `ズーム（${action.axis === 'time' ? '時間' : '音高'}）`;
  if (action.kind === 'velocity-wheel')
    return action.fine ? 'ベロシティを微調整' : 'ベロシティを変更';
  if (action.kind === 'command') return SHORTCUT_COMMANDS[action.command].label;
  return (
    SIMPLE_ACTIONS.find(({ kind }) => kind === action.kind)?.label ??
    action.kind
  );
};
const gestureEffectLabel = (effect: GestureModifierEffect): string => {
  if (effect.kind === 'duplicate') return '複製';
  if (effect.kind === 'axis') return `軸: ${MOVE_AXIS_LABELS[effect.value]}`;
  if (effect.kind === 'snap')
    return `一時スナップ: ${effect.value === 'on' ? 'ON' : effect.value === 'off' ? 'OFF' : '反転'}`;
  return `選択: ${ACTION_VALUES.find(({ value }) => value === effect.operation)?.label ?? effect.operation}`;
};
const MOVE_AXIS_LABELS = {
  free: '自由',
  time: '時間のみ',
  pitch: '音高のみ',
  dominant: '動きの大きい軸',
  initial: '最初の軸',
} as const;
const actionKey = (action: PointerAction): string => JSON.stringify(action);
const actionGroupKey = (action: PointerAction): string =>
  action.kind === 'zoom'
    ? JSON.stringify({ kind: action.kind, axis: action.axis })
    : actionKey(action);
const actionForTrigger = (
  action: PointerAction,
  trigger: PointerTrigger,
  inputAxis: 'x' | 'y',
): PointerAction =>
  action.kind === 'zoom' && trigger.kind === 'drag'
    ? { ...action, inputAxis }
    : action;
const effectKey = (effect: GestureModifierEffect): string =>
  JSON.stringify(effect);
const pointerInputActionKey = (binding: PointerBinding): string => {
  const normalized = normalizePointerBindings([binding])[0]!;
  return JSON.stringify({
    trigger: normalized.trigger,
    modifiers: normalized.modifiers,
    ...(normalized.key === undefined ? {} : { key: normalized.key }),
    ...(normalized.exact === true ? { exact: true } : {}),
    action: normalized.action,
  });
};
const samePointerBinding = (
  left: PointerBinding,
  right: PointerBinding,
): boolean =>
  JSON.stringify(normalizePointerBindings([left])) ===
  JSON.stringify(normalizePointerBindings([right]));
const isPointerConflict = (
  conflict: ReturnType<typeof inspectMouseBindings>['conflicts'][number],
): conflict is Extract<
  ReturnType<typeof inspectMouseBindings>['conflicts'][number],
  { kind: 'start' | 'click-double-click' }
> => conflict.kind !== 'gesture';
type PointerConflict = Extract<
  ReturnType<typeof inspectMouseBindings>['conflicts'][number],
  { kind: 'start' | 'click-double-click' }
>;
const pointerRemovalChoices = (
  entries: readonly PointerEntry[],
  conflicts: readonly PointerConflict[],
  excludedIndex: number | null = null,
): readonly PointerRemovalChoice[] => {
  const contextsBySource = new Map<number, Set<PointerContext>>();
  for (const conflict of conflicts)
    for (const index of conflict.bindings) {
      if (index === excludedIndex) continue;
      const entry = entries[index];
      if (!entry || entry.sourceIndex === null) continue;
      const contexts = contextsBySource.get(entry.sourceIndex) ?? new Set();
      contexts.add(conflict.context);
      contextsBySource.set(entry.sourceIndex, contexts);
    }
  return [...contextsBySource].flatMap(([sourceIndex, contexts]) => {
    const entry = entries.find(
      (candidate) => candidate.sourceIndex === sourceIndex,
    );
    if (!entry) return [];
    const orderedContexts = CONTEXTS.filter(({ value }) =>
      contexts.has(value),
    ).map(({ value }) => value);
    const rowLabel = `${pointerActionLabel(entry.binding.action)}の${pointerInputLabel(entry.binding)}`;
    const removesAll = entry.binding.contexts.every((context) =>
      contexts.has(context),
    );
    return [
      {
        sourceIndex,
        binding: entry.binding,
        contexts: orderedContexts,
        label: removesAll
          ? `${rowLabel}を削除する`
          : `${rowLabel}から${orderedContexts.map(contextLabel).join('、')}を外す`,
      },
    ];
  });
};

function gestureRemovalChoices(
  entries: readonly GestureEntry[],
  conflicts: readonly GestureConflictRow[],
): readonly GestureRemovalChoice[] {
  const scopesBySource = new Map<number, Set<GestureModifierScope>>();
  for (const { conflict, indices } of conflicts)
    for (const sourceIndex of indices) {
      const scopes = scopesBySource.get(sourceIndex) ?? new Set();
      scopes.add(conflict.scope);
      scopesBySource.set(sourceIndex, scopes);
    }
  return [...scopesBySource].flatMap(([sourceIndex, scopes]) => {
    const entry = entries.find(
      (candidate) => candidate.sourceIndex === sourceIndex,
    );
    if (!entry) return [];
    const orderedScopes = SCOPES.filter(({ value }) => scopes.has(value)).map(
      ({ value }) => value,
    );
    const removesAll = entry.binding.scopes.every((scope) => scopes.has(scope));
    const assignment = `${gestureEffectLabel(entry.binding.effect)}の${modifierLabel(entry.binding.modifiers, entry.binding.key === undefined ? [] : [entry.binding.key])}`;
    return [
      {
        sourceIndex,
        scopes: orderedScopes,
        label: removesAll
          ? `${assignment}を削除する`
          : `${assignment}から${orderedScopes.map(scopeLabel).join('、')}を外す`,
      },
    ];
  });
}

const triggerOptions = (context: PointerContext): PointerTrigger[] => {
  if (context === 'active-gesture')
    return BUTTONS.map(({ value: button }) => ({ kind: 'press', button }));
  const triggers: PointerTrigger[] = [];
  for (const { value: kind } of TRIGGER_KINDS) {
    if (kind === 'wheel') {
      for (const { value: source } of WHEEL_SOURCES)
        triggers.push({ kind, source });
    } else {
      for (const { value: button } of BUTTONS) triggers.push({ kind, button });
    }
  }
  return triggers;
};

const isActionAllowedForTrigger = (
  context: PointerContext,
  action: PointerAction,
  trigger: PointerTrigger,
): boolean => {
  const axes =
    action.kind === 'zoom' && trigger.kind === 'drag'
      ? (['x', 'y'] as const)
      : ([null] as const);
  return axes.some((inputAxis) =>
    isAllowedPointerBinding({
      contexts: [context],
      trigger,
      modifiers: [],
      action:
        action.kind === 'zoom' && inputAxis ? { ...action, inputAxis } : action,
    }),
  );
};

function pointerActionDefinitions(): ActionChoice[] {
  const actions: { action: PointerAction; label: string }[] =
    SIMPLE_ACTIONS.map(({ kind, label }) => ({
      action: { kind },
      label,
    }));
  for (const operation of ACTION_VALUES)
    actions.push({
      action: { kind: 'select', operation: operation.value },
      label: `選択（${operation.label}）`,
    });
  for (const axis of AXIS_VALUES)
    actions.push({
      action: { kind: 'pan', axis: axis.value },
      label: `パン（${axis.label}）`,
    });
  for (const axis of ['time', 'pitch'] as const) {
    actions.push({
      action: { kind: 'zoom', axis },
      label: `ズーム（${axis === 'time' ? '時間' : '音高'}）`,
    });
  }
  for (const fine of [false, true])
    actions.push({
      action: { kind: 'velocity-wheel', fine },
      label: fine ? 'ベロシティを微調整' : 'ベロシティを変更',
    });
  const commands = Object.keys(SHORTCUT_COMMANDS) as ShortcutCommand[];
  for (const command of commands)
    actions.push({
      action: { kind: 'command', command },
      label: SHORTCUT_COMMANDS[command].label,
    });
  return actions.map(({ action, label }) => ({
    key: actionKey(action),
    label,
    action,
  }));
}

function pointerActionChoices(context: PointerContext): ActionChoice[] {
  const triggers = triggerOptions(context);
  return pointerActionDefinitions().flatMap(({ key, action, label }) =>
    triggers.some((trigger) =>
      isActionAllowedForTrigger(context, action, trigger),
    )
      ? [{ key, label, action }]
      : [],
  );
}

const GESTURE_EFFECTS: readonly GestureModifierEffect[] = [
  { kind: 'duplicate' },
  ...(Object.keys(MOVE_AXIS_LABELS) as GestureAxis[]).map((value) => ({
    kind: 'axis' as const,
    value,
  })),
  { kind: 'snap' as const, value: 'on' },
  { kind: 'snap' as const, value: 'off' },
  { kind: 'snap' as const, value: 'toggle' },
  ...ACTION_VALUES.map(({ value: operation }) => ({
    kind: 'selection' as const,
    operation,
  })),
];

function allowedGestureScopes(
  effect: GestureModifierEffect,
  modifiers: readonly ModifierKey[],
  key?: string,
): readonly GestureModifierScope[] {
  const permissionModifiers =
    modifiers.length > 0 || key !== undefined
      ? modifiers
      : gesturePermissionProbeModifiers();
  return SCOPES.filter(({ value }) =>
    isAllowedGestureModifierBinding({
      scopes: [value],
      modifiers: permissionModifiers,
      ...(key === undefined ? {} : { key }),
      effect,
    }),
  ).map(({ value }) => value);
}

function gesturePermissionProbeModifiers(): readonly ModifierKey[] {
  return MODIFIERS.map(({ value }) => value);
}

function gestureEffectChoices(): EffectChoice[] {
  return GESTURE_EFFECTS.flatMap((effect) =>
    allowedGestureScopes(effect, []).length
      ? [{ key: effectKey(effect), label: gestureEffectLabel(effect), effect }]
      : [],
  );
}

function sortedPointerRows(bindings: readonly PointerBinding[]) {
  const actionOrder = new Map(
    pointerActionDefinitions().map(({ action }, index) => [
      actionGroupKey(action),
      index,
    ]),
  );
  return bindings
    .map((binding, sourceIndex) => ({ binding, sourceIndex }))
    .sort((left, right) => {
      const a = left.binding;
      const b = right.binding;
      const actionDifference =
        (actionOrder.get(actionGroupKey(a.action)) ?? Number.MAX_SAFE_INTEGER) -
        (actionOrder.get(actionGroupKey(b.action)) ?? Number.MAX_SAFE_INTEGER);
      if (actionDifference) return actionDifference;
      const triggerOrder =
        TRIGGER_ORDER[a.trigger.kind] - TRIGGER_ORDER[b.trigger.kind];
      if (triggerOrder) return triggerOrder;
      let inputOrder = 0;
      if ('button' in a.trigger && 'button' in b.trigger)
        inputOrder =
          BUTTON_ORDER[a.trigger.button] - BUTTON_ORDER[b.trigger.button];
      else if (a.trigger.kind === 'wheel' && b.trigger.kind === 'wheel') {
        const wheelA = a.trigger as WheelTrigger;
        const wheelB = b.trigger as WheelTrigger;
        inputOrder =
          WHEEL_SOURCES.findIndex(({ value }) => value === wheelA.source) -
          WHEEL_SOURCES.findIndex(({ value }) => value === wheelB.source);
      }
      if (inputOrder) return inputOrder;
      const axisOrder =
        (a.action.kind === 'zoom' && a.action.inputAxis === 'y' ? 1 : 0) -
        (b.action.kind === 'zoom' && b.action.inputAxis === 'y' ? 1 : 0);
      if (axisOrder) return axisOrder;
      const modifierCount =
        a.modifiers.length +
        (a.key === undefined ? 0 : 1) -
        (b.modifiers.length + (b.key === undefined ? 0 : 1));
      if (modifierCount) return modifierCount;
      const modifiersA = [...a.modifiers].sort(
        (first, second) => MODIFIER_ORDER[first] - MODIFIER_ORDER[second],
      );
      const modifiersB = [...b.modifiers].sort(
        (first, second) => MODIFIER_ORDER[first] - MODIFIER_ORDER[second],
      );
      for (let index = 0; index < modifiersA.length; index += 1) {
        const modifierDifference =
          MODIFIER_ORDER[modifiersA[index]!] -
          MODIFIER_ORDER[modifiersB[index]!];
        if (modifierDifference) return modifierDifference;
      }
      const keyOrder = (a.key ?? '').localeCompare(b.key ?? '');
      if (keyOrder) return keyOrder;
      return left.sourceIndex - right.sourceIndex;
    });
}

function sortedGestureRows(bindings: readonly GestureModifierBinding[]) {
  const effectOrder = new Map(
    GESTURE_EFFECTS.map((effect, index) => [effectKey(effect), index]),
  );
  return bindings
    .map((binding, sourceIndex) => ({ binding, sourceIndex }))
    .sort(
      (left, right) =>
        (effectOrder.get(effectKey(left.binding.effect)) ??
          Number.MAX_SAFE_INTEGER) -
          (effectOrder.get(effectKey(right.binding.effect)) ??
            Number.MAX_SAFE_INTEGER) ||
        left.binding.modifiers.length +
          (left.binding.key === undefined ? 0 : 1) -
          (right.binding.modifiers.length +
            (right.binding.key === undefined ? 0 : 1)) ||
        compareModifiers(left.binding.modifiers, right.binding.modifiers) ||
        (left.binding.key ?? '').localeCompare(right.binding.key ?? '') ||
        left.sourceIndex - right.sourceIndex,
    );
}

function compareModifiers(
  left: readonly ModifierKey[],
  right: readonly ModifierKey[],
): number {
  const orderedLeft = MODIFIERS.filter(({ value }) => left.includes(value)).map(
    ({ value }) => MODIFIER_ORDER[value],
  );
  const orderedRight = MODIFIERS.filter(({ value }) =>
    right.includes(value),
  ).map(({ value }) => MODIFIER_ORDER[value]);
  for (
    let index = 0;
    index < Math.max(orderedLeft.length, orderedRight.length);
    index += 1
  ) {
    const difference =
      (orderedLeft[index] ?? Number.MAX_SAFE_INTEGER) -
      (orderedRight[index] ?? Number.MAX_SAFE_INTEGER);
    if (difference) return difference;
  }
  return 0;
}

function mergeAssignmentRows<T, Value>(
  rows: readonly T[],
  sourceIndex: number,
  previousSourceIndex: number,
  getValues: (row: T) => readonly Value[],
  order: readonly Value[],
  updatePrevious: (previous: T, values: readonly Value[]) => T,
): Readonly<{ rows: readonly T[]; merged: T; targetIndex: number }> | null {
  const current = rows[sourceIndex];
  const previous = rows[previousSourceIndex];
  if (current === undefined || previous === undefined) return null;
  const values = new Set([...getValues(current), ...getValues(previous)]);
  const mergedValues = order.filter((value) => values.has(value));
  const merged = updatePrevious(previous, mergedValues);
  const mergedRows = rows.flatMap((row, index) =>
    index === sourceIndex ? [] : [index === previousSourceIndex ? merged : row],
  );
  return { rows: mergedRows, merged, targetIndex: mergedRows.indexOf(merged) };
}

type CapturedChord = Readonly<{
  modifiers: readonly ModifierKey[];
  key?: string;
}>;
type CapturedPointerInput =
  | Readonly<{
      kind: 'press' | 'click' | 'double-click' | 'drag';
      button: 'left' | 'middle' | 'right';
    }>
  | Readonly<{ kind: 'wheel'; deltaX: number; deltaY: number }>;
type HeldCaptureKey = Readonly<{ code: string; key: string }>;

function captureModifiers(event: {
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}): readonly ModifierKey[] {
  return [
    ...(event.ctrlKey ? (['ctrl'] as const) : []),
    ...(event.shiftKey ? (['shift'] as const) : []),
    ...(event.altKey ? (['alt'] as const) : []),
    ...(event.metaKey ? (['meta'] as const) : []),
  ];
}

function capturedChord(
  modifiers: readonly ModifierKey[],
  keys: readonly HeldCaptureKey[],
): CapturedChord {
  const key = keys.at(-1)?.key;
  return { modifiers, ...(key === undefined ? {} : { key }) };
}

function mouseButton(button: number): 'left' | 'middle' | 'right' | null {
  if (button === 0) return 'left';
  if (button === 1) return 'middle';
  if (button === 2) return 'right';
  return null;
}

function isModifierEventKey(key: string): boolean {
  return (
    key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta'
  );
}

function MouseBindingInputCapture({
  mode,
  pressOnly = false,
  dragThresholdPx,
  onKeyCapture,
  onPointerCapture,
}: Readonly<{
  mode: 'pointer' | 'key';
  pressOnly?: boolean;
  dragThresholdPx: number;
  onKeyCapture: (chord: CapturedChord) => boolean;
  onPointerCapture?: (
    input: CapturedPointerInput,
    chord: CapturedChord,
  ) => boolean;
}>) {
  const [rejected, setRejected] = useState(false);
  const captureArea = useRef<HTMLDivElement>(null);
  const heldKeys = useRef<HeldCaptureKey[]>([]);
  const pointer = useRef<Readonly<{
    pointerId: number;
    button: 'left' | 'middle' | 'right';
    x: number;
    y: number;
    chord: CapturedChord;
    dragged: boolean;
    released: boolean;
  }> | null>(null);

  useEffect(() => {
    const element = captureArea.current;
    if (element === null) return;
    const preventWheelDefault = (event: WheelEvent) => event.preventDefault();
    element.addEventListener('wheel', preventWheelDefault, { passive: false });
    return () => element.removeEventListener('wheel', preventWheelDefault);
  }, []);

  const report = (accepted: boolean) => setRejected(!accepted);
  const chordFromPointer = (event: ReactPointerEvent<HTMLDivElement>) =>
    capturedChord(captureModifiers(event), heldKeys.current);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const button = mouseButton(event.button);
    if (event.pointerType !== 'mouse' || button === null) return;
    event.currentTarget.focus({ preventScroll: true });
    if (mode !== 'pointer') return;
    const chord = chordFromPointer(event);
    if (pressOnly) {
      report(onPointerCapture?.({ kind: 'press', button }, chord) ?? false);
      return;
    }
    pointer.current = {
      pointerId: event.pointerId,
      button,
      x: event.clientX,
      y: event.clientY,
      chord,
      dragged: false,
      released: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const current = pointer.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    if (
      Math.hypot(event.clientX - current.x, event.clientY - current.y) >
      dragThresholdPx
    )
      pointer.current = { ...current, dragged: true };
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const current = pointer.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    const dragged =
      current.dragged ||
      Math.hypot(event.clientX - current.x, event.clientY - current.y) >
        dragThresholdPx;
    pointer.current = { ...current, dragged, released: true };
    if (dragged)
      report(
        onPointerCapture?.(
          { kind: 'drag', button: current.button },
          current.chord,
        ) ?? false,
      );
  };

  const onPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    pointer.current = null;
  };

  const onClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (mode !== 'pointer' || pressOnly || event.detail < 1) return;
    const current = pointer.current;
    const button = mouseButton(event.button);
    if (
      current === null ||
      !current.released ||
      current.dragged ||
      current.button !== button
    )
      return;
    pointer.current = null;
    report(
      onPointerCapture?.(
        {
          kind: event.detail === 2 ? 'double-click' : 'click',
          button: current.button,
        },
        current.chord,
      ) ?? false,
    );
  };

  const onAuxClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.button === 1 || event.button === 2) event.preventDefault();
    onClick(event);
  };

  const onMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.button === 1) event.preventDefault();
  };

  const onWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (
      mode === 'pointer' &&
      !pressOnly &&
      (event.deltaX !== 0 || event.deltaY !== 0)
    )
      report(
        onPointerCapture?.(
          { kind: 'wheel', deltaX: event.deltaX, deltaY: event.deltaY },
          capturedChord(captureModifiers(event), heldKeys.current),
        ) ?? false,
      );
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === 'Tab' || event.key === 'Escape') return;
    event.preventDefault();

    if (!isModifierEventKey(event.key)) {
      const normalized = normalizeBindingKey(event.key);
      if (!normalized.ok) {
        report(false);
        return;
      }
      const code = event.code || normalized.value;
      heldKeys.current = [
        ...heldKeys.current.filter((held) => held.code !== code),
        { code, key: normalized.value },
      ];
    }
    report(
      onKeyCapture(capturedChord(captureModifiers(event), heldKeys.current)),
    );
  };

  const onKeyUp = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const normalized = normalizeBindingKey(event.key);
    const code = event.code || (normalized.ok ? normalized.value : '');
    if (code)
      heldKeys.current = heldKeys.current.filter((held) => held.code !== code);
  };

  return (
    <div className="mouse-binding-input-capture-field">
      <div
        ref={captureArea}
        className={`mouse-binding-input-capture mouse-binding-input-capture--${mode}`}
        role="group"
        aria-label="入力を取る"
        aria-describedby="mouse-binding-input-capture-description"
        aria-invalid={rejected || undefined}
        tabIndex={0}
        onFocus={() => setRejected(false)}
        onBlur={() => {
          heldKeys.current = [];
          pointer.current = null;
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onClick={onClick}
        onAuxClick={onAuxClick}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onMouseDown={onMouseDown}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
      >
        <span id="mouse-binding-input-capture-description">
          {mode === 'pointer'
            ? 'キーを押しながら、ここでクリック・ドラッグ・ホイール'
            : 'ここでキーを押して入力'}
        </span>
      </div>
      {rejected && <p role="status">この操作には使えない入力です</p>}
    </div>
  );
}

function BindingKeyField({
  modifiers,
  keyValue,
  onClear,
}: Readonly<{
  modifiers: readonly ModifierKey[];
  keyValue: string | undefined;
  onClear: () => void;
}>) {
  return (
    <fieldset className="mouse-binding-key-field">
      <legend>キー</legend>
      <output>
        {modifierLabel(modifiers, keyValue === undefined ? [] : [keyValue])}
      </output>
      <button
        type="button"
        aria-label="キーを外す"
        disabled={modifiers.length === 0 && keyValue === undefined}
        onClick={onClear}
      >
        外す
      </button>
    </fieldset>
  );
}

function ConflictChoices({
  choices,
  checked,
  onToggle,
}: Readonly<{
  choices: readonly Readonly<{ sourceIndex: number; label: string }>[];
  checked: ReadonlySet<number>;
  onToggle: (sourceIndex: number) => void;
}>) {
  return (
    <div className="mouse-binding-conflict-choices">
      {choices.map(({ sourceIndex, label }) => (
        <label className="mouse-binding-conflict-row" key={sourceIndex}>
          <input
            type="checkbox"
            checked={checked.has(sourceIndex)}
            onChange={() => onToggle(sourceIndex)}
          />
          <span>{label}</span>
        </label>
      ))}
    </div>
  );
}

function MouseRestoreDialog({
  open,
  label,
  message,
  opener,
  onConfirm,
  onClose,
}: Readonly<{
  open: boolean;
  label: string;
  message: string;
  opener: Readonly<{ current: HTMLButtonElement | null }>;
  onConfirm: () => void;
  onClose: () => void;
}>) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      requestAnimationFrame(() => cancelButton.current?.focus());
    } else if (!open && element.open) {
      element.close();
      requestAnimationFrame(() => opener.current?.focus());
    }
  }, [open, opener]);

  return (
    <dialog
      ref={dialog}
      className="keymap-child-dialog mouse-binding-child-dialog"
      role="dialog"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onClose={(event) => event.stopPropagation()}
      onClick={(event) => {
        if (event.target === dialog.current) event.preventDefault();
      }}
    >
      <h2>{label}</h2>
      <p>{message}</p>
      <footer className="keymap-child-actions">
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          戻す
        </button>
        <button type="button" ref={cancelButton} onClick={onClose}>
          キャンセル
        </button>
      </footer>
    </dialog>
  );
}

const mayRestoreChildFocus = (parent: HTMLDialogElement | null) =>
  Array.from(
    document.querySelectorAll<HTMLDialogElement>('dialog:modal'),
  ).every((element) => element === parent);

export function MouseBindingsPage({
  mouse,
  defaultMouse,
  dragThresholdPx,
  onIntent,
}: Props) {
  const page = useRef<HTMLDivElement>(null);
  const childDialog = useRef<HTMLDialogElement>(null);
  const childOpener = useRef<HTMLElement | null>(null);
  const replacementFocusRow = useRef<Readonly<{
    kind: 'pointer' | 'press' | 'gesture';
    index: number;
    label: string;
  }> | null>(null);
  const replacementFocusScheduled = useRef(false);
  const contextInitializationDone = useRef(false);
  const pointerList = useRef<HTMLDivElement>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [selectedContexts, setSelectedContexts] = useState<
    readonly PointerContext[]
  >([]);
  const [selectedRemovals, setSelectedRemovals] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const [triggerKind, setTriggerKind] =
    useState<Exclude<PointerTrigger['kind'], 'press'>>('click');
  const [button, setButton] = useState<'left' | 'middle' | 'right'>('left');
  const [wheelSource, setWheelSource] = useState<'x' | 'y' | 'y-or-x' | 'xy'>(
    'y',
  );
  const [dragAxis, setDragAxis] = useState<'x' | 'y'>('x');
  const [pointerModifiers, setPointerModifiers] = useState<
    readonly ModifierKey[]
  >([]);
  const [pointerExact, setPointerExact] = useState(false);
  const [selectedActionKey, setSelectedActionKey] = useState('');
  const [gestureModifiers, setGestureModifiers] = useState<
    readonly ModifierKey[]
  >([]);
  const [selectedGestureScopes, setSelectedGestureScopes] = useState<
    readonly GestureModifierScope[]
  >([]);
  const [selectedEffectKey, setSelectedEffectKey] = useState('');
  const [deleteModifiers, setDeleteModifiers] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const [restoreBindingsOpen, setRestoreBindingsOpen] = useState(false);
  const restoreBindingsButton = useRef<HTMLButtonElement>(null);
  const [restoreGestureOpen, setRestoreGestureOpen] = useState(false);
  const restoreGestureButton = useRef<HTMLButtonElement>(null);

  const closeOperation = () => {
    setOperation(null);
    setSelectedRemovals(new Set());
    setDeleteModifiers(new Set());
  };

  const setOperationKey = (key: string | undefined) => {
    setOperation((current) => {
      if (current?.kind !== 'candidate') return current;
      return {
        kind: current.kind,
        target: current.target,
        mode: current.mode,
        context: current.context,
        scope: current.scope,
        sourceIndex: current.sourceIndex,
        action: current.action,
        effect: current.effect,
        ...(key === undefined ? {} : { key }),
      };
    });
  };

  useEffect(() => {
    const element = childDialog.current;
    if (!element) return;
    if (operation && !element.open) {
      element.showModal();
      requestAnimationFrame(() => {
        element
          .querySelector<HTMLElement>(
            '.mouse-binding-input-capture, select, input, button',
          )
          ?.focus();
      });
    } else if (!operation && element.open) {
      element.close();
      requestAnimationFrame(() => {
        const parent = page.current?.closest('dialog');
        if (
          !mayRestoreChildFocus(
            parent instanceof HTMLDialogElement ? parent : null,
          )
        )
          return;
        if (childOpener.current?.isConnected) childOpener.current.focus();
        else if (!replacementFocusScheduled.current)
          pointerList.current?.focus();
        replacementFocusScheduled.current = false;
      });
    }
  }, [operation]);

  useEffect(() => {
    const target = replacementFocusRow.current;
    if (!target) return;
    const rowSelector =
      target.kind === 'gesture'
        ? '.mouse-binding-table--gesture'
        : target.kind === 'press'
          ? '.mouse-binding-press-list'
          : '.mouse-binding-table:not(.mouse-binding-table--gesture)';
    const row = page.current?.querySelector<HTMLElement>(
      `${rowSelector} [data-binding-index="${target.index}"]`,
    );
    const button = Array.from(
      row?.querySelectorAll<HTMLButtonElement>('button') ?? [],
    ).find(
      (candidate) => candidate.getAttribute('aria-label') === target.label,
    );
    button?.focus();
    replacementFocusRow.current = null;
  }, [mouse.bindings, mouse.gestureModifiers]);

  const openCandidate = (
    target: 'pointer' | 'gesture',
    mode: 'add' | 'replace',
    sourceIndex: number | null,
    candidateContext: PointerContext | null,
    scope: GestureModifierScope | null,
    fixedAction: PointerAction | null = null,
    fixedEffect: GestureModifierEffect | null = null,
  ) => {
    const originalPointer =
      target === 'pointer' && sourceIndex !== null
        ? mouse.bindings[sourceIndex]
        : undefined;
    const originalGesture =
      target === 'gesture' && sourceIndex !== null
        ? mouse.gestureModifiers[sourceIndex]
        : undefined;
    const originalAction =
      fixedAction ?? (originalPointer ? originalPointer.action : null);
    const originalEffect =
      fixedEffect ?? (originalGesture ? originalGesture.effect : null);
    childOpener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    replacementFocusRow.current = null;
    replacementFocusScheduled.current = false;
    setTriggerKind(
      originalPointer?.trigger.kind === 'double-click'
        ? 'double-click'
        : originalPointer?.trigger.kind === 'drag'
          ? 'drag'
          : originalPointer?.trigger.kind === 'wheel'
            ? 'wheel'
            : 'click',
    );
    setButton(
      originalPointer && 'button' in originalPointer.trigger
        ? originalPointer.trigger.button
        : 'left',
    );
    setWheelSource(
      originalPointer?.trigger.kind === 'wheel'
        ? originalPointer.trigger.source
        : 'y',
    );
    setDragAxis(
      originalPointer?.action.kind === 'zoom' &&
        originalPointer.action.inputAxis === 'y'
        ? 'y'
        : 'x',
    );
    setPointerModifiers(originalPointer?.modifiers ?? []);
    setPointerExact(originalPointer?.exact === true);
    contextInitializationDone.current = false;
    setSelectedContexts(
      originalPointer?.contexts ?? (candidateContext ? [candidateContext] : []),
    );
    setSelectedActionKey(originalAction ? actionKey(originalAction) : '');
    setGestureModifiers(originalGesture?.modifiers ?? []);
    setSelectedEffectKey(originalEffect ? effectKey(originalEffect) : '');
    setSelectedGestureScopes(
      originalGesture?.scopes ??
        (scope
          ? [scope]
          : originalEffect &&
              allowedGestureScopes(originalEffect, []).length === 1
            ? allowedGestureScopes(originalEffect, [])
            : []),
    );
    setSelectedRemovals(new Set());
    setOperation({
      kind: 'candidate',
      target,
      mode,
      context: candidateContext,
      scope,
      sourceIndex,
      action: originalAction,
      effect: originalEffect,
      ...(originalPointer?.key !== undefined
        ? { key: originalPointer.key }
        : originalGesture?.key !== undefined
          ? { key: originalGesture.key }
          : {}),
    });
  };

  const pointerIsPress =
    operation?.kind === 'candidate' &&
    operation.target === 'pointer' &&
    operation.context === 'active-gesture';
  const actionChoices = useMemo(() => {
    if (pointerIsPress) return pointerActionChoices('active-gesture');
    const choices = new Map<string, ActionChoice>();
    for (const contextChoice of POINTER_CONTEXTS)
      for (const choice of pointerActionChoices(contextChoice))
        if (!choices.has(choice.key)) choices.set(choice.key, choice);
    return pointerActionDefinitions().flatMap(({ key }) => {
      const choice = choices.get(key);
      return choice ? [choice] : [];
    });
  }, [pointerIsPress]);
  const selectedAction =
    operation?.kind === 'candidate' && operation.action
      ? operation.action
      : actionChoices.find(({ key }) => key === selectedActionKey)?.action;
  const availableTriggerKinds = useMemo(() => {
    if (!selectedAction) return [];
    return TRIGGER_KINDS.filter(({ value: kind }) =>
      POINTER_CONTEXTS.some((pointerContext) =>
        triggerOptions(pointerContext).some(
          (trigger) =>
            trigger.kind === kind &&
            isActionAllowedForTrigger(pointerContext, selectedAction, trigger),
        ),
      ),
    );
  }, [selectedAction]);
  const availableButtons = useMemo(() => {
    if (!selectedAction) return [];
    const kind = pointerIsPress ? 'press' : triggerKind;
    const contexts: readonly PointerContext[] = pointerIsPress
      ? ['active-gesture']
      : POINTER_CONTEXTS;
    return BUTTONS.filter(({ value }) =>
      contexts.some((pointerContext) =>
        triggerOptions(pointerContext).some(
          (trigger) =>
            trigger.kind === kind &&
            'button' in trigger &&
            trigger.button === value &&
            isActionAllowedForTrigger(pointerContext, selectedAction, trigger),
        ),
      ),
    );
  }, [pointerIsPress, selectedAction, triggerKind]);
  const availableWheelSources = useMemo(() => {
    if (!selectedAction) return [];
    return WHEEL_SOURCES.filter(({ value }) =>
      POINTER_CONTEXTS.some((pointerContext) =>
        triggerOptions(pointerContext).some(
          (trigger) =>
            trigger.kind === 'wheel' &&
            trigger.source === value &&
            isActionAllowedForTrigger(pointerContext, selectedAction, trigger),
        ),
      ),
    );
  }, [selectedAction]);
  const availableDragAxes = useMemo(() => {
    if (selectedAction?.kind !== 'zoom' || triggerKind !== 'drag') return [];
    return (['x', 'y'] as const).filter((inputAxis) =>
      POINTER_CONTEXTS.some((pointerContext) =>
        isAllowedPointerBinding({
          contexts: [pointerContext],
          trigger: { kind: 'drag', button },
          modifiers: [],
          action: { ...selectedAction, inputAxis },
        }),
      ),
    );
  }, [button, selectedAction, triggerKind]);

  useEffect(() => {
    if (
      !pointerIsPress &&
      availableTriggerKinds.length &&
      !availableTriggerKinds.some(({ value }) => value === triggerKind)
    )
      setTriggerKind(availableTriggerKinds[0]!.value);
    if (
      !pointerIsPress &&
      triggerKind === 'wheel' &&
      availableWheelSources.length &&
      !availableWheelSources.some(({ value }) => value === wheelSource)
    )
      setWheelSource(availableWheelSources[0]!.value);
    if (
      (triggerKind !== 'wheel' || pointerIsPress) &&
      availableButtons.length &&
      !availableButtons.some(({ value }) => value === button)
    )
      setButton(availableButtons[0]!.value);
    if (
      !pointerIsPress &&
      triggerKind === 'drag' &&
      availableDragAxes.length &&
      !availableDragAxes.includes(dragAxis)
    )
      setDragAxis(availableDragAxes[0]!);
  }, [
    availableButtons,
    availableDragAxes,
    availableTriggerKinds,
    availableWheelSources,
    button,
    dragAxis,
    pointerIsPress,
    triggerKind,
    wheelSource,
  ]);

  const pointerTrigger = useMemo<PointerTrigger | null>(
    () =>
      operation?.kind === 'candidate' && operation.target === 'pointer'
        ? pointerIsPress
          ? { kind: 'press', button }
          : triggerKind === 'wheel'
            ? { kind: 'wheel', source: wheelSource }
            : { kind: triggerKind, button }
        : null,
    [operation, pointerIsPress, triggerKind, button, wheelSource],
  );
  const pointerContextChoices = useMemo(
    () =>
      operation?.kind === 'candidate' &&
      operation.target === 'pointer' &&
      selectedAction &&
      pointerTrigger
        ? CONTEXTS.filter(({ value }) =>
            isAllowedPointerBinding({
              contexts: [value],
              trigger: pointerTrigger,
              modifiers: pointerModifiers,
              action: actionForTrigger(
                selectedAction,
                pointerTrigger,
                dragAxis,
              ),
            }),
          )
        : [],
    [operation, pointerModifiers, pointerTrigger, selectedAction, dragAxis],
  );
  useEffect(() => {
    const allowed = new Set(pointerContextChoices.map(({ value }) => value));
    if (pointerContextChoices.length && !contextInitializationDone.current) {
      contextInitializationDone.current = true;
      setSelectedContexts((current) => {
        const filtered = current.filter((value) => allowed.has(value));
        if (filtered.length || current.length) return filtered;
        return pointerContextChoices.length === 1
          ? [pointerContextChoices[0]!.value]
          : [];
      });
      return;
    }
    if (pointerContextChoices.length)
      setSelectedContexts((current) =>
        current.filter((value) => allowed.has(value)),
      );
  }, [pointerContextChoices]);
  const orderedSelectedContexts = CONTEXTS.flatMap(({ value }) =>
    selectedContexts.includes(value) ? [value] : [],
  );
  const pointerCandidate: PointerBinding | null =
    operation?.kind === 'candidate' &&
    operation.target === 'pointer' &&
    pointerTrigger &&
    selectedAction &&
    selectedContexts.length > 0
      ? {
          contexts: orderedSelectedContexts,
          trigger: pointerTrigger,
          modifiers: pointerModifiers,
          ...(operation.key === undefined ? {} : { key: operation.key }),
          ...(pointerExact ? { exact: true } : {}),
          action: actionForTrigger(selectedAction, pointerTrigger, dragAxis),
        }
      : null;
  const pointerCandidateAllowed =
    pointerCandidate !== null &&
    pointerCandidate.contexts.length > 0 &&
    isAllowedPointerBinding(pointerCandidate);
  const effectChoices = useMemo(() => gestureEffectChoices(), []);

  useEffect(() => {
    if (
      selectedEffectKey &&
      !effectChoices.some(({ key }) => key === selectedEffectKey)
    )
      setSelectedEffectKey('');
  }, [selectedEffectKey, effectChoices]);

  const selectedEffect =
    operation?.kind === 'candidate' && operation.effect
      ? operation.effect
      : effectChoices.find(({ key }) => key === selectedEffectKey)?.effect;
  const operationKey =
    operation?.kind === 'candidate' && operation.target === 'gesture'
      ? operation.key
      : undefined;
  const allowedScopes = useMemo(
    () =>
      selectedEffect
        ? allowedGestureScopes(selectedEffect, gestureModifiers, operationKey)
        : [],
    [selectedEffect, gestureModifiers, operationKey],
  );
  useEffect(() => {
    if (allowedScopes.length)
      setSelectedGestureScopes((current) =>
        current.filter((scope) => allowedScopes.includes(scope)),
      );
  }, [allowedScopes]);
  const gestureCandidate: GestureModifierBinding | null =
    operation?.kind === 'candidate' &&
    operation.target === 'gesture' &&
    selectedGestureScopes.length > 0 &&
    selectedEffect
      ? {
          scopes: SCOPES.flatMap(({ value }) =>
            selectedGestureScopes.includes(value) ? [value] : [],
          ),
          modifiers: gestureModifiers,
          ...(operation.key === undefined ? {} : { key: operation.key }),
          effect: selectedEffect,
        }
      : null;

  const pointerCaptureAllowed = (
    trigger: PointerTrigger,
    chord: CapturedChord,
  ): boolean => {
    if (!selectedAction || operation?.kind !== 'candidate') return false;
    const contexts: readonly PointerContext[] = pointerIsPress
      ? ['active-gesture']
      : POINTER_CONTEXTS;
    return contexts.some((context) =>
      isAllowedPointerBinding({
        contexts: [context],
        trigger,
        modifiers: chord.modifiers,
        ...(chord.key === undefined ? {} : { key: chord.key }),
        action: actionForTrigger(selectedAction, trigger, dragAxis),
      }),
    );
  };

  const capturePointerInput = (
    input: CapturedPointerInput,
    chord: CapturedChord,
  ): boolean => {
    let trigger: PointerTrigger;
    if (input.kind === 'wheel') {
      const source =
        input.deltaX !== 0 && input.deltaY !== 0
          ? pointerCaptureAllowed({ kind: 'wheel', source: 'xy' }, chord)
            ? 'xy'
            : 'y-or-x'
          : input.deltaY !== 0
            ? 'y'
            : 'x';
      trigger = { kind: 'wheel', source };
    } else if (input.kind === 'press') {
      trigger = input;
    } else {
      trigger = { kind: input.kind, button: input.button };
    }
    if (!pointerCaptureAllowed(trigger, chord)) return false;

    if (trigger.kind === 'wheel') setWheelSource(trigger.source);
    else {
      setButton(trigger.button);
      if (trigger.kind !== 'press') setTriggerKind(trigger.kind);
    }
    setPointerModifiers(chord.modifiers);
    setOperationKey(chord.key);
    return true;
  };

  const captureGestureKey = (chord: CapturedChord): boolean => {
    if (!selectedEffect) return false;
    const allowed = SCOPES.some(({ value }) =>
      isAllowedGestureModifierBinding({
        scopes: [value],
        modifiers: chord.modifiers,
        ...(chord.key === undefined ? {} : { key: chord.key }),
        effect: selectedEffect,
      }),
    );
    if (!allowed) return false;
    setGestureModifiers(chord.modifiers);
    setOperationKey(chord.key);
    return true;
  };

  const pointerEntries =
    operation?.kind === 'candidate' &&
    operation.target === 'pointer' &&
    pointerCandidate
      ? mouse.bindings.flatMap((binding, sourceIndex) =>
          sourceIndex === operation.sourceIndex
            ? []
            : [{ binding, sourceIndex }],
        )
      : [];
  const candidateEntries: readonly PointerEntry[] = pointerCandidate
    ? [...pointerEntries, { binding: pointerCandidate, sourceIndex: null }]
    : [];
  const candidateBindings = candidateEntries.map(({ binding }) => binding);
  const pointerInspection = pointerCandidate
    ? inspectMouseBindings(candidateBindings, mouse.gestureModifiers)
    : null;
  const candidateIndex = candidateEntries.length - 1;
  const pointerConflictRows = pointerInspection
    ? pointerInspection.conflicts.filter(isPointerConflict)
    : [];
  const pointerCandidateRemovalChoices = pointerRemovalChoices(
    candidateEntries,
    pointerConflictRows,
    candidateIndex,
  );
  const remainingPointerEntries = candidateEntries.flatMap(
    ({ binding, sourceIndex }) => {
      if (sourceIndex === null || !selectedRemovals.has(sourceIndex))
        return [{ binding, sourceIndex }];
      const removal = pointerCandidateRemovalChoices.find(
        (choice) => choice.sourceIndex === sourceIndex,
      );
      const remaining = removal
        ? withoutPointerContexts(binding, new Set(removal.contexts))
        : binding;
      return remaining ? [{ binding: remaining, sourceIndex }] : [];
    },
  );
  const remainingPointerInspection = pointerCandidate
    ? inspectMouseBindings(
        remainingPointerEntries.map(({ binding }) => binding),
        mouse.gestureModifiers,
      )
    : null;
  const gestureCandidateEntries: readonly GestureEntry[] =
    operation?.kind === 'candidate' &&
    operation.target === 'gesture' &&
    gestureCandidate
      ? [
          ...mouse.gestureModifiers.flatMap((binding, sourceIndex) => {
            return sourceIndex === operation.sourceIndex
              ? []
              : [{ binding, sourceIndex }];
          }),
          { binding: gestureCandidate, sourceIndex: null },
        ]
      : [];
  const gestureInspection = gestureCandidate
    ? inspectMouseBindings(
        mouse.bindings,
        gestureCandidateEntries.map(({ binding }) => binding),
      )
    : null;
  const gestureCandidateIndex = gestureCandidateEntries.length - 1;
  const gestureConflictRows =
    gestureInspection?.conflicts.flatMap((conflict) =>
      conflict.kind === 'gesture' &&
      conflict.gestureModifiers.includes(gestureCandidateIndex)
        ? [
            {
              conflict,
              indices: conflict.gestureModifiers
                .filter((index) => index !== gestureCandidateIndex)
                .flatMap((index) => {
                  const entry = gestureCandidateEntries[index];
                  return entry?.sourceIndex === null || !entry
                    ? []
                    : [entry.sourceIndex];
                }),
            },
          ]
        : [],
    ) ?? [];
  const gestureCandidateRemovalChoices = gestureRemovalChoices(
    gestureCandidateEntries,
    gestureConflictRows,
  );
  const remainingGestureEntries =
    operation?.kind === 'candidate' &&
    operation.target === 'gesture' &&
    gestureCandidate
      ? gestureCandidateEntries.flatMap(({ binding, sourceIndex }) => {
          if (sourceIndex === null || !selectedRemovals.has(sourceIndex))
            return [{ binding, sourceIndex }];
          const removal = gestureCandidateRemovalChoices.find(
            (choice) => choice.sourceIndex === sourceIndex,
          );
          const remaining = removal
            ? withoutGestureScopes(binding, new Set(removal.scopes))
            : binding;
          return remaining ? [{ binding: remaining, sourceIndex }] : [];
        })
      : [];
  const remainingGestureBindings = remainingGestureEntries.map(
    ({ binding }) => binding,
  );
  const remainingGestureInspection = gestureCandidate
    ? inspectMouseBindings(mouse.bindings, remainingGestureBindings)
    : null;

  const pointerDeleteState =
    operation?.kind === 'delete' && operation.target === 'pointer'
      ? (operation.remaining as readonly PointerEntry[])
      : null;
  const pointerDeleteInitialInspection = pointerDeleteState
    ? inspectMouseBindings(
        pointerDeleteState.map(({ binding }) => binding),
        mouse.gestureModifiers,
      )
    : null;
  const pointerDeleteRemovalChoices = pointerDeleteState
    ? pointerRemovalChoices(
        pointerDeleteState,
        pointerDeleteInitialInspection?.conflicts.filter(isPointerConflict) ??
          [],
      )
    : [];
  const pointerDeleteEntries = pointerDeleteState?.flatMap(
    ({ binding, sourceIndex }) => {
      if (sourceIndex === null || !deleteModifiers.has(sourceIndex))
        return [{ binding, sourceIndex }];
      const removal = pointerDeleteRemovalChoices.find(
        (choice) => choice.sourceIndex === sourceIndex,
      );
      const remaining = removal
        ? withoutPointerContexts(binding, new Set(removal.contexts))
        : binding;
      return remaining ? [{ binding: remaining, sourceIndex }] : [];
    },
  );
  const pointerDeleteBindings = pointerDeleteEntries;
  const pointerDeleteInspection = pointerDeleteBindings
    ? inspectMouseBindings(
        pointerDeleteBindings.map(({ binding }) => binding),
        mouse.gestureModifiers,
      )
    : null;
  const gestureDeleteState =
    operation?.kind === 'delete' && operation.target === 'gesture'
      ? (operation.remaining as readonly GestureEntry[])
      : null;
  const gestureDeleteInitialInspection = gestureDeleteState
    ? inspectMouseBindings(
        mouse.bindings,
        gestureDeleteState.map(({ binding }) => binding),
      )
    : null;
  const gestureDeleteConflictRows: readonly GestureConflictRow[] =
    gestureDeleteInitialInspection?.conflicts.flatMap((conflict) =>
      conflict.kind === 'gesture'
        ? [
            {
              conflict,
              indices: conflict.gestureModifiers.flatMap((index) => {
                const entry = gestureDeleteState?.[index];
                return entry?.sourceIndex === null || !entry
                  ? []
                  : [entry.sourceIndex];
              }),
            },
          ]
        : [],
    ) ?? [];
  const gestureDeleteRemovalChoices = gestureRemovalChoices(
    gestureDeleteState ?? [],
    gestureDeleteConflictRows,
  );
  const gestureDeleteEntries = gestureDeleteState?.flatMap(
    ({ binding, sourceIndex }) => {
      if (sourceIndex === null || !deleteModifiers.has(sourceIndex))
        return [{ binding, sourceIndex }];
      const removal = gestureDeleteRemovalChoices.find(
        (choice) => choice.sourceIndex === sourceIndex,
      );
      const remaining = removal
        ? withoutGestureScopes(binding, new Set(removal.scopes))
        : binding;
      return remaining ? [{ binding: remaining, sourceIndex }] : [];
    },
  );
  const gestureDeleteBindings = gestureDeleteEntries?.map(
    ({ binding }) => binding,
  );
  const gestureDeleteInspection = gestureDeleteBindings
    ? inspectMouseBindings(mouse.bindings, gestureDeleteBindings)
    : null;

  const pointerRowLabel = (binding: PointerBinding) =>
    `${pointerActionLabel(binding.action)}の${pointerInputLabel(binding)}`;
  const pointerConflictDescription = (
    conflict: Extract<
      (typeof pointerConflictRows)[number],
      { kind: 'start' | 'click-double-click' }
    >,
  ) => {
    const mods = modifierLabel(
      MODIFIERS.filter(({ value }) => conflict.modifiers[value]).map(
        ({ value }) => value,
      ),
      conflict.modifiers.keys,
    );
    const modifierText =
      mods === 'なし' ? '修飾キーなし' : `${mods} を押したとき`;
    if (conflict.kind === 'click-double-click')
      return `${modifierText}（${BUTTONS.find(({ value }) => value === conflict.button)?.label ?? ''}ボタンのクリックとダブルクリック）`;
    if (conflict.trigger.kind === 'wheel')
      return `${modifierText}（${conflict.wheel === 'x' ? '横' : conflict.wheel === 'y' ? '縦' : conflict.wheel === 'xy' ? '縦横' : '縦か横'}ホイールのとき）`;
    return `${modifierText}（${pointerTriggerLabel(conflict.trigger)}のとき）`;
  };
  const gestureConflictDescription = (
    conflict: Extract<
      (typeof gestureConflictRows)[number]['conflict'],
      { kind: 'gesture' }
    >,
  ) => {
    const mods = modifierLabel(
      MODIFIERS.filter(({ value }) => conflict.modifiers[value]).map(
        ({ value }) => value,
      ),
      conflict.modifiers.keys,
    );
    return `${scopeLabel(conflict.scope)}で ${mods === 'なし' ? '修飾キーなし' : `${mods} を押したとき`}`;
  };

  const applyPointerCandidate = () => {
    if (
      !pointerCandidateAllowed ||
      !pointerInspection ||
      !remainingPointerInspection
    )
      return;
    const original =
      operation?.kind === 'candidate' && operation.sourceIndex !== null
        ? mouse.bindings[operation.sourceIndex]
        : undefined;
    const normalizedCandidate = JSON.stringify(
      normalizePointerBindings([pointerCandidate]),
    );
    if (
      (operation?.kind === 'candidate' &&
        operation.mode === 'add' &&
        mouse.bindings.some(
          (binding) =>
            JSON.stringify(normalizePointerBindings([binding])) ===
            normalizedCandidate,
        )) ||
      (operation?.kind === 'candidate' &&
        operation.mode === 'replace' &&
        original &&
        JSON.stringify(normalizePointerBindings([original])) ===
          normalizedCandidate)
    ) {
      closeOperation();
      return;
    }
    if (
      remainingPointerInspection.conflicts.length ||
      remainingPointerInspection.unsupportedBindings.length ||
      remainingPointerInspection.unsupportedGestureModifiers.length
    )
      return;
    const candidateEntry = remainingPointerEntries.find(
      ({ sourceIndex }) => sourceIndex === null,
    );
    const remainingBySource = new Map(
      remainingPointerEntries.flatMap(({ binding, sourceIndex }) =>
        sourceIndex === null ? [] : [[sourceIndex, binding] as const],
      ),
    );
    const bindings =
      operation?.kind === 'candidate' &&
      operation.mode === 'replace' &&
      operation.sourceIndex !== null
        ? mouse.bindings.flatMap((_, sourceIndex) => {
            if (sourceIndex === operation.sourceIndex)
              return candidateEntry ? [candidateEntry.binding] : [];
            const binding = remainingBySource.get(sourceIndex);
            return binding ? [binding] : [];
          })
        : remainingPointerEntries.map(({ binding }) => binding);
    if (operation?.kind === 'candidate' && operation.target === 'pointer') {
      replacementFocusRow.current = {
        kind: operation.context === 'active-gesture' ? 'press' : 'pointer',
        index: bindings.findIndex((binding) => binding === pointerCandidate),
        label: `${pointerRowLabel(pointerCandidate)}を編集`,
      };
      replacementFocusScheduled.current = true;
      childOpener.current = null;
    }
    onIntent({ type: 'update-mouse', patch: { bindings } });
    closeOperation();
  };
  const applyGestureCandidate = () => {
    if (!gestureCandidate || !gestureInspection || !remainingGestureInspection)
      return;
    const original =
      operation?.kind === 'candidate' && operation.sourceIndex !== null
        ? mouse.gestureModifiers[operation.sourceIndex]
        : undefined;
    if (
      (operation?.kind === 'candidate' &&
        operation.mode === 'add' &&
        mouse.gestureModifiers.some((binding) =>
          sameGestureBinding(binding, gestureCandidate),
        )) ||
      (operation?.kind === 'candidate' &&
        operation.mode === 'replace' &&
        original &&
        sameGestureBinding(original, gestureCandidate))
    ) {
      closeOperation();
      return;
    }
    if (
      remainingGestureInspection.conflicts.length ||
      remainingGestureInspection.unsupportedGestureModifiers.length
    )
      return;
    const candidateEntry = remainingGestureEntries.find(
      ({ sourceIndex }) => sourceIndex === null,
    );
    const remainingBySource = new Map(
      remainingGestureEntries.flatMap(({ binding, sourceIndex }) =>
        sourceIndex === null ? [] : [[sourceIndex, binding] as const],
      ),
    );
    const bindings =
      operation?.kind === 'candidate' &&
      operation.mode === 'replace' &&
      operation.sourceIndex !== null
        ? mouse.gestureModifiers.flatMap((_, sourceIndex) => {
            if (sourceIndex === operation.sourceIndex)
              return candidateEntry ? [candidateEntry.binding] : [];
            const binding = remainingBySource.get(sourceIndex);
            return binding ? [binding] : [];
          })
        : remainingGestureBindings;
    if (operation?.kind === 'candidate' && operation.mode === 'replace') {
      replacementFocusRow.current = {
        kind: 'gesture',
        index: bindings.findIndex((binding) => binding === gestureCandidate),
        label: `${gestureEffectLabel(gestureCandidate.effect)}の${modifierLabel(gestureCandidate.modifiers, gestureCandidate.key === undefined ? [] : [gestureCandidate.key])}を編集`,
      };
      replacementFocusScheduled.current = true;
      childOpener.current = null;
    }
    onIntent({
      type: 'update-mouse',
      patch: { gestureModifiers: bindings },
    });
    closeOperation();
  };
  const applyPointerDelete = () => {
    if (!pointerDeleteBindings || pointerDeleteInspection?.conflicts.length)
      return;
    onIntent({
      type: 'update-mouse',
      patch: { bindings: pointerDeleteBindings.map(({ binding }) => binding) },
    });
    closeOperation();
  };
  const applyGestureDelete = () => {
    if (!gestureDeleteBindings || gestureDeleteInspection?.conflicts.length)
      return;
    onIntent({
      type: 'update-mouse',
      patch: { gestureModifiers: gestureDeleteBindings },
    });
    closeOperation();
  };

  const deletePointer = (sourceIndex: number) => {
    const remaining = mouse.bindings.flatMap((binding, index) =>
      index === sourceIndex ? [] : [{ binding, sourceIndex: index }],
    );
    const inspection = inspectMouseBindings(
      remaining.map(({ binding }) => binding),
      mouse.gestureModifiers,
    );
    if (!inspection.conflicts.length) {
      onIntent({
        type: 'update-mouse',
        patch: { bindings: remaining.map(({ binding }) => binding) },
      });
      return;
    }
    childOpener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setDeleteModifiers(new Set());
    setOperation({
      kind: 'delete',
      target: 'pointer',
      context: null,
      scope: null,
      sourceIndex,
      remaining,
    });
  };
  const deleteGesture = (sourceIndex: number) => {
    const remaining = mouse.gestureModifiers.flatMap((binding, index) =>
      index === sourceIndex ? [] : [{ binding, sourceIndex: index }],
    );
    const inspection = inspectMouseBindings(
      mouse.bindings,
      remaining.map(({ binding }) => binding),
    );
    if (!inspection.conflicts.length) {
      onIntent({
        type: 'update-mouse',
        patch: { gestureModifiers: remaining.map(({ binding }) => binding) },
      });
      return;
    }
    childOpener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setDeleteModifiers(new Set());
    setOperation({
      kind: 'delete',
      target: 'gesture',
      context: null,
      scope: null,
      sourceIndex,
      remaining,
    });
  };

  const pointerDeleteConflicts =
    pointerDeleteInitialInspection?.conflicts.filter(isPointerConflict) ?? [];
  const gestureDeleteConflicts = gestureDeleteConflictRows;
  const hasPointerDeleteConflict =
    (pointerDeleteInspection?.conflicts.length ?? 0) > 0;
  const hasGestureDeleteConflict =
    (gestureDeleteInspection?.conflicts.length ?? 0) > 0;
  const startRows = sortedPointerRows(mouse.bindings).filter(
    ({ binding }) => binding.trigger.kind !== 'press',
  );
  const pointerGroups: {
    key: string;
    action: PointerAction;
    entries: IndexedPointerEntry[];
  }[] = [];
  for (const entry of startRows) {
    const key = actionGroupKey(entry.binding.action);
    const group = pointerGroups.find((candidate) => candidate.key === key);
    if (group) group.entries.push(entry);
    else
      pointerGroups.push({
        key,
        action:
          entry.binding.action.kind === 'zoom'
            ? { kind: 'zoom', axis: entry.binding.action.axis }
            : entry.binding.action,
        entries: [entry],
      });
  }
  const renderPointerConflicts = (
    conflicts: readonly PointerConflict[],
    choices: readonly PointerRemovalChoice[],
    checked: ReadonlySet<number>,
    onToggle: (sourceIndex: number) => void,
  ) => (
    <div className="mouse-binding-conflicts" aria-label="割当の競合">
      {conflicts.map((conflict, conflictIndex) => (
        <section
          className="mouse-binding-conflict"
          key={`${conflictIndex}-${conflict.context}`}
        >
          <strong>
            {contextLabel(conflict.context)}で
            {pointerConflictDescription(conflict)}に競合があります
          </strong>
        </section>
      ))}
      <ConflictChoices
        choices={choices}
        checked={checked}
        onToggle={onToggle}
      />
    </div>
  );

  const renderGestureConflicts = (
    conflicts: readonly GestureConflictRow[],
    choices: readonly GestureRemovalChoice[],
    checked: ReadonlySet<number>,
    onToggle: (sourceIndex: number) => void,
  ) => (
    <div className="mouse-binding-conflicts" aria-label="補助割当の競合">
      {conflicts.map(({ conflict, indices }, conflictIndex) => (
        <section
          className="mouse-binding-conflict"
          key={`${conflictIndex}-${indices.join('-')}`}
        >
          <strong>
            {gestureConflictDescription(conflict)}に競合があります
          </strong>
        </section>
      ))}
      <ConflictChoices
        choices={choices}
        checked={checked}
        onToggle={onToggle}
      />
    </div>
  );

  const childTitle =
    operation?.kind === 'delete'
      ? '削除の競合'
      : operation?.kind !== 'candidate'
        ? ''
        : operation.target === 'pointer'
          ? operation.action
            ? pointerActionLabel(operation.action)
            : '操作を追加'
          : operation.effect
            ? gestureEffectLabel(operation.effect)
            : '効果を追加';
  const pointerCandidateIsNoop =
    operation?.kind === 'candidate' &&
    operation.target === 'pointer' &&
    pointerCandidate !== null &&
    (operation.mode === 'add'
      ? mouse.bindings.some((binding) =>
          samePointerBinding(binding, pointerCandidate),
        )
      : mouse.bindings[operation.sourceIndex ?? -1] !== undefined &&
        samePointerBinding(
          mouse.bindings[operation.sourceIndex ?? -1]!,
          pointerCandidate,
        ));
  const pointerCandidateHasDuplicate =
    operation?.kind === 'candidate' &&
    operation.target === 'pointer' &&
    pointerCandidate !== null &&
    mouse.bindings.some(
      (binding, index) =>
        index !== operation.sourceIndex &&
        pointerInputActionKey(binding) ===
          pointerInputActionKey(pointerCandidate),
    );
  const pressGroups = (() => {
    const groups: {
      key: string;
      action: PointerAction;
      entries: IndexedPointerEntry[];
    }[] = [];
    for (const entry of sortedPointerRows(mouse.bindings).filter(
      ({ binding }) => binding.trigger.kind === 'press',
    )) {
      const key = actionGroupKey(entry.binding.action);
      const group = groups.find((candidate) => candidate.key === key);
      if (group) group.entries.push(entry);
      else groups.push({ key, action: entry.binding.action, entries: [entry] });
    }
    return groups;
  })();
  const pointerDefaultsAreCurrent =
    JSON.stringify(normalizePointerBindings(mouse.bindings)) ===
    JSON.stringify(normalizePointerBindings(defaultMouse.bindings));
  const integrateAssignment = (
    target: 'pointer' | 'gesture',
    sourceIndex: number,
    previousSourceIndex: number,
  ) => {
    if (target === 'pointer') {
      const result = mergeAssignmentRows(
        mouse.bindings,
        sourceIndex,
        previousSourceIndex,
        (binding) => binding.contexts,
        CONTEXTS.map(({ value }) => value),
        (previous, contexts) => ({ ...previous, contexts }),
      );
      if (!result) return;
      replacementFocusRow.current = {
        kind: result.merged.trigger.kind === 'press' ? 'press' : 'pointer',
        index: result.targetIndex,
        label: `${pointerRowLabel(result.merged)}を編集`,
      };
      onIntent({
        type: 'update-mouse',
        patch: { bindings: result.rows },
      });
      return;
    }
    const result = mergeAssignmentRows(
      mouse.gestureModifiers,
      sourceIndex,
      previousSourceIndex,
      (binding) => binding.scopes,
      SCOPES.map(({ value }) => value),
      (previous, scopes) => ({ ...previous, scopes }),
    );
    if (!result) return;
    replacementFocusRow.current = {
      kind: 'gesture',
      index: result.targetIndex,
      label: `${gestureEffectLabel(result.merged.effect)}の${modifierLabel(result.merged.modifiers, result.merged.key === undefined ? [] : [result.merged.key])}を編集`,
    };
    onIntent({
      type: 'update-mouse',
      patch: { gestureModifiers: result.rows },
    });
  };
  const pointerTable = (table: (typeof POINTER_TABLES)[number]) => {
    const tableContexts = table.groups.flatMap((group) => group.contexts);
    const columns: AssignmentColumn[] = tableContexts.map((context) => ({
      key: context,
      value: context,
      shortLabel: POINTER_CONTEXT_HEADERS[context],
      accessibleName: contextLabel(context),
    }));
    const groups: AssignmentTableGroup[] = pointerGroups.flatMap((group) => {
      const entries = group.entries.filter(({ binding }) =>
        binding.contexts.some((context) =>
          tableContexts.includes(context as EditablePointerContext),
        ),
      );
      if (!entries.length) return [];
      const rows: AssignmentTableRow[] = entries.map(
        ({ binding, sourceIndex }, rowIndex) => {
          const otherTable = POINTER_TABLES.find(
            (candidate) =>
              candidate.key !== table.key &&
              binding.contexts.some((context) =>
                candidate.groups.some((candidateGroup) =>
                  candidateGroup.contexts.includes(
                    context as EditablePointerContext,
                  ),
                ),
              ),
          );
          const previous = entries[rowIndex - 1];
          const canIntegrate =
            previous !== undefined &&
            pointerInputActionKey(previous.binding) ===
              pointerInputActionKey(binding);
          const actions: AssignmentTableAction[] = [
            {
              key: 'edit',
              label: '編集',
              accessibleName: `${pointerRowLabel(binding)}を編集`,
              disabled: operation !== null,
              onClick: () =>
                openCandidate(
                  'pointer',
                  'replace',
                  sourceIndex,
                  null,
                  null,
                  binding.action.kind === 'zoom'
                    ? { kind: 'zoom', axis: binding.action.axis }
                    : binding.action,
                ),
            },
            {
              key: 'delete',
              label: '削除',
              accessibleName: `${pointerRowLabel(binding)}を削除`,
              disabled: operation !== null,
              onClick: () => deletePointer(sourceIndex),
            },
          ];
          if (canIntegrate && previous)
            actions.push({
              key: 'integrate',
              label: '統合',
              accessibleName: `${pointerRowLabel(binding)}を上の行と統合`,
              disabled: operation !== null,
              onClick: () =>
                integrateAssignment(
                  'pointer',
                  sourceIndex,
                  previous.sourceIndex,
                ),
            });
          return {
            index: sourceIndex,
            input: pointerInputLabel(binding),
            summary: tableContexts
              .filter((context) => binding.contexts.includes(context))
              .map(contextLabel),
            ...(otherTable ? { note: `（${otherTable.title}でも使う）` } : {}),
            states: tableContexts.map((context) => {
              const used = binding.contexts.includes(context);
              const allowed = isAllowedPointerBinding({
                ...binding,
                contexts: [context],
              });
              return {
                columnKey: context,
                state: used ? 'used' : allowed ? 'available' : 'unavailable',
              };
            }),
            actions,
          };
        },
      );
      return [
        {
          key: group.key,
          heading: pointerActionLabel(group.action),
          rows,
          addAction: {
            key: 'add',
            label: '追加',
            accessibleName: `${pointerActionLabel(group.action)}の入力を追加`,
            disabled: operation !== null,
            onClick: () =>
              openCandidate(
                'pointer',
                'add',
                null,
                null,
                null,
                group.action.kind === 'zoom'
                  ? { kind: 'zoom', axis: group.action.axis }
                  : group.action,
              ),
          },
        },
      ];
    });
    return (
      <AssignmentTable
        key={table.key}
        title={table.title}
        ariaLabel={table.ariaLabel}
        className={`mouse-binding-table--${table.key}`}
        firstHeading="操作"
        secondHeading="入力"
        columns={columns}
        {...(table.key === 'surface'
          ? {
              columnGroups: table.groups.map(({ title, contexts }) => ({
                heading: title,
                columnKeys: contexts,
              })),
            }
          : {})}
        cellKind="place"
        groups={groups}
        groupAttribute="data-action"
        emptyMessage="割当はありません。"
      />
    );
  };
  const pointerSelectionTable = (table: (typeof POINTER_TABLES)[number]) => {
    if (
      operation?.kind !== 'candidate' ||
      operation.target !== 'pointer' ||
      !pointerTrigger ||
      !selectedAction
    )
      return null;
    const tableContexts = table.groups.flatMap((group) => group.contexts);
    const allowedContexts = new Set(
      pointerContextChoices
        .map(({ value }) => value)
        .filter((context) =>
          tableContexts.includes(context as EditablePointerContext),
        ),
    );
    if (allowedContexts.size === 0) return null;
    const columns: AssignmentColumn[] = tableContexts.map((context) => ({
      key: context,
      value: context,
      shortLabel: POINTER_CONTEXT_HEADERS[context],
      accessibleName: contextLabel(context),
    }));
    const sourceBinding =
      operation.mode === 'replace' && operation.sourceIndex !== null
        ? mouse.bindings[operation.sourceIndex]
        : undefined;
    const groups: AssignmentTableGroup[] = [];
    if (sourceBinding) {
      groups.push({
        key: 'original',
        heading: pointerInputLabel(sourceBinding),
        rows: [
          {
            index: 0,
            input: '元',
            summary: tableContexts
              .filter((context) => sourceBinding.contexts.includes(context))
              .map(contextLabel),
            states: tableContexts.map((context) => {
              const used = sourceBinding.contexts.includes(context);
              const allowed = isAllowedPointerBinding({
                ...sourceBinding,
                contexts: [context],
              });
              return {
                columnKey: context,
                state: used ? 'used' : allowed ? 'available' : 'unavailable',
              };
            }),
            selection: { interactive: false, onChange: () => undefined },
            actions: [],
          },
        ],
      });
    }
    const candidateInput = pointerInputLabel({
      contexts: orderedSelectedContexts,
      trigger: pointerTrigger,
      modifiers: pointerModifiers,
      ...(operation.key === undefined ? {} : { key: operation.key }),
      ...(pointerExact ? { exact: true } : {}),
      action: actionForTrigger(selectedAction, pointerTrigger, dragAxis),
    });
    groups.push({
      key: 'candidate',
      heading: candidateInput,
      rows: [
        {
          index: 1,
          input: '変更後',
          summary: [],
          states: tableContexts.map((context) => ({
            columnKey: context,
            state: allowedContexts.has(context)
              ? selectedContexts.includes(context)
                ? 'used'
                : 'available'
              : 'unavailable',
          })),
          selection: {
            interactive: true,
            onChange: (columnKey: string, checked: boolean) => {
              const context = columnKey as EditablePointerContext;
              setSelectedContexts((current) => {
                const next = new Set(current);
                if (checked) next.add(context);
                else next.delete(context);
                return CONTEXTS.flatMap(({ value }) =>
                  next.has(value) ? [value] : [],
                );
              });
            },
          },
          actions: [],
        },
      ],
    });
    return (
      <AssignmentTable
        key={`selection-${table.key}`}
        title={table.title}
        ariaLabel={table.ariaLabel}
        className={`mouse-binding-table--${table.key} mouse-binding-table--selector`}
        firstHeading="入力"
        secondHeading="行"
        columns={columns}
        {...(table.key === 'surface'
          ? {
              columnGroups: table.groups.map(({ title, contexts }) => ({
                heading: title,
                columnKeys: contexts,
              })),
            }
          : {})}
        cellKind="place"
        groups={groups}
        groupAttribute="data-action"
        emptyMessage=""
        selectionMode
      />
    );
  };
  const gestureCandidateIsNoop =
    operation?.kind === 'candidate' &&
    operation.target === 'gesture' &&
    gestureCandidate !== null &&
    (operation.mode === 'add'
      ? mouse.gestureModifiers.some((binding) =>
          sameGestureBinding(binding, gestureCandidate),
        )
      : mouse.gestureModifiers[operation.sourceIndex ?? -1] !== undefined &&
        sameGestureBinding(
          mouse.gestureModifiers[operation.sourceIndex ?? -1]!,
          gestureCandidate,
        ));
  const gestureCandidateHasDuplicate =
    operation?.kind === 'candidate' &&
    operation.target === 'gesture' &&
    gestureCandidate !== null &&
    mouse.gestureModifiers.some(
      (binding, index) =>
        index !== operation.sourceIndex &&
        sameGestureEffectModifiers(binding, gestureCandidate),
    );
  const gestureCandidateAllowed =
    gestureCandidate !== null &&
    gestureCandidate.scopes.every((scope) => allowedScopes.includes(scope)) &&
    isAllowedGestureModifierBinding(gestureCandidate);
  const gestureDefaultsAreCurrent =
    JSON.stringify(normalizeGestureModifierBindings(mouse.gestureModifiers)) ===
    JSON.stringify(
      normalizeGestureModifierBindings(defaultMouse.gestureModifiers),
    );
  const gestureGroups: {
    key: string;
    effect: GestureModifierEffect;
    entries: IndexedGestureEntry[];
  }[] = [];
  for (const entry of sortedGestureRows(mouse.gestureModifiers)) {
    const key = effectKey(entry.binding.effect);
    const group = gestureGroups.find((candidate) => candidate.key === key);
    if (group) group.entries.push(entry);
    else
      gestureGroups.push({
        key,
        effect: entry.binding.effect,
        entries: [entry],
      });
  }
  const gestureTable = (table: (typeof GESTURE_TABLES)[number]) => {
    const columns: AssignmentColumn[] = table.columns.map(
      ({ value, shortLabel }) => ({
        key: value,
        value,
        shortLabel,
        accessibleName: scopeLabel(value),
      }),
    );
    const tableScopes = table.columns.map(({ value }) => value);
    const groups: AssignmentTableGroup[] = gestureGroups.flatMap((group) => {
      const entries = group.entries.filter(({ binding }) =>
        binding.scopes.some((scope) => tableScopes.includes(scope)),
      );
      if (!entries.length) return [];
      const rows: AssignmentTableRow[] = entries.map(
        ({ binding, sourceIndex }, rowIndex) => {
          const previous = entries[rowIndex - 1];
          const canIntegrate =
            previous !== undefined &&
            sameGestureEffectModifiers(previous.binding, binding);
          const label = `${gestureEffectLabel(group.effect)}の${modifierLabel(binding.modifiers, binding.key === undefined ? [] : [binding.key])}`;
          const actions: AssignmentTableAction[] = [
            {
              key: 'edit',
              label: '編集',
              accessibleName: `${label}を編集`,
              disabled: operation !== null,
              onClick: () =>
                openCandidate(
                  'gesture',
                  'replace',
                  sourceIndex,
                  null,
                  null,
                  null,
                  group.effect,
                ),
            },
            {
              key: 'delete',
              label: '削除',
              accessibleName: `${label}を削除`,
              disabled: operation !== null,
              onClick: () => deleteGesture(sourceIndex),
            },
          ];
          if (canIntegrate && previous)
            actions.push({
              key: 'integrate',
              label: '統合',
              accessibleName: `${label}を上の行と統合`,
              disabled: operation !== null,
              onClick: () =>
                integrateAssignment(
                  'gesture',
                  sourceIndex,
                  previous.sourceIndex,
                ),
            });
          const allowedScopes = allowedGestureScopes(
            binding.effect,
            binding.modifiers,
            binding.key,
          );
          return {
            index: sourceIndex,
            input: modifierLabel(
              binding.modifiers,
              binding.key === undefined ? [] : [binding.key],
            ),
            summary: table.columns
              .filter(({ value }) => binding.scopes.includes(value))
              .map(({ value }) => scopeLabel(value)),
            states: table.columns.map(({ value }) => ({
              columnKey: value,
              state: binding.scopes.includes(value)
                ? 'used'
                : allowedScopes.includes(value)
                  ? 'available'
                  : 'unavailable',
            })),
            actions,
          };
        },
      );
      return [
        {
          key: group.key,
          heading: gestureEffectLabel(group.effect),
          rows,
          addAction: {
            key: 'add',
            label: '追加',
            accessibleName: `${gestureEffectLabel(group.effect)}のキーを追加`,
            disabled: operation !== null,
            onClick: () =>
              openCandidate(
                'gesture',
                'add',
                null,
                null,
                null,
                null,
                group.effect,
              ),
          },
        },
      ];
    });
    return (
      <AssignmentTable
        key={table.key}
        title={table.title}
        ariaLabel={table.ariaLabel}
        className={`mouse-binding-table--gesture mouse-binding-table--${table.key}`}
        firstHeading="効果"
        secondHeading="キー"
        columns={columns}
        cellKind="scope"
        groups={groups}
        groupAttribute="data-effect"
        emptyMessage="割当はありません。"
      />
    );
  };
  const gestureSelectionTable = (table: (typeof GESTURE_TABLES)[number]) => {
    if (
      operation?.kind !== 'candidate' ||
      operation.target !== 'gesture' ||
      !selectedEffect
    )
      return null;
    const tableScopes = table.columns.map(({ value }) => value);
    const allowedTableScopes = allowedScopes.filter((scope) =>
      tableScopes.includes(scope),
    );
    if (allowedTableScopes.length === 0) return null;
    const columns: AssignmentColumn[] = table.columns.map(
      ({ value, shortLabel }) => ({
        key: value,
        value,
        shortLabel,
        accessibleName: scopeLabel(value),
      }),
    );
    const sourceBinding =
      operation.mode === 'replace' && operation.sourceIndex !== null
        ? mouse.gestureModifiers[operation.sourceIndex]
        : undefined;
    const groups: AssignmentTableGroup[] = [];
    if (sourceBinding) {
      const sourceAllowedScopes = allowedGestureScopes(
        sourceBinding.effect,
        sourceBinding.modifiers,
        sourceBinding.key,
      );
      groups.push({
        key: 'original',
        heading: modifierLabel(
          sourceBinding.modifiers,
          sourceBinding.key === undefined ? [] : [sourceBinding.key],
        ),
        rows: [
          {
            index: 0,
            input: '元',
            summary: table.columns
              .filter(({ value }) => sourceBinding.scopes.includes(value))
              .map(({ value }) => scopeLabel(value)),
            states: tableScopes.map((scope) => ({
              columnKey: scope,
              state: sourceBinding.scopes.includes(scope)
                ? 'used'
                : sourceAllowedScopes.includes(scope)
                  ? 'available'
                  : 'unavailable',
            })),
            selection: { interactive: false, onChange: () => undefined },
            actions: [],
          },
        ],
      });
    }
    groups.push({
      key: 'candidate',
      heading: modifierLabel(
        gestureModifiers,
        operation.key === undefined ? [] : [operation.key],
      ),
      rows: [
        {
          index: 1,
          input: '変更後',
          summary: [],
          states: tableScopes.map((scope) => ({
            columnKey: scope,
            state: allowedScopes.includes(scope)
              ? selectedGestureScopes.includes(scope)
                ? 'used'
                : 'available'
              : 'unavailable',
          })),
          selection: {
            interactive: true,
            onChange: (columnKey: string, checked: boolean) => {
              const scope = columnKey as GestureModifierScope;
              setSelectedGestureScopes((current) => {
                const next = new Set(current);
                if (checked) next.add(scope);
                else next.delete(scope);
                return SCOPES.flatMap(({ value }) =>
                  next.has(value) ? [value] : [],
                );
              });
            },
          },
          actions: [],
        },
      ],
    });
    return (
      <AssignmentTable
        key={`selection-${table.key}`}
        title={table.title}
        ariaLabel={table.ariaLabel}
        className={`mouse-binding-table--gesture mouse-binding-table--${table.key} mouse-binding-table--selector`}
        firstHeading="キー"
        secondHeading="行"
        columns={columns}
        cellKind="scope"
        groups={groups}
        groupAttribute="data-effect"
        emptyMessage=""
        selectionMode
      />
    );
  };

  return (
    <div ref={page} className="mouse-bindings-page" aria-label="割当">
      <section className="mouse-settings-section">
        <h3>開始割当</h3>
        <p className="mouse-setting-description">
          印のある場所で、その入力が操作を始めます。
        </p>
        <div ref={pointerList} className="mouse-binding-lists" tabIndex={-1}>
          {POINTER_TABLES.map(pointerTable)}
        </div>
        <footer className="mouse-binding-section-actions">
          <button
            type="button"
            disabled={operation !== null}
            aria-label="開始割当に操作を追加"
            onClick={() => openCandidate('pointer', 'add', null, null, null)}
          >
            操作を追加
          </button>
        </footer>
        <section className="mouse-binding-press-list">
          <h4>操作中に別のボタンを押したとき</h4>
          <p className="mouse-setting-description">
            操作中に別のボタンを押したときの取消の割当です。
          </p>
          <div
            className="mouse-binding-list"
            role="list"
            aria-label="操作中の割当"
          >
            {pressGroups.map(({ key, action, entries }) => (
              <section
                className="mouse-binding-press-group"
                role="listitem"
                key={key}
              >
                <strong>{pointerActionLabel(action)}</strong>
                {entries.map(({ binding, sourceIndex }, rowIndex) => {
                  const previous = entries[rowIndex - 1];
                  const canIntegrate =
                    previous !== undefined &&
                    pointerInputActionKey(previous.binding) ===
                      pointerInputActionKey(binding);
                  return (
                    <div
                      className="mouse-binding-press-row"
                      key={sourceIndex}
                      data-binding-index={sourceIndex}
                    >
                      <span>{pointerInputLabel(binding)}</span>
                      <button
                        type="button"
                        disabled={operation !== null}
                        aria-label={`${pointerRowLabel(binding)}を編集`}
                        onClick={() =>
                          openCandidate(
                            'pointer',
                            'replace',
                            sourceIndex,
                            'active-gesture',
                            null,
                            binding.action,
                          )
                        }
                      >
                        編集
                      </button>
                      <button
                        type="button"
                        disabled={operation !== null}
                        aria-label={`${pointerRowLabel(binding)}を削除`}
                        onClick={() => deletePointer(sourceIndex)}
                      >
                        削除
                      </button>
                      {canIntegrate && previous && (
                        <button
                          type="button"
                          disabled={operation !== null}
                          aria-label={`${pointerRowLabel(binding)}を上の行と統合`}
                          onClick={() =>
                            integrateAssignment(
                              'pointer',
                              sourceIndex,
                              previous.sourceIndex,
                            )
                          }
                        >
                          統合
                        </button>
                      )}
                    </div>
                  );
                })}
                <button
                  type="button"
                  disabled={operation !== null}
                  aria-label={`${pointerActionLabel(action)}の入力を追加`}
                  onClick={() =>
                    openCandidate(
                      'pointer',
                      'add',
                      null,
                      'active-gesture',
                      null,
                      action,
                    )
                  }
                >
                  追加
                </button>
              </section>
            ))}
          </div>
          <button
            type="button"
            disabled={operation !== null}
            aria-label="操作中の割当に操作を追加"
            onClick={() =>
              openCandidate('pointer', 'add', null, 'active-gesture', null)
            }
          >
            操作を追加
          </button>
        </section>
        <button
          ref={restoreBindingsButton}
          className="mouse-binding-restore"
          type="button"
          disabled={operation !== null || pointerDefaultsAreCurrent}
          aria-label="開始割当を既定に戻す"
          onClick={() => setRestoreBindingsOpen(true)}
        >
          既定に戻す
        </button>
      </section>
      <section className="mouse-settings-section">
        <h3>操作中の補助割当</h3>
        <p className="mouse-setting-description">
          ジェスチャ中に補助キーを押すと、選んだ効果を一時的に適用します。印のある操作の間だけ働きます。
        </p>
        <div className="mouse-binding-lists">
          {GESTURE_TABLES.map(gestureTable)}
        </div>
        <footer className="mouse-binding-section-actions">
          <button
            type="button"
            disabled={operation !== null}
            aria-label="補助割当に効果を追加"
            onClick={() => openCandidate('gesture', 'add', null, null, null)}
          >
            効果を追加
          </button>
        </footer>
        <button
          ref={restoreGestureButton}
          className="mouse-binding-restore"
          type="button"
          disabled={operation !== null || gestureDefaultsAreCurrent}
          aria-label="補助割当を既定に戻す"
          onClick={() => setRestoreGestureOpen(true)}
        >
          既定に戻す
        </button>
      </section>
      <dialog
        ref={childDialog}
        className="keymap-child-dialog mouse-binding-child-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={childTitle}
        onCancel={(event) => {
          event.preventDefault();
          event.stopPropagation();
          closeOperation();
        }}
        onClose={(event) => event.stopPropagation()}
        onClick={(event) => {
          if (event.target === childDialog.current) event.preventDefault();
        }}
      >
        {operation?.kind === 'candidate' && (
          <>
            <h2>{childTitle}</h2>
            {operation.target === 'pointer' && (
              <div className="mouse-binding-form">
                {operation.action === null && (
                  <label className="mouse-select-field">
                    <span>操作</span>
                    <select
                      aria-label="操作"
                      value={selectedActionKey}
                      onChange={(event) =>
                        setSelectedActionKey(event.currentTarget.value)
                      }
                    >
                      <option value="">選択してください</option>
                      {actionChoices
                        .filter(({ action }) => action.kind !== 'command')
                        .map(({ key, label }) => (
                          <option value={key} key={key}>
                            {label}
                          </option>
                        ))}
                      <optgroup label="コマンド">
                        {actionChoices
                          .filter(({ action }) => action.kind === 'command')
                          .map(({ key, label }) => (
                            <option value={key} key={key}>
                              {label}
                            </option>
                          ))}
                      </optgroup>
                    </select>
                  </label>
                )}
                {selectedAction && (
                  <>
                    {pointerIsPress &&
                      operation.mode === 'replace' &&
                      operation.sourceIndex !== null &&
                      mouse.bindings[operation.sourceIndex] && (
                        <div className="mouse-binding-original">
                          {pointerInputLabel(
                            mouse.bindings[operation.sourceIndex]!,
                          )}
                          （
                          {mouse.bindings[operation.sourceIndex]!.contexts.map(
                            contextLabel,
                          ).join('、')}
                          ）
                        </div>
                      )}
                    {pointerIsPress && (
                      <div className="mouse-binding-candidate-row">
                        {operation.mode === 'replace' && (
                          <span aria-hidden="true">→</span>
                        )}
                        <p role="status">
                          {pointerTrigger
                            ? pointerInputLabel({
                                contexts: orderedSelectedContexts,
                                trigger: pointerTrigger,
                                modifiers: pointerModifiers,
                                ...(operation.key === undefined
                                  ? {}
                                  : { key: operation.key }),
                                ...(pointerExact ? { exact: true } : {}),
                                action: actionForTrigger(
                                  selectedAction,
                                  pointerTrigger,
                                  dragAxis,
                                ),
                              })
                            : '入力を選んでください'}
                        </p>
                      </div>
                    )}
                    <MouseBindingInputCapture
                      mode="pointer"
                      pressOnly={pointerIsPress}
                      dragThresholdPx={dragThresholdPx}
                      onKeyCapture={(chord) => {
                        if (
                          !pointerTrigger ||
                          !pointerCaptureAllowed(pointerTrigger, chord)
                        )
                          return false;
                        setPointerModifiers(chord.modifiers);
                        setOperationKey(chord.key);
                        return true;
                      }}
                      onPointerCapture={capturePointerInput}
                    />
                    {!pointerIsPress ? (
                      <label className="mouse-select-field">
                        <span>入力の種類</span>
                        <select
                          aria-label="入力の種類"
                          value={triggerKind}
                          onChange={(event) =>
                            setTriggerKind(
                              event.currentTarget.value as Exclude<
                                PointerTrigger['kind'],
                                'press'
                              >,
                            )
                          }
                        >
                          {availableTriggerKinds.map(({ value, label }) => (
                            <option value={value} key={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <p>入力の種類: ボタンを押す</p>
                    )}
                    {triggerKind !== 'wheel' || pointerIsPress ? (
                      <label className="mouse-select-field">
                        <span>ボタン</span>
                        <select
                          aria-label="ボタン"
                          value={button}
                          onChange={(event) =>
                            setButton(
                              event.currentTarget.value as typeof button,
                            )
                          }
                        >
                          {availableButtons.map(({ value, label }) => (
                            <option value={value} key={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <label className="mouse-select-field">
                        <span>ホイールの向き</span>
                        <select
                          aria-label="ホイールの向き"
                          value={wheelSource}
                          onChange={(event) =>
                            setWheelSource(
                              event.currentTarget.value as typeof wheelSource,
                            )
                          }
                        >
                          {availableWheelSources.map(({ value, label }) => (
                            <option value={value} key={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                        <span className="mouse-setting-description">
                          {wheelSource === 'y-or-x'
                            ? '縦の回転を使い、縦がなければ横を使います。'
                            : wheelSource === 'xy'
                              ? '縦と横の回転を両方使い、二軸に動かします。'
                              : wheelSource === 'x'
                                ? '横の回転を使います。'
                                : '縦の回転を使います。'}
                        </span>
                      </label>
                    )}
                    {selectedAction.kind === 'zoom' &&
                      triggerKind === 'drag' && (
                        <label className="mouse-select-field">
                          <span>ドラッグの向き</span>
                          <select
                            aria-label="ドラッグの向き"
                            value={dragAxis}
                            onChange={(event) =>
                              setDragAxis(
                                event.currentTarget.value as 'x' | 'y',
                              )
                            }
                          >
                            {availableDragAxes.map((value) => (
                              <option value={value} key={value}>
                                {value === 'x' ? '横' : '縦'}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    <BindingKeyField
                      modifiers={pointerModifiers}
                      keyValue={operation.key}
                      onClear={() => {
                        setPointerModifiers([]);
                        setOperationKey(undefined);
                      }}
                    />
                    <div className="mouse-binding-exact-field">
                      <label className="mouse-checkbox-field">
                        <input
                          type="checkbox"
                          aria-describedby="mouse-binding-exact-description"
                          checked={pointerExact}
                          onChange={(event) =>
                            setPointerExact(event.currentTarget.checked)
                          }
                        />
                        完全一致
                      </label>
                      <p
                        id="mouse-binding-exact-description"
                        className="mouse-setting-description"
                      >
                        割当に含まれないキーを押していると働きません。この操作の補助割当のキーは使えます。
                      </p>
                    </div>
                    {!pointerIsPress && (
                      <div className="mouse-binding-selector-tables">
                        {POINTER_TABLES.map(pointerSelectionTable)}
                      </div>
                    )}
                    {!pointerIsPress && selectedContexts.length === 0 && (
                      <p role="status">場所を1つ以上選んでください。</p>
                    )}
                    {pointerCandidateHasDuplicate &&
                      !pointerCandidateIsNoop && (
                        <p role="status">
                          同じ入力と操作の行がほかにあります。別の行として保存します。
                        </p>
                      )}
                  </>
                )}
                {pointerCandidate &&
                  pointerInspection &&
                  pointerConflictRows.length > 0 &&
                  renderPointerConflicts(
                    pointerConflictRows,
                    pointerCandidateRemovalChoices,
                    selectedRemovals,
                    (sourceIndex) =>
                      setSelectedRemovals((current) => {
                        const next = new Set(current);
                        if (next.has(sourceIndex)) next.delete(sourceIndex);
                        else next.add(sourceIndex);
                        return next;
                      }),
                  )}
                <footer className="keymap-child-actions">
                  <button
                    type="button"
                    disabled={
                      !pointerCandidate ||
                      (!pointerIsPress && selectedContexts.length === 0) ||
                      (!pointerIsPress && !pointerCandidateAllowed) ||
                      (!pointerCandidateIsNoop &&
                        (!remainingPointerInspection ||
                          remainingPointerInspection.conflicts.length > 0 ||
                          remainingPointerInspection.unsupportedBindings
                            .length > 0 ||
                          remainingPointerInspection.unsupportedGestureModifiers
                            .length > 0))
                    }
                    onClick={applyPointerCandidate}
                  >
                    {operation.mode === 'add' ? '追加' : '変更'}
                  </button>
                  <button type="button" onClick={closeOperation}>
                    キャンセル
                  </button>
                </footer>
              </div>
            )}
            {operation.target === 'gesture' && (
              <div className="mouse-binding-form">
                {operation.effect === null && (
                  <label className="mouse-select-field">
                    <span>効果</span>
                    <select
                      aria-label="効果"
                      value={selectedEffectKey}
                      onChange={(event) => {
                        const key = event.currentTarget.value;
                        setSelectedEffectKey(key);
                        const effect = effectChoices.find(
                          (choice) => choice.key === key,
                        )?.effect;
                        const scopes = effect
                          ? allowedGestureScopes(effect, [])
                          : [];
                        setSelectedGestureScopes(
                          scopes.length === 1 ? scopes : [],
                        );
                      }}
                    >
                      <option value="">選択してください</option>
                      {effectChoices.map(({ key, label }) => (
                        <option value={key} key={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {(operation.effect !== null || selectedEffect) && (
                  <>
                    <MouseBindingInputCapture
                      mode="key"
                      dragThresholdPx={dragThresholdPx}
                      onKeyCapture={captureGestureKey}
                    />
                    <BindingKeyField
                      modifiers={gestureModifiers}
                      keyValue={operation.key}
                      onClear={() => {
                        setGestureModifiers([]);
                        setOperationKey(undefined);
                      }}
                    />
                  </>
                )}
                {(operation.effect !== null || selectedEffect) && (
                  <div className="mouse-binding-selector-tables">
                    {GESTURE_TABLES.map(gestureSelectionTable)}
                  </div>
                )}
                {gestureCandidateHasDuplicate && !gestureCandidateIsNoop && (
                  <p role="status">
                    同じキーと効果の行がほかにあります。別の行として保存します。
                  </p>
                )}
                {gestureCandidate &&
                  gestureConflictRows.length > 0 &&
                  renderGestureConflicts(
                    gestureConflictRows,
                    gestureCandidateRemovalChoices,
                    selectedRemovals,
                    (sourceIndex) =>
                      setSelectedRemovals((current) => {
                        const next = new Set(current);
                        if (next.has(sourceIndex)) next.delete(sourceIndex);
                        else next.add(sourceIndex);
                        return next;
                      }),
                  )}
                <footer className="keymap-child-actions">
                  <button
                    type="button"
                    disabled={
                      !gestureCandidate ||
                      !gestureCandidateAllowed ||
                      (!gestureCandidateIsNoop &&
                        ((gestureModifiers.length === 0 &&
                          operation.key === undefined) ||
                          !remainingGestureInspection ||
                          remainingGestureInspection.conflicts.length > 0 ||
                          remainingGestureInspection.unsupportedGestureModifiers
                            .length > 0))
                    }
                    onClick={applyGestureCandidate}
                  >
                    {operation.mode === 'add' ? '追加' : '変更'}
                  </button>
                  <button type="button" onClick={closeOperation}>
                    キャンセル
                  </button>
                </footer>
              </div>
            )}
          </>
        )}
        {operation?.kind === 'delete' && (
          <>
            <h2>削除による競合</h2>
            <p>
              この割当を削除すると競合する行が生じます。競合を解消する行を選んでください。
            </p>
            {operation.target === 'pointer' &&
              pointerDeleteState &&
              pointerDeleteInspection &&
              renderPointerConflicts(
                pointerDeleteConflicts,
                pointerDeleteRemovalChoices,
                deleteModifiers,
                (sourceIndex) =>
                  setDeleteModifiers((current) => {
                    const next = new Set(current);
                    if (next.has(sourceIndex)) next.delete(sourceIndex);
                    else next.add(sourceIndex);
                    return next;
                  }),
              )}
            {operation.target === 'gesture' &&
              gestureDeleteState &&
              gestureDeleteInspection &&
              renderGestureConflicts(
                gestureDeleteConflicts,
                gestureDeleteRemovalChoices,
                deleteModifiers,
                (sourceIndex) =>
                  setDeleteModifiers((current) => {
                    const next = new Set(current);
                    if (next.has(sourceIndex)) next.delete(sourceIndex);
                    else next.add(sourceIndex);
                    return next;
                  }),
              )}
            <footer className="keymap-child-actions">
              <button
                type="button"
                disabled={
                  operation.target === 'pointer'
                    ? hasPointerDeleteConflict
                    : hasGestureDeleteConflict
                }
                onClick={
                  operation.target === 'pointer'
                    ? applyPointerDelete
                    : applyGestureDelete
                }
              >
                削除
              </button>
              <button type="button" onClick={closeOperation}>
                キャンセル
              </button>
            </footer>
          </>
        )}
      </dialog>
      <MouseRestoreDialog
        open={restoreBindingsOpen}
        label="開始割当を既定に戻す"
        message="場所と操作中の取消を含む、すべての開始割当を既定に戻します。補助割当・編集動作・視点操作は変わりません。"
        opener={restoreBindingsButton}
        onConfirm={() =>
          onIntent({
            type: 'update-mouse',
            patch: { bindings: defaultMouse.bindings },
          })
        }
        onClose={() => setRestoreBindingsOpen(false)}
      />
      <MouseRestoreDialog
        open={restoreGestureOpen}
        label="補助割当を既定に戻す"
        message="すべての補助割当を既定に戻します。開始割当・編集動作・視点操作は変わりません。"
        opener={restoreGestureButton}
        onConfirm={() =>
          onIntent({
            type: 'update-mouse',
            patch: { gestureModifiers: defaultMouse.gestureModifiers },
          })
        }
        onClose={() => setRestoreGestureOpen(false)}
      />
    </div>
  );
}
