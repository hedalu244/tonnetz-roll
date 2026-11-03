import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CSSProperties, PointerEvent } from 'react';
import type {
  EditorIntent,
  GestureModifiers,
} from '../application/interaction';
import type { OklchValue, ViewConfig } from '../application/config';
import { hitTest, rulerMarkLabelRect } from '../application/scene';
import type { EditorArea, EditorScene } from '../application/scene';
import { ContextMenu } from './ContextMenu';
import { oklchCss } from './theme';

export type EditorViewProps = Readonly<{
  scene: EditorScene;
  gestureActive: boolean;
  onIntent: (intent: EditorIntent) => void;
  viewConfig: ViewConfig;
  dragThresholdPx: number;
  selectionCount: number;
  canPaste: boolean;
}>;

function noteColorStyle(fill: OklchValue, outline?: OklchValue): CSSProperties {
  return {
    '--note-color': oklchCss(fill),
    ...(outline === undefined ? {} : { '--note-outline': oklchCss(outline) }),
  } as CSSProperties;
}

function visibleGlowLabel(
  glow:
    | Readonly<{
        style: Readonly<{
          label: OklchValue;
          fill: OklchValue;
          opacity: number;
        }>;
      }>
    | null
    | undefined,
): OklchValue | undefined {
  return glow && glow.style.opacity > 0 && glow.style.fill.alpha > 0
    ? glow.style.label
    : undefined;
}

function tonnetzMetricsStyle(
  metrics: EditorScene['tonnetz']['metrics'],
): CSSProperties {
  return {
    '--tonnetz-edge-width': `${metrics.edgeWidth}px`,
    '--tonnetz-node-border-width': `${metrics.nodeBorderWidth}px`,
    '--tonnetz-ring-width': `${metrics.ringWidth}px`,
    '--tonnetz-label-font-size': `${metrics.labelFontSize}px`,
  } as CSSProperties;
}

type PitchBandArea = 'tonnetz' | 'keyboard' | 'roll';

type PitchBandsProps = Readonly<{
  bands: EditorScene['pitchBands'];
  area: EditorScene['geometry']['layout'][PitchBandArea];
  name: PitchBandArea;
  keyboardKeys?: EditorScene['keyboard']['keys'];
}>;

const PitchBands = memo(function PitchBands({
  bands,
  area,
  name,
  keyboardKeys,
}: PitchBandsProps) {
  const orderedBands =
    name === 'keyboard' && keyboardKeys !== undefined
      ? [...bands].sort((left, right) => {
          const leftBlack =
            keyboardKeys.find((key) => key.midi === left.midi)?.black ?? false;
          const rightBlack =
            keyboardKeys.find((key) => key.midi === right.midi)?.black ?? false;
          return Number(leftBlack) - Number(rightBlack);
        })
      : bands;
  return orderedBands.map((band) => {
    const keyboardKey =
      name === 'keyboard'
        ? keyboardKeys?.find((key) => key.midi === band.midi)
        : undefined;
    const bandX = keyboardKey?.black ? keyboardKey.rect.x : area.x;
    const bandWidth = keyboardKey?.black ? keyboardKey.rect.width : area.width;
    return (
      <g key={`band-${band.midi}`}>
        {band.glow !== null && (
          <rect
            className={`pitch-band pitch-band--${name}${keyboardKey?.black ? ' pitch-band--keyboard-black' : ''}`}
            data-band-midi={band.midi}
            data-band-area={name}
            data-glow={band.glow.level}
            x={bandX}
            y={band.y}
            width={bandWidth}
            height={band.height}
            style={{
              fill: oklchCss(band.glow.style.fill),
              opacity:
                name === 'keyboard'
                  ? band.glow.style.opacity
                  : band.glow.style.backgroundOpacity,
            }}
          />
        )}
        {band.previewGlow !== null && (
          <rect
            className={`pitch-band pitch-band--${name}${keyboardKey?.black ? ' pitch-band--keyboard-black' : ''}`}
            data-band-midi={band.midi}
            data-band-area={name}
            data-glow="preview"
            x={bandX}
            y={band.y}
            width={bandWidth}
            height={band.height}
            style={{
              fill: oklchCss(band.previewGlow.style.fill),
              opacity:
                name === 'keyboard'
                  ? band.previewGlow.style.opacity
                  : band.previewGlow.style.backgroundOpacity,
            }}
          />
        )}
      </g>
    );
  });
});

