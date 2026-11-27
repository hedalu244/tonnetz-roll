import { useEffect, useMemo, useRef, useState } from 'react';
import {
  describeTonnetzInterval,
  findTonnetzShapePreset,
  inspectTonnetzShape,
  listRepeatedTonnetzEdges,
  listTonnetzIntervalChoices,
  nextTonnetzExtraEdge,
  TONNETZ_SHAPE_PRESET_IDS,
  arrangeTonnetzAxes,
  fifthChainRange,
  matchesTonnetzArrangement,
  retargetTonnetzAxis,
  sameConfigValue,
  TONNETZ_RING_WIDTH_RATIO_MAX,
} from '../application/config';
import type {
  TonnetzDeformation,
  TonnetzDisplayPreferences,
  TonnetzShape,
  TonnetzShapeIssue,
  TonnetzShapePresetId,
  TonnetzShapePresets,
  LayoutPreferences,
} from '../application/config';
import type { MusicalSpace, PythagoreanMonzo } from '../core/model';
import type { EditorIntent } from '../application/interaction';
import { IntervalField } from './IntervalField';
import { ResetButton } from './SettingControls';
import { SliderNumberField } from './SliderNumberField';
import { useDismissableLayer } from './useDismissableLayer';

const PRESET_NAMES: Readonly<Record<TonnetzShapePresetId, string>> = {
  orthogonal: '直交トネッツ',
  triangular: '正三角形のトネッツ',
  'wicki-hayden': 'Wicki–Hayden',
  'wicki-hayden-vertical': 'Wicki–Hayden（オクターブ垂直）',
  janko: 'Jankó',
};

const ISSUE_MESSAGES: Readonly<Record<TonnetzShapeIssue, string>> = {
  ParallelAxes: '2つの軸の音程が同じ向きです。',
  ZeroEdge: '完全1度は辺にできません。',
  DegenerateShape: '同じ音高のノードが横に重なります。',
  OutOfRange: '値が大きすぎます。',
  TooManyEdges: '追加の辺は12本までです。',
  InvalidShape: '形の値が正しくありません。',
};

type Range = Readonly<{ min: number; max: number; step: number }>;
type ControlRanges = Readonly<{
  axisPosition: Range;
  nodeSize: Range;
  ringWidthRatio: Range;
  labelFontRatio: Range;
  labelMinFontPx: Range;
  stretch: Range;
  shear: Range;
}>;

