import { resolveNoteStyle } from '../application/config';
import type {
  NoteStyle,
  OklchValue,
  PointerEditingPreferences,
  ResolvedAppearance,
} from '../application/config';
import { noteColorStyle } from './theme';

type DiagramProps = Readonly<{
  appearance: ResolvedAppearance;
  trackColor: OklchValue | null;
  velocity: number;
}>;

type OverlapExample = Readonly<{
  id: 'back' | 'front';
  existing: readonly [number, number];
  edited: readonly [number, number];
}>;

const OVERLAP_EXAMPLES: readonly OverlapExample[] = [
  { id: 'back', existing: [0, 300], edited: [100, 200] },
  { id: 'front', existing: [100, 300], edited: [0, 200] },
];

function resolveDiagramNoteStyle(
  appearance: ResolvedAppearance,
  trackColor: OklchValue | null,
  velocity: number,
  selected: boolean,
): NoteStyle {
  const resolved = resolveNoteStyle(
    {
      pitchClass: 0,
      inScale: true,
      trackColor,
      velocity,
      selected,
      preview: false,
    },
    appearance,
  );
  if (resolved.ok) return resolved.value;
  return {
    fill: appearance.theme.colors.text,
    outline: appearance.theme.colors.text,
    label: appearance.theme.colors.background,
    opacity: 1,
  };
}
function NoteShape({
  style,
  selected,
  x,
  y,
  width,
  height,
  name,
}: Readonly<{
  style: NoteStyle;
  selected: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  name?: string;
}>) {
  return (
    <g
      className={selected ? 'piano-note--selected' : ''}
      data-note-name={name}
      data-selected={selected}
      style={noteColorStyle(style.fill, style.outline)}
    >
      <rect
        className="piano-note-shape"
        x={x}
        y={y}
        width={width}
        height={height}
        rx="1"
        style={{ fillOpacity: style.opacity }}
      />
    </g>
  );
}
export function SelectionHitDiagram({
  mode,
  appearance,
  trackColor,
  velocity,
}: DiagramProps &
  Readonly<{ mode: PointerEditingPreferences['selectionHit'] }>) {
  const notes = [
    { name: 'A', x: 47, y: 6, width: 45, height: 7 },
    { name: 'B', x: 10, y: 19, width: 160, height: 7 },
    { name: 'C', x: 85, y: 32, width: 78, height: 7 },
  ] as const;
  const selectedNotes = new Set(
    mode === 'intersect'
      ? ['A', 'B', 'C']
      : mode === 'contain'
        ? ['A']
        : ['A', 'C'],
  );
  const selectedStyle = resolveDiagramNoteStyle(
    appearance,
    trackColor,
    velocity,
    true,
  );
  const normalStyle = resolveDiagramNoteStyle(
    appearance,
    trackColor,
    velocity,
    false,
  );
  const description =
    mode === 'intersect'
      ? '範囲と一部が重なるノート: 矩形に触れる3つのノートをすべて選択'
      : mode === 'contain'
        ? '範囲に全体が収まるノート: 矩形に収まるノートだけを選択'
        : '範囲に開始が入るノート: 矩形の中から始まる2つのノートを選択';

  return (
    <div className="editing-selection-diagram">
      <svg viewBox="0 0 190 46" role="img" aria-label={description}>
        <rect className="marquee-rect" x="35" y="3" width="112" height="40" />
        {notes.map((note) => {
          const selected = selectedNotes.has(note.name);
          return (
            <NoteShape
              key={note.name}
              name={note.name}
              selected={selected}
              style={selected ? selectedStyle : normalStyle}
              x={note.x}
              y={note.y}
              width={note.width}
              height={note.height}
            />
          );
        })}
      </svg>
    </div>
  );
}

function overlapResult(
  example: OverlapExample,
  mode: PointerEditingPreferences['overlap'],
): OverlapExample | null {
  if (mode === 'preserve') return example;
  if (mode === 'replace-existing') return null;
  const [existingStart] = example.existing;
  const [editedStart] = example.edited;
  if (existingStart < editedStart)
    return {
      ...example,
      existing: [existingStart, editedStart],
    };
  return {
    ...example,
    edited: [editedStart, existingStart],
  };
}

