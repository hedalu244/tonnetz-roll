import type { Point } from '../../core/geometry';
import { VELOCITY_MAX } from '../../core/model';
import type { Note, NoteId, Velocity } from '../../core/model';
import type {
  GestureInput,
  GestureState,
  GestureTransition,
  VelocityCurveStart,
  VelocityEditStart,
} from './gesture-types';
import { IDLE_STATE, transition } from './gesture-transition';
import type { GestureCommit } from './note-commands';
import { withVelocity } from './note-commands';

const EMPTY_GESTURE_VELOCITIES: ReadonlyMap<NoteId, Velocity> = new Map();

function snapshotVelocityContext(
  context: VelocityEditStart,
): VelocityEditStart {
  return Object.freeze({
    ...context,
    startPoint: Object.freeze({ ...context.startPoint }),
    targets: Object.freeze([...context.targets]),
    area: Object.freeze({ ...context.area }),
  });
}

function snapshotVelocityCurveContext(
  context: VelocityCurveStart,
): VelocityCurveStart {
  return Object.freeze({
    ...context,
    startPoint: Object.freeze({ ...context.startPoint }),
    stems: Object.freeze(
      context.stems.map((stem) => Object.freeze({ ...stem })),
    ),
    area: Object.freeze({ ...context.area }),
  });
}

function velocityEditResults(
  context: VelocityEditStart,
  point: Point,
): readonly Note[] {
  const grabbed = context.targets.find(({ id }) => id === context.grabbedId);
  if (
    grabbed === undefined ||
    !Number.isFinite(point.y) ||
    !Number.isFinite(context.area.height) ||
    context.area.height <= 0
  )
    return Object.freeze([...context.targets]);
  const grabbedVelocity = withVelocity(
    grabbed,
    grabbed.velocity +
      (VELOCITY_MAX * (context.startPoint.y - point.y)) / context.area.height,
  ).velocity;
  const delta = grabbedVelocity - grabbed.velocity;
  return Object.freeze(
    context.targets.map((note) => withVelocity(note, note.velocity + delta)),
  );
}

function velocityEditCommit(
  state: Extract<GestureState, { kind: 'velocity-edit' }>,
): GestureCommit | null {
  if (
    state.results.every(
      (note, index) => note.velocity === state.context.targets[index]?.velocity,
    )
  )
    return null;
  return Object.freeze({
    kind: 'edit',
    command: Object.freeze({
      type: 'replace-notes',
      notes: state.results,
    }),
    after: Object.freeze({}),
  });
}

function crossedVelocities(
  context: VelocityCurveStart,
  from: Point,
  to: Point,
  velocities: ReadonlyMap<NoteId, Velocity>,
): ReadonlyMap<NoteId, Velocity> {
  if (
    !Number.isFinite(from.x) ||
    !Number.isFinite(from.y) ||
    !Number.isFinite(to.x) ||
    !Number.isFinite(to.y) ||
    !Number.isFinite(context.area.height) ||
    context.area.height <= 0 ||
    from.x === to.x
  )
    return velocities;

  const minX = Math.min(from.x, to.x);
  const maxX = Math.max(from.x, to.x);
  let next: Map<NoteId, Velocity> | null = null;
  for (const stem of context.stems) {
    if (stem.x < minX || stem.x > maxX) continue;
    const y = from.y + ((to.y - from.y) * (stem.x - from.x)) / (to.x - from.x);
    const velocity = withVelocity(
      stem.note,
      VELOCITY_MAX * (1 - (y - context.area.y) / context.area.height),
    ).velocity;
    const previous = velocities.get(stem.note.id) ?? stem.note.velocity;
    if (velocity === previous) continue;
    if (next === null) next = new Map(velocities);
    next.set(stem.note.id, velocity);
  }
  return next ?? velocities;
}

function velocityCurveCommit(
  state: Extract<GestureState, { kind: 'velocity-curve' }>,
): GestureCommit | null {
  const notes: Note[] = [];
  for (const stem of state.context.stems) {
    const velocity = state.velocities.get(stem.note.id);
    if (velocity !== undefined && velocity !== stem.note.velocity)
      notes.push(withVelocity(stem.note, velocity));
  }
  if (notes.length === 0) return null;
  return Object.freeze({
    kind: 'edit',
    command: Object.freeze({
      type: 'replace-notes',
      notes: Object.freeze(notes),
    }),
    after: Object.freeze({}),
  });
}

export function beginVelocityEdit(
  context: VelocityEditStart,
): GestureTransition {
  context = snapshotVelocityContext(context);
  const state: GestureState = Object.freeze({
    status: 'active',
    kind: 'velocity-edit',
    context,
    results: velocityEditResults(context, context.startPoint),
  });
  return transition(state);
}

export function reduceVelocityEdit(
  state: Extract<GestureState, { kind: 'velocity-edit' }>,
  input: Extract<GestureInput, { type: 'move' | 'end' }>,
): GestureTransition {
  const nextState: Extract<GestureState, { kind: 'velocity-edit' }> =
    Object.freeze({
      status: 'active',
      kind: 'velocity-edit',
      context: state.context,
      results: velocityEditResults(state.context, input.point),
    });
  return input.type === 'move'
    ? transition(nextState)
    : transition(IDLE_STATE, velocityEditCommit(nextState));
}

export function beginVelocityCurve(
  context: VelocityCurveStart,
): GestureTransition {
  context = snapshotVelocityCurveContext(context);
  const state: GestureState = Object.freeze({
    status: 'active',
    kind: 'velocity-curve',
    context,
    lastPoint: context.startPoint,
    velocities: EMPTY_GESTURE_VELOCITIES,
  });
  return transition(state);
}

export function reduceVelocityCurve(
  state: Extract<GestureState, { kind: 'velocity-curve' }>,
  input: Extract<GestureInput, { type: 'move' | 'end' }>,
): GestureTransition {
  const nextState: Extract<GestureState, { kind: 'velocity-curve' }> =
    Object.freeze({
      status: 'active',
      kind: 'velocity-curve',
      context: state.context,
      lastPoint: Object.freeze({ ...input.point }),
      velocities: crossedVelocities(
        state.context,
        state.lastPoint,
        input.point,
        state.velocities,
      ),
    });
  return input.type === 'move'
    ? transition(nextState)
    : transition(IDLE_STATE, velocityCurveCommit(nextState));
}

export function gestureVelocitiesFor(
  state: GestureState,
): ReadonlyMap<NoteId, Velocity> {
  if (state.status === 'active' && state.kind === 'velocity-curve')
    return state.velocities;
  if (state.status !== 'active' || state.kind !== 'velocity-edit')
    return EMPTY_GESTURE_VELOCITIES;
  return new Map(state.results.map((note) => [note.id, note.velocity]));
}
