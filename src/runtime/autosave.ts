import type { TrackId, Project } from '../core/model';
import type { TrackView } from '../application/editor';
import { inspectPitchSpace } from '../core/pitch';
import type { EditorContext } from './context';

export function createAutosave(context: EditorContext) {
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
        if (context.disposed) return;
        await task();
      })
      .catch(() => {
        if (context.disposed) return;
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
    if (!context.disposed && !cleared.ok) {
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
          context.disposed ||
          context.editor.project !== project ||
          project === context.savedProject
        )
          return;
        let encoded: ReturnType<typeof context.ports.encodeProject>;
        try {
          encoded = context.ports.encodeProject(
            project,
            context.editor.session.trackViews,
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
          fileName: context.fileName,
          text: encoded.value,
        });
        enqueue(async () => {
          if (
            context.disposed ||
            context.editor.project !== project ||
            project === context.savedProject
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
          if (context.disposed || context.editor.project !== project) return;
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
    if (current !== context.savedProject) {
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
    const recovered = context.recoveredRecord;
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
      context.recoveredRecord = null;
      queueClear();
      context.addNotice(decoded.error.message);
      return;
    }
    const capabilities = inspectPitchSpace(decoded.value.project.space);
    if (!capabilities.ok || !capabilities.value.supportsStandardKeyboard) {
      context.addNotice(
        capabilities.ok
          ? 'この音律は現在のキーボード表示に対応していません。'
          : capabilities.error.message,
      );
      return;
    }
    const projectBeforeRestore = context.editor.project;
    replaceProject(
      decoded.value.project,
      decoded.value.trackViews,
      recovered.fileName,
      false,
    );
    if (context.editor.project === decoded.value.project) {
      context.savedProject = projectBeforeRestore;
      context.recoveredRecord = null;
    }
  }

  function discard(): void {
    context.recoveredRecord = null;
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
