import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import { isValidGridSpec } from '../../core/timeline';
import {
  isTonnetzShear,
  isTonnetzStretch,
  isTonnetzShapeAxes,
  isTonnetzExtraEdges,
} from '../../core/geometry';
import type { TonnetzDeformation, TonnetzShape } from '../../core/geometry';
import { isRecord, issue, unknownKeys } from './config-diagnostics';
import { parseAppearancePreferences } from './appearance-input';
import { migrateConfigV0ToV1 } from './config-migration';
import {
  mergeAppearancePatch,
  validateAppearancePatch,
} from './appearance-patch';
import type {
  AppConfig,
  ConfigIssue,
  ConfigPatch,
  ConfigResolution,
  LayoutFlagKey,
  KeyChord,
  Keymap,
  LayoutSizeKey,
  LayoutPreferences,
  ShortcutCommand,
  UserPreferences,
  MousePreferences,
  PointerAxisResponse,
  PointerEditingPreferences,
  SoundOutput,
  SoundPreferences,
  TonnetzDisplayPreferences,
} from './config';
import {
  LATENCY_COMPENSATION_MS_MAX,
  SOUND_OUTPUTS,
  TONNETZ_RING_WIDTH_RATIO_MAX,
  TONNETZ_SHAPE_MAX_EXTRA_EDGES,
} from './config';
import { normalizeKeyChord, sameKeyChord } from './key-chord';
import { sameConfigValue } from './same-config-value';
import { deepFreeze } from './deep-freeze';
import {
  mouseBindingsSchema,
  mousePatchSchema,
  mouseSchema,
} from './mouse-schema';
import { inspectMouseBindings } from './mouse-inspection';
import {
  normalizeGestureModifierBindings,
  normalizePointerBindings,
} from './mouse-binding-rules';

const CONFIG_SECTIONS = [
  'preferences',
  'keymap',
  'appearance',
  'mouse',
  'layout',
  'tonnetzShape',
  'tonnetzDisplay',
  'tonnetzDeformation',
  'sound',
] as const satisfies readonly (keyof ConfigPatch)[];

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function isLatencyCompensationMs(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= LATENCY_COMPENSATION_MS_MAX
  );
}

function isSoundOutput(value: unknown): value is SoundOutput {
  return SOUND_OUTPUTS.some((output) => output === value);
}

function soundFrom(
  defaults: SoundPreferences,
  input: unknown,
  diagnostics: ConfigIssue[],
): SoundPreferences {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(
      issue('sound', 'InvalidValue', '音とMIDI機器の設定が不正です。'),
    );
    return defaults;
  }
  unknownKeys(input, Object.keys(defaults), 'sound', diagnostics);
  return Object.freeze({
    output: fieldOrDefault(
      input,
      'output',
      defaults.output,
      isSoundOutput,
      'sound.output',
      diagnostics,
    ),
    soundFontName: fieldOrDefault(
      input,
      'soundFontName',
      defaults.soundFontName,
      (value): value is string | null =>
        value === null || (typeof value === 'string' && value.length > 0),
      'sound.soundFontName',
      diagnostics,
    ),
    outputLatencyMs: fieldOrDefault(
      input,
      'outputLatencyMs',
      defaults.outputLatencyMs,
      isLatencyCompensationMs,
      'sound.outputLatencyMs',
      diagnostics,
    ),
    outputDeviceName: fieldOrDefault(
      input,
      'outputDeviceName',
      defaults.outputDeviceName,
      (value): value is string | null =>
        value === null || (typeof value === 'string' && value.length > 0),
      'sound.outputDeviceName',
      diagnostics,
    ),
    recordingLatencyMs: fieldOrDefault(
      input,
      'recordingLatencyMs',
      defaults.recordingLatencyMs,
      isLatencyCompensationMs,
      'sound.recordingLatencyMs',
      diagnostics,
    ),
  });
}

