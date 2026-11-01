import type {
  EditorController,
  EditorIntent,
  GestureModifiers,
  PointerButton,
} from '../../src/application/interaction';
import { deepFreeze } from './project';

type PointerDownIntent = Extract<EditorIntent, { type: 'pointer-down' }>;
type PointerMoveIntent = Extract<EditorIntent, { type: 'pointer-move' }>;
type PointerUpIntent = Extract<EditorIntent, { type: 'pointer-up' }>;

export type EditorIntentInput =
  | Exclude<
      EditorIntent,
      PointerDownIntent | PointerMoveIntent | PointerUpIntent
    >
  | (Omit<PointerDownIntent, 'button' | 'modifiers'> & {
      button?: PointerButton;
      modifiers?: GestureModifiers;
    })
  | (Omit<PointerMoveIntent, 'modifiers'> & {
      modifiers?: GestureModifiers;
    })
  | (Omit<PointerUpIntent, 'modifiers'> & {
      modifiers?: GestureModifiers;
    });

const NO_MODIFIERS: GestureModifiers = Object.freeze({
  ctrl: false,
  shift: false,
  alt: false,
});

export function dispatchEditorIntent(
  editor: EditorController,
  intent: EditorIntentInput,
): void {
  if (intent.type === 'pointer-down') {
    editor.dispatch(
      deepFreeze({
        ...intent,
        button: intent.button ?? 'left',
        modifiers: intent.modifiers ?? NO_MODIFIERS,
      }),
    );
    return;
  }
  if (intent.type === 'pointer-move' || intent.type === 'pointer-up') {
    editor.dispatch(
      deepFreeze({ ...intent, modifiers: intent.modifiers ?? NO_MODIFIERS }),
    );
    return;
  }
  editor.dispatch(deepFreeze(intent));
}
