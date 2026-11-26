import type { SoundFontSnapshot } from '../application/interaction';
import type { EditorIntent } from '../application/interaction';
import type { EditorRuntimeContext } from './context';
import type { createSettings } from './settings';

export function createSoundFont(
  context: EditorRuntimeContext,
  settings: ReturnType<typeof createSettings>,
) {
  let operation = 0;
  let generation = 0;
  let readyName: string | null = null;
  let loading = false;
  let error: string | null = null;

  function snapshot(): SoundFontSnapshot {
    return Object.freeze({
      status: loading ? 'loading' : readyName === null ? 'empty' : 'ready',
      name: readyName,
      error,
    });
  }

  function destinationReady(): boolean {
    return context.ports.soundFont !== undefined && readyName !== null;
  }

  async function chooseAndLoad(): Promise<void> {
    if (loading) return;
    const files = context.ports.files;
    if (
      files.openSoundFont === undefined ||
      context.ports.soundFont === undefined
    ) {
      error = 'SoundFontを読み込めません。';
      context.addNotice(error);
      context.publishSnapshot();
      return;
    }
    const token = ++operation;
    loading = true;
    error = null;
    context.publishSnapshot();
    let selected: Awaited<
      ReturnType<NonNullable<typeof files.openSoundFont>>
    > | null;
    try {
      selected = await files.openSoundFont();
    } catch {
      selected = null;
    }
    if (context.state.disposed || token !== operation) return;
    if (selected === null) {
      loading = false;
      error = 'SoundFontファイルを開けませんでした。';
      context.addNotice(error);
      context.publishSnapshot();
      return;
    }
    if (!selected.ok) {
      loading = false;
      error = selected.error.message;
      context.addNotice(error);
      context.publishSnapshot();
      return;
    }
    if (selected.value === null) {
      loading = false;
      context.publishSnapshot();
      return;
    }

    let result: Awaited<ReturnType<typeof context.ports.soundFont.load>> | null;
    try {
      result = await context.ports.soundFont.load(selected.value.bytes);
    } catch {
      result = null;
    }
    if (context.state.disposed || token !== operation) return;
    loading = false;
    if (result === null || !result.ok) {
      error = result?.error.message ?? 'SoundFontを読み込めませんでした。';
      context.addNotice(error);
      context.publishSnapshot();
      return;
    }
    readyName = selected.value.name;
    generation += 1;
    error = null;
    settings.handleIntent({
      type: 'update-sound',
      patch: { output: 'soundfont', soundFontName: readyName },
    });
    context.publishSnapshot();
  }

  function unload(): void {
    operation += 1;
    loading = false;
    error = null;
    if (context.ports.soundFont !== undefined) {
      context.ports.soundFont.stopAll(context.ports.audio.now());
      context.ports.soundFont.unload();
    }
    if (readyName !== null) {
      readyName = null;
      generation += 1;
    }
    settings.handleIntent({
      type: 'update-sound',
      patch: { output: 'built-in', soundFontName: null },
    });
    context.publishSnapshot();
  }

  function handleIntent(intent: EditorIntent): boolean {
    if (intent.type === 'load-soundfont') {
      void chooseAndLoad();
      return true;
    }
    if (intent.type === 'unload-soundfont') {
      unload();
      return true;
    }
    return false;
  }

  function dispose(): void {
    operation += 1;
    context.ports.soundFont?.stopAll(context.ports.audio.now());
    context.ports.soundFont?.unload();
    context.ports.soundFont?.dispose();
    readyName = null;
  }

  return Object.freeze({
    handleIntent,
    snapshot,
    destinationReady,
    destinationKey: () => generation,
    dispose,
  });
}