function tonnetzShapeFrom(
  defaults: TonnetzShape,
  input: unknown,
  diagnostics: ConfigIssue[],
): TonnetzShape {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(
      issue('tonnetzShape', 'InvalidValue', 'トネッツ図の形の設定が不正です。'),
    );
    return defaults;
  }
  unknownKeys(
    input,
    [...Object.keys(defaults), 'nodeSize'],
    'tonnetzShape',
    diagnostics,
  );
  const axes = fieldOrDefault(
    input,
    'axes',
    defaults.axes,
    isTonnetzShapeAxes,
    'tonnetzShape.axes',
    diagnostics,
  );
  const extraEdges = fieldOrDefault(
    input,
    'extraEdges',
    defaults.extraEdges,
    (value): value is TonnetzShape['extraEdges'] =>
      isTonnetzExtraEdges(value) &&
      value.length <= TONNETZ_SHAPE_MAX_EXTRA_EDGES,
    'tonnetzShape.extraEdges',
    diagnostics,
  );
  const [firstAxis, secondAxis] = axes;
  return Object.freeze({
    axes: Object.freeze([
      Object.freeze({
        interval: Object.freeze({ ...firstAxis.interval }),
        horizontalPosition: firstAxis.horizontalPosition,
        drawEdge: firstAxis.drawEdge,
      }),
      Object.freeze({
        interval: Object.freeze({ ...secondAxis.interval }),
        horizontalPosition: secondAxis.horizontalPosition,
        drawEdge: secondAxis.drawEdge,
      }),
    ] as const),
    extraEdges: Object.freeze(
      extraEdges.map((edge) => Object.freeze({ ...edge })),
    ),
  });
}

function tonnetzDisplayFrom(
  defaults: TonnetzDisplayPreferences,
  input: unknown,
  legacyShape: unknown,
  diagnostics: ConfigIssue[],
): TonnetzDisplayPreferences {
  if (input !== undefined && !isRecord(input)) {
    diagnostics.push(
      issue(
        'tonnetzDisplay',
        'InvalidValue',
        'トネッツ図の表示設定が不正です。',
      ),
    );
    return defaults;
  }
  const display: Readonly<Record<string, unknown>> = input ?? {};
  unknownKeys(display, Object.keys(defaults), 'tonnetzDisplay', diagnostics);
  const legacy = isRecord(legacyShape) ? legacyShape : {};
  const useLegacy =
    !Object.hasOwn(display, 'nodeSize') && Object.hasOwn(legacy, 'nodeSize');
  const source = useLegacy ? legacy : display;
  return Object.freeze({
    nodeSize: fieldOrDefault(
      source,
      'nodeSize',
      defaults.nodeSize,
      isPositiveFinite,
      useLegacy ? 'tonnetzShape.nodeSize' : 'tonnetzDisplay.nodeSize',
      diagnostics,
    ),
    pitchClassGlow: fieldOrDefault(
      display,
      'pitchClassGlow',
      defaults.pitchClassGlow,
      isBoolean,
      'tonnetzDisplay.pitchClassGlow',
      diagnostics,
    ),
    ringWidthRatio: fieldOrDefault(
      display,
      'ringWidthRatio',
      defaults.ringWidthRatio,
      isTonnetzRingWidthRatio,
      'tonnetzDisplay.ringWidthRatio',
      diagnostics,
    ),
    labelFontRatio: fieldOrDefault(
      display,
      'labelFontRatio',
      defaults.labelFontRatio,
      isPositiveFinite,
      'tonnetzDisplay.labelFontRatio',
      diagnostics,
    ),
    labelMinFontPx: fieldOrDefault(
      display,
      'labelMinFontPx',
      defaults.labelMinFontPx,
      isNonNegativeFinite,
      'tonnetzDisplay.labelMinFontPx',
      diagnostics,
    ),
  });
}

