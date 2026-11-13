export type {
  AppConfig,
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
  SHORTCUT_COMMAND_IDS,
} from './config';
export { isButtonPointerInput } from './config';
export type {
  PitchClassPreset,
  PitchClassPresetParams,
} from './appearance-presets';
export { applyConfigPatch, resolveConfig } from './resolve';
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
export { expandPitchClassPreset } from './appearance-presets';
export {
  resolveSurfaceStyle,
  resolveGlowStyle,
  resolveNoteStyle,
  resolveTrackColor,
  resolveRowStyle,
} from './style';
export { sameConfigValue } from './same-config-value';
