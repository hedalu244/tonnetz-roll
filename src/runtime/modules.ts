import {
  editableSelection,
  sameOrderedIds,
  sameTimelinePoints,
} from '../application/editor';
import type { EditorSession } from '../application/editor';
import type { ShortcutCommand } from '../application/config';
import type {
  EditorInitialState,
  EditorPorts,
  EditorRuntimeState,
} from './state';
import type { EditorRuntimeContext } from './context';
import { createAudition } from './audition';
import { createAutosave } from './autosave';
import { createClipboard } from './clipboard';
import { createFollow } from './follow';
import { createHead } from './head';
import { createIntentRouter } from './intent-router';
import { createMidiOutput } from './midi-output';
import { createNoteCommands } from './note-commands';
import { createNotices } from './notices';
import { createPlayback } from './playback';
import { createRecording } from './recording';
import { createPointer } from './pointer';
import { createProjectFile } from './project-file';
import { createSettings } from './settings';
import { createSoundFont } from './soundfont';
import { createSnapshotBuilder } from './snapshot';
import { createStepInput } from './step-input';
import { createTimeMap } from './time-map';
import { createTrackPointer } from './track-pointer';
import { createTracks } from './tracks';
import { createVoiceRouting } from './voice-routing';
import { createViewportCommands } from './viewport-commands';

