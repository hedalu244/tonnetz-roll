import { memo, useEffect, useRef } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import type { EditorIntent } from '../application/interaction';
import type { ViewConfig } from '../application/config';
import type { EditorArea, EditorScene } from '../application/scene';

export type EditorViewProps = Readonly<{
  scene: EditorScene;
  onIntent: (intent: EditorIntent) => void;
  viewConfig: ViewConfig;
  notePaletteLength: number;
}>;

function noteColorStyle(
  colorIndex: number,
  paletteLength: number,
): CSSProperties {
  const size = Math.max(1, paletteLength);
  const index = ((colorIndex % size) + size) % size;
  return { '--note-color': `var(--color-note-${index})` } as CSSProperties;
}

type PitchBandArea = 'tonnetz' | 'keyboard' | 'roll';

type PitchBandsProps = Readonly<{
  bands: EditorScene['pitchBands'];
  area: EditorScene['geometry']['layout'][PitchBandArea];
  notePaletteLength: number;
  name: PitchBandArea;
}>;

const PitchBands = memo(function PitchBands({
  bands,
  area,
  notePaletteLength,
  name,
}: PitchBandsProps) {
  return bands.map((band) => (
    <g key={`band-${band.midi}`}>
      {band.glow !== null && (
        <rect
          className={`pitch-band pitch-band--${name}`}
          data-band-midi={band.midi}
          data-band-area={name}
          data-glow={band.glow.level}
          x={area.x}
          y={band.y}
          width={area.width}
          height={band.height}
          style={noteColorStyle(band.glow.colorIndex, notePaletteLength)}
        />
      )}
      {band.previewGlow !== null && (
        <rect
          className={`pitch-band pitch-band--${name}`}
          data-band-midi={band.midi}
          data-band-area={name}
          data-glow="preview"
          x={area.x}
          y={band.y}
          width={area.width}
          height={band.height}
          style={noteColorStyle(band.previewGlow.colorIndex, notePaletteLength)}
        />
      )}
    </g>
  ));
});

type TonnetzProps = Readonly<{
  data: EditorScene['tonnetz'];
  pitchRows: EditorScene['pitchRows'];
  pitchBands: EditorScene['pitchBands'];
  area: EditorScene['geometry']['layout']['tonnetz'];
  notePaletteLength: number;
}>;

const TonnetzRegion = memo(function TonnetzRegion({
  data,
  pitchRows,
  pitchBands,
  area,
  notePaletteLength,
}: TonnetzProps) {
  return (
    <g className="tonnetz-region" data-testid="tonnetz-area">
      {pitchRows.map((row) => (
        <rect
          key={`row-${row.midi}`}
          className={`tonnetz-row ${
            row.black ? 'piano-row--dark' : 'piano-row--light'
          }`}
          data-midi={row.midi}
          x={area.x}
          y={row.rect.y}
          width={area.width}
          height={row.height}
        />
      ))}
      <PitchBands
        bands={pitchBands}
        area={area}
        notePaletteLength={notePaletteLength}
        name="tonnetz"
      />
      {data.edges.map((edge) => (
        <line
          key={`${edge.kind}:${edge.fromCoord.u},${edge.fromCoord.v}:${edge.toCoord.u},${edge.toCoord.v}`}
          className={`tonnetz-edge tonnetz-edge--${edge.kind}`}
          x1={edge.from.x}
          y1={edge.from.y}
          x2={edge.to.x}
          y2={edge.to.y}
        />
      ))}
      {data.nodes.map((node) => (
        <g
          key={`${node.coord.u},${node.coord.v}`}
          role="group"
          aria-label={`MIDI ${node.midi} のノード、座標 ${node.coord.u},${node.coord.v}`}
          className={`tonnetz-node ${node.diatonic ? 'tonnetz-node--diatonic' : 'tonnetz-node--chromatic'}`}
          data-midi={node.midi}
          data-coord={`${node.coord.u},${node.coord.v}`}
          data-glow={node.glow?.level}
          data-preview-glow={node.previewGlow === null ? undefined : 'true'}
          data-sub-glow={node.subGlow === null ? undefined : 'true'}
          data-preview-sub-glow={
            node.previewSubGlow === null ? undefined : 'true'
          }
        >
          <circle
            className="tonnetz-node-base"
            data-midi={node.midi}
            cx={node.center.x}
            cy={node.center.y}
            r={node.radius}
            style={
              node.glow === null
                ? undefined
                : noteColorStyle(node.glow.colorIndex, notePaletteLength)
            }
          />
          {node.previewGlow !== null && (
            <circle
              className="tonnetz-node-preview-glow"
              cx={node.center.x}
              cy={node.center.y}
              r={node.radius}
              style={noteColorStyle(
                node.previewGlow.colorIndex,
                notePaletteLength,
              )}
            />
          )}
          {node.subGlow !== null && (
            <circle
              className="tonnetz-node-sub-glow-outline"
              cx={node.center.x}
              cy={node.center.y}
              r={node.emphasisRadii.ringRadius}
              style={noteColorStyle(node.subGlow.colorIndex, notePaletteLength)}
            />
          )}
          {node.previewSubGlow !== null && (
            <circle
              className="tonnetz-node-preview-sub-glow-outline"
              cx={node.center.x}
              cy={node.center.y}
              r={node.emphasisRadii.ringRadius}
              style={noteColorStyle(
                node.previewSubGlow.colorIndex,
                notePaletteLength,
              )}
            />
          )}
          {node.label !== null && (
            <text
              className="tonnetz-node-label"
              x={node.center.x}
              y={node.center.y}
            >
              {node.label}
            </text>
          )}
        </g>
      ))}
    </g>
  );
});

