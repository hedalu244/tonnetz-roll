import type {
  AppSnapshot,
  AuditionRequest,
  EditorIntent,
  GestureCommit,
  MidiInputSnapshot,
  StepInputState,
} from '../application/interaction';
import {
  emptyStepInputState,
  reduceStepInput,
  stepInputCommitSize,
  stepInputPreviews,
} from '../application/interaction';
import { representativeProjection } from '../core/geometry';
import { gridMap } from '../core/timeline';
import type { NoteId } from '../core/model';
import type { MidiDeviceInfo, MidiInputEvent } from '../ports';
import type { EditorRuntimeContext } from './context';
import {
  notesAddedByCommit,
  rememberNote,
  resetInputMemory,
} from './input-memory';

const STOP_ALL_AUDITION: AuditionRequest = Object.freeze({
  type: 'stop-all',
  mode: 'cut',
});

type StepInputDependencies = Readonly<{
  getSnapshot(): AppSnapshot;
  makeNoteIds(count: number): readonly NoteId[] | null;
  commitNoteCommand(
    commit: GestureCommit,
    auditionNoteId?: NoteId,
    options?: Readonly<{ insertedInput?: boolean }>,
  ): boolean;
  handleAudition(request: AuditionRequest | null): void;
}>;

export function createStepInput(
  context: EditorRuntimeContext,
  dependencies: StepInputDependencies,
): Readonly<{
  clearStepInput(): void;
  handleMidiInput(event: MidiInputEvent): void;
  refreshMidiDevices(): void;
  connectMidiDevice(deviceId: string): void;
  disconnectMidiDevice(): void;
  midiInputSnapshot(): MidiInputSnapshot;
  stepInputState(): StepInputState;
  midiState(): Readonly<{
    deviceId: string | null;
    devices: readonly MidiDeviceInfo[];
  }>;
  resetInputMemory(): void;
  invalidateOperations(): void;
  previews(
    state: StepInputState,
    transform: Parameters<typeof representativeProjection>[0] | null,
  ): ReturnType<typeof stepInputPreviews>;
  handleIntent(intent: EditorIntent): boolean;
}> {
  let stepInput: StepInputState = emptyStepInputState();
  let midiDevices: readonly MidiDeviceInfo[] = Object.freeze([]);
  let midiDeviceId: string | null = null;
  let midiRefreshOperation = 0;
  let midiConnectionOperation = 0;

  function clearStepInput(): void {
    stepInput = emptyStepInputState();
    dependencies.handleAudition(STOP_ALL_AUDITION);
  }

  function handleMidiInput(event: MidiInputEvent): void {
    if (event.type === 'disconnected') {
      if (event.deviceId !== midiDeviceId) return;
      midiDeviceId = null;
      midiDevices = Object.freeze(
        midiDevices.filter(({ id }) => id !== event.deviceId),
      );
      clearStepInput();
      context.publishSnapshot();
      return;
    }
    if (event.deviceId !== midiDeviceId) return;
    if (event.type === 'note-on' && context.isGestureActive()) return;

    const transform = dependencies.getSnapshot().scene.geometry.tonnetz;
    if (transform === null) return;
    const commitSize = stepInputCommitSize(stepInput, event);
    const ids = commitSize !== null ? dependencies.makeNoteIds(commitSize) : [];
    const transition = reduceStepInput(stepInput, event, {
      head: context.state.editor.session.editHead,
      headAfterInsert: context.state.editor.session.headAfterInsert,
      trackId: context.state.editor.session.editTrackId,
      grid: gridMap(
        context.state.editor.project,
        context.state.editor.session.grid,
        context.initial.timelineDefaults,
      ),
      space: context.state.editor.project.space,
      projection: representativeProjection(transform),
      midiReference: context.initial.midiReference,
      ids: ids ?? [],
    });
    stepInput = transition.state;
    if (transition.audition !== null)
      dependencies.handleAudition(transition.audition);
    if (transition.error !== null) context.addNotice(transition.error.message);
    if (transition.commit !== null && !context.isGestureActive()) {
      const before = context.state.editor.project;
      if (
        dependencies.commitNoteCommand(transition.commit, undefined, {
          insertedInput: true,
        })
      ) {
        const added = notesAddedByCommit(before, context.state.editor.project);
        let earliest = added[0];
        for (const note of added) {
          if (earliest !== undefined && note.start < earliest.start)
            earliest = note;
        }
        if (earliest !== undefined)
          rememberNote(context.state.inputMemory, earliest);
      }
    }
    context.publishSnapshot();
  }

  function refreshMidiDevices(): void {
    const operation = ++midiRefreshOperation;
    void (async () => {
      let result: Awaited<
        ReturnType<typeof context.ports.midiInput.listDevices>
      > | null;
      try {
        result = await context.ports.midiInput.listDevices();
      } catch {
        result = null;
      }
      if (context.state.disposed || operation !== midiRefreshOperation) return;
      if (result === null)
        context.addNotice('MIDI機器を列挙できませんでした。');
      else if (!result.ok) context.addNotice(result.error.message);
      else
        midiDevices = Object.freeze(
          result.value.map((device) => Object.freeze({ ...device })),
        );
      context.publishSnapshot();
    })();
  }

  function connectMidiDevice(deviceId: string): void {
    const operation = ++midiConnectionOperation;
    context.ports.midiInput.disconnect();
    midiDeviceId = null;
    clearStepInput();
    void (async () => {
      let result: Awaited<
        ReturnType<typeof context.ports.midiInput.connect>
      > | null;
      try {
        result = await context.ports.midiInput.connect(deviceId);
      } catch {
        result = null;
      }
      if (context.state.disposed || operation !== midiConnectionOperation)
        return;
      if (result === null)
        context.addNotice('MIDI機器に接続できませんでした。');
      else if (!result.ok) context.addNotice(result.error.message);
      else midiDeviceId = deviceId;
      context.publishSnapshot();
    })();
  }

  function disconnectMidiDevice(): void {
    midiConnectionOperation += 1;
    context.ports.midiInput.disconnect();
    midiDeviceId = null;
    clearStepInput();
  }

  function midiInputSnapshot(): MidiInputSnapshot {
    const connection =
      midiDeviceId === null
        ? { status: 'off' as const, deviceId: null }
        : { status: 'connected' as const, deviceId: midiDeviceId };
    return Object.freeze({
      devices: midiDevices,
      ...connection,
    });
  }

  function previews(
    state: StepInputState,
    transform: Parameters<typeof representativeProjection>[0] | null,
  ) {
    if (transform === null) return [];
    return stepInputPreviews(state, {
      head: context.state.editor.session.editHead,
      trackId: context.state.editor.session.editTrackId,
      grid: gridMap(
        context.state.editor.project,
        context.state.editor.session.grid,
        context.initial.timelineDefaults,
      ),
      space: context.state.editor.project.space,
      projection: representativeProjection(transform),
      midiReference: context.initial.midiReference,
    });
  }

  function handleIntent(intent: EditorIntent): boolean {
    switch (intent.type) {
      case 'refresh-midi-devices':
        refreshMidiDevices();
        return true;
      case 'connect-midi-device':
        connectMidiDevice(intent.deviceId);
        return true;
      case 'disconnect-midi-device':
        disconnectMidiDevice();
        return true;
      default:
        return false;
    }
  }

  return Object.freeze({
    clearStepInput,
    handleMidiInput,
    refreshMidiDevices,
    connectMidiDevice,
    disconnectMidiDevice,
    midiInputSnapshot,
    previews,
    handleIntent,
    stepInputState: () => stepInput,
    midiState: () =>
      Object.freeze({ deviceId: midiDeviceId, devices: midiDevices }),
    resetInputMemory: () => resetInputMemory(context.state.inputMemory),
    invalidateOperations(): void {
      midiConnectionOperation += 1;
      midiRefreshOperation += 1;
    },
  });
}
