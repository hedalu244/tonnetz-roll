import { createEditorState, clampViewport } from '../application/editor';
import type { TrackView } from '../application/editor';
import type { AppSnapshot } from '../application/interaction';
import { err, isPercussionTrack, ok } from '../core/model';
import type { Project, Result, Tick, TrackId } from '../core/model';
import { representativeProjection } from '../core/geometry';
import { inspectPitchSpace } from '../core/pitch';
import type {
  FileError,
  OpenedFile,
  ProjectDecoder,
  MidiDecoder,
  ProjectEncoder,
  ProjectSaveError,
  SaveFile,
} from '../ports';
import type { EditorContext } from './context';

export function projectTitleFromFileName(name: string): string {
  return name.replace(/\.tonnetz\.json$/i, '').replace(/\.json$/i, '') || name;
}

export function encodeProjectSaveFile(
  project: Project,
  trackViews: Readonly<Record<TrackId, TrackView>>,
  fileTitle: string,
  encoder: ProjectEncoder,
): Result<SaveFile, ProjectSaveError> {
  try {
    const encoded = encoder(project, trackViews);
    if (!encoded.ok) return encoded;
    return ok(
      Object.freeze({
        name: `${fileTitle}.tonnetz.json`,
        mimeType: 'application/json',
        bytes: new TextEncoder().encode(encoded.value),
      }),
    );
  } catch {
    return err(
      Object.freeze({
        code: 'EncodeFailed',
        message: 'プロジェクトを保存用データに変換できませんでした。',
      }),
    );
  }
}

type PendingReplacement =
  'new' | 'open-project' | 'open-midi' | 'dropped-file' | null;
type PendingDroppedFile = Readonly<{
  kind: 'project' | 'midi';
  file: OpenedFile;
  projection: ReturnType<typeof representativeProjection> | null;
}>;
type OpenFileProjection = Readonly<{
  operation: number;
  value: ReturnType<typeof representativeProjection> | null;
}>;

type ProjectFileDependencies = Readonly<{
  getSnapshot(): AppSnapshot;
  cancelHeadScrub(): void;
  stopForReplacement(): void;
  centeredScrollY(
    project: Project,
    trackViews: Readonly<Record<TrackId, TrackView>>,
  ): number;
  autosave: Readonly<{
    stopTimer(): void;
    queueClear(): void;
    clearForReplacement(): void;
  }>;
}>;

