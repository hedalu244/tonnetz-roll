import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type {
  EditorController,
  EditorIntent,
} from '../application/interaction';
import type {
  AppearanceProfiles,
  PitchClassPreset,
  PitchClassPresetParams,
  PointerClickLengthVariants,
  ThemePresets,
  ViewConfig,
} from '../application/config';
import { formatBpm, SCALE_OPTIONS, scaleName } from '../application/scene';
import type { ScaleDefinition } from '../core/model';
import { EditorView } from './EditorView';
import { TrackPanel } from './TrackPanel';
import { ScrollBar } from './ScrollBar';
import { useElementSize } from './useElementSize';
import { useShortcuts } from './useShortcuts';
import { AppearanceDialog } from './AppearanceDialog';
import type { AppearanceUiRanges } from './AppearanceDialog';
import { themeToCssVariables } from './theme';
import { KeymapDialog } from './KeymapDialog';
import { MouseSettingsDialog } from './MouseSettingsDialog';
import { SNAP_VALUE_OPTIONS } from './snapValueOptions';
import type { Keymap, MousePreferences } from '../application/config';
import { pointerBindingKeys as getPointerBindingKeys } from '../application/config';

const majorScales = SCALE_OPTIONS.filter(({ mode }) => mode === 'major');
const minorScales = SCALE_OPTIONS.filter(({ mode }) => mode === 'minor');

export type AppProps = Readonly<{
  controller: EditorController;
  viewConfig: ViewConfig;
  wheelLinePx: number;
  defaultPitchClassPreset: PitchClassPreset;
  pitchClassPresetParams: PitchClassPresetParams;
  appearancePresets: AppearanceProfiles;
  themePresets: ThemePresets;
  appearanceUiRanges: AppearanceUiRanges;
  meterDenominators: readonly number[];
  dragThresholdPx: number;
  defaultKeymap: Keymap;
  defaultMouse: MousePreferences;
  defaultClickLengths: PointerClickLengthVariants;
}>;

