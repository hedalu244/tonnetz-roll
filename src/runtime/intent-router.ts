import type { EditorIntent } from '../application/interaction';
import type { EditorRuntimeContext } from './context';
import type { createAudition } from './audition';
import type { createClipboard } from './clipboard';
import type { createFollow } from './follow';
import type { createHead } from './head';
import type { createNoteCommands } from './note-commands';
import type { createPlayback } from './playback';
import type { createRecording } from './recording';
import type { createPointer } from './pointer';
import type { createProjectFile } from './project-file';
import type { createSettings } from './settings';
import type { createSoundFont } from './soundfont';
import type { createStepInput } from './step-input';
import type { createMidiOutput } from './midi-output';
import type { createTimeMap } from './time-map';
import type { createTrackPointer } from './track-pointer';
import type { createTracks } from './tracks';
import type { createNotices } from './notices';
import type { createViewportCommands } from './viewport-commands';

type IntentRouterDependencies = Readonly<{
  context: EditorRuntimeContext;
  settings: ReturnType<typeof createSettings>;
  notices: ReturnType<typeof createNotices>;
  timeMap: ReturnType<typeof createTimeMap>;
  pointer: ReturnType<typeof createPointer>;
  trackPointer: ReturnType<typeof createTrackPointer>;
  stepInput: ReturnType<typeof createStepInput>;
  midiOutput: ReturnType<typeof createMidiOutput>;
  soundFont: ReturnType<typeof createSoundFont>;
  projectFile: ReturnType<typeof createProjectFile>;
  clipboard: ReturnType<typeof createClipboard>;
  tracks: ReturnType<typeof createTracks>;
  follow: ReturnType<typeof createFollow>;
  viewport: ReturnType<typeof createViewportCommands>;
  playback: ReturnType<typeof createPlayback>;
  recording: ReturnType<typeof createRecording>;
  head: ReturnType<typeof createHead>;
  notes: ReturnType<typeof createNoteCommands>;
  audition: ReturnType<typeof createAudition>;
}>;