function OverlapNote({
  range,
  role,
  phase,
  style,
  selected,
  offset,
}: Readonly<{
  range: readonly [number, number];
  role: 'existing' | 'edited';
  phase: 'before' | 'after';
  style: NoteStyle;
  selected: boolean;
  offset: number;
}>) {
  const width = 77;
  const x = offset + (range[0] / 300) * width;
  const end = offset + (range[1] / 300) * width;
  return (
    <g
      className={selected ? 'piano-note--selected' : ''}
      data-role={role}
      data-phase={phase}
      style={noteColorStyle(style.fill, style.outline)}
    >
      <rect
        className="piano-note-shape"
        x={x}
        y={role === 'existing' ? 2 : 12}
        width={end - x}
        height="5"
        rx="0.75"
        style={{ fillOpacity: style.opacity }}
      />
    </g>
  );
}

function OverlapExampleDiagram({
  example,
  mode,
  normalStyle,
  selectedStyle,
}: Readonly<{
  example: OverlapExample;
  mode: PointerEditingPreferences['overlap'];
  normalStyle: NoteStyle;
  selectedStyle: NoteStyle;
}>) {
  const result = overlapResult(example, mode);
  const caption =
    example.id === 'back' ? '後ろから重ねた場合' : '前から重ねた場合';
  const existingName =
    example.id === 'back'
      ? '既存ノートは編集したノートの左にある'
      : '既存ノートは編集したノートの右にある';
  return (
    <figure className="editing-overlap-example" data-example={example.id}>
      <figcaption>{caption}</figcaption>
      <svg
        viewBox="0 0 210 20"
        role="img"
        aria-label={`${caption}。${existingName}。補正前から補正後へ`}
      >
        <OverlapNote
          range={example.existing}
          role="existing"
          phase="before"
          style={normalStyle}
          selected={false}
          offset={2}
        />
        <OverlapNote
          range={example.edited}
          role="edited"
          phase="before"
          style={selectedStyle}
          selected
          offset={2}
        />
        <text
          className="editing-overlap-arrow"
          x="103"
          y="13"
          textAnchor="middle"
        >
          →
        </text>
        {result !== null && result.existing[1] > result.existing[0] && (
          <OverlapNote
            range={result.existing}
            role="existing"
            phase="after"
            style={normalStyle}
            selected={false}
            offset={129}
          />
        )}
        {result !== null && result.edited[1] > result.edited[0] && (
          <OverlapNote
            range={result.edited}
            role="edited"
            phase="after"
            style={selectedStyle}
            selected
            offset={129}
          />
        )}
        {result === null && (
          <OverlapNote
            range={example.edited}
            role="edited"
            phase="after"
            style={selectedStyle}
            selected
            offset={129}
          />
        )}
      </svg>
    </figure>
  );
}

export function OverlapDiagram({
  mode,
  appearance,
  trackColor,
  velocity,
}: DiagramProps & Readonly<{ mode: PointerEditingPreferences['overlap'] }>) {
  const normalStyle = resolveDiagramNoteStyle(
    appearance,
    trackColor,
    velocity,
    false,
  );
  const selectedStyle = resolveDiagramNoteStyle(
    appearance,
    trackColor,
    velocity,
    true,
  );
  return (
    <div
      className="editing-overlap-diagrams"
      role="group"
      aria-label="既存と編集ノートの例"
    >
      {OVERLAP_EXAMPLES.map((example) => (
        <OverlapExampleDiagram
          key={example.id}
          example={example}
          mode={mode}
          normalStyle={normalStyle}
          selectedStyle={selectedStyle}
        />
      ))}
      <div className="editing-overlap-legend" aria-label="図の凡例">
        <span className="editing-overlap-legend-item">
          <svg viewBox="0 0 16 8" aria-hidden="true">
            <NoteShape
              style={normalStyle}
              selected={false}
              x={1}
              y={1}
              width={14}
              height={6}
            />
          </svg>
          既存のノート
        </span>
        <span className="editing-overlap-legend-item">
          <svg viewBox="0 0 16 8" aria-hidden="true">
            <NoteShape
              style={selectedStyle}
              selected
              x={1}
              y={1}
              width={14}
              height={6}
            />
          </svg>
          編集したノート
        </span>
      </div>
    </div>
  );
}