type KeyboardProps = Readonly<{
  data: EditorScene['keyboard'];
  pitchBands: EditorScene['pitchBands'];
  area: EditorScene['geometry']['layout']['keyboard'];
  notePaletteLength: number;
}>;

const KeyboardRegion = memo(function KeyboardRegion({
  data,
  pitchBands,
  area,
  notePaletteLength,
}: KeyboardProps) {
  return (
    <g className="keyboard-region" data-testid="keyboard-area">
      {data.keys.map((key) => (
        <g
          key={key.midi}
          role="group"
          aria-label={`MIDI ${key.midi} の鍵盤`}
          className={`keyboard-key ${key.black ? 'keyboard-key--black' : 'keyboard-key--white'}`}
          data-midi={key.midi}
        >
          <rect
            className="keyboard-key-shape"
            data-midi={key.midi}
            x={key.rect.x}
            y={key.rect.y}
            width={key.rect.width}
            height={key.rect.height}
          />
          <rect
            className="keyboard-key-center"
            data-midi={key.midi}
            {...key.centerRect}
          />
        </g>
      ))}
      <PitchBands
        bands={pitchBands}
        area={area}
        notePaletteLength={notePaletteLength}
        name="keyboard"
      />
      {data.keys.map(
        (key) =>
          key.label !== null && (
            <text
              key={`label-${key.midi}`}
              className="keyboard-key-label"
              x={key.rect.x}
              y={key.centerY}
            >
              {key.label}
            </text>
          ),
      )}
    </g>
  );
});

type PianoRollProps = Readonly<{
  data: EditorScene['roll'];
  pitchRows: EditorScene['pitchRows'];
  pitchBands: EditorScene['pitchBands'];
  area: EditorScene['geometry']['layout']['roll'];
  notePaletteLength: number;
}>;

const PianoRollRegion = memo(function PianoRollRegion({
  data,
  pitchRows,
  pitchBands,
  area,
  notePaletteLength,
}: PianoRollProps) {
  return (
    <g className="piano-roll-region" data-testid="piano-roll-area">
      {pitchRows.map((row) => (
        <rect
          key={`row-${row.midi}`}
          className={`piano-row ${
            row.black ? 'piano-row--dark' : 'piano-row--light'
          }`}
          data-midi={row.midi}
          x={row.rect.x}
          y={row.rect.y}
          width={row.rect.width}
          height={row.rect.height}
        />
      ))}
      <PitchBands
        bands={pitchBands}
        area={area}
        notePaletteLength={notePaletteLength}
        name="roll"
      />
      <g transform={`translate(0 ${area.y})`}>
        {data.gridLines.map((line) => (
          <line
            key={`${line.kind}-${line.tick}`}
            className={`roll-grid-line roll-grid-line--${line.kind}`}
            x1={line.x}
            x2={line.x}
            y1={0}
            y2={area.height}
          />
        ))}
      </g>
      {data.notes.map((note) => (
        <g
          key={note.id}
          className={`piano-note ${note.active ? 'piano-note--active' : ''} ${
            note.selected ? 'piano-note--selected' : ''
          }`}
          data-midi={note.midi}
          data-editable={note.editable}
          data-note-id={note.id}
          data-selected={note.selected}
          aria-label={note.label}
          style={noteColorStyle(note.colorIndex, notePaletteLength)}
        >
          <rect
            className="piano-note-shape"
            data-midi={note.midi}
            data-note-id={note.id}
            x={note.rect.x}
            y={note.rect.y}
            width={note.rect.width}
            height={note.rect.height}
          />
        </g>
      ))}
      {data.marquee !== null && (
        <rect className="marquee-rect" {...data.marquee} />
      )}
      {data.preview !== null && (
        <g
          className={`piano-preview ${
            data.preview.valid ? '' : 'piano-preview--invalid'
          }`}
          data-midi={data.preview.midi ?? undefined}
          aria-label={`プレビュー ${data.preview.lengthLabel} ${data.preview.endLabel}`}
          style={noteColorStyle(data.preview.colorIndex, notePaletteLength)}
        >
          <rect
            className="piano-preview-shape"
            x={data.preview.rect.x}
            y={data.preview.rect.y}
            width={data.preview.rect.width}
            height={data.preview.rect.height}
          />
          {!data.preview.valid && (
            <path
              className="piano-preview-invalid-mark"
              d={`M ${data.preview.rect.x - 4} ${data.preview.rect.y + data.preview.rect.height / 2 - 4} l 8 8 m 0 -8 l -8 8`}
            />
          )}
        </g>
      )}
    </g>
  );
});

