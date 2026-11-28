import type {
  AppearanceTarget,
  NoteSoundColorSource,
  OklchValue,
  SurfaceSoundColorSource,
} from '../../application/config';
import { partColorAt, partColorPatch } from '../../application/config';
import type { PartColorPosition } from '../../application/config';
import { ColorField } from '../ColorField';
import { SliderNumberField } from '../SliderNumberField';
import { ModulationControls } from './ModulationControls';
import {
  appearancePatchForCustomBaseColor,
  appearancePatchForTarget,
} from './types';
import { partColorPositionLabel } from './part-color-position-label';
import type {
  AppearanceTargetCardProps,
  AppearanceTargetPatchMap,
} from './types';

export function AppearanceTargetCard({
  id,
  label,
  appearance,
  appearanceUiRanges,
  onPatch,
  onPickerStateChange,
}: AppearanceTargetCardProps) {
  const prefs = appearance[id];
  function updateTarget<Target extends AppearanceTarget>(
    target: Target,
    patch: AppearanceTargetPatchMap[Target],
  ) {
    onPatch(appearancePatchForTarget(target, patch));
  }
  const blackKeyPrefs =
    id === 'keyboard'
      ? appearance.keyboard.blackKey
      : id === 'tonnetz'
        ? appearance.tonnetz.blackKey
        : null;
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
  const kind = prefs.baseSource === 'theme' ? 'テーマ固有色' : 'カスタム基調色';
  const outsideEnabled = prefs.outsideScale.enabled;
  const blackKeyEnabled = blackKeyPrefs ? blackKeyPrefs.enabled : false;

  function updateBaseColor<Target extends AppearanceTarget>(
    position: Extract<PartColorPosition, { target: Target }>,
    color: OklchValue,
  ) {
    const colorPatch = partColorPatch(position, color);
    if (prefs.baseSource === 'theme') {
      onPatch({ themeOverrides: { partColors: colorPatch } });
      return;
    }
    onPatch(
      appearancePatchForCustomBaseColor(
        position.target,
        colorPatch[position.target],
      ),
    );
  }

  function swatch<Target extends AppearanceTarget>(
    position: Extract<PartColorPosition, { target: Target }>,
    disabled = false,
  ) {
    const positionLabel = partColorPositionLabel(position);
    const swatchLabel = positionLabel
      ? `${label}の${positionLabel}の${kind}`
      : `${label}の${kind}`;
    return (
      <ColorField
        key={`${position.target}-${positionLabel}`}
        label={swatchLabel}
        compact
        color={partColorAt(appearance.baseColors, position)}
        alpha
        disabled={disabled}
        ranges={appearanceUiRanges}
        onPickerStateChange={onPickerStateChange}
        onChange={(color) => updateBaseColor(position, color)}
      />
    );
  }

  function outsideScaleCheckbox(className: string) {
    return (
      <label className={`${className} appearance-outside-scale-checkbox`}>
        <input
          type="checkbox"
          aria-label={`${label}のスケール外を表示`}
          checked={outsideEnabled}
          onChange={(event) =>
            updateTarget(id, {
              outsideScale: { enabled: event.currentTarget.checked },
            })
          }
        />
        <span>
          スケール外
          <wbr />
          を表示
        </span>
      </label>
    );
  }

  return (
    <fieldset
      className="appearance-target-card"
      role="group"
      aria-label={label}
    >
      <legend>{label}</legend>
      <div className="appearance-mix-group">
        <label className="appearance-select-field">
          基調色
          <select
            aria-label={`${label}の基調色`}
            value={prefs.baseSource}
            onChange={(event) => {
              const value = event.currentTarget.value;
              if (value === 'theme' || value === 'custom')
                updateTarget(id, { baseSource: value });
            }}
          >
            <option value="theme">テーマ固有色</option>
            <option value="custom">カスタム</option>
          </select>
        </label>
        {(id === 'keyboard' || id === 'tonnetz') && (
          <div
            className="appearance-base-color-grid"
            data-columns="3"
            role="group"
            aria-label={`${label}の基調色見本`}
          >
            <div className="appearance-base-color-heading" />
            <div className="appearance-base-color-heading">スケール内</div>
            {outsideScaleCheckbox(
              'appearance-base-color-heading appearance-center-control',
            )}
            <div className="appearance-base-color-row-label">白鍵</div>
            {swatch({ target: id, keyShape: 'white', scale: 'inScale' }, false)}
            {swatch(
              { target: id, keyShape: 'white', scale: 'outsideScale' },
              !outsideEnabled,
            )}
            <label className="appearance-base-color-row-label appearance-center-control">
              <input
                type="checkbox"
                aria-label={`${label}の黒鍵を表示`}
                checked={blackKeyEnabled}
                onChange={(event) =>
                  updateTarget(id, {
                    blackKey: { enabled: event.currentTarget.checked },
                  })
                }
              />
              黒鍵を表示
            </label>
            {swatch(
              { target: id, keyShape: 'black', scale: 'inScale' },
              !blackKeyEnabled,
            )}
            {swatch(
              { target: id, keyShape: 'black', scale: 'outsideScale' },
              !blackKeyEnabled || !outsideEnabled,
            )}
          </div>
        )}
        {id === 'background' && (
          <div
            className="appearance-base-color-grid"
            data-columns="2"
            role="group"
            aria-label={`${label}の基調色見本`}
          >
            <div className="appearance-base-color-heading">スケール内</div>
            {outsideScaleCheckbox(
              'appearance-base-color-heading appearance-center-control',
            )}
            {swatch({ target: 'background', scale: 'inScale' })}
            {swatch(
              { target: 'background', scale: 'outsideScale' },
              !outsideEnabled,
            )}
          </div>
        )}
        {(id === 'notes' || id === 'glow') && (
          <div className="appearance-note-color-row">
            {swatch({ target: id })}
            {outsideScaleCheckbox('appearance-inline-checkbox')}
          </div>
        )}
        <div className="appearance-mix-strength">
          <SliderNumberField
            label={`${label}の基調色の強度`}
            displayLabel="基調色の強度"
            value={prefs.baseIntensity}
            range={appearanceUiRanges.opacity}
            limitToRange
            onChange={(value) => updateTarget(id, { baseIntensity: value })}
          />
          {velocityPrefs && (
            <label className="appearance-inline-checkbox">
              <input
                type="checkbox"
                aria-label={`${label}の基調色をベロシティで弱める`}
                checked={velocityPrefs.base}
                onChange={(event) => {
                  if (id === 'notes' || id === 'glow')
                    updateTarget(id, {
                      velocity: { base: event.currentTarget.checked },
                    });
                }}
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
              onChange={(event) => {
                const value = event.currentTarget.value;
                const noteSource = (
                  ['none', 'pitch-class', 'track'] as const
                ).find((candidate) => candidate === value);
                const surfaceSource = (['none', 'pitch-class'] as const).find(
                  (candidate) => candidate === value,
                );
                if ((id === 'notes' || id === 'glow') && noteSource)
                  updateTarget(id, { soundSource: noteSource });
                else if (id !== 'notes' && id !== 'glow' && surfaceSource)
                  updateTarget(id, { soundSource: surfaceSource });
              }}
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
          <SliderNumberField
            label={`${label}の音の色の強度`}
            displayLabel="音の色の強度"
            value={prefs.soundIntensity}
            range={appearanceUiRanges.opacity}
            limitToRange
            onChange={(value) => updateTarget(id, { soundIntensity: value })}
          />
          {velocityPrefs && (
            <label className="appearance-inline-checkbox">
              <input
                type="checkbox"
                aria-label={`${label}の音の色をベロシティで弱める`}
                checked={velocityPrefs.sound}
                onChange={(event) => {
                  if (id === 'notes' || id === 'glow')
                    updateTarget(id, {
                      velocity: { sound: event.currentTarget.checked },
                    });
                }}
              />
              ベロシティで弱める
            </label>
          )}
        </div>
      </div>
      <div className="appearance-target-adjustments">
        <details className="appearance-adjustments appearance-detail-settings">
          <summary>{label}の詳細設定</summary>
          <div className="appearance-adjustment-content appearance-detail-content">
            <SliderNumberField
              label={`${label}の不透明度`}
              displayLabel="不透明度"
              value={prefs.opacity}
              range={appearanceUiRanges.opacity}
              limitToRange
              onChange={(value) => updateTarget(id, { opacity: value })}
            />
            <h4 className="appearance-opacity-heading">スケール外の調整</h4>
            <ModulationControls
              label={`${label} スケール外の調整`}
              modulation={prefs.outsideScale.modulation}
              ranges={appearanceUiRanges}
              disabled={!outsideEnabled}
              onChange={(modulation) =>
                updateTarget(id, { outsideScale: { modulation } })
              }
            />
            {blackKeyPrefs && (
              <>
                <h4 className="appearance-opacity-heading">黒鍵の調整</h4>
                <ModulationControls
                  label={`${label} 黒鍵の調整`}
                  modulation={blackKeyPrefs.modulation}
                  ranges={appearanceUiRanges}
                  disabled={!blackKeyPrefs.enabled}
                  onChange={(modulation) => {
                    if (id === 'keyboard' || id === 'tonnetz')
                      updateTarget(id, { blackKey: { modulation } });
                  }}
                />
              </>
            )}
            {id === 'notes' && (
              <>
                <SliderNumberField
                  label="プレビューの不透明度"
                  displayLabel="プレビューの不透明度"
                  value={appearance.notes.previewOpacity}
                  range={appearanceUiRanges.opacity}
                  limitToRange
                  onChange={(value) =>
                    updateTarget('notes', { previewOpacity: value })
                  }
                />
                <SliderNumberField
                  label="ノート 選択色の混色率"
                  displayLabel="選択色の混色率"
                  value={appearance.notes.selectionMixRatio}
                  range={appearanceUiRanges.opacity}
                  limitToRange
                  onChange={(value) =>
                    updateTarget('notes', { selectionMixRatio: value })
                  }
                />
              </>
            )}
            {id === 'glow' && (
              <div className="appearance-glow-opacity-settings">
                {(['surfaceOpacity', 'backgroundOpacity'] as const).map(
                  (kind) => (
                    <div className="appearance-opacity-group" key={kind}>
                      <h4 className="appearance-opacity-heading">
                        {kind === 'surfaceOpacity' ? '面' : '背景'}の発光
                      </h4>
                      <div className="appearance-opacity-levels">
                        {(['preview', 'active', 'selected'] as const).map(
                          (level) => (
                            <SliderNumberField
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
                              limitToRange
                              onChange={(value) =>
                                updateTarget('glow', {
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
            )}
          </div>
        </details>
      </div>
    </fieldset>
  );
}
