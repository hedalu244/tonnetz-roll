import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import { issue, isRecord as record, unknownKeys } from './config-diagnostics';
import { parseOklchValue } from './color-values';
import {
  COLOR_TARGETS,
  parseColorTargets,
  targetColorOverflowPath,
} from './appearance-fields';
import type {
  AppearancePreferences,
  AppearanceProfile,
  AppearanceProfileId,
  AppearanceProfiles,
  ConfigIssue,
} from './config';

export function resolveAppearanceProfile(
  id: AppearanceProfileId,
  profiles: AppearanceProfiles,
  current: Pick<
    AppearancePreferences,
    'themePreset' | 'themeOverrides' | 'pitchClassColors'
  >,
): Result<AppearanceProfile, readonly ConfigIssue[]> {
  if (id !== 'scale' && id !== 'pitch-class')
    return err(
      Object.freeze([
        issue('profile', 'InvalidValue', '配色プリセットIDが不正です。'),
      ]),
    );
  const profile = profiles[id];
  if (!record(profile))
    return err(
      Object.freeze([
        issue('profile', 'InvalidValue', '配色プリセットが不正です。'),
      ]),
    );

  const diagnostics: ConfigIssue[] = [];
  if (
    !Array.isArray(current.pitchClassColors) ||
    current.pitchClassColors.length !== 12 ||
    current.pitchClassColors.some((color) => parseOklchValue(color) === null)
  )
    diagnostics.push(
      issue('pitchClassColors', 'InvalidValue', 'ピッチクラス色が不正です。'),
    );
  unknownKeys(profile, COLOR_TARGETS, 'profile', diagnostics);
  const targets = parseColorTargets(
    profile,
    profile,
    '',
    'report',
    diagnostics,
  );
  if (diagnostics.length === 0) {
    const candidate: AppearancePreferences = { ...current, ...targets };
    for (const target of COLOR_TARGETS) {
      const overflowPath = targetColorOverflowPath(target, candidate);
      if (overflowPath)
        diagnostics.push(
          issue(
            overflowPath,
            'InvalidValue',
            '色変調の結果が有限値の範囲を超えます。',
          ),
        );
    }
  }
  if (diagnostics.length > 0) return err(Object.freeze(diagnostics));
  return ok(Object.freeze(targets));
}
