import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import type {
  FileError,
  FilePort,
  OpenedFile,
  SaveFile,
  SaveTarget,
} from '../../ports';

type PermissionState = 'granted' | 'denied' | 'prompt';

interface WritableFile {
  write(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

interface BrowserFileHandle {
  getFile(): Promise<File>;
  createWritable(): Promise<WritableFile>;
  queryPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>;
}

interface PickerOptions {
  types?: readonly Readonly<{
    description: string;
    accept: Readonly<Record<string, readonly string[]>>;
  }>[];
  suggestedName?: string;
}

interface BrowserWindow extends Window {
  showOpenFilePicker?: (
    options: PickerOptions & { multiple: false },
  ) => Promise<readonly BrowserFileHandle[]>;
  showSaveFilePicker?: (options: PickerOptions) => Promise<BrowserFileHandle>;
}

function fileError(code: FileError['code'], message: string): FileError {
  return Object.freeze({ code, message });
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'AbortError'
  );
}

function extensions(kind: 'project' | 'midi'): readonly string[] {
  return kind === 'project'
    ? Object.freeze(['.tonnetz.json', '.json'])
    : Object.freeze(['.mid', '.midi']);
}

function pickerTypes(
  kind: 'project' | 'midi',
): NonNullable<PickerOptions['types']> {
  return kind === 'project'
    ? [
        {
          description: 'Tonnetz Roll プロジェクト',
          accept: { 'application/json': extensions(kind) },
        },
      ]
    : [
        {
          description: 'MIDI ファイル',
          accept: { 'audio/midi': extensions(kind) },
        },
      ];
}

async function readHandle(
  handle: BrowserFileHandle,
): Promise<Result<OpenedFile, FileError>> {
  try {
    const file = await handle.getFile();
    const buffer = await file.arrayBuffer();
    return ok({ name: file.name, bytes: new Uint8Array(buffer) });
  } catch {
    return err(fileError('ReadFailed', 'ファイルを読み込めませんでした。'));
  }
}

function openWithInput(
  kind: 'project' | 'midi',
  selectHandle: (handle: BrowserFileHandle | null) => void,
): Promise<Result<OpenedFile | null, FileError>> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = extensions(kind).join(',');

    let settled = false;
    const finish = (result: Result<OpenedFile | null, FileError>): void => {
      if (settled) return;
      settled = true;
      input.removeEventListener('change', onChange);
      input.removeEventListener('cancel', onCancel);
      input.remove();
      resolve(result);
    };
    const onChange = () => {
      const file = input.files?.item(0);
      if (file === null || file === undefined) {
        finish(ok(null));
        return;
      }
      selectHandle(null);
      void file
        .arrayBuffer()
        .then((buffer) =>
          finish(ok({ name: file.name, bytes: new Uint8Array(buffer) })),
        )
        .catch(() =>
          finish(
            err(fileError('ReadFailed', 'ファイルを読み込めませんでした。')),
          ),
        );
    };
    const onCancel = () => finish(ok(null));

    input.addEventListener('change', onChange);
    input.addEventListener('cancel', onCancel);
    try {
      if (document.body === null) {
        finish(
          err(fileError('ReadFailed', 'ファイルを読み込めませんでした。')),
        );
        return;
      }
      document.body.append(input);
      input.click();
    } catch {
      finish(err(fileError('ReadFailed', 'ファイルを読み込めませんでした。')));
    }
  });
}

async function download(file: SaveFile): Promise<Result<'saved', FileError>> {
  try {
    const blob = new Blob([new Uint8Array(file.bytes).buffer], {
      type: file.mimeType,
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return ok('saved');
  } catch {
    return err(fileError('WriteFailed', 'ファイルを保存できませんでした。'));
  }
}

async function writeHandle(
  handle: BrowserFileHandle,
  file: SaveFile,
): Promise<Result<'saved', FileError>> {
  try {
    const writable = await handle.createWritable();
    await writable.write(file.bytes);
    await writable.close();
    return ok('saved');
  } catch {
    return err(fileError('WriteFailed', 'ファイルを書き込めませんでした。'));
  }
}

export function createBrowserFilePort(): FilePort {
  let currentHandle: BrowserFileHandle | null = null;
  const browserWindow = window as BrowserWindow;

  async function saveAs(
    file: SaveFile,
    rememberCurrent: boolean,
  ): Promise<Result<'saved' | 'cancelled', FileError>> {
    if (browserWindow.showSaveFilePicker === undefined) return download(file);
    try {
      const handle = await browserWindow.showSaveFilePicker({
        suggestedName: file.name,
        types: [
          {
            description:
              file.mimeType === 'application/json'
                ? 'Tonnetz Roll プロジェクト'
                : 'ファイル',
            accept: {
              [file.mimeType]:
                file.mimeType === 'application/json'
                  ? ['.tonnetz.json', '.json']
                  : [file.name.slice(file.name.lastIndexOf('.'))],
            },
          },
        ],
      });
      const written = await writeHandle(handle, file);
      if (written.ok && rememberCurrent) currentHandle = handle;
      return written;
    } catch (error) {
      if (isAbortError(error)) return ok('cancelled');
      return err(fileError('WriteFailed', '保存先を開けませんでした。'));
    }
  }

  return {
    async open(kind) {
      if (browserWindow.showOpenFilePicker === undefined) {
        return openWithInput(kind, (handle) => {
          currentHandle = handle;
        });
      }
      try {
        const handles = await browserWindow.showOpenFilePicker({
          multiple: false,
          types: pickerTypes(kind),
        });
        const handle = handles[0];
        if (handle === undefined) return ok(null);
        const opened = await readHandle(handle);
        if (opened.ok) currentHandle = kind === 'project' ? handle : null;
        return opened;
      } catch (error) {
        if (isAbortError(error)) return ok(null);
        return err(fileError('ReadFailed', 'ファイルを読み込めませんでした。'));
      }
    },

    async save(file, target: SaveTarget) {
      if (target === 'current' && currentHandle !== null) {
        const handle = currentHandle;
        try {
          const permission = await handle.queryPermission?.({
            mode: 'readwrite',
          });
          const granted =
            permission === undefined ||
            permission === 'granted' ||
            (await handle.requestPermission?.({ mode: 'readwrite' })) ===
              'granted';
          if (granted) return writeHandle(handle, file);
        } catch {
          currentHandle = null;
        }
        currentHandle = null;
      }
      return saveAs(file, target !== 'export');
    },
  };
}
