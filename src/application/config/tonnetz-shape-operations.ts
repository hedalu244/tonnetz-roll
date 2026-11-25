import { resolveTonnetzShape } from '../../core/geometry';
import type { MusicalSpace, PythagoreanMonzo } from '../../core/model';
import type { TonnetzShape } from './config';
import { deepFreeze } from './deep-freeze';
import { describeTonnetzInterval } from './tonnetz-interval-view';

function copyAxis(
  axis: TonnetzShape['axes'][number],
  horizontalLength = axis.horizontalLength,
  interval: PythagoreanMonzo = axis.interval,
): TonnetzShape['axes'][number] {
  return {
    interval: { ...interval },
    horizontalLength,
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
  space: MusicalSpace,
  shape: TonnetzShape,
  axisIndex: 0 | 1,
  interval: PythagoreanMonzo,
  drawnShape: TonnetzShape,
): TonnetzShape {
  let horizontalLength = shape.axes[axisIndex].horizontalLength;
  const resolved = resolveTonnetzShape(space, drawnShape);
  if (resolved.ok) {
    const { two, three } = resolved.value.horizontalForm;
    horizontalLength = Number(
      (two * interval.two + three * interval.three).toPrecision(12),
    );
  }

  const axes: TonnetzShape['axes'] =
    axisIndex === 0
      ? [
          copyAxis(shape.axes[0], horizontalLength, interval),
          copyAxis(shape.axes[1]),
        ]
      : [
          copyAxis(shape.axes[0]),
          copyAxis(shape.axes[1], horizontalLength, interval),
        ];
  return copyShape(shape, axes);
}

export function arrangeTonnetzAxes(
  space: MusicalSpace,
  shape: TonnetzShape,
  arrangement: 'orthogonal' | 'triangular',
): TonnetzShape | null {
  const firstSteps = describeTonnetzInterval(
    space,
    shape.axes[0].interval,
  ).steps;
  const secondSteps = describeTonnetzInterval(
    space,
    shape.axes[1].interval,
  ).steps;
  if (firstSteps === null || secondSteps === null) return null;

  let firstLength: number;
  let secondLength: number;
  if (arrangement === 'orthogonal') {
    firstLength = secondSteps;
    secondLength = -firstSteps;
  } else {
    firstLength = (2 * secondSteps - firstSteps) / Math.sqrt(3);
    secondLength = firstLength / 2 - (Math.sqrt(3) * firstSteps) / 2;
  }

  const axes: TonnetzShape['axes'] = [
    copyAxis(shape.axes[0], firstLength === 0 ? 0 : firstLength),
    copyAxis(shape.axes[1], secondLength === 0 ? 0 : secondLength),
  ];
  return copyShape(shape, axes);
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
    const a = axis.horizontalLength;
    const b = arrangedAxis.horizontalLength;
    return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  });
}
