import { collapseEditsSince } from '../application/editor';
import type { RecordingState } from '../application/interaction';
import {
  emptyRecordingState,
  finishRecording,
  reduceRecording,
  recordingPreviews,
} from '../application/interaction';
import type {
  AppSnapshot,
  AuditionRequest,
  GestureCommit,
} from '../application/interaction';
import { representativeProjection } from '../core/geometry';
import { makeAudioSeconds } from '../core/model';
import type {
  AudioSeconds,
  MusicalSpace,
  NoteId,
  RepresentativeProjection,
  TrackId,
} from '../core/model';
import type { SoundPreferences } from '../application/config';
import type { MidiInputEvent } from '../ports';
import type { NotePreview } from '../application/scene';
import type { PlayingState } from '../application/transport';
import { playbackPosition } from '../application/transport';
import type { EditorRuntimeContext } from './context';
import type { createPlayback } from './playback';

const STOP_ALL_AUDITION: AuditionRequest = Object.freeze({
  type: 'stop-all',
  mode: 'cut',
});

type ActiveRecording = Readonly<{
  trackId: TrackId;
  space: MusicalSpace;
  projection: RepresentativeProjection;
  checkpoint: EditorRuntimeContext['state']['editor'];
  state: RecordingState;
  recordedIds: readonly NoteId[];
}>;

type RecordingDependencies = Readonly<{
  getSnapshot(): AppSnapshot;
  playback: Pick<
    ReturnType<typeof createPlayback>,
    'isPlaying' | 'transport' | 'startPlayback' | 'continuePastSongEnd'
  >;
  midiDeviceId(): string | null;
  clearStepInput(): void;
  sound(): SoundPreferences;
  makeNoteIds(count: number): readonly NoteId[] | null;
  commitNoteCommand(commit: GestureCommit): boolean;
  handleAudition(request: AuditionRequest | null): void;
}>;

