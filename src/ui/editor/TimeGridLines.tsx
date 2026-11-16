import { memo } from 'react';
import type { Rect } from '../../core/geometry';
import type { EditorScene } from '../../application/scene';

type TimeGridLinesProps = Readonly<{
  lines: EditorScene['roll']['gridLines'];
  area: Rect;
  name: 'roll' | 'velocity';
}>;

export const TimeGridLines = memo(function TimeGridLines({
  lines,
  area,
  name,
}: TimeGridLinesProps) {
  return (
    <g transform={`translate(0 ${area.y})`}>
      {lines.map((line) => (
        <line
          key={`${line.kind}-${line.tick}`}
          className={`${name}-grid-line ${name}-grid-line--${line.kind}`}
          x1={line.x}
          x2={line.x}
          y1={0}
          y2={area.height}
        />
      ))}
    </g>
  );
});
