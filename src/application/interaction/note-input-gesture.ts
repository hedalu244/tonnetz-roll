import { spanFromDrag, stepAtY } from '../../core/geometry';
import type { DragSpan, Point } from '../../core/geometry';
import type { EditCommand } from '../../core/edit';
import { makeDuration } from '../../core/model';
import type { LatticePitch, Note, NoteId, Tick } from '../../core/model';
import { representGridStep } from '../../core/pitch';
import type { PitchSystem } from '../../core/pitch';
import type { GestureOptions } from '../config';
import type { EditSessionPatch } from '../editor';
import type { NotePreview } from '../scene';
import type {
  AuditionRequest,
  GestureInput,
  GestureState,
  GestureTransition,
  NoteInputStart,
} from './gesture-types';
import { FINISH_AUDITION, IDLE_STATE, transition } from './gesture-transition';
import type { GestureCommit } from './note-commands';

function snapshotPitchSystem(system: PitchSystem): PitchSystem {
  return Object.freeze({
    ...system,
    editableStepRange:
      system.editableStepRange === null
        ? null
        : Object.freeze({ ...system.editableStepRange }),
    standardOrigin:
      system.standardOrigin === null
        ? null
        : Object.freeze({ ...system.standardOrigin }),
    periodClasses:
      system.periodClasses === null
        ? null
        : Object.freeze(
            system.periodClasses.map((pitchClass) =>
              Object.freeze({ ...pitchClass }),
            ),
          ),
    definition: Object.freeze({
      nameReference: Object.freeze({ ...system.definition.nameReference }),
      editableFrequencyRange: Object.freeze({
        ...system.definition.editableFrequencyRange,
      }),
    }),
  });
}

function snapshotNoteInputContext(context: NoteInputStart): NoteInputStart {
  const tracking = context.pitchTracking;
  const pitchTracking =
    tracking === null
      ? null
      : Object.freeze({
          ...tracking,
          pitchAxis: Object.freeze({ ...tracking.pitchAxis }),
          pitchSystem: snapshotPitchSystem(tracking.pitchSystem),
        });
  return Object.freeze({
    ...context,
    startPoint: Object.freeze({ ...context.startPoint }),
    pitch: Object.freeze({
      ...context.pitch,
      coord: Object.freeze({ ...context.pitch.coord }),
    }),
    durationPolicy: Object.freeze({
      ...context.durationPolicy,
      snap: Object.freeze({ ...context.durationPolicy.snap }),
    }),
    pitchTracking,
    afterInputSelection: context.afterInputSelection,
    options: Object.freeze({ ...context.options }),
  });
}
function previewFor(
  context: NoteInputStart,
  span: DragSpan,
  pitch: LatticePitch,
): NotePreview {
  if (span.direction === 'forward') {
    return Object.freeze({
      trackId: context.trackId,
      pitch,
      direction: span.direction,
      start: context.anchor,
      duration: span.duration,
      velocity: context.velocity,
      sourcePoint: context.startPoint,
    });
  }

  if (context.direction === 'forward') {
    return Object.freeze({
      trackId: context.trackId,
      pitch,
      direction: span.direction,
      start: context.anchor,
      duration: null,
      velocity: context.velocity,
      sourcePoint: context.startPoint,
    });
  }

  const clippedDuration = Math.min(span.duration, context.anchor);
  const durationResult = makeDuration(clippedDuration);
  const valid =
    context.anchor > 0 &&
    durationResult.ok &&
    durationResult.value >= context.durationPolicy.minDuration;
  return Object.freeze({
    trackId: context.trackId,
    pitch,
    direction: span.direction,
    start: valid
      ? ((context.anchor - clippedDuration) as Tick)
      : context.anchor,
    duration: valid ? durationResult.value : null,
    velocity: context.velocity,
    sourcePoint: context.startPoint,
  });
}

function previewAt(
  context: NoteInputStart,
  point: Point,
  alreadyDragged: boolean,
  options: GestureOptions,
  previousPitch: LatticePitch,
): Readonly<{
  preview: NotePreview;
  span: DragSpan;
}> {
  const span = spanFromDrag(
    point.x - context.startPoint.x,
    context.pixelsPerTick,
    context.anchor,
    {
      ...context.durationPolicy,
      snap: { ...context.durationPolicy.snap, enabled: options.snap },
    },
    alreadyDragged,
    context.anchorOffsetPx,
  );
  let pitch = previousPitch;
  if (context.pitchTracking !== null) {
    const step = stepAtY(
      context.pitchTracking.pitchAxis,
      context.pitchTracking.pitchSystem,
      point.y,
    );
    if (step.ok) {
      const result = representGridStep(
        context.pitchTracking.space,
        step.value,
        context.pitchTracking.projection,
      );
      if (result.ok) pitch = result.value;
    }
  }
  return Object.freeze({ preview: previewFor(context, span, pitch), span });
}

