import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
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
import {
  groupGestureConflicts,
  groupPointerConflicts,
  planGestureConflicts,
  planPointerConflicts,
  withoutGestureScopes,
  withoutPointerContexts,
  type GestureConflict,
  type GestureConflictGroup,
  type GestureEntry,
  type ConflictReason,
  type PointerConflict,
  type PointerEntry,
} from './mouseBindingConflicts';
import type { EditorIntent } from '../application/interaction';
import {
  AssignmentTable,
  type AssignmentColumn,
  type AssignmentTableAction,
  type AssignmentTableGroup,
  type AssignmentTableRow,
} from './AssignmentTable';
import { SettingRow } from './MouseSettingRow';
import { SHORTCUT_COMMANDS } from './shortcutCommands';
import { displayBindingKey } from './keyLabel';

type Props = Readonly<{
  mouse: MousePreferences;
  defaultMouse: MousePreferences;
  onIntent: (intent: EditorIntent) => void;
}>;
type Choice<T> = Readonly<{ value: T; label: string }>;
type PointerInputChoice =
  | Readonly<{ kind: 'click' | 'double-click' }>
  | Readonly<{ kind: 'drag'; inputAxis?: 'x' | 'y' }>
  | Readonly<{ kind: 'wheel'; source: 'x' | 'y' | 'y-or-x' | 'xy' }>;
