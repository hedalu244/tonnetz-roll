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
type PointerWheelIntent = Extract<EditorIntent, { type: 'pointer-wheel' }>;

export type EditorIntentInput =
  | Exclude<
      EditorIntent,
      | PointerDownIntent
      | PointerMoveIntent
      | PointerUpIntent
      | PointerWheelIntent
      | Extract<EditorIntent, { type: 'pointer-click-count' }>
    >
  | (Omit<PointerDownIntent, 'button' | 'buttons' | 'modifiers'> & {
      button?: PointerButton;
      buttons?: number;
      modifiers?: Partial<PointerModifiers>;
    })
  | (Omit<PointerMoveIntent, 'buttons' | 'modifiers'> & {
      buttons?: number;
      modifiers?: Partial<PointerModifiers>;
    })
  | (Omit<PointerUpIntent, 'buttons' | 'modifiers'> & {
      buttons?: number;
      modifiers?: Partial<PointerModifiers>;
    })
  | (Omit<
      Extract<EditorIntent, { type: 'pointer-click-count' }>,
      'modifiers'
    > & {
      modifiers?: Partial<PointerModifiers>;
    })
  | (Omit<PointerWheelIntent, 'modifiers'> & {
      modifiers?: Partial<PointerModifiers>;
    });

const NO_MODIFIERS: PointerModifiers = Object.freeze({
  ctrl: false,
  shift: false,
  alt: false,
  meta: false,
});
const buttonsByEditor = new WeakMap<EditorController, Map<number, number>>();

const buttonMask: Readonly<Record<PointerButton, number>> = Object.freeze({
  left: 1,
  right: 2,
  middle: 4,
});

function buttonsFor(editor: EditorController): Map<number, number> {
  const existing = buttonsByEditor.get(editor);
  if (existing !== undefined) return existing;
  const buttons = new Map<number, number>();
  buttonsByEditor.set(editor, buttons);
  return buttons;
}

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
    const button = intent.button ?? 'left';
    const buttons = intent.buttons ?? buttonMask[button];
    buttonsFor(editor).set(intent.pointerId, buttons);
    editor.dispatch(
      deepFreeze({
        ...intent,
        button,
        buttons,
        modifiers: modifiers(intent.modifiers),
      }),
    );
    return;
  }
  if (intent.type === 'pointer-move') {
    const buttons =
      intent.buttons ?? buttonsFor(editor).get(intent.pointerId) ?? 0;
    buttonsFor(editor).set(intent.pointerId, buttons);
    editor.dispatch(
      deepFreeze({
        ...intent,
        buttons,
        modifiers: modifiers(intent.modifiers),
      }),
    );
    return;
  }
  if (intent.type === 'pointer-up') {
    const buttons = intent.buttons ?? 0;
    if (buttons === 0) buttonsFor(editor).delete(intent.pointerId);
    else buttonsFor(editor).set(intent.pointerId, buttons);
    editor.dispatch(
      deepFreeze({
        ...intent,
        buttons,
        modifiers: modifiers(intent.modifiers),
      }),
    );
    return;
  }
  if (
    intent.type === 'pointer-wheel' ||
    intent.type === 'pointer-click-count'
  ) {
    editor.dispatch(
      deepFreeze({ ...intent, modifiers: modifiers(intent.modifiers) }),
    );
    return;
  }
  editor.dispatch(deepFreeze(intent));
}