function sameLatticePitch(left: LatticePitch, right: LatticePitch): boolean {
  return (
    left.basisId === right.basisId &&
    left.coord.u === right.coord.u &&
    left.coord.v === right.coord.v
  );
}

function commitFor(
  context: NoteInputStart,
  preview: NotePreview,
): GestureCommit | null {
  const duration = preview.duration;
  if (duration === null) return null;
  const end = preview.start + duration;
  if (!Number.isSafeInteger(end)) return null;

  const note: Note = Object.freeze({
    id: context.noteId,
    trackId: context.trackId,
    pitch: preview.pitch,
    start: preview.start,
    duration,
    velocity: preview.velocity,
  });
  const command: EditCommand = Object.freeze({
    type: 'insert-notes',
    notes: Object.freeze([note]),
  });
  const dragEnd =
    preview.direction === 'forward' ? (end as Tick) : preview.start;
  const after: EditSessionPatch = Object.freeze({
    ...(context.afterInputSelection === 'replace'
      ? { selection: 'affected' as const }
      : context.afterInputSelection === 'add'
        ? { selection: 'add-affected' as const }
        : {}),
    editHead:
      context.headAfterInsert === 'drag-start' ? context.anchor : dragEnd,
  });
  return Object.freeze({ kind: 'edit', command, after });
}

export function beginNoteInput(context: NoteInputStart): GestureTransition {
  context = snapshotNoteInputContext(context);
  const preview = previewAt(
    context,
    context.startPoint,
    false,
    context.options,
    context.pitch,
  ).preview;
  const state: GestureState = Object.freeze({
    status: 'active',
    kind: 'input',
    context,
    preview,
    dragged: false,
  });
  const audition: AuditionRequest = Object.freeze({
    type: 'start',
    pitch: context.pitch,
    velocity: context.velocity,
  });
  return transition(state, null, audition);
}

export function reduceNoteInput(
  state: Extract<GestureState, { kind: 'input' }>,
  input: Extract<GestureInput, { type: 'move' | 'end' }>,
): GestureTransition {
  const context = state.context;
  if (input.type === 'move') {
    const { preview, span } = previewAt(
      context,
      input.point,
      state.dragged,
      input.options,
      state.preview.pitch,
    );
    const nextState: GestureState = Object.freeze({
      status: 'active',
      kind: 'input',
      context,
      preview,
      dragged: span.dragged,
    });
    const audition = sameLatticePitch(preview.pitch, state.preview.pitch)
      ? null
      : Object.freeze({
          type: 'start' as const,
          pitch: preview.pitch,
          velocity: context.velocity,
        });
    return transition(nextState, null, audition);
  }

  const { preview } = previewAt(
    context,
    input.point,
    state.dragged,
    input.options,
    state.preview.pitch,
  );
  return transition(IDLE_STATE, commitFor(context, preview), FINISH_AUDITION);
}

export function noteInputCommit(
  state: Extract<GestureState, { kind: 'input' }>,
): GestureCommit | null {
  return commitFor(state.context, state.preview);
}

export function noteInputHead(
  state: Extract<GestureState, { kind: 'input' }>,
): Tick {
  if (
    state.context.headAfterInsert === 'drag-start' ||
    !state.dragged ||
    state.preview.duration === null
  ) {
    return state.context.anchor;
  }
  return state.preview.direction === 'forward'
    ? ((state.preview.start + state.preview.duration) as Tick)
    : state.preview.start;
}

export function noteInputPreviews(
  state: Extract<GestureState, { kind: 'input' }>,
  replacements: ReadonlyMap<NoteId, Note>,
): readonly NotePreview[] {
  const replacement = replacements.get(state.context.noteId);
  return Object.freeze([
    replacement === undefined
      ? state.preview
      : Object.freeze({
          ...state.preview,
          start: replacement.start,
          duration: replacement.duration,
          pitch: replacement.pitch,
          velocity: replacement.velocity,
        }),
  ]);
}
