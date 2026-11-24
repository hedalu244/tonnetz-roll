import { memo } from 'react';
import type { CSSProperties } from 'react';
import type { EditorScene } from '../../application/scene';
import { oklchCss } from '../theme';
import { visibleGlowLabel, PitchBands } from './PitchBands';

function tonnetzMetricsStyle(
  metrics: EditorScene['tonnetz']['metrics'],
): CSSProperties {
  return {
    '--tonnetz-edge-width': `${metrics.edgeWidth}px`,
    '--tonnetz-node-border-width': `${metrics.nodeBorderWidth}px`,
    '--tonnetz-ring-width': `${metrics.ringWidth}px`,
    '--tonnetz-label-font-size': `${metrics.labelFontSize}px`,
  } as CSSProperties;
}

type TonnetzRowsProps = Readonly<{
  rows: EditorScene['pitchRows'];
  area: EditorScene['geometry']['contentLayout']['tonnetz'];
}>;

const TonnetzRows = memo(function TonnetzRows({
  rows,
  area,
}: TonnetzRowsProps) {
  return rows.flatMap((row) => [
    <rect
      key={`row-${row.step}`}
      className={`tonnetz-row ${
        row.inScale ? 'piano-row--light' : 'piano-row--dark'
      }`}
      data-step={row.step}
      x={area.x}
      y={row.rect.y}
      width={area.width}
      height={row.height}
      style={{ fill: oklchCss(row.style.fill), fillOpacity: row.style.opacity }}
    />,
  ]);
});

type TonnetzEdgesProps = Readonly<{
  edges: EditorScene['tonnetz']['edges'];
}>;

const TonnetzEdges = memo(function TonnetzEdges({ edges }: TonnetzEdgesProps) {
  return edges.map((edge) => (
    <line
      key={`${edge.kind}:${edge.fromPitch.two},${edge.fromPitch.three}:${edge.toPitch.two},${edge.toPitch.three}`}
      className={`tonnetz-edge tonnetz-edge--${edge.kind}`}
      x1={edge.from.x}
      y1={edge.from.y}
      x2={edge.to.x}
      y2={edge.to.y}
    />
  ));
});

type TonnetzNodeShapeProps = Readonly<{
  node: EditorScene['tonnetz']['nodes'][number];
}>;

const TonnetzNodeShape = memo(function TonnetzNodeShape({
  node,
}: TonnetzNodeShapeProps) {
  return (
    <g
      role="group"
      aria-label={`${node.noteName ?? `音高 ${node.step}`} のノード、2と3の指数 ${node.pitch.two},${node.pitch.three}`}
      className="tonnetz-node"
      data-step={node.step}
      data-in-scale={node.inScale}
      data-pitch={`${node.pitch.two},${node.pitch.three}`}
      data-glow={node.glow?.level}
      data-preview-glow={node.previewGlow === null ? undefined : 'true'}
      data-sub-glow={node.subGlow === null ? undefined : 'true'}
      data-preview-sub-glow={node.previewSubGlow === null ? undefined : 'true'}
    >
      <circle
        className="tonnetz-node-base"
        data-step={node.step}
        cx={node.center.x}
        cy={node.center.y}
        r={node.radius}
        style={{
          fill: oklchCss(node.style.fill),
          fillOpacity: node.style.opacity,
        }}
      />
      {node.glow !== null && (
        <circle
          className="tonnetz-node-active-glow"
          cx={node.center.x}
          cy={node.center.y}
          r={node.radius}
          style={{
            fill: oklchCss(node.glow.style.fill),
            fillOpacity: node.glow.style.opacity,
          }}
        />
      )}
      {node.previewGlow !== null && (
        <circle
          className="tonnetz-node-preview-glow"
          cx={node.center.x}
          cy={node.center.y}
          r={node.radius}
          style={{
            fill: oklchCss(node.previewGlow.style.fill),
            fillOpacity: node.previewGlow.style.opacity,
          }}
        />
      )}
      {node.subGlow !== null && (
        <circle
          className="tonnetz-node-sub-glow-outline"
          cx={node.center.x}
          cy={node.center.y}
          r={node.emphasisRadii.ringRadius}
          style={{
            stroke: oklchCss(node.subGlow.style.fill),
            strokeOpacity: node.subGlow.style.opacity,
          }}
        />
      )}
      {node.previewSubGlow !== null && (
        <circle
          className="tonnetz-node-preview-sub-glow-outline"
          cx={node.center.x}
          cy={node.center.y}
          r={node.emphasisRadii.ringRadius}
          style={{
            stroke: oklchCss(node.previewSubGlow.style.fill),
            strokeOpacity: node.previewSubGlow.style.opacity,
          }}
        />
      )}
      {node.label !== null && (
        <text
          className="tonnetz-node-label"
          x={node.center.x}
          y={node.center.y}
          style={{
            fill: oklchCss(
              visibleGlowLabel(node.glow) ??
                visibleGlowLabel(node.previewGlow) ??
                node.style.label,
            ),
          }}
        >
          {node.label}
        </text>
      )}
    </g>
  );
});

type TonnetzProps = Readonly<{
  data: EditorScene['tonnetz'];
  pitchRows: EditorScene['pitchRows'];
  pitchBands: EditorScene['pitchBands'];
  area: EditorScene['geometry']['contentLayout']['tonnetz'];
}>;

export const TonnetzRegion = memo(function TonnetzRegion({
  data,
  pitchRows,
  pitchBands,
  area,
}: TonnetzProps) {
  return (
    <g
      className="tonnetz-region"
      data-testid="tonnetz-area"
      style={tonnetzMetricsStyle(data.metrics)}
    >
      <TonnetzRows rows={pitchRows} area={area} />
      <PitchBands bands={pitchBands} area={area} name="tonnetz" />
      <TonnetzEdges edges={data.edges} />
      {data.nodes.map((node) => (
        <TonnetzNodeShape
          key={`${node.pitch.two},${node.pitch.three}`}
          node={node}
        />
      ))}
    </g>
  );
});
