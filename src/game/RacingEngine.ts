import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  computeBotInput,
  createCarState,
  resetCarToTrack,
  resolveCarCollisions,
  SPEED_TO_KMH,
  stepCarPhysics,
  updateStandings,
  type PhysicsEvent,
} from '../shared/physics.ts';
import { getTrack, type TrackDefinition } from '../shared/tracks.ts';
import {
  BOT_NAMES,
  CAR_LIVERIES,
  EMPTY_INPUT,
  type CameraMode,
  type CarPhysicsState,
  type CompactCarSnapshot,
  type Difficulty,
  type InputState,
  type RaceResultEntry,
  type RoomMember,
  type RoomPhase,
  type TrackId,
} from '../shared/types.ts';
import { RaceAudio } from './audio.ts';
import { buildCarRig, setSharedCarbonClearcoat, type CarRig } from './carModel.ts';
import {
  createPostFxPipeline,
  DEFAULT_VISUAL_SETTINGS,
  type PostFxPipeline,
  type VisualSettings,
} from './postFx.ts';
import {
  createContactShadowTexture,
  createSoftParticleTexture,
} from './textures.ts';
import { buildTrackScene, type BuiltTrack } from './trackBuilder.ts';

export type EngineMode = 'title' | 'solo' | 'multiplayer';

export interface HudCarDot {
  id: string;
  x: number;
  z: number;
  color: string;
  isPlayer: boolean;
}

export interface HudSnapshot {
  mode: EngineMode;
  phase: RoomPhase;
  paused: boolean;
  speedKmh: number;
  gear: number;
  nitro: number;
  nitroActive: boolean;
  drifting: boolean;
  wrongWay: boolean;
  onOffroad: boolean;
  position: number;
  totalCars: number;
  lap: number;
  totalLaps: number;
  raceElapsedMs: number;
  bestLapMs: number | null;
  lastLapMs: number | null;
  countdownSeconds: number; // 3, 2, 1, 0 = GO
  bannerText: string | null;
  cameraMode: CameraMode;
  muted: boolean;
  dots: HudCarDot[];
}

interface ParticleItem {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  scale: number;
  kind: 'smoke' | 'spark' | 'dust' | 'ember';
}

interface RemoteCarTarget {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  speed: number;
  steerAngle: number;
  driftAngle: number;
  drifting: boolean;
  nitro: number;
  nitroActive: boolean;
  braking: boolean;
  onOffroad: boolean;
  wrongWay: boolean;
  lap: number;
  position: number;
  finished: boolean;
  finishTime: number | null;
  bestLapMs: number | null;
  lastLapMs: number | null;
  hitFlash: number;
  boostTimer: number;
  trackS: number;
}

// Reusable scratch math objects (zero GC in loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

