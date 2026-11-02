import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import { isValidGridSpec } from '../../core/timeline';
import type { GridSpec } from '../../core/timeline';
import {
  appearanceFrom,
  appearancePatchShapeIssues,
  mergeAppearancePatch,
} from './appearance';
import type {
  AppConfig,
  ConfigIssue,
  ConfigPatch,
  ConfigResolution,
  KeyChord,
  Keymap,
  ShortcutCommand,
  UserPreferences,
} from './config';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function issue(path: string, code: string, message: string): ConfigIssue {
  return Object.freeze({ path, code, message });
}

function unknownKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  diagnostics: ConfigIssue[],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      diagnostics.push(
        issue(
          path === '' ? key : `${path}.${key}`,
          'UnknownKey',
          '未知の設定項目を無視しました。',
        ),
      );
    }
  }
}

function preferencesFrom(
  defaults: UserPreferences,
  input: unknown,
  diagnostics: ConfigIssue[],
): UserPreferences {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(
      issue('preferences', 'InvalidValue', '設定の形式が不正です。'),
    );
    return defaults;
  }

  const keys = [
    'headAfterInsert',
    'snapEnabled',
    'grid',
    'followPlayback',
    'metronomeEnabled',
    'pasteToSourceTrack',
    'velocityLaneVisible',
  ] as const;
  unknownKeys(input, keys, 'preferences', diagnostics);

  let headAfterInsert = defaults.headAfterInsert;
  if ('headAfterInsert' in input) {
    if (
      input.headAfterInsert === 'drag-start' ||
      input.headAfterInsert === 'drag-end'
    )
      headAfterInsert = input.headAfterInsert;
    else
      diagnostics.push(
        issue(
          'preferences.headAfterInsert',
          'InvalidValue',
          '入力後の編集ヘッド設定が不正です。',
        ),
      );
  }

  const booleanPreference = (
    key:
      | 'snapEnabled'
      | 'followPlayback'
      | 'metronomeEnabled'
      | 'pasteToSourceTrack'
      | 'velocityLaneVisible',
    fallback: boolean,
  ): boolean => {
    if (!(key in input)) return fallback;
    const value = input[key];
    if (typeof value === 'boolean') return value;
    diagnostics.push(
      issue(`preferences.${key}`, 'InvalidValue', '設定値が不正です。'),
    );
    return fallback;
  };

  let grid = defaults.grid;
  if ('grid' in input) {
    const value = input.grid;
    if (isRecord(value)) {
      unknownKeys(
        value,
        ['noteQuarters', 'kind', 'swing'],
        'preferences.grid',
        diagnostics,
      );
      const candidate = { ...defaults.grid, ...value };
      if (isValidGridSpec(candidate as GridSpec)) {
        grid = Object.freeze({
          noteQuarters: candidate.noteQuarters as number,
          kind: candidate.kind as GridSpec['kind'],
          swing: candidate.swing as number,
        });
      } else {
        diagnostics.push(
          issue('preferences.grid', 'InvalidValue', 'グリッド設定が不正です。'),
        );
      }
    } else {
      diagnostics.push(
        issue('preferences.grid', 'InvalidValue', 'グリッド設定が不正です。'),
      );
    }
  }

  return Object.freeze({
    headAfterInsert,
    snapEnabled: booleanPreference('snapEnabled', defaults.snapEnabled),
    grid,
    followPlayback: booleanPreference(
      'followPlayback',
      defaults.followPlayback,
    ),
    metronomeEnabled: booleanPreference(
      'metronomeEnabled',
      defaults.metronomeEnabled,
    ),
    pasteToSourceTrack: booleanPreference(
      'pasteToSourceTrack',
      defaults.pasteToSourceTrack,
    ),
    velocityLaneVisible: booleanPreference(
      'velocityLaneVisible',
      defaults.velocityLaneVisible,
    ),
  });
}

