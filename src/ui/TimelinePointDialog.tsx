import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { JSX } from 'react';
import type {
  AppSnapshot,
  EditorIntent,
  TimelineEditorSnapshot,
} from '../application/interaction';
import type { TimelineLane } from '../application/editor';
import type { RulerEditorTarget } from '../application/scene';
import { TimelinePointFields } from './TimelinePointFields';

const LANE_LABELS: Readonly<Record<TimelineLane, string>> = Object.freeze({
  tempo: 'テンポ',
  meter: '拍子',
  scale: '調',
});

type TimelinePointDialogProps = Readonly<{
  timelineEditor: TimelineEditorSnapshot;
  editorTarget: RulerEditorTarget;
  snapshot: AppSnapshot;
  meterDenominators: readonly number[];
  onIntent: (intent: EditorIntent) => void;
}>;

export function TimelinePointDialog(
  props: TimelinePointDialogProps,
): JSX.Element {
  return props.timelineEditor.mode === 'edit' ? (
    <TimelinePointEditDialog {...props} />
  ) : (
    <TimelinePointAddDialog {...props} />
  );
}

function TimelinePointEditDialog({
  timelineEditor,
  editorTarget,
  snapshot,
  meterDenominators,
  onIntent,
}: TimelinePointDialogProps): JSX.Element {
  const { at, value } = timelineEditor;
  const lane = value.lane;
  const dialog = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(editorTarget.x);
  const { layout } = snapshot.scene.geometry;
  const title = `${LANE_LABELS[lane]}の変化点（${editorTarget.label}）`;

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    const ruler = layout.ruler;
    const maximumLeft = ruler.x + ruler.width - element.offsetWidth;
    setLeft(
      ruler.width < element.offsetWidth
        ? ruler.x
        : Math.max(ruler.x, Math.min(editorTarget.x, maximumLeft)),
    );
  }, [editorTarget.label, editorTarget.x, layout.ruler]);

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (!dialog.current?.contains(event.target as Node))
        onIntent({ type: 'close-timeline-editor' });
    };
    document.addEventListener('pointerdown', closeOutside, true);
    return () =>
      document.removeEventListener('pointerdown', closeOutside, true);
  }, [onIntent]);

  useEffect(() => {
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onIntent({ type: 'close-timeline-editor' });
    };
    document.addEventListener('keydown', closeOnEscape, true);
    return () => document.removeEventListener('keydown', closeOnEscape, true);
  }, [onIntent]);

  return (
    <div
      ref={dialog}
      className="timeline-point-dialog"
      role="dialog"
      aria-label={title}
      aria-labelledby="timeline-point-dialog-title"
      style={{
        left,
        top: layout.rulerRows[lane].y + layout.rulerRows[lane].height + 2,
      }}
    >
      <h2 id="timeline-point-dialog-title">{title}</h2>
      <TimelinePointFields
        mode="edit"
        at={at}
        value={value}
        meterDenominators={meterDenominators}
        onIntent={onIntent}
        onClose={() => onIntent({ type: 'close-timeline-editor' })}
      >
        <div className="timeline-point-dialog-actions">
          <button
            type="button"
            onClick={() => {
              onIntent({ type: 'delete-timeline-point', lane, at });
              onIntent({ type: 'close-timeline-editor' });
            }}
          >
            削除
          </button>
        </div>
      </TimelinePointFields>
    </div>
  );
}

function TimelinePointAddDialog({
  timelineEditor,
  editorTarget,
  meterDenominators,
  onIntent,
}: TimelinePointDialogProps): JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const { at, value } = timelineEditor;
  const lane = value.lane;
  const title = `${LANE_LABELS[lane]}の変化点を追加`;

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    element.showModal();
    element
      .querySelector<HTMLElement>(
        '.timeline-point-fields input, .timeline-point-fields select',
      )
      ?.focus();
    return () => {
      if (element.open) element.close();
    };
  }, []);

  function close(): void {
    onIntent({ type: 'close-timeline-editor' });
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="timeline-point-add-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <h2 id="timeline-point-add-title">{title}</h2>
      <p>位置 {editorTarget.label}</p>
      <TimelinePointFields
        mode="add"
        at={at}
        value={value}
        meterDenominators={meterDenominators}
        onIntent={onIntent}
        onClose={close}
      >
        <div className="dialog-actions">
          <button type="submit">追加</button>
          <button type="button" onClick={close}>
            キャンセル
          </button>
        </div>
      </TimelinePointFields>
    </dialog>
  );
}
