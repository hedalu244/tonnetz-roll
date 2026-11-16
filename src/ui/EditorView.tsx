import { memo } from 'react';
import { createPortal } from 'react-dom';
import type { AppSnapshot, EditorIntent } from '../application/interaction';
import type { EditorScene } from '../application/scene';
import { ContextMenu } from './ContextMenu';
import { useEditorPointerInput } from './useEditorPointerInput';
import { TonnetzRegion } from './editor/TonnetzRegion';
import { KeyboardRegion } from './editor/KeyboardRegion';
import {
  PianoRollRegion,
  PianoPreviewLabel,
  HeadOverlay,
} from './editor/PianoRollRegion';
import { VelocityRegion } from './editor/VelocityRegion';
import { TimeAxisRegion } from './editor/TimeAxisRegion';

export type EditorViewProps = Readonly<{
  scene: EditorScene;
  contextMenu: AppSnapshot['contextMenu'];
  gestureActive: boolean;
  wheelLinePx: number;
  getPointerKeys: () => readonly string[];
  onPointerInputUsed: () => void;
  onIntent: (intent: EditorIntent) => void;
  selectionCount: number;
  canPaste: boolean;
}>;

export const EditorView = memo(function EditorView({
  scene,
  contextMenu: editorContextMenu,
  gestureActive,
  wheelLinePx,
  getPointerKeys,
  onPointerInputUsed,
  onIntent,
  selectionCount,
  canPaste,
}: EditorViewProps) {
  const { layout } = scene.geometry;
  const { svgRef, svgHandlers, contextMenu, closeContextMenu } =
    useEditorPointerInput({
      scene,
      contextMenu: editorContextMenu,
      gestureActive,
      wheelLinePx,
      getPointerKeys,
      onPointerInputUsed,
      onIntent,
    });

  return (
    <svg
      ref={svgRef}
      className="editor-svg"
      role="img"
      aria-label="Tonnetz Roll エディタ"
      tabIndex={0}
      style={{ touchAction: 'none', userSelect: 'none' }}
      {...svgHandlers}
    >
      <defs>
        <clipPath id="tonnetz-clip">
          <rect {...layout.tonnetz} />
        </clipPath>
        <clipPath id="keyboard-clip">
          <rect {...layout.keyboard} />
        </clipPath>
        <clipPath id="roll-clip">
          <rect {...layout.roll} />
        </clipPath>
        <clipPath id="velocity-clip">
          <rect {...layout.velocity} />
        </clipPath>
        <clipPath id="ruler-clip">
          <rect {...layout.ruler} />
        </clipPath>
      </defs>
      <rect
        className="editor-background"
        x={0}
        y={0}
        width="100%"
        height="100%"
      />
      {layout.tonnetz.width > 0 && (
        <g clipPath="url(#tonnetz-clip)">
          <TonnetzRegion
            data={scene.tonnetz}
            pitchRows={scene.pitchRows}
            pitchBands={scene.pitchBands}
            area={layout.tonnetz}
          />
        </g>
      )}
      {layout.keyboard.width > 0 && (
        <g clipPath="url(#keyboard-clip)">
          <KeyboardRegion
            data={scene.keyboard}
            pitchBands={scene.pitchBands}
            area={layout.keyboard}
          />
        </g>
      )}
      <g clipPath="url(#roll-clip)">
        <PianoRollRegion
          data={scene.roll}
          pitchRows={scene.pitchRows}
          pitchBands={scene.pitchBands}
          area={layout.roll}
        />
        <HeadOverlay
          editHead={scene.editHead}
          playHeadX={scene.playHeadX}
          area={layout.roll}
        />
      </g>
      {scene.velocity !== null && (
        <g clipPath="url(#velocity-clip)">
          <VelocityRegion
            data={scene.velocity}
            gridLines={scene.roll.gridLines}
          />
        </g>
      )}
      <g clipPath="url(#ruler-clip)">
        <TimeAxisRegion
          data={scene.ruler}
          area={layout.ruler}
          rows={layout.rulerRows}
          editHead={scene.editHead}
          playHeadX={scene.playHeadX}
        />
      </g>
      {scene.roll.previewLabel !== null && (
        <PianoPreviewLabel label={scene.roll.previewLabel} />
      )}
      {contextMenu !== null &&
        createPortal(
          <ContextMenu
            position={contextMenu}
            selectionCount={selectionCount}
            canPaste={canPaste}
            onIntent={onIntent}
            onClose={closeContextMenu}
          />,
          document.body,
        )}
    </svg>
  );
});