export function createEditorRuntimeModules(
  initial: EditorInitialState,
  ports: EditorPorts,
  state: EditorRuntimeState,
  listeners: Set<() => void>,
) {
  const notices = createNotices(initial.initialNotices);
  function publishSnapshot(): void {
    snapshotBuilder.publishSnapshot();
  }

  function updateSession(changes: Partial<EditorSession>): void {
    const previousSession = state.editor.session;
    const candidate: EditorSession = {
      ...state.editor.session,
      ...changes,
    };
    const mustFilterSelection =
      'selection' in changes ||
      'trackViews' in changes ||
      'editTrackId' in changes;
    const nextSelection = mustFilterSelection
      ? editableSelection(
          state.editor.project,
          candidate,
          changes.selection ?? state.editor.session.selection,
        )
      : state.editor.session.selection;
    const timelineSelection =
      changes.timelineSelection === undefined
        ? state.editor.session.timelineSelection
        : Object.freeze(
            changes.timelineSelection.map((reference) =>
              Object.freeze({ ...reference }),
            ),
          );
    const sessionChanged =
      Object.entries(changes).some(([key, value]) => {
        if (key === 'selection')
          return !sameOrderedIds(state.editor.session.selection, nextSelection);
        if (key === 'timelineSelection')
          return !sameTimelinePoints(
            state.editor.session.timelineSelection,
            timelineSelection,
          );
        return state.editor.session[key as keyof EditorSession] !== value;
      }) || !sameOrderedIds(state.editor.session.selection, nextSelection);
    if (!sessionChanged) return;

    const session: EditorSession = Object.freeze({
      ...candidate,
      trackViews:
        'trackViews' in changes
          ? Object.freeze(
              Object.fromEntries(
                Object.entries(candidate.trackViews).map(([id, view]) => [
                  id,
                  Object.freeze({ ...view }),
                ]),
              ),
            )
          : previousSession.trackViews,
      selection: nextSelection,
      timelineSelection,
    });
    state.editor = Object.freeze({ ...state.editor, session });

    if (previousSession.headAfterInsert !== session.headAfterInsert)
      stepInputActions.clearStepInput();

    settings.updatePreferences(previousSession, session);
  }

  function isGestureActive(): boolean {
    return (
      state.gesture.status === 'active' ||
      headActions.isScrubbing() ||
      pointerActions.isNavigationActive() ||
      trackPointerActions.trackDrag() !== null
    );
  }

  const context: EditorRuntimeContext = {
    initial,
    ports,
    state,
    layoutPreferences: () => settings.layoutPreferences,
    viewConfig: () => settings.viewConfig,
    resolvedTonnetzShape: () => settings.resolvedTonnetzShape,
    pitchSystem: () => settings.pitchSystem,
    addNotice: notices.addNotice,
    publishSnapshot,
    updateSession,
    isGestureActive,
  };
  const settings = createSettings(context);
  const soundFont = createSoundFont(context, settings);
  const midiOutputActions = createMidiOutput(context, {
    getSound: () => settings.sound,
    updateSound: (patch) =>
      settings.handleIntent({ type: 'update-sound', patch }),
  });
  const voiceRouting = createVoiceRouting({
    audio: ports.audio,
    midiOutput: midiOutputActions,
    ...(ports.soundFont === undefined ? {} : { soundFont: ports.soundFont }),
    getSound: () => settings.sound,
    soundFontReady: soundFont.destinationReady,
    soundFontGeneration: soundFont.generation,
    midiDeviceId: () => midiOutputActions.midiState().deviceId,
    tracks: () => state.editor.project.tracks,
    audioScheduleAheadSeconds: initial.audio.scheduleAheadSeconds,
    midiScheduleAheadSeconds: initial.audio.midiScheduleAheadSeconds,
  });
  const autosave = createAutosave(context);
  const audition = createAudition(context, voiceRouting, () =>
    playback.isPlaying(),
  );
  const follow = createFollow({
    context,
    isPlaying: () => playback.isPlaying(),
    mouse: () => settings.mouse,
  });
  const viewport = createViewportCommands({ context, isGestureActive });
  const headActions = createHead(context, {
    viewportContext: viewport.viewportContext,
    applyViewportResult: viewport.applyViewportResult,
    isPlaying: () => playback.isPlaying(),
    isFollowPlaybackSuspended: follow.isSuspended,
    isGestureActive,
    isRecording: () => recording.isRecording(),
    playbackTransport: () => playback.transport(),
    seekPlayback: (head) =>
      !recording.isRecording() && playback.seekPlayback(head),
  });
  const playback = createPlayback(context, {
    routing: voiceRouting,
    pagePlaybackHead(head): void {
      headActions.pagePlaybackHead(head);
    },
    onPlaybackStopped: follow.onPlaybackStopped,
    beforePlaybackStop(transport): void {
      recording.finish(transport);
    },
  });
  const timeMap = createTimeMap(context, { mouse: () => settings.mouse });
  const tracks = createTracks(
    context,
    {
      updateAudibleTracks: playback.updateAudibleTracks,
      destination: voiceRouting.destination,
    },
    () => settings.appearance.theme.trackPalette,
  );

  function stopForReplacement(): void {
    intentRouter.stopForReplacement();
  }

  function runShortcut(command: ShortcutCommand): void {
    intentRouter.handleIntent({ type: 'shortcut', command });
  }

  const projectFile = createProjectFile(context, {
    getSnapshot: () => snapshotBuilder.getSnapshot(),
    cancelHeadScrub: headActions.cancelHeadScrub,
    stopForReplacement,
    centeredScrollY: viewport.centeredScrollY,
    viewportContext: viewport.viewportContext,
    autosave,
    trackPalette: () => settings.appearance.theme.trackPalette,
  });
  const noteCommands = createNoteCommands(context, {
    head: headActions,
    tracks,
    makeSnapshot: () => snapshotBuilder.getSnapshot(),
    handleAudition: audition.handleAudition,
    mouse: () => settings.mouse,
    cancelGesture(): void {
      if (state.gesture.status === 'active')
        pointerActions.applyGestureInput({ type: 'cancel', reason: 'escape' });
    },
    isPlaying: () => playback.isPlaying(),
    seekPlayback: (head) =>
      !recording.isRecording() && playback.seekPlayback(head),
  });
  const clipboard = createClipboard(context, { noteCommands, tracks });
  const pointerActions = createPointer(context, {
    head: headActions,
    notes: noteCommands,
    tracks,
    getSnapshot: () => snapshotBuilder.getSnapshot(),
    makeScene: () => snapshotBuilder.makeScene(),
    handleAudition: audition.handleAudition,
    viewportContext: viewport.viewportContext,
    mouse: () => settings.mouse,
    openContextMenu(point, targetId): void {
      state.contextMenu = Object.freeze({
        point: Object.freeze({ ...point }),
        targetId,
      });
    },
    runShortcut,
    suspendFollowPlayback: follow.suspendFollowPlayback,
    isPlaying: () => playback.isPlaying(),
    seekPlayback: (head) =>
      !recording.isRecording() && playback.seekPlayback(head),
  });
  const trackPointerActions = createTrackPointer({
    context,
    tracks,
    mouse: () => settings.mouse,
    trackPanelMinimized: () => settings.layoutPreferences.trackPanelMinimized,
    runShortcut,
  });
  const stepInputActions = createStepInput(context, {
    getSnapshot: () => snapshotBuilder.getSnapshot(),
    makeNoteIds: noteCommands.makeNoteIds,
    commitNoteCommand: noteCommands.commitNoteCommand,
    handleAudition: audition.handleAudition,
  });
  const recording = createRecording(context, {
    getSnapshot: () => snapshotBuilder.getSnapshot(),
    playback,
    midiDeviceId: () => stepInputActions.midiState().deviceId,
    clearStepInput: stepInputActions.clearStepInput,
    sound: () => settings.sound,
    makeNoteIds: noteCommands.makeNoteIds,
    commitNoteCommand: noteCommands.commitNoteCommand,
    handleAudition: audition.handleAudition,
  });
  const snapshotBuilder = createSnapshotBuilder({
    context,
    settings,
    autosave,
    playback,
    projectFile,
    clipboard,
    pointer: pointerActions,
    head: headActions,
    trackPointer: trackPointerActions,
    stepInput: stepInputActions,
    midiOutput: midiOutputActions,
    soundFont,
    recording,
    audition,
    soundDestination: voiceRouting.destination,
    followSuspension: follow.suspension,
    notices: notices.notices,
    listeners,
  });
  const intentRouter = createIntentRouter({
    context,
    settings,
    notices,
    timeMap,
    pointer: pointerActions,
    trackPointer: trackPointerActions,
    stepInput: stepInputActions,
    midiOutput: midiOutputActions,
    soundFont,
    recording,
    projectFile,
    clipboard,
    tracks,
    follow,
    viewport,
    playback,
    head: headActions,
    notes: noteCommands,
    audition,
  });

  return Object.freeze({
    context,
    settings,
    autosave,
    audition,
    follow,
    viewport,
    head: headActions,
    playback,
    timeMap,
    tracks,
    projectFile,
    notes: noteCommands,
    clipboard,
    pointer: pointerActions,
    trackPointer: trackPointerActions,
    stepInput: stepInputActions,
    midiOutput: midiOutputActions,
    soundFont,
    recording,
    notices,
    snapshot: snapshotBuilder,
    router: intentRouter,
  });
}
