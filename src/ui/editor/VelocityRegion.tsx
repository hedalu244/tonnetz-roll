import { memo } from 'react';
import type { CSSProperties } from 'react';
import type { EditorScene } from '../../application/scene';
import { oklchCss } from '../theme';

type VelocityProps = Readonly<{
  data: NonNullable<EditorScene['velocity']>;
}>;

export const VelocityRegion = memo(function VelocityRegion({
  data,
}: VelocityProps) {
  return (
    <g className="velocity-lane" data-testid="velocity-lane-area">
      <rect className="velocity-lane-background" {...data.area} />
      {data.stems.map((stem) => (
        <g
          key={stem.id}
          className={`velocity-stem ${stem.selected ? 'velocity-stem--selected' : ''}`}
          data-testid="velocity-stem"
          data-note-id={stem.id}
          data-selected={stem.selected}
          data-editable={stem.editable}
          data-velocity={stem.velocity}
          style={
            {
              '--note-color': oklchCss(stem.style.fill),
              opacity: stem.style.opacity,
            } as CSSProperties
          }
        >
          <g className={stem.editable ? '' : 'velocity-stem--locked'}>
            <line
              className="velocity-stem-line"
              x1={stem.x}
              x2={stem.x}
              y1={stem.y}
              y2={data.area.y + data.area.height}
            />
            <circle
              className="velocity-stem-cap"
              cx={stem.x}
              cy={stem.y}
              r={3}
            />
            {stem.previewLabelPosition !== null && (
              <text
                className="velocity-stem-label"
                x={stem.previewLabelPosition.x}
                y={stem.previewLabelPosition.y}
                aria-label={`ベロシティ ${stem.velocity}`}
              >
                {stem.velocity}
              </text>
            )}
          </g>
        </g>
      ))}
    </g>
  );
});
