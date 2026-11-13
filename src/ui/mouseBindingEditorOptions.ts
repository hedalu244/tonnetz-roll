import type {
  GestureModifierEffect,
  ModifierKey,
  PointerAction,
  PointerBinding,
  PointerButton,
  PointerContext,
  PointerInputAxis,
  PointerTrigger,
  PointerTriggerAction,
  WheelSource,
} from '../application/config';
import {
  GESTURE_EFFECTS,
  POINTER_INPUT_AXES,
  POINTER_OPERATIONS,
  allowedGestureScopes,
  allowedPointerContexts,
  isButtonPointerInput,
} from '../application/config';
import {
  BUTTONS,
  TRIGGER_KINDS,
  WHEEL_SOURCE_CHOICES,
  gestureEffectLabel,
  pointerActionLabel,
} from './mouseBindingLabels';
import { actionKey, effectKey } from './mouseBindingRows';

export type PointerInputChoice =
  | Readonly<{ kind: 'click' | 'double-click' }>
  | Readonly<{
      kind: 'drag';
      inputAxis?: PointerInputAxis;
    }>
  | Readonly<{
      kind: 'wheel';
      source: WheelSource;
    }>
  | Readonly<{ kind: 'press' }>;

export type PointerInputOption = Readonly<{
  value: string;
  label: string;
  choice: PointerInputChoice;
}>;

export type ActionChoice = Readonly<{
  key: string;
  label: string;
  action: PointerAction;
}>;

export type EffectChoice = Readonly<{
  key: string;
  label: string;
  effect: GestureModifierEffect;
}>;

export function initialPointerInputChoice(
  original: PointerBinding | undefined,
  candidateContext: PointerContext | null,
): PointerInputChoice {
  if (
    original?.trigger.kind === 'press' ||
    candidateContext === 'active-gesture'
  )
    return { kind: 'press' };
  if (original?.trigger.kind === 'wheel')
    return { kind: 'wheel', source: original.trigger.source };
  if (
    original !== undefined &&
    isButtonPointerInput(original) &&
    original.action.kind === 'zoom'
  )
    return { kind: 'drag', inputAxis: original.action.inputAxis };
  if (original?.trigger.kind === 'double-click')
    return { kind: 'double-click' };
  if (original?.trigger.kind === 'drag') return { kind: 'drag' };
  return { kind: 'click' };
}

export const pointerInputChoiceValue = (choice: PointerInputChoice): string =>
  choice.kind === 'wheel'
    ? `wheel-${choice.source}`
    : choice.kind === 'drag' && choice.inputAxis
      ? `drag-${choice.inputAxis}`
      : choice.kind;

export const pointerTriggerActionFromChoice = (
  choice: PointerInputChoice,
  button: PointerButton | null,
  action: PointerAction,
): PointerTriggerAction | null => {
  if (choice.kind === 'wheel') {
    if (action.kind === 'pan' || action.kind === 'velocity-wheel')
      return { trigger: { kind: 'wheel', source: choice.source }, action };
    if (action.kind === 'zoom')
      return {
        trigger: { kind: 'wheel', source: choice.source },
        action: { kind: 'zoom', axis: action.axis },
      };
    return null;
  }
  if (choice.kind === 'press')
    return button === null || action.kind !== 'cancel'
      ? null
      : { trigger: { kind: 'press', button }, action: { kind: 'cancel' } };
  if (
    button === null ||
    action.kind === 'cancel' ||
    action.kind === 'velocity-wheel'
  )
    return null;
  if (action.kind === 'zoom')
    return choice.kind !== 'drag' || choice.inputAxis === undefined
      ? null
      : {
          trigger: { kind: 'drag', button },
          action: {
            kind: 'zoom',
            axis: action.axis,
            inputAxis: choice.inputAxis,
          },
        };
  return { trigger: { kind: choice.kind, button }, action };
};

export const pointerBindingFromForm = (
  contexts: readonly PointerContext[],
  choice: PointerInputChoice,
  button: PointerButton | null,
  action: PointerAction,
  modifiers: readonly ModifierKey[],
  key: string | undefined,
  exact: boolean,
): PointerBinding | null => {
  const triggerAction = pointerTriggerActionFromChoice(choice, button, action);
  if (triggerAction === null) return null;
  const fields = {
    contexts,
    modifiers,
    ...(key === undefined ? {} : { key }),
    ...(exact ? { exact: true } : {}),
  };
  return { ...fields, ...triggerAction };
};

export const triggerOptions = (context: PointerContext): PointerTrigger[] => {
  if (context === 'active-gesture')
    return BUTTONS.map(({ value: button }) => ({ kind: 'press', button }));
  const triggers: PointerTrigger[] = [];
  for (const { value: kind } of TRIGGER_KINDS) {
    if (kind === 'wheel') {
      for (const { value: source } of WHEEL_SOURCE_CHOICES)
        triggers.push({ kind, source });
    } else {
      for (const { value: button } of BUTTONS) triggers.push({ kind, button });
    }
  }
  return triggers;
};

export const pointerChoicesForTrigger = (
  action: PointerAction,
  trigger: PointerTrigger,
): readonly PointerInputChoice[] =>
  trigger.kind === 'wheel'
    ? [{ kind: 'wheel', source: trigger.source }]
    : trigger.kind === 'press'
      ? [{ kind: 'press' }]
      : trigger.kind === 'drag' && action.kind === 'zoom'
        ? POINTER_INPUT_AXES.map((inputAxis) => ({
            kind: 'drag',
            inputAxis,
          }))
        : [{ kind: trigger.kind }];

export const allowedContextsForTrigger = (
  action: PointerAction,
  trigger: PointerTrigger,
): readonly PointerContext[] =>
  pointerChoicesForTrigger(action, trigger).flatMap((choice) => {
    const button = trigger.kind === 'wheel' ? null : trigger.button;
    const triggerAction = pointerTriggerActionFromChoice(
      choice,
      button,
      action,
    );
    return triggerAction === null ? [] : allowedPointerContexts(triggerAction);
  });

export function pointerActionDefinitions(): ActionChoice[] {
  return POINTER_OPERATIONS.map((action) => ({
    key: actionKey(action),
    label: pointerActionLabel(action),
    action,
  }));
}

export function pointerActionChoices(context: PointerContext): ActionChoice[] {
  const triggers = triggerOptions(context);
  return pointerActionDefinitions().flatMap(({ key, action, label }) =>
    triggers.some((trigger) =>
      allowedContextsForTrigger(action, trigger).includes(context),
    )
      ? [{ key, label, action }]
      : [],
  );
}

export function gestureEffectChoices(): EffectChoice[] {
  return GESTURE_EFFECTS.flatMap((effect) =>
    allowedGestureScopes(effect).length
      ? [{ key: effectKey(effect), label: gestureEffectLabel(effect), effect }]
      : [],
  );
}
