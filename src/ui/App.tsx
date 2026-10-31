import { useEffect, useSyncExternalStore } from 'react';
import type {
  EditorController,
  EditorIntent,
  Keymap,
} from '../application/interaction';
import type { ViewConfig } from '../application/config';
import { EditorView } from './EditorView';
import { useElementSize } from './useElementSize';
import { useShortcuts } from './useShortcuts';

export type AppProps = Readonly<{
  controller: EditorController;
  keymap: Keymap;
  viewConfig: ViewConfig;
}>;

export function App({ controller, keymap, viewConfig }: AppProps) {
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
    playing: snapshot.playing,
  });

  useEffect(() => {
    const stop = () => onIntent({ type: 'app-hidden' });
    const stopWhenHidden = () => {
      if (document.hidden) stop();
    };
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => {
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', stopWhenHidden);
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
            disabled={!snapshot.canUndo || snapshot.playing}
            onClick={() => dispatch({ type: 'shortcut', command: 'undo' })}
          >
            Undo
          </button>
          <button
            type="button"
            disabled={!snapshot.canRedo || snapshot.playing}
            onClick={() => dispatch({ type: 'shortcut', command: 'redo' })}
          >
            Redo
          </button>
          <button
            type="button"
            aria-pressed={snapshot.playing}
            onClick={() =>
              dispatch({ type: 'shortcut', command: 'toggle-playback' })
            }
          >
            {snapshot.playing ? '停止' : '再生'}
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
          <button
            type="button"
            aria-label="時間を縮小"
            onClick={() =>
              dispatch({
                type: 'zoom-time',
                factor: 1 / viewConfig.zoomButtonFactor,
                anchorX: snapshot.scene.editHead.x,
              })
            }
          >
            −
          </button>
          <button
            type="button"
            aria-label="時間を拡大"
            onClick={() =>
              dispatch({
                type: 'zoom-time',
                factor: viewConfig.zoomButtonFactor,
                anchorX: snapshot.scene.editHead.x,
              })
            }
          >
            ＋
          </button>
          <label className="snap-control">
            スナップ間隔
            <select
              aria-label="スナップ間隔"
              value={snapshot.editor.session.snapQuarters}
              onChange={(event) =>
                dispatch({
                  type: 'set-snap-quarters',
                  value: Number(event.currentTarget.value),
                })
              }
            >
              <option value={4}>1/1 音符</option>
              <option value={2}>1/2 音符</option>
              <option value={1}>1/4 音符</option>
              <option value={0.5}>1/8 音符</option>
              <option value={0.25}>1/16 音符</option>
              <option value={0.125}>1/32 音符</option>
            </select>
          </label>
          {!Number.isInteger(
            snapshot.editor.project.ppq * snapshot.editor.session.snapQuarters,
          ) && (
            <span className="snap-rounding-notice" aria-live="polite">
              最大 0.5 tick の誤差あり
            </span>
          )}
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
            <button
              type="button"
              aria-label="通知を閉じる"
              onClick={() =>
                dispatch({ type: 'dismiss-notice', id: notice.id })
              }
            >
              閉じる
            </button>
          </div>
        ))}
      </div>
      <div className="editor-frame" ref={ref}>
        <EditorView
          scene={snapshot.scene}
          onIntent={onIntent}
          viewConfig={viewConfig}
        />
      </div>
    </main>
  );
}