export function createProjectFile(
  context: EditorContext,
  deps: ProjectFileDependencies,
) {
  let hasSaveTarget = false;
  let pendingReplacement: PendingReplacement = null;
  let pendingDroppedFile: PendingDroppedFile | null = null;
  let openFileProjection: OpenFileProjection | null = null;
  let loading = false;
  let fileOpenOperation = 0;

  function replaceProject(
    project: Project,
    trackViews: Readonly<Record<TrackId, TrackView>>,
    nextFileName: string,
    saveTarget: boolean,
    emptyTrackMessage = 'プロジェクトにトラックがありません。',
  ): void {
    deps.stopForReplacement();
    const editTrack =
      project.tracks.find((track) => !isPercussionTrack(track)) ??
      project.tracks[0];
    if (editTrack === undefined) {
      context.addNotice(emptyTrackMessage);
      return;
    }

    const editHead = 0 as Tick;
    const session = {
      ...context.editor.session,
      editHead,
      loop: null,
      loopEnabled: false,
      selection: [],
      editTrackId: editTrack.id,
      trackViews,
      viewport: {
        ...context.editor.session.viewport,
        scrollTick: editHead,
        pixelsPerTick:
          (context.editor.session.viewport.pixelsPerTick *
            context.editor.project.ppq) /
          project.ppq,
        scrollY: deps.centeredScrollY(project, trackViews),
      },
    };
    const viewport = clampViewport(session.viewport, {
      project,
      timelineDefaults: context.initial.timelineDefaults,
      editHead,
      view: context.initial.view,
      size: context.size,
      velocityLaneVisible: session.velocityLaneVisible,
    });
    deps.autosave.clearForReplacement();
    context.recoveredRecord = null;
    context.editor = createEditorState(
      project,
      viewport.ok ? { ...session, viewport: viewport.value } : session,
    );
    context.savedProject = project;
    context.fileName = nextFileName;
    hasSaveTarget = saveTarget;
    if (!viewport.ok) context.addNotice(viewport.error.message);
  }

  function stopForFileOpen(): void {
    loading = true;
    deps.stopForReplacement();
  }

  function startFileOpen(kind: 'project' | 'midi'): void {
    const operation = ++fileOpenOperation;
    const tonnetz = deps.getSnapshot().scene.geometry.tonnetz;
    openFileProjection = Object.freeze({
      operation,
      value: tonnetz === null ? null : representativeProjection(tonnetz),
    });
    pendingReplacement = null;
    pendingDroppedFile = null;
    stopForFileOpen();

    void (async () => {
      let opened: Result<OpenedFile | null, FileError>;
      try {
        opened = await context.ports.files.open(kind);
      } catch {
        opened = {
          ok: false,
          error: {
            code: 'ReadFailed',
            message: 'MIDI ファイルを読み込めませんでした。',
          },
        };
      }
      if (context.disposed || operation !== fileOpenOperation) return;
      if (!opened.ok) {
        loading = false;
        context.addNotice(opened.error.message);
        context.publishSnapshot();
        return;
      }
      if (opened.value === null) {
        loading = false;
        context.publishSnapshot();
        return;
      }
      applyOpenedFile(kind, opened.value, operation);
    })();
  }

  function applyOpenedFile(
    kind: 'project' | 'midi',
    file: OpenedFile,
    operation: number,
  ): void {
    if (context.disposed || operation !== fileOpenOperation) return;
    if (!loading) stopForFileOpen();
    pendingReplacement = null;
    pendingDroppedFile = null;
    const currentSnapshot = deps.getSnapshot();
    const openedProjection =
      openFileProjection?.operation === operation
        ? openFileProjection.value
        : currentSnapshot.scene.geometry.tonnetz === null
          ? null
          : representativeProjection(currentSnapshot.scene.geometry.tonnetz);
    openFileProjection = null;
    const projection = kind === 'midi' ? openedProjection : null;
    if (kind === 'midi') {
      if (projection === null) {
        loading = false;
        context.addNotice('現在の表示設定では音高の代表座標を求められません。');
        context.publishSnapshot();
        return;
      }
      let idPrefix: string;
      try {
        idPrefix = `midi-${context.ports.nextNoteId()}`;
      } catch {
        loading = false;
        context.addNotice('MIDI 読み込み用の ID を作成できませんでした。');
        context.publishSnapshot();
        return;
      }

      let decoded: ReturnType<MidiDecoder>;
      try {
        const title = file.name.replace(/\.(mid|midi)$/i, '') || file.name;
        decoded = context.ports.decodeMidi(file.bytes, {
          space: context.editor.project.space,
          projection,
          midiReference: context.initial.midiReference,
          idPrefix,
          title,
        });
      } catch {
        decoded = {
          ok: false,
          error: {
            code: 'InvalidFile',
            message: 'MIDI ファイルを解析できませんでした。',
          },
        };
      }
      if (context.disposed || operation !== fileOpenOperation) return;
      loading = false;
      if (!decoded.ok) {
        context.addNotice(decoded.error.message);
        context.publishSnapshot();
        return;
      }

      const title = file.name.replace(/\.(mid|midi)$/i, '') || file.name;
      replaceProject(
        decoded.value.project,
        Object.freeze({}),
        title,
        false,
        '読み込んだ MIDI にトラックがありません。',
      );
      for (const diagnostic of decoded.value.diagnostics)
        context.addNotice(diagnostic.message, diagnostic.severity);
    } else {
      let decoded: ReturnType<ProjectDecoder>;
      try {
        decoded = context.ports.decodeProject(
          new TextDecoder().decode(file.bytes),
        );
      } catch {
        decoded = {
          ok: false,
          error: {
            code: 'InvalidJson',
            message: 'プロジェクトの JSON を解析できませんでした。',
          },
        };
      }
      if (context.disposed || operation !== fileOpenOperation) return;
      loading = false;
      if (!decoded.ok) {
        context.addNotice(decoded.error.message);
        context.publishSnapshot();
        return;
      }
      const capabilities = inspectPitchSpace(decoded.value.project.space);
      if (!capabilities.ok || !capabilities.value.supportsStandardKeyboard) {
        context.addNotice(
          capabilities.ok
            ? 'この音律は現在のキーボード表示に対応していません。'
            : capabilities.error.message,
        );
        context.publishSnapshot();
        return;
      }
      replaceProject(
        decoded.value.project,
        decoded.value.trackViews,
        projectTitleFromFileName(file.name),
        true,
      );
      for (const diagnostic of decoded.value.diagnostics)
        context.addNotice(diagnostic.message, diagnostic.severity);
    }
    context.publishSnapshot();
  }

  function requestDroppedFile(name: string, bytes: Uint8Array): void {
    const match = /\.([^.]+)$/.exec(name);
    const extension = match?.[1]?.toLowerCase();
    const kind =
      extension === 'mid' || extension === 'midi'
        ? 'midi'
        : extension === 'json'
          ? 'project'
          : null;
    if (kind === null) {
      context.addNotice('対応していないファイル形式です。');
      return;
    }
    const file = Object.freeze({ name, bytes: new Uint8Array(bytes) });
    const transform = deps.getSnapshot().scene.geometry.tonnetz;
    const projection =
      transform === null ? null : representativeProjection(transform);
    deps.cancelHeadScrub();
    if (deps.getSnapshot().dirty) {
      fileOpenOperation += 1;
      loading = false;
      pendingReplacement = 'dropped-file';
      pendingDroppedFile = Object.freeze({ kind, file, projection });
      return;
    }
    const operation = ++fileOpenOperation;
    openFileProjection = Object.freeze({ operation, value: projection });
    applyOpenedFile(kind, file, operation);
  }

  function requestReplacement(action: Exclude<PendingReplacement, null>): void {
    deps.cancelHeadScrub();
    pendingDroppedFile = null;
    openFileProjection = null;
    if (deps.getSnapshot().dirty) {
      fileOpenOperation += 1;
      loading = false;
      pendingReplacement = action;
      return;
    }
    if (action === 'new') {
      fileOpenOperation += 1;
      const project = context.initial.createNewProject();
      replaceProject(project, Object.freeze({}), project.title, false);
      return;
    }
    startFileOpen(action === 'open-project' ? 'project' : 'midi');
  }

  function confirmReplacement(): void {
    const replacement = pendingReplacement;
    pendingReplacement = null;
    if (replacement === 'new') {
      fileOpenOperation += 1;
      const project = context.initial.createNewProject();
      replaceProject(project, Object.freeze({}), project.title, false);
    } else if (replacement === 'dropped-file' && pendingDroppedFile !== null) {
      const droppedFile = pendingDroppedFile;
      pendingDroppedFile = null;
      const operation = ++fileOpenOperation;
      openFileProjection = Object.freeze({
        operation,
        value: droppedFile.projection,
      });
      applyOpenedFile(droppedFile.kind, droppedFile.file, operation);
    } else if (replacement !== null) {
      startFileOpen(replacement === 'open-project' ? 'project' : 'midi');
    }
  }

  function cancelReplacement(): void {
    pendingReplacement = null;
    pendingDroppedFile = null;
  }

  function requestProjectSave(target: 'current' | 'new'): void {
    const projectAtStart = context.editor.project;
    const viewsAtStart = context.editor.session.trackViews;
    const encoded = encodeProjectSaveFile(
      projectAtStart,
      viewsAtStart,
      context.fileName,
      context.ports.encodeProject,
    );
    if (!encoded.ok) {
      context.addNotice(encoded.error.message);
      return;
    }
    void (async () => {
      let saved: Result<'saved' | 'cancelled', FileError>;
      try {
        saved = await context.ports.files.save(encoded.value, target);
      } catch {
        saved = {
          ok: false,
          error: {
            code: 'WriteFailed',
            message: 'プロジェクトを保存できませんでした。',
          },
        };
      }
      if (context.disposed) return;
      if (!saved.ok) {
        context.addNotice(saved.error.message);
        context.publishSnapshot();
        return;
      }
      if (saved.value === 'cancelled') return;
      context.savedProject = projectAtStart;
      hasSaveTarget = true;
      context.fileName = projectTitleFromFileName(encoded.value.name);
      if (context.editor.project === projectAtStart) {
        deps.autosave.stopTimer();
        deps.autosave.queueClear();
      }
      context.publishSnapshot();
    })();
  }

  function saveProject(): void {
    requestProjectSave(hasSaveTarget ? 'current' : 'new');
  }

  function saveProjectAs(): void {
    requestProjectSave('new');
  }

  function exportProjectMidi(): void {
    const projectAtStart = context.editor.project;
    const fileNameAtStart = context.fileName;
    const encoded = context.ports.encodeMidi(projectAtStart, {
      midiReference: context.initial.midiReference,
      overlap: 'truncate',
    });
    if (!encoded.ok) {
      context.addNotice(encoded.error.message);
      return;
    }
    for (const diagnostic of encoded.value.diagnostics) {
      if (diagnostic.severity === 'warning')
        context.addNotice(diagnostic.message, diagnostic.severity);
    }

    void (async () => {
      let saved: Result<'saved' | 'cancelled', FileError>;
      try {
        saved = await context.ports.files.save(
          {
            name: `${fileNameAtStart}.mid`,
            mimeType: 'audio/midi',
            bytes: encoded.value.bytes,
          },
          'export',
        );
      } catch {
        saved = {
          ok: false,
          error: {
            code: 'WriteFailed',
            message: 'MIDI を書き出せませんでした。',
          },
        };
      }
      if (context.disposed) return;
      if (!saved.ok) context.addNotice(saved.error.message);
      context.publishSnapshot();
    })();
  }

  function dispose(): void {
    fileOpenOperation += 1;
    loading = false;
    pendingReplacement = null;
  }

  return {
    replaceProject,
    requestDroppedFile,
    requestReplacement,
    confirmReplacement,
    cancelReplacement,
    saveProject,
    saveProjectAs,
    exportProjectMidi,
    get loading() {
      return loading;
    },
    comparisonState: () => ({
      pendingReplacement,
      pendingRecovery: context.recoveredRecord?.fileName ?? null,
      savedProject: context.savedProject,
      fileName: context.fileName,
      loading,
    }),
    dispose,
  };
}