type TimeAxisProps = Readonly<{
  bars: EditorScene['ruler']['bars'];
  area: EditorScene['geometry']['layout']['ruler'];
}>;

const TimeAxisRegion = memo(function TimeAxisRegion({
  bars,
  area,
}: TimeAxisProps) {
  return (
    <g className="time-axis-region" data-testid="time-axis-area">
      <rect
        className="time-axis-background"
        x={area.x}
        y={area.y}
        width={area.width}
        height={area.height}
      />
      <g transform={`translate(0 ${area.y})`}>
        {bars.map((bar) => (
          <g key={`bar-${bar.tick}`}>
            <line
              className="time-axis-bar"
              x1={bar.x}
              x2={bar.x}
              y1={0}
              y2={area.height}
            />
            {bar.label !== null && (
              <text className="time-axis-label" x={bar.x} y={0}>
                {bar.label}
              </text>
            )}
          </g>
        ))}
      </g>
    </g>
  );
});

type HeadProps = Readonly<{
  editHead: EditorScene['editHead'];
  playHeadX: EditorScene['playHeadX'];
  area: EditorScene['geometry']['layout']['roll'];
}>;

const HeadOverlay = memo(function HeadOverlay({
  editHead,
  playHeadX,
  area,
}: HeadProps) {
  return (
    <g className="head-overlay" data-testid="head-overlay">
      <g transform={`translate(0 ${area.y})`}>
        <line
          className="edit-head-line"
          x1={editHead.x}
          x2={editHead.x}
          y1={0}
          y2={area.height}
        />
        {playHeadX !== null && (
          <line
            className="play-head-line"
            x1={playHeadX}
            x2={playHeadX}
            y1={0}
            y2={area.height}
          />
        )}
      </g>
    </g>
  );
});

function containsPoint(
  rect: Readonly<{ x: number; y: number; width: number; height: number }>,
  point: Readonly<{ x: number; y: number }>,
): boolean {
  return (
    point.x >= rect.x &&
    point.x < rect.x + rect.width &&
    point.y >= rect.y &&
    point.y < rect.y + rect.height
  );
}

function areaAtPoint(
  scene: EditorScene,
  point: Readonly<{ x: number; y: number }>,
): EditorArea | null {
  const { layout } = scene.geometry;
  if (containsPoint(layout.tonnetz, point)) return 'tonnetz';
  if (containsPoint(layout.keyboard, point)) return 'keyboard';
  if (containsPoint(layout.roll, point)) return 'roll';
  if (containsPoint(layout.ruler, point)) return 'ruler';
  return null;
}

