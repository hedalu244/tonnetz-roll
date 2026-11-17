import type { Point, Rect } from '../../core/geometry';
import type {
  EditorArea,
  EditorScene,
  Hit,
  KeyboardKey,
  PitchRow,
  TonnetzNode,
  VelocityStem,
  ViewGeometry,
} from './types';
import { RULER_ROWS } from '../editor';
import type { TimelineLane } from '../editor';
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
        step: nearest.step,
        midi: nearest.midi,
      });
}

function hitTestKeyboard(
  keys: readonly KeyboardKey[],
  point: Point,
): Hit | null {
  const blackKey = keys.find((key) => key.black && contains(key.rect, point));
  if (blackKey !== undefined)
    return Object.freeze({
      kind: 'key',
      step: blackKey.step,
      midi: blackKey.midi,
    });
  const whiteKey = keys.find((key) => !key.black && contains(key.rect, point));
  return whiteKey === undefined
    ? null
    : Object.freeze({
        kind: 'key',
        step: whiteKey.step,
        midi: whiteKey.midi,
      });
}

function hitTestRuler(
  scene: EditorScene['ruler'],
  geometry: ViewGeometry,
  point: Point,
): Hit {
  const row =
    RULER_ROWS.find((candidate) =>
      contains(geometry.layout.rulerRows[candidate], point),
    ) ?? 'bars';
  if (row === 'bars') {
    const loop = scene.loop;
    if (loop !== null) {
      const hitWidth = geometry.loopEdgeHitPx / 2;
      const edge = [
        { edge: 'start' as const, x: loop.x, tick: loop.startTick },
        {
          edge: 'end' as const,
          x: loop.x + loop.width,
          tick: loop.endTick,
        },
      ]
        .filter(({ x }) => Math.abs(point.x - x) <= hitWidth)
        .sort(
          (left, right) =>
            Math.abs(point.x - left.x) - Math.abs(point.x - right.x) ||
            Number(left.edge !== 'end') - Number(right.edge !== 'end'),
        )[0];
      if (edge !== undefined)
        return Object.freeze({
          kind: 'loop-edge',
          edge: edge.edge,
          tick: edge.tick,
        });
    }
    return Object.freeze({ kind: 'timeline', x: point.x, row });
  }

  const lane: TimelineLane = row;
  const laneScene = scene.lanes[lane];
  const mark = laneScene.marks
    .filter(({ labelRect }) =>
      contains(
        {
          ...labelRect,
          x: labelRect.x - scene.labelPaddingPx,
          width: labelRect.width + scene.labelPaddingPx,
        },
        point,
      ),
    )
    .sort(
      (left, right) => Math.abs(point.x - left.x) - Math.abs(point.x - right.x),
    )[0];
  if (mark !== undefined)
    return Object.freeze({ kind: 'timeline-mark', tick: mark.tick, lane });
  const carried = laneScene.carried;
  if (
    carried !== null &&
    carried.tick !== null &&
    contains(carried.labelRect, point)
  )
    return Object.freeze({ kind: 'timeline-mark', tick: carried.tick, lane });
  return Object.freeze({ kind: 'timeline', x: point.x, row });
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
      step: front.step,
      candidates: Object.freeze(candidates.map(({ id }) => id)),
      zone: noteZoneAtX(front.rect, point.x, geometry),
    });

  const row = pitchRows.find(
    ({ y, height }) => point.y >= y - height / 2 && point.y < y + height / 2,
  );
  return row === undefined
    ? null
    : Object.freeze({
        kind: 'roll-background',
        step: row.step,
        midi: row.midi,
        x: point.x,
      });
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
      return hitTestRuler(scene.ruler, scene.geometry, point);
    case 'velocity':
      return scene.velocity === null
        ? null
        : hitTestVelocity(scene.velocity.stems, scene.geometry, point);
    case 'roll':
      return hitTestRoll(scene.roll, scene.pitchRows, scene.geometry, point);
  }
}
