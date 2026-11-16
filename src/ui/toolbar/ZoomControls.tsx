import { memo } from 'react';
import type { Keymap } from '../../application/config';
import type { EditorIntent } from '../../application/interaction';
import type { JSX } from 'react';
import { Icon } from '../Icon';
import { shortcutTitle } from '../keyLabel';

export const ZoomControls = memo(function ZoomControls({
  keymap,
  editHeadX,
  rollY,
  rollHeight,
  zoomButtonFactor,
  onIntent,
}: Readonly<{
  keymap: Keymap;
  editHeadX: number;
  rollY: number;
  rollHeight: number;
  zoomButtonFactor: number;
  onIntent: (intent: EditorIntent) => void;
}>): JSX.Element {
  return (
    <>
      <span className="toolbar-caption">時間</span>
      <button
        type="button"
        className="icon-button"
        aria-label="時間を縮小"
        title="時間を縮小"
        onClick={() =>
          onIntent({
            type: 'zoom-time',
            factor: 1 / zoomButtonFactor,
            anchorX: editHeadX,
          })
        }
      >
        <Icon name="zoom-out" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="時間を拡大"
        title="時間を拡大"
        onClick={() =>
          onIntent({
            type: 'zoom-time',
            factor: zoomButtonFactor,
            anchorX: editHeadX,
          })
        }
      >
        <Icon name="zoom-in" />
      </button>
      <span className="toolbar-caption">音高</span>
      <button
        type="button"
        className="icon-button"
        aria-label="音高を縮小"
        title="音高を縮小"
        onClick={() =>
          onIntent({
            type: 'zoom-pitch',
            factor: 1 / zoomButtonFactor,
            anchorY: rollY + rollHeight / 2,
          })
        }
      >
        <Icon name="zoom-out" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="音高を拡大"
        title="音高を拡大"
        onClick={() =>
          onIntent({
            type: 'zoom-pitch',
            factor: zoomButtonFactor,
            anchorY: rollY + rollHeight / 2,
          })
        }
      >
        <Icon name="zoom-in" />
      </button>
      <button
        type="button"
        title={shortcutTitle('全体表示', keymap, 'fit-song')}
        onClick={() => onIntent({ type: 'shortcut', command: 'fit-song' })}
      >
        全体表示
      </button>
    </>
  );
});