type PianoRowsProps = Readonly<{
  rows: EditorScene['pitchRows'];
}>;

const PianoRows = memo(function PianoRows({ rows }: PianoRowsProps) {
  return rows.flatMap((row) => [
    <rect
      key={`row-${row.midi}`}
      className="piano-row"
      data-midi={row.midi}
      x={row.rect.x}
      y={row.rect.y}
      width={row.rect.width}
      height={row.rect.height}
      style={{ fill: 'none' }}
    />,
    ...row.colorSegments.flatMap((segment) => [
      <rect
        key={`row-fill-${row.midi}-${segment.from}-${segment.to}`}
        className={`piano-row-segment ${
          segment.inScale ? 'piano-row--light' : 'piano-row--dark'
        }`}
        data-midi={row.midi}
        data-in-scale={segment.inScale}
        x={segment.rect.x}
        y={segment.rect.y}
        width={segment.rect.width}
        height={segment.rect.height}
        style={{
          fill: oklchCss(segment.style.fill),
          fillOpacity: segment.style.opacity,
          stroke: 'none',
        }}
      />,
    ]),
  ]);
});

type TonnetzRowsProps = Readonly<{
  rows: EditorScene['pitchRows'];
  area: EditorScene['geometry']['layout']['tonnetz'];
}>;

const TonnetzRows = memo(function TonnetzRows({
  rows,
  area,
}: TonnetzRowsProps) {
  return rows.flatMap((row) => [
    <rect
      key={`row-${row.midi}`}
      className={`tonnetz-row ${
        row.inScale ? 'piano-row--light' : 'piano-row--dark'
      }`}
      data-midi={row.midi}
      x={area.x}
      y={row.rect.y}
      width={area.width}
      height={row.height}
      style={{ fill: oklchCss(row.style.fill), fillOpacity: row.style.opacity }}
    />,
  ]);
});

type RollGridLinesProps = Readonly<{
  lines: EditorScene['roll']['gridLines'];
  area: EditorScene['geometry']['layout']['roll'];
}>;

