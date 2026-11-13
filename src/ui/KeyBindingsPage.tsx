import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import type { KeyChord, Keymap, ShortcutCommand } from '../application/config';
import { normalizeKeyChord, sameKeyChord } from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { RestoreConfirmDialog } from './RestoreConfirmDialog';
import { mayRestoreChildFocus } from './dialogFocus';
import { SHORTCUT_COMMANDS } from './shortcutCommands';
import { keyComboLabel } from './keyLabel';

type Props = Readonly<{
  keymap: Keymap;
  defaultKeymap: Keymap;
  scrollContainer: RefObject<HTMLElement | null>;
  consumeUntilKeyup: (code: string) => void;
  onIntent: (intent: EditorIntent) => void;
}>;
type AddAssignment = Readonly<{
  type: 'add';
  command: ShortcutCommand;
  chord: KeyChord | null;
  phase: CapturePhase;
}>;
type ReplaceAssignment = Readonly<{
  type: 'replace';
  command: ShortcutCommand;
  chord: KeyChord | null;
  index: number;
  original: KeyChord;
  phase: CapturePhase;
}>;
type Assignment = AddAssignment | ReplaceAssignment;
type CaptureRequest =
  Readonly<{ type: 'add' }> | Readonly<{ type: 'replace'; index: number }>;
type CapturedAssignment =
  | (AddAssignment & Readonly<{ chord: KeyChord }>)
  | (ReplaceAssignment & Readonly<{ chord: KeyChord }>);
type Patch = { -readonly [K in keyof Keymap]?: Keymap[K] };
type RestoreOne = Readonly<{
  type: 'restore-one';
  command: ShortcutCommand;
  desired: readonly KeyChord[];
  conflicts: readonly ShortcutCommand[];
  chords: readonly KeyChord[];
}>;
type CapturePhase = 'wait-start' | 'collect' | 'paused';
type Operation =
  Assignment | RestoreOne | Readonly<{ type: 'restore-all' }> | null;
type InputReturn =
  | Readonly<{ type: 'add'; command: ShortcutCommand }>
  | Readonly<{ type: 'replace'; command: ShortcutCommand; index: number }>;
const commands = Object.keys(SHORTCUT_COMMANDS) as ShortcutCommand[];
const keyLabel = (chord: KeyChord) => keyComboLabel(chord, chord.key);
const isAssignment = (operation: Operation): operation is Assignment =>
  operation?.type === 'add' || operation?.type === 'replace';
const hasCandidate = (operation: Operation): operation is CapturedAssignment =>
  isAssignment(operation) && operation.chord !== null;
