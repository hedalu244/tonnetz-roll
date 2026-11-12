import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import type { KeyChord, Keymap, ShortcutCommand } from '../application/config';
import { normalizeKeyChord, sameKeyChord } from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { RestoreConfirmDialog } from './RestoreConfirmDialog';
import { mayRestoreChildFocus } from './dialogFocus';
import { SHORTCUT_COMMANDS } from './shortcutCommands';
import { displayBindingKey } from './keyLabel';

type Props = Readonly<{
  keymap: Keymap;
  defaultKeymap: Keymap;
  scrollContainer: RefObject<HTMLElement | null>;
  consumeUntilKeyup: (code: string) => void;
  onIntent: (intent: EditorIntent) => void;
}>;
type Assignment = Readonly<{
  type: 'assignment';
  command: ShortcutCommand;
  chord: KeyChord | null;
  mode: 'add' | 'replace';
  index: number | null;
  original: KeyChord | null;
}>;
type Patch = { -readonly [K in keyof Keymap]?: Keymap[K] };
type Pending = Readonly<{
  patch: Patch;
  conflicts: readonly ShortcutCommand[];
  chords: readonly KeyChord[];
}>;
type Operation =
  Assignment | Readonly<{ type: 'restore-one'; pending: Pending }>;
type CapturePhase = 'idle' | 'wait-start' | 'collect' | 'paused';
const commands = Object.keys(SHORTCUT_COMMANDS) as ShortcutCommand[];
const keyLabel = (chord: KeyChord) =>
  [
    chord.ctrl && 'Ctrl',
    chord.alt && 'Alt',
    chord.shift && 'Shift',
    chord.meta && 'Meta',
    displayBindingKey(chord.key),
  ]
    .filter(Boolean)
    .join('+');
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
  const [operation, setOperation] = useState<Operation | null>(null);
  const [restoreAllOpen, setRestoreAllOpen] = useState(false);
  const target = operation?.type === 'assignment' ? operation.command : null;
  const candidate =
    operation?.type === 'assignment' && operation.chord
      ? {
          command: operation.command,
          chord: operation.chord,
          mode: operation.mode,
          index: operation.index,
        }
      : null;
  const mode = operation?.type === 'assignment' ? operation.mode : 'add';
  const replaceIndex =
    operation?.type === 'assignment' ? operation.index : null;
  const [phase, setPhase] = useState<CapturePhase>('idle');
  const restoreConflict =
    operation?.type === 'restore-one' ? operation.pending : null;
  const childOpener = useRef<HTMLElement | null>(null);
  const restoreAllButton = useRef<HTMLButtonElement>(null);
  const inputScrollTop = useRef<number | null>(null);
  const inputReturn = useRef<Readonly<{
    command: ShortcutCommand;
    index: number | null;
  }> | null>(null);

  useEffect(() => {
    const element = inputDialog.current;
    if (!element) return;
    if (target && !element.open) {
      element.showModal();
      capture.current?.focus();
    } else if (!target && element.open) {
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
        const bindings = row?.querySelectorAll<HTMLButtonElement>(
          '.key-binding-chord button:first-of-type',
        );
        const binding = origin.index === null ? null : bindings?.[origin.index];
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
  }, [target, scrollContainer]);
  useEffect(() => {
    const element = inputDialog.current;
    if (!target || !element) return;
    const down = (event: KeyboardEvent) => {
      if (phase !== 'collect') {
        if ((phase === 'wait-start' || phase === 'paused') && event.code) {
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
        type: 'assignment',
        command: target,
        chord: {
          key: event.key,
          ctrl: event.ctrlKey,
          shift: event.shiftKey,
          alt: event.altKey,
          meta: event.metaKey,
        },
        mode,
        index: replaceIndex,
        original: operation?.type === 'assignment' ? operation.original : null,
      });
    };
    element.addEventListener('keydown', down, true);
    return () => element.removeEventListener('keydown', down, true);
  }, [target, mode, replaceIndex, phase, operation, consumeUntilKeyup]);
  useEffect(() => {
    const element = restoreDialog.current;
    if (!element) return;
    if (restoreConflict && !element.open) {
      element.showModal();
    } else if (!restoreConflict && element.open) {
      element.close();
      requestAnimationFrame(() => {
        if (!mayRestoreChildFocus(page.current?.closest('dialog') ?? null))
          return;
        if (childOpener.current?.isConnected) childOpener.current.focus();
      });
    }
  }, [restoreConflict]);

  useEffect(() => {
    if (!target) return;
    const up = (event: KeyboardEvent) => {
      if (!event.code) return;
      if (startCode.current === event.code) {
        startCode.current = null;
        if (phase === 'wait-start') setPhase('collect');
      }
    };
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keyup', up, true);
    };
  }, [target, phase]);

  const clearCapture = () => {
    startCode.current = null;
    setOperation(null);
    setPhase('idle');
  };
  const setCapture = (
    command: ShortcutCommand,
    nextMode: 'add' | 'replace',
    index: number | null = null,
    activationCode: string | null = null,
  ) => {
    inputScrollTop.current ??= scrollContainer.current?.scrollTop ?? null;
    inputReturn.current = { command, index };
    childOpener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const initial = index === null ? null : keymap[command][index];
    setOperation({
      type: 'assignment',
      command,
      chord: null,
      mode: nextMode,
      index,
      original: initial ?? null,
    });
    startCode.current = activationCode;
    if (activationCode) consumeUntilKeyup(activationCode);
    setPhase(activationCode ? 'wait-start' : 'collect');
  };
  const startCaptureFromKeyboard = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    command: ShortcutCommand,
    nextMode: 'add' | 'replace',
    index: number | null,
  ) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    setCapture(command, nextMode, index, event.nativeEvent.code || null);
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
      if (target !== null && (phase === 'collect' || phase === 'wait-start'))
        setPhase('paused');
    };
    const focus = () => {
      if (target !== null && phase === 'paused' && inputDialog.current?.open) {
        startCode.current = null;
        setPhase('collect');
        capture.current?.focus();
      }
    };
    window.addEventListener('blur', blur);
    window.addEventListener('focus', focus);
    return () => {
      window.removeEventListener('blur', blur);
      window.removeEventListener('focus', focus);
    };
  }, [target, phase, mode, replaceIndex]);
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
  const duplicateCandidate =
    candidate?.mode === 'add' &&
    keymap[candidate.command].some((entry) =>
      sameKeyChord(entry, candidate.chord),
    );
  const applyCandidate = () => {
    if (!candidate) return;
    const current = [...keymap[candidate.command]];
    if (duplicateCandidate) {
      clearCapture();
      return;
    }
    const selected =
      candidate.index === null ? undefined : current[candidate.index];
    if (
      candidate.mode === 'replace' &&
      candidate.index !== null &&
      selected !== undefined &&
      sameKeyChord(selected, candidate.chord)
    ) {
      clearCapture();
      return;
    }
    if (candidate.mode === 'replace' && candidate.index !== null)
      current.splice(candidate.index, 1, candidate.chord);
    else current.push(candidate.chord);
    if (candidate.mode === 'replace') {
      const unique: KeyChord[] = [];
      for (const chord of current)
        if (!unique.some((existing) => sameKeyChord(existing, chord)))
          unique.push(chord);
      const returnIndex = unique.findIndex((chord) =>
        sameKeyChord(chord, candidate.chord),
      );
      inputReturn.current = {
        command: candidate.command,
        index: returnIndex,
      };
    }
    const patch: Patch = { [candidate.command]: current };
    const owners = ownersOf([candidate.chord], candidate.command);
    if (owners.length) {
      for (const owner of owners) {
        patch[owner] = keymap[owner].filter(
          (entry) => !sameKeyChord(entry, candidate.chord),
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
      const pending = {
        patch: { [command]: desired } as Patch,
        conflicts: owners,
        chords,
      };
      setOperation({ type: 'restore-one', pending });
      return;
    }
    makePatch(command, desired);
  };
  const resolveConflict = () => {
    const operation = restoreConflict;
    if (!operation) return;
    const patch: Patch = { ...operation.patch };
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
                      disabled={target !== null || restoreConflict !== null}
                      onKeyDown={(event) =>
                        startCaptureFromKeyboard(
                          event,
                          command,
                          'replace',
                          index,
                        )
                      }
                      aria-label={`${SHORTCUT_COMMANDS[command].label}の${keyLabel(chord)}を置換`}
                      onClick={() => setCapture(command, 'replace', index)}
                    >
                      置換
                    </button>
                    <button
                      type="button"
                      disabled={target !== null || restoreConflict !== null}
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
                disabled={target !== null || restoreConflict !== null}
                onKeyDown={(event) =>
                  startCaptureFromKeyboard(event, command, 'add', null)
                }
                onClick={() => setCapture(command, 'add')}
              >
                追加
              </button>
              <button
                type="button"
                disabled={target !== null || restoreConflict !== null}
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
        disabled={target !== null || restoreConflict !== null}
        onClick={() => setRestoreAllOpen(true)}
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
        {target && (
          <>
            <h2>{SHORTCUT_COMMANDS[target].label}</h2>
            {mode === 'replace' && operation?.type === 'assignment' && (
              <div className="key-binding-capture-original">
                <kbd>
                  {operation.original ? keyLabel(operation.original) : ''}
                </kbd>
              </div>
            )}
            <div
              className={
                mode === 'replace'
                  ? 'key-binding-capture-candidate-row'
                  : undefined
              }
            >
              {mode === 'replace' && <span aria-hidden="true">→</span>}
              <div
                ref={capture}
                role="status"
                aria-label={`入力候補: ${candidate ? keyLabel(candidate.chord) : 'キーを入力してください'}`}
                aria-live="polite"
                tabIndex={0}
              >
                {candidate ? (
                  <kbd>{keyLabel(candidate.chord)}</kbd>
                ) : (
                  'キーを入力してください'
                )}
              </div>
            </div>
            {phase === 'paused' && (
              <p role="status">キー入力を一時停止しています</p>
            )}
            {phase === 'wait-start' && (
              <p role="status">開始キーを離してください</p>
            )}
            {candidate && duplicateCandidate && (
              <p role="status">このキーはすでに割り当てられています。</p>
            )}
            {candidate &&
              ownersOf([candidate.chord], candidate.command).length > 0 && (
                <p
                  className="key-binding-capture-conflict-message"
                  role="status"
                >
                  {keyLabel(candidate.chord)} は次の割当と競合します:{' '}
                  {ownersOf([candidate.chord], candidate.command)
                    .map(
                      (command) =>
                        `${keyLabel(candidate.chord)}（${SHORTCUT_COMMANDS[command].label}）`,
                    )
                    .join('、')}
                  。{mode === 'add' ? '追加' : '置換'}
                  すると競合キーだけを解除して割り当てます。
                </p>
              )}
            <footer className="operation-settings-child-actions">
              <button
                type="button"
                disabled={!candidate}
                onClick={applyCandidate}
              >
                {mode === 'add' ? '追加' : '置換'}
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
        {restoreConflict && (
          <>
            <p className="key-binding-capture-conflict-message">
              {restoreConflict.chords.map(keyLabel).join('、')}{' '}
              は次の割当と競合します:{' '}
              {restoreConflict.conflicts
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
        open={restoreAllOpen}
        title="キー割当を既定に戻す"
        message="すべてのキー割当を既定に戻します。マウス割当・編集動作・視点操作は変わりません。"
        opener={restoreAllButton}
        onConfirm={() =>
          onIntent({ type: 'update-keymap', patch: defaultKeymap })
        }
        onClose={() => setRestoreAllOpen(false)}
      />
    </div>
  );
}
