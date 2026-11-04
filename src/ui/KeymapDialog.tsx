import { useEffect, useRef, useState } from 'react';
import type { KeyChord, Keymap, ShortcutCommand } from '../application/config';
import { normalizeKeyChord, sameKeyChord } from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { SHORTCUT_COMMANDS } from './shortcutCommands';

type Props = Readonly<{
  open: boolean;
  keymap: Keymap;
  defaultKeymap: Keymap;
  gestureActive: boolean;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;
type Candidate = Readonly<{
  command: ShortcutCommand;
  chord: KeyChord;
  mode: 'add' | 'replace';
  index: number | null;
}>;
type Patch = { -readonly [K in keyof Keymap]?: Keymap[K] };
type Pending = Readonly<{
  patch: Patch;
  conflicts: readonly ShortcutCommand[];
  chords: readonly KeyChord[];
}>;
type CapturePhase = 'idle' | 'wait-start' | 'collect' | 'paused' | 'candidate';
const commands = Object.keys(SHORTCUT_COMMANDS) as ShortcutCommand[];
const keyLabel = (chord: KeyChord) =>
  [
    chord.ctrl && 'Ctrl',
    chord.alt && 'Alt',
    chord.shift && 'Shift',
    chord.meta && 'Meta',
    chord.key === ' ' ? 'Space' : chord.key,
  ]
    .filter(Boolean)
    .join('+');

export function KeymapDialog({
  open,
  keymap,
  defaultKeymap,
  gestureActive,
  onIntent,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const capture = useRef<HTMLButtonElement>(null);
  const consumed = useRef(new Set<string>());
  const startCode = useRef<string | null>(null);
  const pending = useRef<Pending | null>(null);
  const [target, setTarget] = useState<ShortcutCommand | null>(null);
  const [mode, setMode] = useState<'add' | 'replace'>('add');
  const [replaceIndex, setReplaceIndex] = useState<number | null>(null);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [conflict, setConflict] = useState<Pending | null>(null);
  const [phase, setPhase] = useState<CapturePhase>('idle');
  const [notice, setNotice] = useState('');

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
      if (!event.code || !consumed.current.has(event.code)) return;
      event.preventDefault();
      event.stopPropagation();
      consumed.current.delete(event.code);
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
    };
  }, []);

  const clearCapture = () => {
    setTarget(null);
    setCandidate(null);
    setPhase('idle');
    startCode.current = null;
  };
  const close = () => {
    clearCapture();
    setConflict(null);
    pending.current = null;
    onClose();
  };
  const setCapture = (
    command: ShortcutCommand,
    nextMode: 'add' | 'replace',
    index: number | null = null,
  ) => {
    setTarget(command);
    setMode(nextMode);
    setReplaceIndex(index);
    setCandidate(null);
    setConflict(null);
    setPhase('idle');
    setNotice('');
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
      if (!open || !dialog.current?.open || target === null || phase === 'idle')
        return;
      if (event.repeat) {
        if (phase === 'collect' || phase === 'wait-start') {
          event.preventDefault();
          event.stopPropagation();
          if (event.code) consumed.current.add(event.code);
        }
        return;
      }
      if (phase !== 'collect' || document.activeElement !== capture.current)
        return;
      if (!eligible(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.code) consumed.current.add(event.code);
      setCandidate({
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
      });
      setPhase('candidate');
    };
    const up = (event: KeyboardEvent) => {
      if (phase === 'wait-start' && startCode.current === event.code) {
        startCode.current = null;
        setPhase('collect');
        requestAnimationFrame(() => capture.current?.focus());
      }
    };
    const blur = () => {
      if (target !== null && phase === 'collect') setPhase('paused');
    };
    const focus = () => {
      if (target !== null && phase === 'paused') {
        setPhase('collect');
        requestAnimationFrame(() => capture.current?.focus());
      }
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    window.addEventListener('focus', focus);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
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
  const applyCandidate = () => {
    if (!candidate) return;
    const current = [...keymap[candidate.command]];
    if (
      candidate.mode === 'add' &&
      current.some((entry) => sameKeyChord(entry, candidate.chord))
    ) {
      setNotice('このキーはすでに割り当てられています。');
      setCandidate(null);
      setPhase('idle');
      startCode.current = null;
      return;
    }
    if (candidate.mode === 'replace' && candidate.index !== null)
      current.splice(candidate.index, 1, candidate.chord);
    else current.push(candidate.chord);
    const patch: Patch = { [candidate.command]: current };
    const owners = ownersOf([candidate.chord], candidate.command);
    if (owners.length) {
      const operation = { patch, conflicts: owners, chords: [candidate.chord] };
      pending.current = operation;
      setConflict(operation);
      clearCapture();
      return;
    }
    onIntent({ type: 'update-keymap', patch });
    pending.current = null;
    setConflict(null);
    clearCapture();
  };
  const restoreOne = (command: ShortcutCommand) => {
    const desired = defaultKeymap[command];
    const owners = ownersOf(desired, command);
    if (owners.length) {
      const chords = desired.filter((chord) =>
        owners.some((owner) =>
          keymap[owner].some((entry) => sameKeyChord(entry, chord)),
        ),
      );
      const operation = {
        patch: { [command]: desired } as Patch,
        conflicts: owners,
        chords,
      };
      pending.current = operation;
      setConflict(operation);
      return;
    }
    makePatch(command, desired);
  };
  const resolveConflict = () => {
    const operation = pending.current;
    if (!operation) return;
    const patch: Patch = { ...operation.patch };
    for (const owner of operation.conflicts) {
      patch[owner] = keymap[owner].filter(
        (entry) =>
          !operation.chords.some((chord) => sameKeyChord(entry, chord)),
      );
    }
    onIntent({ type: 'update-keymap', patch });
    pending.current = null;
    setConflict(null);
    clearCapture();
  };

  return (
    <dialog
      ref={dialog}
      className="keymap-dialog"
      aria-labelledby="keymap-dialog-title"
      onCancel={(event) => {
        if (phase === 'collect' || phase === 'wait-start' || phase === 'paused')
          event.preventDefault();
      }}
      onClick={(event) => {
        if (
          event.target === dialog.current &&
          (phase === 'collect' || phase === 'wait-start' || phase === 'paused')
        )
          event.preventDefault();
      }}
    >
      <header className="keymap-header">
        <h2 id="keymap-dialog-title">キーマップ設定</h2>
        <button
          type="button"
          aria-label="閉じる"
          onKeyDown={(event) => {
            if (
              phase === 'collect' ||
              phase === 'wait-start' ||
              phase === 'paused'
            ) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          onClick={(event) => {
            if (
              event.detail === 0 &&
              (phase === 'collect' ||
                phase === 'wait-start' ||
                phase === 'paused')
            )
              return;
            dialog.current?.close();
          }}
        >
          閉じる
        </button>
      </header>
      <div className="keymap-list">
        {commands.map((command) => (
          <section className="keymap-row" key={command} data-command={command}>
            <strong>{SHORTCUT_COMMANDS[command].label}</strong>
            <div className="keymap-bindings">
              {keymap[command].length ? (
                keymap[command].map((chord, index) => (
                  <span
                    className="keymap-binding"
                    key={`${keyLabel(chord)}-${index}`}
                  >
                    <kbd>{keyLabel(chord)}</kbd>
                    <button
                      type="button"
                      disabled={target !== null || conflict !== null}
                      aria-label={`${SHORTCUT_COMMANDS[command].label}の${keyLabel(chord)}を置換`}
                      onClick={() => setCapture(command, 'replace', index)}
                    >
                      置換
                    </button>
                    <button
                      type="button"
                      disabled={target !== null || conflict !== null}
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
                  </span>
                ))
              ) : (
                <span>割り当てなし</span>
              )}
            </div>
            <div className="keymap-actions">
              <button
                type="button"
                disabled={target !== null || conflict !== null}
                onClick={() => setCapture(command, 'add')}
              >
                追加
              </button>
              <button
                type="button"
                disabled={target !== null || conflict !== null}
                onClick={() => restoreOne(command)}
              >
                既定に戻す
              </button>
            </div>
          </section>
        ))}
      </div>
      {target && (
        <div className="keymap-capture">
          <p>
            {SHORTCUT_COMMANDS[target].label}:{' '}
            {phase === 'collect'
              ? 'キーを押してください'
              : phase === 'paused'
                ? 'キー取得を一時停止しています'
                : phase === 'candidate'
                  ? '候補を確認してください'
                  : 'キー取得を開始してください'}
          </p>
          <button
            ref={capture}
            type="button"
            onFocus={() => {
              if (phase === 'paused') setPhase('collect');
            }}
            onKeyDown={(event) => {
              if (
                (event.key === 'Enter' || event.key === ' ') &&
                phase !== 'collect' &&
                phase !== 'candidate'
              ) {
                event.preventDefault();
                event.stopPropagation();
                if (event.nativeEvent.code) {
                  consumed.current.add(event.nativeEvent.code);
                  startCode.current = event.nativeEvent.code;
                }
                setPhase('wait-start');
              }
            }}
            onKeyUp={(event) => {
              if (phase !== 'wait-start' && event.nativeEvent.code)
                consumed.current.delete(event.nativeEvent.code);
            }}
            onClick={(event) => {
              if (event.detail > 0 && phase !== 'candidate') {
                startCode.current = null;
                setPhase('collect');
              }
            }}
          >
            {phase === 'collect' ? 'キー取得中' : '取得開始'}
          </button>
          <button
            type="button"
            onPointerDown={(event) => {
              if (event.pointerType === 'mouse' && event.button === 0)
                clearCapture();
            }}
          >
            キャンセル
          </button>
          {candidate && (
            <div>
              <p>
                候補: <kbd>{keyLabel(candidate.chord)}</kbd>
              </p>
              <button type="button" onClick={applyCandidate}>
                確定
              </button>
              <button
                type="button"
                onClick={() => {
                  setCandidate(null);
                  setPhase('collect');
                  capture.current?.focus();
                }}
              >
                やり直す
              </button>
            </div>
          )}
          {notice && <p role="status">{notice}</p>}
        </div>
      )}
      {conflict && (
        <div
          className="keymap-conflict"
          role="alertdialog"
          aria-label="キーの競合"
        >
          <p>
            {conflict.chords.map(keyLabel).join('、')}{' '}
            は次の割り当てと競合します:{' '}
            {conflict.conflicts
              .map((command) => SHORTCUT_COMMANDS[command].label)
              .join('、')}
          </p>
          <button
            type="button"
            onClick={() => {
              pending.current = null;
              setConflict(null);
              clearCapture();
            }}
          >
            戻る
          </button>
          <button type="button" onClick={resolveConflict}>
            競合するキーを解除して適用
          </button>
        </div>
      )}
      <footer className="keymap-footer">
        <button
          type="button"
          disabled={target !== null || conflict !== null}
          onClick={() => {
            onIntent({ type: 'update-keymap', patch: defaultKeymap });
            clearCapture();
            setConflict(null);
            pending.current = null;
          }}
        >
          すべて既定に戻す
        </button>
        <button
          type="button"
          onKeyDown={(event) => {
            if (
              phase === 'collect' ||
              phase === 'wait-start' ||
              phase === 'paused'
            ) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          onClick={(event) => {
            if (
              event.detail === 0 &&
              (phase === 'collect' ||
                phase === 'wait-start' ||
                phase === 'paused')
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
