import type {
  EditorController,
  EditorIntent,
  PointerButton,
} from '../../src/application/interaction';
import type { PointerModifiers } from '../../src/application/config';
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
      modifiers?: Partial<PointerModifiers>;
    })
  | (Omit<PointerMoveIntent, 'modifiers'> & {
      modifiers?: Partial<PointerModifiers>;
    })
  | (Omit<PointerUpIntent, 'modifiers'> & {
      modifiers?: Partial<PointerModifiers>;
    });

const NO_MODIFIERS: PointerModifiers = Object.freeze({
  ctrl: false,
  shift: false,
  alt: false,
  meta: false,
});

function modifiers(
  input: Partial<PointerModifiers> | undefined,
): PointerModifiers {
  return Object.freeze({ ...NO_MODIFIERS, ...input });
}

export function dispatchEditorIntent(
  editor: EditorController,
  intent: EditorIntentInput,
): void {
  if (intent.type === 'pointer-down') {
    editor.dispatch(
      deepFreeze({
        ...intent,
        button: intent.button ?? 'left',
        modifiers: modifiers(intent.modifiers),
      }),
    );
    return;
  }
  if (intent.type === 'pointer-move' || intent.type === 'pointer-up') {
    editor.dispatch(
      deepFreeze({ ...intent, modifiers: modifiers(intent.modifiers) }),
    );
    return;
  }
  editor.dispatch(deepFreeze(intent));
}
