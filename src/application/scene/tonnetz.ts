import type { LatticeCoord, MidiNote, Project } from '../../core/model';
import { coordToPoint, pointToLattice } from '../../core/geometry';
import type { Point, Rect, TonnetzTransform } from '../../core/geometry';
import type { ViewConfig } from '../config';
import type {
  SceneGlow,
  SceneInput,
  TonnetzEdge,
  TonnetzEdgeKind,
  TonnetzMetrics,
  TonnetzNode,
  ViewGeometry,
} from './types';
import type { SceneStyleResolver } from './style-resolver';
import { pitchClass, midiForPitch } from './scene-common';
import { finiteNonNegative } from './geometry';
import { NOTE_NAMES } from './labels';
import { makePreviewGlow } from './glow';

const LATTICE_EDGES: readonly Readonly<{
  du: number;
  dv: number;
  kind: TonnetzEdgeKind;
}>[] = Object.freeze([
  Object.freeze({ du: 1, dv: 0, kind: 'minor-third' }),
  Object.freeze({ du: 0, dv: 1, kind: 'major-third' }),
  Object.freeze({ du: 1, dv: 1, kind: 'fifth' }),
]);

function pointKey(coord: LatticeCoord): string {
  return `${coord.u},${coord.v}`;
}

function latticeRange(
  transform: TonnetzTransform,
  rect: Rect,
  margin: number,
): Readonly<{ minU: number; maxU: number; minV: number; maxV: number }> | null {
  const left = rect.x - margin;
  const right = rect.x + rect.width + margin;
  const top = rect.y - margin;
  const bottom = rect.y + rect.height + margin;
  const corners = [
    { x: left, y: top },
    { x: right, y: top },
    { x: left, y: bottom },
    { x: right, y: bottom },
  ].map((point) => pointToLattice(transform, point));
  const uValues = corners.map(({ u }) => u);
  const vValues = corners.map(({ v }) => v);
  if (![...uValues, ...vValues].every(Number.isFinite)) return null;
  const minU = Math.ceil(Math.min(...uValues));
  const maxU = Math.floor(Math.max(...uValues));
  const minV = Math.ceil(Math.min(...vValues));
  const maxV = Math.floor(Math.max(...vValues));
  if (![minU, maxU, minV, maxV].every(Number.isSafeInteger)) return null;
  return { minU, maxU, minV, maxV };
}

export function tonnetzMetrics(
  pitchRowHeight: number,
  view: ViewConfig,
): TonnetzMetrics {
  const rowHeight = finiteNonNegative(pitchRowHeight);
  return Object.freeze({
    edgeWidth: rowHeight * finiteNonNegative(view.tonnetzEdgeWidthRatio),
    nodeBorderWidth:
      rowHeight * finiteNonNegative(view.tonnetzNodeBorderWidthRatio),
    ringWidth: rowHeight * finiteNonNegative(view.tonnetzRingWidthRatio),
    labelFontSize: rowHeight * finiteNonNegative(view.tonnetzLabelFontRatio),
  });
}

