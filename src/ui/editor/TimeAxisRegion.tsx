import { memo } from 'react';
import type { EditorScene } from '../../application/scene';

type TimeAxisProps = Readonly<{
  data: EditorScene['ruler'];
  area: EditorScene['geometry']['layout']['ruler'];
}>;

export const TimeAxisRegion = memo(function TimeAxisRegion({
  data,
  area,
}: TimeAxisProps) {
  return (
    <g className="time-axis-region" data-testid="time-axis-area">
      <rect
        className="time-axis-background"
        x={area.x}
        y={area.y}
        width={area.width}
        height={area.height}
      />
      {data.loop !== null && (
        <rect
          className={`time-axis-loop ${data.loop.enabled ? 'time-axis-loop--enabled' : ''}`}
          data-testid="loop-range"
          data-enabled={data.loop.enabled}
          x={data.loop.x}
          y={area.y}
          width={data.loop.width}
          height={area.height}
          pointerEvents="none"
        />
      )}
      <g transform={`translate(0 ${area.y})`}>
        {data.bars.map((bar) => (
          <g key={`bar-${bar.tick}`}>
            <line
              className="time-axis-bar"
              x1={bar.x}
              x2={bar.x}
              y1={0}
              y2={area.height}
            />
            {bar.label !== null && (
              <text className="time-axis-label" x={bar.x} y={area.height - 12}>
                {bar.label}
              </text>
            )}
          </g>
        ))}
        {data.marks.map((mark) => (
          <text
            key={`${mark.kind}-${mark.tick}`}
            className="time-axis-mark"
            data-testid="time-axis-mark"
            data-kind={mark.kind}
            data-tick={mark.tick}
            x={mark.labelRect.x + mark.labelRect.width / 2}
            y={10}
            textAnchor="middle"
            pointerEvents="none"
          >
            {mark.label}
          </text>
        ))}
      </g>
    </g>
  );
});
