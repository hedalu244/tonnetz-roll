import { useEffect, useMemo, useRef, useState } from 'react';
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
  normalizeGestureModifierBindings,
  normalizePointerBindings,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { SHORTCUT_COMMANDS } from './shortcutCommands';

type Props = Readonly<{
  mouse: MousePreferences;
  defaultMouse: MousePreferences;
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
type CandidateOperation = Readonly<{
  kind: 'candidate';
  target: 'pointer' | 'gesture';
  mode: 'add' | 'replace';
  context: PointerContext | null;
  scope: GestureModifierScope | null;
  sourceIndex: number | null;
  action: PointerAction | null;
  effect: GestureModifierEffect | null;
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

const gestureBindingAtScope = (
  binding: GestureModifierBinding,
  scope: GestureModifierScope,
): GestureModifierBinding => ({ ...binding, scopes: [scope] });
const withoutPointerContexts = (
  binding: PointerBinding,
  contexts: ReadonlySet<PointerContext>,
): PointerBinding | null => {
  const remaining = binding.contexts.filter(
    (context) => !contexts.has(context),
  );
  return remaining.length ? { ...binding, contexts: remaining } : null;
};
const withoutGestureScope = (
  binding: GestureModifierBinding,
  scope: GestureModifierScope,
): GestureModifierBinding | null => {
  const scopes = binding.scopes.filter((value) => value !== scope);
  return scopes.length ? { ...binding, scopes } : null;
};
const sameGestureAtScope = (
  left: GestureModifierBinding,
  right: GestureModifierBinding,
  scope: GestureModifierScope,
): boolean =>
  JSON.stringify(
    normalizeGestureModifierBindings([gestureBindingAtScope(left, scope)]),
  ) ===
  JSON.stringify(
    normalizeGestureModifierBindings([gestureBindingAtScope(right, scope)]),
  );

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
  { kind: 'none', label: '何もしない' },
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
const modifierLabel = (modifiers: readonly ModifierKey[]): string => {
  const values = [...new Set(modifiers)].sort(
    (left, right) => MODIFIER_ORDER[left] - MODIFIER_ORDER[right],
  );
  return values.length
    ? values
        .map(
          (modifier) =>
            MODIFIERS.find(({ value }) => value === modifier)?.label,
        )
        .join('+')
    : 'なし';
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
  const axis =
    binding.trigger.kind === 'drag' &&
    binding.action.kind === 'zoom' &&
    binding.action.inputAxis
      ? `（${binding.action.inputAxis === 'x' ? '横' : '縦'}）`
      : '';
  return `${modifiers.length ? `${modifiers.join('+')}+` : ''}${pointerTriggerLabel(binding.trigger)}${axis}`;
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
    SIMPLE_ACTIONS.filter(({ kind }) => kind !== 'none').map(
      ({ kind, label }) => ({
        action: { kind },
        label,
      }),
    );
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
  const noAction = SIMPLE_ACTIONS.find(({ kind }) => kind === 'none');
  if (noAction?.kind === 'none')
    actions.push({ action: { kind: 'none' }, label: noAction.label });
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

function gestureEffectChoices(scope: GestureModifierScope): EffectChoice[] {
  const effects: { effect: GestureModifierEffect; label: string }[] = [];
  if (scope === 'move') {
    effects.push({ effect: { kind: 'duplicate' }, label: '複製' });
    for (const [value, label] of Object.entries(MOVE_AXIS_LABELS))
      effects.push({
        effect: { kind: 'axis', value: value as GestureAxis },
        label: `軸: ${label}`,
      });
  }
  if (scope === 'input' || scope === 'move' || scope === 'resize')
    for (const value of ['on', 'off', 'toggle'] as const)
      effects.push({
        effect: { kind: 'snap', value },
        label: `一時スナップ: ${value === 'on' ? 'ON' : value === 'off' ? 'OFF' : '反転'}`,
      });
  if (scope === 'marquee' || scope === 'time-range')
    for (const operation of ACTION_VALUES)
      effects.push({
        effect: { kind: 'selection', operation: operation.value },
        label: `選択: ${operation.label}`,
      });
  return effects.flatMap(({ effect, label }) => {
    const binding: GestureModifierBinding = {
      scopes: [scope],
      modifiers: ['ctrl'],
      effect,
    };
    return isAllowedGestureModifierBinding(binding)
      ? [{ key: effectKey(effect), label, effect }]
      : [];
  });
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
      const modifierCount = a.modifiers.length - b.modifiers.length;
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
      return left.sourceIndex - right.sourceIndex;
    });
}

function sortedGestureRows(
  bindings: readonly GestureModifierBinding[],
  scope: GestureModifierScope,
) {
  const effectOrder = new Map(
    gestureEffectChoices(scope).map(({ effect }, index) => [
      effectKey(effect),
      index,
    ]),
  );
  return bindings
    .map((binding, sourceIndex) => ({ binding, sourceIndex }))
    .sort(
      (left, right) =>
        (effectOrder.get(effectKey(left.binding.effect)) ??
          Number.MAX_SAFE_INTEGER) -
          (effectOrder.get(effectKey(right.binding.effect)) ??
            Number.MAX_SAFE_INTEGER) ||
        left.binding.modifiers.length - right.binding.modifiers.length ||
        MODIFIERS.filter(({ value }) => left.binding.modifiers.includes(value))
          .map(({ value }) => MODIFIER_ORDER[value])
          .join('')
          .localeCompare(
            MODIFIERS.filter(({ value }) =>
              right.binding.modifiers.includes(value),
            )
              .map(({ value }) => MODIFIER_ORDER[value])
              .join(''),
          ) ||
        left.sourceIndex - right.sourceIndex,
    );
}

function ModifierCheckboxes({
  value,
  onChange,
  label,
}: Readonly<{
  value: readonly ModifierKey[];
  onChange: (value: readonly ModifierKey[]) => void;
  label: string;
}>) {
  return (
    <fieldset className="mouse-binding-modifiers">
      <legend>{label}</legend>
      {MODIFIERS.map(({ value: modifier, label: modifierText }) => (
        <label key={modifier}>
          <input
            type="checkbox"
            checked={value.includes(modifier)}
            onChange={(event) =>
              onChange(
                event.currentTarget.checked
                  ? [...value, modifier].sort(
                      (left, right) =>
                        MODIFIER_ORDER[left] - MODIFIER_ORDER[right],
                    )
                  : value.filter((entry) => entry !== modifier),
              )
            }
          />
          {modifierText}
        </label>
      ))}
    </fieldset>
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
  const replacementFocusLabel = useRef<string | null>(null);
  const replacementFocusSourceIndex = useRef<number | null>(null);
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
  const [selectedActionKey, setSelectedActionKey] = useState('');
  const [gestureModifiers, setGestureModifiers] = useState<
    readonly ModifierKey[]
  >([]);
  const [selectedEffectKey, setSelectedEffectKey] = useState('');
  const [deleteModifiers, setDeleteModifiers] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const [restoreBindingsOpen, setRestoreBindingsOpen] = useState(false);
  const restoreBindingsDialog = useRef<HTMLDialogElement>(null);
  const restoreBindingsButton = useRef<HTMLButtonElement>(null);

  const closeOperation = () => {
    setOperation(null);
    setSelectedRemovals(new Set());
    setDeleteModifiers(new Set());
  };

  useEffect(() => {
    const element = childDialog.current;
    if (!element) return;
    if (operation && !element.open) {
      element.showModal();
      requestAnimationFrame(() => {
        element.querySelector<HTMLElement>('select, input, button')?.focus();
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
        else if (replacementFocusLabel.current) {
          const indexedButton =
            replacementFocusSourceIndex.current === null
              ? null
              : page.current?.querySelector<HTMLButtonElement>(
                  `[data-binding-index="${replacementFocusSourceIndex.current}"] button[aria-label$="を編集"]`,
                );
          const button = Array.from(
            page.current?.querySelectorAll<HTMLButtonElement>('button') ?? [],
          ).find(
            (candidate) =>
              candidate.getAttribute('aria-label') ===
              replacementFocusLabel.current,
          );
          (indexedButton ?? button ?? pointerList.current)?.focus();
          replacementFocusLabel.current = null;
          replacementFocusSourceIndex.current = null;
        } else pointerList.current?.focus();
      });
    }
  }, [operation]);

  useEffect(() => {
    const element = restoreBindingsDialog.current;
    if (!element) return;
    if (restoreBindingsOpen && !element.open) {
      element.showModal();
      requestAnimationFrame(() =>
        element
          .querySelector<HTMLButtonElement>('[data-start-restore-cancel]')
          ?.focus(),
      );
    } else if (!restoreBindingsOpen && element.open) {
      element.close();
      requestAnimationFrame(() => restoreBindingsButton.current?.focus());
    }
  }, [restoreBindingsOpen]);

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
    replacementFocusLabel.current = null;
    replacementFocusSourceIndex.current = null;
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
    contextInitializationDone.current = false;
    setSelectedContexts(
      originalPointer?.contexts ?? (candidateContext ? [candidateContext] : []),
    );
    setSelectedActionKey(originalAction ? actionKey(originalAction) : '');
    setGestureModifiers(originalGesture?.modifiers ?? []);
    setSelectedEffectKey(originalEffect ? effectKey(originalEffect) : '');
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
          action: actionForTrigger(selectedAction, pointerTrigger, dragAxis),
        }
      : null;
  const pointerCandidateAllowed =
    pointerCandidate !== null &&
    pointerCandidate.contexts.length > 0 &&
    isAllowedPointerBinding(pointerCandidate);
  const effectChoices = useMemo(
    () =>
      operation?.kind === 'candidate' &&
      operation.target === 'gesture' &&
      operation.scope
        ? gestureEffectChoices(operation.scope)
        : [],
    [operation],
  );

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
  const gestureCandidate: GestureModifierBinding | null =
    operation?.kind === 'candidate' &&
    operation.target === 'gesture' &&
    operation.scope &&
    selectedEffect
      ? {
          scopes: [operation.scope],
          modifiers: gestureModifiers,
          effect: selectedEffect,
        }
      : null;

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
            if (sourceIndex !== operation.sourceIndex)
              return [{ binding, sourceIndex }];
            const remaining = operation.scope
              ? withoutGestureScope(binding, operation.scope)
              : binding;
            return remaining ? [{ binding: remaining, sourceIndex }] : [];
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
  const remainingGestureEntries =
    operation?.kind === 'candidate' &&
    operation.target === 'gesture' &&
    gestureCandidate
      ? gestureCandidateEntries.flatMap(({ binding, sourceIndex }) => {
          if (sourceIndex === null || !selectedRemovals.has(sourceIndex))
            return [{ binding, sourceIndex }];
          const remaining =
            operation?.kind === 'candidate' && operation.scope
              ? withoutGestureScope(binding, operation.scope)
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
  const gestureDeleteEntries = gestureDeleteState?.flatMap(
    ({ binding, sourceIndex }) => {
      if (sourceIndex === null || !deleteModifiers.has(sourceIndex))
        return [{ binding, sourceIndex }];
      const remaining =
        operation?.kind === 'delete' && operation.scope
          ? withoutGestureScope(binding, operation.scope)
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
  const gestureDeleteInitialInspection = gestureDeleteState
    ? inspectMouseBindings(
        mouse.bindings,
        gestureDeleteState.map(({ binding }) => binding),
      )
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
    replacementFocusLabel.current = `${pointerRowLabel(pointerCandidate)}を編集`;
    if (operation?.kind === 'candidate' && operation.target === 'pointer')
      replacementFocusSourceIndex.current = bindings.findIndex(
        (binding) => binding === pointerCandidate,
      );
    childOpener.current = null;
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
        mouse.gestureModifiers.some(
          (binding) =>
            operation.scope !== null &&
            binding.scopes.includes(operation.scope) &&
            sameGestureAtScope(binding, gestureCandidate, operation.scope),
        )) ||
      (operation?.kind === 'candidate' &&
        operation.mode === 'replace' &&
        original &&
        operation.scope !== null &&
        sameGestureAtScope(original, gestureCandidate, operation.scope))
    ) {
      closeOperation();
      return;
    }
    if (
      remainingGestureInspection.conflicts.length ||
      remainingGestureInspection.unsupportedGestureModifiers.length
    )
      return;
    if (
      operation?.kind === 'candidate' &&
      operation.mode === 'replace' &&
      operation.scope
    )
      replacementFocusLabel.current = `${scopeLabel(operation.scope)}の${gestureEffectLabel(gestureCandidate.effect)}の${modifierLabel(gestureCandidate.modifiers)}を置換`;
    onIntent({
      type: 'update-mouse',
      patch: { gestureModifiers: remainingGestureBindings },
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
  const deleteGesture = (sourceIndex: number, scope: GestureModifierScope) => {
    const remaining = mouse.gestureModifiers.flatMap((binding, index) => {
      if (index !== sourceIndex) return [{ binding, sourceIndex: index }];
      const updated = withoutGestureScope(binding, scope);
      return updated ? [{ binding: updated, sourceIndex: index }] : [];
    });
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
      scope,
      sourceIndex,
      remaining,
    });
  };

  const pointerDeleteConflicts =
    pointerDeleteInitialInspection?.conflicts.filter(isPointerConflict) ?? [];
  const gestureDeleteConflicts =
    gestureDeleteInitialInspection?.conflicts.flatMap((conflict) =>
      conflict.kind === 'gesture'
        ? [
            {
              conflict,
              indices: conflict.gestureModifiers.flatMap((index) => {
                const entry = gestureDeleteEntries?.[index];
                return entry?.sourceIndex === null || !entry
                  ? []
                  : [entry.sourceIndex];
              }),
            },
          ]
        : [],
    ) ?? [];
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

  const renderGestureConflicts = (
    entries: readonly GestureEntry[],
    conflicts: readonly Readonly<{
      conflict: Extract<
        (typeof gestureConflictRows)[number]['conflict'],
        { kind: 'gesture' }
      >;
      indices: readonly number[];
    }>[],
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
          {indices.map((index) => {
            const entry = entries.find(
              ({ sourceIndex }) => sourceIndex === index,
            );
            if (!entry || entry.sourceIndex === null) return null;
            const { binding } = entry;
            return (
              <label
                className="mouse-binding-conflict-row"
                key={`${conflictIndex}-${index}`}
              >
                <input
                  type="checkbox"
                  checked={checked.has(index)}
                  onChange={() => onToggle(index)}
                />
                <span>
                  この割当を削除する: {gestureEffectLabel(binding.effect)}（
                  {scopeLabel(conflict.scope)}・
                  {modifierLabel(binding.modifiers)}）
                </span>
              </label>
            );
          })}
        </section>
      ))}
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
          : operation.effect && operation.scope
            ? `${scopeLabel(operation.scope)}: ${gestureEffectLabel(operation.effect)}`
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
  const integratePointer = (
    sourceIndex: number,
    previousSourceIndex: number,
  ) => {
    const current = mouse.bindings[sourceIndex];
    const previous = mouse.bindings[previousSourceIndex];
    if (!current || !previous) return;
    const contexts = new Set([...current.contexts, ...previous.contexts]);
    const mergedContexts = CONTEXTS.filter(({ value }) =>
      contexts.has(value),
    ).map(({ value }) => value);
    replacementFocusLabel.current = `${pointerRowLabel({ ...previous, contexts: mergedContexts })}を編集`;
    replacementFocusSourceIndex.current = previousSourceIndex;
    onIntent({
      type: 'update-mouse',
      patch: {
        bindings: mouse.bindings.flatMap((binding, index) => {
          if (index === sourceIndex) return [];
          return [
            index === previousSourceIndex
              ? { ...binding, contexts: mergedContexts }
              : binding,
          ];
        }),
      },
    });
    requestAnimationFrame(() =>
      page.current
        ?.querySelector<HTMLButtonElement>(
          `[data-binding-index="${previousSourceIndex}"] button[aria-label$="を編集"]`,
        )
        ?.focus(),
    );
  };
  const pointerTable = (table: (typeof POINTER_TABLES)[number]) => {
    const tableContexts = table.groups.flatMap((group) => group.contexts);
    const groups = pointerGroups.flatMap((group) => {
      const entries = group.entries.filter(({ binding }) =>
        binding.contexts.some((context) =>
          tableContexts.includes(context as EditablePointerContext),
        ),
      );
      return entries.length ? [{ ...group, entries }] : [];
    });
    return (
      <section className="mouse-binding-table-section" key={table.key}>
        <h4>{table.title}</h4>
        <div className="mouse-binding-table-wrap">
          <table
            className={`mouse-binding-table mouse-binding-table--${table.key}`}
            aria-label={table.ariaLabel}
          >
            <colgroup>
              <col />
              <col />
              {tableContexts.map((context) => (
                <col
                  key={context}
                  data-place-column="true"
                  data-context={context}
                />
              ))}
              <col />
              <col />
            </colgroup>
            <thead>
              {table.key === 'surface' ? (
                <>
                  <tr>
                    <th rowSpan={2} scope="col">
                      操作
                    </th>
                    <th rowSpan={2} scope="col">
                      入力
                    </th>
                    {table.groups.map((group) => (
                      <th
                        key={group.title}
                        scope="colgroup"
                        colSpan={group.contexts.length}
                      >
                        {group.title}
                      </th>
                    ))}
                    <th rowSpan={2} scope="col">
                      編集・削除
                    </th>
                    <th rowSpan={2} scope="col">
                      追加
                    </th>
                  </tr>
                  <tr>
                    {table.groups.flatMap((group) =>
                      group.contexts.map((context) => (
                        <th
                          key={context}
                          data-place="true"
                          data-context={context}
                          scope="col"
                          aria-label={contextLabel(context)}
                          title={contextLabel(context)}
                        >
                          {POINTER_CONTEXT_HEADERS[context]}
                        </th>
                      )),
                    )}
                  </tr>
                </>
              ) : (
                <tr>
                  <th scope="col">操作</th>
                  <th scope="col">入力</th>
                  {tableContexts.map((context) => (
                    <th
                      key={context}
                      data-place="true"
                      data-context={context}
                      scope="col"
                      aria-label={contextLabel(context)}
                      title={contextLabel(context)}
                    >
                      {POINTER_CONTEXT_HEADERS[context]}
                    </th>
                  ))}
                  <th scope="col">編集・削除</th>
                  <th scope="col">追加</th>
                </tr>
              )}
            </thead>
            {groups.map(({ key, action, entries }) => (
              <tbody key={key} data-action={key}>
                {entries.map(({ binding, sourceIndex }, rowIndex) => {
                  const selectedContextsInTable = binding.contexts.filter(
                    (context) =>
                      tableContexts.includes(context as EditablePointerContext),
                  );
                  const otherTable = POINTER_TABLES.find(
                    (candidate) =>
                      candidate.key !== table.key &&
                      binding.contexts.some((context) =>
                        candidate.groups.some((group) =>
                          group.contexts.includes(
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
                  return (
                    <tr key={sourceIndex} data-binding-index={sourceIndex}>
                      {rowIndex === 0 && (
                        <th scope="rowgroup" rowSpan={entries.length}>
                          {pointerActionLabel(action)}
                        </th>
                      )}
                      <td className="mouse-binding-input-cell">
                        <span>{pointerInputLabel(binding)}</span>
                        <span className="mouse-binding-places-summary">
                          {selectedContextsInTable.map(contextLabel).join('、')}
                        </span>
                        {otherTable && (
                          <span className="mouse-binding-other-table">
                            （{otherTable.title}でも使う）
                          </span>
                        )}
                      </td>
                      {tableContexts.map((context) => {
                        const used = binding.contexts.includes(context);
                        const allowed = isAllowedPointerBinding({
                          ...binding,
                          contexts: [context],
                        });
                        return (
                          <td
                            key={context}
                            data-place="true"
                            data-context={context}
                            data-state={
                              used
                                ? 'used'
                                : allowed
                                  ? 'available'
                                  : 'unavailable'
                            }
                            aria-hidden={!used && !allowed ? true : undefined}
                          >
                            {used && (
                              <>
                                <span aria-hidden="true">●</span>
                                <span className="visually-hidden">
                                  {contextLabel(context)}
                                </span>
                              </>
                            )}
                          </td>
                        );
                      })}
                      <td className="mouse-binding-action-cell">
                        <div className="mouse-binding-row-actions">
                          <button
                            type="button"
                            disabled={operation !== null}
                            aria-label={`${pointerRowLabel(binding)}を編集`}
                            onClick={() =>
                              openCandidate(
                                'pointer',
                                'replace',
                                sourceIndex,
                                null,
                                null,
                                binding.action.kind === 'zoom'
                                  ? { kind: 'zoom', axis: binding.action.axis }
                                  : binding.action,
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
                                integratePointer(
                                  sourceIndex,
                                  previous.sourceIndex!,
                                )
                              }
                            >
                              統合
                            </button>
                          )}
                        </div>
                      </td>
                      {rowIndex === 0 && (
                        <td
                          className="mouse-binding-add-cell"
                          rowSpan={entries.length}
                        >
                          <button
                            type="button"
                            disabled={operation !== null}
                            aria-label={`${pointerActionLabel(action)}の入力を追加`}
                            onClick={() =>
                              openCandidate(
                                'pointer',
                                'add',
                                null,
                                null,
                                null,
                                action.kind === 'zoom'
                                  ? { kind: 'zoom', axis: action.axis }
                                  : action,
                              )
                            }
                          >
                            追加
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
        {groups.length === 0 && <p>割当はありません。</p>}
      </section>
    );
  };
  const gestureCandidateIsNoop =
    operation?.kind === 'candidate' &&
    operation.target === 'gesture' &&
    gestureCandidate !== null &&
    (operation.mode === 'add'
      ? mouse.gestureModifiers.some(
          (binding) =>
            operation.scope !== null &&
            binding.scopes.includes(operation.scope) &&
            sameGestureAtScope(binding, gestureCandidate, operation.scope),
        )
      : mouse.gestureModifiers[operation.sourceIndex ?? -1] !== undefined &&
        operation.scope !== null &&
        sameGestureAtScope(
          mouse.gestureModifiers[operation.sourceIndex ?? -1]!,
          gestureCandidate,
          operation.scope,
        ));

  return (
    <div ref={page} className="mouse-bindings-page" aria-label="割当">
      <section className="mouse-settings-section">
        <h3>開始割当</h3>
        <p className="mouse-setting-description">
          印のある場所で、その入力が操作を始めます。
        </p>
        <div
          ref={pointerList}
          className="mouse-binding-start-lists"
          tabIndex={-1}
        >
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
                            integratePointer(sourceIndex, previous.sourceIndex!)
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
          className="mouse-binding-start-restore"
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
          ジェスチャ中に補助キーを押すと、選んだ効果を一時的に適用します。
        </p>
        {SCOPES.map(({ value: scope, label }) => {
          const rows = sortedGestureRows(mouse.gestureModifiers, scope).filter(
            ({ binding }) => binding.scopes.includes(scope),
          );
          const effectGroups: {
            effect: GestureModifierEffect;
            entries: GestureEntry[];
          }[] = [];
          for (const entry of rows) {
            const group = effectGroups.find(
              (candidate) =>
                effectKey(candidate.effect) === effectKey(entry.binding.effect),
            );
            if (group) group.entries.push(entry);
            else
              effectGroups.push({
                effect: entry.binding.effect,
                entries: [entry],
              });
          }
          const defaults = defaultMouse.gestureModifiers.filter((binding) =>
            binding.scopes.includes(scope),
          );
          return (
            <section className="mouse-gesture-scope" key={scope}>
              <h4>{label}</h4>
              <div
                className="mouse-binding-list"
                aria-label={`${label}の補助割当`}
              >
                {effectGroups.length ? (
                  effectGroups.map(({ effect, entries }) => (
                    <section
                      className="mouse-binding-row"
                      key={effectKey(effect)}
                    >
                      <strong>{gestureEffectLabel(effect)}</strong>
                      <div className="mouse-binding-bindings">
                        {entries.map(({ binding, sourceIndex }) =>
                          sourceIndex === null ? null : (
                            <div
                              className="mouse-binding-binding"
                              key={sourceIndex}
                            >
                              <span>{modifierLabel(binding.modifiers)}</span>
                              <button
                                type="button"
                                disabled={operation !== null}
                                aria-label={`${label}の${gestureEffectLabel(effect)}の${modifierLabel(binding.modifiers)}を置換`}
                                onClick={() =>
                                  openCandidate(
                                    'gesture',
                                    'replace',
                                    sourceIndex,
                                    null,
                                    scope,
                                    null,
                                    effect,
                                  )
                                }
                              >
                                置換
                              </button>
                              <button
                                type="button"
                                disabled={operation !== null}
                                aria-label={`${label}の${gestureEffectLabel(effect)}の${modifierLabel(binding.modifiers)}を削除`}
                                onClick={() =>
                                  deleteGesture(sourceIndex, scope)
                                }
                              >
                                削除
                              </button>
                            </div>
                          ),
                        )}
                      </div>
                      <div className="mouse-binding-row-actions">
                        <button
                          type="button"
                          disabled={operation !== null}
                          aria-label={`${label}の${gestureEffectLabel(effect)}の修飾キーを追加`}
                          onClick={() =>
                            openCandidate(
                              'gesture',
                              'add',
                              null,
                              null,
                              scope,
                              null,
                              effect,
                            )
                          }
                        >
                          追加
                        </button>
                      </div>
                    </section>
                  ))
                ) : (
                  <p>割当はありません。</p>
                )}
              </div>
              <footer className="mouse-binding-section-actions">
                <button
                  type="button"
                  disabled={operation !== null}
                  aria-label={`${label}に効果を追加`}
                  onClick={() =>
                    openCandidate('gesture', 'add', null, null, scope)
                  }
                >
                  効果を追加
                </button>
                <button
                  type="button"
                  disabled={
                    operation !== null ||
                    JSON.stringify(
                      normalizeGestureModifierBindings(
                        rows.map(({ binding }) =>
                          gestureBindingAtScope(binding, scope),
                        ),
                      ),
                    ) ===
                      JSON.stringify(
                        normalizeGestureModifierBindings(
                          sortedGestureRows(defaults, scope).map(
                            ({ binding }) =>
                              gestureBindingAtScope(binding, scope),
                          ),
                        ),
                      )
                  }
                  aria-label={`${label}の補助割当を既定に戻す`}
                  onClick={() =>
                    onIntent({
                      type: 'update-mouse',
                      patch: {
                        gestureModifiers: [
                          ...mouse.gestureModifiers.flatMap((binding) => {
                            const updated = withoutGestureScope(binding, scope);
                            return updated ? [updated] : [];
                          }),
                          ...defaults.map((binding) =>
                            gestureBindingAtScope(binding, scope),
                          ),
                        ],
                      },
                    })
                  }
                >
                  既定に戻す
                </button>
              </footer>
            </section>
          );
        })}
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
                    {operation.mode === 'replace' &&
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
                    <div className="mouse-binding-candidate-row">
                      {operation.mode === 'replace' && (
                        <span aria-hidden="true">→</span>
                      )}
                      <p role="status">
                        {pointerTrigger
                          ? `${pointerInputLabel({ contexts: orderedSelectedContexts, trigger: pointerTrigger, modifiers: pointerModifiers, action: actionForTrigger(selectedAction, pointerTrigger, dragAxis) })}${orderedSelectedContexts.length ? `（${orderedSelectedContexts.map(contextLabel).join('、')}）` : ''}`
                          : '入力を選んでください'}
                      </p>
                    </div>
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
                    <ModifierCheckboxes
                      label="修飾キー"
                      value={pointerModifiers}
                      onChange={setPointerModifiers}
                    />
                    {!pointerIsPress && (
                      <fieldset className="mouse-binding-contexts">
                        <legend>場所</legend>
                        {POINTER_TABLES.map((table) => {
                          const contexts = pointerContextChoices.filter(
                            ({ value }) =>
                              table.groups.some((group) =>
                                group.contexts.includes(
                                  value as EditablePointerContext,
                                ),
                              ),
                          );
                          if (!contexts.length) return null;
                          return (
                            <div
                              className="mouse-binding-context-group"
                              key={table.key}
                            >
                              <h3>{table.title}</h3>
                              {contexts.map(({ value, label }) => (
                                <label key={value}>
                                  <input
                                    type="checkbox"
                                    checked={selectedContexts.includes(value)}
                                    onChange={(event) => {
                                      const checked =
                                        event.currentTarget.checked;
                                      setSelectedContexts((current) =>
                                        checked
                                          ? [...current, value]
                                          : current.filter(
                                              (context) => context !== value,
                                            ),
                                      );
                                    }}
                                  />
                                  {label}
                                </label>
                              ))}
                            </div>
                          );
                        })}
                      </fieldset>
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
                {pointerCandidate &&
                  pointerInspection &&
                  pointerConflictRows.length === 0 && (
                    <p role="status">競合はありません。</p>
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
            {operation.target === 'gesture' && operation.scope && (
              <div className="mouse-binding-form">
                {operation.effect === null && (
                  <label className="mouse-select-field">
                    <span>効果</span>
                    <select
                      aria-label="効果"
                      value={selectedEffectKey}
                      onChange={(event) =>
                        setSelectedEffectKey(event.currentTarget.value)
                      }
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
                {operation.mode === 'replace' &&
                  operation.sourceIndex !== null &&
                  mouse.gestureModifiers[operation.sourceIndex] && (
                    <div className="mouse-binding-original">
                      {modifierLabel(
                        mouse.gestureModifiers[operation.sourceIndex]!
                          .modifiers,
                      )}
                    </div>
                  )}
                {gestureCandidate && (
                  <div className="mouse-binding-candidate-row">
                    {operation.mode === 'replace' && (
                      <span aria-hidden="true">→</span>
                    )}
                    <p role="status">
                      {gestureModifiers.length
                        ? modifierLabel(gestureModifiers)
                        : '修飾キーを1つ以上選んでください。'}
                    </p>
                  </div>
                )}
                {(operation.effect !== null || selectedEffect) && (
                  <ModifierCheckboxes
                    label="修飾キー"
                    value={gestureModifiers}
                    onChange={setGestureModifiers}
                  />
                )}
                {gestureCandidate &&
                  gestureConflictRows.length > 0 &&
                  renderGestureConflicts(
                    gestureCandidateEntries,
                    gestureConflictRows,
                    selectedRemovals,
                    (sourceIndex) =>
                      setSelectedRemovals((current) => {
                        const next = new Set(current);
                        if (next.has(sourceIndex)) next.delete(sourceIndex);
                        else next.add(sourceIndex);
                        return next;
                      }),
                  )}
                {gestureCandidate && gestureConflictRows.length === 0 && (
                  <p role="status">競合はありません。</p>
                )}
                <footer className="keymap-child-actions">
                  <button
                    type="button"
                    disabled={
                      !gestureCandidate ||
                      (!gestureCandidateIsNoop &&
                        (gestureModifiers.length === 0 ||
                          !remainingGestureInspection ||
                          remainingGestureInspection.conflicts.length > 0 ||
                          remainingGestureInspection.unsupportedGestureModifiers
                            .length > 0))
                    }
                    onClick={applyGestureCandidate}
                  >
                    {operation.mode === 'add' ? '追加' : '置換'}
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
                gestureDeleteState as readonly GestureEntry[],
                gestureDeleteConflicts,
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
      <dialog
        ref={restoreBindingsDialog}
        className="keymap-child-dialog mouse-binding-child-dialog"
        role="dialog"
        aria-label="開始割当を既定に戻す"
        onCancel={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setRestoreBindingsOpen(false);
        }}
        onClose={(event) => event.stopPropagation()}
        onClick={(event) => {
          if (event.target === restoreBindingsDialog.current)
            event.preventDefault();
        }}
      >
        <h2>開始割当を既定に戻す</h2>
        <p>
          場所と操作中の取消を含む、すべての開始割当を既定に戻します。補助割当・編集動作・視点操作は変わりません。
        </p>
        <footer className="keymap-child-actions">
          <button
            type="button"
            onClick={() => {
              onIntent({
                type: 'update-mouse',
                patch: { bindings: defaultMouse.bindings },
              });
              setRestoreBindingsOpen(false);
            }}
          >
            戻す
          </button>
          <button
            type="button"
            data-start-restore-cancel="true"
            onClick={() => setRestoreBindingsOpen(false)}
          >
            キャンセル
          </button>
        </footer>
      </dialog>
    </div>
  );
}