export function buildTonnetzNodes(
  space: Project['space'],
  geometry: ViewGeometry,
  pitchRowHeight: number,
  view: ViewConfig,
  midiReference: SceneInput['midiReference'],
  glowByMidi: ReadonlyMap<MidiNote, SceneGlow>,
  glowByPitchClass: ReadonlyMap<number, SceneGlow>,
  previewGlow: ReturnType<typeof makePreviewGlow>,
  scalePitchClasses: ReadonlySet<number>,
  styles: SceneStyleResolver,
): readonly TonnetzNode[] {
  const transform = geometry.tonnetz;
  const area = geometry.layout.tonnetz;
  if (transform === null || area.width <= 0 || area.height <= 0) return [];
  const rowHeight = finiteNonNegative(pitchRowHeight);
  const radius = rowHeight * finiteNonNegative(view.tonnetzNodeRadiusRatio);
  const ringRadius =
    radius + rowHeight * finiteNonNegative(view.tonnetzRingGapRatio);
  const metrics = tonnetzMetrics(pitchRowHeight, view);
  const drawnRadius = ringRadius + metrics.ringWidth / 2;
  const showLabel = metrics.labelFontSize >= view.tonnetzLabelMinFontPx;
  const range = latticeRange(transform, area, drawnRadius);
  if (range === null) return [];
  const nodes: TonnetzNode[] = [];

  for (let u = range.minU; u <= range.maxU; u += 1) {
    for (let v = range.minV; v <= range.maxV; v += 1) {
      const coord = Object.freeze({ u, v });
      const center = coordToPoint(transform, coord);
      const nearestX = Math.max(
        area.x,
        Math.min(center.x, area.x + area.width),
      );
      const nearestY = Math.max(
        area.y,
        Math.min(center.y, area.y + area.height),
      );
      const distanceX = center.x - nearestX;
      const distanceY = center.y - nearestY;
      // 円だけで判定すると、領域の端のリングがスクロールの途中で現れたり消えたりする。
      if (
        distanceX * distanceX + distanceY * distanceY >
        drawnRadius * drawnRadius
      ) {
        continue;
      }
      const midi = midiForPitch(
        space,
        { basisId: space.basis.id, coord },
        midiReference,
      );
      if (midi === null) continue;
      const pc = pitchClass(midi);
      const inScale = scalePitchClasses.has(pc);
      const glow = glowByMidi.get(midi) ?? null;
      const subGlow = glowByPitchClass.get(pc) ?? null;
      nodes.push(
        Object.freeze({
          coord,
          midi,
          center,
          radius,
          emphasisRadii: Object.freeze({
            ringRadius,
          }),
          label: showLabel ? (NOTE_NAMES[pc] ?? 'C') : null,
          inScale,
          style: styles.surface({ pitchClass: pc, inScale }, 'tonnetz'),
          glow,
          previewGlow: previewGlow.byMidi.get(midi) ?? null,
          subGlow:
            subGlow === null ? null : Object.freeze({ style: subGlow.style }),
          previewSubGlow: previewGlow.byPitchClass.get(pc) ?? null,
        }),
      );
    }
  }
  return Object.freeze(nodes);
}

function edgeEndpoint(
  space: Project['space'],
  transform: TonnetzTransform,
  coord: LatticeCoord,
  reference: SceneInput['midiReference'],
): Readonly<{ midi: MidiNote | null; point: Point }> {
  const midi = midiForPitch(
    space,
    { basisId: transform.basisId, coord },
    reference,
  );
  return Object.freeze({ midi, point: coordToPoint(transform, coord) });
}

export function buildTonnetzEdges(
  space: Project['space'],
  transform: TonnetzTransform | null,
  nodes: readonly TonnetzNode[],
  midiReference: SceneInput['midiReference'],
): readonly TonnetzEdge[] {
  if (transform === null || nodes.length === 0) return [];
  const edges = new Map<string, TonnetzEdge>();
  for (const node of nodes) {
    for (const direction of LATTICE_EDGES) {
      for (const offset of [0, -1]) {
        const fromCoord = Object.freeze({
          u: node.coord.u + offset * direction.du,
          v: node.coord.v + offset * direction.dv,
        });
        const toCoord = Object.freeze({
          u: fromCoord.u + direction.du,
          v: fromCoord.v + direction.dv,
        });
        if (
          !Number.isSafeInteger(fromCoord.u) ||
          !Number.isSafeInteger(fromCoord.v) ||
          !Number.isSafeInteger(toCoord.u) ||
          !Number.isSafeInteger(toCoord.v)
        ) {
          continue;
        }
        const key = `${pointKey(fromCoord)}>${pointKey(toCoord)}`;
        if (edges.has(key)) continue;
        const from = edgeEndpoint(space, transform, fromCoord, midiReference);
        const to = edgeEndpoint(space, transform, toCoord, midiReference);
        edges.set(
          key,
          Object.freeze({
            kind: direction.kind,
            fromCoord,
            toCoord,
            from: from.point,
            to: to.point,
            fromMidi: from.midi,
            toMidi: to.midi,
          }),
        );
      }
    }
  }
  return Object.freeze([...edges.values()]);
}
