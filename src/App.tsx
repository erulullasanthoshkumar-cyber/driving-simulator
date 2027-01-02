import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Map as MapIcon,
  Pause,
  Play,
  Settings,
  Sliders,
  Sun,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { CityMapModal } from './components/CityMapModal.tsx';
import { MiniMap } from './components/MiniMap.tsx';
import { NeonDriveEngine } from './neon/NeonDriveEngine.ts';
import {
  loadPersistedRecords,
  PAINT_FINISHES,
  savePersistedRecords,
  type GameScreen,
  type GameSettings,
  type GraphicsQuality,
  type HudSnapshot,
  type PaintId,
  type RealismMode,
  type TimeOfDay,
  type VehicleClassId,
} from './neon/types.ts';

function formatDistKm(meters: number): string {
  return (meters / 1000).toFixed(2);
}

function formatTripTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const INITIAL_HUD: HudSnapshot = {
  speedKmh: 0,
  gear: 1,
  rpmRatio: 0.14,
  rpm: 950,
  distanceM: 0,
  bestDistanceM: 0,
  score: 0,
  maxSpeedKmh: 0,
  nitro: 100,
  nitroActive: false,
  nearMissText: null,
  integrity: 100,
  absActive: false,
  tcsActive: false,
  escActive: false,
  gLong: 0,
  gLat: 0,
  gripUsage: 0,
  throttleInput: 0,
  brakeInput: 0,
  fuelPct: 100,
  tireTempC: 34,
  brakeTempC: 45,
  tireWearPct: 100,
  airborne: false,
  windSpeedMs: 0,
  realismMode: 'simulation',
  vehicleClass: 'supercar',
  cameraView: 'chase',
  timeOfDay: 'sunset',
  biome: 'los_santos',
  regionName: 'Los Santos · Downtown',
  surface: 'asphalt',
  elevationM: 3,
  tripTimeSec: 0,
  avgSpeedKmh: 0,
  contacts: 0,
  isNewBest: false,
  crashReason: null,
  playerX: 1750,
  playerZ: 1220,
  headingRad: 0,
  currentStreet: 'Grand Blvd',
  compass: 'N',
  waypointNodeId: null,
  waypointLabel: null,
  waypointDistM: null,
  waypointEtaSec: null,
  trafficDots: [],
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<NeonDriveEngine | null>(null);

  const initialSaveRef = useRef(loadPersistedRecords());
  const [screen, setScreen] = useState<GameScreen>('menu');
  const [mapOpen, setMapOpen] = useState(false);
  const [settingsReturnScreen, setSettingsReturnScreen] = useState<GameScreen>('menu');
  const [paintId, setPaintId] = useState<PaintId>(initialSaveRef.current.paintId);
  const [settings, setSettings] = useState<GameSettings>(initialSaveRef.current.settings);
  const [bestDistanceM, setBestDistanceM] = useState(initialSaveRef.current.bestDistanceM);
  const [bestScore, setBestScore] = useState(initialSaveRef.current.bestScore);
  const [hud, setHud] = useState<HudSnapshot>({
    ...INITIAL_HUD,
    bestDistanceM: initialSaveRef.current.bestDistanceM,
  });

  // Persist save helper
  const persist = useCallback(
    (nextPaint: PaintId, nextSettings: GameSettings, nextDist: number, nextScore: number) => {
      savePersistedRecords({
        paintId: nextPaint,
        settings: nextSettings,
        bestDistanceM: nextDist,
        bestScore: nextScore,
      });
    },
    [],
  );

  // Touch-and-drag steering state
  const dragOriginXRef = useRef<number | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const save = initialSaveRef.current;
    const engine = new NeonDriveEngine(
      container,
      {
        paintId: save.paintId,
        settings: save.settings,
        bestDistanceM: save.bestDistanceM,
        bestScore: save.bestScore,
      },
      {
        onHud: (snap) => setHud(snap),
        onGameOver: (snap) => {
          setHud(snap);
          setScreen('gameover');
        },
        onNewBest: (dist, score) => {
          setBestDistanceM(dist);
          setBestScore(score);
          savePersistedRecords({
            paintId: initialSaveRef.current.paintId,
            settings: initialSaveRef.current.settings,
            bestDistanceM: dist,
            bestScore: score,
          });
        },
      },
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Keep engine synced with settings and paint changes
  useEffect(() => {
    initialSaveRef.current.paintId = paintId;
    engineRef.current?.setPaint(paintId);
    persist(paintId, settings, bestDistanceM, bestScore);
  }, [paintId, settings, bestDistanceM, bestScore, persist]);

  useEffect(() => {
    initialSaveRef.current.settings = settings;
    engineRef.current?.setSettings(settings);
  }, [settings]);

  // Map toggle (M) & Escape/P pause/back handling
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyM' && screen === 'playing') {
        setMapOpen((prev) => !prev);
        return;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (mapOpen && screen === 'playing') {
          setMapOpen(false);
          return;
        }
        if (screen === 'playing') {
          engineRef.current?.setScreen('paused');
          setScreen('paused');
        } else if (screen === 'paused') {
          engineRef.current?.setScreen('playing');
          setScreen('playing');
        } else if (screen === 'settings') {
          engineRef.current?.setScreen(settingsReturnScreen);
          setScreen(settingsReturnScreen);
        } else if (screen === 'garage') {
          engineRef.current?.setScreen('menu');
          setScreen('menu');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, settingsReturnScreen, mapOpen]);

  const handlePlay = () => {
    setMapOpen(false);
    setScreen('playing');
    engineRef.current?.startGame();
  };

  const handleResume = () => {
    setScreen('playing');
    engineRef.current?.setScreen('playing');
  };

  const handlePause = () => {
    setMapOpen(false);
    setScreen('paused');
    engineRef.current?.setScreen('paused');
  };

  const handleGarage = () => {
    setMapOpen(false);
    setScreen('garage');
    engineRef.current?.setScreen('garage');
  };

  const handleOpenSettings = (from: GameScreen) => {
    setMapOpen(false);
    setSettingsReturnScreen(from);
    setScreen('settings');
    engineRef.current?.setScreen('settings');
  };

  const handleMainMenu = () => {
    setMapOpen(false);
    setScreen('menu');
    engineRef.current?.setScreen('menu');
  };

  const toggleMute = () => {
    setSettings((prev) => ({ ...prev, muted: !prev.muted }));
  };

  const handleToggleCamera = () => {
    const next = engineRef.current?.cycleCamera();
    if (next) {
      setHud((prev) => ({ ...prev, cameraView: next }));
    }
  };

  // Drag steering on open playfield (touch devices)
  const onSteerZonePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (screen !== 'playing') return;
    dragOriginXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onSteerZonePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragOriginXRef.current === null || screen !== 'playing') return;
    const dx = e.clientX - dragOriginXRef.current;
    const normalized = Math.max(-1, Math.min(1, dx / 72));
    engineRef.current?.setTouchControls({ dragSteer: normalized });
  };
  const onSteerZonePointerUp = () => {
    dragOriginXRef.current = null;
    engineRef.current?.setTouchControls({ dragSteer: 0 });
  };

  const activePaint = PAINT_FINISHES.find((p) => p.id === paintId) ?? PAINT_FINISHES[0];

  const surfacePanel: React.CSSProperties = {
    background: 'rgba(11, 14, 20, 0.92)',
    border: '1px solid rgba(255, 255, 255, 0.12)',
    boxShadow: '0 22px 54px rgba(0, 0, 0, 0.65)',
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b0e14] text-slate-100">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full z-0" />

      {/* Open-field touch-and-drag steering layer (only during active play) */}
      {screen === 'playing' && (
        <div
          className="absolute inset-0 z-10 touch-only"
          onPointerDown={onSteerZonePointerDown}
          onPointerMove={onSteerZonePointerMove}
          onPointerUp={onSteerZonePointerUp}
          onPointerCancel={onSteerZonePointerUp}
        />
      )}

      {/* === MAIN MENU === */}
      {screen === 'menu' && (
        <div className="absolute inset-0 z-20 flex flex-col justify-between p-6 md:p-10 pointer-events-none">
          {/* Top-left subtle record readout + Top-right mute */}
          <div className="flex items-start justify-between">
            <div className="pointer-events-auto">
              <div className="text-xs tracking-[0.26em] uppercase text-slate-300/80 font-medium mb-1">
                Rainy-Night Highway Driving Simulation
              </div>
              <h1
                className="font-display italic font-bold text-slate-100 leading-none tracking-tight"
                style={{
                  fontSize: 'clamp(3rem, 7vw, 5.2rem)',
                  textShadow: '0 6px 28px rgba(0, 0, 0, 0.65)',
                }}
              >
                NEON <span className="text-slate-400">DRIVE</span>
              </h1>
              {bestDistanceM > 0 && (
                <div className="mt-2.5 flex items-center gap-2 text-xs text-slate-300/85">
                  <span>Longest drive {formatDistKm(bestDistanceM)} km</span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleMute}
              aria-label={settings.muted ? 'Unmute audio' : 'Mute audio'}
              className="pointer-events-auto w-11 h-11 rounded-lg flex items-center justify-center text-slate-200 hover:text-white transition-colors cursor-pointer"
              style={{
                background: 'rgba(11, 14, 20, 0.8)',
                border: '1px solid rgba(255,255,255,0.14)',
              }}
            >
              {settings.muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
          </div>

          {/* Bottom-left primary menu buttons leaving center 3D highway completely clear */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="pointer-events-auto flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handlePlay}
                className="flex items-center gap-2.5 px-8 py-3.5 rounded-lg font-display font-bold text-lg tracking-wider uppercase text-slate-950 bg-slate-100 hover:bg-white active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                style={{ boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)' }}
              >
                <Play className="w-5 h-5 fill-slate-950" />
                Start Drive
              </button>

              <button
                type="button"
                onClick={handleGarage}
                className="flex items-center gap-2 px-5 py-3.5 rounded-lg font-medium text-sm text-slate-100 hover:bg-white/12 transition-colors cursor-pointer whitespace-nowrap"
                style={{
                  background: 'rgba(11, 14, 20, 0.84)',
                  border: '1px solid rgba(255,255,255,0.15)',
                }}
              >
                <Sliders className="w-4 h-4 text-slate-300" />
                Garage
              </button>

              <button
                type="button"
                onClick={() => handleOpenSettings('menu')}
                className="flex items-center gap-2 px-5 py-3.5 rounded-lg font-medium text-sm text-slate-100 hover:bg-white/12 transition-colors cursor-pointer whitespace-nowrap"
                style={{
                  background: 'rgba(11, 14, 20, 0.84)',
                  border: '1px solid rgba(255,255,255,0.15)',
                }}
              >
                <Settings className="w-4 h-4 text-slate-300" />
                Settings
              </button>
            </div>

            <div className="hidden md:flex items-center gap-3 text-xs text-slate-300/75">
              <span>W / ↑ Throttle</span>
              <span aria-hidden="true">·</span>
              <span>S / ↓ Brake</span>
              <span aria-hidden="true">·</span>
              <span>A / D Steer</span>
              <span aria-hidden="true">·</span>
              <span>C Camera</span>
              <span aria-hidden="true">·</span>
              <span>M Map</span>
              <span aria-hidden="true">·</span>
              <span>Shift Boost</span>
              <span aria-hidden="true">·</span>
              <span>Space Handbrake</span>
            </div>
          </div>
        </div>
      )}

      {/* === GARAGE === */}
      {screen === 'garage' && (
        <div className="absolute inset-0 z-20 flex flex-col justify-between p-6 md:p-8 pointer-events-none">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="font-display italic font-bold text-3xl text-white tracking-wide">
                GARAGE
              </h2>
              <p className="text-xs text-slate-300/85 mt-0.5">
                Drag anywhere to rotate the car · {activePaint.label}
              </p>
            </div>

            <button
              type="button"
              onClick={handleMainMenu}
              className="pointer-events-auto px-4 py-2 rounded-lg text-sm font-medium text-slate-200 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              style={{
                background: 'rgba(11, 14, 20, 0.86)',
                border: '1px solid rgba(255,255,255,0.14)',
              }}
            >
              Back
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div
              className="pointer-events-auto flex flex-wrap items-center gap-3 px-4 py-3 rounded-xl"
              style={surfacePanel}
            >
              <span className="text-xs text-slate-400 mr-1">Paint</span>
              {PAINT_FINISHES.map((p) => {
                const selected = p.id === paintId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPaintId(p.id)}
                    aria-label={p.label}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                      selected
                        ? 'bg-white/15 text-white ring-1 ring-slate-200/70'
                        : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white/30"
                      style={{ backgroundColor: p.swatch }}
                    />
                    {p.id.charAt(0).toUpperCase() + p.id.slice(1)}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handlePlay}
              className="pointer-events-auto flex items-center gap-2 px-7 py-3 rounded-lg font-display font-bold text-base tracking-wider uppercase text-slate-950 bg-slate-100 hover:bg-white transition-colors cursor-pointer whitespace-nowrap"
              style={{ boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)' }}
            >
              <Play className="w-4 h-4 fill-slate-950" />
              Drive
            </button>
          </div>
        </div>
      )}

      {/* === ACTIVE RACING HUD === */}
      {screen === 'playing' && (
        <div className="absolute inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 md:p-6">
          {/* Top bar */}
          <div className="flex items-start justify-between gap-4">
            {/* Top-left: Simulation Trip Telemetry (Odometer / Time / Avg Speed) */}
            <div className="flex flex-col gap-1">
              <div className="flex items-baseline gap-5">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">
                    Odometer
                  </div>
                  <div className="font-mono-num text-xl md:text-2xl font-bold text-slate-100 leading-tight">
                    {formatDistKm(hud.distanceM)}
                    <span className="text-xs font-normal text-slate-400 ml-1">km</span>
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">Time</div>
                  <div className="font-mono-num text-xl md:text-2xl font-bold text-slate-100 leading-tight">
                    {formatTripTime(hud.tripTimeSec)}
                  </div>
                </div>
                <div className="hidden sm:block">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">Avg</div>
                  <div className="font-mono-num text-xl md:text-2xl font-bold text-slate-100 leading-tight">
                    {hud.avgSpeedKmh}
                    <span className="text-xs font-normal text-slate-400 ml-1">km/h</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span>Top {hud.maxSpeedKmh} km/h</span>
                {hud.contacts > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#c7a56d]">Contacts {hud.contacts}</span>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300/90 mt-0.5">
                <span className="font-semibold text-slate-100">{hud.regionName}</span>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="text-slate-300">{hud.currentStreet}</span>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="font-mono-num text-slate-300">{hud.compass}</span>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="font-mono-num text-slate-400">{hud.elevationM} m</span>
                {hud.waypointLabel && hud.waypointDistM !== null && (
                  <>
                    <span aria-hidden="true" className="text-slate-500">·</span>
                    <span className="text-[#fbbf24] font-mono-num">
                      {hud.waypointLabel}{' '}
                      {hud.waypointDistM >= 1000
                        ? `${(hud.waypointDistM / 1000).toFixed(2)} km`
                        : `${hud.waypointDistM} m`}
                      {hud.waypointEtaSec !== null && ` (${hud.waypointEtaSec}s)`}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Subtle contact stabilization notice */}
            {hud.nearMissText && (
              <div className="text-xs uppercase tracking-[0.18em] font-medium text-[#d4a359] mt-1.5">
                {hud.nearMissText}
              </div>
            )}

            {/* Top-right: Time/Weather, Map, Camera, Mute & Pause */}
            <div className="pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = engineRef.current?.cycleTimeOfDay();
                  if (next) setSettings((prev) => ({ ...prev, timeOfDay: next }));
                }}
                aria-label="Cycle time and weather"
                className="h-10 px-3 rounded-lg flex items-center gap-1.5 text-xs font-medium text-slate-100 hover:text-white hover:bg-white/12 transition-colors cursor-pointer uppercase tracking-wider"
                style={{
                  background: 'rgba(11, 14, 20, 0.82)',
                  border: '1px solid rgba(255,255,255,0.18)',
                }}
              >
                <Sun className="w-3.5 h-3.5 text-amber-300" />
                <span>{settings.timeOfDay}</span>
              </button>
              <button
                type="button"
                onClick={() => setMapOpen(true)}
                aria-label="Open world map"
                className="h-10 px-3 rounded-lg flex items-center gap-1.5 text-xs font-medium text-slate-100 hover:text-white hover:bg-white/12 transition-colors cursor-pointer uppercase tracking-wider"
                style={{
                  background: 'rgba(11, 14, 20, 0.82)',
                  border: '1px solid rgba(255,255,255,0.18)',
                }}
              >
                <MapIcon className="w-3.5 h-3.5 text-slate-200" />
                <span>Map</span>
              </button>
              <button
                type="button"
                onClick={handleToggleCamera}
                aria-label={`Switch camera (current: ${hud.cameraView})`}
                className="h-10 px-3 rounded-lg flex items-center gap-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors cursor-pointer uppercase tracking-wider"
                style={{
                  background: 'rgba(11, 14, 20, 0.76)',
                  border: '1px solid rgba(255,255,255,0.14)',
                }}
              >
                <Camera className="w-3.5 h-3.5 text-slate-300" />
                <span>{hud.cameraView}</span>
              </button>
              <button
                type="button"
                onClick={toggleMute}
                aria-label={settings.muted ? 'Unmute audio' : 'Mute audio'}
                className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-200 hover:text-white transition-colors cursor-pointer"
                style={{
                  background: 'rgba(11, 14, 20, 0.76)',
                  border: '1px solid rgba(255,255,255,0.14)',
                }}
              >
                {settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={handlePause}
                aria-label="Pause game"
                className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-200 hover:text-white transition-colors cursor-pointer"
                style={{
                  background: 'rgba(11, 14, 20, 0.76)',
                  border: '1px solid rgba(255,255,255,0.14)',
                }}
              >
                <Pause className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Bottom-left: Realistic digital Speedometer, RPM, ABS/TCS/ESC, G-force circle, Pedals & Boost */}
          <div className="flex items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              <div className="flex flex-col">
                <div className="flex items-baseline gap-3">
                  <span
                    className="font-display italic font-bold text-slate-100 leading-none font-mono-num"
                    style={{
                      fontSize: 'clamp(3.2rem, 7.5vw, 5.25rem)',
                      textShadow: '0 4px 18px rgba(0, 0, 0, 0.75)',
                    }}
                  >
                    {hud.speedKmh}
                  </span>
                  <div className="flex flex-col">
                    <span className="font-display font-bold text-lg text-slate-200 leading-none">
                      {hud.gear < 0 ? 'R' : `G${hud.gear}`}
                    </span>
                    <span className="text-xs uppercase tracking-widest text-slate-400 mt-0.5">
                      km/h
                    </span>
                  </div>
                </div>

                {/* RPM bar & readout */}
                <div className="mt-2 w-48 md:w-60">
                  <div className="flex items-center justify-between text-[10px] tracking-wider uppercase mb-1">
                    <span className="font-mono-num text-slate-300/90">
                      {hud.rpm.toLocaleString()} rpm
                    </span>
                    <div className="flex items-center gap-2 font-semibold">
                      <span className={hud.absActive ? 'text-[#d4a359]' : 'text-slate-600'}>
                        ABS
                      </span>
                      <span className={hud.tcsActive ? 'text-[#d4a359]' : 'text-slate-600'}>
                        TCS
                      </span>
                      <span className={hud.escActive ? 'text-[#d4a359]' : 'text-slate-600'}>
                        ESC
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-sm overflow-hidden bg-white/12">
                    <div
                      className="h-full transition-all duration-75"
                      style={{
                        width: `${Math.min(100, Math.max(0, hud.rpmRatio * 100))}%`,
                        background:
                          hud.rpmRatio > 0.88
                            ? 'linear-gradient(90deg, #94a3b8 0%, #c79a5b 70%, #b55454 100%)'
                            : 'linear-gradient(90deg, #64748b 0%, #cbd5e1 100%)',
                      }}
                    />
                  </div>
                </div>

                {/* Slim pedal telemetry + Boost bar */}
                <div className="mt-2 w-48 md:w-60 flex items-center gap-3">
                  <div className="flex-1 flex flex-col gap-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[9px] uppercase tracking-wider text-slate-400 w-6">THR</span>
                      <div className="h-1 flex-1 rounded-sm overflow-hidden bg-white/10">
                        <div
                          className="h-full bg-[#8aa693] transition-all duration-75"
                          style={{ width: `${Math.round(hud.throttleInput * 100)}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[9px] uppercase tracking-wider text-slate-400 w-6">BRK</span>
                      <div className="h-1 flex-1 rounded-sm overflow-hidden bg-white/10">
                        <div
                          className="h-full bg-[#b86767] transition-all duration-75"
                          style={{ width: `${Math.round(hud.brakeInput * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="w-20">
                    <div className="flex items-center justify-between text-[9px] uppercase tracking-wider mb-0.5">
                      <span className={hud.nitroActive ? 'text-slate-100 font-semibold' : 'text-slate-400'}>
                        Boost
                      </span>
                      <span className="font-mono-num text-slate-400">{hud.nitro}%</span>
                    </div>
                    <div className="h-1 w-full rounded-sm overflow-hidden bg-white/12">
                      <div
                        className="h-full transition-all duration-75"
                        style={{
                          width: `${hud.nitro}%`,
                          background: hud.nitroActive ? '#cbd5e1' : '#6c8299',
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Compact Kamm friction circle / G-force vector meter */}
              <div className="hidden sm:flex flex-col items-center pb-0.5">
                <svg width="46" height="46" viewBox="-26 -26 52 52" aria-label="G-force meter">
                  <circle cx="0" cy="0" r="22" fill="rgba(11,14,20,0.65)" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
                  <circle cx="0" cy="0" r="14" fill="none" stroke="rgba(255,255,255,0.1)" strokeDasharray="2 2" strokeWidth="1" />
                  <line x1="-22" y1="0" x2="22" y2="0" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
                  <line x1="0" y1="-22" x2="0" y2="22" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
                  <circle
                    cx={Math.max(-19, Math.min(19, (hud.gLat / 1.2) * 19))}
                    cy={Math.max(-19, Math.min(19, (hud.gLong / 1.2) * 19))}
                    r="2.8"
                    fill={hud.gripUsage > 0.88 ? '#d4a359' : '#e2e8f0'}
                  />
                </svg>
                <span className="font-mono-num text-[9px] text-slate-400 mt-0.5">
                  {Math.hypot(hud.gLong, hud.gLat).toFixed(2)}G
                </span>
              </div>

              {/* Compact physics telemetry readout (fuel, surface, temps, integrity, airborne) */}
              <div className="hidden md:flex flex-col gap-0.5 pb-1 text-[10px] font-mono-num text-slate-300/85">
                <div className="flex items-center gap-2 uppercase tracking-wider">
                  <span className="text-slate-400">{hud.surface}</span>
                  {hud.airborne && (
                    <span className="text-[#fbbf24] font-semibold">AIR</span>
                  )}
                  {hud.integrity < 99 && (
                    <span className={hud.integrity < 55 ? 'text-[#f87171]' : 'text-[#fbbf24]'}>
                      HP {hud.integrity}%
                    </span>
                  )}
                </div>
                {hud.realismMode !== 'accessible' && (
                  <div className="flex items-center gap-2 text-slate-400">
                    <span className={hud.fuelPct < 15 ? 'text-[#f87171]' : ''}>
                      FUEL {hud.fuelPct}%
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={hud.tireTempC > 118 ? 'text-[#fbbf24]' : ''}>
                      T {hud.tireTempC}°
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={hud.brakeTempC > 520 ? 'text-[#f87171]' : ''}>
                      BRK {hud.brakeTempC}°
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom-right live radar minimap on desktop (click to open full state atlas) */}
            <div className="hidden sm:flex items-end gap-3">
              <MiniMap hud={hud} onOpenFullMap={() => setMapOpen(true)} />
            </div>

            {/* Mobile touch buttons */}
            <div className="touch-only pointer-events-auto flex items-end gap-2">
              <div className="flex items-center gap-2 mr-2">
                <button
                  type="button"
                  aria-label="Steer left"
                  onPointerDown={() => engineRef.current?.setTouchControls({ left: true })}
                  onPointerUp={() => engineRef.current?.setTouchControls({ left: false })}
                  onPointerLeave={() => engineRef.current?.setTouchControls({ left: false })}
                  className="w-13 h-13 rounded-xl flex items-center justify-center text-white active:bg-white/20"
                  style={{
                    background: 'rgba(11, 14, 20, 0.8)',
                    border: '1px solid rgba(255, 255, 255, 0.2)',
                  }}
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  aria-label="Steer right"
                  onPointerDown={() => engineRef.current?.setTouchControls({ right: true })}
                  onPointerUp={() => engineRef.current?.setTouchControls({ right: false })}
                  onPointerLeave={() => engineRef.current?.setTouchControls({ right: false })}
                  className="w-13 h-13 rounded-xl flex items-center justify-center text-white active:bg-white/20"
                  style={{
                    background: 'rgba(11, 14, 20, 0.8)',
                    border: '1px solid rgba(255, 255, 255, 0.2)',
                  }}
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  aria-label="Nitro boost"
                  onPointerDown={() => engineRef.current?.setTouchControls({ nitro: true })}
                  onPointerUp={() => engineRef.current?.setTouchControls({ nitro: false })}
                  onPointerLeave={() => engineRef.current?.setTouchControls({ nitro: false })}
                  className="w-14 h-10 rounded-xl flex items-center justify-center text-slate-200 font-semibold text-xs active:bg-white/20"
                  style={{
                    background: 'rgba(11, 14, 20, 0.8)',
                    border: '1px solid rgba(255, 255, 255, 0.22)',
                  }}
                >
                  <Zap className="w-4 h-4" />
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    aria-label="Brake"
                    onPointerDown={() => engineRef.current?.setTouchControls({ brake: true })}
                    onPointerUp={() => engineRef.current?.setTouchControls({ brake: false })}
                    onPointerLeave={() => engineRef.current?.setTouchControls({ brake: false })}
                    className="w-13 h-13 rounded-xl flex items-center justify-center text-[#cf8b8b] font-bold text-xs active:bg-white/15"
                    style={{
                      background: 'rgba(11, 14, 20, 0.8)',
                      border: '1px solid rgba(184, 103, 103, 0.35)',
                    }}
                  >
                    BRK
                  </button>
                  <button
                    type="button"
                    aria-label="Accelerate"
                    onPointerDown={() => engineRef.current?.setTouchControls({ accelerate: true })}
                    onPointerUp={() => engineRef.current?.setTouchControls({ accelerate: false })}
                    onPointerLeave={() => engineRef.current?.setTouchControls({ accelerate: false })}
                    className="w-13 h-13 rounded-xl flex items-center justify-center text-slate-100 font-bold text-xs active:bg-white/20"
                    style={{
                      background: 'rgba(11, 14, 20, 0.8)',
                      border: '1px solid rgba(255, 255, 255, 0.25)',
                    }}
                  >
                    GAS
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* === PAUSE MENU === */}
      {screen === 'paused' && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center p-4"
          style={{ background: 'rgba(4, 7, 15, 0.65)' }}
        >
          <div className="w-full max-w-xs rounded-2xl p-6 text-center" style={surfacePanel}>
            <h2 className="font-display italic font-bold text-3xl text-white mb-1">PAUSED</h2>
            <p className="text-xs text-slate-400 mb-6">
              {formatDistKm(hud.distanceM)} km · {formatTripTime(hud.tripTimeSec)} · Avg {hud.avgSpeedKmh} km/h
            </p>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleResume}
                className="w-full py-3 rounded-lg font-display font-bold uppercase tracking-wider text-slate-950 bg-slate-100 hover:bg-white transition-colors cursor-pointer"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={handlePlay}
                className="w-full py-3 rounded-lg font-medium text-sm text-white bg-white/10 hover:bg-white/15 transition-colors cursor-pointer"
              >
                Reset trip
              </button>
              <button
                type="button"
                onClick={() => handleOpenSettings('paused')}
                className="w-full py-3 rounded-lg font-medium text-sm text-white bg-white/10 hover:bg-white/15 transition-colors cursor-pointer"
              >
                Settings
              </button>
              <button
                type="button"
                onClick={handleMainMenu}
                className="w-full py-2.5 rounded-lg text-sm text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                Main menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === SETTINGS MODAL === */}
      {screen === 'settings' && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center p-4"
          style={{ background: 'rgba(4, 7, 15, 0.72)' }}
        >
          <div
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl p-6"
            style={surfacePanel}
          >
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display italic font-bold text-2xl text-white">SETTINGS</h2>
              <button
                type="button"
                onClick={() => {
                  setScreen(settingsReturnScreen);
                  engineRef.current?.setScreen(settingsReturnScreen);
                }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-white/10 hover:bg-white/15 cursor-pointer"
              >
                Done
              </button>
            </div>

            <div className="space-y-4 text-sm">
              <div>
                <span className="block text-xs text-slate-400 mb-2">Time &amp; weather</span>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-black/40">
                  {(['day', 'sunset', 'night', 'rain'] as TimeOfDay[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSettings((prev) => ({ ...prev, timeOfDay: m }))}
                      className={`py-1.5 rounded-md text-xs capitalize transition-colors cursor-pointer ${
                        settings.timeOfDay === m
                          ? 'bg-slate-100 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs text-slate-400 mb-2">Physics realism mode</span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-black/40">
                  {(['accessible', 'simulation', 'advanced'] as RealismMode[]).map((rm) => (
                    <button
                      key={rm}
                      type="button"
                      onClick={() => setSettings((prev) => ({ ...prev, realismMode: rm }))}
                      className={`py-1.5 rounded-md text-xs capitalize transition-colors cursor-pointer ${
                        settings.realismMode === rm
                          ? 'bg-slate-100 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {rm}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs text-slate-400 mb-2">Vehicle physics class</span>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-black/40">
                  {(
                    [
                      ['supercar', 'GT-R'],
                      ['sedan', 'Sedan'],
                      ['suv', 'SUV'],
                      ['truck', 'Truck'],
                    ] as Array<[VehicleClassId, string]>
                  ).map(([cid, label]) => (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => setSettings((prev) => ({ ...prev, vehicleClass: cid }))}
                      className={`py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        settings.vehicleClass === cid
                          ? 'bg-slate-100 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs text-slate-400 mb-2">Driver assists</span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['absEnabled', 'ABS'],
                      ['tcsEnabled', 'TCS'],
                      ['escEnabled', 'ESC'],
                    ] as Array<[keyof Pick<GameSettings, 'absEnabled' | 'tcsEnabled' | 'escEnabled'>, string]>
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center justify-between py-2 px-3 rounded-lg bg-white/5 cursor-pointer hover:bg-white/10 transition-colors"
                    >
                      <span className="text-slate-200 text-xs font-medium">{label}</span>
                      <input
                        type="checkbox"
                        checked={settings[key]}
                        onChange={(e) =>
                          setSettings((prev) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="w-4 h-4 accent-slate-300"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs text-slate-400 mb-2">Graphics quality</span>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-black/40">
                  {(['auto', 'high', 'medium', 'low'] as GraphicsQuality[]).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setSettings((prev) => ({ ...prev, quality: q }))}
                      className={`py-1.5 rounded-md text-xs capitalize transition-colors cursor-pointer ${
                        settings.quality === q
                          ? 'bg-slate-100 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {(
                  [
                    ['wetReflections', 'Wet road reflections'],
                    ['motionBlur', 'High-speed motion blur & streaks'],
                    ['depthOfField', 'Depth of field'],
                    ['muted', 'Mute all audio'],
                  ] as Array<[keyof Pick<GameSettings, 'wetReflections' | 'motionBlur' | 'depthOfField' | 'muted'>, string]>
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between py-2 px-3 rounded-lg bg-white/5 cursor-pointer hover:bg-white/10 transition-colors"
                  >
                    <span className="text-slate-200 text-xs">{label}</span>
                    <input
                      type="checkbox"
                      checked={settings[key]}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                      className="w-4 h-4 accent-slate-300"
                    />
                  </label>
                ))}
              </div>

              <div className="space-y-3 pt-1">
                {(
                  [
                    ['masterVolume', 'Master volume'],
                    ['engineVolume', 'Engine sound'],
                    ['ambienceVolume', 'Rain & city ambience'],
                  ] as Array<[keyof Pick<GameSettings, 'masterVolume' | 'engineVolume' | 'ambienceVolume'>, string]>
                ).map(([key, label]) => (
                  <div key={key}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-300">{label}</span>
                      <span className="font-mono-num text-slate-400">
                        {Math.round(settings[key] * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={settings[key]}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, [key]: parseFloat(e.target.value) }))
                      }
                      className="w-full neon-range"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive City GPS Map Overlay */}
      {mapOpen && screen === 'playing' && (
        <CityMapModal
          hud={hud}
          onClose={() => setMapOpen(false)}
          onSetWaypoint={(id) => engineRef.current?.setWaypoint(id)}
          onTeleport={(id) => engineRef.current?.teleportToNode(id)}
        />
      )}

      {/* No game-over modal: continuous open-road driving simulation */}
    </div>
  );
}