export function KeyBindingsPage({
  keymap,
  defaultKeymap,
  scrollContainer,
  consumeUntilKeyup,
  onIntent,
}: Props) {
  const page = useRef<HTMLDivElement>(null);
  const inputDialog = useRef<HTMLDialogElement>(null);
  const restoreDialog = useRef<HTMLDialogElement>(null);
  const capture = useRef<HTMLDivElement>(null);
  const startCode = useRef<string | null>(null);
  const [operation, setOperation] = useState<Operation>(null);
  const childOpener = useRef<HTMLElement | null>(null);
  const restoreAllButton = useRef<HTMLButtonElement>(null);
  const inputScrollTop = useRef<number | null>(null);
  const inputReturn = useRef<InputReturn | null>(null);

  useEffect(() => {
    const element = inputDialog.current;
    if (!element) return;
    if (isAssignment(operation) && !element.open) {
      element.showModal();
      capture.current?.focus();
    } else if (!isAssignment(operation) && element.open) {
      element.close();
      requestAnimationFrame(() => {
        if (!mayRestoreChildFocus(page.current?.closest('dialog') ?? null))
          return;
        if (childOpener.current?.isConnected) {
          childOpener.current.focus();
          const list = scrollContainer.current;
          if (list && inputScrollTop.current !== null)
            list.scrollTop = inputScrollTop.current;
          inputScrollTop.current = null;
          return;
        }
        const origin = inputReturn.current;
        if (!origin) return;
        const row = page.current?.querySelector<HTMLElement>(
          `[data-command="${origin.command}"]`,
        );
        const bindings =
          origin.type === 'replace'
            ? row?.querySelectorAll<HTMLButtonElement>(
                '.key-binding-chord button:first-of-type',
              )
            : null;
        const binding =
          origin.type === 'replace' ? bindings?.[origin.index] : null;
        (
          binding ??
          row?.querySelector<HTMLButtonElement>('.key-binding-actions button')
        )?.focus();
        const list = scrollContainer.current;
        if (list && inputScrollTop.current !== null)
          list.scrollTop = inputScrollTop.current;
        inputScrollTop.current = null;
      });
    }
  }, [operation, scrollContainer]);
  useEffect(() => {
    const element = inputDialog.current;
    if (!isAssignment(operation) || !element) return;
    const down = (event: KeyboardEvent) => {
      if (operation.phase !== 'collect') {
        if (
          (operation.phase === 'wait-start' || operation.phase === 'paused') &&
          event.code
        ) {
          event.preventDefault();
          event.stopPropagation();
          consumeUntilKeyup(event.code);
        }
        return;
      }
      if (event.repeat) {
        event.preventDefault();
        event.stopPropagation();
        if (event.code) consumeUntilKeyup(event.code);
        return;
      }
      if (!eligible(event)) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.code) consumeUntilKeyup(event.code);
      setOperation({
        ...operation,
        chord: {
          key: event.key,
          ctrl: event.ctrlKey,
          shift: event.shiftKey,
          alt: event.altKey,
          meta: event.metaKey,
        },
      });
    };
    element.addEventListener('keydown', down, true);
    return () => element.removeEventListener('keydown', down, true);
  }, [operation, consumeUntilKeyup]);
  useEffect(() => {
    const element = restoreDialog.current;
    if (!element) return;
    if (operation?.type === 'restore-one' && !element.open) {
      element.showModal();
    } else if (operation?.type !== 'restore-one' && element.open) {
      element.close();
      requestAnimationFrame(() => {
        if (!mayRestoreChildFocus(page.current?.closest('dialog') ?? null))
          return;
        if (childOpener.current?.isConnected) childOpener.current.focus();
      });
    }
  }, [operation]);

  useEffect(() => {
    if (!isAssignment(operation)) return;
    const up = (event: KeyboardEvent) => {
      if (!event.code) return;
      if (startCode.current === event.code) {
        startCode.current = null;
        if (operation.phase === 'wait-start')
          setOperation((current) =>
            isAssignment(current) ? { ...current, phase: 'collect' } : current,
          );
      }
    };
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keyup', up, true);
    };
  }, [operation]);

  const clearCapture = () => {
    startCode.current = null;
    setOperation(null);
  };
  const setCapture = (
    command: ShortcutCommand,
    assignment: CaptureRequest,
    activationCode: string | null = null,
  ) => {
    const original =
      assignment.type === 'replace'
        ? keymap[command][assignment.index]
        : undefined;
    if (assignment.type === 'replace' && !original) return;
    inputScrollTop.current ??= scrollContainer.current?.scrollTop ?? null;
    inputReturn.current =
      assignment.type === 'add'
        ? { type: 'add', command }
        : { type: 'replace', command, index: assignment.index };
    childOpener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (assignment.type === 'add')
      setOperation({
        type: 'add',
        command,
        chord: null,
        phase: activationCode ? 'wait-start' : 'collect',
      });
    else if (original)
      setOperation({
        type: 'replace',
        command,
        chord: null,
        index: assignment.index,
        original,
        phase: activationCode ? 'wait-start' : 'collect',
      });
    startCode.current = activationCode;
    if (activationCode) consumeUntilKeyup(activationCode);
  };
  const startCaptureFromKeyboard = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    command: ShortcutCommand,
    assignment: CaptureRequest,
  ) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    setCapture(command, assignment, event.nativeEvent.code || null);
  };
  const eligible = (event: KeyboardEvent) => {
    const normalized = normalizeKeyChord({
      key: event.key,
      ctrl: event.ctrlKey,
      shift: event.shiftKey,
      alt: event.altKey,
      meta: event.metaKey,
    });
    return (
      !event.isComposing && !event.getModifierState('AltGraph') && normalized.ok
    );
  };
  useEffect(() => {
    const blur = () => {
      if (
        isAssignment(operation) &&
        (operation.phase === 'collect' || operation.phase === 'wait-start')
      )
        setOperation((current) =>
          isAssignment(current) ? { ...current, phase: 'paused' } : current,
        );
    };
    const focus = () => {
      if (
        isAssignment(operation) &&
        operation.phase === 'paused' &&
        inputDialog.current?.open
      ) {
        startCode.current = null;
        setOperation((current) =>
          isAssignment(current) ? { ...current, phase: 'collect' } : current,
        );
        capture.current?.focus();
      }
    };
    window.addEventListener('blur', blur);
    window.addEventListener('focus', focus);
    return () => {
      window.removeEventListener('blur', blur);
      window.removeEventListener('focus', focus);
    };
  }, [operation]);
  const makePatch = (command: ShortcutCommand, keys: readonly KeyChord[]) =>
    onIntent({ type: 'update-keymap', patch: { [command]: keys } });
  const ownersOf = (chords: readonly KeyChord[], except: ShortcutCommand) =>
    commands.filter(
      (name) =>
        name !== except &&
        keymap[name].some((entry) =>
          chords.some((chord) => sameKeyChord(entry, chord)),
        ),
    );
  const applyCandidate = () => {
    if (!hasCandidate(operation)) return;
    const chord = operation.chord;
    const current = [...keymap[operation.command]];
    if (
      operation.type === 'add' &&
      current.some((entry) => sameKeyChord(entry, chord))
    ) {
      clearCapture();
      return;
    }
    if (operation.type === 'replace') {
      const selected = current[operation.index];
      if (selected && sameKeyChord(selected, chord)) {
        clearCapture();
        return;
      }
      current.splice(operation.index, 1, chord);
      const unique: KeyChord[] = [];
      for (const chord of current)
        if (!unique.some((existing) => sameKeyChord(existing, chord)))
          unique.push(chord);
      const returnIndex = unique.findIndex((existing) =>
        sameKeyChord(existing, chord),
      );
      inputReturn.current = {
        type: 'replace',
        command: operation.command,
        index: returnIndex,
      };
    } else current.push(chord);
    const patch: Patch = { [operation.command]: current };
    const owners = ownersOf([chord], operation.command);
    if (owners.length) {
      for (const owner of owners) {
        patch[owner] = keymap[owner].filter(
          (entry) => !sameKeyChord(entry, chord),
        );
      }
    }
    onIntent({ type: 'update-keymap', patch });
    clearCapture();
  };
  const restoreOne = (command: ShortcutCommand) => {
    childOpener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const desired = defaultKeymap[command];
    const owners = ownersOf(desired, command);
    if (owners.length) {
      const chords = desired.filter((chord) =>
        owners.some((owner) =>
          keymap[owner].some((entry) => sameKeyChord(entry, chord)),
        ),
      );
      setOperation({
        type: 'restore-one',
        command,
        desired,
        conflicts: owners,
        chords,
      });
      return;
    }
    makePatch(command, desired);
  };
  const resolveConflict = () => {
    if (operation?.type !== 'restore-one') return;
    const patch: Patch = { [operation.command]: operation.desired };
    for (const owner of operation.conflicts) {
      patch[owner] = keymap[owner].filter(
        (entry) =>
          !operation.chords.some((chord) => sameKeyChord(entry, chord)),
      );
    }
    onIntent({ type: 'update-keymap', patch });
    setOperation(null);
  };

  return (
    <div
      ref={page}
      className="key-bindings-page"
      onPointerDownCapture={(event) => {
        if (!(event.target instanceof Element)) return;
        if (!event.target.closest('.key-binding-list')) return;
        inputScrollTop.current = scrollContainer.current?.scrollTop ?? null;
      }}
    >
      <div className="key-binding-list">
        {commands.map((command) => (
          <section
            className="key-binding-row"
            key={command}
            data-command={command}
          >
            <strong>{SHORTCUT_COMMANDS[command].label}</strong>
            <div className="key-binding-chords">
              {keymap[command].length ? (
                keymap[command].map((chord, index) => (
                  <div
                    className="key-binding-chord"
                    key={`${keyLabel(chord)}-${index}`}
                  >
                    <kbd>{keyLabel(chord)}</kbd>
                    <button
                      type="button"
                      disabled={
                        isAssignment(operation) ||
                        operation?.type === 'restore-one'
                      }
                      onKeyDown={(event) =>
                        startCaptureFromKeyboard(event, command, {
                          type: 'replace',
                          index,
                        })
                      }
                      aria-label={`${SHORTCUT_COMMANDS[command].label}の${keyLabel(chord)}を置換`}
                      onClick={() =>
                        setCapture(command, { type: 'replace', index })
                      }
                    >
                      置換
                    </button>
                    <button
                      type="button"
                      disabled={
                        isAssignment(operation) ||
                        operation?.type === 'restore-one'
                      }
                      aria-label={`${SHORTCUT_COMMANDS[command].label}の${keyLabel(chord)}を削除`}
                      onClick={() =>
                        makePatch(
                          command,
                          keymap[command].filter((_, i) => i !== index),
                        )
                      }
                    >
                      削除
                    </button>
                  </div>
                ))
              ) : (
                <span>割当なし</span>
              )}
            </div>
            <div className="key-binding-actions">
              <button
                type="button"
                disabled={
                  isAssignment(operation) || operation?.type === 'restore-one'
                }
                onKeyDown={(event) =>
                  startCaptureFromKeyboard(event, command, { type: 'add' })
                }
                onClick={() => setCapture(command, { type: 'add' })}
              >
                追加
              </button>
              <button
                type="button"
                disabled={
                  isAssignment(operation) || operation?.type === 'restore-one'
                }
                onClick={() => restoreOne(command)}
              >
                既定に戻す
              </button>
            </div>
          </section>
        ))}
      </div>
      <button
        ref={restoreAllButton}
        type="button"
        disabled={isAssignment(operation) || operation?.type === 'restore-one'}
        onClick={() => setOperation({ type: 'restore-all' })}
      >
        キー割当を既定に戻す
      </button>
      <dialog
        ref={inputDialog}
        className="operation-settings-child-dialog key-binding-capture"
        role="dialog"
        aria-modal="true"
        aria-label="キー入力"
        onCancel={(event) => event.preventDefault()}
        onClick={(event) => {
          if (event.target === inputDialog.current) event.preventDefault();
        }}
      >
        {isAssignment(operation) && (
          <>
            <h2>{SHORTCUT_COMMANDS[operation.command].label}</h2>
            {operation.type === 'replace' && (
              <div className="key-binding-capture-original">
                <kbd>{keyLabel(operation.original)}</kbd>
              </div>
            )}
            <div
              className={
                operation.type === 'replace'
                  ? 'key-binding-capture-candidate-row'
                  : undefined
              }
            >
              {operation.type === 'replace' && (
                <span aria-hidden="true">→</span>
              )}
              <div
                ref={capture}
                role="status"
                aria-label={`入力候補: ${operation.chord ? keyLabel(operation.chord) : 'キーを入力してください'}`}
                aria-live="polite"
                tabIndex={0}
              >
                {operation.chord ? (
                  <kbd>{keyLabel(operation.chord)}</kbd>
                ) : (
                  'キーを入力してください'
                )}
              </div>
            </div>
            {operation.phase === 'paused' && (
              <p role="status">キー入力を一時停止しています</p>
            )}
            {operation.phase === 'wait-start' && (
              <p role="status">開始キーを離してください</p>
            )}
            {hasCandidate(operation) &&
              operation.type === 'add' &&
              keymap[operation.command].some((entry) =>
                sameKeyChord(entry, operation.chord),
              ) && <p role="status">このキーはすでに割り当てられています。</p>}
            {hasCandidate(operation) &&
              ownersOf([operation.chord], operation.command).length > 0 && (
                <p
                  className="key-binding-capture-conflict-message"
                  role="status"
                >
                  {keyLabel(operation.chord)} は次の割当と競合します:{' '}
                  {ownersOf([operation.chord], operation.command)
                    .map(
                      (command) =>
                        `${keyLabel(operation.chord)}（${SHORTCUT_COMMANDS[command].label}）`,
                    )
                    .join('、')}
                  。{operation.type === 'add' ? '追加' : '置換'}
                  すると競合キーだけを解除して割り当てます。
                </p>
              )}
            <footer className="operation-settings-child-actions">
              <button
                type="button"
                disabled={!operation.chord}
                onClick={applyCandidate}
              >
                {operation.type === 'add' ? '追加' : '置換'}
              </button>
              <button type="button" onClick={clearCapture}>
                キャンセル
              </button>
            </footer>
          </>
        )}
      </dialog>
      <dialog
        ref={restoreDialog}
        className="operation-settings-child-dialog key-binding-capture"
        role="dialog"
        aria-modal="true"
        aria-label="既定キーの競合"
        onCancel={(event) => {
          event.preventDefault();
          setOperation(null);
        }}
      >
        {operation?.type === 'restore-one' && (
          <>
            <p className="key-binding-capture-conflict-message">
              {operation.chords.map(keyLabel).join('、')}{' '}
              は次の割当と競合します:{' '}
              {operation.conflicts
                .map((command) => SHORTCUT_COMMANDS[command].label)
                .join('、')}
              。確定すると競合キーだけを解除して既定キーを適用します。
            </p>
            <footer className="operation-settings-child-actions">
              <button type="button" onClick={resolveConflict}>
                確定
              </button>
              <button type="button" onClick={() => setOperation(null)}>
                キャンセル
              </button>
            </footer>
          </>
        )}
      </dialog>
      <RestoreConfirmDialog
        open={operation?.type === 'restore-all'}
        title="キー割当を既定に戻す"
        message="すべてのキー割当を既定に戻します。マウス割当・編集動作・視点操作は変わりません。"
        opener={restoreAllButton}
        onConfirm={() =>
          onIntent({ type: 'update-keymap', patch: defaultKeymap })
        }
        onClose={() => setOperation(null)}
      />
    </div>
  );
}
