import { useEffect, useRef, useState } from 'react';
import {
  describeTonnetzShape,
  sameConfigValue,
  TONNETZ_SHAPE_MAX_EDGES,
} from '../application/config';
import type {
  TonnetzDeformation,
  TonnetzShape,
  TonnetzShapePresetId,
  TonnetzShapePresets,
} from '../application/config';
import type { MusicalSpace, PythagoreanMonzo } from '../core/model';
import type { EditorIntent } from '../application/interaction';
import { NumericField } from './NumericField';
import { MonzoRatioField } from './MonzoRatioField';
import type { MonzoRatioFieldHandle } from './MonzoRatioField';

const PRESET_OPTIONS: readonly Readonly<{
  id: TonnetzShapePresetId;
  name: string;
}>[] = [
  { id: 'orthogonal', name: '直交トネッツ(綴りどおり)' },
  { id: 'orthogonal-compact', name: '直交トネッツ(12平均律で詰める)' },
  { id: 'triangular', name: '正三角形のトネッツ(綴りどおり)' },
  {
    id: 'triangular-compact',
    name: '正三角形のトネッツ(12平均律で詰める)',
  },
  { id: 'wicki-hayden', name: 'Wicki–Hayden' },
  { id: 'janko', name: 'Jankó' },
];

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

function displayNumber(value: number): string {
  return String(Number(value.toFixed(2)));
}

