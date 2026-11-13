import type {
  GestureModifierEffect,
  GestureModifierScope,
  ModifierKey,
  MousePreferences,
  PointerAction,
  PointerButton,
  PointerContext,
} from '../application/config';
import type { GestureEntry, PointerEntry } from './mouseBindingConflicts';
import type { PointerInputChoice } from './mouseBindingEditorOptions';

export type PointerCandidateTarget =
  | Readonly<{ kind: 'choose-operation'; selectedActionKey: string }>
  | Readonly<{ kind: 'add'; action: PointerAction }>
  | Readonly<{ kind: 'edit'; action: PointerAction; sourceIndex: number }>;

export type GestureCandidateTarget =
  | Readonly<{ kind: 'choose-effect'; selectedEffectKey: string }>
  | Readonly<{ kind: 'add'; effect: GestureModifierEffect }>
  | Readonly<{
      kind: 'edit';
      effect: GestureModifierEffect;
      sourceIndex: number;
    }>;

export type PointerBindingEditorInitial =
  | Readonly<{
      kind: 'candidate';
      target: PointerCandidateTarget;
      inputChoice: PointerInputChoice;
      button: PointerButton | null;
      modifiers: readonly ModifierKey[];
      exact: boolean;
      selectedContexts: readonly PointerContext[];
      selectedRemovals: ReadonlySet<number>;
      key?: string | undefined;
    }>
  | Readonly<{
      kind: 'cancel-candidate';
      target: PointerCandidateTarget;
      button: PointerButton | null;
      modifiers: readonly ModifierKey[];
      exact: boolean;
      selectedRemovals: ReadonlySet<number>;
      key?: string | undefined;
    }>;

export type GestureBindingEditorInitial = Readonly<{
  target: GestureCandidateTarget;
  modifiers: readonly ModifierKey[];
  selectedScopes: readonly GestureModifierScope[];
  key?: string | undefined;
}>;

export type PointerCandidateEditorInitial = Extract<
  PointerBindingEditorInitial,
  { kind: 'candidate' }
>;

export type CancelCandidateEditorInitial = Extract<
  PointerBindingEditorInitial,
  { kind: 'cancel-candidate' }
>;

export type MouseBindingPatch =
  | Pick<MousePreferences, 'bindings'>
  | Pick<MousePreferences, 'gestureModifiers'>;

export type MouseBindingFocus = Readonly<{
  kind: 'pointer' | 'press' | 'gesture';
  index: number;
  label: string;
}>;

export type MouseBindingEditorState =
  | Readonly<{ kind: 'closed' }>
  | Readonly<{
      kind: 'pointer-candidate';
      instance: number;
      initial: PointerCandidateEditorInitial;
    }>
  | Readonly<{
      kind: 'cancel-candidate';
      instance: number;
      initial: CancelCandidateEditorInitial;
    }>
  | Readonly<{
      kind: 'gesture-candidate';
      instance: number;
      initial: GestureBindingEditorInitial;
    }>
  | Readonly<{
      kind: 'delete-pointer';
      instance: number;
      remaining: readonly PointerEntry[];
    }>
  | Readonly<{
      kind: 'delete-gesture';
      instance: number;
      remaining: readonly GestureEntry[];
    }>
  | Readonly<{ kind: 'restore-pointer' }>
  | Readonly<{ kind: 'restore-gesture' }>;
