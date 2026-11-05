import type {
  AppSnapshot,
  AuditionRequest,
  EditorIntent,
  GestureCommit,
  StepInputState,
} from '../application/interaction';
import {
  emptyStepInputState,
  reduceStepInput,
  stepInputPreviews,
} from '../application/interaction';
import { representativeProjection } from '../core/geometry';
import { gridMap } from '../core/timeline';
import type { NoteId } from '../core/model';
import type { MidiInputEvent, MidiDeviceInfo } from '../ports';
import type { EditorRuntimeContext } from './context';
import { notesAddedByCommit, rememberNote } from './input-memory';

type StepInputDependencies = Readonly<{
  getSnapshot(): AppSnapshot;
  makeNoteIds(count: number): readonly NoteId[] | null;
  commitNoteCommand(commit: GestureCommit): boolean;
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
  midiInputSnapshot(): Readonly<{
    status: 'off' | 'connected';
    devices: readonly MidiDeviceInfo[];
    deviceId: string | null;
  }>;
  previews(
    state: StepInputState,
    transform: Parameters<typeof representativeProjection>[0] | null,
  ): ReturnType<typeof stepInputPreviews>;
  handleIntent(intent: EditorIntent): boolean;
}> {
  function clearStepInput(): void {
    context.state.stepInput = emptyStepInputState();
    dependencies.handleAudition({ type: 'stop', mode: 'cut' });
  }

  function handleMidiInput(event: MidiInputEvent): void {
    const state = context.state;
    if (event.type === 'disconnected') {
      if (event.deviceId !== state.midiDeviceId) return;
      state.midiDeviceId = null;
      state.midiDevices = Object.freeze(
        state.midiDevices.filter(({ id }) => id !== event.deviceId),
      );
      clearStepInput();
      context.publishSnapshot();
      return;
    }
    if (event.deviceId !== state.midiDeviceId) return;
    if (event.type === 'note-on' && context.isGestureActive()) return;

    const transform = dependencies.getSnapshot().scene.geometry.tonnetz;
    if (transform === null) return;
    const isFinalRelease =
      event.type === 'note-off' &&
      state.stepInput.held.has(`${event.channel}:${event.note}`) &&
      state.stepInput.held.size === 1;
    const ids = isFinalRelease
      ? dependencies.makeNoteIds(state.stepInput.chord.length)
      : [];
    const transition = reduceStepInput(state.stepInput, event, {
      head: context.editor.session.editHead,
      headAfterInsert: context.editor.session.headAfterInsert,
      trackId: context.editor.session.editTrackId,
      grid: gridMap(
        context.editor.project,
        context.editor.session.grid,
        context.initial.timelineDefaults,
      ),
      space: context.editor.project.space,
      projection: representativeProjection(transform),
      midiReference: context.initial.midiReference,
      ids: ids ?? [],
    });
    state.stepInput = transition.state;
    if (transition.audition !== null)
      dependencies.handleAudition(transition.audition);
    if (transition.error !== null) context.addNotice(transition.error.message);
    if (transition.commit !== null && !context.isGestureActive()) {
      const before = context.editor.project;
      if (dependencies.commitNoteCommand(transition.commit)) {
        const added = notesAddedByCommit(before, context.editor.project);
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
    const state = context.state;
    const operation = ++state.midiRefreshOperation;
    void (async () => {
      let result: Awaited<
        ReturnType<typeof context.ports.midiInput.listDevices>
      > | null;
      try {
        result = await context.ports.midiInput.listDevices();
      } catch {
        result = null;
      }
      if (context.disposed || operation !== state.midiRefreshOperation) return;
      if (result === null)
        context.addNotice('MIDI機器を列挙できませんでした。');
      else if (!result.ok) context.addNotice(result.error.message);
      else
        state.midiDevices = Object.freeze(
          result.value.map((device) => Object.freeze({ ...device })),
        );
      context.publishSnapshot();
    })();
  }

  function connectMidiDevice(deviceId: string): void {
    const state = context.state;
    const operation = ++state.midiConnectionOperation;
    context.ports.midiInput.disconnect();
    state.midiDeviceId = null;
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
      if (context.disposed || operation !== state.midiConnectionOperation)
        return;
      if (result === null)
        context.addNotice('MIDI機器に接続できませんでした。');
      else if (!result.ok) context.addNotice(result.error.message);
      else state.midiDeviceId = deviceId;
      context.publishSnapshot();
    })();
  }

  function disconnectMidiDevice(): void {
    context.state.midiConnectionOperation += 1;
    context.ports.midiInput.disconnect();
    context.state.midiDeviceId = null;
    clearStepInput();
  }

  function midiInputSnapshot() {
    const state = context.state;
    return Object.freeze({
      status:
        state.midiDeviceId === null ? ('off' as const) : ('connected' as const),
      devices: state.midiDevices,
      deviceId: state.midiDeviceId,
    });
  }

  function previews(
    state: StepInputState,
    transform: Parameters<typeof representativeProjection>[0] | null,
  ) {
    if (transform === null) return [];
    return stepInputPreviews(state, {
      head: context.editor.session.editHead,
      trackId: context.editor.session.editTrackId,
      grid: gridMap(
        context.editor.project,
        context.editor.session.grid,
        context.initial.timelineDefaults,
      ),
      space: context.editor.project.space,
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
  });
}