type Props = Readonly<{
  shape: TonnetzShape;
  tonnetzDisplay: TonnetzDisplayPreferences;
  layoutPreferences: LayoutPreferences;
  deformation: TonnetzDeformation;
  space: MusicalSpace;
  defaultShape: TonnetzShape;
  defaultTonnetzDisplay: TonnetzDisplayPreferences;
  defaultDeformation: TonnetzDeformation;
  presets: TonnetzShapePresets;
  controlRanges: ControlRanges;
  left: number;
  top: number;
  maxWidth: number;
  maxHeight: number;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;

export function TonnetzShapeDialog({
  shape,
  tonnetzDisplay,
  layoutPreferences,
  deformation,
  space,
  defaultShape,
  defaultTonnetzDisplay,
  defaultDeformation,
  presets,
  controlRanges,
  left,
  top,
  maxWidth,
  maxHeight,
  onIntent,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDivElement>(null);
  const presetInput = useRef<HTMLSelectElement>(null);
  const [customMode, setCustomMode] = useState(false);
  const [draft, setDraft] = useState(shape);
  const [shapeIssue, setShapeIssue] = useState<TonnetzShapeIssue | null>(null);
  useDismissableLayer({
    layer: dialog,
    active: true,
    onDismiss: onClose,
  });
  const intervalChoices = useMemo(
    () => listTonnetzIntervalChoices(space),
    [space],
  );
  const orthogonalArrangement = useMemo(
    () => arrangeTonnetzAxes(space, draft, 'orthogonal'),
    [draft, space],
  );
  const triangularArrangement = useMemo(
    () => arrangeTonnetzAxes(space, draft, 'triangular'),
    [draft, space],
  );
  const orthogonalArrangementMatches = useMemo(
    () => matchesTonnetzArrangement(space, draft, 'orthogonal'),
    [draft, space],
  );
  const triangularArrangementMatches = useMemo(
    () => matchesTonnetzArrangement(space, draft, 'triangular'),
    [draft, space],
  );
  const repeatedEdges = useMemo(
    () => new Set(listRepeatedTonnetzEdges(draft)),
    [draft],
  );
  const nextEdge = nextTonnetzExtraEdge(draft);
  const fifthRange = useMemo(() => fifthChainRange(space), [space]);
  const fifthStart = fifthRange.ok
    ? Math.min(
        fifthRange.value.maxStart,
        Math.max(
          fifthRange.value.minStart,
          layoutPreferences.tonnetzFifthsStart,
        ),
      )
    : 0;

  useEffect(() => {
    setDraft(shape);
    setShapeIssue(null);
  }, [shape]);

  useEffect(() => {
    presetInput.current?.focus();
  }, []);

  const matchedPreset = findTonnetzShapePreset(presets, draft) ?? 'custom';
  const selectedPreset = customMode ? 'custom' : matchedPreset;

  function updateShape(next: TonnetzShape) {
    setCustomMode(true);
    setDraft(next);
    const issue = inspectTonnetzShape(space, next, deformation);
    setShapeIssue(issue);
    if (issue === null) {
      onIntent({ type: 'update-tonnetz-shape', patch: next });
    }
  }

  function updateDeformation(patch: Partial<TonnetzDeformation>) {
    onIntent({ type: 'update-tonnetz-deformation', patch });
  }

  function updateDisplay(patch: Partial<TonnetzDisplayPreferences>) {
    onIntent({ type: 'update-tonnetz-display', patch });
  }

  function updateAxis(
    index: 0 | 1,
    patch: Partial<TonnetzShape['axes'][number]>,
  ) {
    const axis = { ...draft.axes[index], ...patch };
    const axes: TonnetzShape['axes'] =
      index === 0 ? [axis, draft.axes[1]] : [draft.axes[0], axis];
    updateShape({ ...draft, axes });
  }

  function updateInterval(index: 0 | 1, interval: PythagoreanMonzo) {
    updateShape(retargetTonnetzAxis(draft, index, interval, shape));
  }

  function updateEdge(index: number, interval: PythagoreanMonzo) {
    updateShape({
      ...draft,
      extraEdges: draft.extraEdges.map((edge, edgeIndex) =>
        edgeIndex === index ? interval : edge,
      ),
    });
  }

  function restoreDeformation() {
    updateDeformation(defaultDeformation);
  }

  function restoreDefaults() {
    setCustomMode(false);
    setDraft(defaultShape);
    setShapeIssue(null);
    onIntent({ type: 'update-tonnetz-shape', patch: defaultShape });
    updateDeformation(defaultDeformation);
  }

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-labelledby="tonnetz-settings-title"
      className="tonnetz-shape-dialog"
      style={{ left, top, maxWidth, maxHeight }}
    >
      <header className="tonnetz-shape-header">
        <h2 id="tonnetz-settings-title">トネッツ図の設定</h2>
        <button type="button" onClick={onClose}>
          閉じる
        </button>
      </header>
      <section className="tonnetz-shape-major-section">
        <h3>変形前の形</h3>
        <span className="tonnetz-shape-item-name tonnetz-shape-indent-1">
          プリセット
        </span>
        <label className="tonnetz-shape-preset">
          <select
            ref={presetInput}
            aria-label="トネッツ図のプリセット"
            value={selectedPreset}
            onChange={(event) => {
              const value = event.currentTarget.value;
              if (value === 'custom') {
                setCustomMode(true);
                return;
              }
              const selected = TONNETZ_SHAPE_PRESET_IDS.find(
                (id) => id === value,
              );
              if (selected !== undefined) {
                const nextShape = presets[selected];
                setCustomMode(false);
                setDraft(nextShape);
                setShapeIssue(null);
                onIntent({
                  type: 'update-tonnetz-shape',
                  patch: nextShape,
                });
              }
            }}
          >
            <option value="custom">カスタム</option>
            {TONNETZ_SHAPE_PRESET_IDS.map((id) => (
              <option key={id} value={id}>
                {PRESET_NAMES[id]}
              </option>
            ))}
          </select>
        </label>
        {selectedPreset === 'custom' && shapeIssue !== null && (
          <p className="tonnetz-shape-issue" role="status">
            反映していません: {ISSUE_MESSAGES[shapeIssue]}
          </p>
        )}
        {selectedPreset === 'custom' && (
          <div className="tonnetz-shape-custom">
            <section className="tonnetz-shape-section">
              <h4>軸</h4>
              <div className="tonnetz-shape-axis-list">
                {draft.axes.map((axis, index) => {
                  const axisIndex = index as 0 | 1;
                  const number = index + 1;
                  return (
                    <div className="tonnetz-shape-axis" key={index}>
                      <span className="tonnetz-shape-item-name tonnetz-shape-indent-2">
                        軸{number}
                      </span>
                      <IntervalField
                        label={`軸${number}`}
                        value={axis.interval}
                        view={describeTonnetzInterval(space, axis.interval)}
                        choices={intervalChoices}
                        onCommit={(interval) =>
                          updateInterval(axisIndex, interval)
                        }
                      />
                      <span className="tonnetz-shape-item-name tonnetz-shape-indent-3">
                        横の位置
                      </span>
                      <SliderNumberField
                        label={`軸${number}の横の位置`}
                        value={axis.horizontalPosition}
                        range={controlRanges.axisPosition}
                        onChange={(horizontalPosition) =>
                          updateAxis(axisIndex, { horizontalPosition })
                        }
                      />
                      <span className="tonnetz-shape-item-name tonnetz-shape-indent-3">
                        辺として描く
                      </span>
                      <div className="tonnetz-shape-component">
                        <input
                          type="checkbox"
                          aria-label={`軸${number}を辺として描く`}
                          checked={axis.drawEdge}
                          onChange={(event) =>
                            updateAxis(axisIndex, {
                              drawEdge: event.currentTarget.checked,
                            })
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="tonnetz-axis-arrangements">
                <button
                  type="button"
                  aria-pressed={orthogonalArrangementMatches}
                  disabled={orthogonalArrangement === null}
                  onClick={() => {
                    if (orthogonalArrangement !== null)
                      updateShape(orthogonalArrangement);
                  }}
                >
                  直交に配置
                </button>
                <button
                  type="button"
                  aria-pressed={triangularArrangementMatches}
                  disabled={triangularArrangement === null}
                  onClick={() => {
                    if (triangularArrangement !== null)
                      updateShape(triangularArrangement);
                  }}
                >
                  正三角形に配置
                </button>
              </div>
            </section>
            <section className="tonnetz-shape-section">
              <h4>追加の辺</h4>
              <div className="tonnetz-shape-edge-list">
                {draft.extraEdges.map((edge, index) => {
                  const number = index + 1;
                  return (
                    <div className="tonnetz-shape-edge-row" key={index}>
                      <span className="tonnetz-shape-item-name tonnetz-shape-indent-2">
                        辺{number}
                      </span>
                      <div className="tonnetz-shape-edge-controls">
                        <IntervalField
                          label={`追加の辺${number}`}
                          value={edge}
                          view={describeTonnetzInterval(space, edge)}
                          choices={intervalChoices}
                          onCommit={(interval) => updateEdge(index, interval)}
                        />
                        <button
                          type="button"
                          aria-label={`追加の辺${number}を削除`}
                          onClick={() =>
                            updateShape({
                              ...draft,
                              extraEdges: draft.extraEdges.filter(
                                (_, edgeIndex) => edgeIndex !== index,
                              ),
                            })
                          }
                        >
                          削除
                        </button>
                        {repeatedEdges.has(index) && (
                          <small className="tonnetz-shape-edge-warning">
                            すでに描かれています
                          </small>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <button
                className="tonnetz-shape-section-button"
                type="button"
                disabled={nextEdge === null}
                onClick={() => {
                  if (nextEdge !== null)
                    updateShape({
                      ...draft,
                      extraEdges: [...draft.extraEdges, nextEdge],
                    });
                }}
              >
                辺を追加
              </button>
            </section>
          </div>
        )}
      </section>
      <section className="tonnetz-shape-major-section tonnetz-deformation-section">
        <h3>変形</h3>
        <span className="tonnetz-shape-item-name tonnetz-shape-indent-1">
          左右反転
        </span>
        <div className="tonnetz-shape-component">
          <input
            type="checkbox"
            aria-label="左右反転"
            checked={deformation.mirrored}
            onChange={(event) =>
              updateDeformation({ mirrored: event.currentTarget.checked })
            }
          />
        </div>
        <span className="tonnetz-shape-item-name tonnetz-shape-indent-1">
          横の伸縮
        </span>
        <SliderNumberField
          label="横の伸縮"
          value={deformation.stretch}
          range={controlRanges.stretch}
          scale="log2"
          min={Number.MIN_VALUE}
          onChange={(stretch) => updateDeformation({ stretch })}
        />
        <span className="tonnetz-shape-item-name tonnetz-shape-indent-1">
          シアー
        </span>
        <SliderNumberField
          label="シアー"
          value={deformation.shear}
          range={controlRanges.shear}
          onChange={(shear) => updateDeformation({ shear })}
        />
        <ResetButton
          label="変形"
          text="変形を既定に戻す"
          disabled={sameConfigValue(deformation, defaultDeformation)}
          onClick={restoreDeformation}
          className="tonnetz-shape-section-button"
        />
      </section>
      <ResetButton
        label="形と変形"
        disabled={
          sameConfigValue(draft, defaultShape) &&
          sameConfigValue(deformation, defaultDeformation)
        }
        onClick={restoreDefaults}
        className="tonnetz-shape-reset"
      />
      <section className="tonnetz-shape-major-section tonnetz-node-display-section">
        <h3>ノードの表示</h3>
        <span className="tonnetz-shape-item-name tonnetz-shape-indent-1">
          ノードの大きさ
        </span>
        <div className="tonnetz-node-display-control">
          <SliderNumberField
            label="ノードの大きさ"
            value={tonnetzDisplay.nodeSize}
            range={controlRanges.nodeSize}
            min={Number.MIN_VALUE}
            onChange={(nodeSize) => updateDisplay({ nodeSize })}
          />
          <small>最も近いノードの間隔に対する直径</small>
        </div>
        <span className="tonnetz-shape-item-name tonnetz-shape-indent-1">
          サブ発光を表示
        </span>
        <div className="tonnetz-shape-component">
          <input
            type="checkbox"
            aria-label="サブ発光を表示"
            checked={tonnetzDisplay.pitchClassGlow}
            onChange={(event) =>
              updateDisplay({ pitchClassGlow: event.currentTarget.checked })
            }
          />
        </div>
        <small className="tonnetz-sub-glow-help">
          オクターブ違いを含む同じピッチクラスにリングを表示
        </small>
        <span className="tonnetz-shape-item-name tonnetz-shape-indent-1">
          リングの太さ
        </span>
        <div className="tonnetz-node-display-control">
          <SliderNumberField
            label="リングの太さ"
            value={tonnetzDisplay.ringWidthRatio}
            range={controlRanges.ringWidthRatio}
            min={Number.MIN_VALUE}
            max={TONNETZ_RING_WIDTH_RATIO_MAX}
            onChange={(ringWidthRatio) => updateDisplay({ ringWidthRatio })}
          />
          <small>ノードの半径に対する比</small>
        </div>
        <span className="tonnetz-shape-item-name tonnetz-shape-indent-1">
          文字サイズ
        </span>
        <div className="tonnetz-node-display-control">
          <SliderNumberField
            label="文字サイズ"
            value={tonnetzDisplay.labelFontRatio}
            range={controlRanges.labelFontRatio}
            min={Number.MIN_VALUE}
            onChange={(labelFontRatio) => updateDisplay({ labelFontRatio })}
          />
          <small>ノードの半径に対する比</small>
        </div>
        <span className="tonnetz-shape-item-name tonnetz-shape-indent-1">
          文字の最小サイズ
        </span>
        <div className="tonnetz-node-display-control">
          <SliderNumberField
            label="文字の最小サイズ"
            value={tonnetzDisplay.labelMinFontPx}
            range={controlRanges.labelMinFontPx}
            min={0}
            onChange={(labelMinFontPx) => updateDisplay({ labelMinFontPx })}
          />
          <small>これより小さい文字を非表示（px）</small>
        </div>
        <ResetButton
          label="ノードの表示"
          disabled={sameConfigValue(tonnetzDisplay, defaultTonnetzDisplay)}
          onClick={() => updateDisplay(defaultTonnetzDisplay)}
          className="tonnetz-shape-section-button"
        />
      </section>
      <section className="tonnetz-shape-major-section tonnetz-spelling-settings">
        <h3>音名</h3>
        <label className="tonnetz-spelling-checkbox">
          <input
            type="checkbox"
            checked={layoutPreferences.tonnetzSpelledLabels}
            onChange={(event) =>
              onIntent({
                type: 'update-layout',
                patch: {
                  tonnetzSpelledLabels: event.currentTarget.checked,
                },
              })
            }
          />
          <span>トネッツ図の上で異名同音を区別</span>
        </label>
        {!layoutPreferences.tonnetzSpelledLabels && (
          <div className="tonnetz-spelling-slider">
            <input
              type="range"
              aria-label="異名同音の綴り"
              min={fifthRange.ok ? fifthRange.value.minStart : 0}
              max={fifthRange.ok ? fifthRange.value.maxStart : 0}
              step={1}
              value={fifthStart}
              disabled={!fifthRange.ok}
              onChange={(event) =>
                onIntent({
                  type: 'update-layout',
                  patch: {
                    tonnetzFifthsStart: Number(event.currentTarget.value),
                  },
                })
              }
            />
            <div className="tonnetz-spelling-slider-labels" aria-hidden="true">
              <span>♭を優先</span>
              <span>♯を優先</span>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