export const EditorView = memo(function EditorView({
  scene,
  onIntent,
  viewConfig,
  notePaletteLength,
}: EditorViewProps) {
  const { layout } = scene.geometry;
  const svgRef = useRef<SVGSVGElement>(null);
  const pointFromEvent = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return Object.freeze({
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    });
  };

  useEffect(() => {
    const svg = svgRef.current;
    if (svg === null) return;

    const onWheel = (event: WheelEvent) => {
      const bounds = svg.getBoundingClientRect();
      const point = {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      };
      const area = areaAtPoint(scene, point);
      if (area !== 'tonnetz' && area !== 'keyboard' && area !== 'roll') {
        return;
      }
      event.preventDefault();

      if (event.ctrlKey) {
        if (area === 'roll' && !event.shiftKey) {
          onIntent({
            type: 'zoom-time',
            factor:
              viewConfig.zoomWheelBase **
              (-event.deltaY / viewConfig.zoomWheelDelta),
            anchorX: point.x,
          });
        } else {
          const delta = event.deltaY === 0 ? event.deltaX : event.deltaY;
          onIntent({
            type: 'zoom-pitch',
            factor:
              viewConfig.zoomWheelBase ** (-delta / viewConfig.zoomWheelDelta),
            anchorY: point.y,
          });
        }
        return;
      }

      if (event.shiftKey || event.deltaX !== 0) {
        const deltaX = event.shiftKey
          ? event.deltaY === 0
            ? event.deltaX
            : event.deltaY
          : event.deltaX;
        if (area === 'roll') onIntent({ type: 'scroll-time', deltaX });
        if (area === 'tonnetz')
          onIntent({ type: 'pan-tonnetz', deltaX: -deltaX });
        return;
      }

      onIntent({ type: 'scroll-pitch', deltaY: event.deltaY });
    };

    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [onIntent, scene, viewConfig.zoomWheelBase, viewConfig.zoomWheelDelta]);

  return (
    <svg
      ref={svgRef}
      className="editor-svg"
      role="img"
      aria-label="Tonnetz Roll エディタ"
      style={{ touchAction: 'none', userSelect: 'none' }}
      onPointerDown={(event) => {
        if ((event.button !== 0 && event.button !== 2) || !event.isPrimary)
          return;
        const point = pointFromEvent(event);
        const area = areaAtPoint(scene, point);
        if (area === null) return;
        if (event.button === 2 && area !== 'roll') return;
        event.currentTarget.setPointerCapture(event.pointerId);
        onIntent({
          type: 'pointer-down',
          area,
          point,
          pointerId: event.pointerId,
          button: event.button === 2 ? 'right' : 'left',
          modifiers: {
            ctrl: event.ctrlKey || event.metaKey,
            shift: event.shiftKey,
            alt: event.altKey,
          },
        });
      }}
      onPointerMove={(event) => {
        if (event.button === 2) {
          onIntent({ type: 'cancel-gesture', reason: 'right-button' });
          return;
        }
        onIntent({
          type: 'pointer-move',
          pointerId: event.pointerId,
          point: pointFromEvent(event),
          modifiers: {
            ctrl: event.ctrlKey || event.metaKey,
            shift: event.shiftKey,
            alt: event.altKey,
          },
        });
      }}
      onPointerUp={(event) => {
        onIntent({
          type: 'pointer-up',
          pointerId: event.pointerId,
          point: pointFromEvent(event),
          modifiers: {
            ctrl: event.ctrlKey || event.metaKey,
            shift: event.shiftKey,
            alt: event.altKey,
          },
        });
      }}
      onContextMenu={(event) => event.preventDefault()}
      onPointerCancel={() =>
        onIntent({ type: 'cancel-gesture', reason: 'pointer-cancel' })
      }
      onLostPointerCapture={() =>
        onIntent({ type: 'cancel-gesture', reason: 'capture-lost' })
      }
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
      <g clipPath="url(#tonnetz-clip)">
        <TonnetzRegion
          data={scene.tonnetz}
          pitchRows={scene.pitchRows}
          pitchBands={scene.pitchBands}
          area={layout.tonnetz}
          notePaletteLength={notePaletteLength}
        />
      </g>
      <g clipPath="url(#keyboard-clip)">
        <KeyboardRegion
          data={scene.keyboard}
          pitchBands={scene.pitchBands}
          area={layout.keyboard}
          notePaletteLength={notePaletteLength}
        />
      </g>
      <g clipPath="url(#roll-clip)">
        <PianoRollRegion
          data={scene.roll}
          pitchRows={scene.pitchRows}
          pitchBands={scene.pitchBands}
          area={layout.roll}
          notePaletteLength={notePaletteLength}
        />
        <HeadOverlay
          editHead={scene.editHead}
          playHeadX={scene.playHeadX}
          area={layout.roll}
        />
      </g>
      <g clipPath="url(#ruler-clip)">
        <TimeAxisRegion bars={scene.ruler.bars} area={layout.ruler} />
      </g>
      {scene.roll.preview !== null && (
        <text
          className={`piano-preview-label ${scene.roll.preview.valid ? '' : 'piano-preview-label--invalid'}`}
          x={scene.roll.preview.labelPosition.x}
          y={scene.roll.preview.labelPosition.y}
          aria-label={`プレビュー ${scene.roll.preview.lengthLabel} ${scene.roll.preview.endLabel}`}
        >
          {scene.roll.preview.lengthLabel} · {scene.roll.preview.endLabel}
        </text>
      )}
    </svg>
  );
});
