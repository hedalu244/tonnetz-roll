import { useEffect, useSyncExternalStore } from 'react';
import type {
  EditorController,
  EditorIntent,
  Keymap,
} from '../application/interaction';
import { EditorView } from './EditorView';
import { useElementSize } from './useElementSize';
import { useShortcuts } from './useShortcuts';

export type AppProps = Readonly<{
  controller: EditorController;
  keymap: Keymap;
}>;

export function App({ controller, keymap }: AppProps) {
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const { ref, size } = useElementSize<HTMLDivElement>();
  const onIntent = controller.dispatch;

  useEffect(() => {
    onIntent({ type: 'resize', size });
  }, [onIntent, size]);

  useShortcuts({
    keymap,
    onIntent,
    gestureActive: snapshot.gestureActive,
  });

  useEffect(() => {
    const cancel = () =>
      onIntent({ type: 'cancel-gesture', reason: 'window-blur' });
    const cancelWhenHidden = () => {
      if (document.hidden) cancel();
    };
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancelWhenHidden);
    return () => {
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancelWhenHidden);
    };
  }, [onIntent]);

  const dispatch = (intent: EditorIntent) => onIntent(intent);

  return (
    <main className="app-shell">
      <header className="toolbar">
        <h1>Tonnetz Roll</h1>
        <div className="toolbar-controls">
          <button
            type="button"
            disabled={!snapshot.canUndo}
            onClick={() => dispatch({ type: 'shortcut', command: 'undo' })}
          >
            Undo
          </button>
          <button
            type="button"
            disabled={!snapshot.canRedo}
            onClick={() => dispatch({ type: 'shortcut', command: 'redo' })}
          >
            Redo
          </button>
          <button
            type="button"
            aria-pressed={snapshot.editor.session.headAfterInsert === 'advance'}
            onClick={() =>
              dispatch({
                type: 'set-head-after-insert',
                value:
                  snapshot.editor.session.headAfterInsert === 'hold'
                    ? 'advance'
                    : 'hold',
              })
            }
          >
            入力後:{' '}
            {snapshot.editor.session.headAfterInsert === 'hold'
              ? '和音'
              : '旋律'}
          </button>
          <button
            type="button"
            aria-pressed={snapshot.editor.session.snapEnabled}
            onClick={() =>
              dispatch({
                type: 'set-snap-enabled',
                value: !snapshot.editor.session.snapEnabled,
              })
            }
          >
            スナップ: {snapshot.editor.session.snapEnabled ? 'ON' : 'OFF'}
          </button>
          <div className="head-status">
            編集ヘッド{' '}
            <output aria-live="polite">{snapshot.scene.editHead.label}</output>
          </div>
        </div>
      </header>
      <div className="notice-list" aria-live="polite">
        {snapshot.notices.map((notice) => (
          <div
            className={`notice notice--${notice.severity}`}
            key={notice.id}
            role={notice.severity === 'warning' ? 'alert' : 'status'}
          >
            {notice.message}
          </div>
        ))}
      </div>
      <div className="editor-frame" ref={ref}>
        <EditorView scene={snapshot.scene} onIntent={onIntent} />
      </div>
    </main>
  );
}