function displayPosition(horizontalRows: number | null, steps: number | null) {
  const position: string[] = [];
  if (horizontalRows === null) {
    position.push('横 —');
  } else if (horizontalRows > 0) {
    position.push(`右 ${displayNumber(horizontalRows)}`);
  } else if (horizontalRows < 0) {
    position.push(`左 ${displayNumber(Math.abs(horizontalRows))}`);
  }
  if (steps === null) {
    position.push('高さ —');
  } else if (steps > 0) {
    position.push(`上 ${displayNumber(steps)}`);
  } else if (steps < 0) {
    position.push(`下 ${displayNumber(Math.abs(steps))}`);
  }
  return position.length === 0 ? '原点' : position.join('・');
}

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
  const addEdgeInput = useRef<MonzoRatioFieldHandle>(null);
  const [customMode, setCustomMode] = useState(false);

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
    PRESET_OPTIONS.find(({ id }) => sameConfigValue(shape, presets[id]))?.id ??
    'custom';
  const selectedPreset = customMode ? 'custom' : matchedPreset;
  const description = describeTonnetzShape(space, shape);
  const nodeSizeRange = expandedRange(shape.nodeSize, controlRanges.nodeSize);
  const stretchExponent = Math.log2(deformation.stretch);
  const stretchRange = expandedRange(stretchExponent, {
    min: Math.log2(controlRanges.stretch.min),
    max: Math.log2(controlRanges.stretch.max),
    step: controlRanges.stretch.step,
  });
  const shearRange = expandedRange(deformation.shear, controlRanges.shear);

  function updateShape(patch: Partial<TonnetzShape>) {
    setCustomMode(true);
    onIntent({ type: 'update-tonnetz-shape', patch });
  }

  function updateDeformation(patch: Partial<TonnetzDeformation>) {
    onIntent({ type: 'update-tonnetz-deformation', patch });
  }

  function updateAxis(
    index: 0 | 1,
    patch: Partial<TonnetzShape['axes'][number]>,
  ) {
    const axis = { ...shape.axes[index], ...patch };
    const axes: TonnetzShape['axes'] =
      index === 0 ? [axis, shape.axes[1]] : [shape.axes[0], axis];
    updateShape({ axes });
  }

  function updateInterval(index: 0 | 1, interval: PythagoreanMonzo) {
    updateAxis(index, { interval });
  }

  function updateEdge(index: number, interval: PythagoreanMonzo) {
    updateShape({
      edges: shape.edges.map((edge, edgeIndex) =>
        edgeIndex === index ? interval : edge,
      ),
    });
  }

  function restoreDeformation() {
    updateDeformation(defaultDeformation);
  }

  function restoreDefaults() {
    setCustomMode(false);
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
      <label className="tonnetz-shape-preset">
        <span>形</span>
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
              setCustomMode(false);
              onIntent({
                type: 'update-tonnetz-shape',
                patch: presets[selected.id],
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
      {selectedPreset === 'custom' && (
        <div className="tonnetz-shape-custom">
          <p className="tonnetz-shape-help">
            位置は原点のノードからの距離で、1ステップの高さを1とします(変形の前)。
          </p>
          <section className="tonnetz-shape-section">
            <h3>軸</h3>
            {shape.axes.map((axis, index) => {
              const axisIndex = index as 0 | 1;
              const number = index + 1;
              const view = description.axes[index]!;
              const axisRange = expandedRange(
                axis.horizontalLength,
                controlRanges.axisPosition,
              );
              return (
                <div className="tonnetz-shape-axis" key={index}>
                  <MonzoRatioField
                    label={`軸${number}の音程`}
                    displayLabel="音程"
                    value={axis.interval}
                    onCommit={(interval) => updateInterval(axisIndex, interval)}
                  />
                  <div className="tonnetz-shape-position">
                    <span>位置</span>
                    <output>
                      {displayPosition(view.horizontalRows, view.steps)}
                    </output>
                  </div>
                  <div className="tonnetz-shape-axis-controls">
                    <div className="tonnetz-control-row">
                      <span className="tonnetz-control-label">横の位置</span>
                      <input
                        aria-label={`軸${number}の横の位置（スライダー）`}
                        type="range"
                        min={axisRange.min}
                        max={axisRange.max}
                        step={axisRange.step}
                        value={axis.horizontalLength}
                        onChange={(event) =>
                          updateAxis(axisIndex, {
                            horizontalLength: Number(event.currentTarget.value),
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
                  </div>
                </div>
              );
            })}
          </section>
          <section className="tonnetz-shape-section">
            <h3>辺</h3>
            {shape.edges.map((edge, index) => {
              const number = index + 1;
              const view = description.edges[index]!;
              return (
                <div className="tonnetz-shape-edge-row" key={index}>
                  <MonzoRatioField
                    label={`辺${number}の音程`}
                    displayLabel="音程"
                    value={edge}
                    onCommit={(interval) => updateEdge(index, interval)}
                  />
                  <div className="tonnetz-shape-position">
                    <span>位置</span>
                    <output>
                      {displayPosition(view.horizontalRows, view.steps)}
                    </output>
                  </div>
                  <button
                    type="button"
                    aria-label={`辺${number}を削除`}
                    onClick={() =>
                      updateShape({
                        edges: shape.edges.filter(
                          (_, edgeIndex) => edgeIndex !== index,
                        ),
                      })
                    }
                  >
                    削除
                  </button>
                </div>
              );
            })}
            <div className="tonnetz-shape-add-edge">
              <MonzoRatioField
                label="追加する辺の音程"
                displayLabel="音程"
                value={null}
                clearAfterCommit
                commitOnBlur={false}
                keepInvalidDraft
                ref={addEdgeInput}
                onCommit={(interval) => {
                  if (shape.edges.length >= TONNETZ_SHAPE_MAX_EDGES) return;
                  updateShape({ edges: [...shape.edges, interval] });
                }}
              />
              <button
                type="button"
                disabled={shape.edges.length >= TONNETZ_SHAPE_MAX_EDGES}
                onClick={() => addEdgeInput.current?.commit()}
              >
                辺を追加
              </button>
            </div>
          </section>
          <section className="tonnetz-shape-section">
            <div className="tonnetz-control-row">
              <span className="tonnetz-control-label">ノードの大きさ</span>
              <input
                aria-label="ノードの大きさ（スライダー）"
                type="range"
                min={nodeSizeRange.min}
                max={nodeSizeRange.max}
                step={nodeSizeRange.step}
                value={shape.nodeSize}
                onChange={(event) =>
                  updateShape({ nodeSize: Number(event.currentTarget.value) })
                }
              />
              <div className="tonnetz-control-number">
                <NumericField
                  label="ノードの大きさ"
                  displayLabel=""
                  value={shape.nodeSize}
                  min={Number.MIN_VALUE}
                  live
                  onCommit={(nodeSize) => updateShape({ nodeSize })}
                />
              </div>
            </div>
            <small>最も近いノードの間隔に対する直径</small>
          </section>
        </div>
      )}
      <section className="tonnetz-shape-section tonnetz-deformation-section">
        <h3>変形</h3>
        <label className="tonnetz-deformation-mirror">
          <input
            type="checkbox"
            aria-label="左右反転"
            checked={deformation.mirrored}
            onChange={(event) =>
              updateDeformation({ mirrored: event.currentTarget.checked })
            }
          />
          左右反転
        </label>
        <div className="tonnetz-control-row">
          <span className="tonnetz-control-label">横の伸縮</span>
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
        <div className="tonnetz-control-row">
          <span className="tonnetz-control-label">シアー</span>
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
        <button type="button" onClick={restoreDeformation}>
          変形を戻す
        </button>
      </section>
      <button type="button" onClick={restoreDefaults}>
        既定に戻す
      </button>
    </div>
  );
}
