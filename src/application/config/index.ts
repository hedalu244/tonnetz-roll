export type {
  AppConfig,
  TonnetzAxis,
  TonnetzDeformation,
  TonnetzShape,
  TonnetzDisplayPreferences,
  TonnetzShapePresetId,
  TonnetzShapePresets,
  SoundOutput,
  SoundPreferences,
  MousePreferences,
  ButtonPointerAction,
  ButtonPointerBinding,
  ButtonPointerTrigger,
  CancelPointerBinding,
  EditablePointerContext,
  PointerBinding,
  PointerTriggerAction,
  PointerContext,
  PointerTrigger,
  PointerAction,
  PointerSelectionOperation,
  PointerPanAxis,
  PointerInputAxis,
  WheelSource,
  WheelPointerAction,
  WheelPointerBinding,
  WheelPointerTrigger,
  PointerClickLength,
  PointerClickLengthVariants,
  PointerEditingPreferences,
  PointerHeadAfterEdit,
  PointerNavigationPreferences,
  GestureModifierBinding,
  GestureModifierEffect,
  GestureModifierAxis,
  GestureModifierScope,
  ModifierKey,
  PointerButton,
  AppearanceProfile,
  AppearanceProfileId,
  AppearanceProfiles,
  AppearanceTarget,
  AppearancePatch,
  AppearancePreferences,
  ColorModulation,
  ConfigIssue,
  ConfigPatch,
  AudioConfig,
  InteractionConfig,
  HeadAfterInsert,
  KeyChord,
  Keymap,
  LayoutSizeKey,
  LayoutFlagKey,
  LayoutPreferences,
  NoteSoundColorSource,
  ScaleColorAdjustment,
  SurfaceSoundColorSource,
  GlowStyle,
  GlowStyleInput,
  SurfaceStyle,
  SurfaceStyleInput,
  NoteStyle,
  NoteStyleInput,
  OklchValue,
  PitchClassPalette,
  ResolvedAppearance,
  RowStyle,
  ShortcutCommand,
  ThemeColorToken,
  ThemeColors,
  ThemeConfig,
  ScaleBaseColors,
  KeyBaseColors,
  PartColors,
  DeepPartial,
  ThemeOverrides,
  ThemePreset,
  ThemePresets,
  TrackPalette,
  ViewConfig,
  UserPreferences,
} from './config';
export {
  GESTURE_MODIFIER_SCOPES,
  MODIFIER_KEYS,
  POINTER_BUTTONS,
  POINTER_CONTEXTS,
  POINTER_INPUT_AXES,
  POINTER_PAN_AXES,
  POINTER_SELECTION_OPERATIONS,
  POINTER_SIMPLE_ACTION_KINDS,
  POINTER_HEAD_AFTER_EDIT_POLICIES,
  SHORTCUT_COMMAND_IDS,
  SOUND_OUTPUTS,
  LATENCY_COMPENSATION_MS_MAX,
  TONNETZ_RING_WIDTH_RATIO_MAX,
  TONNETZ_SHAPE_MAX_EXTRA_EDGES,
  TONNETZ_SHAPE_PRESET_IDS,
  pointerButtonMask,
} from './config';
export { isButtonPointerInput } from './config';
export type {
  PitchClassPreset,
  PitchClassPresetParams,
} from './appearance-presets';
export { applyConfigPatch, applyLayoutPatch, resolveConfig } from './resolve';
export { fifthChainRange } from '../../core/pitch';
export {
  normalizeBindingKey,
  normalizeKeyChord,
  sameKeyChord,
} from './key-chord';
export {
  GESTURE_EFFECTS,
  POINTER_OPERATIONS,
  allowedGestureScopes,
  allowedPointerContexts,
  normalizePointerBindings,
  normalizeGestureModifierBindings,
  isAllowedPointerBinding,
  isAllowedGestureModifierBinding,
  pointerBindingKeys,
} from './mouse-binding-rules';
export {
  resolvePointerBinding,
  resolveGestureOptions,
} from './mouse-resolution';
export { inspectMouseBindings } from './mouse-inspection';
export type {
  PointerBindingInput,
  ResolvedPointerBinding,
  PointerModifiers,
  GestureOptions,
} from './mouse-resolution';
export type { MouseBindingConflict } from './mouse-inspection';
export { resolveAppearanceProfile } from './appearance-profile';
export { resolveAppearance } from './appearance-resolve';
export {
  partColorAt,
  partColorPatch,
  PART_COLOR_POSITIONS,
} from './part-colors';
export type { PartColorPosition } from './part-colors';
export { expandPitchClassPreset } from './appearance-presets';
export {
  resolveSurfaceStyle,
  resolveGlowStyle,
  resolveNoteStyle,
  resolveRowStyle,
} from './style';
export { sameConfigValue } from './same-config-value';
export { formatMonzoRatio } from './monzo-ratio';
export type { IntervalName } from '../../core/pitch';
export type { TonnetzShapeIssue } from './tonnetz-shape-inspection';
export { inspectTonnetzShape } from './tonnetz-shape-inspection';
export {
  arrangeTonnetzAxes,
  findTonnetzShapePreset,
  matchesTonnetzArrangement,
  nextTonnetzExtraEdge,
  retargetTonnetzAxis,
} from './tonnetz-shape-operations';
export { listRepeatedTonnetzEdges } from '../../core/geometry';
export type {
  TonnetzIntervalChoice,
  TonnetzIntervalQuality,
  TonnetzIntervalView,
} from './tonnetz-interval-view';
export {
  describeTonnetzInterval,
  findTonnetzIntervalChoice,
  listTonnetzIntervalChoices,
} from './tonnetz-interval-view';
