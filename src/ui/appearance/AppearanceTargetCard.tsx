import type {
  AppearancePatch,
  AppearanceTarget,
  NoteColorSource,
  ResolvedAppearance,
  VelocityMode,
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
  const updateTarget = (
    target: AppearanceTarget,
    value: NonNullable<AppearancePatch[AppearanceTarget]>,
  ) => onPatch({ [target]: value } as AppearancePatch);
  const prefs = appearance[id];
  const blackKeyPrefs =
    id === 'keyboard'
      ? appearance.keyboard.blackKey
      : id === 'tonnetz'
        ? appearance.tonnetz.blackKey
        : null;
  const notePrefs = id === 'notes' ? appearance.notes : null;
  const glowPrefs = id === 'glow' ? appearance.glow : null;
  const sources: readonly NoteColorSource[] =
    id === 'keyboard' || id === 'tonnetz' || id === 'background'
      ? ['solid', 'pitch-class']
      : ['solid', 'pitch-class', 'track'];

  return (
    <fieldset className="appearance-target-card">
      <legend>{label}</legend>
      <div className="appearance-target-main-row">
        <label className="appearance-select-field">
          色源
          <select
            aria-label={`${label}の色源`}
            value={prefs.source}
            onChange={(event) =>
              updateTarget(id, {
                source: event.currentTarget.value as NoteColorSource,
              })
            }
          >
            {sources.map((source) => (
              <option key={source} value={source}>
                {source === 'solid'
                  ? '単色'
                  : source === 'pitch-class'
                    ? 'ピッチクラス'
                    : 'トラック色'}
              </option>
            ))}
          </select>
        </label>
        {prefs.source === 'solid' && (
          <>
            <div className="appearance-target-color">
              <ColorField
                label={`${label}の単色`}
                compact
                color={appearance.solidColors[id]}
                alpha
                ranges={appearanceUiRanges}
                onPickerStateChange={onPickerStateChange}
                onChange={(color) => updateTarget(id, { solidColor: color })}
              />
              <button
                type="button"
                className="appearance-target-reset"
                title="テーマの既定色に戻す"
                aria-label="テーマの既定色に戻す"
                onClick={() => updateTarget(id, { solidColor: null })}
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3 7a5 5 0 1 1 1.2 4.2M3 3v4h4" />
                </svg>
              </button>
            </div>
          </>
        )}
      </div>
      <div className="appearance-target-adjustments">
        <RangeControl
          label={`${label}の強度`}
          displayLabel="強度"
          value={prefs.intensity}
          range={appearanceUiRanges.opacity}
          onChange={(value) => updateTarget(id, { intensity: value })}
        />
        <div className="appearance-adjustment-toggle appearance-adjustment-pair">
          <label className="appearance-checkbox-field">
            <input
              type="checkbox"
              aria-label={`${label}のスケール外の色を調整`}
              checked={prefs.outsideScale.enabled}
              onChange={(event) =>
                updateTarget(id, {
                  outsideScale: {
                    enabled: event.currentTarget.checked,
                  },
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
                  updateTarget(id, {
                    outsideScale: { modulation },
                  })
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
                  updateTarget(id, {
                    blackKey: {
                      enabled: event.currentTarget.checked,
                    },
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
                    updateTarget(id, {
                      blackKey: { modulation },
                    })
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
              onChange={(value) => updateTarget(id, { opacity: value })}
            />
            {notePrefs && (
              <RangeControl
                label="プレビューの不透明度"
                displayLabel="プレビューの不透明度"
                value={notePrefs.previewOpacity}
                range={appearanceUiRanges.opacity}
                onChange={(value) =>
                  updateTarget(id, { previewOpacity: value })
                }
              />
            )}
            {notePrefs && (
              <RangeControl
                label="ノート 選択色の混色率"
                displayLabel="選択色の混色率"
                value={notePrefs.selectionMixRatio}
                range={appearanceUiRanges.opacity}
                onChange={(value) =>
                  updateTarget('notes', {
                    selectionMixRatio: value,
                  })
                }
              />
            )}
            {notePrefs && (
              <div className="appearance-special-controls">
                <label>
                  ベロシティ
                  <select
                    aria-label="ノートのベロシティ"
                    value={notePrefs.velocity.mode}
                    onChange={(event) =>
                      updateTarget(id, {
                        velocity: {
                          mode: event.currentTarget.value as VelocityMode,
                        },
                      })
                    }
                  >
                    <option value="none">反映しない</option>
                    <option value="lightness">明るさ</option>
                  </select>
                </label>
                <RangeControl
                  label="ノートの最低明度比"
                  displayLabel="最低明度比"
                  value={notePrefs.velocity.minLightnessRatio}
                  range={appearanceUiRanges.ratio}
                  onChange={(value) =>
                    updateTarget(id, {
                      velocity: {
                        ...notePrefs.velocity,
                        minLightnessRatio: value,
                      },
                    })
                  }
                />
              </div>
            )}
            {glowPrefs && (
              <div className="appearance-special-controls appearance-glow-controls">
                <div className="appearance-glow-opacity-settings">
                  {(['surfaceOpacity', 'backgroundOpacity'] as const).map(
                    (kind) => (
                      <div className="appearance-opacity-group" key={kind}>
                        <h4>
                          {kind === 'surfaceOpacity' ? '面' : '背景'}
                          の発光
                        </h4>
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
                                value={glowPrefs[kind][level]}
                                range={appearanceUiRanges.opacity}
                                onChange={(value) =>
                                  updateTarget(id, {
                                    [kind]: { [level]: value },
                                  })
                                }
                              />
                            ),
                          )}
                        </div>
                      </div>
                    ),
                  )}
                </div>
                <div className="appearance-glow-velocity-settings">
                  <label>
                    発光のベロシティ
                    <select
                      aria-label="発光のベロシティ"
                      value={glowPrefs.velocity.mode}
                      onChange={(event) =>
                        updateTarget(id, {
                          velocity: {
                            mode: event.currentTarget.value as VelocityMode,
                          },
                        })
                      }
                    >
                      <option value="none">反映しない</option>
                      <option value="lightness">明るさ</option>
                    </select>
                  </label>
                  <RangeControl
                    label="発光の最低明度比"
                    displayLabel="最低明度比"
                    value={glowPrefs.velocity.minLightnessRatio}
                    range={appearanceUiRanges.ratio}
                    onChange={(value) =>
                      updateTarget(id, {
                        velocity: {
                          ...glowPrefs.velocity,
                          minLightnessRatio: value,
                        },
                      })
                    }
                  />
                </div>
              </div>
            )}
          </div>
        </details>
      </div>
    </fieldset>
  );
}
