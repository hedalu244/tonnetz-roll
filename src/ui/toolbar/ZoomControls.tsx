import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import type { JSX } from 'react';
import { Icon } from '../Icon';
import { shortcutTitle } from '../keyLabel';

export function ZoomControls({
  snapshot,
  zoomButtonFactor,
  onIntent,
}: Readonly<{
  snapshot: AppSnapshot;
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
            anchorX: snapshot.scene.editHead.x,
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
            anchorX: snapshot.scene.editHead.x,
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
            anchorY:
              snapshot.scene.geometry.layout.roll.y +
              snapshot.scene.geometry.layout.roll.height / 2,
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
            anchorY:
              snapshot.scene.geometry.layout.roll.y +
              snapshot.scene.geometry.layout.roll.height / 2,
          })
        }
      >
        <Icon name="zoom-in" />
      </button>
      <button
        type="button"
        title={shortcutTitle('全体表示', snapshot.keymap, 'fit-song')}
        onClick={() => onIntent({ type: 'shortcut', command: 'fit-song' })}
      >
        全体表示
      </button>
    </>
  );
}
