import type { EditorSession } from '../application/editor';
import { applyConfigPatch, resolveAppearance } from '../application/config';
import type { AppearancePatch, UserPreferences } from '../application/config';
import type { EditorContext } from './context';

export function createSettings(context: EditorContext) {
  let config = context.initial.config;
  let appearance = resolveAppearance(
    config.appearance,
    context.initial.themePresets,
  );
  let writeFailedNotified = false;
  let writeQueue = Promise.resolve();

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
    config = updatedConfig.value;
    persistConfig(config);
  }

  function updateAppearance(patch: AppearancePatch): void {
    const updatedConfig = applyConfigPatch(config, { appearance: patch });
    if (!updatedConfig.ok) {
      context.addNotice('配色の設定が無効です。');
      return;
    }
    config = updatedConfig.value;
    appearance = resolveAppearance(
      config.appearance,
      context.initial.themePresets,
    );
    persistConfig(config);
  }

  return {
    updatePreferences,
    updateAppearance,
    get appearance() {
      return appearance;
    },
  };
}
