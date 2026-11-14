import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import type { JSX } from 'react';
import { Icon } from '../Icon';
import { shortcutTitle } from '../keyLabel';
import { SNAP_VALUE_OPTIONS } from '../snapValueOptions';

export function GridControls({
  snapshot,
  onIntent,
}: Readonly<{
  snapshot: AppSnapshot;
  onIntent: (intent: EditorIntent) => void;
}>): JSX.Element {
  return (
    <>
      <div className="toolbar-cluster">
        <button
          type="button"
          className="icon-button"
          aria-label="スナップ"
          title={shortcutTitle('スナップ', snapshot.keymap, 'toggle-snap')}
          aria-pressed={snapshot.editor.session.snapEnabled}
          onClick={() =>
            onIntent({
              type: 'set-snap-enabled',
              value: !snapshot.editor.session.snapEnabled,
            })
          }
        >
          <Icon name="magnet" />
        </button>
        <select
          aria-label="スナップ間隔"
          title="スナップ間隔"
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
        <select
          aria-label="グリッドの種類"
          title="グリッドの種類"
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
      </div>
      {snapshot.editor.session.grid.kind === 'swing' && (
        <div className="toolbar-cluster swing-control">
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
          <output>
            {Math.round(snapshot.editor.session.grid.swing * 100)}%
          </output>
        </div>
      )}
    </>
  );
}