const RollGridLines = memo(function RollGridLines({
  lines,
  area,
}: RollGridLinesProps) {
  return (
    <g transform={`translate(0 ${area.y})`}>
      {lines.map((line) => (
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
  );
});

type TonnetzEdgesProps = Readonly<{
  edges: EditorScene['tonnetz']['edges'];
}>;

const TonnetzEdges = memo(function TonnetzEdges({ edges }: TonnetzEdgesProps) {
  return edges.map((edge) => (
    <line
      key={`${edge.kind}:${edge.fromCoord.u},${edge.fromCoord.v}:${edge.toCoord.u},${edge.toCoord.v}`}
      className={`tonnetz-edge tonnetz-edge--${edge.kind}`}
      x1={edge.from.x}
      y1={edge.from.y}
      x2={edge.to.x}
      y2={edge.to.y}
    />
  ));
});

type TonnetzNodeShapeProps = Readonly<{
  node: EditorScene['tonnetz']['nodes'][number];
}>;

const TonnetzNodeShape = memo(function TonnetzNodeShape({
  node,
}: TonnetzNodeShapeProps) {
  return (
    <g
      role="group"
      aria-label={`MIDI ${node.midi} のノード、座標 ${node.coord.u},${node.coord.v}`}
      className="tonnetz-node"
      data-midi={node.midi}
      data-in-scale={node.inScale}
      data-coord={`${node.coord.u},${node.coord.v}`}
      data-glow={node.glow?.level}
      data-preview-glow={node.previewGlow === null ? undefined : 'true'}
      data-sub-glow={node.subGlow === null ? undefined : 'true'}
      data-preview-sub-glow={node.previewSubGlow === null ? undefined : 'true'}
    >
      <circle
        className="tonnetz-node-base"
        data-midi={node.midi}
        cx={node.center.x}
        cy={node.center.y}
        r={node.radius}
        style={{
          fill: oklchCss(node.style.fill),
          fillOpacity: node.style.opacity,
        }}
      />
      {node.glow !== null && (
        <circle
          className="tonnetz-node-active-glow"
          cx={node.center.x}
          cy={node.center.y}
          r={node.radius}
          style={{
            fill: oklchCss(node.glow.style.fill),
            fillOpacity: node.glow.style.opacity,
          }}
        />
      )}
      {node.previewGlow !== null && (
        <circle
          className="tonnetz-node-preview-glow"
          cx={node.center.x}
          cy={node.center.y}
          r={node.radius}
          style={{
            fill: oklchCss(node.previewGlow.style.fill),
            fillOpacity: node.previewGlow.style.opacity,
          }}
        />
      )}
      {node.subGlow !== null && (
        <circle
          className="tonnetz-node-sub-glow-outline"
          cx={node.center.x}
          cy={node.center.y}
          r={node.emphasisRadii.ringRadius}
          style={{
            stroke: oklchCss(node.subGlow.style.fill),
            strokeOpacity: node.subGlow.style.opacity,
          }}
        />
      )}
      {node.previewSubGlow !== null && (
        <circle
          className="tonnetz-node-preview-sub-glow-outline"
          cx={node.center.x}
          cy={node.center.y}
          r={node.emphasisRadii.ringRadius}
          style={{
            stroke: oklchCss(node.previewSubGlow.style.fill),
            strokeOpacity: node.previewSubGlow.style.opacity,
          }}
        />
      )}
      {node.label !== null && (
        <text
          className="tonnetz-node-label"
          x={node.center.x}
          y={node.center.y}
          style={{
            fill: oklchCss(
              visibleGlowLabel(node.glow) ??
                visibleGlowLabel(node.previewGlow) ??
                node.style.label,
            ),
          }}
        >
          {node.label}
        </text>
      )}
    </g>
  );
});

type KeyboardKeysProps = Readonly<{
  keys: EditorScene['keyboard']['keys'];
}>;

const KeyboardKeys = memo(function KeyboardKeys({ keys }: KeyboardKeysProps) {
  return keys.map((key) => (
    <g
      key={key.midi}
      role="group"
      aria-label={`MIDI ${key.midi} の鍵盤`}
      className={`keyboard-key ${key.black ? 'keyboard-key--black' : 'keyboard-key--white'}`}
      data-midi={key.midi}
      data-in-scale={key.inScale}
    >
      <rect
        className="keyboard-key-shape"
        data-midi={key.midi}
        x={key.rect.x}
        y={key.rect.y}
        width={key.rect.width}
        height={key.rect.height}
        style={{
          fill: oklchCss(key.style.fill),
          fillOpacity: key.style.opacity,
        }}
      />
      <rect
        className="keyboard-key-center"
        data-midi={key.midi}
        {...key.centerRect}
      />
    </g>
  ));
});

type KeyboardLabelsProps = Readonly<{
  keys: EditorScene['keyboard']['keys'];
  bands: EditorScene['pitchBands'];
}>;

const KeyboardLabels = memo(function KeyboardLabels({
  keys,
  bands,
}: KeyboardLabelsProps) {
  return keys.map(
    (key) =>
      key.label !== null && (
        <text
          key={`label-${key.midi}`}
          className="keyboard-key-label"
          data-midi={key.midi}
          x={key.rect.x}
          y={key.centerY}
          style={{
            fill: oklchCss(
              visibleGlowLabel(
                bands.find((band) => band.midi === key.midi)?.glow,
              ) ??
                visibleGlowLabel(
                  bands.find((band) => band.midi === key.midi)?.previewGlow,
                ) ??
                key.style.label,
            ),
          }}
        >
          {key.label}
        </text>
      ),
  );
});

type PianoNoteProps = Readonly<{
  note: EditorScene['roll']['notes'][number];
}>;

const PianoNote = memo(function PianoNote({ note }: PianoNoteProps) {
  const firstSegment = note.colorSegments[0];
  const style = noteColorStyle(
    firstSegment?.style.fill ?? note.outline,
    note.outline,
  );
  return (
    <g
      className={`piano-note ${note.active ? 'piano-note--active' : ''} ${
        note.selected ? 'piano-note--selected' : ''
      }`}
      data-midi={note.midi}
      data-editable={note.editable}
      data-note-id={note.id}
      data-selected={note.selected}
      aria-label={note.label}
      style={style}
    >
      {note.colorSegments.length > 1 &&
        note.colorSegments.map((segment) => (
          <rect
            key={`${segment.from}-${segment.to}`}
            className="piano-note-segment"
            data-note-id={note.id}
            x={segment.rect.x}
            y={segment.rect.y}
            width={segment.rect.width}
            height={segment.rect.height}
            style={{
              fill: oklchCss(segment.style.fill),
              fillOpacity: segment.style.opacity,
            }}
          />
        ))}
      <rect
        className="piano-note-shape"
        data-midi={note.midi}
        data-note-id={note.id}
        x={note.rect.x}
        y={note.rect.y}
        width={note.rect.width}
        height={note.rect.height}
        style={
          note.colorSegments.length > 1
            ? { fill: 'none' }
            : { fillOpacity: firstSegment?.style.opacity ?? 1 }
        }
      />
    </g>
  );
});

type TonnetzProps = Readonly<{
  data: EditorScene['tonnetz'];
  pitchRows: EditorScene['pitchRows'];
  pitchBands: EditorScene['pitchBands'];
  area: EditorScene['geometry']['layout']['tonnetz'];
}>;

const TonnetzRegion = memo(function TonnetzRegion({
  data,
  pitchRows,
  pitchBands,
  area,
}: TonnetzProps) {
  return (
    <g
      className="tonnetz-region"
      data-testid="tonnetz-area"
      style={tonnetzMetricsStyle(data.metrics)}
    >
      <TonnetzRows rows={pitchRows} area={area} />
      <PitchBands bands={pitchBands} area={area} name="tonnetz" />
      <TonnetzEdges edges={data.edges} />
      {data.nodes.map((node) => (
        <TonnetzNodeShape key={`${node.coord.u},${node.coord.v}`} node={node} />
      ))}
    </g>
  );
});

type KeyboardProps = Readonly<{
  data: EditorScene['keyboard'];
  pitchBands: EditorScene['pitchBands'];
  area: EditorScene['geometry']['layout']['keyboard'];
}>;

const KeyboardRegion = memo(function KeyboardRegion({
  data,
  pitchBands,
  area,
}: KeyboardProps) {
  return (
    <g className="keyboard-region" data-testid="keyboard-area">
      <KeyboardKeys keys={data.keys} />
      <PitchBands
        bands={pitchBands}
        area={area}
        name="keyboard"
        keyboardKeys={data.keys}
      />
      <KeyboardLabels keys={data.keys} bands={pitchBands} />
    </g>
  );
});

type PianoRollProps = Readonly<{
  data: EditorScene['roll'];
  pitchRows: EditorScene['pitchRows'];
  pitchBands: EditorScene['pitchBands'];
  area: EditorScene['geometry']['layout']['roll'];
}>;

const PianoRollRegion = memo(function PianoRollRegion({
  data,
  pitchRows,
  pitchBands,
  area,
}: PianoRollProps) {
  return (
    <g className="piano-roll-region" data-testid="piano-roll-area">
      <PianoRows rows={pitchRows} />
      <PitchBands bands={pitchBands} area={area} name="roll" />
      <RollGridLines lines={data.gridLines} area={area} />
      {data.notes.map((note) => (
        <PianoNote key={note.id} note={note} />
      ))}
      {data.marquee !== null && (
        <rect className="marquee-rect" {...data.marquee} />
      )}
      {data.previews.map((preview, index) => (
        <g
          key={`preview-${index}`}
          className={`piano-preview ${preview.valid ? '' : 'piano-preview--invalid'}`}
          data-midi={preview.midi ?? undefined}
          data-track-id={preview.trackId}
        >
          {preview.colorSegments.length === 0 ? (
            <rect
              className="piano-preview-shape"
              x={preview.rect.x}
              y={preview.rect.y}
              width={preview.rect.width}
              height={preview.rect.height}
            />
          ) : (
            preview.colorSegments.map((segment) => (
              <rect
                key={`${segment.from}-${segment.to}`}
                className="piano-preview-shape piano-preview-segment"
                x={segment.rect.x}
                y={segment.rect.y}
                width={segment.rect.width}
                height={segment.rect.height}
                style={{
                  fill: oklchCss(segment.style.fill),
                  fillOpacity: segment.style.opacity,
                }}
              />
            ))
          )}
          {!preview.valid && (
            <path
              className="piano-preview-invalid-mark"
              d={`M ${preview.rect.x - 4} ${preview.rect.y + preview.rect.height / 2 - 4} l 8 8 m 0 -8 l -8 8`}
            />
          )}
        </g>
      ))}
    </g>
  );
});

type VelocityProps = Readonly<{
  data: NonNullable<EditorScene['velocity']>;
  preview: EditorScene['velocityPreview'];
}>;

const VelocityRegion = memo(function VelocityRegion({
  data,
  preview,
}: VelocityProps) {
  return (
    <g className="velocity-lane" data-testid="velocity-lane-area">
      <rect className="velocity-lane-background" {...data.area} />
      {data.stems.map((stem) => (
        <g
          key={stem.id}
          className={`velocity-stem ${stem.selected ? 'velocity-stem--selected' : ''}`}
          data-testid="velocity-stem"
          data-note-id={stem.id}
          data-selected={stem.selected}
          data-editable={stem.editable}
          data-velocity={stem.velocity}
          style={
            {
              '--note-color': oklchCss(stem.style.fill),
              opacity: stem.style.opacity,
            } as CSSProperties
          }
        >
          <g className={stem.editable ? '' : 'velocity-stem--locked'}>
            <line
              className="velocity-stem-line"
              x1={stem.x}
              x2={stem.x}
              y1={stem.y}
              y2={data.area.y + data.area.height}
            />
            <circle
              className="velocity-stem-cap"
              cx={stem.x}
              cy={stem.y}
              r={3}
            />
            {preview.has(stem.id) && (
              <text
                className="velocity-stem-label"
                x={stem.x + 4}
                y={Math.max(data.area.y + 11, stem.y - 4)}
                aria-label={`ベロシティ ${stem.velocity}`}
              >
                {stem.velocity}
              </text>
            )}
          </g>
        </g>
      ))}
    </g>
  );
});

type TimeAxisProps = Readonly<{
  bars: EditorScene['ruler']['bars'];
  marks: EditorScene['ruler']['marks'];
  loop: EditorScene['ruler']['loop'];
  area: EditorScene['geometry']['layout']['ruler'];
}>;

const TimeAxisRegion = memo(function TimeAxisRegion({
  bars,
  marks,
  loop,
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
      {loop !== null && (
        <rect
          className={`time-axis-loop ${loop.enabled ? 'time-axis-loop--enabled' : ''}`}
          data-testid="loop-range"
          data-enabled={loop.enabled}
          x={loop.x}
          y={area.y}
          width={loop.width}
          height={area.height}
          pointerEvents="none"
        />
      )}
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
              <text className="time-axis-label" x={bar.x} y={area.height - 12}>
                {bar.label}
              </text>
            )}
          </g>
        ))}
        {marks.map((mark) => {
          const label = rulerMarkLabelRect(marks, area, mark);
          return (
            <text
              key={`${mark.kind}-${mark.tick}`}
              className="time-axis-mark"
              data-testid="time-axis-mark"
              data-kind={mark.kind}
              data-tick={mark.tick}
              x={label.x + label.width / 2}
              y={10}
              textAnchor="middle"
              pointerEvents="none"
            >
              {mark.label}
            </text>
          );
        })}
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
  if (containsPoint(layout.velocity, point)) return 'velocity';
  if (containsPoint(layout.ruler, point)) return 'ruler';
  return null;
}