type PointerInputOption = Readonly<{
  value: string;
  label: string;
  choice: PointerInputChoice;
}>;
type IndexedPointerEntry = Readonly<{
  binding: PointerBinding;
  sourceIndex: number;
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
    title: 'ピアノロール・鍵盤・トネッツ図',
    ariaLabel: 'ピアノロール・鍵盤・トネッツ図の開始割当',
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
const pointerInputChoiceValue = (choice: PointerInputChoice): string =>
  choice.kind === 'wheel'
    ? `wheel-${choice.source}`
    : choice.kind === 'drag' && choice.inputAxis
      ? `drag-${choice.inputAxis}`
      : choice.kind;
const pointerTriggerForChoice = (
  choice: PointerInputChoice,
  button: 'left' | 'middle' | 'right' | null,
): PointerTrigger | null => {
  if (choice.kind === 'wheel') return { kind: 'wheel', source: choice.source };
  return button === null ? null : { kind: choice.kind, button };
};
const actionForInputChoice = (
  action: PointerAction,
  choice: PointerInputChoice,
): PointerAction =>
  action.kind === 'zoom' &&
  choice.kind === 'drag' &&
  choice.inputAxis !== undefined
    ? { ...action, inputAxis: choice.inputAxis }
    : action;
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
const orderByChoices = <T extends string>(
  values: Iterable<T>,
  choices: readonly Readonly<{ value: T }>[],
): T[] => {
  const included = new Set(values);
  return choices.flatMap(({ value }) => (included.has(value) ? [value] : []));
};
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
const pointerRowLabel = (binding: PointerBinding): string =>
  `${pointerActionLabel(binding.action)}の${pointerInputLabel(binding)}`;
const gestureRowLabel = (binding: GestureModifierBinding): string =>
  `${gestureEffectLabel(binding.effect)}の${modifierLabel(
    binding.modifiers,
    binding.key === undefined ? [] : [binding.key],
  )}`;
const toggleSetValue = <T,>(
  current: ReadonlySet<T>,
  value: T,
): ReadonlySet<T> => {
  const next = new Set(current);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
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
): conflict is PointerConflict => conflict.kind !== 'gesture';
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
    const orderedContexts = orderByChoices(contexts, CONTEXTS);
    const rowLabel = pointerRowLabel(entry.binding);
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
  conflicts: readonly GestureConflictGroup[],
): readonly GestureRemovalChoice[] {
  const scopesBySource = new Map<number, Set<GestureModifierScope>>();
  for (const { sourceIndices, scopes: groupScopes } of conflicts)
    for (const sourceIndex of sourceIndices) {
      const scopes = scopesBySource.get(sourceIndex) ?? new Set();
      for (const scope of groupScopes) scopes.add(scope);
      scopesBySource.set(sourceIndex, scopes);
    }
  return [...scopesBySource].flatMap(([sourceIndex, scopes]) => {
    const entry = entries.find(
      (candidate) => candidate.sourceIndex === sourceIndex,
    );
    if (!entry) return [];
    const orderedScopes = orderByChoices(scopes, SCOPES);
    const removesAll = entry.binding.scopes.every((scope) => scopes.has(scope));
    const assignment = gestureRowLabel(entry.binding);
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

function BindingInputField({
  label,
  accepts,
  value,
  placeholder,
  description,
  onButton,
  onKeys,
  hideLabel = false,
}: Readonly<{
  label: '入力' | 'キー';
  accepts: 'button' | 'wheel' | 'key';
  value: string | null;
  placeholder: string;
  description: string;
  onButton?: (
    button: 'left' | 'middle' | 'right',
    chord: CapturedChord,
  ) => void;
  onKeys: (chord: CapturedChord) => void;
  hideLabel?: boolean;
}>) {
  const field = useRef<HTMLDivElement>(null);
  const heldKeys = useRef<HeldCaptureKey[]>([]);
  const id = useId();
  const labelId = `mouse-binding-input-label-${id}`;
  const descriptionId = `mouse-binding-input-description-${id}`;

  useEffect(() => {
    const element = field.current;
    const dialog = element?.closest('dialog');
    if (!element || !(dialog instanceof HTMLDialogElement)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isModifierEventKey(event.key)) return;
      const normalized = normalizeBindingKey(event.key);
      if (!normalized.ok) return;
      const code = event.code || normalized.value;
      heldKeys.current = [
        ...heldKeys.current.filter((held) => held.code !== code),
        { code, key: normalized.value },
      ];
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const normalized = normalizeBindingKey(event.key);
      const code = event.code || (normalized.ok ? normalized.value : '');
      if (code)
        heldKeys.current = heldKeys.current.filter(
          (held) => held.code !== code,
        );
    };
    const clearHeldKeys = () => {
      heldKeys.current = [];
    };
    const preventWheelDefault = (event: WheelEvent) => event.preventDefault();
    dialog.addEventListener('keydown', onKeyDown, true);
    dialog.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', clearHeldKeys);
    element.addEventListener('wheel', preventWheelDefault, { passive: false });
    return () => {
      dialog.removeEventListener('keydown', onKeyDown, true);
      dialog.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', clearHeldKeys);
      element.removeEventListener('wheel', preventWheelDefault);
      clearHeldKeys();
    };
  }, []);

  const chordFromEvent = (event: {
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    metaKey: boolean;
  }) => capturedChord(captureModifiers(event), heldKeys.current);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const button = mouseButton(event.button);
    if (event.pointerType !== 'mouse' || button === null) return;
    event.currentTarget.focus({ preventScroll: true });
    if (accepts === 'button') onButton?.(button, chordFromEvent(event));
  };

  const onAuxClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.button === 1) event.preventDefault();
  };

  const onWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (accepts === 'wheel') onKeys(chordFromEvent(event));
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === 'Tab') return;
    event.preventDefault();
    if (accepts !== 'key') return;
    if (!isModifierEventKey(event.key) && !normalizeBindingKey(event.key).ok)
      return;
    onKeys(chordFromEvent(event));
  };

  return (
    <div className="mouse-binding-input-field">
      <span
        id={labelId}
        className={`mouse-binding-input-label${hideLabel ? ' visually-hidden' : ''}`}
      >
        {label}
      </span>
      <div
        ref={field}
        className="mouse-binding-input"
        role="group"
        aria-labelledby={labelId}
        aria-describedby={descriptionId}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onAuxClick={onAuxClick}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onMouseDown={(event) => {
          event.stopPropagation();
          if (event.button === 1) event.preventDefault();
        }}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
        data-empty={value === null || undefined}
      >
        <output aria-live="polite">{value ?? placeholder}</output>
      </div>
      <span
        id={descriptionId}
        className="mouse-setting-description mouse-binding-input-description"
      >
        {description}
      </span>
    </div>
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

function ConflictPanel({
  ariaLabel,
  heading,
  candidateIntro,
  candidateRows,
  guidance,
  existingIntro,
  existingRows,
  choices,
  checked,
  onToggle,
}: Readonly<{
  ariaLabel: string;
  heading?: string | undefined;
  candidateIntro?: string | undefined;
  candidateRows?: readonly ReactNode[] | undefined;
  guidance?: string | undefined;
  existingIntro?: string | undefined;
  existingRows?: readonly ReactNode[] | undefined;
  choices?:
    readonly Readonly<{ sourceIndex: number; label: string }>[] | undefined;
  checked?: ReadonlySet<number> | undefined;
  onToggle?: ((sourceIndex: number) => void) | undefined;
}>) {
  const hasCandidateRows = (candidateRows?.length ?? 0) > 0;
  const hasExistingRows = (existingRows?.length ?? 0) > 0;
  if (!hasCandidateRows && !hasExistingRows) return null;
  return (
    <section className="mouse-binding-conflicts" aria-label={ariaLabel}>
      {heading && <h3 className="mouse-binding-subsection-title">{heading}</h3>}
      {hasCandidateRows && (
        <>
          {candidateIntro && <p role="status">{candidateIntro}</p>}
          <ul className="mouse-binding-conflict-list mouse-binding-conflict-list--candidate">
            {candidateRows}
          </ul>
          {guidance && <p className="mouse-setting-description">{guidance}</p>}
        </>
      )}
      {hasExistingRows && (
        <>
          {existingIntro && <p role="status">{existingIntro}</p>}
          <ul className="mouse-binding-conflict-list mouse-binding-conflict-list--existing">
            {existingRows}
          </ul>
          {choices && checked && onToggle && choices.length > 0 && (
            <ConflictChoices
              choices={choices}
              checked={checked}
              onToggle={onToggle}
            />
          )}
        </>
      )}
    </section>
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

export function MouseBindingsPage({ mouse, defaultMouse, onIntent }: Props) {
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
  const [inputChoice, setInputChoice] = useState<PointerInputChoice>({
    kind: 'click',
  });
  const [button, setButton] = useState<'left' | 'middle' | 'right' | null>(
    null,
  );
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
        const initialFocus =
          element.querySelector<HTMLElement>(
            '[aria-label="操作"], [aria-label="効果"]',
          ) ??
          element.querySelector<HTMLElement>(
            '.mouse-binding-input[role="group"]',
          ) ??
          element.querySelector<HTMLElement>('select, input, button');
        initialFocus?.focus();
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
    setInputChoice(
      originalPointer?.trigger.kind === 'wheel'
        ? { kind: 'wheel', source: originalPointer.trigger.source }
        : originalPointer?.trigger.kind === 'drag' &&
            originalAction?.kind === 'zoom'
          ? {
              kind: 'drag',
              inputAxis: originalAction.inputAxis === 'y' ? 'y' : 'x',
            }
          : originalPointer?.trigger.kind === 'double-click'
            ? { kind: 'double-click' }
            : originalPointer?.trigger.kind === 'drag'
              ? { kind: 'drag' }
              : { kind: 'click' },
    );
    setButton(
      originalPointer && 'button' in originalPointer.trigger
        ? originalPointer.trigger.button
        : null,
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
    if (selectedAction?.kind !== 'zoom') return [];
    const axisButton = button ?? 'left';
    return (['x', 'y'] as const).filter((inputAxis) =>
      POINTER_CONTEXTS.some((pointerContext) =>
        isAllowedPointerBinding({
          contexts: [pointerContext],
          trigger: { kind: 'drag', button: axisButton },
          modifiers: [],
          action: { ...selectedAction, inputAxis },
        }),
      ),
    );
  }, [button, selectedAction]);
  const availableInputChoices = useMemo<readonly PointerInputOption[]>(() => {
    const choices: PointerInputOption[] = [];
    for (const { value: kind, label } of availableTriggerKinds) {
      if (kind === 'wheel') {
        for (const {
          value: source,
          label: sourceLabel,
        } of availableWheelSources) {
          const choice: PointerInputChoice = { kind: 'wheel', source };
          choices.push({
            value: pointerInputChoiceValue(choice),
            label: `ホイール${sourceLabel}`,
            choice,
          });
        }
      } else if (kind === 'drag' && selectedAction?.kind === 'zoom') {
        for (const inputAxis of availableDragAxes) {
          const choice: PointerInputChoice = { kind: 'drag', inputAxis };
          choices.push({
            value: pointerInputChoiceValue(choice),
            label: `ドラッグ（${inputAxis === 'x' ? '横' : '縦'}）`,
            choice,
          });
        }
      } else {
        const choice: PointerInputChoice = { kind };
        choices.push({
          value: pointerInputChoiceValue(choice),
          label,
          choice,
        });
      }
    }
    return choices;
  }, [
    availableDragAxes,
    availableTriggerKinds,
    availableWheelSources,
    selectedAction,
  ]);

  useEffect(() => {
    const currentValue = pointerInputChoiceValue(inputChoice);
    if (
      availableInputChoices.length > 0 &&
      !availableInputChoices.some(({ value }) => value === currentValue)
    )
      setInputChoice(availableInputChoices[0]!.choice);
  }, [availableInputChoices, inputChoice]);

  const inputChoiceValue = pointerInputChoiceValue(inputChoice);

  const pointerTrigger = useMemo<PointerTrigger | null>(
    () =>
      operation?.kind === 'candidate' && operation.target === 'pointer'
        ? pointerIsPress
          ? button === null
            ? null
            : { kind: 'press', button }
          : pointerTriggerForChoice(inputChoice, button)
        : null,
    [operation, pointerIsPress, button, inputChoice],
  );
  const pointerSelectionTrigger = useMemo<PointerTrigger | null>(
    () =>
      operation?.kind === 'candidate' &&
      operation.target === 'pointer' &&
      selectedAction
        ? (pointerTrigger ??
          (pointerIsPress
            ? { kind: 'press', button: 'left' }
            : pointerTriggerForChoice(inputChoice, button ?? 'left')))
        : null,
    [
      operation,
      pointerTrigger,
      pointerIsPress,
      inputChoice,
      selectedAction,
      button,
    ],
  );
  const pointerContextChoices = useMemo(
    () =>
      operation?.kind === 'candidate' &&
      operation.target === 'pointer' &&
      selectedAction
        ? CONTEXTS.filter(({ value }) =>
            isAllowedPointerBinding({
              contexts: [value],
              trigger: pointerSelectionTrigger!,
              modifiers: pointerModifiers,
              action: actionForInputChoice(selectedAction, inputChoice),
            }),
          )
        : [],
    [
      operation,
      pointerModifiers,
      pointerSelectionTrigger,
      selectedAction,
      inputChoice,
    ],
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
          action: actionForInputChoice(selectedAction, inputChoice),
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

  const capturePointerButton = (
    nextButton: 'left' | 'middle' | 'right',
    chord: CapturedChord,
  ) => {
    setButton(nextButton);
    setPointerModifiers(chord.modifiers);
    setOperationKey(chord.key);
  };

  const capturePointerKeys = (chord: CapturedChord) => {
    setPointerModifiers(chord.modifiers);
    setOperationKey(chord.key);
  };

  const captureGestureKey = (chord: CapturedChord) => {
    setGestureModifiers(chord.modifiers);
    setOperationKey(chord.key);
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
  const pointerConflictPlan = pointerCandidate
    ? planPointerConflicts(candidateEntries, mouse.gestureModifiers)
    : null;
  const pointerExposedRemovalChoices = pointerConflictPlan
    ? pointerRemovalChoices(
        pointerConflictPlan.entries,
        pointerConflictPlan.exposedConflicts,
      )
    : [];
  const remainingPointerEntries = (pointerConflictPlan?.entries ?? []).flatMap(
    ({ binding, sourceIndex }) => {
      if (sourceIndex === null || !selectedRemovals.has(sourceIndex))
        return [{ binding, sourceIndex }];
      const removal = pointerExposedRemovalChoices.find(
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
  const gestureConflictPlan = gestureCandidate
    ? planGestureConflicts(mouse.bindings, gestureCandidateEntries)
    : null;
  const remainingGestureEntries = gestureConflictPlan?.entries ?? [];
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
  const gestureDeleteConflicts =
    gestureDeleteInitialInspection?.conflicts.filter(
      (conflict): conflict is GestureConflict => conflict.kind === 'gesture',
    ) ?? [];
  const gestureDeleteConflictGroups = groupGestureConflicts(
    gestureDeleteState ?? [],
    gestureDeleteConflicts,
  );
  const gestureDeleteRemovalChoices = gestureRemovalChoices(
    gestureDeleteState ?? [],
    gestureDeleteConflictGroups,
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

  const conflictReasonLabel = (reason: ConflictReason): string | null => {
    if (reason.kind === 'diagonal-wheel') return '斜めに回すと両方が働きます。';
    if (reason.kind === 'same-input') return null;
    const keys = modifierLabel(
      MODIFIERS.filter(({ value }) => reason.modifiers[value]).map(
        ({ value }) => value,
      ),
      reason.modifiers.keys,
    );
    const buttonLabel =
      BUTTONS.find(({ value }) => value === reason.button)?.label ?? '';
    return `${keys === 'なし' ? '' : `${keys}+`}${buttonLabel}クリックで「${pointerActionLabel(reason.clickAction)}」が働くので、ダブルクリックと併用できません。`;
  };

  const applyPointerCandidate = () => {
    if (
      !pointerCandidateAllowed ||
      !pointerConflictPlan ||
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
    if (
      !gestureCandidate ||
      !gestureConflictPlan ||
      !remainingGestureInspection
    )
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
        label: `${gestureRowLabel(gestureCandidate)}を編集`,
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
  const pointerDeleteConflictGroups = groupPointerConflicts(
    pointerDeleteState ?? [],
    pointerDeleteConflicts,
  );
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
  const renderPointerGroupRows = (
    groups: readonly ReturnType<typeof groupPointerConflicts>[number][],
    entries: readonly PointerEntry[],
    keyPrefix: string,
  ): ReactNode[] =>
    groups.map((group, index) => {
      const assignments = group.sourceIndices.flatMap((sourceIndex) => {
        const entry = entries.find(
          (candidate) => candidate.sourceIndex === sourceIndex,
        );
        return entry ? [pointerRowLabel(entry.binding)] : [];
      });
      const reason = conflictReasonLabel(group.reason);
      return (
        <li
          className="mouse-binding-conflict mouse-binding-conflict--existing"
          key={`${keyPrefix}-${index}-${group.sourceIndices.join('-')}`}
        >
          <span className="mouse-binding-conflict-assignment">
            {assignments.join('と、')}
          </span>
          <span className="mouse-binding-conflict-place">
            {orderByChoices(group.contexts, CONTEXTS)
              .map(contextLabel)
              .join('、')}
            {reason && (
              <span className="mouse-binding-conflict-reason">{reason}</span>
            )}
          </span>
        </li>
      );
    });
  const renderGestureGroupRows = (
    groups: readonly GestureConflictGroup[],
    entries: readonly GestureEntry[],
    keyPrefix: string,
  ): ReactNode[] =>
    groups.map((group, index) => {
      const assignments = group.sourceIndices.flatMap((sourceIndex) => {
        const entry = entries.find(
          (candidate) => candidate.sourceIndex === sourceIndex,
        );
        return entry ? [gestureRowLabel(entry.binding)] : [];
      });
      return (
        <li
          className="mouse-binding-conflict mouse-binding-conflict--existing mouse-binding-conflict--gesture"
          key={`${keyPrefix}-${index}-${group.sourceIndices.join('-')}`}
        >
          <span className="mouse-binding-conflict-assignment">
            {assignments.join('と、')}
          </span>
          <span className="mouse-binding-conflict-place">
            {orderByChoices(group.scopes, SCOPES).map(scopeLabel).join('、')}
          </span>
        </li>
      );
    });
  const pointerCandidateOpponentRows: ReactNode[] =
    pointerConflictPlan?.opponents.map((opponent) => {
      const actionKey = actionGroupKey(opponent.binding.action);
      const actionRemains = remainingPointerEntries.some(
        ({ binding }) => actionGroupKey(binding.action) === actionKey,
      );
      const removesAll = opponent.binding.contexts.every((context) =>
        opponent.contexts.includes(context),
      );
      const result = !actionRemains
        ? '（この操作の割当がなくなります）'
        : removesAll
          ? '（割当を削除）'
          : '';
      const reason = conflictReasonLabel(opponent.reason);
      return (
        <li
          className="mouse-binding-conflict mouse-binding-conflict--candidate"
          key={opponent.sourceIndex}
        >
          <span className="mouse-binding-conflict-action">
            {pointerActionLabel(opponent.binding.action)}
          </span>
          <span className="mouse-binding-conflict-input">
            {pointerInputLabel(opponent.binding)}
          </span>
          <span className="mouse-binding-conflict-place">
            {orderByChoices(opponent.contexts, CONTEXTS)
              .map(contextLabel)
              .join('、')}
            {result && (
              <>
                {' '}
                <span className="mouse-binding-conflict-result">{result}</span>
              </>
            )}
            {reason && (
              <span className="mouse-binding-conflict-reason">{reason}</span>
            )}
          </span>
        </li>
      );
    }) ?? [];
  const pointerCandidateExistingGroups = pointerConflictPlan
    ? groupPointerConflicts(
        pointerConflictPlan.entries,
        pointerConflictPlan.exposedConflicts,
      )
    : [];
  const gestureCandidateOpponentRows: ReactNode[] =
    gestureConflictPlan?.opponents.map((opponent) => {
      const sameEffectRemains = remainingGestureEntries.some(
        ({ binding }) =>
          effectKey(binding.effect) === effectKey(opponent.binding.effect),
      );
      const removesAll = opponent.binding.scopes.every((scope) =>
        opponent.scopes.includes(scope),
      );
      const result = !sameEffectRemains
        ? '（この効果の割当がなくなります）'
        : removesAll
          ? '（割当を削除）'
          : '';
      return (
        <li
          className="mouse-binding-conflict mouse-binding-conflict--candidate mouse-binding-conflict--gesture"
          key={opponent.sourceIndex}
        >
          <span className="mouse-binding-conflict-action">
            {gestureEffectLabel(opponent.binding.effect)}
          </span>
          <span className="mouse-binding-conflict-input">
            {modifierLabel(
              opponent.binding.modifiers,
              opponent.binding.key === undefined ? [] : [opponent.binding.key],
            )}
          </span>
          <span className="mouse-binding-conflict-place">
            {orderByChoices(opponent.scopes, SCOPES).map(scopeLabel).join('、')}
            {result && (
              <>
                {' '}
                <span className="mouse-binding-conflict-result">{result}</span>
              </>
            )}
          </span>
        </li>
      );
    }) ?? [];
  const gestureCandidatePointerGroups = gestureConflictPlan
    ? groupPointerConflicts(
        mouse.bindings.map((binding, sourceIndex) => ({
          binding,
          sourceIndex,
        })),
        gestureConflictPlan.pointerConflicts,
      )
    : [];
  const pointerConflictPanel = (
    <ConflictPanel
      ariaLabel="割当の競合"
      heading="競合"
      candidateIntro={
        pointerCandidateOpponentRows.length > 0
          ? '次の割当と競合します。'
          : undefined
      }
      candidateRows={pointerCandidateOpponentRows}
      guidance={
        pointerCandidateOpponentRows.length > 0
          ? pointerIsPress
            ? '競合先を残すには、入力を変えてください。'
            : '競合先を残すには、入力を変えるか、表で色を付けた場所を外してください。'
          : undefined
      }
      existingIntro={
        pointerCandidateExistingGroups.length > 0
          ? operation?.kind === 'candidate' && operation.mode === 'add'
            ? 'この追加で、次の割当どうしが競合します。外す割当を選んでください。'
            : 'この変更で、次の割当どうしが競合します。外す割当を選んでください。'
          : undefined
      }
      existingRows={renderPointerGroupRows(
        pointerCandidateExistingGroups,
        pointerConflictPlan?.entries ?? [],
        'pointer-candidate',
      )}
      choices={pointerExposedRemovalChoices}
      checked={selectedRemovals}
      onToggle={(sourceIndex) =>
        setSelectedRemovals((current) => toggleSetValue(current, sourceIndex))
      }
    />
  );
  const gestureConflictPanel = (
    <ConflictPanel
      ariaLabel="補助割当の競合"
      heading="競合"
      candidateIntro={
        gestureCandidateOpponentRows.length > 0
          ? '次の割当と競合します。'
          : undefined
      }
      candidateRows={gestureCandidateOpponentRows}
      guidance={
        gestureCandidateOpponentRows.length > 0
          ? '競合先を残すには、キーを変えるか、表で色を付けた操作を外してください。'
          : undefined
      }
      existingIntro={
        gestureCandidatePointerGroups.length > 0
          ? 'この補助割当で、次の開始割当どうしが競合します。キーか機能する操作を変えてください。'
          : undefined
      }
      existingRows={renderPointerGroupRows(
        gestureCandidatePointerGroups,
        mouse.bindings.map((binding, sourceIndex) => ({
          binding,
          sourceIndex,
        })),
        'gesture-pointer',
      )}
    />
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
      label: `${gestureRowLabel(result.merged)}を編集`,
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
      !pointerSelectionTrigger ||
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
    const candidateInput = pointerTrigger
      ? pointerInputLabel({
          contexts: orderedSelectedContexts,
          trigger: pointerTrigger,
          modifiers: pointerModifiers,
          ...(operation.key === undefined ? {} : { key: operation.key }),
          ...(pointerExact ? { exact: true } : {}),
          action: actionForInputChoice(selectedAction, inputChoice),
        })
      : '';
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
            ...(pointerConflictPlan?.candidateContexts.includes(context)
              ? { conflict: true }
              : {}),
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
          const label = gestureRowLabel(binding);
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
      heading:
        gestureModifiers.length === 0 && operation.key === undefined
          ? ''
          : modifierLabel(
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
            ...(gestureConflictPlan?.candidateScopes.includes(scope)
              ? { conflict: true }
              : {}),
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

  const pointerChordLabel = modifierLabel(
    pointerModifiers,
    operation?.kind === 'candidate' && operation.key !== undefined
      ? [operation.key]
      : [],
  );
  const hasPointerChord =
    pointerModifiers.length > 0 ||
    (operation?.kind === 'candidate' && operation.key !== undefined);
  const pointerInputValue =
    pointerTrigger === null
      ? null
      : `${hasPointerChord ? `${pointerChordLabel}+` : ''}${pointerTrigger.kind === 'wheel' ? 'ホイール' : `${BUTTONS.find(({ value }) => value === pointerTrigger.button)?.label ?? pointerTrigger.button}ボタン`}`;
  const pointerInputAccepts =
    pointerTrigger?.kind === 'wheel' ? 'wheel' : 'button';
  const pointerInputDescription = pointerIsPress
    ? '操作中に押すボタンを、ここで押してください。そのとき押しているキーも組み合わせます。'
    : inputChoice.kind === 'double-click'
      ? 'ダブルクリックに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。'
      : inputChoice.kind === 'drag'
        ? 'ドラッグに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。'
        : inputChoice.kind === 'wheel'
          ? 'ここでホイールを回してください。そのとき押しているキーを組み合わせます。'
          : 'クリックに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。';
  const gestureChordLabel = modifierLabel(
    gestureModifiers,
    operation?.kind === 'candidate' && operation.key !== undefined
      ? [operation.key]
      : [],
  );
  const hasGestureChord =
    gestureModifiers.length > 0 ||
    (operation?.kind === 'candidate' && operation.key !== undefined);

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
        onKeyDownCapture={(event) => {
          if (event.key === 'Escape') event.preventDefault();
        }}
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
                  <SettingRow label="操作">
                    <label className="mouse-select-field">
                      <span className="visually-hidden">操作</span>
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
                  </SettingRow>
                )}
                {selectedAction && (
                  <>
                    {!pointerIsPress && availableInputChoices.length > 1 && (
                      <SettingRow label="入力の種類">
                        <fieldset
                          className="mouse-binding-choice-fieldset"
                          aria-label="入力の種類"
                        >
                          <legend className="visually-hidden">
                            入力の種類
                          </legend>
                          <div className="mouse-binding-choice-group">
                            {availableInputChoices.map(
                              ({ value, label, choice }) => (
                                <label key={value}>
                                  <input
                                    type="radio"
                                    name="mouse-pointer-input-choice"
                                    value={value}
                                    checked={inputChoiceValue === value}
                                    onChange={() => setInputChoice(choice)}
                                  />
                                  {label}
                                </label>
                              ),
                            )}
                          </div>
                          {inputChoice.kind === 'wheel' &&
                            (inputChoice.source === 'y-or-x' ||
                              inputChoice.source === 'xy') && (
                              <p className="mouse-setting-description">
                                {inputChoice.source === 'y-or-x'
                                  ? '縦の回転を使い、縦がなければ横を使います。'
                                  : '縦と横の回転を両方使い、二軸に動かします。'}
                              </p>
                            )}
                        </fieldset>
                      </SettingRow>
                    )}
                    <SettingRow label="入力">
                      <BindingInputField
                        label="入力"
                        accepts={pointerInputAccepts}
                        value={pointerInputValue}
                        placeholder={
                          pointerInputAccepts === 'wheel'
                            ? ''
                            : 'ここでボタンを押してください'
                        }
                        description={pointerInputDescription}
                        hideLabel
                        {...(pointerInputAccepts === 'button'
                          ? { onButton: capturePointerButton }
                          : {})}
                        onKeys={capturePointerKeys}
                      />
                    </SettingRow>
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
                                action: actionForInputChoice(
                                  selectedAction,
                                  inputChoice,
                                ),
                              })
                            : ''}
                        </p>
                      </div>
                    )}
                    <SettingRow label="完全一致">
                      <div className="mouse-binding-exact-field">
                        <label className="mouse-checkbox-field">
                          <input
                            type="checkbox"
                            aria-label="完全一致"
                            aria-describedby="mouse-binding-exact-description"
                            checked={pointerExact}
                            onChange={(event) =>
                              setPointerExact(event.currentTarget.checked)
                            }
                          />
                        </label>
                        <p
                          id="mouse-binding-exact-description"
                          className="mouse-setting-description"
                        >
                          割当に含まれないキーを押していると働きません。この操作の補助割当のキーは使えます。
                        </p>
                      </div>
                    </SettingRow>
                    {!pointerIsPress && (
                      <div className="mouse-binding-selector-tables">
                        <h3 className="mouse-binding-subsection-title">
                          機能する場所
                        </h3>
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
                {pointerConflictPanel}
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
                    {pointerConflictPlan?.opponents.length
                      ? operation.mode === 'add'
                        ? '競合先を外して追加'
                        : '競合先を外して変更'
                      : operation.mode === 'add'
                        ? '追加'
                        : '変更'}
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
                  <SettingRow label="効果">
                    <label className="mouse-select-field">
                      <span className="visually-hidden">効果</span>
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
                  </SettingRow>
                )}
                {(operation.effect !== null || selectedEffect) && (
                  <SettingRow label="キー">
                    <BindingInputField
                      label="キー"
                      accepts="key"
                      value={hasGestureChord ? gestureChordLabel : null}
                      placeholder="ここでキーを押してください"
                      description="使うキーを、ここで押してください。同時に押したキーをまとめて使います。"
                      hideLabel
                      onKeys={captureGestureKey}
                    />
                  </SettingRow>
                )}
                {(operation.effect !== null || selectedEffect) && (
                  <div className="mouse-binding-selector-tables">
                    <h3 className="mouse-binding-subsection-title">
                      機能する操作
                    </h3>
                    {GESTURE_TABLES.map(gestureSelectionTable)}
                  </div>
                )}
                {gestureCandidateHasDuplicate && !gestureCandidateIsNoop && (
                  <p role="status">
                    同じキーと効果の行がほかにあります。別の行として保存します。
                  </p>
                )}
                {gestureConflictPanel}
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
                          (gestureConflictPlan?.pointerConflicts.length ?? 0) >
                            0 ||
                          remainingGestureInspection.unsupportedGestureModifiers
                            .length > 0))
                    }
                    onClick={applyGestureCandidate}
                  >
                    {gestureConflictPlan?.opponents.length
                      ? operation.mode === 'add'
                        ? '競合先を外して追加'
                        : '競合先を外して変更'
                      : operation.mode === 'add'
                        ? '追加'
                        : '変更'}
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
              この割当を削除すると、次の割当どうしが競合します。外す割当を選んでください。
            </p>
            {operation.target === 'pointer' &&
              pointerDeleteState &&
              pointerDeleteInspection && (
                <ConflictPanel
                  ariaLabel="割当の競合"
                  existingRows={renderPointerGroupRows(
                    pointerDeleteConflictGroups,
                    pointerDeleteState,
                    'pointer-delete',
                  )}
                  choices={pointerDeleteRemovalChoices}
                  checked={deleteModifiers}
                  onToggle={(sourceIndex) =>
                    setDeleteModifiers((current) =>
                      toggleSetValue(current, sourceIndex),
                    )
                  }
                />
              )}
            {operation.target === 'gesture' &&
              gestureDeleteState &&
              gestureDeleteInspection && (
                <ConflictPanel
                  ariaLabel="補助割当の競合"
                  existingRows={renderGestureGroupRows(
                    gestureDeleteConflictGroups,
                    gestureDeleteState,
                    'gesture-delete',
                  )}
                  choices={gestureDeleteRemovalChoices}
                  checked={deleteModifiers}
                  onToggle={(sourceIndex) =>
                    setDeleteModifiers((current) =>
                      toggleSetValue(current, sourceIndex),
                    )
                  }
                />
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
