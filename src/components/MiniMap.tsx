import React, { useMemo } from 'react';
import {
  CITY_HALF_SIZE,
  CITY_MAP,
  WORLD_SIZE,
  computeRoutes,
  getWorldMapCanvas,
} from '../neon/cityMap.ts';
import type { HudSnapshot } from '../neon/types.ts';

interface MiniMapProps {
  hud: HudSnapshot;
  onOpenFullMap: () => void;
}

export function MiniMap({ hud, onOpenFullMap }: MiniMapProps) {
  const terrainDataUrl = useMemo(() => {
    try {
      return getWorldMapCanvas(512).toDataURL('image/png');
    } catch {
      return '';
    }
  }, []);

  const routeEdgesSet = useMemo(() => {
    const s = new Set<string>();
    if (!hud.waypointNodeId) return s;
    const ids = computeRoutes(hud.playerX, hud.playerZ, hud.waypointNodeId).primary.nodeIds;
    for (let i = 0; i < ids.length - 1; i++) {
      s.add(`${ids[i]}->${ids[i + 1]}`);
      s.add(`${ids[i + 1]}->${ids[i]}`);
    }
    return s;
  }, [hud.playerX, hud.playerZ, hud.waypointNodeId]);

  const span = 1150;
  const viewBox = `${hud.playerX - span * 0.5} ${hud.playerZ - span * 0.5} ${span} ${span}`;
  const headingDeg = (((hud.headingRad * 180) / Math.PI) % 360 + 360) % 360;

  return (
    <button
      type="button"
      onClick={onOpenFullMap}
      aria-label="Open full world map"
      className="pointer-events-auto relative w-32 h-32 md:w-40 md:h-40 rounded-xl overflow-hidden cursor-pointer group shrink-0"
      style={{
        background: '#0e2236',
        border: '1.5px solid rgba(255, 255, 255, 0.22)',
        boxShadow: '0 10px 28px rgba(0, 0, 0, 0.55)',
      }}
    >
      <svg viewBox={viewBox} className="w-full h-full block">
        {terrainDataUrl && (
          <image
            href={terrainDataUrl}
            x={-CITY_HALF_SIZE}
            y={-CITY_HALF_SIZE}
            width={WORLD_SIZE}
            height={WORLD_SIZE}
            preserveAspectRatio="none"
          />
        )}

        {CITY_MAP.edges.map((e) => {
          const isRoute = routeEdgesSet.has(`${e.from}->${e.to}`);
          return (
            <g key={e.id}>
              <line
                x1={e.ax}
                y1={e.az}
                x2={e.bx}
                y2={e.bz}
                stroke={
                  e.tier === 'suspension_bridge'
                    ? '#c44230'
                    : e.tier === 'strip'
                      ? '#e6c57f'
                      : e.tier === 'dirt'
                        ? '#a17f53'
                        : '#252c35'
                }
                strokeWidth={e.tier === 'runway' ? 38 : e.tier === 'highway' ? 24 : 18}
                strokeLinecap="round"
              />
              {isRoute && (
                <line
                  x1={e.ax}
                  y1={e.az}
                  x2={e.bx}
                  y2={e.bz}
                  stroke="#fbbf24"
                  strokeWidth="16"
                  strokeLinecap="round"
                />
              )}
            </g>
          );
        })}

        {hud.trafficDots.map((t, idx) => (
          <circle
            key={idx}
            cx={t.x}
            cy={t.z}
            r="14"
            fill="rgba(226, 232, 240, 0.78)"
            stroke="#090c11"
            strokeWidth="4"
          />
        ))}

        <g transform={`translate(${hud.playerX}, ${hud.playerZ}) rotate(${headingDeg})`}>
          <polygon
            points="0,-42 28,32 0,14 -28,32"
            fill="#ffffff"
            stroke="#090c11"
            strokeWidth="8"
          />
        </g>
      </svg>

      {/* North badge & region label */}
      <span className="absolute top-1.5 right-2 text-[9px] font-bold tracking-widest text-slate-200 drop-shadow">
        N
      </span>
      <span
        className="absolute bottom-1 left-1.5 right-1.5 text-[9px] font-medium text-slate-100 truncate px-1 py-0.5 rounded"
        style={{ background: 'rgba(6, 10, 16, 0.68)' }}
      >
        {hud.regionName}
      </span>
    </button>
  );
}
