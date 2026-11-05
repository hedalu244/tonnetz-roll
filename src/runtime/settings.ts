import type { EditorSession } from '../application/editor';
import { applyConfigPatch, resolveAppearance } from '../application/config';
import type {
  AppearancePatch,
  Keymap,
  ConfigPatch,
  UserPreferences,
} from '../application/config';
import { sameKeyChord } from '../application/config';
import type { EditorContext } from './context';

export function createSettings(context: EditorContext) {
  let config = context.initial.config;
  let appearance = resolveAppearance(
    config.appearance,
    context.initial.themePresets,
  );
  let writeFailedNotified = false;
  let writeQueue = Promise.resolve();

  function sameKeymap(left: Keymap, right: Keymap): boolean {
    const commands = Object.keys(left) as (keyof Keymap)[];
    return commands.every((command) => {
      const leftChords = left[command];
      const rightChords = right[command];
      return (
        leftChords.length === rightChords.length &&
        leftChords.every((chord, index) => {
          const candidate = rightChords[index];
          return candidate !== undefined && sameKeyChord(chord, candidate);
        })
      );
    });
  }

  function retainKeymapReference(nextConfig: typeof config): typeof config {
    if (!sameKeymap(config.keymap, nextConfig.keymap)) return nextConfig;
    return Object.freeze({ ...nextConfig, keymap: config.keymap });
  }

  function sameGrid(
    left: EditorSession['grid'],
    right: EditorSession['grid'],
  ): boolean {
    return (
      left.noteQuarters === right.noteQuarters &&
      left.kind === right.kind &&
      left.swing === right.swing
    );
  }

  function persistConfig(nextConfig: typeof config): void {
    writeQueue = writeQueue.then(async () => {
      let saved: Awaited<ReturnType<typeof context.ports.config.write>>;
      try {
        saved = await context.ports.config.write(nextConfig);
      } catch {
        saved = {
          ok: false,
          error: {
            code: 'WriteFailed',
            message: '設定を保存できませんでした。',
          },
        };
      }
      if (context.disposed) return;
      if (!saved.ok) {
        if (!writeFailedNotified) context.addNotice(saved.error.message);
        writeFailedNotified = true;
        context.publishSnapshot();
        return;
      }
      writeFailedNotified = false;
    });
  }

  function updatePreferences(
    previousSession: EditorSession,
    session: EditorSession,
  ): void {
    const preferences: {
      -readonly [Key in keyof UserPreferences]?: UserPreferences[Key];
    } = {};
    if (previousSession.headAfterInsert !== session.headAfterInsert)
      preferences.headAfterInsert = session.headAfterInsert;
    if (previousSession.snapEnabled !== session.snapEnabled)
      preferences.snapEnabled = session.snapEnabled;
    if (!sameGrid(previousSession.grid, session.grid))
      preferences.grid = session.grid;
    if (previousSession.followPlayback !== session.followPlayback)
      preferences.followPlayback = session.followPlayback;
    if (previousSession.metronomeEnabled !== session.metronomeEnabled)
      preferences.metronomeEnabled = session.metronomeEnabled;
    if (previousSession.pasteToSourceTrack !== session.pasteToSourceTrack)
      preferences.pasteToSourceTrack = session.pasteToSourceTrack;
    if (previousSession.velocityLaneVisible !== session.velocityLaneVisible)
      preferences.velocityLaneVisible = session.velocityLaneVisible;

    if (Object.keys(preferences).length === 0) return;
    const updatedConfig = applyConfigPatch(config, { preferences });
    if (!updatedConfig.ok) {
      context.addNotice('設定を保存できませんでした。');
      return;
    }
    config = retainKeymapReference(updatedConfig.value);
    persistConfig(config);
  }

  function updateAppearance(patch: AppearancePatch): void {
    const updatedConfig = applyConfigPatch(config, { appearance: patch });
    if (!updatedConfig.ok) {
      context.addNotice('配色の設定が無効です。');
      return;
    }
    config = retainKeymapReference(updatedConfig.value);
    appearance = resolveAppearance(
      config.appearance,
      context.initial.themePresets,
    );
    persistConfig(config);
  }

  function updateKeymap(patch: Partial<Keymap>): void {
    const updatedConfig = applyConfigPatch(config, { keymap: patch });
    if (!updatedConfig.ok) {
      context.addNotice('キーマップの設定が無効です。');
      return;
    }
    if (sameKeymap(config.keymap, updatedConfig.value.keymap)) return;
    config = retainKeymapReference(updatedConfig.value);
    persistConfig(config);
  }

  function updateMouse(patch: NonNullable<ConfigPatch['mouse']>): void {
    const updatedConfig = applyConfigPatch(config, { mouse: patch });
    if (!updatedConfig.ok) {
      context.addNotice('マウスの設定が無効です。');
      return;
    }
    if (config.mouse === updatedConfig.value.mouse) return;
    config = retainKeymapReference(updatedConfig.value);
    persistConfig(config);
  }

  return {
    updatePreferences,
    updateAppearance,
    updateKeymap,
    updateMouse,
    get appearance() {
      return appearance;
    },
    get keymap() {
      return config.keymap;
    },
    get mouse() {
      return config.mouse;
    },
  };
}
