import { err, ok, type Result } from '../core/model';
import type { OpenedFile } from '../ports';

const DEMO_LOAD_ERROR = 'デモ曲を読み込めませんでした。';

export async function loadDemoSong(
  fetcher: (url: string) => Promise<Response>,
  url: string,
  fileName: string,
): Promise<Result<OpenedFile, string>> {
  try {
    const response = await fetcher(url);
    if (!response.ok) return err(DEMO_LOAD_ERROR);

    return ok(
      Object.freeze({
        name: fileName,
        bytes: new Uint8Array(await response.arrayBuffer()),
      }),
    );
  } catch {
    return err(DEMO_LOAD_ERROR);
  }
}
