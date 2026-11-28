import type {
  AppSnapshot,
  EditorController,
  EditorIntent,
} from '../application/interaction';
import type { EditorInitialState, EditorPorts } from './state';
import { createEditorRuntimeModules } from './modules';
import { createEditorRuntimeState } from './state';

export type { EditorInitialState, EditorPorts } from './state';

export function createEditor(
  initial: EditorInitialState,
  ports: EditorPorts,
): EditorController {
  const state = createEditorRuntimeState(initial);
  const listeners = new Set<() => void>();
  const modules = createEditorRuntimeModules(initial, ports, state, listeners);
  if (initial.recovered !== null) {
    const previousCheckpoint = modules.snapshot.captureRuntimeCheckpoint();
    modules.autosave.restore(modules.projectFile.replaceProject);
    modules.snapshot.publishIfChanged(previousCheckpoint);
  } else if (initial.initialFile !== null) {
    const previousCheckpoint = modules.snapshot.captureRuntimeCheckpoint();
    modules.projectFile.requestDroppedFile(
      initial.initialFile.name,
      initial.initialFile.bytes,
    );
    modules.snapshot.publishIfChanged(previousCheckpoint);
  }
  const unsubscribeMidi = ports.midiInput.subscribe((event) => {
    if (!modules.recording.handleMidiInput(event))
      modules.stepInput.handleMidiInput(event);
  });

  return {
    getSnapshot(): AppSnapshot {
      return modules.snapshot.getSnapshot();
    },
    subscribe(listener: () => void): () => void {
      if (state.disposed) return () => undefined;
      listeners.add(listener);
      let subscribed = true;
      return () => {
        if (!subscribed) return;
        subscribed = false;
        listeners.delete(listener);
      };
    },
    dispatch(intent: EditorIntent): void {
      if (state.disposed) return;
      const wasGestureActive = modules.follow.beginDispatch();
      const previousCheckpoint = modules.snapshot.captureRuntimeCheckpoint();
      modules.follow.beforeIntent(intent);
      modules.router.handleIntent(intent);
      modules.follow.afterDispatch(wasGestureActive);
      modules.recording.endIfTargetTrackMissing();
      modules.snapshot.publishIfChanged(previousCheckpoint);
    },
    dispose(): void {
      if (state.disposed) return;
      state.disposed = true;
      modules.follow.clear();
      modules.stepInput.invalidateOperations();
      modules.projectFile.dispose();
      modules.autosave.dispose();
      if (state.gesture.status === 'active')
        modules.pointer.applyGestureInput({
          type: 'cancel',
          reason: 'window-blur',
        });
      modules.pointer.clearPress();
      modules.head.cancelHeadScrub();
      modules.stepInput.clearStepInput();
      modules.audition.stopAudition();
      modules.playback.dispose();
      modules.midiOutput.dispose();
      modules.soundFont.dispose();
      ports.audio.stopAll(ports.audio.now());
      ports.audio.dispose();
      unsubscribeMidi();
      ports.midiInput.disconnect();
      listeners.clear();
    },
  };
}