export class RacingEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private contactShadowTex: THREE.CanvasTexture;
  private softParticleTex: THREE.CanvasTexture;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private postFx: PostFxPipeline | null = null;
  private visualSettings: VisualSettings = { ...DEFAULT_VISUAL_SETTINGS };
  private isSoftwareGl: boolean;
  private anisotropy: number;

  private audio = new RaceAudio();
  private track: TrackDefinition;
  private builtTrack: BuiltTrack;

  private mode: EngineMode = 'title';
  private phase: RoomPhase = 'racing';
  private paused = false;
  private cameraMode: CameraMode = 'chase';
  private totalLaps = 3;
  private difficulty: Difficulty = 'pro';
  private playerId = 'local-player';
  private playerLiveryId = 'crimson';
  private playerName = 'You';

  private cars: CarPhysicsState[] = [];
  private rigs = new Map<string, CarRig>();
  private remoteTargets = new Map<string, RemoteCarTarget>();

  // Pooled multi-emitter textured particle system (smoke, dust, sparks, nitro embers)
  private particles: ParticleItem[] = [];
  private particleCount = 260;
  private particlePositions: Float32Array;
  private particleColors: Float32Array;
  private particleGeo: THREE.BufferGeometry;
  private particlePoints: THREE.Points;

  // Ambient sunlit floating atmospheric motes drifting through volumetric shafts
  private ambientMotes: THREE.Points;
  private ambientMotePositions: Float32Array;

  // Persistent tire skid marks ring buffer
  private skidMesh: THREE.InstancedMesh;
  private skidMax = 240;
  private skidCursor = 0;

  // Loop & timing
  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private simAccum = 0;
  private hudAccum = 0;
  private netInputAccum = 0;
  private inputSeq = 0;
  private countdownRemainingMs = 0;
  private raceElapsedMs = 0;
  private lastBeepNumber = 4;
  private bannerText: string | null = null;
  private bannerTimer = 0;
  private camShake = 0;
  private hitstopTimer = 0;
  private titleCamAngle = 0;
  private wheelSpinMap = new Map<string, number>();

  // Camera damping state
  private camPos = new THREE.Vector3(0, 12, -140);
  private camLook = new THREE.Vector3(0, 2, -110);

  // Input state
  private keys = new Set<string>();
  private touchInput: InputState = { ...EMPTY_INPUT };

  // Callbacks
  private onHud: (hud: HudSnapshot) => void;
  private onSoloResults: (results: RaceResultEntry[]) => void;
  private onSendInput?: (input: InputState, seq: number) => void;
  private onSendReset?: () => void;

  constructor(
    container: HTMLElement,
    callbacks: {
      onHud: (hud: HudSnapshot) => void;
      onSoloResults: (results: RaceResultEntry[]) => void;
      onSendInput?: (input: InputState, seq: number) => void;
      onSendReset?: () => void;
    },
  ) {
    this.container = container;
    this.onHud = callbacks.onHud;
    this.onSoloResults = callbacks.onSoloResults;
    this.onSendInput = callbacks.onSendInput;
    this.onSendReset = callbacks.onSendReset;

    // Detect software WebGL strictly from renderer string
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    container.appendChild(this.renderer.domElement);

    // Handle WebGL context loss gracefully
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    this.scene = new THREE.Scene();
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    // Fallback studio environment while HDRI track sky builds immediately below
    this.envRenderTarget = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRenderTarget.texture;

    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.25, 1400);

    // Balanced daylight 3-point rig (warm sun key + cool sky/earth hemi fill)
    this.hemiLight = new THREE.HemisphereLight(0x98c7ef, 0x7a8a56, 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d4, 2.35);
    this.sunLight.position.set(140, 155, -80);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    const d = 195;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 520;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);

    this.contactShadowTex = createContactShadowTexture();
    this.softParticleTex = createSoftParticleTexture();

    // Soft textured billboard particle pool (smoke, dust, nitro embers, sparks)
    this.particlePositions = new Float32Array(this.particleCount * 3);
    this.particleColors = new Float32Array(this.particleCount * 3);
    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.particlePositions, 3),
    );
    this.particleGeo.setAttribute(
      'color',
      new THREE.BufferAttribute(this.particleColors, 3),
    );
    for (let i = 0; i < this.particleCount; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -80,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.5,
        scale: 1,
        kind: 'smoke',
      });
      this.particlePositions[i * 3 + 1] = -80;
    }
    const pMat = new THREE.PointsMaterial({
      size: 2.35,
      map: this.softParticleTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.particlePoints = new THREE.Points(this.particleGeo, pMat);
    this.particlePoints.frustumCulled = false;
    this.scene.add(this.particlePoints);

    // Ambient sunlit floating motes across the circuit atmosphere
    const moteCount = 280;
    this.ambientMotePositions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      this.ambientMotePositions[i * 3] = (Math.random() - 0.5) * 340;
      this.ambientMotePositions[i * 3 + 1] = 1.5 + Math.random() * 24;
      this.ambientMotePositions[i * 3 + 2] = (Math.random() - 0.5) * 320;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(this.ambientMotePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      size: 0.65,
      map: this.softParticleTex,
      color: 0xfff5d6,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.ambientMotes = new THREE.Points(moteGeo, moteMat);
    this.ambientMotes.frustumCulled = false;
    this.scene.add(this.ambientMotes);

    // Tire skid marks pool
    const skidGeo = new THREE.PlaneGeometry(0.32, 0.92);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x16181c,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, this.skidMax);
    this.skidMesh.frustumCulled = false;
    for (let i = 0; i < this.skidMax; i++) {
      _dummy.position.set(0, -50, 0);
      _dummy.scale.set(0.01, 0.01, 0.01);
      _dummy.updateMatrix();
      this.skidMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.scene.add(this.skidMesh);

    // Build initial track with HDRI sky, displacement, AO, roughness, planar reflections, & volumetrics
    this.track = getTrack('coastal');
    this.builtTrack = buildTrackScene(this.track, this.anisotropy, this.isSoftwareGl);
    this.applyTrackAtmosphere(this.track, this.builtTrack.hdriTexture);
    this.scene.add(this.builtTrack.group);

    // Create EffectComposer post-processing (Depth of Field + Colour Grading) on GPU browsers
    if (!this.isSoftwareGl) {
      this.postFx = createPostFxPipeline(this.renderer, this.scene, this.camera, width, height);
      this.postFx.setDofEnabled(this.visualSettings.dof);
      this.postFx.applyGrade(this.visualSettings.colorGrade, this.track.id);
    }

    this.startTitleDemo('coastal', this.playerLiveryId);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  private applyTrackAtmosphere(track: TrackDefinition, hdriTex?: THREE.DataTexture): void {
    const p = track.palette;
    this.scene.background = new THREE.Color(p.fogColor);
    this.scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity);
    this.sunLight.color.set(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.sunLight.position.set(p.sunPos[0], p.sunPos[1], p.sunPos[2]);
    this.hemiLight.color.set(p.hemiSky);
    this.hemiLight.groundColor.set(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    // Generate true HDRI PMREM environment reflections from the track's equirectangular sky
    if (hdriTex) {
      const nextEnv = this.pmremGenerator.fromEquirectangular(hdriTex);
      if (this.envRenderTarget) this.envRenderTarget.dispose();
      this.envRenderTarget = nextEnv;
      this.scene.environment = nextEnv.texture;
    }

    this.postFx?.applyGrade(this.visualSettings.colorGrade, track.id);
  }

  setVisualSettings(settings: VisualSettings): void {
    this.visualSettings = { ...settings };
    this.postFx?.setDofEnabled(settings.dof);
    this.postFx?.applyGrade(settings.colorGrade, this.track.id);
    this.ambientMotes.visible = settings.volumetricFog;
    const p = this.track.palette;
    this.scene.fog = new THREE.FogExp2(
      p.fogColor,
      settings.volumetricFog ? p.fogDensity * 1.15 : p.fogDensity * 0.45,
    );
    setSharedCarbonClearcoat(settings.clearcoatIntensity);
    for (const rig of this.rigs.values()) {
      rig.setClearcoat(settings.clearcoatIntensity);
    }
  }

  setTrack(trackId: TrackId): void {
    if (this.track.id === trackId) return;
    this.scene.remove(this.builtTrack.group);
    this.builtTrack.dispose();
    this.track = getTrack(trackId);
    this.builtTrack = buildTrackScene(this.track, this.anisotropy, this.isSoftwareGl);
    this.applyTrackAtmosphere(this.track, this.builtTrack.hdriTexture);
    this.scene.add(this.builtTrack.group);
    this.clearSkidMarks();
    if (this.mode === 'title') {
      this.startTitleDemo(trackId, this.playerLiveryId);
    }
  }

  setPlayerProfile(name: string, liveryId: string): void {
    this.playerName = name || 'You';
    this.playerLiveryId = liveryId;
    const playerRig = this.rigs.get(this.playerId);
    if (playerRig) {
      const liv = CAR_LIVERIES.find((l) => l.id === liveryId) ?? CAR_LIVERIES[0];
      playerRig.paintMat.color.set(liv.body);
    }
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  toggleMute(): boolean {
    this.audio.unlock();
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    this.emitHud();
    return next;
  }

  cycleCamera(): CameraMode {
    const order: CameraMode[] = ['chase', 'hood', 'overhead'];
    const idx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.cameraMode = order[idx];
    this.emitHud();
    return this.cameraMode;
  }

  setTouchInput(patch: Partial<InputState>): void {
    this.audio.unlock();
    Object.assign(this.touchInput, patch);
  }

  togglePause(): boolean {
    if (this.mode !== 'solo' || this.phase === 'finished') return false;
    this.paused = !this.paused;
    if (this.paused) {
      this.keys.clear();
      this.audio.updateContinuous(false, 0, false, false, false);
    }
    this.emitHud();
    return this.paused;
  }

  private clearCars(): void {
    for (const rig of this.rigs.values()) {
      this.scene.remove(rig.root);
      rig.dispose();
    }
    this.rigs.clear();
    this.cars = [];
    this.remoteTargets.clear();
    this.wheelSpinMap.clear();
  }

  private clearSkidMarks(): void {
    for (let i = 0; i < this.skidMax; i++) {
      _dummy.position.set(0, -50, 0);
      _dummy.scale.set(0.01, 0.01, 0.01);
      _dummy.updateMatrix();
      this.skidMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.skidCursor = 0;
  }

  private spawnCarRig(car: CarPhysicsState, isPlayer: boolean): void {
    const rig = buildCarRig({
      liveryId: car.liveryId,
      contactShadowTex: this.contactShadowTex,
      label: car.name,
      isPlayer,
    });
    rig.setClearcoat(this.visualSettings.clearcoatIntensity);
    setSharedCarbonClearcoat(this.visualSettings.clearcoatIntensity);
    rig.root.position.set(car.x, 0, car.z);
    rig.root.rotation.y = car.heading;
    this.scene.add(rig.root);
    this.rigs.set(car.id, rig);
    this.wheelSpinMap.set(car.id, 0);
  }

  startTitleDemo(trackId: TrackId, liveryId: string): void {
    this.mode = 'title';
    this.phase = 'racing';
    this.paused = false;
    this.playerId = 'local-player';
    this.playerLiveryId = liveryId;
    if (this.track.id !== trackId) {
      this.scene.remove(this.builtTrack.group);
      this.builtTrack.dispose();
      this.track = getTrack(trackId);
      this.builtTrack = buildTrackScene(this.track, this.anisotropy, this.isSoftwareGl);
      this.applyTrackAtmosphere(this.track, this.builtTrack.hdriTexture);
      this.scene.add(this.builtTrack.group);
    }
    this.clearCars();
    this.clearSkidMarks();
    this.bannerText = null;
    this.audio.updateContinuous(false, 0, false, false, false);

    const used = new Set<string>([liveryId]);
    this.cars.push(
      createCarState(this.track, 0, {
        id: this.playerId,
        name: this.playerName,
        liveryId,
        isBot: true,
        isHuman: false,
        difficulty: 'pro',
      }),
    );
    for (let i = 1; i < 6; i++) {
      const liv =
        CAR_LIVERIES.find((l) => !used.has(l.id)) ?? CAR_LIVERIES[i % CAR_LIVERIES.length];
      used.add(liv.id);
      this.cars.push(
        createCarState(this.track, i, {
          id: `demo-${i}`,
          name: BOT_NAMES[i - 1],
          liveryId: liv.id,
          isBot: true,
          isHuman: false,
          difficulty: 'pro',
        }),
      );
    }
    // Spread cars slightly forward so title demo looks instantly dynamic
    this.cars.forEach((c, idx) => {
      c.speed = 24 + (idx % 2) * 3;
      c.vx = Math.sin(c.heading) * c.speed;
      c.vz = Math.cos(c.heading) * c.speed;
      this.spawnCarRig(c, idx === 0);
    });
    this.updateStartLights(0, false);
    this.emitHud();
  }

  startSoloRace(options: {
    trackId: TrackId;
    liveryId: string;
    name: string;
    laps: number;
    difficulty: Difficulty;
    botCount: number;
  }): void {
    this.audio.unlock();
    this.mode = 'solo';
    this.phase = 'countdown';
    this.paused = false;
    this.totalLaps = options.laps;
    this.difficulty = options.difficulty;
    this.playerId = 'local-player';
    this.playerLiveryId = options.liveryId;
    this.playerName = options.name || 'You';
    this.countdownRemainingMs = 3400;
    this.raceElapsedMs = 0;
    this.lastBeepNumber = 4;
    this.bannerText = null;
    this.bannerTimer = 0;
    this.keys.clear();

    if (this.track.id !== options.trackId) {
      this.scene.remove(this.builtTrack.group);
      this.builtTrack.dispose();
      this.track = getTrack(options.trackId);
      this.builtTrack = buildTrackScene(this.track, this.anisotropy, this.isSoftwareGl);
      this.applyTrackAtmosphere(this.track, this.builtTrack.hdriTexture);
      this.scene.add(this.builtTrack.group);
    }
    this.clearCars();
    this.clearSkidMarks();

    const used = new Set<string>([options.liveryId]);
    // Put player at back or middle of grid for exciting overtaking (or front if 1v1)
    const total = Math.max(2, Math.min(6, options.botCount + 1));
    const playerSlot = Math.min(total - 1, Math.floor(total / 2));

    let botIdx = 0;
    for (let slot = 0; slot < total; slot++) {
      if (slot === playerSlot) {
        const car = createCarState(this.track, slot, {
          id: this.playerId,
          name: this.playerName,
          liveryId: options.liveryId,
          isBot: false,
          isHuman: true,
        });
        this.cars.push(car);
        this.spawnCarRig(car, true);
      } else {
        const liv =
          CAR_LIVERIES.find((l) => !used.has(l.id)) ?? CAR_LIVERIES[slot % CAR_LIVERIES.length];
        used.add(liv.id);
        const car = createCarState(this.track, slot, {
          id: `bot-${botIdx + 1}`,
          name: BOT_NAMES[botIdx % BOT_NAMES.length],
          liveryId: liv.id,
          isBot: true,
          isHuman: false,
          difficulty: options.difficulty,
        });
        botIdx++;
        this.cars.push(car);
        this.spawnCarRig(car, false);
      }
    }

    updateStandings(this.cars);
    this.snapCameraToPlayer();
    this.emitHud();
  }

  startMultiplayerRace(options: {
    trackId: TrackId;
    laps: number;
    playerId: string;
    roster: RoomMember[];
    initialCars: CompactCarSnapshot[];
    countdownRemainingMs: number;
  }): void {
    this.audio.unlock();
    this.mode = 'multiplayer';
    this.phase = options.countdownRemainingMs > 0 ? 'countdown' : 'racing';
    this.paused = false;
    this.totalLaps = options.laps;
    this.playerId = options.playerId;
    this.countdownRemainingMs = options.countdownRemainingMs;
    this.raceElapsedMs = 0;
    this.lastBeepNumber = 4;
    this.bannerText = null;
    this.bannerTimer = 0;
    this.keys.clear();

    if (this.track.id !== options.trackId) {
      this.scene.remove(this.builtTrack.group);
      this.builtTrack.dispose();
      this.track = getTrack(options.trackId);
      this.builtTrack = buildTrackScene(this.track, this.anisotropy, this.isSoftwareGl);
      this.applyTrackAtmosphere(this.track, this.builtTrack.hdriTexture);
      this.scene.add(this.builtTrack.group);
    }
    this.clearCars();
    this.clearSkidMarks();

    options.initialCars.forEach((snap, idx) => {
      const meta = options.roster.find((r) => r.id === snap.id);
      const car = createCarState(this.track, idx, {
        id: snap.id,
        name: meta?.name ?? 'Driver',
        liveryId: meta?.liveryId ?? CAR_LIVERIES[idx % CAR_LIVERIES.length].id,
        isBot: meta?.isBot ?? false,
        isHuman: !(meta?.isBot ?? false),
      });
      this.applySnapshotToCar(car, snap);
      this.cars.push(car);
      this.spawnCarRig(car, car.id === this.playerId);
      this.remoteTargets.set(car.id, {
        x: snap.x,
        z: snap.z,
        vx: snap.vx,
        vz: snap.vz,
        heading: snap.h,
        speed: snap.s,
        steerAngle: snap.st,
        driftAngle: snap.da,
        drifting: snap.dr === 1,
        nitro: snap.ni,
        nitroActive: snap.na === 1,
        braking: snap.br === 1,
        onOffroad: snap.of === 1,
        wrongWay: snap.ww === 1,
        lap: snap.la,
        position: snap.po,
        finished: snap.fn === 1,
        finishTime: snap.ft,
        bestLapMs: snap.bl,
        lastLapMs: snap.ll,
        hitFlash: snap.hf,
        boostTimer: snap.bt,
        trackS: snap.ts,
      });
    });

    this.snapCameraToPlayer();
    this.emitHud();
  }

  applyServerSnapshot(payload: {
    phase: RoomPhase;
    countdownRemainingMs: number;
    raceElapsedMs: number;
    cars: CompactCarSnapshot[];
  }): void {
    if (this.mode !== 'multiplayer') return;
    if (this.phase === 'countdown' && payload.phase === 'racing') {
      this.audio.playCountdownBeep(true);
      this.showBanner('GO!', 0.9);
    }
    this.phase = payload.phase;
    this.countdownRemainingMs = payload.countdownRemainingMs;
    this.raceElapsedMs = payload.raceElapsedMs;

    for (const snap of payload.cars) {
      let target = this.remoteTargets.get(snap.id);
      if (!target) {
        target = {
          x: snap.x,
          z: snap.z,
          vx: snap.vx,
          vz: snap.vz,
          heading: snap.h,
          speed: snap.s,
          steerAngle: snap.st,
          driftAngle: snap.da,
          drifting: snap.dr === 1,
          nitro: snap.ni,
          nitroActive: snap.na === 1,
          braking: snap.br === 1,
          onOffroad: snap.of === 1,
          wrongWay: snap.ww === 1,
          lap: snap.la,
          position: snap.po,
          finished: snap.fn === 1,
          finishTime: snap.ft,
          bestLapMs: snap.bl,
          lastLapMs: snap.ll,
          hitFlash: snap.hf,
          boostTimer: snap.bt,
          trackS: snap.ts,
        };
        this.remoteTargets.set(snap.id, target);
      } else {
        target.x = snap.x;
        target.z = snap.z;
        target.vx = snap.vx;
        target.vz = snap.vz;
        target.heading = snap.h;
        target.speed = snap.s;
        target.steerAngle = snap.st;
        target.driftAngle = snap.da;
        target.drifting = snap.dr === 1;
        target.nitro = snap.ni;
        target.nitroActive = snap.na === 1;
        target.braking = snap.br === 1;
        target.onOffroad = snap.of === 1;
        target.wrongWay = snap.ww === 1;
        target.lap = snap.la;
        target.position = snap.po;
        target.finished = snap.fn === 1;
        target.finishTime = snap.ft;
        target.bestLapMs = snap.bl;
        target.lastLapMs = snap.ll;
        target.hitFlash = snap.hf;
        target.boostTimer = snap.bt;
        target.trackS = snap.ts;
      }
    }
  }

  handleServerEvent(
    ev:
      | { kind: 'collision'; x: number; z: number; intensity: number }
      | { kind: 'lap'; carId: string; lap: number; lapMs: number }
      | { kind: 'finish'; carId: string; position: number; finishTimeMs: number }
      | { kind: 'boost'; carId: string },
  ): void {
    if (ev.kind === 'collision') {
      this.spawnSparks(ev.x, ev.z, Math.ceil(6 + ev.intensity * 10));
      const p = this.cars.find((c) => c.id === this.playerId);
      if (p) {
        const dist = Math.hypot(p.x - ev.x, p.z - ev.z);
        if (dist < 14) {
          this.camShake = Math.max(this.camShake, ev.intensity * 0.55);
          this.audio.playCollision(ev.intensity);
        }
      }
    } else if (ev.kind === 'lap' && ev.carId === this.playerId) {
      const isFinal = ev.lap === this.totalLaps;
      this.audio.playLapChime(isFinal);
      this.showBanner(isFinal ? 'FINAL LAP' : `LAP ${ev.lap}`, 1.6);
    } else if (ev.kind === 'boost' && ev.carId === this.playerId) {
      this.audio.playBoostPad();
    } else if (ev.kind === 'finish' && ev.carId === this.playerId) {
      this.audio.playFinishFanfare(ev.position === 1);
      this.showBanner(ev.position === 1 ? 'VICTORY' : `FINISHED P${ev.position}`, 2.5);
    }
  }

  private applySnapshotToCar(car: CarPhysicsState, snap: CompactCarSnapshot): void {
    car.x = snap.x;
    car.z = snap.z;
    car.vx = snap.vx;
    car.vz = snap.vz;
    car.heading = snap.h;
    car.speed = snap.s;
    car.steerAngle = snap.st;
    car.driftAngle = snap.da;
    car.drifting = snap.dr === 1;
    car.nitro = snap.ni;
    car.nitroActive = snap.na === 1;
    car.braking = snap.br === 1;
    car.onOffroad = snap.of === 1;
    car.wrongWay = snap.ww === 1;
    car.lap = snap.la;
    car.position = snap.po;
    car.finished = snap.fn === 1;
    car.finishTime = snap.ft;
    car.bestLapMs = snap.bl;
    car.lastLapMs = snap.ll;
    car.hitFlash = snap.hf;
    car.boostTimer = snap.bt;
    car.trackS = snap.ts;
  }

  private showBanner(text: string, seconds: number): void {
    this.bannerText = text;
    this.bannerTimer = seconds;
  }

  private readLocalInput(): InputState {
    return {
      throttle:
        this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchInput.throttle,
      brake:
        this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchInput.brake,
      left:
        this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchInput.left,
      right:
        this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchInput.right,
      drift:
        this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchInput.drift,
      nitro: this.keys.has('Space') || this.touchInput.nitro,
    };
  }

  private snapCameraToPlayer(): void {
    const p = this.cars.find((c) => c.id === this.playerId) ?? this.cars[0];
    if (!p) return;
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    this.camPos.set(p.x - fx * 11.5, 5.4, p.z - fz * 11.5);
    this.camLook.set(p.x + fx * 6, 1.3, p.z + fz * 6);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  private updateStartLights(countdownMs: number, isRacing: boolean): void {
    const lights = this.builtTrack.startLights;
    if (lights.length < 5) return;
    if (isRacing) {
      for (const l of lights) {
        l.emissive.setHex(0x22c55e);
        l.emissiveIntensity = this.raceElapsedMs < 2400 ? 1.8 : 0.12;
      }
      return;
    }
    const litCount =
      countdownMs <= 0 ? 0 : Math.min(5, Math.ceil(((3400 - countdownMs) / 3000) * 5));
    for (let i = 0; i < 5; i++) {
      lights[i].emissive.setHex(0xef4444);
      lights[i].emissiveIntensity = i < litCount ? 1.8 : 0.08;
    }
  }

  private spawnParticle(
    kind: 'smoke' | 'spark' | 'dust' | 'ember',
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale: number,
    maxAge: number,
  ): void {
    for (let i = 0; i < this.particleCount; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.kind = kind;
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = vx;
        p.vy = vy;
        p.vz = vz;
        p.age = 0;
        p.maxAge = maxAge;
        p.scale = scale;
        return;
      }
    }
  }

  private spawnSparks(x: number, z: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 9;
      this.spawnParticle(
        'spark',
        x,
        0.75 + Math.random() * 0.4,
        z,
        Math.cos(a) * spd,
        2.5 + Math.random() * 4.5,
        Math.sin(a) * spd,
        0.55 + Math.random() * 0.4,
        0.25 + Math.random() * 0.2,
      );
    }
  }

  private stampSkidMark(x: number, z: number, heading: number): void {
    _dummy.position.set(x, 0.04, z);
    _dummy.rotation.set(0, heading, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    this.skidMesh.setMatrixAt(this.skidCursor, _dummy.matrix);
    this.skidCursor = (this.skidCursor + 1) % this.skidMax;
    this.skidMesh.instanceMatrix.needsUpdate = true;
  }

  private handleLocalEvents(events: PhysicsEvent[]): void {
    for (const ev of events) {
      if (ev.kind === 'collision' && ev.x !== undefined && ev.z !== undefined) {
        this.spawnSparks(ev.x, ev.z, Math.ceil(6 + (ev.intensity ?? 0.5) * 8));
        if (this.mode === 'solo') {
          const p = this.cars.find((c) => c.id === this.playerId);
          if (p && Math.hypot(p.x - ev.x, p.z - ev.z) < 12) {
            this.camShake = Math.max(this.camShake, (ev.intensity ?? 0.5) * 0.55);
            if ((ev.intensity ?? 0) > 0.55) {
              this.hitstopTimer = 0.032; // subtle arcade impact punch
            }
            this.audio.playCollision(ev.intensity ?? 0.5);
          }
        }
      } else if (ev.kind === 'boost' && ev.carId === this.playerId && this.mode === 'solo') {
        this.audio.playBoostPad();
      } else if (ev.kind === 'lap' && ev.carId === this.playerId && this.mode === 'solo') {
        const isFinal = ev.lap === this.totalLaps;
        this.audio.playLapChime(isFinal);
        this.showBanner(isFinal ? 'FINAL LAP' : `LAP ${ev.lap}`, 1.6);
      } else if (ev.kind === 'finish' && ev.carId === this.playerId && this.mode === 'solo') {
        this.phase = 'finished';
        this.audio.playFinishFanfare(ev.position === 1);
        this.showBanner(ev.position === 1 ? 'VICTORY' : `FINISHED P${ev.position}`, 2.5);
        this.audio.updateContinuous(false, 0, false, false, false);
        updateStandings(this.cars);
        const sorted = [...this.cars].sort((a, b) => a.position - b.position);
        const leaderFinish =
          sorted.find((c) => c.finished && c.finishTime !== null)?.finishTime ?? null;
        this.onSoloResults(
          sorted.map((c) => ({
            id: c.id,
            name: c.name,
            liveryId: c.liveryId,
            isBot: c.isBot,
            position: c.position,
            finished: c.finished,
            finishTimeMs: c.finishTime,
            bestLapMs: c.bestLapMs,
            gapMs:
              c.finished && c.finishTime !== null && leaderFinish !== null
                ? Math.max(0, c.finishTime - leaderFinish)
                : null,
          })),
        );
      }
    }
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const dt = Math.min(rawDt, 0.05);

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerText = null;
    }
    this.camShake = Math.max(0, this.camShake - dt * 2.2);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
    } else if (!this.paused) {
      this.updateSimulation(dt);
    }

    this.updateCarRigs(dt);
    this.updateParticles(dt);
    this.updateCamera(dt);
    this.builtTrack.updateVolumetrics(
      now * 0.001,
      this.visualSettings.volumetricFog,
      this.visualSettings.planarReflection,
      this.visualSettings.ambientOcclusion,
      this.visualSettings.clearcoatIntensity,
    );

    if (this.postFx && !this.isSoftwareGl) {
      // Dynamic Depth of Field focus distance tracks the player car precisely
      const focusTarget = this.cars.find((c) => c.id === this.playerId) ?? this.cars[0];
      if (focusTarget) {
        _vecA.set(focusTarget.x, 1.1, focusTarget.z);
        const dist = this.camera.position.distanceTo(_vecA);
        const isTitle = this.mode === 'title';
        this.postFx.setFocus(
          dist,
          isTitle ? 0.00028 : 0.00014,
          isTitle ? 0.006 : 0.0038,
        );
      }
      this.postFx.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.hudAccum += dt;
    if (this.hudAccum >= 0.065) {
      this.hudAccum = 0;
      this.emitHud();
    }

    this.scheduleNextFrame();
  }

  private updateSimulation(dt: number): void {
    const input = this.readLocalInput();

    if (this.mode === 'title' || this.mode === 'solo') {
      // Countdown progression in solo
      if (this.mode === 'solo' && this.phase === 'countdown') {
        this.countdownRemainingMs = Math.max(0, this.countdownRemainingMs - dt * 1000);
        const num = Math.ceil(this.countdownRemainingMs / 1000);
        if (num < this.lastBeepNumber && num >= 1 && num <= 3) {
          this.lastBeepNumber = num;
          this.audio.playCountdownBeep(false);
        }
        if (this.countdownRemainingMs <= 0) {
          this.phase = 'racing';
          this.raceElapsedMs = 0;
          this.audio.playCountdownBeep(true);
          this.showBanner('GO!', 0.9);
        }
      } else if (this.mode === 'solo' && this.phase === 'racing') {
        this.raceElapsedMs += dt * 1000;
      }

      const canDrive = this.mode === 'title' || this.phase === 'racing';
      const fixedStep = 0.02;
      this.simAccum = Math.min(this.simAccum + dt, 0.08);
      const events: PhysicsEvent[] = [];

      while (this.simAccum >= fixedStep) {
        this.simAccum -= fixedStep;
        for (const car of this.cars) {
          const carInput = car.isBot
            ? computeBotInput(this.track, car, this.cars, fixedStep, this.difficulty)
            : car.id === this.playerId
              ? input
              : EMPTY_INPUT;
          stepCarPhysics(
            this.track,
            car,
            carInput,
            fixedStep,
            this.raceElapsedMs,
            this.totalLaps,
            canDrive,
            events,
          );
        }
        resolveCarCollisions(this.cars, events);
        updateStandings(this.cars);
      }

      this.handleLocalEvents(events);
      this.updateStartLights(this.countdownRemainingMs, this.phase === 'racing');

      const player = this.cars.find((c) => c.id === this.playerId);
      if (player && this.mode === 'solo' && this.phase !== 'finished') {
        this.audio.updateContinuous(
          true,
          Math.abs(player.speed) / 46,
          player.drifting,
          player.nitroActive || player.boostTimer > 0,
          player.onOffroad,
        );
      }
    } else if (this.mode === 'multiplayer') {
      // Send local input to server at 25 Hz
      this.netInputAccum += dt;
      if (this.netInputAccum >= 0.04) {
        this.netInputAccum = 0;
        this.inputSeq++;
        this.onSendInput?.(input, this.inputSeq);
      }

      if (this.phase === 'countdown') {
        const num = Math.ceil(this.countdownRemainingMs / 1000);
        if (num < this.lastBeepNumber && num >= 1 && num <= 3) {
          this.lastBeepNumber = num;
          this.audio.playCountdownBeep(false);
        }
      }

      // Smooth interpolation + light local extrapolation for all cars
      const smooth = 1 - Math.exp(-14 * dt);
      for (const car of this.cars) {
        const t = this.remoteTargets.get(car.id);
        if (!t) continue;
        // Extrapolate slightly with server velocity so motion stays silky at 60fps
        const predX = t.x + t.vx * 0.03;
        const predZ = t.z + t.vz * 0.03;
        car.x += (predX - car.x) * smooth;
        car.z += (predZ - car.z) * smooth;

        let dh = t.heading - car.heading;
        while (dh > Math.PI) dh -= Math.PI * 2;
        while (dh < -Math.PI) dh += Math.PI * 2;
        car.heading += dh * smooth;

        car.vx = t.vx;
        car.vz = t.vz;
        car.speed += (t.speed - car.speed) * smooth;
        car.steerAngle += (t.steerAngle - car.steerAngle) * smooth;
        car.driftAngle += (t.driftAngle - car.driftAngle) * smooth;
        car.drifting = t.drifting;
        car.nitro = t.nitro;
        car.nitroActive = t.nitroActive;
        car.braking = t.braking;
        car.onOffroad = t.onOffroad;
        car.wrongWay = t.wrongWay;
        car.lap = t.lap;
        car.position = t.position;
        car.finished = t.finished;
        car.finishTime = t.finishTime;
        car.bestLapMs = t.bestLapMs;
        car.lastLapMs = t.lastLapMs;
        car.hitFlash = Math.max(0, t.hitFlash);
        car.boostTimer = t.boostTimer;
        car.trackS = t.trackS;
      }

      this.updateStartLights(this.countdownRemainingMs, this.phase === 'racing');

      const player = this.cars.find((c) => c.id === this.playerId);
      if (player && this.phase !== 'finished') {
        this.audio.updateContinuous(
          true,
          Math.abs(player.speed) / 46,
          player.drifting,
          player.nitroActive || player.boostTimer > 0,
          player.onOffroad,
        );
      } else {
        this.audio.updateContinuous(false, 0, false, false, false);
      }
    }
  }

  private updateCarRigs(dt: number): void {
    const nowSec = performance.now() * 0.001;
    for (const car of this.cars) {
      const rig = this.rigs.get(car.id);
      if (!rig) continue;

      rig.root.position.set(car.x, 0, car.z);
      rig.root.rotation.y = car.heading + car.driftAngle;

      // Subtle body roll & pitch for weight feel
      const targetRoll = -car.steerAngle * Math.min(1, Math.abs(car.speed) / 28) * 0.14;
      const targetPitch = car.braking ? 0.05 : car.nitroActive ? -0.055 : 0;
      rig.bodyPivot.rotation.z += (targetRoll - rig.bodyPivot.rotation.z) * Math.min(1, dt * 10);
      rig.bodyPivot.rotation.x += (targetPitch - rig.bodyPivot.rotation.x) * Math.min(1, dt * 10);

      // Front wheel steering & wheel spin
      rig.wheelPivots.fl.rotation.y = car.steerAngle;
      rig.wheelPivots.fr.rotation.y = car.steerAngle;
      const prevSpin = this.wheelSpinMap.get(car.id) ?? 0;
      const nextSpin = prevSpin + car.speed * dt * 2.2;
      this.wheelSpinMap.set(car.id, nextSpin);
      for (const w of rig.wheelSpins) {
        w.rotation.x = nextSpin;
      }

      // Reactive brake lights
      rig.brakeMat.emissiveIntensity = car.braking ? 2.4 : 0.4;

      // Nitro exhaust flames + streaming plasma ember particles
      const boosting = car.nitroActive || car.boostTimer > 0;
      rig.flameLeft.visible = boosting;
      rig.flameRight.visible = boosting;
      if (boosting) {
        const flicker = 0.85 + Math.sin(nowSec * 55 + car.x) * 0.25;
        rig.flameLeft.scale.set(1, 1, flicker);
        rig.flameRight.scale.set(1, 1, flicker * 1.05);
        if (Math.random() < 0.85) {
          const fxB = Math.sin(car.heading);
          const fzB = Math.cos(car.heading);
          const rxB = -fzB;
          const rzB = fxB;
          const side = Math.random() > 0.5 ? 0.36 : -0.36;
          this.spawnParticle(
            'ember',
            car.x - fxB * 2.5 + rxB * side,
            0.38,
            car.z - fzB * 2.5 + rzB * side,
            -fxB * 6 + (Math.random() - 0.5) * 2.5,
            0.4 + Math.random() * 1.2,
            -fzB * 6 + (Math.random() - 0.5) * 2.5,
            0.9,
            0.28,
          );
        }
      }

      // Hit flash pulse
      rig.paintMat.emissive.setHex(car.hitFlash > 0.05 ? 0xffffff : 0x000000);
      rig.paintMat.emissiveIntensity = car.hitFlash * 0.55;

      // Tire smoke, skid marks, and off-road dust
      const fx = Math.sin(car.heading);
      const fz = Math.cos(car.heading);
      const rx = -fz;
      const rz = fx;
      if (car.drifting && Math.abs(car.speed) > 10 && Math.random() < 0.72) {
        for (const side of [-0.95, 0.95]) {
          const wx = car.x - fx * 1.32 + rx * side;
          const wz = car.z - fz * 1.32 + rz * side;
          this.stampSkidMark(wx, wz, car.heading);
          this.spawnParticle(
            'smoke',
            wx,
            0.28,
            wz,
            (Math.random() - 0.5) * 1.6,
            0.8 + Math.random() * 1.1,
            (Math.random() - 0.5) * 1.6,
            0.75 + Math.random() * 0.5,
            0.48,
          );
        }
      } else if (car.onOffroad && Math.abs(car.speed) > 8 && Math.random() < 0.45) {
        this.spawnParticle(
          'dust',
          car.x - fx * 1.5 + (Math.random() - 0.5) * 1.6,
          0.32,
          car.z - fz * 1.5 + (Math.random() - 0.5) * 1.6,
          (Math.random() - 0.5) * 2.2,
          1.2 + Math.random() * 1.2,
          (Math.random() - 0.5) * 2.2,
          0.85,
          0.52,
        );
      }
    }
  }

  private updateParticles(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < this.particleCount; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.particlePositions[i * 3 + 1] = -80;
        continue;
      }
      if (p.kind === 'spark') {
        p.vy -= 16 * dt;
        if (p.y < 0.08 && p.vy < 0) {
          p.y = 0.08;
          p.vy *= -0.45; // crisp tarmac spark bounce
          p.vx *= 0.8;
          p.vz *= 0.8;
        }
      } else if (p.kind === 'ember') {
        p.vx *= 0.92;
        p.vz *= 0.92;
        p.vy += 0.6 * dt;
      } else {
        p.vx *= 0.95;
        p.vz *= 0.95;
        p.vy += 0.35 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const life = 1 - p.age / p.maxAge;
      this.particlePositions[i * 3] = p.x;
      this.particlePositions[i * 3 + 1] = p.y;
      this.particlePositions[i * 3 + 2] = p.z;

      if (p.kind === 'spark') {
        _color.setRGB(1.0 * life, 0.78 * life, 0.22 * life);
      } else if (p.kind === 'ember') {
        _color.setRGB(0.25 + 0.75 * (1 - life), 0.78 * life, 1.0 * life);
      } else if (p.kind === 'dust') {
        const dHex = this.track.id === 'canyon' ? 0xd99662 : 0xb8ad92;
        _color.setHex(dHex).multiplyScalar(0.65 + 0.35 * life);
      } else {
        const s = 0.72 + 0.28 * life;
        _color.setRGB(s, s, s * 1.02);
      }
      this.particleColors[i * 3] = _color.r;
      this.particleColors[i * 3 + 1] = _color.g;
      this.particleColors[i * 3 + 2] = _color.b;
    }
    if (anyChanged) {
      (this.particleGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }

    // Gently drift ambient sunlit motes through volumetric light shafts
    if (this.ambientMotes.visible) {
      const mPos = this.ambientMotePositions;
      for (let i = 0; i < mPos.length; i += 3) {
        mPos[i] += 0.55 * dt;
        mPos[i + 1] += Math.sin(performance.now() * 0.0005 + i) * 0.22 * dt;
        if (mPos[i] > 170) mPos[i] = -170;
      }
      (this.ambientMotes.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  private updateCamera(dt: number): void {
    const targetCar = this.cars.find((c) => c.id === this.playerId) ?? this.cars[0];
    if (!targetCar) return;

    const fx = Math.sin(targetCar.heading);
    const fz = Math.cos(targetCar.heading);
    const speedRatio = Math.min(1.4, Math.abs(targetCar.speed) / 46);

    if (this.mode === 'title') {
      // Sweeping heroic broadcast camera orbiting the live demo race
      this.titleCamAngle += dt * 0.22;
      const radius = 15.5;
      const desiredX = targetCar.x + Math.sin(this.titleCamAngle + targetCar.heading + 2.4) * radius;
      const desiredZ = targetCar.z + Math.cos(this.titleCamAngle + targetCar.heading + 2.4) * radius;
      _vecA.set(desiredX, 5.8 + Math.sin(this.titleCamAngle * 1.4) * 1.2, desiredZ);
      _vecB.set(targetCar.x + fx * 3, 1.2, targetCar.z + fz * 3);
      const damp = 1 - Math.exp(-3.5 * dt);
      this.camPos.lerp(_vecA, damp);
      this.camLook.lerp(_vecB, damp);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 54, 4, dt);
      this.camera.updateProjectionMatrix();
    } else if (this.cameraMode === 'hood') {
      _vecA.set(targetCar.x + fx * 0.65, 1.72, targetCar.z + fz * 0.65);
      _vecB.set(targetCar.x + fx * 18, 1.25, targetCar.z + fz * 18);
      this.camPos.copy(_vecA);
      this.camLook.copy(_vecB);
      const targetFov = 68 + speedRatio * 10 + (targetCar.nitroActive ? 9 : 0);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
      this.camera.updateProjectionMatrix();
    } else if (this.cameraMode === 'overhead') {
      _vecA.set(targetCar.x - fx * 6, 36, targetCar.z - fz * 6);
      _vecB.set(targetCar.x + fx * 7, 0.5, targetCar.z + fz * 7);
      const damp = 1 - Math.exp(-6 * dt);
      this.camPos.lerp(_vecA, damp);
      this.camLook.lerp(_vecB, damp);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 52, 5, dt);
      this.camera.updateProjectionMatrix();
    } else {
      // Dynamic third-person chase camera with boost FOV kick
      const dist = 10.6 + speedRatio * 2.2 + (targetCar.nitroActive ? 1.5 : 0);
      _vecA.set(targetCar.x - fx * dist, 4.9 + speedRatio * 0.55, targetCar.z - fz * dist);
      _vecB.set(targetCar.x + fx * 7.5, 1.25, targetCar.z + fz * 7.5);
      const damp = 1 - Math.exp(-7.5 * dt);
      this.camPos.lerp(_vecA, damp);
      this.camLook.lerp(_vecB, damp);
      const targetFov = 60 + speedRatio * 9 + (targetCar.nitroActive || targetCar.boostTimer > 0 ? 10 : 0);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
      this.camera.updateProjectionMatrix();
    }

    const shakeX = (Math.random() - 0.5) * this.camShake;
    const shakeY = (Math.random() - 0.5) * this.camShake * 0.7;
    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.lookAt(this.camLook);
  }

  private emitHud(): void {
    const player = this.cars.find((c) => c.id === this.playerId) ?? this.cars[0];
    const speedKmh = player ? Math.round(Math.abs(player.speed) * SPEED_TO_KMH) : 0;
    const gear = player
      ? player.speed < -0.5
        ? 0
        : Math.min(6, Math.max(1, Math.floor((Math.abs(player.speed) / 46) * 5) + 1))
      : 1;

    const dots: HudCarDot[] = this.cars.map((c) => {
      const liv = CAR_LIVERIES.find((l) => l.id === c.liveryId) ?? CAR_LIVERIES[0];
      return {
        id: c.id,
        x: c.x,
        z: c.z,
        color: liv.body,
        isPlayer: c.id === this.playerId,
      };
    });

    this.onHud({
      mode: this.mode,
      phase: this.phase,
      paused: this.paused,
      speedKmh,
      gear,
      nitro: Math.round(player?.nitro ?? 0),
      nitroActive: Boolean(player?.nitroActive || (player?.boostTimer ?? 0) > 0),
      drifting: Boolean(player?.drifting),
      wrongWay: Boolean(player?.wrongWay),
      onOffroad: Boolean(player?.onOffroad),
      position: player?.position ?? 1,
      totalCars: Math.max(1, this.cars.length),
      lap: player?.lap ?? 1,
      totalLaps: this.totalLaps,
      raceElapsedMs: this.raceElapsedMs,
      bestLapMs: player?.bestLapMs ?? null,
      lastLapMs: player?.lastLapMs ?? null,
      countdownSeconds:
        this.phase === 'countdown' ? Math.max(0, Math.ceil(this.countdownRemainingMs / 1000)) : 0,
      bannerText: this.bannerText,
      cameraMode: this.cameraMode,
      muted: this.audio.isMuted(),
      dots,
    });
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }

    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)
    ) {
      e.preventDefault();
    }

    this.audio.unlock();
    this.keys.add(e.code);

    if (e.repeat) return;
    if (e.code === 'KeyC' && this.mode !== 'title') {
      this.cycleCamera();
    } else if (e.code === 'KeyM') {
      this.toggleMute();
    } else if (e.code === 'KeyR' && this.phase === 'racing') {
      if (this.mode === 'solo') {
        const p = this.cars.find((c) => c.id === this.playerId);
        if (p) resetCarToTrack(this.track, p);
      } else if (this.mode === 'multiplayer') {
        this.onSendReset?.();
      }
    } else if (e.code === 'Escape' && this.mode === 'solo' && this.phase !== 'finished') {
      this.togglePause();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.touchInput = { ...EMPTY_INPUT };
  };

  private onResize = (): void => {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.postFx?.setSize(w, h);
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.onResize);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    this.clearCars();
    this.builtTrack.dispose();
    this.particleGeo.dispose();
    (this.particlePoints.material as THREE.Material).dispose();
    this.ambientMotes.geometry.dispose();
    (this.ambientMotes.material as THREE.Material).dispose();
    this.softParticleTex.dispose();
    this.contactShadowTex.dispose();
    this.postFx?.dispose();
    this.envRenderTarget?.dispose();
    this.pmremGenerator.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
