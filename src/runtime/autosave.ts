import type { TrackId, Project } from '../core/model';
import type { TrackView } from '../application/editor';
import type { EditorRuntimeContext } from './context';
import { validateEditableProject } from './project-compatibility';

export function createAutosave(context: EditorRuntimeContext) {
  let timerCleanup: (() => void) | null = null;
  let queue = Promise.resolve();
  let replacementClearQueued = false;
  let writeFailedNotified = false;

  function stopTimer(): void {
    timerCleanup?.();
    timerCleanup = null;
  }

  function enqueue(task: () => Promise<void>): void {
    queue = queue
      .then(async () => {
        if (context.state.disposed) return;
        await task();
      })
      .catch(() => {
        if (context.state.disposed) return;
        context.addNotice('自動保存を実行できませんでした。');
        context.publishSnapshot();
      });
  }

  async function clearRecord(): Promise<void> {
    let cleared: Awaited<ReturnType<typeof context.ports.autosave.clear>>;
    try {
      cleared = await context.ports.autosave.clear();
    } catch {
      cleared = {
        ok: false,
        error: {
          code: 'WriteFailed',
          message: '自動保存を消去できませんでした。',
        },
      };
    }
    if (!context.state.disposed && !cleared.ok) {
      context.addNotice(cleared.error.message);
      context.publishSnapshot();
    }
  }

  function queueClear(): void {
    enqueue(clearRecord);
  }

  function schedule(project: Project): void {
    stopTimer();
    timerCleanup = context.ports.timers.after(
      context.initial.autosaveDelayMs,
      () => {
        timerCleanup = null;
        if (
          context.state.disposed ||
          context.state.editor.project !== project ||
          project === context.state.savedProject
        )
          return;
        let encoded: ReturnType<typeof context.ports.encodeProject>;
        try {
          encoded = context.ports.encodeProject(
            project,
            context.state.editor.session.trackViews,
          );
        } catch {
          context.addNotice('自動保存用のプロジェクトを作成できませんでした。');
          context.publishSnapshot();
          return;
        }
        if (!encoded.ok) {
          context.addNotice(encoded.error.message);
          context.publishSnapshot();
          return;
        }
        const record = Object.freeze({
          fileName: context.state.fileName,
          text: encoded.value,
        });
        enqueue(async () => {
          if (
            context.state.disposed ||
            context.state.editor.project !== project ||
            project === context.state.savedProject
          )
            return;
          let written: Awaited<ReturnType<typeof context.ports.autosave.write>>;
          try {
            written = await context.ports.autosave.write(record);
          } catch {
            written = {
              ok: false,
              error: {
                code: 'WriteFailed',
                message: '自動保存を書き込めませんでした。',
              },
            };
          }
          if (
            context.state.disposed ||
            context.state.editor.project !== project
          )
            return;
          if (!written.ok) {
            if (!writeFailedNotified) context.addNotice(written.error.message);
            writeFailedNotified = true;
            context.publishSnapshot();
            return;
          }
          writeFailedNotified = false;
          stopTimer();
        });
      },
    );
  }

  function onProjectChanged(previous: Project, current: Project): void {
    if (previous === current) return;
    if (current !== context.state.savedProject) {
      schedule(current);
    } else {
      stopTimer();
      if (!replacementClearQueued) queueClear();
    }
    replacementClearQueued = false;
  }

  function clearForReplacement(): void {
    stopTimer();
    queueClear();
    replacementClearQueued = true;
  }

  function restore(
    replaceProject: (
      project: Project,
      trackViews: Readonly<Record<TrackId, TrackView>>,
      fileName: string,
      saveTarget: boolean,
    ) => void,
  ): void {
    const recovered = context.state.recoveredRecord;
    if (recovered === null) return;
    let decoded: ReturnType<typeof context.ports.decodeProject>;
    try {
      decoded = context.ports.decodeProject(recovered.text);
    } catch {
      decoded = {
        ok: false,
        error: {
          code: 'InvalidJson',
          message: '自動保存のプロジェクトを解析できませんでした。',
        },
      };
    }
    if (!decoded.ok) {
      context.state.recoveredRecord = null;
      queueClear();
      context.addNotice(decoded.error.message);
      return;
    }
    const compatibility = validateEditableProject(decoded.value.project);
    if (!compatibility.ok) {
      context.addNotice(compatibility.error.message);
      return;
    }
    const projectBeforeRestore = context.state.editor.project;
    replaceProject(
      decoded.value.project,
      decoded.value.trackViews,
      recovered.fileName,
      false,
    );
    if (context.state.editor.project === decoded.value.project) {
      context.state.savedProject = projectBeforeRestore;
      context.state.recoveredRecord = null;
    }
  }

  function discard(): void {
    context.state.recoveredRecord = null;
    queueClear();
  }

  return {
    schedule,
    stopTimer,
    queueClear,
    onProjectChanged,
    onSnapshotPublished(): void {
      replacementClearQueued = false;
    },
    clearForReplacement,
    restore,
    discard,
    dispose: stopTimer,
  };
}
