import { useEffect, useMemo, useRef, useState } from 'react';
import {
  describeTonnetzInterval,
  inspectTonnetzShape,
  listRepeatedTonnetzEdges,
  listTonnetzIntervalChoices,
  sameTonnetzEdge,
  sameConfigValue,
  TONNETZ_SHAPE_MAX_EXTRA_EDGES,
  arrangeTonnetzAxes,
  matchesTonnetzArrangement,
  retargetTonnetzAxis,
} from '../application/config';
import type {
  TonnetzDeformation,
  TonnetzShape,
  TonnetzShapeIssue,
  TonnetzShapePresetId,
  TonnetzShapePresets,
} from '../application/config';
import type { MusicalSpace, PythagoreanMonzo } from '../core/model';
import type { EditorIntent } from '../application/interaction';
import { NumericField } from './NumericField';
import { IntervalField } from './IntervalField';

const PRESET_OPTIONS: readonly Readonly<{
  id: TonnetzShapePresetId;
  name: string;
}>[] = [
  { id: 'orthogonal', name: '直交トネッツ' },
  { id: 'triangular', name: '正三角形のトネッツ' },
  { id: 'wicki-hayden', name: 'Wicki–Hayden' },
  { id: 'janko', name: 'Jankó' },
];

const ADD_EDGE_INTERVALS: readonly PythagoreanMonzo[] = [
  { two: -1, three: 1 },
  { two: -6, three: 4 },
  { two: 5, three: -3 },
  { two: -3, three: 2 },
  { two: 8, three: -5 },
  { two: 2, three: -1 },
];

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
  stretch: Range;
  shear: Range;
}>;