export function App({
  controller,
  viewConfig,
  wheelLinePx,
  defaultPitchClassPreset,
  pitchClassPresetParams,
  appearancePresets,
  themePresets,
  appearanceUiRanges,
  meterDenominators,
  dragThresholdPx,
  defaultKeymap,
  defaultMouse,
  defaultClickLengths,
}: AppProps) {
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const { ref, size } = useElementSize<HTMLDivElement>();
  const fileMenu = useRef<HTMLDetailsElement>(null);
  const replaceDialog = useRef<HTMLDialogElement>(null);
  const recoveryDialog = useRef<HTMLDialogElement>(null);
  const pasteUnlockDialog = useRef<HTMLDialogElement>(null);
  const tempoInput = useRef<HTMLInputElement>(null);
  const meterNumeratorInput = useRef<HTMLInputElement>(null);
  const fileDragDepth = useRef(0);
  const [fileDragActive, setFileDragActive] = useState(false);
  const [showMidiDevices, setShowMidiDevices] = useState(false);
  const [appearanceDialogOpen, setAppearanceDialogOpen] = useState(false);
  const [keymapDialogOpen, setKeymapDialogOpen] = useState(false);
  const [mouseDialogOpen, setMouseDialogOpen] = useState(false);
  const [tempoDraft, setTempoDraft] = useState(() =>
    formatBpm(snapshot.headTempo.bpm),
  );
  const [meterNumeratorDraft, setMeterNumeratorDraft] = useState(() =>
    String(snapshot.headMeter.numerator),
  );
  const onIntent = controller.dispatch;
  const mouseBindingKeys = useMemo(
    () =>
      getPointerBindingKeys(
        snapshot.mouse.bindings,
        snapshot.mouse.gestureModifiers,
      ),
    [snapshot.mouse.bindings, snapshot.mouse.gestureModifiers],
  );

  useLayoutEffect(() => {
    for (const [name, value] of Object.entries(
      themeToCssVariables(snapshot.appearance),
    )) {
      document.documentElement.style.setProperty(name, value);
    }
  }, [snapshot.appearance]);

  useEffect(() => {
    onIntent({ type: 'resize', size });
  }, [onIntent, size]);

  useEffect(() => {
    if (document.activeElement !== tempoInput.current)
      setTempoDraft(formatBpm(snapshot.headTempo.bpm));
  }, [snapshot.editor.session.editHead, snapshot.headTempo.bpm]);

  useEffect(() => {
    if (document.activeElement !== meterNumeratorInput.current)
      setMeterNumeratorDraft(String(snapshot.headMeter.numerator));
  }, [
    snapshot.editor.session.editHead,
    snapshot.headMeter.numerator,
    snapshot.headMeter.denominator,
  ]);

  const { getPointerKeys, discardDeferredShortcuts } = useShortcuts({
    keymap: snapshot.keymap,
    pointerBindingKeys: mouseBindingKeys,
    onIntent,
    gestureActive: snapshot.gestureActive,
  });

  useEffect(() => {
    const dialog = replaceDialog.current;
    if (dialog === null) return;
    if (snapshot.pendingReplace && !dialog.open) dialog.showModal();
    if (!snapshot.pendingReplace && dialog.open) dialog.close();
  }, [snapshot.pendingReplace]);

  useEffect(() => {
    const dialog = recoveryDialog.current;
    if (dialog === null) return;
    if (snapshot.pendingRecovery !== null && !dialog.open) dialog.showModal();
    if (snapshot.pendingRecovery === null && dialog.open) dialog.close();
  }, [snapshot.pendingRecovery]);

  useEffect(() => {
    const dialog = pasteUnlockDialog.current;
    if (dialog === null) return;
    if (snapshot.pendingPasteUnlock !== null && !dialog.open)
      dialog.showModal();
    if (snapshot.pendingPasteUnlock === null && dialog.open) dialog.close();
  }, [snapshot.pendingPasteUnlock]);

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

  useEffect(() => {
    document.title = `${snapshot.fileName}${snapshot.dirty ? ' *' : ''} - Tonnetz Roll`;
  }, [snapshot.dirty, snapshot.fileName]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!snapshot.dirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [snapshot.dirty]);

  const dispatch = (intent: EditorIntent) => onIntent(intent);
  const runFileIntent = (intent: EditorIntent) => {
    if (fileMenu.current !== null) fileMenu.current.open = false;
    dispatch(intent);
  };

  return (
    <main
      className={`app-shell${fileDragActive ? ' app-shell--file-dragging' : ''}`}
      onDragEnter={(event) => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return;
        event.preventDefault();
        fileDragDepth.current += 1;
        setFileDragActive(true);
      }}
      onDragOver={(event) => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(event) => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return;
        fileDragDepth.current = Math.max(0, fileDragDepth.current - 1);
        if (fileDragDepth.current === 0) setFileDragActive(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        fileDragDepth.current = 0;
        setFileDragActive(false);
        const file = event.dataTransfer.files.item(0);
        if (file === null) return;
        void file
          .arrayBuffer()
          .then((buffer) => {
            dispatch({
              type: 'open-dropped-file',
              name: file.name,
              bytes: new Uint8Array(buffer),
            });
          })
          .catch(() => {
            dispatch({
              type: 'open-dropped-file',
              name: file.name,
              bytes: new Uint8Array(),
            });
          });
      }}
    >
      <header className="toolbar">
        <h1>Tonnetz Roll</h1>
        <div className="toolbar-controls">
          <button type="button" onClick={() => setAppearanceDialogOpen(true)}>
            配色
          </button>
          <button
            type="button"
            data-testid="keymap-open"
            onClick={() => {
              if (!snapshot.gestureActive) setKeymapDialogOpen(true);
            }}
          >
            キーマップ
          </button>
          <button
            type="button"
            data-testid="mouse-settings-open"
            onClick={() => {
              if (!snapshot.gestureActive) setMouseDialogOpen(true);
            }}
          >
            マウス操作
          </button>
          <details className="file-menu" ref={fileMenu}>
            <summary>ファイル</summary>
            <div className="file-menu-items">
              <button
                type="button"
                onClick={() => runFileIntent({ type: 'new-project' })}
              >
                新規
              </button>
              <button
                type="button"
                onClick={() => runFileIntent({ type: 'open-project' })}
              >
                開く
              </button>
              <button
                type="button"
                onClick={() => runFileIntent({ type: 'save-project' })}
              >
                保存
              </button>
              <button
                type="button"
                onClick={() => runFileIntent({ type: 'save-project-as' })}
              >
                別名で保存
              </button>
              <button
                type="button"
                disabled={snapshot.loading}
                onClick={() => runFileIntent({ type: 'open-midi' })}
              >
                MIDI読み込み
              </button>
              <button
                type="button"
                onClick={() => runFileIntent({ type: 'export-midi' })}
              >
                MIDI書き出し
              </button>
            </div>
          </details>
          {snapshot.midiInput.status === 'connected' ? (
            <div className="midi-input-control">
              <span>
                MIDI入力:{' '}
                {snapshot.midiInput.devices.find(
                  ({ id }) => id === snapshot.midiInput.deviceId,
                )?.name ?? snapshot.midiInput.deviceId}
              </span>
              <button
                type="button"
                onClick={() => dispatch({ type: 'disconnect-midi-device' })}
              >
                切断
              </button>
            </div>
          ) : (
            <div className="midi-input-control">
              <button
                type="button"
                onClick={() => {
                  setShowMidiDevices(true);
                  dispatch({ type: 'refresh-midi-devices' });
                }}
              >
                MIDI入力
              </button>
              {showMidiDevices && (
                <>
                  {snapshot.midiInput.devices.length === 0 ? (
                    <span>機器が見つかりません</span>
                  ) : (
                    <label>
                      MIDI機器
                      <select
                        aria-label="MIDI機器"
                        value=""
                        onChange={(event) => {
                          dispatch({
                            type: 'connect-midi-device',
                            deviceId: event.currentTarget.value,
                          });
                        }}
                      >
                        <option value="" disabled>
                          機器を選択
                        </option>
                        {snapshot.midiInput.devices.map((device) => (
                          <option key={device.id} value={device.id}>
                            {device.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}
            </div>
          )}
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
            aria-pressed={snapshot.playing}
            onClick={() =>
              dispatch({ type: 'shortcut', command: 'toggle-playback' })
            }
          >
            {snapshot.playing ? '停止' : '再生'}
          </button>
          <button
            type="button"
            aria-pressed={snapshot.editor.session.loopEnabled}
            onClick={() =>
              dispatch({ type: 'shortcut', command: 'toggle-loop' })
            }
          >
            ループ
          </button>
          <button
            type="button"
            aria-pressed={snapshot.editor.session.metronomeEnabled}
            onClick={() =>
              dispatch({ type: 'shortcut', command: 'toggle-metronome' })
            }
          >
            メトロノーム
          </button>
          <button
            type="button"
            aria-label="曲の先頭へ"
            onClick={() =>
              dispatch({ type: 'shortcut', command: 'head-start' })
            }
          >
            ⏮
          </button>
          <button
            type="button"
            aria-label="前の小節へ"
            onClick={() =>
              dispatch({ type: 'shortcut', command: 'head-previous-bar' })
            }
          >
            ◀|
          </button>
          <button
            type="button"
            aria-label="次の小節へ"
            onClick={() =>
              dispatch({ type: 'shortcut', command: 'head-next-bar' })
            }
          >
            |▶
          </button>
          <button
            type="button"
            aria-label="曲の末尾へ"
            onClick={() => dispatch({ type: 'shortcut', command: 'head-end' })}
          >
            ⏭
          </button>
          <button
            type="button"
            aria-pressed={snapshot.followPlayback !== 'off'}
            data-follow-state={snapshot.followPlayback}
            onClick={() =>
              snapshot.followPlayback === 'suspended'
                ? dispatch({ type: 'resume-follow-playback' })
                : dispatch({
                    type: 'set-follow-playback',
                    value: !snapshot.editor.session.followPlayback,
                  })
            }
          >
            追従:{' '}
            {snapshot.followPlayback === 'suspended'
              ? '一時停止'
              : snapshot.followPlayback === 'on'
                ? 'ON'
                : 'OFF'}
          </button>
          <button
            type="button"
            aria-pressed={snapshot.editor.session.velocityLaneVisible}
            onClick={() =>
              dispatch({
                type: 'set-velocity-lane-visible',
                value: !snapshot.editor.session.velocityLaneVisible,
              })
            }
          >
            ベロシティ
          </button>
          <label className="time-map-control">
            テンポ
            <input
              ref={tempoInput}
              aria-label="テンポ"
              type="number"
              step="any"
              value={tempoDraft}
              onChange={(event) => setTempoDraft(event.currentTarget.value)}
              onBlur={(event) => {
                const value = event.currentTarget.value;
                if (value !== formatBpm(snapshot.headTempo.bpm)) {
                  dispatch({
                    type: 'set-tempo-at-head',
                    bpm: Number(value),
                  });
                }
                setTempoDraft(formatBpm(snapshot.headTempo.bpm));
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
            <button
              type="button"
              aria-label="テンポの変化点を追加"
              disabled={snapshot.headTempo.hasPoint}
              onClick={() => dispatch({ type: 'add-tempo-point-at-head' })}
            >
              変化点を追加
            </button>
            <button
              type="button"
              aria-label="テンポの変化点を削除"
              disabled={!snapshot.headTempo.isChangePoint}
              onClick={() => dispatch({ type: 'delete-tempo-at-head' })}
            >
              変化点を削除
            </button>
          </label>
          <div className="time-map-control">
            <span>拍子</span>
            <input
              ref={meterNumeratorInput}
              aria-label="拍子の分子"
              type="number"
              step={1}
              value={meterNumeratorDraft}
              onChange={(event) =>
                setMeterNumeratorDraft(event.currentTarget.value)
              }
              onBlur={(event) => {
                const value = Number(event.currentTarget.value);
                if (value !== snapshot.headMeter.numerator) {
                  dispatch({
                    type: 'set-meter-at-head',
                    numerator: value,
                    denominator: snapshot.headMeter.denominator,
                  });
                }
                setMeterNumeratorDraft(String(snapshot.headMeter.numerator));
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
            <select
              aria-label="拍子の分母"
              value={snapshot.headMeter.denominator}
              onChange={(event) => {
                dispatch({
                  type: 'set-meter-at-head',
                  numerator: Number(meterNumeratorDraft),
                  denominator: Number(event.currentTarget.value),
                });
                event.currentTarget.blur();
              }}
            >
              {meterDenominators.map((denominator) => (
                <option key={denominator} value={denominator}>
                  {denominator}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="拍子の変化点を追加"
              disabled={snapshot.headMeter.hasPoint}
              onClick={() => dispatch({ type: 'add-meter-point-at-head' })}
            >
              変化点を追加
            </button>
            <button
              type="button"
              aria-label="拍子の変化点を削除"
              disabled={!snapshot.headMeter.isChangePoint}
              onClick={() => dispatch({ type: 'delete-meter-at-head' })}
            >
              変化点を削除
            </button>
          </div>
          <div className="time-map-control">
            <label>
              調
              <select
                aria-label="調"
                value={`${snapshot.headScale.scale.fifths}:${snapshot.headScale.scale.mode}`}
                onChange={(event) => {
                  const [fifths, mode] = event.currentTarget.value.split(':');
                  const scale: ScaleDefinition = {
                    fifths: Number(fifths),
                    mode: mode === 'minor' ? 'minor' : 'major',
                  };
                  const select = event.currentTarget;
                  dispatch({ type: 'set-scale-at-head', scale });
                  select.blur();
                }}
              >
                <optgroup label="長調">
                  {majorScales.map((scale) => {
                    return (
                      <option
                        key={scale.fifths}
                        value={`${scale.fifths}:${scale.mode}`}
                      >
                        {scaleName(scale)}
                      </option>
                    );
                  })}
                </optgroup>
                <optgroup label="短調">
                  {minorScales.map((scale) => {
                    return (
                      <option
                        key={scale.fifths}
                        value={`${scale.fifths}:${scale.mode}`}
                      >
                        {scaleName(scale)}
                      </option>
                    );
                  })}
                </optgroup>
              </select>
            </label>
            <button
              type="button"
              aria-label="調の変化点を追加"
              disabled={snapshot.headScale.hasPoint}
              onClick={() => dispatch({ type: 'add-scale-point-at-head' })}
            >
              変化点を追加
            </button>
            <button
              type="button"
              aria-label="調の変化点を削除"
              disabled={!snapshot.headScale.isChangePoint}
              onClick={() => dispatch({ type: 'delete-scale-at-head' })}
            >
              変化点を削除
            </button>
          </div>
          <button
            type="button"
            aria-pressed={
              snapshot.editor.session.headAfterInsert === 'drag-end'
            }
            title="ノートを入力した後の編集ヘッドの位置"
            onClick={() =>
              dispatch({
                type: 'set-head-after-insert',
                value:
                  snapshot.editor.session.headAfterInsert === 'drag-start'
                    ? 'drag-end'
                    : 'drag-start',
              })
            }
          >
            入力後の編集ヘッド:{' '}
            {snapshot.editor.session.headAfterInsert === 'drag-start'
              ? '始点に残す'
              : '終点に移動'}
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
          <button
            type="button"
            aria-label="音高を縮小"
            onClick={() =>
              dispatch({
                type: 'zoom-pitch',
                factor: 1 / viewConfig.zoomButtonFactor,
                anchorY:
                  snapshot.scene.geometry.layout.roll.y +
                  snapshot.scene.geometry.layout.roll.height / 2,
              })
            }
          >
            ↓
          </button>
          <button
            type="button"
            aria-label="音高を拡大"
            onClick={() =>
              dispatch({
                type: 'zoom-pitch',
                factor: viewConfig.zoomButtonFactor,
                anchorY:
                  snapshot.scene.geometry.layout.roll.y +
                  snapshot.scene.geometry.layout.roll.height / 2,
              })
            }
          >
            ↑
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'shortcut', command: 'fit-song' })}
          >
            全体表示
          </button>
          <label className="snap-control">
            スナップ間隔
            <select
              aria-label="スナップ間隔"
              value={snapshot.editor.session.grid.noteQuarters}
              onChange={(event) => {
                dispatch({
                  type: 'set-grid',
                  value: {
                    ...snapshot.editor.session.grid,
                    noteQuarters: Number(event.currentTarget.value),
                  },
                });
                event.currentTarget.blur();
              }}
            >
              {SNAP_VALUE_OPTIONS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid-kind-control">
            グリッドの種類
            <select
              aria-label="グリッドの種類"
              value={snapshot.editor.session.grid.kind}
              onChange={(event) => {
                dispatch({
                  type: 'set-grid',
                  value: {
                    ...snapshot.editor.session.grid,
                    kind: event.currentTarget
                      .value as typeof snapshot.editor.session.grid.kind,
                  },
                });
                event.currentTarget.blur();
              }}
            >
              <option value="straight">等間隔</option>
              <option value="triplet">3連</option>
              <option value="dotted">付点</option>
              <option value="swing">スウィング</option>
            </select>
          </label>
          {snapshot.editor.session.grid.kind === 'swing' && (
            <label className="swing-control">
              スウィング
              <input
                aria-label="スウィング"
                type="range"
                min={0}
                max={75}
                step={1}
                value={Math.round(snapshot.editor.session.grid.swing * 100)}
                onChange={(event) => {
                  dispatch({
                    type: 'set-grid',
                    value: {
                      ...snapshot.editor.session.grid,
                      swing: Number(event.currentTarget.value) / 100,
                    },
                  });
                }}
                onPointerUp={(event) => {
                  event.currentTarget.blur();
                }}
              />
            </label>
          )}
          {snapshot.gridRounded && (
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
      {snapshot.notices.length > 0 && (
        <div className="notice-region">
          {snapshot.notices.length >= 2 && (
            <div className="notice-list-actions">
              <button
                type="button"
                onClick={() => dispatch({ type: 'dismiss-all-notices' })}
              >
                すべて閉じる
              </button>
            </div>
          )}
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
        </div>
      )}
      <dialog
        ref={replaceDialog}
        aria-labelledby="replace-dialog-title"
        onCancel={(event) => {
          event.preventDefault();
          dispatch({ type: 'cancel-replace' });
        }}
      >
        <h2 id="replace-dialog-title">保存していない変更があります</h2>
        <p>現在の内容は失われます。続行しますか？</p>
        <div className="dialog-actions">
          <button
            type="button"
            onClick={() => dispatch({ type: 'confirm-replace' })}
          >
            続行
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'cancel-replace' })}
          >
            キャンセル
          </button>
        </div>
      </dialog>
      <dialog
        ref={recoveryDialog}
        aria-labelledby="recovery-dialog-title"
        onCancel={(event) => {
          event.preventDefault();
          dispatch({ type: 'discard-autosave' });
        }}
      >
        <h2 id="recovery-dialog-title">保存していない内容があります</h2>
        <p>前回の編集内容({snapshot.pendingRecovery})を復元しますか？</p>
        <div className="dialog-actions">
          <button
            type="button"
            onClick={() => dispatch({ type: 'restore-autosave' })}
          >
            復元
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'discard-autosave' })}
          >
            破棄
          </button>
        </div>
      </dialog>
      <dialog
        ref={pasteUnlockDialog}
        aria-labelledby="paste-unlock-dialog-title"
        onCancel={(event) => {
          event.preventDefault();
          dispatch({ type: 'cancel-paste-unlock' });
        }}
      >
        <h2 id="paste-unlock-dialog-title">ロックを解除して貼り付けますか？</h2>
        <p>
          {snapshot.pendingPasteUnlock?.join('、')}
          のロックと非表示を解除して貼り付けます。
        </p>
        <div className="dialog-actions">
          <button
            type="button"
            onClick={() => dispatch({ type: 'confirm-paste-unlock' })}
          >
            はい
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'cancel-paste-unlock' })}
          >
            いいえ
          </button>
        </div>
      </dialog>
      <AppearanceDialog
        open={appearanceDialogOpen}
        appearance={snapshot.appearance}
        pitchClassPresetParams={pitchClassPresetParams}
        defaultPitchClassPreset={defaultPitchClassPreset}
        appearancePresets={appearancePresets}
        themePresets={themePresets}
        appearanceUiRanges={appearanceUiRanges}
        onIntent={onIntent}
        onClose={() => setAppearanceDialogOpen(false)}
      />
      <KeymapDialog
        open={keymapDialogOpen}
        keymap={snapshot.keymap}
        defaultKeymap={defaultKeymap}
        gestureActive={snapshot.gestureActive}
        onIntent={onIntent}
        onClose={() => setKeymapDialogOpen(false)}
      />
      <MouseSettingsDialog
        open={mouseDialogOpen}
        mouse={snapshot.mouse}
        appearance={snapshot.appearance}
        trackColor={
          snapshot.trackRows.find(({ editTarget }) => editTarget)
            ?.resolvedColor ?? null
        }
        defaultMouse={defaultMouse}
        defaultClickLengths={defaultClickLengths}
        dragThresholdPx={dragThresholdPx}
        gestureActive={snapshot.gestureActive}
        onIntent={onIntent}
        onClose={() => setMouseDialogOpen(false)}
      />
      <div className="editor-workspace">
        <TrackPanel
          rows={snapshot.trackRows}
          trackDrag={snapshot.trackDrag}
          renamingTrackId={snapshot.renamingTrackId}
          width={viewConfig.trackPanelWidthPx}
          collapsedWidth={viewConfig.trackPanelCollapsedWidthPx}
          colorPickerRanges={appearanceUiRanges}
          pasteToSourceTrack={snapshot.editor.session.pasteToSourceTrack}
          getPointerKeys={getPointerKeys}
          onPointerInputUsed={discardDeferredShortcuts}
          onIntent={onIntent}
        />
        <div className="editor-frame" ref={ref}>
          <EditorView
            scene={snapshot.scene}
            contextMenu={snapshot.contextMenu}
            gestureActive={snapshot.gestureActive}
            wheelLinePx={wheelLinePx}
            getPointerKeys={getPointerKeys}
            onPointerInputUsed={discardDeferredShortcuts}
            onIntent={onIntent}
            selectionCount={snapshot.editor.session.selection.length}
            canPaste={snapshot.canPaste}
          />
          {snapshot.scene.scroll !== null && (
            <>
              <ScrollBar
                axis="time"
                extent={snapshot.scene.scroll.time}
                rect={snapshot.scene.scroll.timeBar}
                onIntent={onIntent}
              />
              <ScrollBar
                axis="pitch"
                extent={snapshot.scene.scroll.pitch}
                rect={snapshot.scene.scroll.pitchBar}
                onIntent={onIntent}
              />
            </>
          )}
        </div>
      </div>
    </main>
  );
}
