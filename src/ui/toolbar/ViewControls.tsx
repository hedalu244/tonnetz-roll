import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import { SNAP_VALUE_OPTIONS } from '../snapValueOptions';

type ViewControlsProps = Readonly<{
  snapshot: AppSnapshot;
  zoomButtonFactor: number;
  onIntent: (intent: EditorIntent) => void;
}>;

export function ViewControls({
  snapshot,
  zoomButtonFactor,
  onIntent,
}: ViewControlsProps) {
  return (
    <>
      <button
        type="button"
        aria-label="時間を縮小"
        onClick={() =>
          onIntent({
            type: 'zoom-time',
            factor: 1 / zoomButtonFactor,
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
          onIntent({
            type: 'zoom-time',
            factor: zoomButtonFactor,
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
          onIntent({
            type: 'zoom-pitch',
            factor: 1 / zoomButtonFactor,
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
          onIntent({
            type: 'zoom-pitch',
            factor: zoomButtonFactor,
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
        onClick={() => onIntent({ type: 'shortcut', command: 'fit-song' })}
      >
        全体表示
      </button>
      <label className="snap-control">
        スナップ間隔
        <select
          aria-label="スナップ間隔"
          value={snapshot.editor.session.grid.noteQuarters}
          onChange={(event) => {
            onIntent({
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
            const kind = event.currentTarget.value;
            if (
              kind !== 'straight' &&
              kind !== 'triplet' &&
              kind !== 'dotted' &&
              kind !== 'swing'
            )
              return;
            onIntent({
              type: 'set-grid',
              value: {
                ...snapshot.editor.session.grid,
                kind,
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
              onIntent({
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
    </>
  );
}