export function createIntentRouter(dependencies: IntentRouterDependencies) {
  function clampIfLayoutChanged(changed: boolean): void {
    if (changed) dependencies.viewport.clampToArea();
  }

  function handleShortcut(
    intent: Extract<EditorIntent, { type: 'shortcut' }>,
  ): void {
    const command = intent.command;
    if (
      dependencies.recording.isRecording() &&
      (command === 'undo' || command === 'redo')
    )
      return;
    if (command === 'cancel') dependencies.trackPointer.clear();
    if (dependencies.head.isScrubbing() && command !== 'cancel') return;
    if (dependencies.head.handleShortcut(command)) {
      if (command === 'cancel') dependencies.pointer.clearPress();
      return;
    }
    if (dependencies.tracks.handleShortcut(command)) return;
    if (dependencies.notes.handleShortcut(intent)) {
      if (command === 'cancel') dependencies.pointer.clearPress();
      return;
    }
    if (dependencies.clipboard.handleShortcut(intent)) return;
    if (command === 'cancel') dependencies.pointer.clearPress();

    switch (command) {
      case 'save-project':
        dependencies.projectFile.saveProject();
        return;
      case 'save-project-as':
        dependencies.projectFile.saveProjectAs();
        return;
      case 'open-file':
        dependencies.projectFile.requestReplacement('open');
        return;
      case 'fit-song':
        dependencies.viewport.fitSong();
        return;
      case 'toggle-playback':
        dependencies.playback.togglePlayback(false);
        return;
      case 'toggle-recording':
        dependencies.recording.toggle();
        return;
      case 'toggle-loop':
      case 'toggle-metronome':
      case 'toggle-snap':
        dependencies.settings.handleShortcut(command, (enabled) =>
          dependencies.playback.updateMetronome(enabled),
        );
        return;
      default:
        return;
    }
  }

  function handleIntent(intent: EditorIntent): void {
    if (
      dependencies.settings.isLayoutPreviewing() &&
      (intent.type === 'pointer-down' ||
        intent.type === 'pointer-click-count' ||
        intent.type === 'pointer-wheel' ||
        intent.type === 'track-pointer-down' ||
        intent.type === 'track-click-count')
    )
      return;

    switch (intent.type) {
      case 'preview-layout':
        clampIfLayoutChanged(dependencies.settings.previewLayout(intent.patch));
        return;
      case 'update-layout':
        clampIfLayoutChanged(dependencies.settings.updateLayout(intent.patch));
        return;
      case 'cancel-layout-preview':
        clampIfLayoutChanged(dependencies.settings.cancelLayoutPreview());
        return;
      case 'update-appearance':
      case 'update-tonnetz-shape':
      case 'update-tonnetz-deformation':
      case 'update-tonnetz-display':
      case 'update-sound':
      case 'update-keymap':
      case 'update-mouse':
      case 'set-head-after-insert':
      case 'set-snap-enabled':
      case 'set-grid':
        dependencies.settings.handleIntent(intent);
        return;
      case 'update-playback-navigation':
        dependencies.settings.handleIntent(intent);
        dependencies.head.resetNavigationRepeat();
        return;
      case 'load-soundfont':
      case 'unload-soundfont':
        dependencies.soundFont.handleIntent(intent);
        return;
      case 'add-timeline-point':
      case 'set-timeline-point':
      case 'delete-timeline-point':
        dependencies.timeMap.handleIntent(intent);
        return;
      case 'pointer-down':
      case 'pointer-wheel':
      case 'pointer-click-count':
      case 'pointer-move':
      case 'pointer-up':
      case 'pointer-modifiers':
        dependencies.pointer.handleIntent(intent);
        return;
      case 'track-pointer-down':
      case 'track-pointer-move':
      case 'track-pointer-up':
      case 'track-pointer-cancel':
      case 'track-click-count':
        dependencies.trackPointer.handleIntent(intent);
        return;
      case 'close-context-menu':
        dependencies.context.state.contextMenu = null;
        return;
      case 'close-timeline-editor':
        dependencies.context.state.timelineEditor = null;
        return;
      case 'open-dropped-file':
        dependencies.projectFile.requestDroppedFile(intent.name, intent.bytes);
        return;
      case 'cancel-gesture':
        dependencies.pointer.handleIntent(intent);
        dependencies.trackPointer.clear();
        dependencies.context.state.contextMenu = null;
        dependencies.context.state.timelineEditor = null;
        return;
      case 'app-blurred':
        dependencies.pointer.handleIntent(intent);
        dependencies.trackPointer.clear();
        clampIfLayoutChanged(dependencies.settings.cancelLayoutPreview());
        dependencies.context.state.contextMenu = null;
        dependencies.context.state.timelineEditor = null;
        dependencies.stepInput.clearStepInput();
        dependencies.audition.stopAudition();
        return;
      case 'refresh-midi-devices':
        dependencies.stepInput.handleIntent(intent);
        dependencies.midiOutput.handleIntent(intent);
        return;
      case 'connect-midi-device':
      case 'disconnect-midi-device':
        dependencies.recording.finish(null);
        dependencies.stepInput.handleIntent(intent);
        return;
      case 'connect-midi-output':
      case 'disconnect-midi-output':
        dependencies.midiOutput.handleIntent(intent);
        return;
      case 'new-project':
        dependencies.projectFile.requestReplacement('new');
        return;
      case 'open-file':
        dependencies.projectFile.requestReplacement('open');
        return;
      case 'save-project':
        dependencies.projectFile.saveProject();
        return;
      case 'save-project-as':
        dependencies.projectFile.saveProjectAs();
        return;
      case 'export-midi':
        dependencies.projectFile.exportProjectMidi();
        return;
      case 'confirm-replace':
        dependencies.projectFile.confirmReplacement();
        return;
      case 'cancel-replace':
        dependencies.projectFile.cancelReplacement();
        return;
      case 'set-paste-to-source-track':
      case 'confirm-paste-unlock':
      case 'cancel-paste-unlock':
        dependencies.clipboard.handleIntent(intent);
        return;
      case 'set-edit-track':
      case 'add-track':
      case 'delete-track':
      case 'move-track':
      case 'set-track-channel':
      case 'set-track-color':
      case 'set-track-view':
      case 'set-track-solo-exclusive':
      case 'show-only-track':
      case 'show-all-tracks':
        dependencies.tracks.handleIntent(intent);
        return;
      case 'rename-track':
        dependencies.trackPointer.cancelRename(intent.trackId);
        dependencies.tracks.handleIntent(intent);
        return;
      case 'cancel-track-rename':
        dependencies.trackPointer.handleIntent(intent);
        return;
      case 'shortcut':
        handleShortcut(intent);
        return;
      case 'set-follow-playback':
      case 'resume-follow-playback':
        dependencies.follow.handleIntent(intent);
        return;
      case 'set-velocity-lane-visible':
      case 'set-velocity-lane-minimized':
      case 'zoom-time':
      case 'zoom-pitch':
      case 'scroll-pitch':
      case 'scroll-time':
      case 'scroll-to':
      case 'pan-tonnetz':
      case 'resize':
        dependencies.viewport.handleIntent(intent);
        return;
      case 'dismiss-notice':
      case 'dismiss-all-notices':
        dependencies.notices.handleIntent(intent);
        return;
    }
  }

  function stopForReplacement(): void {
    dependencies.follow.clear();
    if (dependencies.context.state.gesture.status === 'active')
      dependencies.pointer.applyGestureInput({
        type: 'cancel',
        reason: 'window-blur',
      });
    dependencies.pointer.clearPress();
    dependencies.trackPointer.stopForReplacement();
    dependencies.context.state.contextMenu = null;
    dependencies.context.state.timelineEditor = null;
    dependencies.head.cancelHeadScrub();
    dependencies.audition.stopAudition();
    dependencies.playback.stopForReplacement();
    dependencies.stepInput.resetInputMemory();
  }

  return Object.freeze({ handleIntent, stopForReplacement });
}
