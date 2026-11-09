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

const pointerBindingAtContext = (
  binding: PointerBinding,
  context: PointerContext,
): PointerBinding => ({ ...binding, contexts: [context] });
const withoutPointerContext = (
  binding: PointerBinding,
  context: PointerContext,
): PointerBinding | null => {
  const contexts = binding.contexts.filter((value) => value !== context);
  return contexts.length ? { ...binding, contexts } : null;
};
const gestureBindingAtScope = (
  binding: GestureModifierBinding,
  scope: GestureModifierScope,
): GestureModifierBinding => ({ ...binding, scopes: [scope] });
const withoutGestureScope = (
  binding: GestureModifierBinding,
  scope: GestureModifierScope,
): GestureModifierBinding | null => {
  const scopes = binding.scopes.filter((value) => value !== scope);
  return scopes.length ? { ...binding, scopes } : null;
};
const samePointerAtContext = (
  left: PointerBinding,
  right: PointerBinding,
  context: PointerContext,
): boolean =>
  JSON.stringify(
    normalizePointerBindings([pointerBindingAtContext(left, context)]),
  ) ===
  JSON.stringify(
    normalizePointerBindings([pointerBindingAtContext(right, context)]),
  );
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
const isPointerConflict = (
  conflict: ReturnType<typeof inspectMouseBindings>['conflicts'][number],
): conflict is Extract<
  ReturnType<typeof inspectMouseBindings>['conflicts'][number],
  { kind: 'start' | 'click-double-click' }
> => conflict.kind !== 'gesture';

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

