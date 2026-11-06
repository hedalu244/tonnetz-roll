import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type {
  ConfigPatch,
  MousePreferences,
  PointerClickLength,
  PointerClickLengthVariants,
  PointerEditingPreferences,
  PointerNavigationPreferences,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { NumericField } from './NumericField';
import { MouseBindingsPage } from './MouseBindingsPage';

type Props = Readonly<{
  open: boolean;
  mouse: MousePreferences;
  defaultMouse: MousePreferences;
  defaultClickLengths: PointerClickLengthVariants;
  gestureActive: boolean;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;
type Page = 'bindings' | 'editing' | 'navigation';
type MousePatch = NonNullable<ConfigPatch['mouse']>;
type EditingPatch = NonNullable<MousePatch['editing']>;
type NavigationPatch = NonNullable<MousePatch['navigation']>;
type Choice<T extends string> = Readonly<{ value: T; label: string }>;
type AxisResponse = PointerNavigationPreferences['scroll']['time'];

const PAGES: readonly Readonly<{ id: Page; label: string }>[] = [
  { id: 'bindings', label: '割当' },
  { id: 'editing', label: '編集動作' },
  { id: 'navigation', label: '視点操作' },
];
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

function withClickLengthVariant(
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
const TIME_ZOOM_ANCHOR = [
  { value: 'pointer', label: 'ポインタ' },
  { value: 'edit-head', label: '編集ヘッド' },
  { value: 'center', label: '表示中央' },
] as const satisfies readonly Choice<
  PointerNavigationPreferences['timeZoomAnchor']
>[];
const PITCH_ZOOM_ANCHOR = [
  { value: 'pointer', label: 'ポインタ' },
  { value: 'center', label: '表示中央' },
] as const satisfies readonly Choice<
  PointerNavigationPreferences['pitchZoomAnchor']
>[];
const FOLLOW_RESUME = [
  { value: 'operation', label: '操作終了' },
  { value: 'stop', label: '停止または手動再開' },
  { value: 'manual', label: '手動再開のみ' },
] as const satisfies readonly Choice<
  PointerNavigationPreferences['followResume']
>[];

function ResetButton({
  label,
  disabled,
  onClick,
  text = '既定に戻す',
  className = 'mouse-setting-reset',
}: Readonly<{
  label: string;
  disabled: boolean;
  onClick: () => void;
  text?: string;
  className?: string;
}>) {
  return (
    <button
      type="button"
      className={className}
      aria-label={`${label}を既定に戻す`}
      disabled={disabled}
      onClick={onClick}
    >
      {text}
    </button>
  );
}

function SettingRow({
  label,
  description,
  child = false,
  children,
}: Readonly<{
  label: string;
  description?: string | undefined;
  child?: boolean;
  children: ReactNode;
}>) {
  return (
    <div
      className={`mouse-setting-row${child ? ' mouse-setting-row--child' : ''}`}
    >
      <div className="mouse-setting-label">{label}</div>
      <div className="mouse-setting-control">
        {children}
        {description && (
          <p className="mouse-setting-description">{description}</p>
        )}
      </div>
    </div>
  );
}

function SelectControl<T extends string>({
  label,
  value,
  options,
  description,
  onChange,
}: Readonly<{
  label: string;
  value: T;
  options: readonly Choice<T>[];
  description?: string;
  onChange: (value: T) => void;
}>) {
  return (
    <SettingRow label={label} description={description}>
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value as T)}
      >
        {options.map(({ value: optionValue, label: optionLabel }) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
    </SettingRow>
  );
}

function NumberControl({
  label,
  value,
  defaultValue,
  description,
  child = false,
  showReset = true,
  onCommit,
}: Readonly<{
  label: string;
  value: number;
  defaultValue: number;
  description?: string;
  child?: boolean;
  showReset?: boolean;
  onCommit: (value: number) => void;
}>) {
  return (
    <SettingRow label={label} description={description} child={child}>
      <div className="mouse-setting-number">
        <NumericField
          label={label}
          displayLabel=""
          value={value}
          onCommit={onCommit}
        />
        {showReset && (
          <ResetButton
            label={label}
            disabled={value === defaultValue}
            onClick={() => onCommit(defaultValue)}
          />
        )}
      </div>
    </SettingRow>
  );
}

function CheckboxControl({
  label,
  value,
  description,
  onChange,
}: Readonly<{
  label: string;
  value: boolean;
  description?: string;
  onChange: (value: boolean) => void;
}>) {
  return (
    <SettingRow label={label} description={description}>
      <label className="mouse-checkbox-field">
        <input
          type="checkbox"
          aria-label={label}
          checked={value}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
      </label>
    </SettingRow>
  );
}

function AxisResponseControl({
  operation,
  axis,
  response,
  onGain,
  onReverse,
}: Readonly<{
  operation: string;
  axis: string;
  response: AxisResponse;
  onGain: (value: number) => void;
  onReverse: (value: boolean) => void;
}>) {
  const label = `${operation}・${axis}`;
  return (
    <td>
      <div className="mouse-axis-cell">
        <NumericField
          label={`${label}の感度`}
          displayLabel=""
          value={response.gain}
          onCommit={onGain}
        />
        <label className="mouse-axis-reverse">
          <input
            type="checkbox"
            aria-label={`${label}を反転`}
            checked={response.reverse}
            onChange={(event) => onReverse(event.currentTarget.checked)}
          />
          <span>反転</span>
        </label>
      </div>
    </td>
  );
}

function SelectionHitDiagrams() {
  const descriptions = {
    intersect: '一部が重なる: 短いノートと長いノートの両方を選択',
    contain: '全体が収まる: 短いノートだけを選択',
    onset: 'ノートON: 矩形内から始まる短いノートだけを選択',
  };
  return (
    <div className="mouse-selection-diagrams" aria-label="選択の判定例">
      {SELECTION_HIT.map(({ value: variant }) => (
        <figure key={variant}>
          <svg
            viewBox="0 0 160 44"
            role="img"
            aria-label={descriptions[variant]}
          >
            <rect
              className="mouse-selection-region"
              x="48"
              y="4"
              width="64"
              height="34"
            />
            <text className="mouse-diagram-label" x="2" y="14">
              短
            </text>
            <text className="mouse-diagram-label" x="2" y="32">
              長
            </text>
            <rect
              className="mouse-diagram-note mouse-diagram-note--selected"
              x="63"
              y="10"
              width="19"
              height="8"
              rx="1"
            />
            <rect
              className={`mouse-diagram-note${
                variant === 'intersect' ? ' mouse-diagram-note--selected' : ''
              }`}
              x="27"
              y="28"
              width="98"
              height="8"
              rx="1"
            />
          </svg>
          <figcaption>
            {variant === 'intersect'
              ? '一部が重なる'
              : variant === 'contain'
                ? '全体が収まる'
                : 'ノートON'}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

type OverlapExample = Readonly<{
  existing: readonly [number, number];
  edited: readonly [number, number];
}>;
const OVERLAP_EXAMPLES: readonly OverlapExample[] = [
  { existing: [0, 300], edited: [100, 200] },
  { existing: [100, 300], edited: [0, 200] },
];

function overlapResult(
  example: OverlapExample,
  mode: PointerEditingPreferences['overlap'],
): OverlapExample | null {
  if (mode === 'preserve') return example;
  if (mode === 'replace-existing') return null;
  const [existingStart, existingEnd] = example.existing;
  const [editedStart, editedEnd] = example.edited;
  if (existingStart < editedStart)
    return {
      existing: [existingStart, editedStart],
      edited: [editedStart, editedEnd],
    };
  return {
    existing: [existingStart, existingEnd],
    edited: [editedStart, existingStart],
  };
}

function OverlapDiagrams({
  mode,
}: Readonly<{ mode: PointerEditingPreferences['overlap'] }>) {
  return (
    <div className="mouse-overlap-diagrams">
      {OVERLAP_EXAMPLES.map((example, index) => {
        const result = overlapResult(example, mode);
        return (
          <figure key={index}>
            <figcaption>
              {index === 0
                ? '既存 [0,300)、編集 [100,200)'
                : '既存 [100,300)、編集 [0,200)'}
            </figcaption>
            <svg
              viewBox="0 0 330 72"
              role="img"
              aria-label={`${mode === 'preserve' ? '保持' : mode === 'truncate-earlier' ? '前のノートを短縮' : '既存ノートを置換'}の補正例 ${index + 1}`}
            >
              <text className="mouse-diagram-label" x="2" y="18">
                前
              </text>
              <text className="mouse-diagram-label" x="2" y="38">
                編集
              </text>
              <text className="mouse-diagram-label" x="2" y="63">
                後
              </text>
              <rect
                className="mouse-overlap-existing"
                x={28 + (example.existing[0] / 300) * 194}
                y="9"
                width={
                  ((example.existing[1] - example.existing[0]) / 300) * 194
                }
                height="10"
                rx="1"
              />
              <rect
                className="mouse-overlap-edited"
                x={28 + (example.edited[0] / 300) * 194}
                y="29"
                width={((example.edited[1] - example.edited[0]) / 300) * 194}
                height="10"
                rx="1"
              />
              {result && (
                <>
                  {result.existing[1] > result.existing[0] && (
                    <rect
                      className="mouse-overlap-existing"
                      x={28 + (result.existing[0] / 300) * 194}
                      y="54"
                      width={
                        ((result.existing[1] - result.existing[0]) / 300) * 194
                      }
                      height="10"
                      rx="1"
                    />
                  )}
                  {result.edited[1] > result.edited[0] && (
                    <rect
                      className="mouse-overlap-edited"
                      x={28 + (result.edited[0] / 300) * 194}
                      y="54"
                      width={
                        ((result.edited[1] - result.edited[0]) / 300) * 194
                      }
                      height="10"
                      rx="1"
                    />
                  )}
                </>
              )}
              {result === null && (
                <text className="mouse-diagram-label" x="30" y="63">
                  既存ノートを削除
                </text>
              )}
            </svg>
          </figure>
        );
      })}
    </div>
  );
}

export function MouseSettingsDialog({
  open,
  mouse,
  defaultMouse,
  defaultClickLengths,
  gestureActive,
  onIntent,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const restoreDialog = useRef<HTMLDialogElement>(null);
  const restoreCancel = useRef<HTMLButtonElement>(null);
  const restoreOpener = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [page, setPage] = useState<Page>('bindings');
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [clickLengthVariants, setClickLengthVariants] = useState(() =>
    withClickLengthVariant(defaultClickLengths, mouse.editing.clickLength),
  );

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !gestureActive && !element.open) {
      opener.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      element.showModal();
      setPage('bindings');
    } else if ((!open || gestureActive) && element.open) element.close();
  }, [open, gestureActive]);

  useEffect(() => {
    const element = restoreDialog.current;
    if (!element) return;
    if (restoreOpen && !element.open) {
      element.showModal();
      restoreCancel.current?.focus();
    } else if (!restoreOpen && element.open) element.close();
  }, [restoreOpen]);

  useEffect(() => {
    if (restoreOpen) return;
    requestAnimationFrame(() => {
      if (dialog.current?.open) restoreOpener.current?.focus();
    });
  }, [restoreOpen]);

  const updateEditing = (editing: EditingPatch) =>
    onIntent({ type: 'update-mouse', patch: { editing } });
  const saveClickLength = (clickLength: PointerClickLength) => {
    setClickLengthVariants((variants) =>
      withClickLengthVariant(variants, clickLength),
    );
    updateEditing({ clickLength });
  };
  const chooseClickLength = (kind: PointerClickLength['kind']) => {
    const variants = withClickLengthVariant(
      clickLengthVariants,
      mouse.editing.clickLength,
    );
    const clickLength = variants[kind];
    setClickLengthVariants(withClickLengthVariant(variants, clickLength));
    updateEditing({ clickLength });
  };
  const updateNavigation = (navigation: NavigationPatch) =>
    onIntent({ type: 'update-mouse', patch: { navigation } });
  const updateMouse = (patch: MousePatch) =>
    onIntent({ type: 'update-mouse', patch });

  const handleTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
      nextIndex = (currentIndex + 1) % PAGES.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      nextIndex = (currentIndex + PAGES.length - 1) % PAGES.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = PAGES.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextPage = PAGES[nextIndex];
    if (!nextPage) return;
    setPage(nextPage.id);
    tabRefs.current[nextIndex]?.focus();
  };

  const editing = mouse.editing;
  const defaultEditing = defaultMouse.editing;
  const navigation = mouse.navigation;
  const defaultNavigation = defaultMouse.navigation;
  const fixedClickLength =
    editing.clickLength.kind === 'fixed' ? editing.clickLength : null;
  const axisResponses = [
    navigation.scroll.time,
    navigation.scroll.pitch,
    navigation.scroll.tonnetz,
    navigation.pan.time,
    navigation.pan.pitch,
    navigation.pan.tonnetz,
    navigation.wheelZoom.time,
    navigation.wheelZoom.pitch,
    navigation.dragZoom.time,
    navigation.dragZoom.pitch,
  ];
  const defaultAxisResponses = [
    defaultNavigation.scroll.time,
    defaultNavigation.scroll.pitch,
    defaultNavigation.scroll.tonnetz,
    defaultNavigation.pan.time,
    defaultNavigation.pan.pitch,
    defaultNavigation.pan.tonnetz,
    defaultNavigation.wheelZoom.time,
    defaultNavigation.wheelZoom.pitch,
    defaultNavigation.dragZoom.time,
    defaultNavigation.dragZoom.pitch,
  ];
  const axisResponsesChanged = axisResponses.some((response, index) => {
    const defaultResponse = defaultAxisResponses[index];
    return (
      defaultResponse !== undefined &&
      (response.gain !== defaultResponse.gain ||
        response.reverse !== defaultResponse.reverse)
    );
  });
  const autoScroll = navigation.autoScroll;
  const defaultAutoScroll = defaultNavigation.autoScroll;
  const autoScrollChanged =
    autoScroll.move !== defaultAutoScroll.move ||
    autoScroll.resize !== defaultAutoScroll.resize ||
    autoScroll.marquee !== defaultAutoScroll.marquee ||
    autoScroll.timeRange !== defaultAutoScroll.timeRange ||
    autoScroll.input !== defaultAutoScroll.input ||
    autoScroll.marginPx !== defaultAutoScroll.marginPx ||
    autoScroll.maxSpeedPxPerFrame !== defaultAutoScroll.maxSpeedPxPerFrame;

  return (
    <>
      <dialog
        ref={dialog}
        className="mouse-settings-dialog"
        aria-labelledby="mouse-settings-title"
        onCancel={() => onClose()}
        onClose={() => {
          onClose();
          requestAnimationFrame(() => {
            if (opener.current?.isConnected) opener.current.focus();
          });
        }}
      >
        <header className="mouse-settings-header">
          <h2 id="mouse-settings-title">マウス操作</h2>
          <button type="button" onClick={() => dialog.current?.close()}>
            閉じる
          </button>
        </header>
        <div
          className="mouse-settings-tabs"
          role="tablist"
          aria-label="マウス操作のページ"
        >
          {PAGES.map(({ id, label }, index) => (
            <button
              key={id}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              id={`mouse-settings-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={page === id}
              aria-controls={`mouse-settings-panel-${id}`}
              tabIndex={page === id ? 0 : -1}
              onClick={() => setPage(id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mouse-settings-content">
          {page === 'bindings' ? (
            <MouseBindingsPage
              mouse={mouse}
              defaultMouse={defaultMouse}
              onIntent={onIntent}
            />
          ) : page === 'editing' ? (
            <div
              id="mouse-settings-panel-editing"
              role="tabpanel"
              aria-labelledby="mouse-settings-tab-editing"
              tabIndex={0}
            >
              <section className="mouse-settings-section">
                <h3>ノートの入力</h3>
                <div className="mouse-settings-rows">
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
                    onChange={(inputStartSnap) =>
                      updateEditing({ inputStartSnap })
                    }
                  />
                  <div className="mouse-setting-group">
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
                        <div className="mouse-fixed-length-ratio">
                          <NumericField
                            label="固定音価の分子"
                            displayLabel=""
                            value={fixedClickLength.beats.numerator}
                            min={1}
                            integer
                            onCommit={(numerator) =>
                              saveClickLength({
                                kind: 'fixed',
                                beats: {
                                  numerator,
                                  denominator:
                                    fixedClickLength.beats.denominator,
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
                              saveClickLength({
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
                              saveClickLength(defaultClickLengths.fixed)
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
                          saveClickLength({ kind: 'remember', from })
                        }
                      />
                    )}
                  </div>
                  <SelectControl
                    label="作成できる方向"
                    value={editing.inputDirection}
                    options={INPUT_DIRECTION}
                    onChange={(inputDirection) =>
                      updateEditing({ inputDirection })
                    }
                  />
                  <div className="mouse-setting-group">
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
                      onCommit={(inputVelocity) =>
                        updateEditing({ inputVelocity })
                      }
                    />
                  </div>
                </div>
              </section>

              <section className="mouse-settings-section">
                <h3>選択</h3>
                <div className="mouse-settings-rows">
                  <SettingRow label="選択の判定">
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
                    <SelectionHitDiagrams />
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

              <section className="mouse-settings-section">
                <h3>ノートの移動</h3>
                <div className="mouse-settings-rows">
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

              <section className="mouse-settings-section">
                <h3>ノートのリサイズ</h3>
                <div className="mouse-settings-rows">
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
                    onChange={(resizeMinimum) =>
                      updateEditing({ resizeMinimum })
                    }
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
                    onCommit={(noteEdgeHandlePx) =>
                      updateEditing({ noteEdgeHandlePx })
                    }
                  />
                </div>
              </section>

              <section className="mouse-settings-section">
                <h3>ノートの重なり</h3>
                <div className="mouse-settings-rows">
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
                    <OverlapDiagrams mode={editing.overlap} />
                  </SettingRow>
                </div>
              </section>
            </div>
          ) : (
            <div
              id="mouse-settings-panel-navigation"
              role="tabpanel"
              aria-labelledby="mouse-settings-tab-navigation"
              tabIndex={0}
            >
              <section className="mouse-settings-section">
                <h3>向きと感度</h3>
                <table className="mouse-axis-table">
                  <thead>
                    <tr>
                      <th scope="col">操作</th>
                      <th scope="col">時間</th>
                      <th scope="col">音高</th>
                      <th scope="col">トネッツ横</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">ホイールのパン</th>
                      <AxisResponseControl
                        operation="ホイールのパン"
                        axis="時間"
                        response={navigation.scroll.time}
                        onGain={(gain) =>
                          updateNavigation({ scroll: { time: { gain } } })
                        }
                        onReverse={(reverse) =>
                          updateNavigation({ scroll: { time: { reverse } } })
                        }
                      />
                      <AxisResponseControl
                        operation="ホイールのパン"
                        axis="音高"
                        response={navigation.scroll.pitch}
                        onGain={(gain) =>
                          updateNavigation({ scroll: { pitch: { gain } } })
                        }
                        onReverse={(reverse) =>
                          updateNavigation({ scroll: { pitch: { reverse } } })
                        }
                      />
                      <AxisResponseControl
                        operation="ホイールのパン"
                        axis="トネッツ横"
                        response={navigation.scroll.tonnetz}
                        onGain={(gain) =>
                          updateNavigation({ scroll: { tonnetz: { gain } } })
                        }
                        onReverse={(reverse) =>
                          updateNavigation({ scroll: { tonnetz: { reverse } } })
                        }
                      />
                    </tr>
                    <tr>
                      <th scope="row">ドラッグのパン</th>
                      <AxisResponseControl
                        operation="ドラッグのパン"
                        axis="時間"
                        response={navigation.pan.time}
                        onGain={(gain) =>
                          updateNavigation({ pan: { time: { gain } } })
                        }
                        onReverse={(reverse) =>
                          updateNavigation({ pan: { time: { reverse } } })
                        }
                      />
                      <AxisResponseControl
                        operation="ドラッグのパン"
                        axis="音高"
                        response={navigation.pan.pitch}
                        onGain={(gain) =>
                          updateNavigation({ pan: { pitch: { gain } } })
                        }
                        onReverse={(reverse) =>
                          updateNavigation({ pan: { pitch: { reverse } } })
                        }
                      />
                      <AxisResponseControl
                        operation="ドラッグのパン"
                        axis="トネッツ横"
                        response={navigation.pan.tonnetz}
                        onGain={(gain) =>
                          updateNavigation({ pan: { tonnetz: { gain } } })
                        }
                        onReverse={(reverse) =>
                          updateNavigation({ pan: { tonnetz: { reverse } } })
                        }
                      />
                    </tr>
                    <tr>
                      <th scope="row">ホイールのズーム</th>
                      <AxisResponseControl
                        operation="ホイールのズーム"
                        axis="時間"
                        response={navigation.wheelZoom.time}
                        onGain={(gain) =>
                          updateNavigation({ wheelZoom: { time: { gain } } })
                        }
                        onReverse={(reverse) =>
                          updateNavigation({
                            wheelZoom: { time: { reverse } },
                          })
                        }
                      />
                      <AxisResponseControl
                        operation="ホイールのズーム"
                        axis="音高"
                        response={navigation.wheelZoom.pitch}
                        onGain={(gain) =>
                          updateNavigation({ wheelZoom: { pitch: { gain } } })
                        }
                        onReverse={(reverse) =>
                          updateNavigation({
                            wheelZoom: { pitch: { reverse } },
                          })
                        }
                      />
                      <td />
                    </tr>
                    <tr>
                      <th scope="row">ドラッグのズーム</th>
                      <AxisResponseControl
                        operation="ドラッグのズーム"
                        axis="時間"
                        response={navigation.dragZoom.time}
                        onGain={(gain) =>
                          updateNavigation({ dragZoom: { time: { gain } } })
                        }
                        onReverse={(reverse) =>
                          updateNavigation({ dragZoom: { time: { reverse } } })
                        }
                      />
                      <AxisResponseControl
                        operation="ドラッグのズーム"
                        axis="音高"
                        response={navigation.dragZoom.pitch}
                        onGain={(gain) =>
                          updateNavigation({ dragZoom: { pitch: { gain } } })
                        }
                        onReverse={(reverse) =>
                          updateNavigation({ dragZoom: { pitch: { reverse } } })
                        }
                      />
                      <td />
                    </tr>
                  </tbody>
                </table>
                <ResetButton
                  label="感度と向き"
                  text="感度と向きを既定に戻す"
                  className="mouse-setting-reset mouse-axis-reset"
                  disabled={!axisResponsesChanged}
                  onClick={() =>
                    updateNavigation({
                      scroll: defaultNavigation.scroll,
                      pan: defaultNavigation.pan,
                      wheelZoom: defaultNavigation.wheelZoom,
                      dragZoom: defaultNavigation.dragZoom,
                    })
                  }
                />
              </section>
              <section className="mouse-settings-section">
                <h3>ズームの中心</h3>
                <div className="mouse-settings-rows">
                  <SelectControl
                    label="時間方向"
                    value={navigation.timeZoomAnchor}
                    options={TIME_ZOOM_ANCHOR}
                    onChange={(timeZoomAnchor) =>
                      updateNavigation({ timeZoomAnchor })
                    }
                  />
                  <SelectControl
                    label="音高方向"
                    value={navigation.pitchZoomAnchor}
                    options={PITCH_ZOOM_ANCHOR}
                    onChange={(pitchZoomAnchor) =>
                      updateNavigation({ pitchZoomAnchor })
                    }
                  />
                </div>
              </section>
              <section className="mouse-settings-section">
                <h3>自動スクロール</h3>
                <div className="mouse-settings-rows">
                  <SettingRow
                    label="対象"
                    description="ノートの直接入力では、音高追従のときは縦にもスクロールします。"
                  >
                    <div className="mouse-auto-scroll-options">
                      <label>
                        <input
                          type="checkbox"
                          aria-label="ノートの移動"
                          checked={autoScroll.move}
                          onChange={(event) =>
                            updateNavigation({
                              autoScroll: {
                                move: event.currentTarget.checked,
                              },
                            })
                          }
                        />
                        <span>ノートの移動</span>
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          aria-label="ノートのリサイズ"
                          checked={autoScroll.resize}
                          onChange={(event) =>
                            updateNavigation({
                              autoScroll: {
                                resize: event.currentTarget.checked,
                              },
                            })
                          }
                        />
                        <span>ノートのリサイズ</span>
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          aria-label="矩形選択"
                          checked={autoScroll.marquee}
                          onChange={(event) =>
                            updateNavigation({
                              autoScroll: {
                                marquee: event.currentTarget.checked,
                              },
                            })
                          }
                        />
                        <span>矩形選択</span>
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          aria-label="時間範囲選択"
                          checked={autoScroll.timeRange}
                          onChange={(event) =>
                            updateNavigation({
                              autoScroll: {
                                timeRange: event.currentTarget.checked,
                              },
                            })
                          }
                        />
                        <span>時間範囲選択</span>
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          aria-label="ノートの直接入力"
                          checked={autoScroll.input}
                          onChange={(event) =>
                            updateNavigation({
                              autoScroll: {
                                input: event.currentTarget.checked,
                              },
                            })
                          }
                        />
                        <span>ノートの直接入力</span>
                      </label>
                    </div>
                  </SettingRow>
                  <NumberControl
                    label="端の幅 (px)"
                    value={autoScroll.marginPx}
                    defaultValue={defaultAutoScroll.marginPx}
                    showReset={false}
                    onCommit={(marginPx) =>
                      updateNavigation({ autoScroll: { marginPx } })
                    }
                  />
                  <NumberControl
                    label="最大速度 (px/フレーム)"
                    value={autoScroll.maxSpeedPxPerFrame}
                    defaultValue={defaultAutoScroll.maxSpeedPxPerFrame}
                    showReset={false}
                    onCommit={(maxSpeedPxPerFrame) =>
                      updateNavigation({ autoScroll: { maxSpeedPxPerFrame } })
                    }
                  />
                  <ResetButton
                    label="自動スクロール"
                    text="自動スクロールを既定に戻す"
                    disabled={!autoScrollChanged}
                    onClick={() =>
                      updateNavigation({ autoScroll: defaultAutoScroll })
                    }
                  />
                </div>
              </section>
              <section className="mouse-settings-section">
                <h3>再生の追従</h3>
                <div className="mouse-settings-rows">
                  <SelectControl
                    label="操作で一時停止した追従の再開"
                    value={navigation.followResume}
                    options={FOLLOW_RESUME}
                    onChange={(followResume) =>
                      updateNavigation({ followResume })
                    }
                  />
                </div>
              </section>
            </div>
          )}
        </div>
        <footer className="mouse-settings-footer">
          <button
            ref={restoreOpener}
            type="button"
            onClick={() => setRestoreOpen(true)}
          >
            マウス操作をすべて既定に戻す
          </button>
        </footer>
      </dialog>
      <dialog
        ref={restoreDialog}
        className="mouse-settings-restore-dialog"
        aria-labelledby="mouse-settings-restore-title"
        onCancel={(event) => {
          event.preventDefault();
          setRestoreOpen(false);
        }}
        onClick={(event) => {
          if (event.target === restoreDialog.current) event.preventDefault();
        }}
      >
        <h2 id="mouse-settings-restore-title">
          マウス操作をすべて既定に戻しますか？
        </h2>
        <p>カスタム設定は失われます。</p>
        <footer className="mouse-settings-restore-actions">
          <button
            type="button"
            onClick={() => {
              updateMouse(defaultMouse);
              setClickLengthVariants(defaultClickLengths);
              setRestoreOpen(false);
            }}
          >
            すべて既定に戻す
          </button>
          <button
            ref={restoreCancel}
            type="button"
            onClick={() => setRestoreOpen(false)}
          >
            キャンセル
          </button>
        </footer>
      </dialog>
    </>
  );
}