function tonnetzDeformationFrom(
  defaults: TonnetzDeformation,
  input: unknown,
  diagnostics: ConfigIssue[],
): TonnetzDeformation {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(
      issue(
        'tonnetzDeformation',
        'InvalidValue',
        'トネッツ図の変形の設定が不正です。',
      ),
    );
    return defaults;
  }
  unknownKeys(input, Object.keys(defaults), 'tonnetzDeformation', diagnostics);
  return Object.freeze({
    mirrored: fieldOrDefault(
      input,
      'mirrored',
      defaults.mirrored,
      isBoolean,
      'tonnetzDeformation.mirrored',
      diagnostics,
    ),
    stretch: fieldOrDefault(
      input,
      'stretch',
      defaults.stretch,
      isTonnetzStretch,
      'tonnetzDeformation.stretch',
      diagnostics,
    ),
    shear: fieldOrDefault(
      input,
      'shear',
      defaults.shear,
      isTonnetzShear,
      'tonnetzDeformation.shear',
      diagnostics,
    ),
  });
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isTonnetzRingWidthRatio(value: unknown): value is number {
  return isPositiveFinite(value) && value <= TONNETZ_RING_WIDTH_RATIO_MAX;
}

function fieldOrDefault<T>(
  input: Readonly<Record<string, unknown>>,
  key: string,
  fallback: T,
  accepts: (value: unknown) => value is T,
  path: string,
  diagnostics: ConfigIssue[],
): T {
  if (!(key in input)) return fallback;
  const value = input[key];
  if (accepts(value)) return value;
  diagnostics.push(issue(path, 'InvalidValue', '設定値が不正です。'));
  return fallback;
}

function mouseBindingsFrom(
  defaults: MousePreferences,
  input: Readonly<Record<string, unknown>>,
  diagnostics: ConfigIssue[],
): Pick<MousePreferences, 'bindings' | 'gestureModifiers'> {
  const rawBindings = {
    bindings: 'bindings' in input ? input.bindings : defaults.bindings,
    gestureModifiers:
      'gestureModifiers' in input
        ? input.gestureModifiers
        : defaults.gestureModifiers,
  };
  const parsedBindings = mouseBindingsSchema.safeParse(rawBindings);
  if (!parsedBindings.success) {
    if ('bindings' in input || 'gestureModifiers' in input)
      diagnostics.push(
        issue(
          'mouse.bindings',
          'InvalidValue',
          '開始割当または補助割当に使えない値があります。',
        ),
      );
    return {
      bindings: defaults.bindings,
      gestureModifiers: defaults.gestureModifiers,
    };
  }

  const bindings = normalizePointerBindings(parsedBindings.data.bindings);
  const gestureModifiers = normalizeGestureModifierBindings(
    parsedBindings.data.gestureModifiers.map(({ key, ...binding }) => ({
      ...binding,
      ...(key === undefined ? {} : { key }),
    })),
  );
  const inspection = inspectMouseBindings(bindings, gestureModifiers);
  const unsupported =
    inspection.unsupportedBindings.length > 0 ||
    inspection.unsupportedGestureModifiers.length > 0;
  if (unsupported) {
    diagnostics.push(
      issue(
        'mouse.bindings',
        'InvalidValue',
        '開始割当または補助割当に使えない値があります。',
      ),
    );
    return {
      bindings: defaults.bindings,
      gestureModifiers: defaults.gestureModifiers,
    };
  }
  if (inspection.conflicts.length > 0) {
    diagnostics.push(
      issue(
        'mouse.bindings',
        'ConflictingPointerBinding',
        '開始割当または補助割当が競合しています。',
      ),
    );
    return {
      bindings: defaults.bindings,
      gestureModifiers: defaults.gestureModifiers,
    };
  }
  return {
    bindings: deepFreeze(bindings),
    gestureModifiers: deepFreeze(gestureModifiers),
  };
}

function editingFrom(
  defaults: MousePreferences['editing'],
  input: unknown,
  diagnostics: ConfigIssue[],
): PointerEditingPreferences {
  const candidateEditing: Record<string, unknown> = { ...defaults };
  if (input !== undefined && !isRecord(input))
    diagnostics.push(
      issue('mouse.editing', 'InvalidValue', '編集設定が不正です。'),
    );
  if (isRecord(input)) {
    unknownKeys(input, Object.keys(defaults), 'mouse.editing', diagnostics);
    for (const [key, value] of Object.entries(input)) {
      if (!(key in defaults)) continue;
      const validator =
        mouseSchema.shape.editing.shape[key as keyof PointerEditingPreferences];
      const parsed = validator.safeParse(value);
      if (parsed.success) candidateEditing[key] = deepFreeze(parsed.data);
      else
        diagnostics.push(
          issue(`mouse.editing.${key}`, 'InvalidValue', '編集設定が不正です。'),
        );
    }
  }
  const validEditing = mouseSchema.shape.editing.safeParse(candidateEditing);
  return validEditing.success ? validEditing.data : defaults;
}

