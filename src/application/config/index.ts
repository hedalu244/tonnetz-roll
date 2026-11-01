export type {
  AppConfig,
  ConfigIssue,
  ConfigPatch,
  ConfigResolution,
  AudioConfig,
  GlowOpacity,
  InteractionConfig,
  HeadAfterInsert,
  KeyChord,
  Keymap,
  OklchColor,
  ShortcutCommand,
  ThemeConfig,
  ViewConfig,
  UserPreferences,
} from './config';
export { applyConfigPatch, resolveConfig } from './resolve';
