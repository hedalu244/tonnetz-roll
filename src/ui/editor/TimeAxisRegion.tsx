import { memo } from 'react';
import type { Rect } from '../../core/geometry';
import { RULER_ROWS, TIMELINE_LANES } from '../../application/editor';
import type { TimelineLane } from '../../application/editor';
import type { EditorScene } from '../../application/scene';

type RulerLabelProps = Readonly<{
  rect: Rect;
  className: string;
  testId: 'time-axis-mark' | 'time-axis-carried';
  lane: TimelineLane;
  tick: number | null;
  label: string;
  fontSize: number;
  paddingPx: number;
  selected: boolean;
}>;

function RulerLabel({
  rect,
  className,
  testId,
  lane,
  tick,
  label,
  fontSize,
  paddingPx,
  selected,
}: RulerLabelProps) {
  return (
    <svg
      x={rect.x}
      y={rect.y}
      width={rect.width}
      height={rect.height}
      viewBox={`0 0 ${rect.width} ${rect.height}`}
      overflow="hidden"
      pointerEvents="none"
    >
      {selected && (
        <rect
          className="time-axis-mark-selection"
          x={0}
          y={0}
          width={rect.width}
          height={rect.height}
        />
      )}
      <text
        className={className}
        data-testid={testId}
        data-kind={lane}
        data-tick={tick ?? undefined}
        x={paddingPx}
        y={rect.height / 2}
        fontSize={fontSize}
        dominantBaseline="central"
      >
        {label}
      </text>
    </svg>
  );
}

type TimeAxisProps = Readonly<{
  data: EditorScene['ruler'];
  area: EditorScene['geometry']['contentLayout']['ruler'];
  rows: EditorScene['geometry']['contentLayout']['rulerRows'];
}>;

export const TimeAxisRegion = memo(function TimeAxisRegion({
  data,
  area,
  rows,
}: TimeAxisProps) {
  const visibleRows = RULER_ROWS.filter((row) => rows[row].height > 0);
  return (
    <>
      {visibleRows.map((row) => (
        <rect
          key={`background-${row}`}
          className="time-axis-background"
          data-row={row}
          x={rows[row].x}
          y={rows[row].y}
          width={rows[row].width}
          height={rows[row].height}
        />
      ))}
      {data.loop !== null && (
        <g
          className={`time-axis-loop-group ${data.loop.enabled ? 'time-axis-loop-group--enabled' : ''}`}
        >
          <rect
            className="time-axis-loop"
            data-testid="loop-range"
            data-enabled={data.loop.enabled}
            x={data.loop.x}
            y={rows.bars.y}
            width={data.loop.width}
            height={rows.bars.height}
            pointerEvents="none"
          />
          <line
            className="time-axis-loop-edge"
            data-testid="loop-range-start"
            x1={data.loop.x}
            x2={data.loop.x}
            y1={rows.bars.y}
            y2={rows.bars.y + rows.bars.height}
          />
          <line
            className="time-axis-loop-edge"
            data-testid="loop-range-end"
            x1={data.loop.x + data.loop.width}
            x2={data.loop.x + data.loop.width}
            y1={rows.bars.y}
            y2={rows.bars.y + rows.bars.height}
          />
        </g>
      )}
      {visibleRows.map((row) => (
        <line
          key={`row-boundary-${row}`}
          className="time-axis-row-boundary"
          x1={area.x}
          x2={area.x + area.width}
          y1={rows[row].y}
          y2={rows[row].y}
        />
      ))}
      <line
        className="time-axis-row-boundary"
        x1={area.x}
        x2={area.x + area.width}
        y1={area.y + area.height}
        y2={area.y + area.height}
      />
      {data.bars.map((bar) => (
        <g key={`bar-${bar.tick}`}>
          <line
            className="time-axis-bar"
            x1={bar.x}
            x2={bar.x}
            y1={area.y}
            y2={area.y + area.height}
          />
          {bar.label !== null && (
            <text
              className="time-axis-label"
              x={bar.x}
              y={rows.bars.y + rows.bars.height / 2}
              fontSize={data.labelFontPx}
              dominantBaseline="central"
            >
              {bar.label}
            </text>
          )}
        </g>
      ))}
      {TIMELINE_LANES.map((lane) => (
        <g key={lane}>
          {data.lanes[lane].marks.map((mark) => (
            <g key={`${lane}-${mark.tick}`}>
              <line
                className={`time-axis-mark-line${mark.selected ? ' time-axis-mark-line--selected' : ''}`}
                x1={mark.x}
                x2={mark.x}
                y1={mark.labelRect.y}
                y2={mark.labelRect.y + mark.labelRect.height}
              />
              <RulerLabel
                rect={mark.labelRect}
                className="time-axis-mark"
                testId="time-axis-mark"
                lane={lane}
                tick={mark.tick}
                label={mark.label}
                fontSize={data.labelFontPx}
                paddingPx={data.labelPaddingPx}
                selected={mark.selected}
              />
            </g>
          ))}
          {data.lanes[lane].carried !== null && (
            <RulerLabel
              rect={data.lanes[lane].carried.labelRect}
              className="time-axis-carried"
              testId="time-axis-carried"
              lane={lane}
              tick={data.lanes[lane].carried.tick}
              label={data.lanes[lane].carried.label}
              fontSize={data.labelFontPx}
              paddingPx={data.labelPaddingPx}
              selected={data.lanes[lane].carried.selected}
            />
          )}
        </g>
      ))}
    </>
  );
});

type TimeAxisHeadsProps = Readonly<{
  data: EditorScene['ruler'];
  area: EditorScene['geometry']['layout']['ruler'];
  rows: EditorScene['geometry']['layout']['rulerRows'];
  editHead: EditorScene['editHead'];
  playHeadX: EditorScene['playHeadX'];
}>;

export const TimeAxisHeads = memo(function TimeAxisHeads({
  data,
  area,
  rows,
  editHead,
  playHeadX,
}: TimeAxisHeadsProps) {
  const editorTarget = data.editorTarget;
  return (
    <>
      <g>
        {TIMELINE_LANES.map((lane) =>
          editorTarget !== null &&
          editorTarget.lane === lane &&
          !data.lanes[lane].marks.some(
            ({ tick }) => tick === editorTarget.tick,
          ) &&
          data.lanes[lane].carried?.tick !== editorTarget.tick &&
          editorTarget.x >= area.x &&
          editorTarget.x < area.x + area.width ? (
            <line
              key={lane}
              className="time-axis-pending-line"
              x1={editorTarget.x}
              x2={editorTarget.x}
              y1={rows[lane].y}
              y2={rows[lane].y + rows[lane].height}
            />
          ) : null,
        )}
      </g>
      <line
        className="edit-head-line"
        x1={editHead.x}
        x2={editHead.x}
        y1={area.y}
        y2={area.y + area.height}
      />
      {playHeadX !== null && (
        <line
          className="play-head-line"
          x1={playHeadX}
          x2={playHeadX}
          y1={area.y}
          y2={area.y + area.height}
        />
      )}
      <polygon
        className="edit-head-handle"
        data-testid="edit-head-handle"
        points={`${editHead.x - 5},${rows.bars.y} ${editHead.x + 5},${rows.bars.y} ${editHead.x},${rows.bars.y + 6}`}
      />
    </>
  );
});
