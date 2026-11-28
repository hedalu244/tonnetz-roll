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
  ChoiceSelect,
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
  barNavigationFromPlaybackHead: boolean;
  seekPlaybackOnHeadMove: boolean;
  playFromInsertedNotes: boolean;
  onIntent: (intent: EditorIntent) => void;
}>;
type EditingPatch = NonNullable<NonNullable<ConfigPatch['mouse']>['editing']>;

const INPUT_PITCH = [
  { value: 'start', label: '押した位置の音高' },
  { value: 'end', label: '離した位置の音高' },
] as const satisfies readonly Choice<PointerEditingPreferences['inputPitch']>[];
const INPUT_START_SNAP = [
  { value: 'floor', label: '押したセルの左端' },
  { value: 'nearest', label: '最も近いグリッド線' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['inputStartSnap']
>[];
const CLICK_LENGTH = [
  { value: 'grid', label: 'グリッドの1セル' },
  { value: 'fixed', label: '固定の音価' },
  { value: 'remember', label: '記憶した長さ' },
] as const satisfies readonly Choice<PointerClickLength['kind']>[];
const LENGTH_MEMORY = [
  { value: 'input', label: 'ノートの入力' },
  { value: 'resize', label: 'ノートの入力とリサイズ' },
  {
    value: 'selection',
    label: 'ノートの入力、リサイズ、クリックで1つだけ選択',
  },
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
  { value: 'forward', label: '右向きだけ' },
  { value: 'both', label: '左右どちらも' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['inputDirection']
>[];
const VELOCITY_MODE = [
  { value: 'fixed', label: '指定した値' },
  { value: 'remember', label: '直前に入力した値' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['inputVelocityMode']
>[];
const SELECTION_HIT = [
  { value: 'intersect', label: '範囲と一部が重なるノート' },
  { value: 'contain', label: '範囲に全体が収まるノート' },
  { value: 'onset', label: '範囲に開始が入るノート' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['selectionHit']
>[];
const SELECTED_NOTE_CLICK = [
  { value: 'collapse', label: 'そのノートだけを選択' },
  { value: 'preserve', label: '選択を変えない' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['selectedNoteClick']
>[];
const AFTER_INPUT_SELECTION = [
  { value: 'replace', label: '入力したノートだけ' },
  { value: 'add', label: '入力したノートを選択に追加' },
  { value: 'preserve', label: 'それまでの選択を維持' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['afterInputSelection']
>[];
const MOVE_SNAP = [
  { value: 'relative', label: 'グリッド線からのずれを保つ' },
  {
    value: 'absolute',
    label: '掴んだノートの開始か変化点をグリッド線に合わせる',
  },
] as const satisfies readonly Choice<PointerEditingPreferences['moveSnap']>[];
const MOVE_AXIS = [
  { value: 'free', label: '制限しない' },
  { value: 'dominant', label: '動きの大きい向きだけ' },
  { value: 'initial', label: '最初に動いた向きだけ' },
  { value: 'time', label: '時間方向だけ' },
  { value: 'pitch', label: '音高方向だけ' },
] as const satisfies readonly Choice<PointerEditingPreferences['moveAxis']>[];
const RESIZE_SNAP = [
  { value: 'absolute', label: 'グリッド線に合わせる' },
  { value: 'relative', label: 'グリッド線からのずれを保つ' },
] as const satisfies readonly Choice<PointerEditingPreferences['resizeSnap']>[];
const SINGLE_NOTE_CROSSING = [
  { value: 'stop', label: '最短の長さで止める' },
  { value: 'reverse', label: '向きを反転する' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['singleNoteResizeCrossing']
>[];
const RESIZE_MINIMUM = [
  { value: 'individual', label: '達したノートだけを止める' },
  { value: 'group', label: 'すべてのノートを止める' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['resizeMinimum']
>[];
const OVERLAP = [
  { value: 'preserve', label: 'そのまま重ねる' },
  { value: 'truncate-earlier', label: '前のノートを短くする' },
  { value: 'replace-existing', label: '既存のノートを置き換える' },
] as const satisfies readonly Choice<PointerEditingPreferences['overlap']>[];
const HEAD_AFTER_EDIT = [
  { value: 'position', label: '編集した位置へ動かす' },
  {
    value: 'nearest-grid',
    label: '編集した位置に最も近いグリッド線へ動かす',
  },
  { value: 'preserve', label: '動かさない' },
] as const satisfies readonly Choice<
  PointerEditingPreferences['headAfterEdit']
>[];

export function EditingPage({
  mouse,
  defaultMouse,
  appearance,
  trackColor,
  defaultClickLengths,
  clickLengthVariants,
  onClickLengthChange,
  barNavigationFromPlaybackHead,
  seekPlaybackOnHeadMove,
  playFromInsertedNotes,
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
            label="ピアノロールで入力するノートの音高"
            value={editing.inputPitch}
            options={INPUT_PITCH}
            onChange={(inputPitch) => updateEditing({ inputPitch })}
          />
          <SelectControl
            label="ピアノロールで入力するノートの開始位置"
            value={editing.inputStartSnap}
            options={INPUT_START_SNAP}
            onChange={(inputStartSnap) => updateEditing({ inputStartSnap })}
          />
          <div className="operation-settings-row-group">
            <SelectControl
              label="クリックで作成するノートの長さ"
              value={editing.clickLength.kind}
              options={CLICK_LENGTH}
              onChange={chooseClickLength}
            />
            {fixedClickLength !== null && (
              <SettingRow
                label="音価"
                child
                description="4分音符を1拍とします。"
              >
                <div className="editing-fixed-length-ratio">
                  <NumericField
                    label="音価の分子"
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
                    label="音価の分母"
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
                label="長さを記憶する操作"
                value={editing.clickLength.from}
                options={LENGTH_MEMORY}
                onChange={(from) =>
                  onClickLengthChange({ kind: 'remember', from })
                }
              />
            )}
          </div>
          <SelectControl
            label="ドラッグで入力できる向き"
            value={editing.inputDirection}
            options={INPUT_DIRECTION}
            onChange={(inputDirection) => updateEditing({ inputDirection })}
          />
          <div className="operation-settings-row-group">
            <SelectControl
              label="入力するノートのベロシティ"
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
          <SettingRow label="範囲選択で選ぶノート">
            <div className="editing-selection-control">
              <ChoiceSelect
                label="範囲選択で選ぶノート"
                value={editing.selectionHit}
                options={SELECTION_HIT}
                onChange={(selectionHit) => updateEditing({ selectionHit })}
              />
              <SelectionHitDiagram
                mode={editing.selectionHit}
                appearance={appearance}
                trackColor={trackColor}
                velocity={editing.inputVelocity}
              />
            </div>
          </SettingRow>
          <SelectControl
            label="選択中のノートをクリックしたとき"
            value={editing.selectedNoteClick}
            options={SELECTED_NOTE_CLICK}
            onChange={(selectedNoteClick) =>
              updateEditing({ selectedNoteClick })
            }
          />
          <SelectControl
            label="ノートを入力した後の選択"
            value={editing.afterInputSelection}
            options={AFTER_INPUT_SELECTION}
            onChange={(afterInputSelection) =>
              updateEditing({ afterInputSelection })
            }
          />
        </div>
      </section>

      <section className="operation-settings-section">
        <h3>ノート・変化点の移動</h3>
        <div className="operation-settings-rows">
          <SelectControl
            label="移動のスナップ"
            value={editing.moveSnap}
            options={MOVE_SNAP}
            onChange={(moveSnap) => updateEditing({ moveSnap })}
          />
          <SelectControl
            label="移動の向き"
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
            label="リサイズする端のスナップ"
            value={editing.resizeSnap}
            options={RESIZE_SNAP}
            onChange={(resizeSnap) => updateEditing({ resizeSnap })}
          />
          <SelectControl
            label="1つのノートの端が反対の端を越えたとき"
            value={editing.singleNoteResizeCrossing}
            options={SINGLE_NOTE_CROSSING}
            description="1つのノートだけをリサイズするときに適用します。"
            onChange={(singleNoteResizeCrossing) =>
              updateEditing({ singleNoteResizeCrossing })
            }
          />
          <SelectControl
            label="複数のノートが最短の長さに達したとき"
            value={editing.resizeMinimum}
            options={RESIZE_MINIMUM}
            onChange={(resizeMinimum) => updateEditing({ resizeMinimum })}
          />
          <CheckboxControl
            label="ノートの左端でリサイズする"
            value={editing.resizeLeftEnabled}
            description="無効にすると、左端もノート本体として扱います。"
            onChange={(resizeLeftEnabled) =>
              updateEditing({ resizeLeftEnabled })
            }
          />
          <NumberControl
            label="リサイズできる端の幅 (px)"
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
          <SettingRow label="同じトラック・同じ音高のノートが重なったとき">
            <ChoiceSelect
              label="同じトラック・同じ音高のノートが重なったとき"
              value={editing.overlap}
              options={OVERLAP}
              onChange={(overlap) => updateEditing({ overlap })}
            />
            <OverlapDiagram
              mode={editing.overlap}
              appearance={appearance}
              trackColor={trackColor}
              velocity={editing.inputVelocity}
            />
          </SettingRow>
        </div>
      </section>

      <section className="operation-settings-section">
        <h3>編集ヘッド</h3>
        <div className="operation-settings-rows">
          <CheckboxControl
            label="再生中の小節移動を再生ヘッド基準にする"
            value={barNavigationFromPlaybackHead}
            onChange={(value) =>
              onIntent({
                type: 'update-playback-navigation',
                patch: { barNavigationFromPlaybackHead: value },
              })
            }
          />
          <CheckboxControl
            label="再生中のヘッド移動で再生位置も移動する"
            value={seekPlaybackOnHeadMove}
            description="録音中は再生位置を移動しません。"
            onChange={(value) =>
              onIntent({
                type: 'update-playback-navigation',
                patch: { seekPlaybackOnHeadMove: value },
              })
            }
          />
          <CheckboxControl
            label="再生中のノート入力後に入力範囲の先頭から再生する"
            value={playFromInsertedNotes}
            description="入力後の編集ヘッド位置とは独立しています。録音中は再生位置を移動しません。"
            onChange={(value) =>
              onIntent({
                type: 'update-playback-navigation',
                patch: { playFromInsertedNotes: value },
              })
            }
          />
          <SelectControl
            label="既にあるノートや変化点を編集した後の編集ヘッド"
            value={editing.headAfterEdit}
            options={HEAD_AFTER_EDIT}
            description="ノートの移動・リサイズ・キーボードでの編集と、変化点の値の変更・移動に働きます。編集した位置は、「入力後の編集ヘッド」に従って編集した範囲の始点か終点です。グリッド線へは、スナップがONのときだけ寄せます。"
            onChange={(headAfterEdit) => updateEditing({ headAfterEdit })}
          />
        </div>
      </section>
    </div>
  );
}