function pointerActionChoices(context: PointerContext): ActionChoice[] {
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
  const triggers = triggerOptions(context);
  return actions.flatMap(({ action, label }) =>
    triggers.some((trigger) =>
      isActionAllowedForTrigger(context, action, trigger),
    )
      ? [{ key: actionKey(action), label, action }]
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

function sortedPointerRows(
  bindings: readonly PointerBinding[],
  context: PointerContext,
) {
  const actionOrder = new Map(
    pointerActionChoices(context).map(({ action }, index) => [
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
  const pointerList = useRef<HTMLDivElement>(null);
  const [context, setContext] = useState<PointerContext>('roll-empty');
  const [operation, setOperation] = useState<Operation | null>(null);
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
          const button = Array.from(
            page.current?.querySelectorAll<HTMLButtonElement>('button') ?? [],
          ).find(
            (candidate) =>
              candidate.getAttribute('aria-label') ===
              replacementFocusLabel.current,
          );
          (button ?? pointerList.current)?.focus();
          replacementFocusLabel.current = null;
        } else pointerList.current?.focus();
      });
    }
  }, [operation]);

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

  const actionChoices = useMemo(
    () =>
      operation?.kind === 'candidate' &&
      operation.target === 'pointer' &&
      operation.context
        ? pointerActionChoices(operation.context)
        : [],
    [operation],
  );
  const selectedAction =
    operation?.kind === 'candidate' && operation.action
      ? operation.action
      : actionChoices.find(({ key }) => key === selectedActionKey)?.action;
  const activePointerContext =
    operation?.kind === 'candidate' && operation.context
      ? operation.context
      : context;
  const availableTriggerKinds = useMemo(
    () =>
      selectedAction
        ? TRIGGER_KINDS.filter(({ value: kind }) =>
            triggerOptions(activePointerContext).some(
              (trigger) =>
                trigger.kind === kind &&
                isActionAllowedForTrigger(
                  activePointerContext,
                  selectedAction,
                  trigger,
                ),
            ),
          )
        : [],
    [activePointerContext, selectedAction],
  );
  const availableButtons = useMemo(
    () =>
      selectedAction
        ? BUTTONS.filter(({ value }) =>
            triggerOptions(activePointerContext).some(
              (trigger) =>
                trigger.kind ===
                  (activePointerContext === 'active-gesture'
                    ? 'press'
                    : triggerKind) &&
                'button' in trigger &&
                trigger.button === value &&
                isActionAllowedForTrigger(
                  activePointerContext,
                  selectedAction,
                  trigger,
                ),
            ),
          )
        : [],
    [activePointerContext, selectedAction, triggerKind],
  );
  const availableWheelSources = useMemo(
    () =>
      selectedAction
        ? WHEEL_SOURCES.filter(({ value }) =>
            triggerOptions(activePointerContext).some(
              (trigger) =>
                trigger.kind === 'wheel' &&
                trigger.source === value &&
                isActionAllowedForTrigger(
                  activePointerContext,
                  selectedAction,
                  trigger,
                ),
            ),
          )
        : [],
    [activePointerContext, selectedAction],
  );
  const availableDragAxes = useMemo(
    () =>
      selectedAction?.kind === 'zoom' && triggerKind === 'drag'
        ? (['x', 'y'] as const).filter((inputAxis) =>
            isAllowedPointerBinding({
              contexts: [activePointerContext],
              trigger: { kind: 'drag', button },
              modifiers: [],
              action: { ...selectedAction, inputAxis },
            }),
          )
        : [],
    [activePointerContext, button, selectedAction, triggerKind],
  );

  useEffect(() => {
    if (
      availableTriggerKinds.length &&
      !availableTriggerKinds.some(({ value }) => value === triggerKind)
    )
      setTriggerKind(availableTriggerKinds[0]!.value);
    if (
      triggerKind === 'wheel' &&
      availableWheelSources.length &&
      !availableWheelSources.some(({ value }) => value === wheelSource)
    )
      setWheelSource(availableWheelSources[0]!.value);
    if (
      triggerKind !== 'wheel' &&
      availableButtons.length &&
      !availableButtons.some(({ value }) => value === button)
    )
      setButton(availableButtons[0]!.value);
    if (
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
    triggerKind,
    wheelSource,
  ]);

  const pointerTrigger = useMemo<PointerTrigger | null>(
    () =>
      operation?.kind === 'candidate' && operation.target === 'pointer'
        ? operation.context === 'active-gesture'
          ? { kind: 'press', button }
          : triggerKind === 'wheel'
            ? { kind: 'wheel', source: wheelSource }
            : { kind: triggerKind, button }
        : null,
    [operation, triggerKind, button, wheelSource],
  );
  const pointerCandidate: PointerBinding | null =
    operation?.kind === 'candidate' &&
    operation.target === 'pointer' &&
    operation.context &&
    pointerTrigger &&
    selectedAction
      ? {
          contexts: [operation.context],
          trigger: pointerTrigger,
          modifiers: pointerModifiers,
          action: actionForTrigger(selectedAction, pointerTrigger, dragAxis),
        }
      : null;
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
      ? mouse.bindings.flatMap((binding, sourceIndex) => {
          if (sourceIndex !== operation.sourceIndex)
            return [{ binding, sourceIndex }];
          const remaining = operation.context
            ? withoutPointerContext(binding, operation.context)
            : binding;
          return remaining ? [{ binding: remaining, sourceIndex }] : [];
        })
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
    ? pointerInspection.conflicts
        .filter(isPointerConflict)
        .filter((conflict) => conflict.bindings.includes(candidateIndex))
    : [];
  const remainingPointerEntries = candidateEntries.flatMap(
    ({ binding, sourceIndex }) => {
      if (sourceIndex === null || !selectedRemovals.has(sourceIndex))
        return [{ binding, sourceIndex }];
      const remaining =
        operation?.kind === 'candidate' && operation.context
          ? withoutPointerContext(binding, operation.context)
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
  const pointerDeleteEntries = pointerDeleteState?.flatMap(
    ({ binding, sourceIndex }) => {
      if (sourceIndex === null || !deleteModifiers.has(sourceIndex))
        return [{ binding, sourceIndex }];
      const remaining =
        operation?.kind === 'delete' && operation.context
          ? withoutPointerContext(binding, operation.context)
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
  const pointerDeleteInitialInspection = pointerDeleteState
    ? inspectMouseBindings(
        pointerDeleteState.map(({ binding }) => binding),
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
    if (!pointerCandidate || !pointerInspection || !remainingPointerInspection)
      return;
    const original =
      operation?.kind === 'candidate' && operation.sourceIndex !== null
        ? mouse.bindings[operation.sourceIndex]
        : undefined;
    if (
      (operation?.kind === 'candidate' &&
        operation.mode === 'add' &&
        mouse.bindings.some(
          (binding) =>
            operation.context !== null &&
            binding.contexts.includes(operation.context) &&
            samePointerAtContext(binding, pointerCandidate, operation.context),
        )) ||
      (operation?.kind === 'candidate' &&
        operation.mode === 'replace' &&
        original &&
        operation.context !== null &&
        samePointerAtContext(original, pointerCandidate, operation.context))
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
    const bindings = remainingPointerEntries.map(({ binding }) => binding);
    if (operation?.kind === 'candidate' && operation.mode === 'replace')
      replacementFocusLabel.current = `${pointerRowLabel(pointerCandidate)}を置換`;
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
    const remaining = mouse.bindings.flatMap((binding, index) => {
      if (index !== sourceIndex) return [{ binding, sourceIndex: index }];
      const updated = withoutPointerContext(binding, context);
      return updated ? [{ binding: updated, sourceIndex: index }] : [];
    });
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
      context,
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
    pointerDeleteInitialInspection?.conflicts.flatMap((conflict) =>
      isPointerConflict(conflict)
        ? [{ conflict, indices: conflict.bindings }]
        : [],
    ) ?? [];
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
  const contextRows = sortedPointerRows(mouse.bindings, context).filter(
    ({ binding }) => binding.contexts.includes(context),
  );
  const pointerGroups: {
    key: string;
    action: PointerAction;
    entries: PointerEntry[];
  }[] = [];
  for (const entry of contextRows) {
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
  const defaultContextRows = sortedPointerRows(
    defaultMouse.bindings,
    context,
  ).filter(({ binding }) => binding.contexts.includes(context));

  const renderPointerConflicts = (
    entries: readonly PointerEntry[],
    conflicts: readonly Readonly<{
      conflict: Extract<
        (typeof pointerConflictRows)[number],
        { kind: 'start' | 'click-double-click' }
      >;
      indices: readonly number[];
    }>[],
    checked: ReadonlySet<number>,
    onToggle: (sourceIndex: number) => void,
  ) => (
    <div className="mouse-binding-conflicts" aria-label="割当の競合">
      {conflicts.map(({ conflict, indices }, conflictIndex) => (
        <section
          className="mouse-binding-conflict"
          key={`${conflictIndex}-${indices.join('-')}`}
        >
          <strong>
            {pointerConflictDescription(conflict)}に競合があります
          </strong>
          {indices.map((index) => {
            const entry = entries[index];
            if (!entry || entry.sourceIndex === null) return null;
            const sourceIndex = entry.sourceIndex;
            return (
              <label
                className="mouse-binding-conflict-row"
                key={`${conflictIndex}-${sourceIndex}`}
              >
                <input
                  type="checkbox"
                  checked={checked.has(sourceIndex)}
                  onChange={() => onToggle(sourceIndex)}
                />
                <span>
                  この割当を削除する: {pointerActionLabel(entry.binding.action)}
                  （{contextLabel(conflict.context)}・
                  {pointerInputLabel(entry.binding)}）
                </span>
              </label>
            );
          })}
        </section>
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
      ? mouse.bindings.some(
          (binding) =>
            operation.context !== null &&
            binding.contexts.includes(operation.context) &&
            samePointerAtContext(binding, pointerCandidate, operation.context),
        )
      : mouse.bindings[operation.sourceIndex ?? -1] !== undefined &&
        operation.context !== null &&
        samePointerAtContext(
          mouse.bindings[operation.sourceIndex ?? -1]!,
          pointerCandidate,
          operation.context,
        ));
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
        <h3>場所別の開始割当</h3>
        <label className="mouse-binding-context-field">
          <span>場所</span>
          <select
            aria-label="割当の場所"
            value={context}
            onChange={(event) =>
              setContext(event.currentTarget.value as PointerContext)
            }
          >
            {CONTEXTS.map(({ value, label }) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {context === 'active-gesture' && (
          <p className="mouse-setting-description">
            操作中に別のボタンを押したときの取消の割当です。
          </p>
        )}
        <div
          className="mouse-binding-list"
          ref={pointerList}
          tabIndex={-1}
          aria-label={`${contextLabel(context)}の開始割当`}
        >
          {pointerGroups.length ? (
            pointerGroups.map(({ key, action, entries }) => (
              <section
                className="mouse-binding-row"
                key={key}
                data-action={key}
              >
                <strong>{pointerActionLabel(action)}</strong>
                <div
                  className="mouse-binding-bindings"
                  aria-label={`${pointerActionLabel(action)}の入力`}
                >
                  {entries.map(({ binding, sourceIndex }) =>
                    sourceIndex === null ? null : (
                      <div className="mouse-binding-binding" key={sourceIndex}>
                        <span>{pointerInputLabel(binding)}</span>
                        <button
                          type="button"
                          disabled={operation !== null}
                          aria-label={`${pointerRowLabel(binding)}を置換`}
                          onClick={() =>
                            openCandidate(
                              'pointer',
                              'replace',
                              sourceIndex,
                              context,
                              null,
                              binding.action.kind === 'zoom'
                                ? { kind: 'zoom', axis: binding.action.axis }
                                : binding.action,
                            )
                          }
                        >
                          置換
                        </button>
                        <button
                          type="button"
                          disabled={operation !== null}
                          aria-label={`${pointerRowLabel(binding)}を削除`}
                          onClick={() => deletePointer(sourceIndex)}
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
                    aria-label={`${pointerActionLabel(action)}の入力を追加`}
                    onClick={() =>
                      openCandidate(
                        'pointer',
                        'add',
                        null,
                        context,
                        null,
                        action,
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
            aria-label={`${contextLabel(context)}に操作を追加`}
            onClick={() => openCandidate('pointer', 'add', null, context, null)}
          >
            操作を追加
          </button>
          <button
            type="button"
            disabled={
              operation !== null ||
              JSON.stringify(
                normalizePointerBindings(
                  contextRows.map(({ binding }) =>
                    pointerBindingAtContext(binding, context),
                  ),
                ),
              ) ===
                JSON.stringify(
                  normalizePointerBindings(
                    defaultContextRows.map(({ binding }) =>
                      pointerBindingAtContext(binding, context),
                    ),
                  ),
                )
            }
            aria-label={`${contextLabel(context)}の割当を既定に戻す`}
            onClick={() =>
              onIntent({
                type: 'update-mouse',
                patch: {
                  bindings: [
                    ...mouse.bindings.flatMap((binding) => {
                      const updated = withoutPointerContext(binding, context);
                      return updated ? [updated] : [];
                    }),
                    ...defaultMouse.bindings
                      .filter((binding) => binding.contexts.includes(context))
                      .map((binding) =>
                        pointerBindingAtContext(binding, context),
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
            {operation.target === 'pointer' && operation.context && (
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
                      {actionChoices.map(({ key, label }) => (
                        <option value={key} key={key}>
                          {label}
                        </option>
                      ))}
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
                        </div>
                      )}
                    <div className="mouse-binding-candidate-row">
                      {operation.mode === 'replace' && (
                        <span aria-hidden="true">→</span>
                      )}
                      <p role="status">
                        {pointerCandidate
                          ? pointerInputLabel(pointerCandidate)
                          : '入力を選んでください'}
                      </p>
                    </div>
                    {operation.context !== 'active-gesture' ? (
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
                    {triggerKind !== 'wheel' ||
                    operation.context === 'active-gesture' ? (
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
                  </>
                )}
                {pointerCandidate &&
                  pointerInspection &&
                  pointerConflictRows.length > 0 &&
                  renderPointerConflicts(
                    candidateEntries,
                    pointerConflictRows.map((conflict) => ({
                      conflict,
                      indices: conflict.bindings.filter(
                        (index) => index !== candidateIndex,
                      ),
                    })),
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
                    {operation.mode === 'add' ? '追加' : '置換'}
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
                pointerDeleteState,
                pointerDeleteConflicts.map(({ conflict, indices }) => ({
                  conflict,
                  indices,
                })),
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
    </div>
  );
}