function mouseFrom(
  defaults: MousePreferences,
  input: unknown,
  diagnostics: ConfigIssue[],
): MousePreferences {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(issue('mouse', 'InvalidValue', 'マウス設定が不正です。'));
    return defaults;
  }
  unknownKeys(
    input,
    ['bindings', 'gestureModifiers', 'editing', 'navigation'],
    'mouse',
    diagnostics,
  );
  const bindings = mouseBindingsFrom(defaults, input, diagnostics);
  const editing = editingFrom(defaults.editing, input.editing, diagnostics);
  const navigation = navigationFrom(
    defaults.navigation,
    input.navigation,
    diagnostics,
  );
  return deepFreeze({ ...defaults, ...bindings, editing, navigation });
}

function mergeMouseNavigation(
  current: MousePreferences['navigation'],
  patch: unknown,
): MousePreferences['navigation'] {
  if (!isRecord(patch)) return current;
  const axisGroup = (key: 'scroll' | 'pan' | 'wheelZoom' | 'dragZoom') => {
    const currentGroup = current[key] as Record<string, unknown>;
    const patchGroup = isRecord(patch[key]) ? patch[key] : {};
    const next: Record<string, unknown> = { ...currentGroup };
    for (const axis of Object.keys(currentGroup))
      if (isRecord(patchGroup[axis]))
        next[axis] = {
          ...(currentGroup[axis] as object),
          ...(patchGroup[axis] as object),
        };
    return Object.freeze(next);
  };
  return Object.freeze({
    ...current,
    ...patch,
    scroll: axisGroup('scroll'),
    pan: axisGroup('pan'),
    wheelZoom: axisGroup('wheelZoom'),
    dragZoom: axisGroup('dragZoom'),
    autoScroll: Object.freeze({
      ...current.autoScroll,
      ...(isRecord(patch.autoScroll) ? patch.autoScroll : {}),
    }),
  }) as MousePreferences['navigation'];
}

function axisResponseFrom(
  defaults: PointerAxisResponse,
  input: unknown,
  path: string,
  diagnostics: ConfigIssue[],
): PointerAxisResponse {
  if (!isRecord(input)) {
    diagnostics.push(issue(path, 'InvalidValue', '軸の設定が不正です。'));
    return defaults;
  }
  unknownKeys(input, Object.keys(defaults), path, diagnostics);
  const schema = mouseSchema.shape.navigation.shape.scroll.shape.time;
  let candidate = defaults;
  for (const key of Object.keys(defaults) as (keyof PointerAxisResponse)[]) {
    if (!(key in input)) continue;
    const parsed = schema.shape[key].safeParse(input[key]);
    if (parsed.success)
      candidate = Object.freeze({ ...candidate, [key]: parsed.data });
    else
      diagnostics.push(
        issue(`${path}.${key}`, 'InvalidValue', '軸の設定が不正です。'),
      );
  }
  const validResponse = schema.safeParse(candidate);
  return validResponse.success ? validResponse.data : defaults;
}

function axisGroupFrom<
  Group extends Readonly<Record<string, PointerAxisResponse>>,
>(
  defaults: Group,
  input: unknown,
  path: string,
  diagnostics: ConfigIssue[],
): Group {
  if (!isRecord(input)) {
    diagnostics.push(issue(path, 'InvalidValue', '視点設定が不正です。'));
    return defaults;
  }
  unknownKeys(input, Object.keys(defaults), path, diagnostics);
  let candidate = defaults;
  for (const key of Object.keys(defaults)) {
    if (!(key in input)) continue;
    const fallback = defaults[key];
    if (fallback === undefined) continue;
    const response = axisResponseFrom(
      fallback,
      input[key],
      `${path}.${key}`,
      diagnostics,
    );
    candidate = Object.freeze({ ...candidate, [key]: response });
  }
  return candidate;
}

