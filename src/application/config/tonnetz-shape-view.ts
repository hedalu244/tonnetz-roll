import type {
  MonzoForm,
  MusicalSpace,
  PythagoreanMonzo,
} from '../../core/model';
import { resolvePitch } from '../../core/pitch';
import { resolveTonnetzShape } from '../../core/geometry';
import type { TonnetzShape } from '../../core/geometry';
import { formatMonzoRatio } from './monzo-ratio';

export type TonnetzIntervalView = Readonly<{
  ratio: string;
  steps: number | null;
  horizontalRows: number | null;
}>;

function describeInterval(
  space: MusicalSpace,
  interval: PythagoreanMonzo,
  horizontalForm: MonzoForm | null,
): TonnetzIntervalView {
  const pitch = resolvePitch(space, interval);
  const horizontalRows =
    horizontalForm === null
      ? null
      : horizontalForm.two * interval.two +
        horizontalForm.three * interval.three;
  return Object.freeze({
    ratio: formatMonzoRatio(interval),
    steps: pitch.ok ? pitch.value.stepFromOrigin : null,
    horizontalRows:
      horizontalRows !== null && Number.isFinite(horizontalRows)
        ? horizontalRows
        : null,
  });
}

export function describeTonnetzShape(
  space: MusicalSpace,
  shape: TonnetzShape,
): Readonly<{
  axes: readonly [TonnetzIntervalView, TonnetzIntervalView];
  edges: readonly TonnetzIntervalView[];
}> {
  const resolved = resolveTonnetzShape(space, shape);
  const horizontalForm = resolved.ok ? resolved.value.horizontalForm : null;
  const axes = Object.freeze([
    describeInterval(space, shape.axes[0].interval, horizontalForm),
    describeInterval(space, shape.axes[1].interval, horizontalForm),
  ] as const);
  const edges = Object.freeze(
    shape.edges.map((edge) => describeInterval(space, edge, horizontalForm)),
  );
  return Object.freeze({ axes, edges });
}