function chordFrom(value: unknown): KeyChord | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.key !== 'string' ||
    value.key.length === 0 ||
    typeof value.ctrl !== 'boolean' ||
    typeof value.shift !== 'boolean' ||
    typeof value.alt !== 'boolean' ||
    typeof value.meta !== 'boolean'
  )
    return null;
  return Object.freeze({
    key: value.key,
    ctrl: value.ctrl,
    shift: value.shift,
    alt: value.alt,
    meta: value.meta,
  });
}

function sameChord(left: KeyChord, right: KeyChord): boolean {
  return (
    left.key.toLowerCase() === right.key.toLowerCase() &&
    left.ctrl === right.ctrl &&
    left.shift === right.shift &&
    left.alt === right.alt &&
    left.meta === right.meta
  );
}

function keymapFrom(
  defaults: Keymap,
  input: unknown,
  diagnostics: ConfigIssue[],
): Keymap {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(
      issue('keymap', 'InvalidValue', 'キーマップの形式が不正です。'),
    );
    return defaults;
  }

  const commands = Object.keys(defaults) as ShortcutCommand[];
  unknownKeys(input, commands, 'keymap', diagnostics);
  const resolved: Partial<Record<ShortcutCommand, readonly KeyChord[]>> = {};
  const customCommands = new Set<ShortcutCommand>();

  for (const command of commands) {
    if (!(command in input)) {
      resolved[command] = defaults[command];
      continue;
    }

    const value = input[command];
    const chords = Array.isArray(value) ? value.map(chordFrom) : null;
    if (chords === null || chords.some((chord) => chord === null)) {
      diagnostics.push(
        issue(
          `keymap.${command}`,
          'InvalidValue',
          'キーの組み合わせが不正です。',
        ),
      );
      resolved[command] = defaults[command];
      continue;
    }

    const validChords = chords as KeyChord[];
    const rawChords = value as unknown[];
    for (let index = 0; index < rawChords.length; index += 1) {
      const chordValue = rawChords[index];
      if (isRecord(chordValue))
        unknownKeys(
          chordValue,
          ['key', 'ctrl', 'shift', 'alt', 'meta'],
          `keymap.${command}.${index}`,
          diagnostics,
        );
    }

    const frozenChords = Object.freeze(validChords);
    resolved[command] = frozenChords;
    customCommands.add(command);
  }

  while (true) {
    let conflict:
      | Readonly<{ earlier: ShortcutCommand; later: ShortcutCommand }>
      | undefined;
    for (let laterIndex = 1; laterIndex < commands.length; laterIndex += 1) {
      const later = commands[laterIndex];
      if (later === undefined) continue;
      const laterChords = resolved[later] ?? defaults[later];
      for (let earlierIndex = 0; earlierIndex < laterIndex; earlierIndex += 1) {
        const earlier = commands[earlierIndex];
        if (earlier === undefined) continue;
        const earlierChords = resolved[earlier] ?? defaults[earlier];
        if (
          laterChords.some((chord) =>
            earlierChords.some((used) => sameChord(chord, used)),
          )
        ) {
          conflict = Object.freeze({ earlier, later });
          break;
        }
      }
      if (conflict !== undefined) break;
    }
    if (conflict === undefined) break;

    const commandToReset = customCommands.has(conflict.later)
      ? conflict.later
      : customCommands.has(conflict.earlier)
        ? conflict.earlier
        : undefined;
    if (commandToReset === undefined) break;
    diagnostics.push(
      issue(
        `keymap.${commandToReset}`,
        'ConflictingKey',
        'ほかのコマンドと同じキーが使われています。',
      ),
    );
    resolved[commandToReset] = defaults[commandToReset];
    customCommands.delete(commandToReset);
  }

  return Object.freeze(resolved as Keymap);
}

