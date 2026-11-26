import {
  sameTonnetzEdge,
  solveTonnetzHorizontalForm,
} from '../../core/geometry';
import type { MusicalSpace, PythagoreanMonzo } from '../../core/model';
import { resolvePitch } from '../../core/pitch';
import type {
  TonnetzShape,
  TonnetzShapePresetId,
  TonnetzShapePresets,
} from './config';
import {
  TONNETZ_SHAPE_MAX_EXTRA_EDGES,
  TONNETZ_SHAPE_PRESET_IDS,
} from './config';
import { deepFreeze } from './deep-freeze';
import { sameConfigValue } from './same-config-value';

const ADDABLE_EXTRA_EDGES: readonly PythagoreanMonzo[] = Object.freeze([
  Object.freeze({ two: -1, three: 1 }),
  Object.freeze({ two: -6, three: 4 }),
  Object.freeze({ two: 5, three: -3 }),
  Object.freeze({ two: -3, three: 2 }),
  Object.freeze({ two: 8, three: -5 }),
  Object.freeze({ two: 2, three: -1 }),
]);

function copyAxis(
  axis: TonnetzShape['axes'][number],
  horizontalPosition = axis.horizontalPosition,
  interval: PythagoreanMonzo = axis.interval,
): TonnetzShape['axes'][number] {
  return {
    interval: { ...interval },
    horizontalPosition,
    drawEdge: axis.drawEdge,
  };
}

function copyShape(
  shape: TonnetzShape,
  axes: TonnetzShape['axes'],
): TonnetzShape {
  return deepFreeze({
    axes,
    extraEdges: shape.extraEdges.map((edge) => ({ ...edge })),
    nodeSize: shape.nodeSize,
  });
}

export function retargetTonnetzAxis(
  shape: TonnetzShape,
  axisIndex: 0 | 1,
  interval: PythagoreanMonzo,
  drawnShape: TonnetzShape,
): TonnetzShape {
  let horizontalPosition = shape.axes[axisIndex].horizontalPosition;
  const horizontalForm = solveTonnetzHorizontalForm(drawnShape.axes);
  if (horizontalForm !== null) {
    const { two, three } = horizontalForm;
    horizontalPosition = Number(
      (two * interval.two + three * interval.three).toPrecision(12),
    );
  }

  const axes: TonnetzShape['axes'] =
    axisIndex === 0
      ? [
          copyAxis(shape.axes[0], horizontalPosition, interval),
          copyAxis(shape.axes[1]),
        ]
      : [
          copyAxis(shape.axes[0]),
          copyAxis(shape.axes[1], horizontalPosition, interval),
        ];
  return copyShape(shape, axes);
}

export function arrangeTonnetzAxes(
  space: MusicalSpace,
  shape: TonnetzShape,
  arrangement: 'orthogonal' | 'triangular',
): TonnetzShape | null {
  const firstPitch = resolvePitch(space, shape.axes[0].interval);
  const secondPitch = resolvePitch(space, shape.axes[1].interval);
  const firstSteps = firstPitch.ok ? firstPitch.value.stepFromOrigin : null;
  const secondSteps = secondPitch.ok ? secondPitch.value.stepFromOrigin : null;
  if (firstSteps === null || secondSteps === null) return null;

  let firstPosition: number;
  let secondPosition: number;
  if (arrangement === 'orthogonal') {
    firstPosition = secondSteps;
    secondPosition = -firstSteps;
  } else {
    firstPosition = (2 * secondSteps - firstSteps) / Math.sqrt(3);
    secondPosition = firstPosition / 2 - (Math.sqrt(3) * firstSteps) / 2;
  }

  const axes: TonnetzShape['axes'] = [
    copyAxis(shape.axes[0], firstPosition === 0 ? 0 : firstPosition),
    copyAxis(shape.axes[1], secondPosition === 0 ? 0 : secondPosition),
  ];
  return copyShape(shape, axes);
}

export function findTonnetzShapePreset(
  presets: TonnetzShapePresets,
  shape: TonnetzShape,
): TonnetzShapePresetId | null {
  return (
    TONNETZ_SHAPE_PRESET_IDS.find((id) =>
      sameConfigValue(shape, presets[id]),
    ) ?? null
  );
}

export function nextTonnetzExtraEdge(
  shape: TonnetzShape,
): PythagoreanMonzo | null {
  if (shape.extraEdges.length >= TONNETZ_SHAPE_MAX_EXTRA_EDGES) return null;
  return (
    ADDABLE_EXTRA_EDGES.find(
      (candidate) =>
        !shape.axes.some((axis) => sameTonnetzEdge(axis.interval, candidate)) &&
        !shape.extraEdges.some((edge) => sameTonnetzEdge(edge, candidate)),
    ) ?? null
  );
}

export function matchesTonnetzArrangement(
  space: MusicalSpace,
  shape: TonnetzShape,
  arrangement: 'orthogonal' | 'triangular',
): boolean {
  const arranged = arrangeTonnetzAxes(space, shape, arrangement);
  if (arranged === null) return false;
  return shape.axes.every((axis, index) => {
    const arrangedAxis = arranged.axes[index];
    if (arrangedAxis === undefined) return false;
    const a = axis.horizontalPosition;
    const b = arrangedAxis.horizontalPosition;
    return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  });
}
