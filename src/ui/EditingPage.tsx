import type {
  ConfigPatch,
  MousePreferences,
  OklchValue,
  PointerClickLength,
  PointerClickLengthVariants,
  PointerEditingPreferences,
  ResolvedAppearance,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { NumericField } from './NumericField';
import {
  CheckboxControl,
  NumberControl,
  ResetButton,
  SelectControl,
  SettingRow,
} from './SettingControls';
import type { Choice } from './SettingControls';
import { OverlapDiagram, SelectionHitDiagram } from './EditingDiagrams';

type Props = Readonly<{
  mouse: MousePreferences;
  defaultMouse: MousePreferences;
  appearance: ResolvedAppearance;
  trackColor: OklchValue | null;
  defaultClickLengths: PointerClickLengthVariants;
  clickLengthVariants: PointerClickLengthVariants;
  onClickLengthChange: (clickLength: PointerClickLength) => void;
  onIntent: (intent: EditorIntent) => void;
}>;
type EditingPatch = NonNullable<NonNullable<ConfigPatch['mouse']>['editing']>;

const INPUT_PITCH = [
  { value: 'start', label: '押した音高' },
  { value: 'end', label: '離す位置の音高' },
] as const satisfies readonly Choice<PointerEditingPreferences['inputPitch']>[];
const INPUT_START_SNAP = [
  { value: 'floor', label: '押したセルの左端' },
  { value: 'nearest', label: '最寄りのグリッド線' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['inputStartSnap']
>[];
const CLICK_LENGTH = [
  { value: 'grid', label: 'グリッド1セル' },
  { value: 'fixed', label: '固定音価' },
  { value: 'remember', label: '記憶した長さ' },
] as const satisfies readonly Choice<PointerClickLength['kind']>[];
const LENGTH_MEMORY = [
  { value: 'input', label: '新規入力' },
  { value: 'resize', label: '新規入力とリサイズ' },
  { value: 'selection', label: '新規入力・リサイズと単独クリック選択' },
] as const satisfies readonly Choice<
  Extract<PointerClickLength, { kind: 'remember' }>['from']
>[];

export function withClickLengthVariant(
  variants: PointerClickLengthVariants,
  clickLength: PointerClickLength,
): PointerClickLengthVariants {
  switch (clickLength.kind) {
    case 'grid':
      return Object.freeze({ ...variants, grid: clickLength });
    case 'fixed':
      return Object.freeze({ ...variants, fixed: clickLength });
    case 'remember':
      return Object.freeze({ ...variants, remember: clickLength });
  }
}
const INPUT_DIRECTION = [
  { value: 'forward', label: '右のみ' },
  { value: 'both', label: '左右' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['inputDirection']
>[];
const VELOCITY_MODE = [
  { value: 'fixed', label: '指定値' },
  { value: 'remember', label: '直前に入力した値' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['inputVelocityMode']
>[];
const SELECTION_HIT = [
  { value: 'intersect', label: '一部が重なる' },
  { value: 'contain', label: '全体が収まる' },
  { value: 'onset', label: 'ノートON' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['selectionHit']
>[];
const SELECTED_NOTE_CLICK = [
  { value: 'collapse', label: 'そのノートだけ' },
  { value: 'preserve', label: '複数選択を維持' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['selectedNoteClick']
>[];
const AFTER_INPUT_SELECTION = [
  { value: 'replace', label: '入力したノートだけ' },
  { value: 'add', label: '選択に追加' },
  { value: 'preserve', label: 'それまでの選択を維持' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['afterInputSelection']
>[];
const MOVE_SNAP = [
  { value: 'relative', label: 'ずれを保つ' },
  { value: 'absolute', label: '掴んだノートの開始を線に合わせる' },
] as const satisfies readonly Choice<PointerEditingPreferences['moveSnap']>[];
const MOVE_AXIS = [
  { value: 'free', label: '自由' },
  { value: 'dominant', label: '動きの大きい軸' },
  { value: 'initial', label: '最初の軸' },
  { value: 'time', label: '時間のみ' },
  { value: 'pitch', label: '音高のみ' },
] as const satisfies readonly Choice<PointerEditingPreferences['moveAxis']>[];
const RESIZE_SNAP = [
  { value: 'absolute', label: '動かす端を線に合わせる' },
  { value: 'relative', label: '端のずれを保つ' },
] as const satisfies readonly Choice<PointerEditingPreferences['resizeSnap']>[];
const SINGLE_NOTE_CROSSING = [
  { value: 'stop', label: '止める' },
  { value: 'reverse', label: '反転する' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['singleNoteResizeCrossing']
>[];
const RESIZE_MINIMUM = [
  { value: 'individual', label: '各ノートで止める' },
  { value: 'group', label: '全体を止める' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['resizeMinimum']
>[];
const OVERLAP = [
  { value: 'preserve', label: '保持' },
  { value: 'truncate-earlier', label: '前のノートを短縮' },
  { value: 'replace-existing', label: '既存ノートを置換' },
] as const satisfies readonly Choice<PointerEditingPreferences['overlap']>[];

export function EditingPage({
  mouse,
  defaultMouse,
  appearance,
  trackColor,
  defaultClickLengths,
  clickLengthVariants,
  onClickLengthChange,
  onIntent,
}: Props) {
  const editing = mouse.editing;
  const defaultEditing = defaultMouse.editing;
  const fixedClickLength =
    editing.clickLength.kind === 'fixed' ? editing.clickLength : null;
  const updateEditing = (patch: EditingPatch) =>
    onIntent({ type: 'update-mouse', patch: { editing: patch } });
  const chooseClickLength = (kind: PointerClickLength['kind']) => {
    const variants = withClickLengthVariant(
      clickLengthVariants,
      mouse.editing.clickLength,
    );
    const clickLength = variants[kind];
    onClickLengthChange(clickLength);
  };

  return (
    <div className="editing-page">
      <section className="operation-settings-section">
        <h3>ノートの入力</h3>
        <div className="operation-settings-rows">
          <SelectControl
            label="直接入力の音高"
            value={editing.inputPitch}
            options={INPUT_PITCH}
            description="ピアノロールからの入力だけに適用します。"
            onChange={(inputPitch) => updateEditing({ inputPitch })}
          />
          <SelectControl
            label="入力開始の丸め"
            value={editing.inputStartSnap}
            options={INPUT_START_SNAP}
            description="ピアノロールからの入力だけに適用します。"
            onChange={(inputStartSnap) => updateEditing({ inputStartSnap })}
          />
          <div className="operation-settings-row-group">
            <SelectControl
              label="クリックの長さ"
              value={editing.clickLength.kind}
              options={CLICK_LENGTH}
              onChange={chooseClickLength}
            />
            {fixedClickLength !== null && (
              <SettingRow
                label="固定音価"
                child
                description="4分音符を1拍とします。"
              >
                <div className="editing-fixed-length-ratio">
                  <NumericField
                    label="固定音価の分子"
                    displayLabel=""
                    value={fixedClickLength.beats.numerator}
                    min={1}
                    integer
                    onCommit={(numerator) =>
                      onClickLengthChange({
                        kind: 'fixed',
                        beats: {
                          numerator,
                          denominator: fixedClickLength.beats.denominator,
                        },
                      })
                    }
                  />
                  <span aria-hidden="true">/</span>
                  <NumericField
                    label="固定音価の分母"
                    displayLabel=""
                    value={fixedClickLength.beats.denominator}
                    min={1}
                    integer
                    onCommit={(denominator) =>
                      onClickLengthChange({
                        kind: 'fixed',
                        beats: {
                          numerator: fixedClickLength.beats.numerator,
                          denominator,
                        },
                      })
                    }
                  />
                  <span>拍</span>
                  <ResetButton
                    label="固定音価"
                    disabled={
                      fixedClickLength.beats.numerator ===
                        defaultClickLengths.fixed.beats.numerator &&
                      fixedClickLength.beats.denominator ===
                        defaultClickLengths.fixed.beats.denominator
                    }
                    onClick={() =>
                      onClickLengthChange(defaultClickLengths.fixed)
                    }
                  />
                </div>
              </SettingRow>
            )}
            {editing.clickLength.kind === 'remember' && (
              <SelectControl
                label="長さを覚える操作"
                value={editing.clickLength.from}
                options={LENGTH_MEMORY}
                onChange={(from) =>
                  onClickLengthChange({ kind: 'remember', from })
                }
              />
            )}
          </div>
          <SelectControl
            label="作成できる方向"
            value={editing.inputDirection}
            options={INPUT_DIRECTION}
            onChange={(inputDirection) => updateEditing({ inputDirection })}
          />
          <div className="operation-settings-row-group">
            <SelectControl
              label="新規入力のベロシティ"
              value={editing.inputVelocityMode}
              options={VELOCITY_MODE}
              onChange={(inputVelocityMode) =>
                updateEditing({ inputVelocityMode })
              }
            />
            <NumberControl
              label={
                editing.inputVelocityMode === 'fixed'
                  ? '値'
                  : '記憶がないときの値'
              }
              value={editing.inputVelocity}
              defaultValue={defaultEditing.inputVelocity}
              description="1〜127の範囲で指定します。"
              child
              onCommit={(inputVelocity) => updateEditing({ inputVelocity })}
            />
          </div>
        </div>
      </section>

      <section className="operation-settings-section">
        <h3>選択</h3>
        <div className="operation-settings-rows">
          <SettingRow label="選択の判定">
            <div className="editing-selection-control">
              <select
                aria-label="選択の判定"
                value={editing.selectionHit}
                onChange={(event) =>
                  updateEditing({
                    selectionHit: event.currentTarget
                      .value as PointerEditingPreferences['selectionHit'],
                  })
                }
              >
                {SELECTION_HIT.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <SelectionHitDiagram
                mode={editing.selectionHit}
                appearance={appearance}
                trackColor={trackColor}
                velocity={editing.inputVelocity}
              />
            </div>
          </SettingRow>
          <SelectControl
            label="選択済みノートのクリック"
            value={editing.selectedNoteClick}
            options={SELECTED_NOTE_CLICK}
            onChange={(selectedNoteClick) =>
              updateEditing({ selectedNoteClick })
            }
          />
          <SelectControl
            label="入力後の選択"
            value={editing.afterInputSelection}
            options={AFTER_INPUT_SELECTION}
            onChange={(afterInputSelection) =>
              updateEditing({ afterInputSelection })
            }
          />
        </div>
      </section>

      <section className="operation-settings-section">
        <h3>ノートの移動</h3>
        <div className="operation-settings-rows">
          <SelectControl
            label="移動のスナップ"
            value={editing.moveSnap}
            options={MOVE_SNAP}
            onChange={(moveSnap) => updateEditing({ moveSnap })}
          />
          <SelectControl
            label="移動の軸"
            value={editing.moveAxis}
            options={MOVE_AXIS}
            onChange={(moveAxis) => updateEditing({ moveAxis })}
          />
        </div>
      </section>

      <section className="operation-settings-section">
        <h3>ノートのリサイズ</h3>
        <div className="operation-settings-rows">
          <SelectControl
            label="リサイズのスナップ"
            value={editing.resizeSnap}
            options={RESIZE_SNAP}
            onChange={(resizeSnap) => updateEditing({ resizeSnap })}
          />
          <SelectControl
            label="単ノートの端の反転"
            value={editing.singleNoteResizeCrossing}
            options={SINGLE_NOTE_CROSSING}
            description="1つのノートだけをリサイズするときに適用します。"
            onChange={(singleNoteResizeCrossing) =>
              updateEditing({ singleNoteResizeCrossing })
            }
          />
          <SelectControl
            label="複数リサイズの最短長"
            value={editing.resizeMinimum}
            options={RESIZE_MINIMUM}
            onChange={(resizeMinimum) => updateEditing({ resizeMinimum })}
          />
          <CheckboxControl
            label="左端のリサイズ"
            value={editing.resizeLeftEnabled}
            description="無効にすると、左端もノート本体として扱います。"
            onChange={(resizeLeftEnabled) =>
              updateEditing({ resizeLeftEnabled })
            }
          />
          <NumberControl
            label="端の当たり幅 (px)"
            value={editing.noteEdgeHandlePx}
            defaultValue={defaultEditing.noteEdgeHandlePx}
            description="ノート幅の3分の1を上限として使います。"
            onCommit={(noteEdgeHandlePx) => updateEditing({ noteEdgeHandlePx })}
          />
        </div>
      </section>

      <section className="operation-settings-section">
        <h3>ノートの重なり</h3>
        <div className="operation-settings-rows">
          <SettingRow label="重なりの補正">
            <select
              aria-label="重なりの補正"
              value={editing.overlap}
              onChange={(event) =>
                updateEditing({
                  overlap: event.currentTarget
                    .value as PointerEditingPreferences['overlap'],
                })
              }
            >
              {OVERLAP.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <OverlapDiagram
              mode={editing.overlap}
              appearance={appearance}
              trackColor={trackColor}
              velocity={editing.inputVelocity}
            />
          </SettingRow>
        </div>
      </section>
    </div>
  );
}