export const EditorView = memo(function EditorView({
  scene,
  gestureActive,
  onIntent,
  viewConfig,
  dragThresholdPx,
  selectionCount,
  canPaste,
}: EditorViewProps) {
  const { layout } = scene.geometry;
  const svgRef = useRef<SVGSVGElement>(null);
  const rightPress = useRef<{
    pointerId: number;
    point: Readonly<{ x: number; y: number }>;
    dragged: boolean;
    released: boolean;
  } | null>(null);
  const middlePan = useRef<{
    pointerId: number;
    area: 'tonnetz' | 'keyboard' | 'roll';
    point: Readonly<{ x: number; y: number }>;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<Readonly<{
    x: number;
    y: number;
  }> | null>(null);
  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  const pointFromEvent = (event: {
    clientX: number;
    clientY: number;
    currentTarget: SVGSVGElement;
  }) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return Object.freeze({
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    });
  };
  const modifiersFromEvent = (
    event: Pick<
      PointerEvent<SVGSVGElement>,
      'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'
    >,
  ): GestureModifiers => ({
    ctrl: event.ctrlKey || event.metaKey,
    shift: event.shiftKey,
    alt: event.altKey,
  });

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
      if (
        area !== 'tonnetz' &&
        area !== 'keyboard' &&
        area !== 'roll' &&
        area !== 'velocity'
      ) {
        return;
      }
      event.preventDefault();

      if (event.ctrlKey) {
        if ((area === 'roll' || area === 'velocity') && !event.shiftKey) {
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
        if (area === 'roll' || area === 'velocity')
          onIntent({ type: 'scroll-time', deltaX });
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
        if (!event.isPrimary) return;
        const point = pointFromEvent(event);
        const area = areaAtPoint(scene, point);
        if (area === null) return;
        if (event.button === 1) {
          if (area !== 'tonnetz' && area !== 'keyboard' && area !== 'roll')
            return;
          event.preventDefault();
          rightPress.current = null;
          middlePan.current = { pointerId: event.pointerId, area, point };
          event.currentTarget.setPointerCapture(event.pointerId);
          return;
        }
        if (event.button !== 0 && event.button !== 2) return;
        if (event.button === 2 && area !== 'roll' && area !== 'ruler') return;
        if (event.button === 2 && area === 'roll')
          rightPress.current = {
            pointerId: event.pointerId,
            point,
            dragged: false,
            released: false,
          };
        else rightPress.current = null;
        event.currentTarget.setPointerCapture(event.pointerId);
        onIntent({
          type: 'pointer-down',
          area,
          point,
          pointerId: event.pointerId,
          button: event.button === 2 ? 'right' : 'left',
          modifiers: modifiersFromEvent(event),
        });
      }}
      onPointerMove={(event) => {
        const point = pointFromEvent(event);
        const pan = middlePan.current;
        if (pan !== null && pan.pointerId === event.pointerId) {
          const deltaX = pan.point.x - point.x;
          const deltaY = pan.point.y - point.y;
          if (pan.area === 'roll' && deltaX !== 0)
            onIntent({ type: 'scroll-time', deltaX });
          if (deltaY !== 0) onIntent({ type: 'scroll-pitch', deltaY });
          middlePan.current = { ...pan, point };
          return;
        }
        const press = rightPress.current;
        if (press !== null && press.pointerId === event.pointerId) {
          if (
            Math.hypot(point.x - press.point.x, point.y - press.point.y) >
            dragThresholdPx
          )
            press.dragged = true;
        }
        if (!gestureActive) {
          const point = pointFromEvent(event);
          const area = areaAtPoint(scene, point);
          const hit =
            area === 'roll' || area === 'velocity'
              ? hitTest(scene, area, point)
              : null;
          event.currentTarget.style.cursor =
            hit?.kind === 'velocity-stem'
              ? 'ns-resize'
              : hit?.kind !== 'note'
                ? ''
                : hit.zone === 'body'
                  ? 'move'
                  : 'ew-resize';
        }
        onIntent({
          type: 'pointer-move',
          pointerId: event.pointerId,
          point,
          modifiers: modifiersFromEvent(event),
        });
      }}
      onPointerUp={(event) => {
        if (middlePan.current?.pointerId === event.pointerId) {
          middlePan.current = null;
          return;
        }
        if (
          event.button === 2 &&
          rightPress.current?.pointerId === event.pointerId
        ) {
          rightPress.current.released = true;
          const point = pointFromEvent(event);
          if (
            Math.hypot(
              point.x - rightPress.current.point.x,
              point.y - rightPress.current.point.y,
            ) > dragThresholdPx
          )
            rightPress.current.dragged = true;
        }
        onIntent({
          type: 'pointer-up',
          pointerId: event.pointerId,
          point: pointFromEvent(event),
          modifiers: modifiersFromEvent(event),
        });
      }}
      onDoubleClick={(event) => {
        const point = pointFromEvent(event);
        if (areaAtPoint(scene, point) === 'roll')
          onIntent({ type: 'note-double-click', point });
      }}
      onAuxClick={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        const press = rightPress.current;
        const point = pointFromEvent(event);
        if (
          areaAtPoint(scene, point) === 'roll' &&
          press !== null &&
          press.released &&
          !press.dragged &&
          Math.hypot(point.x - press.point.x, point.y - press.point.y) <=
            dragThresholdPx
        ) {
          onIntent({ type: 'select-note-at', point });
          setContextMenu({ x: event.clientX, y: event.clientY });
        } else {
          setContextMenu(null);
        }
        rightPress.current = null;
      }}
      onPointerCancel={() => {
        if (middlePan.current !== null) middlePan.current = null;
        else onIntent({ type: 'cancel-gesture', reason: 'pointer-cancel' });
        rightPress.current = null;
      }}
      onLostPointerCapture={() => {
        if (middlePan.current !== null) middlePan.current = null;
        else onIntent({ type: 'cancel-gesture', reason: 'capture-lost' });
      }}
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
      <g clipPath="url(#tonnetz-clip)">
        <TonnetzRegion
          data={scene.tonnetz}
          pitchRows={scene.pitchRows}
          pitchBands={scene.pitchBands}
          area={layout.tonnetz}
        />
      </g>
      <g clipPath="url(#keyboard-clip)">
        <KeyboardRegion
          data={scene.keyboard}
          pitchBands={scene.pitchBands}
          area={layout.keyboard}
        />
      </g>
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
            preview={scene.velocityPreview}
          />
        </g>
      )}
      <g clipPath="url(#ruler-clip)">
        <TimeAxisRegion
          bars={scene.ruler.bars}
          marks={scene.ruler.marks}
          loop={scene.ruler.loop}
          area={layout.ruler}
        />
      </g>
      {scene.roll.previewLabel !== null && (
        <text
          className={`piano-preview-label ${scene.roll.previewLabel.valid ? '' : 'piano-preview-label--invalid'}`}
          x={scene.roll.previewLabel.position.x}
          y={scene.roll.previewLabel.position.y}
          aria-label={`プレビュー ${scene.roll.previewLabel.lengthLabel} ${scene.roll.previewLabel.endLabel}`}
        >
          {scene.roll.previewLabel.lengthLabel} ·{' '}
          {scene.roll.previewLabel.endLabel}
        </text>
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
