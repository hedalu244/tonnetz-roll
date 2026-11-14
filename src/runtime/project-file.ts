import {
  createEditorState,
  clampViewport,
  velocityLaneDisplay,
} from '../application/editor';
import type { TrackView } from '../application/editor';
import type { AppSnapshot } from '../application/interaction';
import { err, isPercussionTrack, ok } from '../core/model';
import type {
  Project,
  RepresentativeProjection,
  Result,
  Tick,
  TrackId,
} from '../core/model';
import { representativeProjection } from '../core/geometry';
import type {
  FileError,
  OpenedFile,
  ProjectDecoder,
  MidiDecoder,
  ProjectEncoder,
  ProjectSaveError,
  SaveFile,
} from '../ports';
import type { EditorRuntimeContext } from './context';
import { validateEditableProject } from './project-compatibility';

function projectTitleFromFileName(name: string): string {
  return name.replace(/\.tonnetz\.json$/i, '').replace(/\.json$/i, '') || name;
}

function encodeProjectSaveFile(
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

type OpenedFileRequest =
  | Readonly<{ kind: 'project'; file: OpenedFile }>
  | Readonly<{
      kind: 'midi';
      file: OpenedFile;
      projection: RepresentativeProjection | null;
    }>;

type PendingReplacement =
  | null
  | Readonly<{ kind: 'new' }>
  | Readonly<{ kind: 'open'; fileKind: 'project' | 'midi' }>
  | Readonly<{ kind: 'drop'; request: OpenedFileRequest }>;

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
  context: EditorRuntimeContext,
  deps: ProjectFileDependencies,
) {
  let hasSaveTarget = false;
  let pendingReplacement: PendingReplacement = null;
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
      ...context.state.editor.session,
      editHead,
      loop: null,
      loopEnabled: false,
      selection: [],
      editTrackId: editTrack.id,
      trackViews,
      viewport: {
        ...context.state.editor.session.viewport,
        scrollTick: editHead,
        pixelsPerTick:
          (context.state.editor.session.viewport.pixelsPerTick *
            context.state.editor.project.ppq) /
          project.ppq,
        scrollY: deps.centeredScrollY(project, trackViews),
      },
    };
    const viewport = clampViewport(session.viewport, {
      project,
      timelineDefaults: context.initial.timelineDefaults,
      editHead,
      view: context.initial.view,
      layoutPreferences: context.layoutPreferences(),
      size: context.state.size,
      velocityLane: velocityLaneDisplay(session),
    });
    deps.autosave.clearForReplacement();
    context.state.recoveredRecord = null;
    context.state.editor = createEditorState(
      project,
      viewport.ok ? { ...session, viewport: viewport.value } : session,
    );
    context.state.savedProject = project;
    context.state.fileName = nextFileName;
    hasSaveTarget = saveTarget;
    if (!viewport.ok) context.addNotice(viewport.error.message);
  }

  function stopForFileOpen(): void {
    loading = true;
    deps.stopForReplacement();
  }

  async function saveFile(
    file: SaveFile,
    target: 'current' | 'new' | 'export',
    fallbackMessage: string,
  ): Promise<Result<'saved' | 'cancelled', FileError>> {
    try {
      return await context.ports.files.save(file, target);
    } catch {
      return err(
        Object.freeze({ code: 'WriteFailed', message: fallbackMessage }),
      );
    }
  }

  function fileOpenFailureMessage(kind: 'project' | 'midi'): string {
    return kind === 'project'
      ? 'プロジェクトファイルを読み込めませんでした。'
      : 'MIDI ファイルを読み込めませんでした。';
  }

  function startFileOpen(kind: 'project' | 'midi'): void {
    const operation = ++fileOpenOperation;
    let projection: RepresentativeProjection | null = null;
    if (kind === 'midi') {
      const tonnetz = deps.getSnapshot().scene.geometry.tonnetz;
      projection = tonnetz === null ? null : representativeProjection(tonnetz);
    }
    pendingReplacement = null;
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
            message: fileOpenFailureMessage(kind),
          },
        };
      }
      if (context.state.disposed || operation !== fileOpenOperation) return;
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
      const request: OpenedFileRequest =
        kind === 'midi'
          ? Object.freeze({ kind, file: opened.value, projection })
          : Object.freeze({ kind, file: opened.value });
      applyOpenedFile(request, operation);
    })();
  }

  function applyOpenedFile(
    request: OpenedFileRequest,
    operation: number,
  ): void {
    if (context.state.disposed || operation !== fileOpenOperation) return;
    if (!loading) stopForFileOpen();
    pendingReplacement = null;
    if (request.kind === 'midi') applyOpenedMidiFile(request, operation);
    else applyOpenedProjectFile(request.file, operation);
  }

  function applyOpenedMidiFile(
    request: Extract<OpenedFileRequest, { kind: 'midi' }>,
    operation: number,
  ): void {
    const { file, projection } = request;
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

    const title = file.name.replace(/\.(mid|midi)$/i, '') || file.name;
    let decoded: ReturnType<MidiDecoder>;
    try {
      decoded = context.ports.decodeMidi(file.bytes, {
        space: context.state.editor.project.space,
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
    if (context.state.disposed || operation !== fileOpenOperation) return;
    loading = false;
    if (!decoded.ok) {
      context.addNotice(decoded.error.message);
      context.publishSnapshot();
      return;
    }

    replaceProject(
      decoded.value.project,
      Object.freeze({}),
      title,
      false,
      '読み込んだ MIDI にトラックがありません。',
    );
    for (const diagnostic of decoded.value.diagnostics)
      context.addNotice(diagnostic.message, diagnostic.severity);
    context.publishSnapshot();
  }

  function applyOpenedProjectFile(file: OpenedFile, operation: number): void {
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
    if (context.state.disposed || operation !== fileOpenOperation) return;
    loading = false;
    if (!decoded.ok) {
      context.addNotice(decoded.error.message);
      context.publishSnapshot();
      return;
    }
    const compatibility = validateEditableProject(decoded.value.project);
    if (!compatibility.ok) {
      context.addNotice(compatibility.error.message);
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
    let request: OpenedFileRequest;
    if (kind === 'midi') {
      const transform = deps.getSnapshot().scene.geometry.tonnetz;
      request = Object.freeze({
        kind,
        file,
        projection:
          transform === null ? null : representativeProjection(transform),
      });
    } else {
      request = Object.freeze({ kind, file });
    }
    deps.cancelHeadScrub();
    if (deps.getSnapshot().dirty) {
      fileOpenOperation += 1;
      loading = false;
      pendingReplacement = Object.freeze({ kind: 'drop', request });
      return;
    }
    const operation = ++fileOpenOperation;
    applyOpenedFile(request, operation);
  }

  function requestReplacement(
    action: 'new' | 'open-project' | 'open-midi',
  ): void {
    deps.cancelHeadScrub();
    if (deps.getSnapshot().dirty) {
      fileOpenOperation += 1;
      loading = false;
      pendingReplacement =
        action === 'new'
          ? Object.freeze({ kind: 'new' })
          : Object.freeze({
              kind: 'open',
              fileKind: action === 'open-project' ? 'project' : 'midi',
            });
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
    if (replacement === null) return;
    switch (replacement.kind) {
      case 'new': {
        fileOpenOperation += 1;
        const project = context.initial.createNewProject();
        replaceProject(project, Object.freeze({}), project.title, false);
        break;
      }
      case 'open':
        startFileOpen(replacement.fileKind);
        break;
      case 'drop':
        applyOpenedFile(replacement.request, ++fileOpenOperation);
        break;
    }
  }

  function cancelReplacement(): void {
    pendingReplacement = null;
  }

  function requestProjectSave(target: 'current' | 'new'): void {
    const projectAtStart = context.state.editor.project;
    const viewsAtStart = context.state.editor.session.trackViews;
    const encoded = encodeProjectSaveFile(
      projectAtStart,
      viewsAtStart,
      context.state.fileName,
      context.ports.encodeProject,
    );
    if (!encoded.ok) {
      context.addNotice(encoded.error.message);
      return;
    }
    void (async () => {
      const saved = await saveFile(
        encoded.value,
        target,
        'プロジェクトを保存できませんでした。',
      );
      if (context.state.disposed) return;
      if (!saved.ok) {
        context.addNotice(saved.error.message);
        context.publishSnapshot();
        return;
      }
      if (saved.value === 'cancelled') return;
      context.state.savedProject = projectAtStart;
      hasSaveTarget = true;
      context.state.fileName = projectTitleFromFileName(encoded.value.name);
      if (context.state.editor.project === projectAtStart) {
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
    const projectAtStart = context.state.editor.project;
    const fileNameAtStart = context.state.fileName;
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
      const saved = await saveFile(
        {
          name: `${fileNameAtStart}.mid`,
          mimeType: 'audio/midi',
          bytes: encoded.value.bytes,
        },
        'export',
        'MIDI を書き出せませんでした。',
      );
      if (context.state.disposed) return;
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
      pendingRecovery: context.state.recoveredRecord?.fileName ?? null,
      savedProject: context.state.savedProject,
      fileName: context.state.fileName,
      loading,
    }),
    dispose,
  };
}
