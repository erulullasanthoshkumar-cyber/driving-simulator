import React, { useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  LocateFixed,
  Navigation,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CITY_HALF_SIZE,
  CITY_MAP,
  WORLD_SIZE,
  computeRoutes,
  getWorldMapCanvas,
  type LandmarkCategory,
} from '../neon/cityMap.ts';
import type { HudSnapshot } from '../neon/types.ts';

interface CityMapModalProps {
  hud: HudSnapshot;
  onClose: () => void;
  onSetWaypoint: (nodeId: string | null) => void;
  onTeleport: (nodeId: string) => void;
}

const CATEGORY_COLORS: Record<LandmarkCategory, string> = {
  city: '#f8fafc',
  airport: '#7dd3fc',
  bridge: '#f87171',
  landmark: '#fbbf24',
  nature: '#4ade80',
  service: '#c084fc',
};

const CATEGORY_LABELS: Array<{ id: 'all' | LandmarkCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'city', label: 'Cities' },
  { id: 'airport', label: 'Airports' },
  { id: 'bridge', label: 'Bridges' },
  { id: 'landmark', label: 'Landmarks' },
  { id: 'nature', label: 'Nature' },
  { id: 'service', label: 'Towns' },
];

function formatEta(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s.toString().padStart(2, '0')}s`;
}

export function CityMapModal({ hud, onClose, onSetWaypoint, onTeleport }: CityMapModalProps) {
  const [zoom, setZoom] = useState(1); // 1 = full 6km world, up to 4.5x zoomed
  const [center, setCenter] = useState<{ x: number; z: number }>({ x: 0, z: 0 });
  const [filterCat, setFilterCat] = useState<'all' | LandmarkCategory>('all');
  const [useAltRoute, setUseAltRoute] = useState(false);

  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const terrainDataUrl = useMemo(() => {
    try {
      return getWorldMapCanvas(768).toDataURL('image/png');
    } catch {
      return '';
    }
  }, []);

  const routes = useMemo(() => {
    if (!hud.waypointNodeId) return null;
    return computeRoutes(hud.playerX, hud.playerZ, hud.waypointNodeId);
  }, [hud.playerX, hud.playerZ, hud.waypointNodeId]);

  const activeRoute = useAltRoute && routes?.alternate ? routes.alternate : routes?.primary;

  const routeEdgesSet = useMemo(() => {
    const s = new Set<string>();
    const ids = activeRoute?.nodeIds ?? [];
    for (let i = 0; i < ids.length - 1; i++) {
      const a = ids[i];
      const b = ids[i + 1];
      s.add(`${a}->${b}`);
      s.add(`${b}->${a}`);
    }
    return s;
  }, [activeRoute]);

  const altEdgesSet = useMemo(() => {
    const s = new Set<string>();
    const ids = routes?.alternate?.nodeIds ?? [];
    if (!ids.length || useAltRoute) return s;
    for (let i = 0; i < ids.length - 1; i++) {
      const a = ids[i];
      const b = ids[i + 1];
      s.add(`${a}->${b}`);
      s.add(`${b}->${a}`);
    }
    return s;
  }, [routes, useAltRoute]);

  const viewSpan = WORLD_SIZE / zoom;
  const clampedCx = Math.max(-CITY_HALF_SIZE + viewSpan * 0.25, Math.min(CITY_HALF_SIZE - viewSpan * 0.25, center.x));
  const clampedCz = Math.max(-CITY_HALF_SIZE + viewSpan * 0.25, Math.min(CITY_HALF_SIZE - viewSpan * 0.25, center.z));
  const viewBox = `${clampedCx - viewSpan * 0.5} ${clampedCz - viewSpan * 0.5} ${viewSpan} ${viewSpan}`;

  const headingDeg = (((hud.headingRad * 180) / Math.PI) % 360 + 360) % 360;
  const selectedNode = hud.waypointNodeId ? CITY_MAP.nodeById.get(hud.waypointNodeId) : null;

  const visibleLandmarks = useMemo(
    () =>
      filterCat === 'all'
        ? CITY_MAP.landmarks
        : CITY_MAP.landmarks.filter((lm) => lm.category === filterCat),
    [filterCat],
  );

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).getAttribute('data-hit') === 'node') return;
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    const scale = viewSpan / Math.max(1, e.currentTarget.clientWidth);
    setCenter((prev) => ({ x: prev.x - dx * scale, z: prev.z - dy * scale }));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    setZoom((z) => Math.max(1, Math.min(5, z * (e.deltaY > 0 ? 0.85 : 1.18))));
  };

  return (
    <div
      className="absolute inset-0 z-40 flex items-center justify-center p-3 sm:p-5"
      style={{ background: 'rgba(4, 7, 12, 0.84)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl rounded-2xl p-3.5 sm:p-5 flex flex-col gap-3 max-h-[94vh]"
        style={{
          background: 'rgba(11, 14, 20, 0.97)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          boxShadow: '0 28px 68px rgba(0, 0, 0, 0.78)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-slate-400">
              <span>State Atlas · 6 × 6 km</span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-200">{hud.regionName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num text-slate-400">{hud.elevationM} m</span>
            </div>
            <h2 className="font-display italic font-bold text-xl sm:text-2xl text-slate-100 leading-tight mt-0.5">
              {hud.currentStreet}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(5, z * 1.35))}
              aria-label="Zoom in"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-200 bg-white/8 hover:bg-white/15 cursor-pointer"
              style={{ border: '1px solid rgba(255,255,255,0.12)' }}
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, z / 1.35))}
              aria-label="Zoom out"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-200 bg-white/8 hover:bg-white/15 cursor-pointer"
              style={{ border: '1px solid rgba(255,255,255,0.12)' }}
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCenter({ x: hud.playerX, z: hud.playerZ });
                setZoom(2.6);
              }}
              className="h-8 px-2.5 rounded-lg flex items-center gap-1 text-xs font-medium text-slate-200 bg-white/8 hover:bg-white/15 cursor-pointer"
              style={{ border: '1px solid rgba(255,255,255,0.12)' }}
            >
              <LocateFixed className="w-3.5 h-3.5" />
              Me
            </button>
            <button
              type="button"
              onClick={() => {
                setCenter({ x: 0, z: 0 });
                setZoom(1);
              }}
              className="h-8 px-2.5 rounded-lg flex items-center gap-1 text-xs font-medium text-slate-200 bg-white/8 hover:bg-white/15 cursor-pointer"
              style={{ border: '1px solid rgba(255,255,255,0.12)' }}
            >
              <Crosshair className="w-3.5 h-3.5" />
              Full
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close map"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-200 bg-white/8 hover:bg-white/15 cursor-pointer"
              style={{ border: '1px solid rgba(255,255,255,0.12)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Landmark Filter Bar */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {CATEGORY_LABELS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFilterCat(cat.id)}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                filterCat === cat.id
                  ? 'bg-slate-100 text-slate-950'
                  : 'bg-white/6 text-slate-300 hover:bg-white/12'
              }`}
            >
              {cat.id !== 'all' && (
                <span
                  className="inline-block w-2 h-2 rounded-full"
                  style={{ background: CATEGORY_COLORS[cat.id] }}
                />
              )}
              {cat.label}
            </button>
          ))}
        </div>

        {/* Topographic World Map SVG */}
        <div
          className="relative w-full aspect-square max-h-[58vh] rounded-xl overflow-hidden cursor-grab active:cursor-grabbing"
          style={{
            background: '#10263d',
            border: '1px solid rgba(255,255,255,0.12)',
          }}
        >
          <svg
            viewBox={viewBox}
            className="w-full h-full block select-none"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            onWheel={handleWheel}
            role="img"
            aria-label="Interactive open-world topographic map"
          >
            {/* Pre-rendered 6km x 6km hillshaded terrain & coastline */}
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

            {/* Roads & Bridges */}
            {CITY_MAP.edges.map((e) => {
              const isPrimary = routeEdgesSet.has(`${e.from}->${e.to}`);
              const isAlt = altEdgesSet.has(`${e.from}->${e.to}`);
              const baseStroke =
                e.tier === 'suspension_bridge'
                  ? '#b83828'
                  : e.tier === 'bridge'
                    ? '#94a3b8'
                    : e.tier === 'runway'
                      ? '#1f242c'
                      : e.tier === 'dirt'
                        ? '#a17f53'
                        : e.tier === 'strip'
                          ? '#e6c57f'
                          : '#262b33';
              const w =
                e.tier === 'runway'
                  ? 44
                  : e.tier === 'strip'
                    ? 36
                    : e.tier === 'highway' || e.tier === 'suspension_bridge'
                      ? 28
                      : 20;
              return (
                <g key={e.id}>
                  <line
                    x1={e.ax}
                    y1={e.az}
                    x2={e.bx}
                    y2={e.bz}
                    stroke={baseStroke}
                    strokeWidth={w}
                    strokeLinecap="round"
                  />
                  {isAlt && (
                    <line
                      x1={e.ax}
                      y1={e.az}
                      x2={e.bx}
                      y2={e.bz}
                      stroke="rgba(56, 189, 248, 0.72)"
                      strokeWidth="12"
                      strokeDasharray="24 18"
                      strokeLinecap="round"
                    />
                  )}
                  {isPrimary && (
                    <line
                      x1={e.ax}
                      y1={e.az}
                      x2={e.bx}
                      y2={e.bz}
                      stroke="#fbbf24"
                      strokeWidth="18"
                      strokeLinecap="round"
                    />
                  )}
                </g>
              );
            })}

            {/* Major Region Labels */}
            {CITY_MAP.districts.map((d) => {
              const show = d.size === 'major' || zoom >= 1.7;
              if (!show) return null;
              return (
                <text
                  key={d.name}
                  x={d.x}
                  y={d.z}
                  fill="rgba(255,255,255,0.82)"
                  stroke="rgba(6,10,16,0.75)"
                  strokeWidth={d.size === 'major' ? 14 : 8}
                  paintOrder="stroke"
                  fontSize={d.size === 'major' ? Math.max(66, 118 / Math.sqrt(zoom)) : 54 / Math.sqrt(zoom)}
                  fontWeight="800"
                  textAnchor="middle"
                  letterSpacing="8"
                  style={{ pointerEvents: 'none' }}
                >
                  {d.name}
                </text>
              );
            })}

            {/* Nearby Traffic */}
            {hud.trafficDots.map((t, idx) => (
              <circle
                key={idx}
                cx={t.x}
                cy={t.z}
                r={18 / Math.sqrt(zoom)}
                fill="rgba(226, 232, 240, 0.72)"
                stroke="#0b0e14"
                strokeWidth="4"
                style={{ pointerEvents: 'none' }}
              />
            ))}

            {/* Clickable Intersections (small dots) */}
            {zoom >= 1.6 &&
              CITY_MAP.nodes.map((node) => {
                const isSel = node.id === hud.waypointNodeId;
                return (
                  <g
                    key={node.id}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSetWaypoint(isSel ? null : node.id);
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <circle data-hit="node" cx={node.x} cy={node.z} r={45} fill="transparent" />
                    <circle
                      data-hit="node"
                      cx={node.x}
                      cy={node.z}
                      r={isSel ? 28 : 14}
                      fill={isSel ? '#fbbf24' : '#334155'}
                      stroke="#f8fafc"
                      strokeWidth="3"
                    />
                  </g>
                );
              })}

            {/* Landmark Blips */}
            {visibleLandmarks.map((lm) => {
              const isSel = lm.nodeId === hud.waypointNodeId;
              const col = CATEGORY_COLORS[lm.category];
              const r = (isSel ? 54 : 38) / Math.sqrt(zoom);
              return (
                <g
                  key={lm.id}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onSetWaypoint(isSel ? null : lm.nodeId);
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <circle data-hit="node" cx={lm.x} cy={lm.z} r={Math.max(70, r * 1.6)} fill="transparent" />
                  <circle
                    data-hit="node"
                    cx={lm.x}
                    cy={lm.z}
                    r={r}
                    fill={col}
                    stroke="#0b0e14"
                    strokeWidth={10 / Math.sqrt(zoom)}
                  />
                  {(zoom >= 1.45 || isSel) && (
                    <text
                      x={lm.x}
                      y={lm.z - r - 18 / Math.sqrt(zoom)}
                      fill={isSel ? '#fde68a' : '#f1f5f9'}
                      stroke="rgba(6,10,16,0.85)"
                      strokeWidth={10 / Math.sqrt(zoom)}
                      paintOrder="stroke"
                      fontSize={52 / Math.sqrt(zoom)}
                      fontWeight="700"
                      textAnchor="middle"
                      style={{ pointerEvents: 'none' }}
                    >
                      {lm.label}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Live Player Position Arrow */}
            <g transform={`translate(${hud.playerX}, ${hud.playerZ}) rotate(${headingDeg})`}>
              <circle
                cx="0"
                cy="0"
                r={95 / Math.sqrt(zoom)}
                fill="rgba(255,255,255,0.2)"
                stroke="#ffffff"
                strokeWidth={10 / Math.sqrt(zoom)}
              />
              <polygon
                points={`0,${-62 / Math.sqrt(zoom)} ${42 / Math.sqrt(zoom)},${46 / Math.sqrt(zoom)} 0,${22 / Math.sqrt(zoom)} ${-42 / Math.sqrt(zoom)},${46 / Math.sqrt(zoom)}`}
                fill="#ffffff"
                stroke="#090c11"
                strokeWidth={10 / Math.sqrt(zoom)}
              />
            </g>
          </svg>
        </div>

        {/* Footer: Route Options, Distance, ETA & Instant Teleport */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3 text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-1 rounded-sm bg-[#fbbf24]" />
              Primary Route
            </span>
            {routes?.alternate && (
              <button
                type="button"
                onClick={() => setUseAltRoute((v) => !v)}
                className={`px-2 py-0.5 rounded flex items-center gap-1.5 cursor-pointer ${
                  useAltRoute ? 'bg-sky-400/25 text-sky-200' : 'bg-white/8 text-slate-300 hover:bg-white/15'
                }`}
              >
                <span className="inline-block w-3 h-0.5 bg-sky-400" />
                {useAltRoute ? 'Using Alt Route' : 'Try Alt Route'}
                <span className="font-mono-num text-[10px] opacity-80">
                  ({(routes.alternate.distM / 1000).toFixed(1)} km)
                </span>
              </button>
            )}
          </div>

          {selectedNode ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-100 font-semibold">{selectedNode.label}</span>
              {activeRoute && (
                <span className="font-mono-num text-amber-300">
                  {(activeRoute.distM / 1000).toFixed(2)} km · ETA {formatEta(activeRoute.etaSec)}
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  onTeleport(selectedNode.id);
                  onClose();
                }}
                className="px-3 py-1.5 rounded-lg flex items-center gap-1.5 font-semibold bg-slate-100 text-slate-950 hover:bg-white cursor-pointer"
              >
                <Navigation className="w-3 h-3" />
                Go here
              </button>
              <button
                type="button"
                onClick={() => {
                  onSetWaypoint(null);
                  setUseAltRoute(false);
                }}
                className="px-2.5 py-1.5 rounded-lg text-slate-300 bg-white/10 hover:bg-white/15 cursor-pointer"
              >
                Clear
              </button>
            </div>
          ) : (
            <span className="text-slate-500">
              Drag to pan · Scroll to zoom · Click any landmark to route · Press M
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
