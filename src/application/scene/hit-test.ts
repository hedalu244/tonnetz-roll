import type { Point, Rect } from '../../core/geometry';
import type {
  EditorArea,
  EditorScene,
  Hit,
  KeyboardKey,
  PitchRow,
  RulerMark,
  TonnetzNode,
  VelocityStem,
  ViewGeometry,
} from './types';
import { contains } from './geometry';

function areaRect(geometry: ViewGeometry, area: EditorArea): Rect {
  return geometry.layout[area];
}

function hitTestTonnetz(
  nodes: readonly TonnetzNode[],
  point: Point,
): Hit | null {
  let nearest: TonnetzNode | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const node of nodes) {
    const dx = point.x - node.center.x;
    const dy = point.y - node.center.y;
    const distance = dx * dx + dy * dy;
    if (distance > node.radius * node.radius || distance >= nearestDistance)
      continue;
    nearest = node;
    nearestDistance = distance;
  }
  return nearest === null
    ? null
    : Object.freeze({
        kind: 'tonnetz-node',
        coord: nearest.coord,
        midi: nearest.midi,
      });
}

function hitTestKeyboard(
  keys: readonly KeyboardKey[],
  point: Point,
): Hit | null {
  const blackKey = keys.find((key) => key.black && contains(key.rect, point));
  if (blackKey !== undefined)
    return Object.freeze({ kind: 'key', midi: blackKey.midi });
  const whiteKey = keys.find((key) => !key.black && contains(key.rect, point));
  return whiteKey === undefined
    ? null
    : Object.freeze({ kind: 'key', midi: whiteKey.midi });
}

function hitTestRuler(marks: readonly RulerMark[], point: Point): Hit {
  const mark = marks
    .filter(({ labelRect }) => contains(labelRect, point))
    .sort(
      (left, right) => Math.abs(point.x - left.x) - Math.abs(point.x - right.x),
    )[0];
  return mark === undefined
    ? Object.freeze({ kind: 'timeline', x: point.x })
    : Object.freeze({ kind: 'timeline-mark', tick: mark.tick });
}

function hitTestVelocity(
  stems: readonly VelocityStem[],
  geometry: ViewGeometry,
  point: Point,
): Hit | null {
  const nearest = stems
    .map((stem, index) => ({
      stem,
      index,
      distance: Math.hypot(point.x - stem.x, point.y - stem.y),
    }))
    .filter(
      ({ stem, distance }) =>
        stem.editable && distance <= geometry.velocityTipHandlePx,
    )
    .sort(
      (left, right) =>
        left.distance - right.distance ||
        Number(right.stem.selected) - Number(left.stem.selected) ||
        right.index - left.index,
    )[0]?.stem;
  return nearest === undefined
    ? null
    : Object.freeze({ kind: 'velocity-stem', id: nearest.id });
}

function noteZoneAtX(
  rect: Rect,
  x: number,
  geometry: ViewGeometry,
): 'body' | 'start' | 'end' {
  const edgeWidth = Math.min(geometry.noteEdgeHandlePx, rect.width / 3);
  if (x < rect.x + edgeWidth)
    return geometry.resizeLeftEnabled ? 'start' : 'body';
  if (x >= rect.x + rect.width - edgeWidth) return 'end';
  return 'body';
}

function hitTestRoll(
  roll: EditorScene['roll'],
  pitchRows: readonly PitchRow[],
  geometry: ViewGeometry,
  point: Point,
): Hit | null {
  const candidates = roll.notes
    .filter(({ rect, editable }) => editable && contains(rect, point))
    .reverse();
  const front = candidates[0];
  if (front !== undefined)
    return Object.freeze({
      kind: 'note',
      id: front.id,
      candidates: Object.freeze(candidates.map(({ id }) => id)),
      zone: noteZoneAtX(front.rect, point.x, geometry),
    });

  const row = pitchRows.find(
    ({ y, height }) => point.y >= y - height / 2 && point.y < y + height / 2,
  );
  return row === undefined
    ? null
    : Object.freeze({ kind: 'roll-background', midi: row.midi, x: point.x });
}

export function hitTest(
  scene: EditorScene,
  area: EditorArea,
  point: Point,
): Hit | null {
  const bounds = areaRect(scene.geometry, area);
  if (!contains(bounds, point)) return null;

  switch (area) {
    case 'tonnetz':
      return hitTestTonnetz(scene.tonnetz.nodes, point);
    case 'keyboard':
      return hitTestKeyboard(scene.keyboard.keys, point);
    case 'ruler':
      return hitTestRuler(scene.ruler.marks, point);
    case 'velocity':
      return scene.velocity === null
        ? null
        : hitTestVelocity(scene.velocity.stems, scene.geometry, point);
    case 'roll':
      return hitTestRoll(scene.roll, scene.pitchRows, scene.geometry, point);
  }
}