export function createRecording(
  context: EditorRuntimeContext,
  dependencies: RecordingDependencies,
): Readonly<{
  isRecording(): boolean;
  toggle(): void;
  finish(transport: PlayingState | null): void;
  endIfTargetTrackMissing(): void;
  handleMidiInput(event: MidiInputEvent): boolean;
  previews(): readonly NotePreview[];
}> {
  let recording: ActiveRecording | null = null;

  function isRecording(): boolean {
    return recording !== null;
  }

  function begin(): boolean {
    const transform = dependencies.getSnapshot().scene.geometry.tonnetz;
    if (transform === null) return false;
    const projection = representativeProjection(transform);
    if (projection === null) return false;

    recording = Object.freeze({
      trackId: context.state.editor.session.editTrackId,
      space: context.state.editor.project.space,
      projection,
      checkpoint: context.state.editor,
      state: emptyRecordingState(),
      recordedIds: Object.freeze([]),
    });
    dependencies.clearStepInput();
    return true;
  }

  function recordingClock(transport: PlayingState | null, at: AudioSeconds) {
    if (transport === null) return null;
    const position = playbackPosition(transport, at);
    if (!position.ok || position.value === null) return null;
    const loop =
      transport.loop === null
        ? null
        : Object.freeze({
            start: transport.loop.startTick,
            end: transport.loop.endTick,
          });
    return Object.freeze({ position: position.value, loop });
  }

  function commitNotes(
    active: ActiveRecording,
    drafts: ReturnType<typeof reduceRecording>['notes'],
  ): readonly NoteId[] {
    if (drafts.length === 0) return Object.freeze([]);

    const ids = dependencies.makeNoteIds(drafts.length);
    if (ids === null) return Object.freeze([]);
    const notes = Object.freeze(
      drafts.map((draft, index) =>
        Object.freeze({ ...draft, id: ids[index]! }),
      ),
    );
    const commit: GestureCommit = Object.freeze({
      kind: 'edit',
      command: Object.freeze({ type: 'insert-notes', notes }),
      after: Object.freeze({}),
    });
    return dependencies.commitNoteCommand(commit) ? ids : Object.freeze([]);
  }

  function finalize(
    active: ActiveRecording,
    recordedIds: readonly NoteId[],
  ): void {
    const existingIds = new Set(
      context.state.editor.project.notes.map(({ id }) => id),
    );
    const remainingIds = recordedIds.filter((id) => existingIds.has(id));
    if (remainingIds.length > 0)
      context.updateSession({ selection: remainingIds });
    const collapsed = collapseEditsSince(
      context.state.editor,
      active.checkpoint,
    );
    if (collapsed.ok) context.state.editor = collapsed.value;
  }

  function finishForDeletedTrack(active: ActiveRecording): void {
    recording = null;
    dependencies.handleAudition(STOP_ALL_AUDITION);
    context.addNotice('録音先のトラックが削除されたため、録音を終えました。');
    finalize(active, active.recordedIds);
  }

  function endIfTargetTrackMissing(): void {
    const active = recording;
    if (
      active === null ||
      context.state.editor.project.tracks.some(
        ({ id }) => id === active.trackId,
      )
    )
      return;
    finishForDeletedTrack(active);
  }

  function finish(transport: PlayingState | null): void {
    const active = recording;
    if (active === null) return;
    if (context.state.disposed) {
      recording = null;
      return;
    }
    endIfTargetTrackMissing();
    if (recording === null) return;
    recording = null;

    const clock = recordingClock(
      transport ?? dependencies.playback.transport(),
      context.ports.midiInput.audioNow(),
    );
    let recordedIds = active.recordedIds;
    if (clock === null) {
      dependencies.handleAudition(STOP_ALL_AUDITION);
    } else {
      const transition = finishRecording(active.state, {
        ...clock,
        trackId: active.trackId,
      });
      for (const request of transition.auditions)
        dependencies.handleAudition(request);
      const addedIds = commitNotes(active, transition.notes);
      recordedIds = Object.freeze([...recordedIds, ...addedIds]);
    }

    finalize(active, recordedIds);
  }

  function toggle(): void {
    const transport = dependencies.playback.transport();
    if (recording !== null) {
      finish(transport);
      return;
    }
    if (dependencies.playback.isPlaying() && transport === null) return;

    if (dependencies.midiDeviceId() === null) {
      context.addNotice('MIDI入力機器に接続してから録音してください。');
      return;
    }
    if (!begin()) return;

    if (transport !== null) {
      dependencies.playback.continuePastSongEnd();
      return;
    }
    dependencies.playback.startPlayback('manual');
  }

  function handleMidiInput(event: MidiInputEvent): boolean {
    const active = recording;
    if (active === null) return false;

    const deviceId = dependencies.midiDeviceId();
    if (event.type === 'disconnected') {
      if (event.deviceId !== deviceId) return true;
      finish(null);
      return false;
    }
    if (event.deviceId !== deviceId) return true;

    const transport = dependencies.playback.transport();
    if (transport === null) return true;
    const latencyCorrectedAt = makeAudioSeconds(
      Math.max(
        0,
        event.receivedAt - dependencies.sound().recordingLatencyMs / 1000,
      ),
    );
    if (!latencyCorrectedAt.ok) return true;
    const clock = recordingClock(transport, latencyCorrectedAt.value);
    if (clock === null) return true;

    const transition = reduceRecording(active.state, event, {
      ...clock,
      trackId: active.trackId,
      space: active.space,
      projection: active.projection,
      midiReference: context.initial.midiReference,
    });
    recording = Object.freeze({ ...active, state: transition.state });
    for (const request of transition.auditions)
      dependencies.handleAudition(request);
    if (transition.error !== null) context.addNotice(transition.error.message);

    endIfTargetTrackMissing();
    const activeRecording = recording;
    if (activeRecording !== null) {
      const addedIds = commitNotes(activeRecording, transition.notes);
      if (addedIds.length > 0 && recording !== null) {
        recording = Object.freeze({
          ...recording,
          recordedIds: Object.freeze([...recording.recordedIds, ...addedIds]),
        });
      }
    }
    context.publishSnapshot();
    return true;
  }

  function previews(): readonly NotePreview[] {
    const active = recording;
    const transport = dependencies.playback.transport();
    if (active === null || transport === null) return Object.freeze([]);
    const clock = recordingClock(transport, context.ports.audio.now());
    if (clock === null) return Object.freeze([]);
    return recordingPreviews(active.state, {
      ...clock,
      trackId: active.trackId,
    });
  }

  return Object.freeze({
    isRecording,
    toggle,
    finish,
    endIfTargetTrackMissing,
    handleMidiInput,
    previews,
  });
}
