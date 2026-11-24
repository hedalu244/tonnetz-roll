import type { EditorSession } from '../application/editor';
import type { EditorIntent } from '../application/interaction';
import {
  applyConfigPatch,
  applyLayoutPatch,
  resolveAppearance,
  sameConfigValue,
} from '../application/config';
import type {
  AppearancePatch,
  Keymap,
  ConfigPatch,
  LayoutPreferences,
  SoundPreferences,
  UserPreferences,
  ShortcutCommand,
} from '../application/config';
import { isValidGridSpec } from '../core/timeline';
import { resolveTonnetzShape } from '../core/geometry';
import { buildPitchSystem } from '../core/pitch';
import type { PitchSystem, PitchSystemDefinition } from '../core/pitch';
import { sameKeyChord } from '../application/config';
import type { LayoutAnchor } from '../application/scene';
import type { EditorRuntimeContext } from './context';

export function createSettings(context: EditorRuntimeContext) {
  let config = context.initial.config;
  let viewSpace = context.state.editor.project.space;
  let viewShape = config.tonnetzShape;
  let viewDeformation = config.tonnetzDeformation;
  let view = shapeView();
  let pitchSpace: typeof context.state.editor.project.space | null = null;
  let pitchDefinition: PitchSystemDefinition | null = null;
  let pitchSystem: PitchSystem | undefined;

  function currentPitchSystem(): PitchSystem {
    const space = context.state.editor.project.space;
    const definition = context.initial.pitchSystemDefinition;
    if (pitchSpace !== space || pitchDefinition !== definition) {
      const resolved = buildPitchSystem(space, definition);
      if (!resolved.ok) {
        throw new Error(
          `音高の体系を構築できません (${resolved.error.code}): ${resolved.error.message}`,
        );
      }
      pitchSpace = space;
      pitchDefinition = definition;
      pitchSystem = resolved.value;
    }
    if (pitchSystem === undefined)
      throw new Error('音高の体系が初期化されていません。');
    return pitchSystem;
  }

  function shapeView() {
    const resolved = resolveTonnetzShape(
      context.state.editor.project.space,
      config.tonnetzShape,
    );
    if (!resolved.ok) return context.initial.view;
    return Object.freeze({
      ...context.initial.view,
      tonnetzHorizontalForm: resolved.value.horizontalForm,
      tonnetzEdges: resolved.value.edges,
      tonnetzNodeSize: resolved.value.nodeSize,
      tonnetzDeformation: config.tonnetzDeformation,
    });
  }

  function currentView() {
    if (
      viewSpace !== context.state.editor.project.space ||
      viewShape !== config.tonnetzShape ||
      viewDeformation !== config.tonnetzDeformation
    ) {
      viewSpace = context.state.editor.project.space;
      viewShape = config.tonnetzShape;
      viewDeformation = config.tonnetzDeformation;
      view = shapeView();
    }
    return view;
  }
  let layoutPreview: LayoutPreferences | null = null;
  let layoutAnchor: LayoutAnchor | null = null;
  let appearance = resolveAppearance(
    config.appearance,
    context.initial.themePresets,
  );
  let writeFailedNotified = false;
  let writeQueue = Promise.resolve();

  function currentLayoutPreferences(): LayoutPreferences {
    return layoutPreview ?? config.layout;
  }

  function layoutChangedBy(update: () => void): boolean {
    const before = currentLayoutPreferences();
    update();
    return !sameConfigValue(before, currentLayoutPreferences());
  }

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
      if (context.state.disposed) return;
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
    if (previousSession.velocityLaneMinimized !== session.velocityLaneMinimized)
      preferences.velocityLaneMinimized = session.velocityLaneMinimized;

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
      context.addNotice('キー割当の設定が無効です。');
      return;
    }
    if (sameKeymap(config.keymap, updatedConfig.value.keymap)) return;
    config = retainKeymapReference(updatedConfig.value);
    persistConfig(config);
  }

  function updateTonnetzShape(
    patch: NonNullable<ConfigPatch['tonnetzShape']>,
  ): void {
    const updated = applyConfigPatch(config, { tonnetzShape: patch });
    if (
      !updated.ok ||
      !resolveTonnetzShape(
        context.state.editor.project.space,
        updated.value.tonnetzShape,
      ).ok
    ) {
      context.addNotice('トネッツ図の形の設定が無効です。');
      return;
    }
    if (updated.value.tonnetzShape === config.tonnetzShape) return;
    config = retainKeymapReference(updated.value);
    persistConfig(config);
  }

  function updateSound(patch: Partial<SoundPreferences>): void {
    const updated = applyConfigPatch(config, { sound: patch });
    if (!updated.ok) {
      context.addNotice('音とMIDI機器の設定が無効です。');
      return;
    }
    if (updated.value.sound === config.sound) return;
    config = retainKeymapReference(updated.value);
    persistConfig(config);
  }

  function updateTonnetzDeformation(
    patch: NonNullable<ConfigPatch['tonnetzDeformation']>,
  ): void {
    const updated = applyConfigPatch(config, { tonnetzDeformation: patch });
    if (!updated.ok) {
      context.addNotice('トネッツ図の変形の設定が無効です。');
      return;
    }
    if (updated.value.tonnetzDeformation === config.tonnetzDeformation) return;
    config = retainKeymapReference(updated.value);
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

  function previewLayout(patch: Partial<LayoutPreferences>): boolean {
    if (context.isGestureActive()) return false;
    const updatedLayout = applyLayoutPatch(config.layout, patch);
    if (!updatedLayout.ok) return false;
    return layoutChangedBy(() => {
      if (layoutPreview === null)
        layoutAnchor = Object.freeze({
          layoutPreferences: config.layout,
          size: context.state.size,
        });
      layoutPreview = updatedLayout.value;
    });
  }

  function updateLayout(patch: Partial<LayoutPreferences>): boolean {
    if (context.isGestureActive()) return false;
    const updatedConfig = applyConfigPatch(config, { layout: patch });
    return layoutChangedBy(() => {
      if (!updatedConfig.ok) {
        context.addNotice('領域の大きさと表示の設定が無効です。');
      } else if (updatedConfig.value.layout !== config.layout) {
        config = retainKeymapReference(updatedConfig.value);
        persistConfig(config);
      }
      layoutPreview = null;
      layoutAnchor = null;
    });
  }

  function cancelLayoutPreview(): boolean {
    return layoutChangedBy(() => {
      layoutPreview = null;
      layoutAnchor = null;
    });
  }

  function handleIntent(intent: EditorIntent): boolean {
    switch (intent.type) {
      case 'update-tonnetz-shape':
        updateTonnetzShape(intent.patch);
        return true;
      case 'update-tonnetz-deformation':
        updateTonnetzDeformation(intent.patch);
        return true;
      case 'update-sound':
        updateSound(intent.patch);
        return true;
      case 'update-appearance':
        updateAppearance(intent.patch);
        return true;
      case 'update-keymap':
        updateKeymap(intent.patch);
        return true;
      case 'update-mouse':
        updateMouse(intent.patch);
        return true;
      case 'set-head-after-insert':
        context.updateSession({ headAfterInsert: intent.value });
        return true;
      case 'set-snap-enabled':
        context.updateSession({ snapEnabled: intent.value });
        return true;
      case 'set-grid':
        if (!isValidGridSpec(intent.value)) {
          context.addNotice('スナップ間隔の設定が無効です。');
        } else {
          context.updateSession({ grid: Object.freeze({ ...intent.value }) });
        }
        return true;
      default:
        return false;
    }
  }

  function handleShortcut(
    command: ShortcutCommand,
    updateMetronome: (enabled: boolean) => void,
  ): boolean {
    if (command === 'toggle-loop') {
      context.updateSession({
        loopEnabled: !context.state.editor.session.loopEnabled,
      });
      return true;
    }
    if (command === 'toggle-metronome') {
      context.updateSession({
        metronomeEnabled: !context.state.editor.session.metronomeEnabled,
      });
      updateMetronome(context.state.editor.session.metronomeEnabled);
      return true;
    }
    if (command === 'toggle-snap') {
      context.updateSession({
        snapEnabled: !context.state.editor.session.snapEnabled,
      });
      return true;
    }
    return false;
  }

  return {
    updatePreferences,
    updateAppearance,
    updateKeymap,
    updateMouse,
    handleIntent,
    handleShortcut,
    get appearance() {
      return appearance;
    },
    get tonnetzShape() {
      return config.tonnetzShape;
    },
    get tonnetzDeformation() {
      return config.tonnetzDeformation;
    },
    get sound() {
      return config.sound;
    },
    get viewConfig() {
      return currentView();
    },
    get pitchSystem() {
      return currentPitchSystem();
    },
    get keymap() {
      return config.keymap;
    },
    get mouse() {
      return config.mouse;
    },
    get layoutPreferences() {
      return currentLayoutPreferences();
    },
    get layoutAnchor() {
      return layoutAnchor;
    },
    isLayoutPreviewing: () => layoutPreview !== null,
    previewLayout,
    updateLayout,
    cancelLayoutPreview,
  };
}