function autoScrollFrom(
  defaults: MousePreferences['navigation']['autoScroll'],
  input: unknown,
  path: string,
  diagnostics: ConfigIssue[],
): MousePreferences['navigation']['autoScroll'] {
  if (!isRecord(input)) {
    diagnostics.push(
      issue(path, 'InvalidValue', '自動スクロール設定が不正です。'),
    );
    return defaults;
  }
  unknownKeys(input, Object.keys(defaults), path, diagnostics);
  let candidate = defaults;
  const schema = mouseSchema.shape.navigation.shape.autoScroll;
  for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
    if (!(key in input)) continue;
    const parsed = schema.shape[key].safeParse(input[key]);
    if (parsed.success)
      candidate = Object.freeze({ ...candidate, [key]: parsed.data });
    else
      diagnostics.push(
        issue(
          `${path}.${key}`,
          'InvalidValue',
          '自動スクロール設定が不正です。',
        ),
      );
  }
  const validAutoScroll = schema.safeParse(candidate);
  return validAutoScroll.success ? validAutoScroll.data : defaults;
}

function navigationFrom(
  defaults: MousePreferences['navigation'],
  input: unknown,
  diagnostics: ConfigIssue[],
): MousePreferences['navigation'] {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(
      issue('mouse.navigation', 'InvalidValue', '視点設定が不正です。'),
    );
    return defaults;
  }
  unknownKeys(input, Object.keys(defaults), 'mouse.navigation', diagnostics);
  const path = 'mouse.navigation';
  const scroll =
    'scroll' in input
      ? axisGroupFrom(
          defaults.scroll,
          input.scroll,
          `${path}.scroll`,
          diagnostics,
        )
      : defaults.scroll;
  const pan =
    'pan' in input
      ? axisGroupFrom(defaults.pan, input.pan, `${path}.pan`, diagnostics)
      : defaults.pan;
  const wheelZoom =
    'wheelZoom' in input
      ? axisGroupFrom(
          defaults.wheelZoom,
          input.wheelZoom,
          `${path}.wheelZoom`,
          diagnostics,
        )
      : defaults.wheelZoom;
  const dragZoom =
    'dragZoom' in input
      ? axisGroupFrom(
          defaults.dragZoom,
          input.dragZoom,
          `${path}.dragZoom`,
          diagnostics,
        )
      : defaults.dragZoom;
  const navigationShape = mouseSchema.shape.navigation.shape;
  const timeZoomAnchor =
    'timeZoomAnchor' in input
      ? navigationShape.timeZoomAnchor.safeParse(input.timeZoomAnchor)
      : undefined;
  const pitchZoomAnchor =
    'pitchZoomAnchor' in input
      ? navigationShape.pitchZoomAnchor.safeParse(input.pitchZoomAnchor)
      : undefined;
  const followResume =
    'followResume' in input
      ? navigationShape.followResume.safeParse(input.followResume)
      : undefined;
  for (const [key, parsed] of [
    ['timeZoomAnchor', timeZoomAnchor],
    ['pitchZoomAnchor', pitchZoomAnchor],
    ['followResume', followResume],
  ] as const) {
    if (parsed === undefined || parsed.success) continue;
    diagnostics.push(
      issue(`${path}.${key}`, 'InvalidValue', '視点設定が不正です。'),
    );
  }
  const autoScroll =
    'autoScroll' in input
      ? autoScrollFrom(
          defaults.autoScroll,
          input.autoScroll,
          `${path}.autoScroll`,
          diagnostics,
        )
      : defaults.autoScroll;
  const candidate = {
    ...defaults,
    scroll,
    pan,
    wheelZoom,
    dragZoom,
    timeZoomAnchor:
      timeZoomAnchor?.success === true
        ? timeZoomAnchor.data
        : defaults.timeZoomAnchor,
    pitchZoomAnchor:
      pitchZoomAnchor?.success === true
        ? pitchZoomAnchor.data
        : defaults.pitchZoomAnchor,
    followResume:
      followResume?.success === true
        ? followResume.data
        : defaults.followResume,
    autoScroll,
  };
  const validNavigation = mouseSchema.shape.navigation.safeParse(candidate);
  return validNavigation.success ? deepFreeze(validNavigation.data) : defaults;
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

  unknownKeys(input, Object.keys(defaults), 'preferences', diagnostics);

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
      | 'barNavigationFromPlaybackHead'
      | 'seekPlaybackOnHeadMove'
      | 'playFromInsertedNotes'
      | 'metronomeEnabled'
      | 'pasteToSourceTrack'
      | 'velocityLaneVisible'
      | 'velocityLaneMinimized',
    fallback: boolean,
  ): boolean =>
    fieldOrDefault(
      input,
      key,
      fallback,
      isBoolean,
      `preferences.${key}`,
      diagnostics,
    );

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
      if (isValidGridSpec(candidate)) {
        grid = Object.freeze({
          noteQuarters: candidate.noteQuarters,
          kind: candidate.kind,
          swing: candidate.swing,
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
    barNavigationFromPlaybackHead: booleanPreference(
      'barNavigationFromPlaybackHead',
      defaults.barNavigationFromPlaybackHead,
    ),
    seekPlaybackOnHeadMove: booleanPreference(
      'seekPlaybackOnHeadMove',
      defaults.seekPlaybackOnHeadMove,
    ),
    playFromInsertedNotes: booleanPreference(
      'playFromInsertedNotes',
      defaults.playFromInsertedNotes,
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
    velocityLaneMinimized: booleanPreference(
      'velocityLaneMinimized',
      defaults.velocityLaneMinimized,
    ),
  });
}

function layoutFrom(
  defaults: LayoutPreferences,
  input: unknown,
  diagnostics: ConfigIssue[],
): LayoutPreferences {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(
      issue('layout', 'InvalidValue', '領域の大きさと表示の設定が不正です。'),
    );
    return defaults;
  }
  unknownKeys(input, Object.keys(defaults), 'layout', diagnostics);

  const size = (key: LayoutSizeKey): number =>
    fieldOrDefault(
      input,
      key,
      defaults[key],
      isPositiveFinite,
      `layout.${key}`,
      diagnostics,
    );
  const sizes = {
    trackPanelWidthPx: size('trackPanelWidthPx'),
    tonnetzWidthPx: size('tonnetzWidthPx'),
    keyboardWidthPx: size('keyboardWidthPx'),
    velocityLaneHeightPx: size('velocityLaneHeightPx'),
  };
  const tonnetzFifthsStart = fieldOrDefault(
    input,
    'tonnetzFifthsStart',
    defaults.tonnetzFifthsStart,
    (value): value is number => Number.isSafeInteger(value),
    'layout.tonnetzFifthsStart',
    diagnostics,
  );
  const flag = (key: LayoutFlagKey): boolean =>
    fieldOrDefault(
      input,
      key,
      defaults[key],
      isBoolean,
      `layout.${key}`,
      diagnostics,
    );
  return Object.freeze({
    ...sizes,
    tonnetzFifthsStart,
    trackPanelVisible: flag('trackPanelVisible'),
    trackPanelMinimized: flag('trackPanelMinimized'),
    tonnetzVisible: flag('tonnetzVisible'),
    tonnetzMinimized: flag('tonnetzMinimized'),
    keyboardVisible: flag('keyboardVisible'),
    keyboardMinimized: flag('keyboardMinimized'),
    tonnetzSpelledLabels: flag('tonnetzSpelledLabels'),
    tempoLaneVisible: flag('tempoLaneVisible'),
    meterLaneVisible: flag('meterLaneVisible'),
    scaleLaneVisible: flag('scaleLaneVisible'),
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
  const normalized = normalizeKeyChord({
    key: value.key,
    ctrl: value.ctrl,
    shift: value.shift,
    alt: value.alt,
    meta: value.meta,
  });
  return normalized.ok ? normalized.value : null;
}

function keymapFrom(
  defaults: Keymap,
  input: unknown,
  diagnostics: ConfigIssue[],
): Keymap {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(
      issue('keymap', 'InvalidValue', 'キー割当の形式が不正です。'),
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

    const uniqueChords: KeyChord[] = [];
    for (const chord of validChords)
      if (!uniqueChords.some((existing) => sameKeyChord(chord, existing)))
        uniqueChords.push(chord);
    const frozenChords = Object.freeze(uniqueChords);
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
            earlierChords.some((used) => sameKeyChord(chord, used)),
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

  if (userInput.version !== 0 && userInput.version !== 1) {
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

  const configInput =
    userInput.version === 0 ? migrateConfigV0ToV1(userInput) : userInput;
  unknownKeys(configInput, ['version', ...CONFIG_SECTIONS], '', diagnostics);
  const config: AppConfig = Object.freeze({
    version: 1,
    preferences: preferencesFrom(
      defaults.preferences,
      configInput.preferences,
      diagnostics,
    ),
    keymap: keymapFrom(defaults.keymap, configInput.keymap, diagnostics),
    appearance: parseAppearancePreferences(
      defaults.appearance,
      configInput.appearance,
      diagnostics,
    ),
    mouse: mouseFrom(defaults.mouse, configInput.mouse, diagnostics),
    layout: layoutFrom(defaults.layout, configInput.layout, diagnostics),
    tonnetzShape: tonnetzShapeFrom(
      defaults.tonnetzShape,
      configInput.tonnetzShape,
      diagnostics,
    ),
    tonnetzDisplay: tonnetzDisplayFrom(
      defaults.tonnetzDisplay,
      configInput.tonnetzDisplay,
      configInput.tonnetzShape,
      diagnostics,
    ),
    tonnetzDeformation: tonnetzDeformationFrom(
      defaults.tonnetzDeformation,
      configInput.tonnetzDeformation,
      diagnostics,
    ),
    sound: soundFrom(defaults.sound, configInput.sound, diagnostics),
  });
  return Object.freeze({ config, diagnostics: Object.freeze(diagnostics) });
}

export function applyLayoutPatch(
  layout: LayoutPreferences,
  patch: Partial<LayoutPreferences>,
): Result<LayoutPreferences, readonly ConfigIssue[]> {
  if (!isRecord(patch))
    return err(
      Object.freeze([
        issue('layout', 'InvalidValue', '設定の更新内容が不正です。'),
      ]),
    );

  const diagnostics: ConfigIssue[] = [];
  const nextLayout = layoutFrom(layout, { ...layout, ...patch }, diagnostics);
  if (diagnostics.length > 0) return err(Object.freeze(diagnostics));
  return ok(sameConfigValue(nextLayout, layout) ? layout : nextLayout);
}

function patchShapeIssues(
  patch: unknown,
  preferences: UserPreferences,
  layout: LayoutPreferences,
  tonnetzShape: TonnetzShape,
  tonnetzDisplay: TonnetzDisplayPreferences,
  tonnetzDeformation: TonnetzDeformation,
  sound: SoundPreferences,
): readonly ConfigIssue[] {
  const diagnostics: ConfigIssue[] = [];
  if (!isRecord(patch))
    return Object.freeze([
      issue('', 'InvalidValue', '設定の更新内容が不正です。'),
    ]);
  unknownKeys(patch, CONFIG_SECTIONS, '', diagnostics);
  for (const key of CONFIG_SECTIONS) {
    if (!(key in patch)) continue;
    if (!isRecord(patch[key])) {
      diagnostics.push(
        issue(key, 'InvalidValue', '設定の更新内容が不正です。'),
      );
      continue;
    }
    if (key === 'preferences')
      unknownKeys(patch[key], Object.keys(preferences), key, diagnostics);
    if (key === 'appearance')
      diagnostics.push(...validateAppearancePatch(patch.appearance));
    if (key === 'layout' && isRecord(patch.layout))
      unknownKeys(patch.layout, Object.keys(layout), key, diagnostics);
    if (key === 'tonnetzShape' && isRecord(patch.tonnetzShape))
      unknownKeys(
        patch.tonnetzShape,
        Object.keys(tonnetzShape),
        key,
        diagnostics,
      );
    if (key === 'tonnetzDisplay' && isRecord(patch.tonnetzDisplay))
      unknownKeys(
        patch.tonnetzDisplay,
        Object.keys(tonnetzDisplay),
        key,
        diagnostics,
      );
    if (key === 'tonnetzDeformation' && isRecord(patch.tonnetzDeformation))
      unknownKeys(
        patch.tonnetzDeformation,
        Object.keys(tonnetzDeformation),
        key,
        diagnostics,
      );
    if (key === 'sound' && isRecord(patch.sound))
      unknownKeys(patch.sound, Object.keys(sound), key, diagnostics);
    if (key === 'mouse' && isRecord(patch.mouse))
      if (!mousePatchSchema.safeParse(patch.mouse).success)
        diagnostics.push(
          issue('mouse', 'InvalidValue', 'マウス設定の更新内容が不正です。'),
        );
  }
  return Object.freeze(diagnostics);
}

export function applyConfigPatch(
  config: AppConfig,
  patch: ConfigPatch,
): Result<AppConfig, readonly ConfigIssue[]> {
  const shapeIssues = patchShapeIssues(
    patch,
    config.preferences,
    config.layout,
    config.tonnetzShape,
    config.tonnetzDisplay,
    config.tonnetzDeformation,
    config.sound,
  );
  if (shapeIssues.length > 0) return err(shapeIssues);

  const patchedMouse =
    patch.mouse === undefined
      ? config.mouse
      : {
          ...config.mouse,
          ...patch.mouse,
          editing: {
            ...config.mouse.editing,
            ...patch.mouse.editing,
          },
          navigation: mergeMouseNavigation(
            config.mouse.navigation,
            patch.mouse.navigation,
          ),
        };
  const hasMouseChange = !sameConfigValue(patchedMouse, config.mouse);
  const resolved = resolveConfig(config, {
    version: 1,
    preferences: { ...config.preferences, ...patch.preferences },
    keymap: { ...config.keymap, ...patch.keymap },
    appearance: mergeAppearancePatch(config.appearance, patch.appearance),
    layout: { ...config.layout, ...patch.layout },
    tonnetzShape: { ...config.tonnetzShape, ...patch.tonnetzShape },
    tonnetzDisplay: {
      ...config.tonnetzDisplay,
      ...patch.tonnetzDisplay,
    },
    tonnetzDeformation: {
      ...config.tonnetzDeformation,
      ...patch.tonnetzDeformation,
    },
    sound: { ...config.sound, ...patch.sound },
    ...(hasMouseChange ? { mouse: patchedMouse } : {}),
  });
  if (resolved.diagnostics.length > 0) return err(resolved.diagnostics);
  return ok(
    Object.freeze({
      ...resolved.config,
      tonnetzShape: sameConfigValue(
        resolved.config.tonnetzShape,
        config.tonnetzShape,
      )
        ? config.tonnetzShape
        : resolved.config.tonnetzShape,
      tonnetzDisplay: sameConfigValue(
        resolved.config.tonnetzDisplay,
        config.tonnetzDisplay,
      )
        ? config.tonnetzDisplay
        : resolved.config.tonnetzDisplay,
      tonnetzDeformation: sameConfigValue(
        resolved.config.tonnetzDeformation,
        config.tonnetzDeformation,
      )
        ? config.tonnetzDeformation
        : resolved.config.tonnetzDeformation,
      sound: sameConfigValue(resolved.config.sound, config.sound)
        ? config.sound
        : resolved.config.sound,
      mouse: sameConfigValue(resolved.config.mouse, config.mouse)
        ? config.mouse
        : resolved.config.mouse,
      layout: sameConfigValue(resolved.config.layout, config.layout)
        ? config.layout
        : resolved.config.layout,
    }),
  );
}