type Props = Readonly<{
  shape: TonnetzShape;
  deformation: TonnetzDeformation;
  space: MusicalSpace;
  defaultShape: TonnetzShape;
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

function expandedRange(value: number, range: Range): Range {
  return {
    min: Math.min(range.min, value),
    max: Math.max(range.max, value),
    step: range.step,
  };
}

export function TonnetzShapeDialog({
  shape,
  deformation,
  space,
  defaultShape,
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

  useEffect(() => {
    setDraft(shape);
    setShapeIssue(null);
  }, [shape]);

  useEffect(() => {
    const previousFocus = document.activeElement;
    presetInput.current?.focus();
    function closeOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !dialog.current?.contains(event.target)
      )
        onClose();
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    }
    const element = dialog.current;
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('keydown', closeOnEscape, true);
      if (
        previousFocus instanceof HTMLElement &&
        element?.contains(document.activeElement)
      )
        previousFocus.focus();
    };
  }, [onClose]);

  const matchedPreset =
    PRESET_OPTIONS.find(({ id }) => sameConfigValue(draft, presets[id]))?.id ??
    'custom';
  const selectedPreset = customMode ? 'custom' : matchedPreset;
  const nodeSizeRange = expandedRange(draft.nodeSize, controlRanges.nodeSize);
  const stretchExponent = Math.log2(deformation.stretch);
  const stretchRange = expandedRange(stretchExponent, {
    min: Math.log2(controlRanges.stretch.min),
    max: Math.log2(controlRanges.stretch.max),
    step: controlRanges.stretch.step,
  });
  const shearRange = expandedRange(deformation.shear, controlRanges.shear);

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

  function availableAddedEdges(): readonly PythagoreanMonzo[] {
    if (draft.extraEdges.length >= TONNETZ_SHAPE_MAX_EXTRA_EDGES) return [];
    return ADD_EDGE_INTERVALS.filter(
      (interval) =>
        !draft.axes.some((axis) => sameTonnetzEdge(axis.interval, interval)) &&
        !draft.extraEdges.some((edge) => sameTonnetzEdge(edge, interval)),
    );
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
      aria-labelledby="tonnetz-shape-title"
      className="tonnetz-shape-dialog"
      style={{ left, top, maxWidth, maxHeight }}
    >
      <header className="tonnetz-shape-header">
        <h2 id="tonnetz-shape-title">トネッツ図の形</h2>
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
              const selected = PRESET_OPTIONS.find(({ id }) => id === value);
              if (selected !== undefined) {
                const nextShape = presets[selected.id];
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
            {PRESET_OPTIONS.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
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
                  const axisRange = expandedRange(
                    axis.horizontalLength,
                    controlRanges.axisPosition,
                  );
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
                      <div className="tonnetz-control-row">
                        <input
                          aria-label={`軸${number}の横の位置（スライダー）`}
                          type="range"
                          min={axisRange.min}
                          max={axisRange.max}
                          step={axisRange.step}
                          value={axis.horizontalLength}
                          onChange={(event) =>
                            updateAxis(axisIndex, {
                              horizontalLength: Number(
                                event.currentTarget.value,
                              ),
                            })
                          }
                        />
                        <div className="tonnetz-control-number">
                          <NumericField
                            label={`軸${number}の横の位置`}
                            displayLabel=""
                            value={axis.horizontalLength}
                            live
                            onCommit={(horizontalLength) =>
                              updateAxis(axisIndex, { horizontalLength })
                            }
                          />
                        </div>
                      </div>
                      <span
                        className="tonnetz-shape-empty-item"
                        aria-hidden="true"
                      />
                      <label className="tonnetz-axis-draw-edge">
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
                        辺として描く
                      </label>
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
                disabled={availableAddedEdges().length === 0}
                onClick={() => {
                  const interval = availableAddedEdges()[0];
                  if (interval !== undefined)
                    updateShape({
                      ...draft,
                      extraEdges: [...draft.extraEdges, interval],
                    });
                }}
              >
                辺を追加
              </button>
            </section>
            <section className="tonnetz-shape-section">
              <h4>ノード</h4>
              <span className="tonnetz-shape-item-name tonnetz-shape-indent-2">
                大きさ
              </span>
              <div className="tonnetz-node-size-control">
                <div className="tonnetz-control-row">
                  <input
                    aria-label="ノードの大きさ（スライダー）"
                    type="range"
                    min={nodeSizeRange.min}
                    max={nodeSizeRange.max}
                    step={nodeSizeRange.step}
                    value={draft.nodeSize}
                    onChange={(event) =>
                      updateShape({
                        ...draft,
                        nodeSize: Number(event.currentTarget.value),
                      })
                    }
                  />
                  <div className="tonnetz-control-number">
                    <NumericField
                      label="ノードの大きさ"
                      displayLabel=""
                      value={draft.nodeSize}
                      min={Number.MIN_VALUE}
                      live
                      onCommit={(nodeSize) =>
                        updateShape({ ...draft, nodeSize })
                      }
                    />
                  </div>
                </div>
                <small>最も近いノードの間隔に対する直径</small>
              </div>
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
        <div className="tonnetz-control-row">
          <input
            aria-label="横の伸縮（スライダー）"
            type="range"
            min={stretchRange.min}
            max={stretchRange.max}
            step={stretchRange.step}
            value={stretchExponent}
            onChange={(event) =>
              updateDeformation({
                stretch: 2 ** Number(event.currentTarget.value),
              })
            }
          />
          <div className="tonnetz-control-number">
            <NumericField
              label="横の伸縮"
              displayLabel=""
              value={deformation.stretch}
              min={Number.MIN_VALUE}
              live
              onCommit={(stretch) => updateDeformation({ stretch })}
            />
          </div>
        </div>
        <span className="tonnetz-shape-item-name tonnetz-shape-indent-1">
          シアー
        </span>
        <div className="tonnetz-control-row">
          <input
            aria-label="シアー（スライダー）"
            type="range"
            min={shearRange.min}
            max={shearRange.max}
            step={shearRange.step}
            value={deformation.shear}
            onChange={(event) =>
              updateDeformation({ shear: Number(event.currentTarget.value) })
            }
          />
          <div className="tonnetz-control-number">
            <NumericField
              label="シアー"
              displayLabel=""
              value={deformation.shear}
              live
              onCommit={(shear) => updateDeformation({ shear })}
            />
          </div>
        </div>
        <button
          className="tonnetz-shape-section-button"
          type="button"
          onClick={restoreDeformation}
        >
          変形を戻す
        </button>
      </section>
      <button
        className="tonnetz-shape-reset"
        type="button"
        onClick={restoreDefaults}
      >
        既定に戻す
      </button>
    </div>
  );
}
