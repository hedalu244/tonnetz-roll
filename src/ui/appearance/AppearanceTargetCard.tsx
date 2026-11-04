import type {
  AppearancePatch,
  AppearanceTarget,
  NoteSoundColorSource,
  ResolvedAppearance,
  SurfaceSoundColorSource,
} from '../../application/config';
import { ColorField } from '../ColorField';
import type { ColorFieldProps } from '../ColorField';
import { ModulationControls } from './ModulationControls';
import { RangeControl } from './RangeControl';
import type { AppearanceUiRanges } from './types';

type Props = Readonly<{
  id: AppearanceTarget;
  label: string;
  appearance: ResolvedAppearance;
  appearanceUiRanges: AppearanceUiRanges;
  onPatch: (patch: AppearancePatch) => void;
  onPickerStateChange: NonNullable<ColorFieldProps['onPickerStateChange']>;
}>;

export function AppearanceTargetCard({
  id,
  label,
  appearance,
  appearanceUiRanges,
  onPatch,
  onPickerStateChange,
}: Props) {
  const prefs = appearance[id];
  const updateTarget = (patch: Readonly<Record<string, unknown>>) =>
    onPatch({ [id]: patch } as AppearancePatch);
  const blackKeyPrefs =
    id === 'keyboard' || id === 'tonnetz' ? appearance[id].blackKey : null;
  const velocityPrefs =
    id === 'notes'
      ? appearance.notes.velocity
      : id === 'glow'
        ? appearance.glow.velocity
        : null;
  const sources: readonly (SurfaceSoundColorSource | NoteSoundColorSource)[] =
    id === 'notes' || id === 'glow'
      ? ['none', 'pitch-class', 'track']
      : ['none', 'pitch-class'];
  const sourceLabel = `${label}の音の色`;

  return (
    <fieldset
      className="appearance-target-card"
      role="group"
      aria-label={label}
    >
      <legend>{label}</legend>
      <div className="appearance-mix-group">
        <div className="appearance-target-main-row">
          <label className="appearance-select-field">
            基調色
            <select
              aria-label={`${label}の基調色`}
              value={prefs.baseSource}
              onChange={(event) =>
                updateTarget({ baseSource: event.currentTarget.value })
              }
            >
              <option value="theme">テーマ固有色</option>
              <option value="custom">カスタム単色</option>
            </select>
          </label>
          <div className="appearance-target-color">
            <ColorField
              label={`${label}の${prefs.baseSource === 'theme' ? 'テーマ固有色' : 'カスタム基調色'}`}
              compact
              color={
                prefs.baseSource === 'theme'
                  ? appearance.theme.partColors[id]
                  : prefs.customBaseColor
              }
              alpha
              ranges={appearanceUiRanges}
              onPickerStateChange={onPickerStateChange}
              onChange={(color) =>
                prefs.baseSource === 'theme'
                  ? onPatch({ themeOverrides: { partColors: { [id]: color } } })
                  : updateTarget({ customBaseColor: color })
              }
            />
          </div>
        </div>
        <div className="appearance-mix-strength">
          <RangeControl
            label={`${label}の基調色の強度`}
            displayLabel="基調色の強度"
            value={prefs.baseIntensity}
            range={appearanceUiRanges.opacity}
            onChange={(value) => updateTarget({ baseIntensity: value })}
          />
          {velocityPrefs && (
            <label className="appearance-inline-checkbox">
              <input
                type="checkbox"
                aria-label={`${label}の基調色をベロシティで弱める`}
                checked={velocityPrefs.base}
                onChange={(event) =>
                  updateTarget({
                    velocity: { base: event.currentTarget.checked },
                  })
                }
              />
              ベロシティで弱める
            </label>
          )}
        </div>
      </div>
      <div className="appearance-mix-group">
        <div className="appearance-target-main-row">
          <label className="appearance-select-field">
            音の色
            <select
              aria-label={sourceLabel}
              value={prefs.soundSource}
              onChange={(event) =>
                updateTarget({ soundSource: event.currentTarget.value })
              }
            >
              {sources.map((source) => (
                <option key={source} value={source}>
                  {source === 'none'
                    ? 'なし'
                    : source === 'pitch-class'
                      ? 'ピッチクラス'
                      : 'トラック'}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="appearance-mix-strength">
          <RangeControl
            label={`${label}の音の色の強度`}
            displayLabel="音の色の強度"
            value={prefs.soundIntensity}
            range={appearanceUiRanges.opacity}
            onChange={(value) => updateTarget({ soundIntensity: value })}
          />
          {velocityPrefs && (
            <label className="appearance-inline-checkbox">
              <input
                type="checkbox"
                aria-label={`${label}の音の色をベロシティで弱める`}
                checked={velocityPrefs.sound}
                onChange={(event) =>
                  updateTarget({
                    velocity: { sound: event.currentTarget.checked },
                  })
                }
              />
              ベロシティで弱める
            </label>
          )}
        </div>
      </div>
      <div className="appearance-target-adjustments">
        <div className="appearance-adjustment-toggle appearance-adjustment-pair">
          <label className="appearance-checkbox-field">
            <input
              type="checkbox"
              aria-label={`${label}のスケール外の色を調整`}
              checked={prefs.outsideScale.enabled}
              onChange={(event) =>
                updateTarget({
                  outsideScale: { enabled: event.currentTarget.checked },
                })
              }
            />
          </label>
          <details className="appearance-adjustments">
            <summary>スケール外の色を調整</summary>
            <div className="appearance-adjustment-content">
              <ModulationControls
                label={`${label} スケール外の調整`}
                modulation={prefs.outsideScale.modulation}
                ranges={appearanceUiRanges}
                disabled={!prefs.outsideScale.enabled}
                onChange={(modulation) =>
                  updateTarget({ outsideScale: { modulation } })
                }
              />
            </div>
          </details>
        </div>
        {blackKeyPrefs && (
          <div className="appearance-adjustment-toggle appearance-adjustment-pair">
            <label className="appearance-checkbox-field">
              <input
                type="checkbox"
                aria-label={`${label}の黒鍵を調整`}
                checked={blackKeyPrefs.enabled}
                onChange={(event) =>
                  updateTarget({
                    blackKey: { enabled: event.currentTarget.checked },
                  })
                }
              />
            </label>
            <details className="appearance-adjustments">
              <summary>黒鍵を調整</summary>
              <div className="appearance-adjustment-content">
                <ModulationControls
                  label={`${label} 黒鍵の調整`}
                  modulation={blackKeyPrefs.modulation}
                  ranges={appearanceUiRanges}
                  disabled={!blackKeyPrefs.enabled}
                  onChange={(modulation) =>
                    updateTarget({ blackKey: { modulation } })
                  }
                />
              </div>
            </details>
          </div>
        )}
        <details className="appearance-adjustments appearance-detail-settings">
          <summary>{label}の詳細設定</summary>
          <div className="appearance-adjustment-content appearance-detail-content">
            <RangeControl
              label={`${label}の不透明度`}
              displayLabel="不透明度"
              value={prefs.opacity}
              range={appearanceUiRanges.opacity}
              onChange={(value) => updateTarget({ opacity: value })}
            />
            {id === 'notes' && (
              <>
                <RangeControl
                  label="プレビューの不透明度"
                  displayLabel="プレビューの不透明度"
                  value={appearance.notes.previewOpacity}
                  range={appearanceUiRanges.opacity}
                  onChange={(value) => updateTarget({ previewOpacity: value })}
                />
                <RangeControl
                  label="ノート 選択色の混色率"
                  displayLabel="選択色の混色率"
                  value={appearance.notes.selectionMixRatio}
                  range={appearanceUiRanges.opacity}
                  onChange={(value) =>
                    updateTarget({ selectionMixRatio: value })
                  }
                />
              </>
            )}
            {id === 'glow' && (
              <div className="appearance-glow-opacity-settings">
                {(['surfaceOpacity', 'backgroundOpacity'] as const).map(
                  (kind) => (
                    <div className="appearance-opacity-group" key={kind}>
                      <h4>{kind === 'surfaceOpacity' ? '面' : '背景'}の発光</h4>
                      <div className="appearance-opacity-levels">
                        {(['preview', 'active', 'selected'] as const).map(
                          (level) => (
                            <RangeControl
                              key={level}
                              label={`${label} ${kind === 'surfaceOpacity' ? '面' : '背景'} ${level === 'preview' ? 'プレビュー' : level === 'active' ? '発光中' : '選択中'}の不透明度`}
                              displayLabel={
                                level === 'preview'
                                  ? 'プレビュー'
                                  : level === 'active'
                                    ? '発光中'
                                    : '選択中'
                              }
                              value={appearance.glow[kind][level]}
                              range={appearanceUiRanges.opacity}
                              onChange={(value) =>
                                updateTarget({ [kind]: { [level]: value } })
                              }
                            />
                          ),
                        )}
                      </div>
                    </div>
                  ),
                )}
              </div>
            )}
          </div>
        </details>
      </div>
    </fieldset>
  );
}
