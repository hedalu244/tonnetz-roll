import { memo } from 'react';
import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import type { JSX } from 'react';
import { Icon } from '../Icon';
import { shortcutTitle } from '../keyLabel';
import { SNAP_VALUE_OPTIONS } from '../snapValueOptions';
import { SWING_VALUE_OPTIONS } from '../swingValueOptions';

export const GridControls = memo(function GridControls({
  keymap,
  snapEnabled,
  grid,
  onIntent,
}: Readonly<{
  keymap: AppSnapshot['keymap'];
  snapEnabled: boolean;
  grid: AppSnapshot['editor']['session']['grid'];
  onIntent: (intent: EditorIntent) => void;
}>): JSX.Element {
  return (
    <>
      <div className="toolbar-cluster">
        <button
          type="button"
          className="icon-button"
          aria-label="スナップ"
          title={shortcutTitle('スナップ', keymap, 'toggle-snap')}
          aria-pressed={snapEnabled}
          onClick={() =>
            onIntent({
              type: 'set-snap-enabled',
              value: !snapEnabled,
            })
          }
        >
          <Icon name="magnet" />
        </button>
        <select
          aria-label="スナップ間隔"
          title="スナップ間隔"
          value={grid.noteQuarters}
          onChange={(event) => {
            onIntent({
              type: 'set-grid',
              value: {
                ...grid,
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
          value={grid.kind}
          onChange={(event) => {
            const kind = event.currentTarget.value;
            if (kind !== 'straight' && kind !== 'triplet' && kind !== 'swing')
              return;
            onIntent({
              type: 'set-grid',
              value: {
                ...grid,
                kind,
              },
            });
            event.currentTarget.blur();
          }}
        >
          <option value="straight">等間隔</option>
          <option value="triplet">3連</option>
          <option value="swing">スウィング</option>
        </select>
      </div>
      {grid.kind === 'swing' && (
        <div className="toolbar-cluster swing-control">
          <input
            aria-label="スウィング"
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(grid.swing * 100)}
            onChange={(event) => {
              onIntent({
                type: 'set-grid',
                value: {
                  ...grid,
                  swing: Number(event.currentTarget.value) / 100,
                },
              });
            }}
            onPointerUp={(event) => {
              event.currentTarget.blur();
            }}
          />
          <output>{Math.round(grid.swing * 1000) / 10}%</output>
          {SWING_VALUE_OPTIONS.map(({ value, label, meaning }) => (
            <button
              key={value}
              type="button"
              title={meaning}
              aria-label={`スウィング ${label}(${meaning})`}
              aria-pressed={grid.swing === value}
              onClick={() =>
                onIntent({
                  type: 'set-grid',
                  value: {
                    ...grid,
                    swing: value,
                  },
                })
              }
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </>
  );
});
