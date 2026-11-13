import { memo } from 'react';
import type { EditorScene } from '../../application/scene';
import { noteColorStyle, oklchCss } from '../theme';
import { PitchBands } from './PitchBands';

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

type PianoRollProps = Readonly<{
  data: EditorScene['roll'];
  pitchRows: EditorScene['pitchRows'];
  pitchBands: EditorScene['pitchBands'];
  area: EditorScene['geometry']['layout']['roll'];
}>;

export const PianoRollRegion = memo(function PianoRollRegion({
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
                className="piano-preview-shape"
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

type HeadProps = Readonly<{
  editHead: EditorScene['editHead'];
  playHeadX: EditorScene['playHeadX'];
  area: EditorScene['geometry']['layout']['roll'];
}>;

export const HeadOverlay = memo(function HeadOverlay({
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

export function PianoPreviewLabel({
  label,
}: Readonly<{ label: NonNullable<EditorScene['roll']['previewLabel']> }>) {
  return (
    <text
      className={`piano-preview-label ${label.valid ? '' : 'piano-preview-label--invalid'}`}
      x={label.position.x}
      y={label.position.y}
      aria-label={`プレビュー ${label.lengthLabel} ${label.endLabel}`}
    >
      {label.lengthLabel} · {label.endLabel}
    </text>
  );
}
