import { useEffect, useRef, useState } from 'react';
import {
  describeTonnetzShape,
  sameConfigValue,
  TONNETZ_SHAPE_MAX_EDGES,
} from '../application/config';
import type {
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

type Props = Readonly<{
  shape: TonnetzShape;
  space: MusicalSpace;
  defaultShape: TonnetzShape;
  presets: TonnetzShapePresets;
  nodeScaleRange: Readonly<{ min: number; max: number; step: number }>;
  left: number;
  top: number;
  maxWidth: number;
  maxHeight: number;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;

function flippedLength(length: number): number {
  return length === 0 ? 0 : -length;
}

function displayRows(value: number | null): string {
  return value === null ? '—' : String(Number(value.toFixed(2)));
}

export function TonnetzShapeDialog({
  shape,
  space,
  defaultShape,
  presets,
  nodeScaleRange,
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
  const expandedNodeScaleRange = {
    min: Math.min(nodeScaleRange.min, shape.nodeScale),
    max: Math.max(nodeScaleRange.max, shape.nodeScale),
  };

  function update(patch: Partial<TonnetzShape>) {
    setCustomMode(true);
    onIntent({ type: 'update-tonnetz-shape', patch });
  }

  function updateAxis(
    index: 0 | 1,
    patch: Partial<TonnetzShape['axes'][number]>,
  ) {
    const current = shape.axes[index];
    const axis = { ...current, ...patch };
    const axes: TonnetzShape['axes'] =
      index === 0 ? [axis, shape.axes[1]] : [shape.axes[0], axis];
    update({ axes });
  }

  function updateInterval(index: 0 | 1, interval: PythagoreanMonzo) {
    updateAxis(index, { interval });
  }

  function updateEdge(index: number, interval: PythagoreanMonzo) {
    update({
      edges: shape.edges.map((edge, edgeIndex) =>
        edgeIndex === index ? interval : edge,
      ),
    });
  }

  function flipHorizontally() {
    const [first, second] = shape.axes;
    onIntent({
      type: 'update-tonnetz-shape',
      patch: {
        axes: [
          { ...first, horizontalLength: flippedLength(first.horizontalLength) },
          {
            ...second,
            horizontalLength: flippedLength(second.horizontalLength),
          },
        ],
      },
    });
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
          <section className="tonnetz-shape-section">
            <h3>軸</h3>
            {shape.axes.map((axis, index) => {
              const axisIndex = index as 0 | 1;
              const number = index + 1;
              const view = description.axes[index]!;
              return (
                <div className="tonnetz-shape-axis" key={index}>
                  <MonzoRatioField
                    label={`軸${number}の音程`}
                    displayLabel="音程"
                    value={axis.interval}
                    onCommit={(interval) => updateInterval(axisIndex, interval)}
                  />
                  <div className="tonnetz-shape-value">
                    <span>半音</span>
                    <output>{view.steps ?? '—'}</output>
                  </div>
                  <NumericField
                    label={`軸${number}の横の長さ`}
                    displayLabel="横の長さ"
                    value={axis.horizontalLength}
                    onCommit={(horizontalLength) =>
                      updateAxis(axisIndex, { horizontalLength })
                    }
                  />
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
                  <div className="tonnetz-shape-value">
                    <span>半音</span>
                    <output>{view.steps ?? '—'}</output>
                  </div>
                  <div className="tonnetz-shape-value tonnetz-shape-direction">
                    <span>向き</span>
                    <output>
                      横 {displayRows(view.horizontalRows)} 行・縦{' '}
                      {displayRows(view.steps)} 行
                    </output>
                  </div>
                  <button
                    type="button"
                    aria-label={`辺${number}を削除`}
                    onClick={() =>
                      update({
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
                  update({ edges: [...shape.edges, interval] });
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
          <section className="tonnetz-shape-section tonnetz-shape-node-scale">
            <h3>ノードの大きさ</h3>
            <input
              aria-label="ノードの大きさ（スライダー）"
              type="range"
              min={expandedNodeScaleRange.min}
              max={expandedNodeScaleRange.max}
              step={nodeScaleRange.step}
              value={shape.nodeScale}
              onChange={(event) =>
                update({ nodeScale: Number(event.currentTarget.value) })
              }
            />
            <NumericField
              label="ノードの大きさ"
              displayLabel="数値"
              value={shape.nodeScale}
              onCommit={(nodeScale) => update({ nodeScale })}
            />
          </section>
        </div>
      )}
      <button
        type="button"
        className="tonnetz-shape-mirror"
        onClick={flipHorizontally}
      >
        左右反転
      </button>
      <button
        type="button"
        onClick={() => {
          setCustomMode(false);
          onIntent({
            type: 'update-tonnetz-shape',
            patch: defaultShape,
          });
        }}
      >
        既定に戻す
      </button>
    </div>
  );
}