export function resolveConfig(
  defaults: AppConfig,
  userInput: unknown,
): ConfigResolution {
  if (userInput === null || userInput === undefined)
    return Object.freeze({ config: defaults, diagnostics: Object.freeze([]) });

  const diagnostics: ConfigIssue[] = [];
  if (!isRecord(userInput)) {
    return Object.freeze({
      config: defaults,
      diagnostics: Object.freeze([
        issue('', 'InvalidConfig', '設定データの形式が不正です。'),
      ]),
    });
  }

  if (
    userInput.version !== 1 &&
    userInput.version !== 2 &&
    userInput.version !== 3 &&
    userInput.version !== 4 &&
    userInput.version !== 5
  ) {
    return Object.freeze({
      config: defaults,
      diagnostics: Object.freeze([
        issue(
          'version',
          'UnknownVersion',
          '設定のバージョンに対応していません。',
        ),
      ]),
    });
  }

  unknownKeys(
    userInput,
    userInput.version === 1
      ? ['version', 'preferences', 'keymap']
      : ['version', 'preferences', 'keymap', 'appearance'],
    '',
    diagnostics,
  );
  if (userInput.version <= 3)
    diagnostics.push(
      issue(
        'appearance',
        'AppearanceReset',
        '配色設定を新しい標準値へ戻しました。',
      ),
    );
  const appearanceDefaults =
    userInput.version === 4
      ? Object.freeze({
          ...defaults.appearance,
          keyboard: Object.freeze({
            ...defaults.appearance.keyboard,
            modulationEnabled: true,
          }),
          tonnetz: Object.freeze({
            ...defaults.appearance.tonnetz,
            modulationEnabled: true,
          }),
          background: Object.freeze({
            ...defaults.appearance.background,
            modulationEnabled: true,
          }),
          notes: Object.freeze({
            ...defaults.appearance.notes,
            modulationEnabled: true,
          }),
          glow: Object.freeze({
            ...defaults.appearance.glow,
            modulationEnabled: true,
          }),
        })
      : defaults.appearance;
  const config: AppConfig = Object.freeze({
    version: 5,
    preferences: preferencesFrom(
      defaults.preferences,
      userInput.preferences,
      diagnostics,
    ),
    keymap: keymapFrom(defaults.keymap, userInput.keymap, diagnostics),
    appearance:
      userInput.version <= 3
        ? defaults.appearance
        : appearanceFrom(appearanceDefaults, userInput.appearance, diagnostics),
  });
  return Object.freeze({ config, diagnostics: Object.freeze(diagnostics) });
}

function patchShapeIssues(patch: unknown): readonly ConfigIssue[] {
  const diagnostics: ConfigIssue[] = [];
  if (!isRecord(patch))
    return Object.freeze([
      issue('', 'InvalidValue', '設定の更新内容が不正です。'),
    ]);
  unknownKeys(patch, ['preferences', 'keymap', 'appearance'], '', diagnostics);
  for (const key of ['preferences', 'keymap', 'appearance'] as const) {
    if (!(key in patch)) continue;
    if (!isRecord(patch[key])) {
      diagnostics.push(
        issue(key, 'InvalidValue', '設定の更新内容が不正です。'),
      );
      continue;
    }
    if (key === 'preferences')
      unknownKeys(
        patch[key],
        [
          'headAfterInsert',
          'snapEnabled',
          'grid',
          'followPlayback',
          'metronomeEnabled',
          'pasteToSourceTrack',
          'velocityLaneVisible',
        ],
        key,
        diagnostics,
      );
    if (key === 'appearance')
      diagnostics.push(...appearancePatchShapeIssues(patch.appearance));
  }
  return Object.freeze(diagnostics);
}

export function applyConfigPatch(
  config: AppConfig,
  patch: ConfigPatch,
): Result<AppConfig, readonly ConfigIssue[]> {
  const shapeIssues = patchShapeIssues(patch);
  if (shapeIssues.length > 0) return err(shapeIssues);

  const resolved = resolveConfig(config, {
    version: 5,
    preferences: { ...config.preferences, ...patch.preferences },
    keymap: { ...config.keymap, ...patch.keymap },
    appearance: mergeAppearancePatch(config.appearance, patch.appearance),
  });
  if (resolved.diagnostics.length > 0) return err(resolved.diagnostics);
  return ok(resolved.config);
}
