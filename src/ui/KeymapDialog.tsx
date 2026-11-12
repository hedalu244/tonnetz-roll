import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { KeyChord, Keymap, ShortcutCommand } from '../application/config';
import { normalizeKeyChord, sameKeyChord } from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { SHORTCUT_COMMANDS } from './shortcutCommands';
import { displayBindingKey } from './keyLabel';

type Props = Readonly<{
  open: boolean;
  keymap: Keymap;
  defaultKeymap: Keymap;
  gestureActive: boolean;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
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
  | Assignment
  | Readonly<{ type: 'restore-one'; pending: Pending }>
  | Readonly<{ type: 'restore-all' }>;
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
const mayRestoreChildFocus = (parent: HTMLDialogElement | null) =>
  Array.from(
    document.querySelectorAll<HTMLDialogElement>('dialog:modal'),
  ).every((element) => element === parent);

export function KeymapDialog({
  open,
  keymap,
  defaultKeymap,
  gestureActive,
  onIntent,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const inputDialog = useRef<HTMLDialogElement>(null);
  const restoreDialog = useRef<HTMLDialogElement>(null);
  const restoreAllDialog = useRef<HTMLDialogElement>(null);
  const restoreAllCancel = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const capture = useRef<HTMLDivElement>(null);
  const consumed = useRef(new Set<string>());
  const startCode = useRef<string | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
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
  const restoringAll = operation?.type === 'restore-all';
  const childOpener = useRef<HTMLElement | null>(null);
  const inputScrollTop = useRef<number | null>(null);
  const inputReturn = useRef<Readonly<{
    command: ShortcutCommand;
    index: number | null;
  }> | null>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !gestureActive && !element.open) {
      opener.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      element.showModal();
    } else if ((!open || gestureActive) && element.open) element.close();
  }, [open, gestureActive]);

  useEffect(() => {
    const element = inputDialog.current;
    if (!element) return;
    if (target && !element.open) {
      element.showModal();
      capture.current?.focus();
    } else if (!target && element.open) {
      element.close();
      requestAnimationFrame(() => {
        if (!mayRestoreChildFocus(dialog.current)) return;
        if (childOpener.current?.isConnected) {
          childOpener.current.focus();
          const list =
            dialog.current?.querySelector<HTMLElement>('.keymap-list');
          if (list && inputScrollTop.current !== null)
            list.scrollTop = inputScrollTop.current;
          inputScrollTop.current = null;
          return;
        }
        const origin = inputReturn.current;
        if (!origin) return;
        const row = dialog.current?.querySelector<HTMLElement>(
          `[data-command="${origin.command}"]`,
        );
        const bindings = row?.querySelectorAll<HTMLButtonElement>(
          '.keymap-binding button:first-of-type',
        );
        const binding = origin.index === null ? null : bindings?.[origin.index];
        (
          binding ??
          row?.querySelector<HTMLButtonElement>('.keymap-actions button')
        )?.focus();
        const list = dialog.current?.querySelector<HTMLElement>('.keymap-list');
        if (list && inputScrollTop.current !== null)
          list.scrollTop = inputScrollTop.current;
        inputScrollTop.current = null;
      });
    }
  }, [target]);
  useEffect(() => {
    const element = inputDialog.current;
    if (!target || !element) return;
    const down = (event: KeyboardEvent) => {
      if (phase !== 'collect') {
        if ((phase === 'wait-start' || phase === 'paused') && event.code) {
          event.preventDefault();
          event.stopPropagation();
          consumed.current.add(event.code);
        }
        return;
      }
      if (event.repeat) {
        event.preventDefault();
        event.stopPropagation();
        if (event.code) consumed.current.add(event.code);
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
      if (event.code) consumed.current.add(event.code);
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
  }, [target, mode, replaceIndex, phase, operation]);
  useEffect(() => {
    const element = restoreDialog.current;
    if (!element) return;
    if (restoreConflict && !element.open) {
      element.showModal();
    } else if (!restoreConflict && element.open) {
      element.close();
      requestAnimationFrame(() => {
        if (!mayRestoreChildFocus(dialog.current)) return;
        if (childOpener.current?.isConnected) childOpener.current.focus();
      });
    }
  }, [restoreConflict]);

  useEffect(() => {
    const element = restoreAllDialog.current;
    if (!element) return;
    if (restoringAll && !element.open) {
      element.showModal();
      restoreAllCancel.current?.focus();
    } else if (!restoringAll && element.open) {
      element.close();
      requestAnimationFrame(() => {
        if (
          mayRestoreChildFocus(dialog.current) &&
          childOpener.current?.isConnected
        )
          childOpener.current.focus();
      });
    }
  }, [restoringAll]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code && consumed.current.has(event.code)) {
        if (!event.repeat) {
          consumed.current.delete(event.code);
        } else {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
    };
    const up = (event: KeyboardEvent) => {
      if (!event.code) return;
      if (consumed.current.has(event.code)) {
        event.preventDefault();
        event.stopPropagation();
        consumed.current.delete(event.code);
      }
      if (startCode.current === event.code) {
        startCode.current = null;
        if (phase === 'wait-start') setPhase('collect');
      }
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
    };
  }, [phase]);

  const clearCapture = () => {
    startCode.current = null;
    setOperation(null);
    setPhase('idle');
  };
  const close = () => {
    clearCapture();
    onClose();
  };
  const setCapture = (
    command: ShortcutCommand,
    nextMode: 'add' | 'replace',
    index: number | null = null,
    activationCode: string | null = null,
  ) => {
    inputScrollTop.current ??=
      dialog.current?.querySelector<HTMLElement>('.keymap-list')?.scrollTop ??
      null;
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
    if (activationCode) consumed.current.add(activationCode);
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
  }, [open, target, phase, mode, replaceIndex]);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const closeFocus = () => {
      close();
      requestAnimationFrame(() => opener.current?.focus());
    };
    element.addEventListener('close', closeFocus);
    return () => element.removeEventListener('close', closeFocus);
  });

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
    <dialog
      ref={dialog}
      className="keymap-dialog"
      aria-labelledby="keymap-dialog-title"
      onPointerDownCapture={(event) => {
        if (!(event.target instanceof Element)) return;
        if (!event.target.closest('.keymap-list')) return;
        inputScrollTop.current =
          dialog.current?.querySelector<HTMLElement>('.keymap-list')
            ?.scrollTop ?? null;
      }}
      onCancel={(event) => {
        if (phase === 'collect' || phase === 'paused') event.preventDefault();
      }}
      onClick={(event) => {
        if (
          event.target === dialog.current &&
          (phase === 'collect' || phase === 'paused')
        )
          event.preventDefault();
      }}
    >
      <header className="keymap-header">
        <h2 id="keymap-dialog-title">キーマップ設定</h2>
      </header>
      <div className="keymap-list">
        {commands.map((command) => (
          <section className="keymap-row" key={command} data-command={command}>
            <strong>{SHORTCUT_COMMANDS[command].label}</strong>
            <div className="keymap-bindings">
              {keymap[command].length ? (
                keymap[command].map((chord, index) => (
                  <div
                    className="keymap-binding"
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
                <span>割り当てなし</span>
              )}
            </div>
            <div className="keymap-actions">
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
      <dialog
        ref={inputDialog}
        className="keymap-child-dialog keymap-capture"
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
              <div className="keymap-original">
                <kbd>
                  {operation.original ? keyLabel(operation.original) : ''}
                </kbd>
              </div>
            )}
            <div
              className={
                mode === 'replace' ? 'keymap-candidate-row' : undefined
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
                <p className="keymap-conflict-message" role="status">
                  {keyLabel(candidate.chord)} は次の割り当てと競合します:{' '}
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
            <footer className="keymap-child-actions">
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
        className="keymap-child-dialog keymap-capture"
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
            <p className="keymap-conflict-message">
              {restoreConflict.chords.map(keyLabel).join('、')}{' '}
              は次の割り当てと競合します:{' '}
              {restoreConflict.conflicts
                .map((command) => SHORTCUT_COMMANDS[command].label)
                .join('、')}
              。確定すると競合キーだけを解除して既定キーを適用します。
            </p>
            <footer className="keymap-child-actions">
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
      <dialog
        ref={restoreAllDialog}
        className="keymap-child-dialog keymap-restore-all"
        aria-labelledby="keymap-restore-all-title"
        onCancel={(event) => {
          event.preventDefault();
          setOperation(null);
        }}
        onClick={(event) => {
          if (event.target === restoreAllDialog.current) event.preventDefault();
        }}
      >
        {restoringAll && (
          <>
            <h2 id="keymap-restore-all-title">
              すべてのキー割り当てを既定に戻しますか？
            </h2>
            <p>カスタム割り当ては失われます。</p>
            <footer className="keymap-child-actions">
              <button
                type="button"
                onClick={() => {
                  onIntent({ type: 'update-keymap', patch: defaultKeymap });
                  setOperation(null);
                }}
              >
                すべて既定に戻す
              </button>
              <button
                ref={restoreAllCancel}
                type="button"
                onClick={() => setOperation(null)}
              >
                キャンセル
              </button>
            </footer>
          </>
        )}
      </dialog>
      <footer className="keymap-footer">
        <button
          type="button"
          disabled={target !== null || restoreConflict !== null}
          onClick={() => {
            childOpener.current =
              document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null;
            setOperation({ type: 'restore-all' });
          }}
        >
          すべて既定に戻す
        </button>
        <button
          type="button"
          onKeyDown={(event) => {
            if (phase === 'collect' || phase === 'paused') {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          onClick={(event) => {
            if (
              event.detail === 0 &&
              (phase === 'collect' || phase === 'paused')
            )
              return;
            dialog.current?.close();
          }}
        >
          閉じる
        </button>
      </footer>
    </dialog>
  );
}
