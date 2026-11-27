import type {
  GestureModifierAxis,
  GestureModifierBinding,
  GestureModifierEffect,
  GestureModifierScope,
  ModifierKey,
  EditablePointerContext,
  PointerAction,
  PointerBinding,
  PointerButton,
  PointerContext,
  PointerPanAxis,
  PointerSelectionOperation,
  PointerTrigger,
  WheelSource,
} from '../application/config';
import {
  GESTURE_MODIFIER_SCOPES,
  MODIFIER_KEYS,
  POINTER_BUTTONS,
  POINTER_CONTEXTS,
  POINTER_PAN_AXES,
  POINTER_SELECTION_OPERATIONS,
  POINTER_SIMPLE_ACTION_KINDS,
  isButtonPointerInput,
} from '../application/config';
import { SHORTCUT_COMMANDS } from './shortcutCommands';
import type { ConflictReason } from './mouseBindingConflicts';
import { MODIFIER_LABELS, keyComboLabel } from './keyLabel';

export type Choice<T> = Readonly<{ value: T; label: string }>;

export const MODIFIERS: readonly Choice<ModifierKey>[] = MODIFIER_KEYS.map(
  (value) => ({ value, label: MODIFIER_LABELS[value] }),
);
const CONTEXT_LABELS: Readonly<Record<PointerContext, string>> = {
  'roll-empty': 'ピアノロールの空白',
  'note-body': 'ノート本体',
  'note-left-edge': 'ノートの左端',
  'note-right-edge': 'ノートの右端',
  'velocity-tip': 'ベロシティの先端',
  'velocity-background': 'ベロシティの背景',
  'timeline-lane': '時間軸のレーンの空白',
  'time-marker': '時間軸の変化点',
  'bar-row': '時間軸の小節の行',
  'loop-edge': 'ループの端',
  keyboard: '鍵盤',
  'tonnetz-node': 'トネッツのノード',
  'track-row': 'トラック行',
  'track-visibility': 'トラックの表示',
  'track-solo': 'トラックのソロ',
  'active-gesture': '操作中',
};
export const CONTEXTS: readonly Choice<PointerContext>[] = POINTER_CONTEXTS.map(
  (value) => ({ value, label: CONTEXT_LABELS[value] }),
);
export const POINTER_TABLES: readonly Readonly<{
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
      {
        title: '時間軸',
        contexts: ['timeline-lane', 'time-marker', 'bar-row', 'loop-edge'],
      },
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
export const EDITABLE_POINTER_CONTEXTS = POINTER_TABLES.flatMap((table) =>
  table.groups.flatMap((group) => group.contexts),
);
export const POINTER_CONTEXT_HEADERS: Readonly<
  Record<EditablePointerContext, string>
> = {
  'roll-empty': '空白',
  'note-body': '本体',
  'note-left-edge': '左端',
  'note-right-edge': '右端',
  'velocity-tip': '先端',
  'velocity-background': '背景',
  'timeline-lane': 'レーン',
  'time-marker': '変化点',
  'bar-row': '小節の行',
  'loop-edge': 'ループの端',
  keyboard: '鍵盤',
  'tonnetz-node': 'ノード',
  'track-row': '行',
  'track-visibility': '表示',
  'track-solo': 'ソロ',
};
const SCOPE_LABELS: Readonly<Record<GestureModifierScope, string>> = {
  input: 'ノートの入力',
  move: 'ノート・変化点の移動',
  resize: 'ノートのリサイズ',
  marquee: '矩形選択',
  'time-range': '時間範囲選択',
};
export const SCOPES: readonly Choice<GestureModifierScope>[] =
  GESTURE_MODIFIER_SCOPES.map((value) => ({
    value,
    label: SCOPE_LABELS[value],
  }));
export const GESTURE_TABLES: readonly Readonly<{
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
const BUTTON_LABELS: Readonly<Record<PointerButton, string>> = {
  left: '左',
  middle: '中',
  right: '右',
};
export const BUTTONS: readonly Choice<PointerButton>[] = POINTER_BUTTONS.map(
  (value) => ({ value, label: BUTTON_LABELS[value] }),
);
const WHEEL_SOURCE_LABELS: Readonly<Record<WheelSource, string>> = {
  x: '横',
  y: '縦',
  'y-or-x': '縦か横',
  xy: '縦横',
};
export const WHEEL_SOURCE_CHOICES: readonly Choice<WheelSource>[] = [
  { value: 'y', label: WHEEL_SOURCE_LABELS.y },
  { value: 'x', label: WHEEL_SOURCE_LABELS.x },
  { value: 'y-or-x', label: WHEEL_SOURCE_LABELS['y-or-x'] },
  { value: 'xy', label: WHEEL_SOURCE_LABELS.xy },
];
export const TRIGGER_KINDS: readonly Choice<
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
const SIMPLE_ACTION_LABELS: Readonly<Record<SimplePointerActionKind, string>> =
  {
    'input-note': 'ノート入力',
    'clear-selection': '選択解除',
    marquee: '矩形選択',
    'move-note': 'ノート・変化点の移動',
    'resize-left': '左端リサイズ',
    'resize-right': '右端リサイズ',
    'delete-note': 'ノート削除',
    'velocity-drag': 'ベロシティ変更',
    'velocity-curve': 'ベロシティカーブ入力',
    'head-scrub': '再生位置を移動',
    'edit-timeline-point': 'テンポ・拍子・調の編集',
    'time-range': '時間範囲選択',
    'loop-range': 'ループ範囲選択',
    'loop-clear': 'ループ解除',
    menu: 'メニュー',
    cancel: '操作を取り消す',
    'select-track': '編集対象トラックを選択',
    'rename-track': 'トラック名を変更',
    'reorder-track': 'トラックを並べ替え',
    'toggle-track-visibility': 'トラックの表示切替',
    'toggle-track-solo': 'トラックのソロ切替',
    'solo-track': 'このトラックだけをソロ',
    'show-only-track': 'このトラックだけを表示',
  };
export const SIMPLE_ACTIONS: readonly Readonly<{
  kind: SimplePointerActionKind;
  label: string;
}>[] = POINTER_SIMPLE_ACTION_KINDS.map((kind) => ({
  kind,
  label: SIMPLE_ACTION_LABELS[kind],
}));
const SELECTION_OPERATION_LABELS: Readonly<
  Record<PointerSelectionOperation, string>
> = {
  replace: '置換',
  add: '追加',
  remove: '除外',
  toggle: '反転',
};
export const ACTION_VALUES = POINTER_SELECTION_OPERATIONS.map((value) => ({
  value,
  label: SELECTION_OPERATION_LABELS[value],
}));
const PAN_AXIS_LABELS: Readonly<Record<PointerPanAxis, string>> = {
  time: '時間',
  pitch: '音高',
  both: '時間と音高',
  'tonnetz-x': 'トネッツの横',
  'tonnetz-both': '音高とトネッツの横',
};
export const AXIS_VALUES = POINTER_PAN_AXES.map((value) => ({
  value,
  label: PAN_AXIS_LABELS[value],
}));
export const MOVE_AXIS_LABELS: Readonly<Record<GestureModifierAxis, string>> = {
  free: '自由',
  time: '時間のみ',
  pitch: '音高のみ',
  dominant: '動きの大きい軸',
  initial: '最初の軸',
};

export const contextLabel = (context: PointerContext): string =>
  CONTEXTS.find((choice) => choice.value === context)?.label ?? context;
export const scopeLabel = (scope: GestureModifierScope): string =>
  SCOPES.find((choice) => choice.value === scope)?.label ?? scope;
export const orderByChoices = <T extends string>(
  values: Iterable<T>,
  choices: readonly Readonly<{ value: T }>[],
): T[] => {
  const included = new Set(values);
  return choices.flatMap(({ value }) => (included.has(value) ? [value] : []));
};
export const modifierLabel = (
  modifiers: readonly ModifierKey[],
  keys: readonly string[] = [],
): string => keyComboLabel(modifiers, keys) || 'なし';
export const pointerTriggerLabel = (trigger: PointerTrigger): string => {
  if (trigger.kind === 'wheel')
    return `ホイール${WHEEL_SOURCE_CHOICES.find(({ value }) => value === trigger.source)?.label ?? trigger.source}`;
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
export const pointerInputLabel = (binding: PointerBinding): string => {
  const modifiers = keyComboLabel(binding.modifiers, binding.key);
  const axis =
    isButtonPointerInput(binding) && binding.action.kind === 'zoom'
      ? `（${binding.action.inputAxis === 'x' ? '横' : '縦'}）`
      : '';
  const exact = binding.exact === true ? '（完全一致）' : '';
  return `${modifiers ? `${modifiers}+` : ''}${pointerTriggerLabel(binding.trigger)}${axis}${exact}`;
};
export const pointerActionLabel = (action: PointerAction): string => {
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
export const gestureEffectLabel = (effect: GestureModifierEffect): string => {
  if (effect.kind === 'duplicate') return '複製';
  if (effect.kind === 'axis') return `軸: ${MOVE_AXIS_LABELS[effect.value]}`;
  if (effect.kind === 'snap')
    return `一時スナップ: ${effect.value === 'on' ? 'ON' : effect.value === 'off' ? 'OFF' : '反転'}`;
  return `選択: ${ACTION_VALUES.find(({ value }) => value === effect.operation)?.label ?? effect.operation}`;
};
export const pointerRowLabel = (binding: PointerBinding): string =>
  `${pointerActionLabel(binding.action)}の${pointerInputLabel(binding)}`;
export const gestureRowLabel = (binding: GestureModifierBinding): string =>
  `${gestureEffectLabel(binding.effect)}の${modifierLabel(
    binding.modifiers,
    binding.key === undefined ? [] : [binding.key],
  )}`;

export const conflictReasonLabel = (reason: ConflictReason): string | null => {
  if (reason.kind === 'diagonal-wheel') return '斜めに回すと両方が働きます。';
  if (reason.kind === 'same-input') return null;
  const keys = keyComboLabel(reason.modifiers, reason.modifiers.keys);
  const buttonLabel =
    BUTTONS.find(({ value }) => value === reason.button)?.label ?? '';
  return `${keys ? `${keys}+` : ''}${buttonLabel}クリックで「${pointerActionLabel(reason.clickAction)}」が働くので、ダブルクリックと併用できません。`;
};
