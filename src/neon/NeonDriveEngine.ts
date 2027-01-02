import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { NeonAudioEngine } from './audio.ts';
import { buildPlayerSupercar, type PlayerCarRig } from './carModel.ts';
import {
  CITY_MAP,
  LANE_OFFSET_INNER,
  LANE_OFFSET_OUTER,
  computeRoutes,
  findNearestRoad,
  getCompassLabel,
  getEdgeDeckY,
  getRegionDisplayName,
  sampleGroundHeight,
  sampleGroundInfo,
  type MapEdge,
} from './cityMap.ts';
import { buildOpenCity, type OpenCityEnvironment } from './openCityBuilder.ts';
import { createNeonPostFx, type NeonPostFx } from './postFx.ts';
import { createGlowSpriteTexture, createSplashRingTexture } from './textures.ts';
import { buildTrafficVehicle, type TrafficMesh } from './trafficModels.ts';
import {
  EMPTY_CONTROLS,
  type BiomeId,
  type CameraView,
  type GameScreen,
  type GameSettings,
  type GraphicsQuality,
  type HudSnapshot,
  type InputControls,
  type PaintId,
  type SurfaceType,
  type TimeOfDay,
  type TrafficKind,
} from './types.ts';

interface TrafficEntity {
  active: boolean;
  edge: MapEdge;
  dir: 1 | -1; // 1 = from -> to, -1 = to -> from
  distAlong: number; // meters from travel start node
  laneOffset: number; // positive right-hand offset from centerline
  x: number;
  z: number;
  speedMs: number;
  vx: number; // world X velocity m/s
  vz: number; // world Z velocity m/s
  bumpVx: number; // temporary post-collision lateral/long impulse velocity
  bumpVz: number;
  yaw: number; // rightward heading rad (0 = North -Z, +PI/2 = East +X)
  yawRate: number;
  mass: number;
  wheelRadius: number;
  mesh: TrafficMesh;
  collisionCooldown: number;
}

interface SparkItem {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface SplashItem {
  x: number;
  z: number;
  age: number;
  maxAge: number;
  scale: number;
}

const MAX_RAIN = 760;
const MAX_SPARKS = 140;
const MAX_SPLASHES = 36;
const POOL_SIZE = 20;
const TRAFFIC_KINDS: TrafficKind[] = ['taxi', 'sedan', 'sedan', 'suv', 'suv', 'sports', 'truck'];
const START_X = 1750;
const START_Z = 1220;
const SURFACE_MU: Record<SurfaceType, number> = {
  asphalt: 1.08,
  runway: 1.07,
  bridge: 1.05,
  grass: 0.86,
  dirt: 0.82,
  sand: 0.74,
};
const SURFACE_ROLL: Record<SurfaceType, number> = {
  asphalt: 0.014,
  runway: 0.013,
  bridge: 0.014,
  grass: 0.036,
  dirt: 0.044,
  sand: 0.062,
};

// Real SI-unit physical constants for the AWD high-grip asphalt supercar
const GRAVITY = 9.81; // m/s^2
const AIR_DENSITY = 1.225; // kg/m^3
const CAR_MASS = 1480; // kg
const CAR_IZ = 2650; // yaw moment of inertia kg*m^2
const WHEELBASE_F = 1.24; // CoG to front axle (m)
const WHEELBASE_R = 1.44; // CoG to rear axle (m)
const WHEELBASE = WHEELBASE_F + WHEELBASE_R; // 2.68 m
const CG_HEIGHT = 0.44; // m
const WHEEL_RADIUS = 0.34; // m
const FRONTAL_AREA = 1.98; // m^2
const DRAG_COEFF = 0.33; // Cd
const ROLL_RESIST = 0.014; // Crr on dry asphalt
const MU_ROAD = 1.08; // high-grip dry asphalt friction coefficient (ignores water slip)
const DOWNFORCE_AREA = 0.62; // effective Cl*A (m^2)
const GEAR_RATIOS = [3.42, 2.25, 1.62, 1.24, 0.98, 0.80];
const REVERSE_RATIO = 3.25;
const MAX_REVERSE_MS = 11.8; // ~42.5 km/h top reverse speed
const FINAL_DRIVE = 3.85;
const DRIVETRAIN_EFF = 0.88;
const IDLE_RPM = 950;
const REDLINE_RPM = 7800;

const TRAFFIC_MASS_KG: Record<TrafficKind, number> = {
  sports: 1380,
  sedan: 1450,
  taxi: 1580,
  suv: 2250,
  truck: 12000,
};

const TRAFFIC_WHEEL_RADIUS: Record<TrafficKind, number> = {
  sports: 0.34,
  sedan: 0.33,
  taxi: 0.33,
  suv: 0.39,
  truck: 0.50,
};

const TRAFFIC_BASE_SPEED: Record<TrafficKind, number> = {
  sports: 28,
  sedan: 22,
  taxi: 20,
  suv: 21,
  truck: 17,
};

export class NeonDriveEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmrem: THREE.PMREMGenerator;
  private envRt: THREE.WebGLRenderTarget | null = null;
  private isSoftwareGl: boolean;
  private anisotropy: number;

  private hemiLight: THREE.HemisphereLight;
  private moonKey: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private amberFill: THREE.DirectionalLight;
  private city: OpenCityEnvironment;
  private playerCar: PlayerCarRig;
  private postFx: NeonPostFx | null = null;
  private audio = new NeonAudioEngine();

  private trafficPool: TrafficEntity[] = [];
  private trafficGroup = new THREE.Group();

  // Subtle 3D GPS destination beacon
  private waypointGroup = new THREE.Group();
  private waypointBeaconMesh: THREE.Mesh;
  private waypointRingMesh: THREE.Mesh;

  // Rain streaks (world box around player)
  private rainPositions: Float32Array;
  private rainSeeds: Float32Array;
  private rainGeo: THREE.BufferGeometry;
  private rainMat: THREE.LineBasicMaterial;
  private rainLines: THREE.LineSegments;
  private activeRainCount = MAX_RAIN;

  // Water splashes around player
  private splashes: SplashItem[] = [];
  private splashMesh: THREE.InstancedMesh;
  private splashDummy = new THREE.Object3D();

  // Collision spark pool
  private sparks: SparkItem[] = [];
  private sparkPositions: Float32Array;
  private sparkGeo: THREE.BufferGeometry;
  private sparkPoints: THREE.Points;

  // Game state
  private screen: GameScreen = 'menu';
  private settings: GameSettings;
  private paintId: PaintId;
  private bestDistanceM = 0;
  private bestScore = 0;

  // True 3D open-world player state (starts on LS Grand Blvd facing Downtown skyline)
  private playerX = START_X;
  private playerY = 3.0;
  private playerZ = START_Z;
  private slopePitch = 0;
  private slopeRoll = 0;
  private currentBiome: BiomeId = 'los_santos';
  private currentSurface: SurfaceType = 'asphalt';
  private currentRegionName = 'Los Santos · Downtown';
  private vLong = 0; // body-frame forward speed (m/s)
  private vLat = 0; // body-frame rightward speed (m/s)
  private worldVx = 0; // world X velocity m/s
  private worldVz = 0; // world Z velocity m/s
  private yaw = 0; // rightward heading rad (0 = North -Z, +PI/2 = East +X)
  private yawRate = 0; // rad/s
  private aLong = 0;
  private aLat = 0;
  private gLong = 0;
  private gLat = 0;
  private gripUsage = 0;
  private gear = 1;
  private engineRpm = IDLE_RPM;
  private speedKmh = 0;
  private maxSpeedKmh = 0;
  private distanceM = 0;
  private score = 0;
  private nitro = 100;
  private nitroActive = false;
  private wasNitroActive = false;
  private steerAngle = 0;
  private bodyRoll = 0;
  private rollVel = 0;
  private bodyPitch = 0;
  private pitchVel = 0;
  private suspensionHeave = 0;
  private heaveVel = 0;
  private wheelSpin = 0;
  private absActive = false;
  private tcsActive = false;
  private escActive = false;
  private throttleInput = 0;
  private brakeInput = 0;
  private shiftDipTimer = 0;
  private cameraView: CameraView = 'chase';
  private camShake = 0;
  private nearMissText: string | null = null;
  private nearMissTimer = 0;
  private tripTimeSec = 0;
  private contacts = 0;
  private saveAccum = 0;
  private currentStreet = 'Central Blvd';
  private waypointNodeId: string | null = null;
  private waypointLabel: string | null = null;
  private waypointRouteIds: string[] = [];

  // Garage orbit controls
  private garageYaw = 2.55;
  private garageTargetYaw = 2.55;
  private garagePitch = 0.24;
  private garageTargetPitch = 0.24;
  private garageDragging = false;
  private lastDragX = 0;
  private lastDragY = 0;

  // Camera smoothing
  private camPos = new THREE.Vector3(START_X, 6.2, START_Z + 8);
  private camLook = new THREE.Vector3(START_X, 4.4, START_Z - 26);

  // Inputs
  private keys = new Set<string>();
  private touchControls: InputControls = { ...EMPTY_CONTROLS };

  // Loop & perf
  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private elapsedSec = 0;
  private hudAccum = 0;
  private avgFrameMs = 16.6;
  private effectiveQuality: Exclude<GraphicsQuality, 'auto'> = 'high';
  private resizeObserver: ResizeObserver;

  private onHud: (hud: HudSnapshot) => void;
  private onNewBest?: (bestDist: number, bestScore: number) => void;

  constructor(
    container: HTMLElement,
    initial: {
      paintId: PaintId;
      settings: GameSettings;
      bestDistanceM: number;
      bestScore: number;
    },
    callbacks: {
      onHud: (hud: HudSnapshot) => void;
      onGameOver?: (hud: HudSnapshot) => void;
      onNewBest?: (bestDist: number, bestScore: number) => void;
    },
  ) {
    this.container = container;
    this.paintId = initial.paintId;
    this.settings = { ...initial.settings };
    this.bestDistanceM = initial.bestDistanceM;
    this.bestScore = initial.bestScore;
    this.onHud = callbacks.onHud;
    this.onNewBest = callbacks.onNewBest;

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
    const isMobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
    this.effectiveQuality =
      this.settings.quality === 'auto'
        ? this.isSoftwareGl
          ? 'low'
          : isMobile
            ? 'medium'
            : 'high'
        : this.settings.quality;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const dpr = this.isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio || 1, this.effectiveQuality === 'high' ? 2 : 1.5);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xc28a6b);
    this.scene.fog = new THREE.FogExp2(0xbd8d74, 0.00072);

    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.2, 4200);

    // Build massive 6 km × 6 km multi-biome open world
    this.city = buildOpenCity(
      this.anisotropy,
      this.isSoftwareGl,
      this.settings.wetReflections && this.effectiveQuality !== 'low',
    );
    this.scene.add(this.city.group);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    try {
      this.envRt = this.pmrem.fromEquirectangular(this.city.hdriTexture);
      this.scene.environment = this.envRt.texture;
    } catch {
      this.envRt = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.envRt.texture;
    }

    // Dynamic lighting rig (updated by time-of-day preset)
    this.hemiLight = new THREE.HemisphereLight(0xa3b5cc, 0x3b352d, 1.15);
    this.scene.add(this.hemiLight);

    this.moonKey = new THREE.DirectionalLight(0xffd2a0, 1.9);
    this.moonKey.position.set(this.playerX + 80, 95, this.playerZ + 60);
    this.moonKey.castShadow = !this.isSoftwareGl;
    this.moonKey.shadow.mapSize.width = 1024;
    this.moonKey.shadow.mapSize.height = 1024;
    const sd = 40;
    this.moonKey.shadow.camera.left = -sd;
    this.moonKey.shadow.camera.right = sd;
    this.moonKey.shadow.camera.top = sd;
    this.moonKey.shadow.camera.bottom = -sd;
    this.moonKey.shadow.camera.near = 10;
    this.moonKey.shadow.camera.far = 260;
    this.moonKey.shadow.bias = -0.0006;
    this.moonKey.target.position.set(this.playerX, this.playerY, this.playerZ);
    this.scene.add(this.moonKey);
    this.scene.add(this.moonKey.target);

    this.rimLight = new THREE.DirectionalLight(0x88a8cc, 0.72);
    this.rimLight.position.set(-22, 16, -40);
    this.scene.add(this.rimLight);

    this.amberFill = new THREE.DirectionalLight(0xd4b483, 0.48);
    this.amberFill.position.set(26, 10, -18);
    this.scene.add(this.amberFill);

    // Subtle 3D GPS destination pillar (hidden until player selects a node on the map)
    this.waypointBeaconMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.8, 120, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xd4a359,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.waypointBeaconMesh.position.y = 60;
    this.waypointRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(4.5, 5.6, 32),
      new THREE.MeshBasicMaterial({
        color: 0xe6be7e,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.waypointRingMesh.rotation.x = -Math.PI / 2;
    this.waypointRingMesh.position.y = 0.08;
    this.waypointGroup.add(this.waypointBeaconMesh, this.waypointRingMesh);
    this.waypointGroup.visible = false;
    this.scene.add(this.waypointGroup);

    // Hero supercar positioned flush on ground
    this.playerY = sampleGroundHeight(this.playerX, this.playerZ);
    this.playerCar = buildPlayerSupercar(this.anisotropy, this.paintId);
    this.playerCar.root.rotation.order = 'YXZ';
    this.playerCar.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.scene.add(this.playerCar.root);

    // Pre-allocate roaming network traffic pool
    this.scene.add(this.trafficGroup);
    const defaultEdge = CITY_MAP.edges[0];
    for (let i = 0; i < POOL_SIZE; i++) {
      const kind = TRAFFIC_KINDS[i % TRAFFIC_KINDS.length];
      const mesh = buildTrafficVehicle(kind);
      mesh.group.visible = false;
      this.trafficGroup.add(mesh.group);
      this.trafficPool.push({
        active: false,
        edge: defaultEdge,
        dir: 1,
        distAlong: 0,
        laneOffset: LANE_OFFSET_INNER,
        x: 0,
        z: 0,
        speedMs: TRAFFIC_BASE_SPEED[kind],
        vx: 0,
        vz: 0,
        bumpVx: 0,
        bumpVz: 0,
        yaw: 0,
        yawRate: 0,
        mass: TRAFFIC_MASS_KG[kind],
        wheelRadius: TRAFFIC_WHEEL_RADIUS[kind],
        mesh,
        collisionCooldown: 0,
      });
    }

    // Rain streak line segments
    this.rainPositions = new Float32Array(MAX_RAIN * 2 * 3);
    this.rainSeeds = new Float32Array(MAX_RAIN * 4);
    for (let i = 0; i < MAX_RAIN; i++) {
      this.rainSeeds[i * 4 + 0] = (Math.random() - 0.5) * 68;
      this.rainSeeds[i * 4 + 1] = Math.random() * 24;
      this.rainSeeds[i * 4 + 2] = (Math.random() - 0.5) * 90;
      this.rainSeeds[i * 4 + 3] = 0.75 + Math.random() * 0.55;
    }
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xb8c0ca,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);

    // Water splash rings around player
    const splashGeo = new THREE.PlaneGeometry(1.1, 1.1);
    splashGeo.rotateX(-Math.PI / 2);
    const splashMat = new THREE.MeshBasicMaterial({
      map: createSplashRingTexture(),
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.splashMesh = new THREE.InstancedMesh(splashGeo, splashMat, MAX_SPLASHES);
    this.splashMesh.frustumCulled = false;
    for (let i = 0; i < MAX_SPLASHES; i++) {
      this.splashes.push({
        x: this.playerX + (Math.random() - 0.5) * 28,
        z: this.playerZ + (Math.random() - 0.5) * 60,
        age: Math.random() * 0.5,
        maxAge: 0.35 + Math.random() * 0.35,
        scale: 0.4 + Math.random() * 0.6,
      });
    }
    this.scene.add(this.splashMesh);

    // Collision sparks pool
    this.sparkPositions = new Float32Array(MAX_SPARKS * 3);
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks.push({ active: false, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.4 });
      this.sparkPositions[i * 3 + 1] = -50;
    }
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    const sparkMat = new THREE.PointsMaterial({
      color: 0xe8b878,
      size: 0.38,
      map: createGlowSpriteTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.scene.add(this.sparkPoints);

    // Apply initial lighting, fog, and rain visibility after all meshes exist
    this.applyTimeOfDay(this.settings.timeOfDay);

    if (!this.isSoftwareGl) {
      this.postFx = createNeonPostFx(this.renderer, this.scene, this.camera, width, height);
    }

    this.audio.setVolumes(
      this.settings.muted,
      this.settings.masterVolume,
      this.settings.engineVolume,
      this.settings.ambienceVolume,
    );

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.populateNearbyTraffic();
    this.lastTime = performance.now();
    this.tick();
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.audio.unlock();
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    this.keys.add(code);

    if (code === 'KeyR' && (this.screen === 'playing' || this.screen === 'paused')) {
      this.startGame();
    } else if (code === 'KeyC' && this.screen === 'playing') {
      this.cycleCamera();
    }
  };

  cycleCamera(): CameraView {
    this.cameraView = this.cameraView === 'chase' ? 'hood' : 'chase';
    this.emitHud();
    return this.cameraView;
  }

  private applyTimeOfDay(mode: TimeOfDay): void {
    this.city.setTimeOfDay(mode);
    const fog = this.scene.fog as THREE.FogExp2;
    if (mode === 'day') {
      this.scene.background = new THREE.Color(0x7fb4de);
      fog.color.setHex(0xa8cce6);
      fog.density = 0.00042;
      this.hemiLight.color.setHex(0xd4e8fa);
      this.hemiLight.groundColor.setHex(0x525d49);
      this.hemiLight.intensity = 1.25;
      this.moonKey.color.setHex(0xfff4df);
      this.moonKey.intensity = 2.2;
      this.rimLight.intensity = 0.5;
      this.amberFill.intensity = 0.3;
      this.renderer.toneMappingExposure = 1.02;
    } else if (mode === 'sunset') {
      this.scene.background = new THREE.Color(0xc47e5f);
      fog.color.setHex(0xc48b70);
      fog.density = 0.00055;
      this.hemiLight.color.setHex(0xa89db0);
      this.hemiLight.groundColor.setHex(0x3a2f28);
      this.hemiLight.intensity = 1.05;
      this.moonKey.color.setHex(0xffbe82);
      this.moonKey.intensity = 2.0;
      this.rimLight.color.setHex(0x738bb3);
      this.rimLight.intensity = 0.72;
      this.amberFill.intensity = 0.48;
      this.renderer.toneMappingExposure = 1.06;
    } else if (mode === 'rain') {
      this.scene.background = new THREE.Color(0x161c26);
      fog.color.setHex(0x1b2330);
      fog.density = 0.00145;
      this.hemiLight.color.setHex(0x6c7a8d);
      this.hemiLight.groundColor.setHex(0x1f2228);
      this.hemiLight.intensity = 1.0;
      this.moonKey.color.setHex(0xcad6e6);
      this.moonKey.intensity = 1.15;
      this.rimLight.intensity = 0.75;
      this.amberFill.intensity = 0.45;
      this.renderer.toneMappingExposure = 1.12;
    } else {
      // night
      this.scene.background = new THREE.Color(0x0b1019);
      fog.color.setHex(0x0e1420);
      fog.density = 0.00095;
      this.hemiLight.color.setHex(0x4a5d7a);
      this.hemiLight.groundColor.setHex(0x14161a);
      this.hemiLight.intensity = 0.92;
      this.moonKey.color.setHex(0xc8d8f0);
      this.moonKey.intensity = 1.18;
      this.rimLight.intensity = 0.75;
      this.amberFill.intensity = 0.46;
      this.renderer.toneMappingExposure = 1.18;
    }
    const showRain = mode === 'rain';
    if (this.rainLines) this.rainLines.visible = showRain;
    if (this.splashMesh) this.splashMesh.visible = showRain;
  }

  setTimeOfDay(mode: TimeOfDay): void {
    this.settings.timeOfDay = mode;
    this.applyTimeOfDay(mode);
    this.emitHud();
  }

  cycleTimeOfDay(): TimeOfDay {
    const order: TimeOfDay[] = ['day', 'sunset', 'night', 'rain'];
    const next = order[(order.indexOf(this.settings.timeOfDay) + 1) % order.length];
    this.setTimeOfDay(next);
    return next;
  }

  setWaypoint(nodeId: string | null): void {
    if (!nodeId) {
      this.waypointNodeId = null;
      this.waypointLabel = null;
      this.waypointRouteIds = [];
      this.waypointGroup.visible = false;
      this.emitHud();
      return;
    }
    const node = CITY_MAP.nodeById.get(nodeId);
    if (!node) return;
    this.waypointNodeId = node.id;
    this.waypointLabel = node.label;
    this.waypointRouteIds = computeRoutes(this.playerX, this.playerZ, node.id).primary.nodeIds;
    this.waypointGroup.position.set(node.x, sampleGroundHeight(node.x, node.z), node.z);
    this.waypointGroup.visible = true;
    this.emitHud();
  }

  teleportToNode(nodeId: string): void {
    const node = CITY_MAP.nodeById.get(nodeId);
    if (!node) return;
    this.playerX = node.x;
    this.playerZ = node.z + 18;
    this.playerY = sampleGroundHeight(this.playerX, this.playerZ);
    this.slopePitch = 0;
    this.slopeRoll = 0;
    this.yaw = 0;
    this.yawRate = 0;
    this.vLong = 0;
    this.vLat = 0;
    this.worldVx = 0;
    this.worldVz = 0;
    this.speedKmh = 0;
    this.gear = 1;
    this.camPos.set(this.playerX, this.playerY + 3.2, this.playerZ + 8);
    this.camLook.set(this.playerX, this.playerY + 1.4, this.playerZ - 20);
    this.playerCar.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.playerCar.root.rotation.set(0, -this.yaw, 0);
    this.currentStreet = findNearestRoad(this.playerX, this.playerZ).edge.name;
    this.populateNearbyTraffic();
    this.emitHud();
  }

  getWaypointRouteIds(): string[] {
    if (!this.waypointNodeId) return [];
    return computeRoutes(this.playerX, this.playerZ, this.waypointNodeId).primary.nodeIds;
  }

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.audio.unlock();
    if (this.screen === 'garage') {
      this.garageDragging = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.screen === 'garage' && this.garageDragging) {
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.garageTargetYaw -= dx * 0.008;
      this.garageTargetPitch = Math.max(0.08, Math.min(0.55, this.garageTargetPitch + dy * 0.004));
    }
  };

  private handlePointerUp = (): void => {
    this.garageDragging = false;
  };

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const dpr = this.isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio || 1, this.effectiveQuality === 'high' ? 2 : 1.5);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.postFx?.setSize(w, h, dpr);
  }

  setScreen(next: GameScreen): void {
    this.audio.unlock();
    this.screen = next;
    if (next === 'garage') {
      this.garageTargetYaw = 2.42;
      this.garageTargetPitch = 0.24;
      this.playerCar.bodyPivot.rotation.set(0, 0, 0);
    } else if (next === 'menu') {
      this.playerX = START_X;
      this.playerZ = START_Z;
      this.playerY = sampleGroundHeight(this.playerX, this.playerZ);
      this.yaw = 0;
      this.populateNearbyTraffic();
    }
    this.emitHud();
  }

  startGame(): void {
    this.audio.unlock();
    this.screen = 'playing';
    this.playerX = START_X;
    this.playerZ = START_Z;
    this.playerY = sampleGroundHeight(this.playerX, this.playerZ);
    this.slopePitch = 0;
    this.slopeRoll = 0;
    this.vLong = 0;
    this.vLat = 0;
    this.worldVx = 0;
    this.worldVz = 0;
    this.yaw = 0;
    this.yawRate = 0;
    this.aLong = 0;
    this.aLat = 0;
    this.gLong = 0;
    this.gLat = 0;
    this.gripUsage = 0;
    this.gear = 1;
    this.engineRpm = IDLE_RPM;
    this.shiftDipTimer = 0;
    this.absActive = false;
    this.tcsActive = false;
    this.escActive = false;
    this.speedKmh = 0;
    this.maxSpeedKmh = 0;
    this.distanceM = 0;
    this.score = 0;
    this.nitro = 100;
    this.nitroActive = false;
    this.wasNitroActive = false;
    this.steerAngle = 0;
    this.bodyRoll = 0;
    this.rollVel = 0;
    this.bodyPitch = 0;
    this.pitchVel = 0;
    this.suspensionHeave = 0;
    this.heaveVel = 0;
    this.nearMissText = null;
    this.nearMissTimer = 0;
    this.camShake = 0;
    this.tripTimeSec = 0;
    this.contacts = 0;
    this.saveAccum = 0;
    this.currentStreet = 'Grand Blvd';
    this.playerCar.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.playerCar.root.rotation.set(0, 0, 0);
    this.playerCar.bodyPivot.position.set(0, 0, 0);
    this.playerCar.bodyPivot.rotation.set(0, 0, 0);
    this.camPos.set(this.playerX, this.playerY + 3.05, this.playerZ + 8);
    this.camLook.set(this.playerX, this.playerY + 1.5, this.playerZ - 24);
    this.populateNearbyTraffic();
    this.emitHud();
  }

  setPaint(paintId: PaintId): void {
    this.paintId = paintId;
    this.playerCar.setPaint(paintId);
  }

  setSettings(settings: GameSettings): void {
    this.settings = { ...settings };
    this.audio.setVolumes(
      settings.muted,
      settings.masterVolume,
      settings.engineVolume,
      settings.ambienceVolume,
    );
    const isMobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
    this.effectiveQuality =
      settings.quality === 'auto'
        ? this.isSoftwareGl
          ? 'low'
          : isMobile
            ? 'medium'
            : 'high'
        : settings.quality;
    this.city.setWetReflectionsEnabled(
      settings.wetReflections && this.effectiveQuality !== 'low',
    );
    this.applyTimeOfDay(settings.timeOfDay);
    this.activeRainCount =
      this.effectiveQuality === 'high'
        ? MAX_RAIN
        : this.effectiveQuality === 'medium'
          ? 480
          : 260;
    this.handleResize();
  }

  setTouchControls(patch: Partial<InputControls>): void {
    this.audio.unlock();
    Object.assign(this.touchControls, patch);
  }

  private placeTrafficOnEdge(ent: TrafficEntity, edge: MapEdge, dir: 1 | -1, distAlong: number): void {
    ent.edge = edge;
    ent.dir = dir;
    ent.distAlong = distAlong;
    ent.laneOffset = Math.random() > 0.5 ? LANE_OFFSET_INNER : LANE_OFFSET_OUTER;
    ent.bumpVx = 0;
    ent.bumpVz = 0;
    ent.yawRate = 0;
    ent.collisionCooldown = 0;
    ent.speedMs = TRAFFIC_BASE_SPEED[ent.mesh.kind] * (0.9 + Math.random() * 0.22);
    this.syncTrafficPose(ent);
    ent.active = true;
    ent.mesh.group.visible = true;
  }

  private syncTrafficPose(ent: TrafficEntity): void {
    const startX = ent.dir === 1 ? ent.edge.ax : ent.edge.bx;
    const startZ = ent.dir === 1 ? ent.edge.az : ent.edge.bz;
    const fx = ent.edge.dx * ent.dir;
    const fz = ent.edge.dz * ent.dir;
    // Right-hand offset vector relative to travel direction (fx, fz)
    const rx = -fz;
    const rz = fx;
    ent.x = startX + fx * ent.distAlong + rx * ent.laneOffset;
    ent.z = startZ + fz * ent.distAlong + rz * ent.laneOffset;
    const edgeT = ent.edge.length > 0 ? ent.distAlong / ent.edge.length : 0;
    const deckT = ent.dir === 1 ? edgeT : 1 - edgeT;
    const ty = getEdgeDeckY(ent.edge, deckT) + 0.14;
    ent.yaw = Math.atan2(fx, -fz);
    ent.vx = fx * ent.speedMs + ent.bumpVx;
    ent.vz = fz * ent.speedMs + ent.bumpVz;
    ent.mesh.group.position.set(ent.x, ty, ent.z);
    // Vehicle models face local -Z, so rotation.y = -yaw matches heading!
    ent.mesh.group.rotation.y = -ent.yaw;
  }

  private findNearbyEdges(px: number, pz: number, maxDist: number): MapEdge[] {
    const list: MapEdge[] = [];
    for (const e of CITY_MAP.edges) {
      const mx = (e.ax + e.bx) * 0.5;
      const mz = (e.az + e.bz) * 0.5;
      if (Math.hypot(mx - px, mz - pz) < maxDist) {
        list.push(e);
      }
    }
    return list.length > 0 ? list : CITY_MAP.edges;
  }

  private populateNearbyTraffic(): void {
    const nearby = this.findNearbyEdges(this.playerX, this.playerZ, 1250);
    for (const ent of this.trafficPool) {
      let edge = nearby[Math.floor(Math.random() * nearby.length)];
      let dir: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
      let dist = 30 + Math.random() * Math.max(40, edge.length - 60);
      this.placeTrafficOnEdge(ent, edge, dir, dist);
      // Keep a comfortable clearance buffer around the player
      for (let attempt = 0; attempt < 6; attempt++) {
        if (Math.hypot(ent.x - this.playerX, ent.z - this.playerZ) >= 95) break;
        edge = nearby[Math.floor(Math.random() * nearby.length)];
        dir = Math.random() > 0.5 ? 1 : -1;
        dist = 30 + Math.random() * Math.max(40, edge.length - 60);
        this.placeTrafficOnEdge(ent, edge, dir, dist);
      }
    }
  }

  private spawnSparks(x: number, y: number, z: number, count: number): void {
    let spawned = 0;
    for (const sp of this.sparks) {
      if (sp.active) continue;
      sp.active = true;
      sp.x = x;
      sp.y = y;
      sp.z = z;
      sp.vx = (Math.random() - 0.5) * 14;
      sp.vy = 2.5 + Math.random() * 7;
      sp.vz = (Math.random() - 0.5) * 14;
      sp.life = 0;
      sp.maxLife = 0.3 + Math.random() * 0.35;
      spawned++;
      if (spawned >= count) break;
    }
  }

  private readControls(): InputControls {
    return {
      accelerate:
        this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchControls.accelerate,
      brake: this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchControls.brake,
      left: this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchControls.left,
      right: this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchControls.right,
      handbrake: this.keys.has('Space') || this.touchControls.handbrake,
      nitro:
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight') ||
        this.keys.has('KeyN') ||
        this.touchControls.nitro,
      dragSteer: this.touchControls.dragSteer,
    };
  }

  private sampleEngineTorque(rpm: number, boostActive: boolean): number {
    const r = THREE.MathUtils.clamp((rpm - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1);
    const curve =
      r < 0.55
        ? 0.72 + (r / 0.55) * 0.28
        : 1.0 - Math.pow((r - 0.55) / 0.45, 1.8) * 0.24;
    const peakNm = boostActive ? 685 : 540;
    return peakNm * curve;
  }

  private buildHudSnapshot(isNewBest = false): HudSnapshot {
    const rpmRatio = THREE.MathUtils.clamp(
      (this.engineRpm - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM),
      0.0,
      1.0,
    );
    const avgSpeedKmh =
      this.tripTimeSec > 1
        ? Math.round((this.distanceM / this.tripTimeSec) * 3.6)
        : Math.round(this.speedKmh);

    let waypointDistM: number | null = null;
    let waypointEtaSec: number | null = null;
    if (this.waypointNodeId) {
      const route = computeRoutes(this.playerX, this.playerZ, this.waypointNodeId);
      const wn = CITY_MAP.nodeById.get(this.waypointNodeId);
      if (wn) {
        const direct = Math.round(Math.hypot(wn.x - this.playerX, wn.z - this.playerZ));
        waypointDistM = Math.max(direct, route.primary.distM);
        waypointEtaSec = Math.max(1, Math.round(waypointDistM / 34));
      }
    }

    const trafficDots: Array<{ x: number; z: number }> = [];
    for (const ent of this.trafficPool) {
      if (ent.active) {
        trafficDots.push({ x: Math.round(ent.x), z: Math.round(ent.z) });
      }
    }

    return {
      speedKmh: Math.round(this.speedKmh),
      gear: this.gear,
      rpmRatio,
      rpm: Math.round(this.engineRpm),
      distanceM: this.distanceM,
      bestDistanceM: Math.max(this.bestDistanceM, this.distanceM),
      score: Math.floor(this.score),
      maxSpeedKmh: Math.round(this.maxSpeedKmh),
      nitro: Math.round(this.nitro),
      nitroActive: this.nitroActive,
      nearMissText: this.nearMissText,
      integrity: 100,
      absActive: this.absActive,
      tcsActive: this.tcsActive,
      escActive: this.escActive,
      gLong: this.gLong,
      gLat: this.gLat,
      gripUsage: this.gripUsage,
      throttleInput: this.throttleInput,
      brakeInput: this.brakeInput,
      cameraView: this.cameraView,
      timeOfDay: this.settings.timeOfDay,
      biome: this.currentBiome,
      regionName: this.currentRegionName,
      surface: this.currentSurface,
      elevationM: Math.max(0, Math.round(this.playerY)),
      tripTimeSec: this.tripTimeSec,
      avgSpeedKmh,
      contacts: this.contacts,
      playerX: this.playerX,
      playerZ: this.playerZ,
      headingRad: this.yaw,
      currentStreet: this.currentStreet,
      compass: getCompassLabel(this.yaw),
      waypointNodeId: this.waypointNodeId,
      waypointLabel: this.waypointLabel,
      waypointDistM,
      waypointEtaSec,
      trafficDots,
      isNewBest,
      crashReason: null,
    };
  }

  private emitHud(): void {
    this.onHud(this.buildHudSnapshot(this.distanceM > this.bestDistanceM));
  }

  private updateTraffic(dt: number, collideWithPlayer: boolean): void {
    const playerHalfW = 1.02;
    const playerHalfL = 2.34;
    const invM1 = 1 / CAR_MASS;
    const nearby = this.findNearbyEdges(this.playerX, this.playerZ, 1200);

    for (const ent of this.trafficPool) {
      if (!ent.active) continue;

      // Recover post-bump drift smoothly
      ent.bumpVx = THREE.MathUtils.damp(ent.bumpVx, 0, 2.2, dt);
      ent.bumpVz = THREE.MathUtils.damp(ent.bumpVz, 0, 2.2, dt);
      ent.distAlong += ent.speedMs * dt;

      // Transition smoothly onto a connected road edge at intersections
      if (ent.distAlong >= ent.edge.length) {
        const endNodeId = ent.dir === 1 ? ent.edge.to : ent.edge.from;
        const conns = (CITY_MAP.adjacency.get(endNodeId) ?? []).filter((c) => c.edge.id !== ent.edge.id);
        if (conns.length > 0) {
          const pick = conns[Math.floor(Math.random() * conns.length)];
          ent.edge = pick.edge;
          ent.dir = pick.dir;
          ent.distAlong = 2;
        } else {
          ent.dir = ent.dir === 1 ? -1 : 1;
          ent.distAlong = 2;
        }
      }

      this.syncTrafficPose(ent);

      // Exact wheel spin from traffic speed / wheel radius
      for (const w of ent.mesh.wheelMeshes) {
        w.rotation.x -= (ent.speedMs / ent.wheelRadius) * dt;
      }

      // Recycle distant cars onto roads across the city while keeping a clear buffer around the player
      if (Math.hypot(ent.x - this.playerX, ent.z - this.playerZ) > 680) {
        for (let attempt = 0; attempt < 6; attempt++) {
          const pickEdge = nearby[Math.floor(Math.random() * nearby.length)];
          const d: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
          this.placeTrafficOnEdge(ent, pickEdge, d, 25 + Math.random() * Math.max(40, pickEdge.length - 50));
          if (Math.hypot(ent.x - this.playerX, ent.z - this.playerZ) >= 90) break;
        }
      }

      if (ent.collisionCooldown > 0) {
        ent.collisionCooldown = Math.max(0, ent.collisionCooldown - dt);
      }

      if (!collideWithPlayer) continue;

      // 2D distance-based oriented bounding approximation + Conservation of Momentum impulse solver
      const dx = this.playerX - ent.x;
      const dz = this.playerZ - ent.z;
      const distSq = dx * dx + dz * dz;
      const maxReach = playerHalfL + ent.mesh.halfLength;
      if (distSq > maxReach * maxReach) continue;

      // Quick dual-circle overlap check using front/rear bumper centers (handles diagonal & 90-deg turns cleanly!)
      const minRad = (playerHalfW + ent.mesh.halfWidth) * 0.92;
      const dist = Math.sqrt(distSq) || 0.001;
      if (dist < minRad * 1.15) {
        const pen = minRad * 1.15 - dist;
        const nx = dx / dist;
        const nz = dz / dist;

        const invM2 = 1 / ent.mass;
        const invSum = invM1 + invM2;
        const w1 = invM1 / invSum;
        const w2 = invM2 / invSum;

        // Separate player & traffic proportional to inverse mass
        this.playerX += nx * pen * w1;
        this.playerZ += nz * pen * w1;
        ent.bumpVx -= nx * pen * w2 * 3;
        ent.bumpVz -= nz * pen * w2 * 3;

        const rvx = this.worldVx - ent.vx;
        const rvz = this.worldVz - ent.vz;
        const velAlongNormal = rvx * nx + rvz * nz;

        if (velAlongNormal < 0) {
          const restitution = 0.28;
          const j = (-(1 + restitution) * velAlongNormal) / invSum;

          // Newton's Third Law impulse update
          this.worldVx += j * nx * invM1;
          this.worldVz += j * nz * invM1;
          ent.bumpVx -= j * nx * invM2;
          ent.bumpVz -= j * nz * invM2;

          // Tangential Coulomb friction
          const tx = -nz;
          const tz = nx;
          const vt = rvx * tx + rvz * tz;
          const muMetal = 0.36;
          const jt = THREE.MathUtils.clamp(-vt / invSum, -muMetal * j, muMetal * j);
          this.worldVx += jt * tx * invM1;
          this.worldVz += jt * tz * invM1;

          // Project back into car body frame (vLong, vLat), preserving signed reverse velocity
          const sinY = Math.sin(this.yaw);
          const cosY = Math.cos(this.yaw);
          this.vLong = THREE.MathUtils.clamp(this.worldVx * sinY - this.worldVz * cosY, -MAX_REVERSE_MS, 100);
          this.vLat = THREE.MathUtils.clamp(this.worldVx * cosY + this.worldVz * sinY, -14, 14);
          this.speedKmh = Math.abs(this.vLong) * 3.6;

          const deltaV = j * invM1;
          this.pitchVel -= Math.min(0.55, deltaV * 0.055);
          this.rollVel += THREE.MathUtils.clamp((tx * nx) * deltaV * 0.04, -0.4, 0.4);
          this.yawRate += THREE.MathUtils.clamp((nx * -cosY - nz * sinY) * deltaV * 0.03, -0.5, 0.5);

          if (ent.collisionCooldown <= 0) {
            this.contacts += 1;
            ent.collisionCooldown = 0.55;
            const sparkCount = Math.min(26, Math.max(6, Math.round(deltaV * 1.4 + Math.abs(vt) * 0.5)));
            this.spawnSparks((this.playerX + ent.x) * 0.5, 0.78, (this.playerZ + ent.z) * 0.5, sparkCount);
            this.camShake = Math.max(this.camShake, THREE.MathUtils.clamp(deltaV * 0.05, 0.14, 0.65));
            this.audio.playImpact(deltaV > 7.5);
            this.nearMissText =
              deltaV > 2 ? `Contact · Δv ${Math.round(deltaV * 3.6)} km/h` : 'Side contact';
            this.nearMissTimer = 1.25;
          }
        }
      }
    }
  }

  private updateSimulation(dt: number): void {
    const ctrl = this.readControls();

    if (this.screen === 'menu') {
      // Scenic live cruise North along Los Santos Grand Blvd toward Downtown skyscrapers
      const cruiseMs = 26;
      this.speedKmh = cruiseMs * 3.6;
      this.vLong = cruiseMs;
      this.playerZ -= cruiseMs * dt;
      if (this.playerZ < 760) this.playerZ = 1480;
      this.playerX = START_X + Math.sin(this.elapsedSec * 0.45) * 2.2;
      this.playerY = sampleGroundHeight(this.playerX, this.playerZ);
      this.yaw = Math.cos(this.elapsedSec * 0.45) * -0.025;
      this.wheelSpin += (cruiseMs / WHEEL_RADIUS) * dt;
      this.playerCar.root.position.set(this.playerX, this.playerY, this.playerZ);
      this.playerCar.root.rotation.set(0, -this.yaw, 0);
      this.playerCar.bodyPivot.rotation.set(0, 0, Math.cos(this.elapsedSec * 0.45) * 0.02);
      this.playerCar.setBraking(false);
      this.playerCar.setNitro(false, this.elapsedSec);
      for (const sp of this.playerCar.spinGroups) sp.rotation.x = -this.wheelSpin;
      this.moonKey.position.set(this.playerX + 80, this.playerY + 95, this.playerZ + 60);
      this.moonKey.target.position.set(this.playerX, this.playerY, this.playerZ);
      this.moonKey.target.updateMatrixWorld();
      this.city.update(this.playerX, this.playerZ, this.elapsedSec);
      this.updateTraffic(dt, false);
      this.audio.update({ active: false, speedKmh: 0, rpmRatio: 0.14, nitroActive: false });
      return;
    }

    if (this.screen === 'garage') {
      this.garageYaw = THREE.MathUtils.damp(this.garageYaw, this.garageTargetYaw, 8, dt);
      this.garagePitch = THREE.MathUtils.damp(this.garagePitch, this.garageTargetPitch, 8, dt);
      if (!this.garageDragging) {
        this.garageTargetYaw += dt * 0.22;
      }
      this.city.update(this.playerX, this.playerZ, this.elapsedSec);
      this.playerCar.setBraking(false);
      this.playerCar.setNitro(false, this.elapsedSec);
      this.audio.update({ active: false, speedKmh: 0, rpmRatio: 0.12, nitroActive: false });
      return;
    }

    if (this.screen === 'paused' || this.screen === 'settings') {
      this.audio.update({ active: false, speedKmh: 0, rpmRatio: 0.12, nitroActive: false });
      return;
    }

    // === ACTIVE 360° OPEN-WORLD PHYSICS SIMULATION ===
    if (this.nearMissTimer > 0) {
      this.nearMissTimer -= dt;
      if (this.nearMissTimer <= 0) this.nearMissText = null;
    }

    const wantNitro = ctrl.nitro && this.nitro > 4 && !ctrl.brake && !ctrl.handbrake;
    this.nitroActive = wantNitro;
    if (this.nitroActive && !this.wasNitroActive) {
      this.audio.playNitroIgnite();
    }
    this.wasNitroActive = this.nitroActive;
    if (this.nitroActive) {
      this.nitro = Math.max(0, this.nitro - dt * 24);
    } else {
      this.nitro = Math.min(100, this.nitro + dt * (this.speedKmh > 90 ? 7.0 : 3.2));
    }

    const throttleTarget = ctrl.accelerate || this.nitroActive ? 1 : 0;
    const brakeTarget = ctrl.brake ? 1 : 0;
    const handbrakeActive = ctrl.handbrake;
    this.throttleInput = THREE.MathUtils.damp(this.throttleInput, throttleTarget, 11, dt);
    this.brakeInput = THREE.MathUtils.damp(this.brakeInput, Math.max(brakeTarget, handbrakeActive ? 0.85 : 0), 13, dt);

    let steerInput = 0;
    if (ctrl.left) steerInput -= 1;
    if (ctrl.right) steerInput += 1;
    if (Math.abs(ctrl.dragSteer) > 0.02) steerInput = ctrl.dragSteer;

    // Speed-sensitive power steering rack: wide angle at intersections and in reverse, composed on expressways
    const maxSteerRad = THREE.MathUtils.lerp(0.46, 0.082, THREE.MathUtils.clamp(Math.abs(this.vLong) / 58, 0, 1));
    const targetDelta = steerInput * maxSteerRad;
    const steerRate = Math.abs(steerInput) > 0.05 ? 7.4 : 11.5;
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetDelta, steerRate, dt);

    const SUBSTEPS = 4;
    const subDt = dt / SUBSTEPS;
    let totalDistDelta = 0;
    let frameAbs = false;
    let frameTcs = false;
    let frameEsc = false;
    const invM1 = 1 / CAR_MASS;

    for (let s = 0; s < SUBSTEPS; s++) {
      // 1. Reliable automatic gearbox with dedicated reverse gear (gear = -1)
      if (this.shiftDipTimer > 0) {
        this.shiftDipTimer = Math.max(0, this.shiftDipTimer - subDt);
      } else if (this.gear >= 1) {
        if (this.vLong <= 0.65 && ctrl.brake && !ctrl.accelerate && !this.nitroActive && !handbrakeActive) {
          this.gear = -1;
          this.shiftDipTimer = 0.08;
        }
      } else {
        if ((ctrl.accelerate || (ctrl.nitro && this.nitro > 4)) && this.vLong >= -0.65) {
          this.gear = 1;
          this.shiftDipTimer = 0.08;
        }
      }

      const inReverse = this.gear === -1;
      const safeGearIdx = Math.max(0, Math.min(GEAR_RATIOS.length - 1, this.gear - 1));
      const totalRatio = (inReverse ? REVERSE_RATIO : GEAR_RATIOS[safeGearIdx]) * FINAL_DRIVE;
      const wheelOmega = Math.abs(this.vLong) / WHEEL_RADIUS;
      const coupledRpm = (wheelOmega * totalRatio * 60) / (2 * Math.PI);
      const revThrottleCmd = inReverse && ctrl.brake && !ctrl.accelerate && !handbrakeActive ? this.brakeInput : 0;
      const fwdThrottleCmd = !inReverse ? this.throttleInput : 0;
      const activeDriveCmd = inReverse ? revThrottleCmd : fwdThrottleCmd;
      const clutchRpm = activeDriveCmd > 0.05 && Math.abs(this.vLong) < 6 ? IDLE_RPM + 1500 * activeDriveCmd : IDLE_RPM;
      this.engineRpm = THREE.MathUtils.clamp(Math.max(clutchRpm, coupledRpm), IDLE_RPM, REDLINE_RPM);

      if (!inReverse && this.shiftDipTimer <= 0) {
        if (this.gear < GEAR_RATIOS.length && coupledRpm > 7250) {
          this.gear += 1;
          this.shiftDipTimer = 0.14;
          this.pitchVel -= 0.12;
        } else if (this.gear > 1 && coupledRpm < 3100 && this.vLong > 2) {
          this.gear -= 1;
          this.shiftDipTimer = 0.1;
          this.pitchVel += 0.08;
        }
      }

      // 2. Longitudinal weight transfer + aerodynamic downforce (high-grip dry asphalt μ = 1.08)
      const aeroDownforce = 0.5 * AIR_DENSITY * DOWNFORCE_AREA * this.vLong * this.vLong;
      const totalNormalLoad = CAR_MASS * GRAVITY + aeroDownforce;
      const muEff = MU_ROAD;
      const fzFront = THREE.MathUtils.clamp(
        CAR_MASS * GRAVITY * (WHEELBASE_R / WHEELBASE) + aeroDownforce * 0.36 - CAR_MASS * this.aLong * (CG_HEIGHT / WHEELBASE),
        CAR_MASS * GRAVITY * 0.25,
        totalNormalLoad * 0.78,
      );
      const fzRear = Math.max(CAR_MASS * GRAVITY * 0.25, totalNormalLoad - fzFront);

      // 3. Longitudinal forces: engine torque (forward or reverse), aero drag, rolling resistance, ABS braking
      const shiftCut = this.shiftDipTimer > 0 ? 0.18 : 1.0;
      const engineTorque =
        this.sampleEngineTorque(this.engineRpm, !inReverse && this.nitroActive) * activeDriveCmd * shiftCut;
      const rawDriveForce = (engineTorque * totalRatio * DRIVETRAIN_EFF) / WHEEL_RADIUS;
      const revLimiterCut = !inReverse && this.gear === GEAR_RATIOS.length && this.engineRpm >= REDLINE_RPM - 120 ? 0.0 : 1.0;
      const maxDriveGrip = muEff * totalNormalLoad;
      let fDrive = 0;
      if (inReverse) {
        // Taper off cleanly near top reverse speed
        const revCap = this.vLong <= -MAX_REVERSE_MS ? 0 : THREE.MathUtils.clamp((-MAX_REVERSE_MS - this.vLong) / -1.6, 0, 1);
        fDrive = -Math.min(rawDriveForce, maxDriveGrip * 0.78) * revCap;
      } else {
        fDrive = rawDriveForce * revLimiterCut;
        if (fDrive > maxDriveGrip) {
          fDrive = maxDriveGrip;
          frameTcs = true;
        }
      }

      const serviceBrakeCmd = inReverse ? (ctrl.accelerate ? 1 : 0) : this.brakeInput;
      const effectiveBrakeCmd = Math.max(serviceBrakeCmd, handbrakeActive ? 0.9 : 0);
      const rawBrake = effectiveBrakeCmd * totalNormalLoad * 1.25;
      const maxBrakeGrip = muEff * totalNormalLoad * (handbrakeActive ? 0.94 : 1.0);
      const absMag = Math.min(rawBrake, maxBrakeGrip);
      if (Math.abs(this.vLong) > 3 && rawBrake > maxBrakeGrip * 0.88) {
        frameAbs = true;
      }
      const fBrakeSigned = Math.abs(this.vLong) > 0.05 ? Math.sign(this.vLong) * absMag : 0;

      const fAeroDrag = 0.5 * AIR_DENSITY * DRAG_COEFF * FRONTAL_AREA * this.vLong * Math.abs(this.vLong);
      const fRoll = Math.abs(this.vLong) > 0.08 ? Math.sign(this.vLong) * ROLL_RESIST * totalNormalLoad : 0;
      const fNetLong = fDrive - fBrakeSigned - fAeroDrag - fRoll;
      const axNoCoriolis = fNetLong * invM1;

      if (inReverse || this.vLong < 5.0) {
        // Signed Ackermann bicycle kinematics for crisp, natural reverse and low-speed maneuvering
        const prevVLong = this.vLong;
        let nextVLong = prevVLong + axNoCoriolis * subDt;
        if (inReverse && prevVLong < 0 && nextVLong > 0 && activeDriveCmd === 0) nextVLong = 0;
        if (!inReverse && prevVLong > 0 && nextVLong < 0 && effectiveBrakeCmd > 0.05) nextVLong = 0;
        this.vLong = THREE.MathUtils.clamp(nextVLong, -MAX_REVERSE_MS, 100);

        const targetYawRate = THREE.MathUtils.clamp((this.vLong / WHEELBASE) * Math.tan(this.steerAngle), -1.65, 1.65);
        this.yawRate = THREE.MathUtils.damp(this.yawRate, targetYawRate, 11, subDt);
        this.yaw += this.yawRate * subDt;
        this.vLat = THREE.MathUtils.damp(this.vLat, 0, 12, subDt);

        if (Math.abs(this.vLong) < 0.06 && activeDriveCmd === 0 && effectiveBrakeCmd > 0.05) {
          this.vLong = 0;
          this.yawRate *= Math.exp(-16 * subDt);
        }

        this.aLong = axNoCoriolis;
        this.aLat = this.vLong * this.yawRate;
      } else {
        // 4. High-speed forward lateral tire forces (firm dry asphalt bite, bicycle model, Kamm friction circle)
        const vxSafe = Math.max(2.0, this.vLong);
        const alphaF = Math.atan2(this.vLat + WHEELBASE_F * this.yawRate, vxSafe) - this.steerAngle;
        const alphaR = Math.atan2(this.vLat - WHEELBASE_R * this.yawRate, vxSafe);

        const cAlphaF = 16.5 * fzFront;
        const cAlphaR = 19.2 * fzRear;
        const fxPerAxleF = Math.abs(fDrive * 0.4 - absMag * 0.65);
        const fxPerAxleR = Math.abs(fDrive * 0.6 - (handbrakeActive ? fzRear * muEff * 0.85 : absMag * 0.35));
        const fyMaxF = Math.sqrt(Math.max(150, Math.pow(muEff * fzFront, 2) - Math.pow(Math.min(fxPerAxleF, muEff * fzFront * 0.98), 2)));
        const fyMaxR = Math.sqrt(Math.max(150, Math.pow(muEff * fzRear, 2) - Math.pow(Math.min(fxPerAxleR, muEff * fzRear * 0.98), 2)));

        const fYf = -fyMaxF * Math.tanh((cAlphaF * alphaF) / fyMaxF);
        const fYr = -fyMaxR * Math.tanh((cAlphaR * alphaR) / fyMaxR);

        let escYawTorque = 0;
        if (Math.abs(this.yawRate) > 1.15 || Math.abs(alphaR) > 0.19) {
          escYawTorque = -this.yawRate * 3800;
          frameEsc = true;
        }
        // Natural yaw-rate damping when steering wheel is centered (free 360° turning)
        const straightDampTorque = Math.abs(steerInput) < 0.02 ? -this.yawRate * 1800 : -this.yawRate * 260;

        const aLatInertial = (fYf + fYr) * invM1;
        const dvLong = axNoCoriolis + this.vLat * this.yawRate;
        const dvLat = aLatInertial - this.vLong * this.yawRate;
        const dYawRate = (fYf * WHEELBASE_F - fYr * WHEELBASE_R + escYawTorque + straightDampTorque) / CAR_IZ;

        this.vLong = THREE.MathUtils.clamp(this.vLong + dvLong * subDt, -MAX_REVERSE_MS, 100);
        this.vLat = THREE.MathUtils.clamp(this.vLat + dvLat * subDt, -14, 14);
        this.yawRate = THREE.MathUtils.clamp(this.yawRate + dYawRate * subDt, -2.0, 2.0);
        this.yaw += this.yawRate * subDt;

        this.aLong = axNoCoriolis;
        this.aLat = aLatInertial;
      }

      // 5. True 2D world displacement (yaw=0 -> North -Z, yaw=+PI/2 -> East +X)
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      const pVx = this.vLong * sinY + this.vLat * cosY;
      const pVz = -this.vLong * cosY + this.vLat * sinY;
      this.worldVx = pVx;
      this.worldVz = pVz;

      this.playerX += pVx * subDt;
      this.playerZ += pVz * subDt;
      totalDistDelta += Math.hypot(pVx, pVz) * subDt;

      // 6. Seamless open-world terrain surface, slope gravity & natural ocean shore boundary
      const groundAfter = sampleGroundInfo(this.playerX, this.playerZ);
      this.currentBiome = groundAfter.biome;
      this.currentSurface = groundAfter.surface;
      const surfaceMu = SURFACE_MU[groundAfter.surface] ?? MU_ROAD;
      const surfaceRoll = SURFACE_ROLL[groundAfter.surface] ?? ROLL_RESIST;

      // Apply soft extra off-road drag when crossing sand/grass/dirt
      if (surfaceRoll > ROLL_RESIST && Math.abs(this.vLong) > 0.2) {
        const extraDrag = (surfaceRoll - ROLL_RESIST) * GRAVITY * subDt;
        this.vLong -= Math.sign(this.vLong) * Math.min(Math.abs(this.vLong), extraDrag * 2.2);
      }

      // Compute forward & lateral slope angle directly from surrounding terrain/bridge height
      const probeF = sampleGroundHeight(this.playerX + sinY * 1.6, this.playerZ - cosY * 1.6);
      const probeB = sampleGroundHeight(this.playerX - sinY * 1.6, this.playerZ + cosY * 1.6);
      const probeR = sampleGroundHeight(this.playerX + cosY * 1.0, this.playerZ + sinY * 1.0);
      const probeL = sampleGroundHeight(this.playerX - cosY * 1.0, this.playerZ - sinY * 1.0);
      const targetSlopePitch = THREE.MathUtils.clamp(Math.atan2(probeF - probeB, 3.2), -0.42, 0.42);
      const targetSlopeRoll = THREE.MathUtils.clamp(-Math.atan2(probeR - probeL, 2.0), -0.35, 0.35);

      // True gravity slope acceleration (uphill loads the engine, downhill accelerates!)
      const slopeAccel = -GRAVITY * Math.sin(targetSlopePitch) * 0.72;
      if (Math.abs(this.vLong) > 0.1 || Math.abs(slopeAccel) > 1.2) {
        this.vLong = THREE.MathUtils.clamp(this.vLong + slopeAccel * subDt, -MAX_REVERSE_MS, 100);
      }

      // Natural ocean shoreline guard (zero invisible walls anywhere on land or bridges!)
      if (!groundAfter.onBridge && groundAfter.y < -0.55) {
        this.playerX -= pVx * subDt * 1.45;
        this.playerZ -= pVz * subDt * 1.45;
        this.vLong *= 0.65;
        this.vLat *= 0.65;
        this.worldVx *= 0.65;
        this.worldVz *= 0.65;
      } else {
        this.playerY = groundAfter.y;
      }

      // Gently reduce grip feel off-road via slip damping
      if (surfaceMu < 0.9 && Math.abs(this.vLong) > 8) {
        this.vLat += (Math.random() - 0.5) * 0.04 * subDt * Math.abs(this.vLong);
      }

      this.slopePitch = THREE.MathUtils.damp(this.slopePitch, targetSlopePitch, 10, subDt);
      this.slopeRoll = THREE.MathUtils.damp(this.slopeRoll, targetSlopeRoll, 10, subDt);

      // 7. Critically damped coilover suspension
      const targetPitch = THREE.MathUtils.clamp(this.aLong * 0.0038, -0.044, 0.036);
      const targetRoll = THREE.MathUtils.clamp(this.aLat * 0.0042, -0.055, 0.055);
      const roadBump =
        (Math.sin((this.distanceM + totalDistDelta) * 0.42) * 0.008 +
          Math.sin((this.distanceM + totalDistDelta) * 1.37) * 0.003) *
        Math.min(1, Math.abs(this.vLong) / 24);
      this.pitchVel += (78 * (targetPitch - this.bodyPitch) - 14.2 * this.pitchVel) * subDt;
      this.bodyPitch += this.pitchVel * subDt;
      this.rollVel += (74 * (targetRoll - this.bodyRoll) - 13.8 * this.rollVel) * subDt;
      this.bodyRoll += this.rollVel * subDt;
      this.heaveVel += (110 * (roadBump - this.suspensionHeave) - 17.5 * this.heaveVel) * subDt;
      this.suspensionHeave += this.heaveVel * subDt;

      this.wheelSpin += (this.vLong / WHEEL_RADIUS) * subDt;
    }

    // Track current street, region & GPS arrival detection
    const roadHere = findNearestRoad(this.playerX, this.playerZ);
    this.currentRegionName = getRegionDisplayName(this.currentBiome, this.playerX, this.playerZ);
    this.currentStreet =
      roadHere.dist <= roadHere.edge.halfWidth + 8
        ? roadHere.edge.name
        : this.currentSurface === 'dirt'
          ? 'Desert / Trail Off-Road'
          : this.currentSurface === 'sand'
            ? 'Coastal / Sand Off-Road'
            : 'Open Countryside';
    if (this.waypointNodeId) {
      const wn = CITY_MAP.nodeById.get(this.waypointNodeId);
      if (wn && Math.hypot(wn.x - this.playerX, wn.z - this.playerZ) < 34) {
        this.nearMissText = `Arrived · ${wn.label}`;
        this.nearMissTimer = 2.6;
        this.setWaypoint(null);
      }
    }

    this.speedKmh = Math.abs(this.vLong) * 3.6;
    if (this.speedKmh > this.maxSpeedKmh) this.maxSpeedKmh = this.speedKmh;
    this.gLong = THREE.MathUtils.damp(this.gLong, this.aLong / GRAVITY, 12, dt);
    this.gLat = THREE.MathUtils.damp(this.gLat, this.aLat / GRAVITY, 12, dt);
    this.gripUsage = THREE.MathUtils.clamp(Math.hypot(this.gLong, this.gLat) / MU_ROAD, 0, 1);
    this.absActive = frameAbs;
    this.tcsActive = frameTcs;
    this.escActive = frameEsc;

    this.distanceM += totalDistDelta;
    this.tripTimeSec += dt;
    this.score += totalDistDelta;
    this.saveAccum += dt;
    if (this.saveAccum >= 5 && this.distanceM > this.bestDistanceM) {
      this.saveAccum = 0;
      this.bestDistanceM = this.distanceM;
      this.bestScore = Math.max(this.bestScore, Math.floor(this.score));
      this.onNewBest?.(this.bestDistanceM, this.bestScore);
    }

    // Apply physical pose & terrain slope to 3D supercar
    this.playerCar.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.playerCar.root.rotation.set(this.slopePitch, -this.yaw, this.slopeRoll);
    this.playerCar.bodyPivot.position.y = this.suspensionHeave;
    this.playerCar.bodyPivot.rotation.set(this.bodyPitch, 0, this.bodyRoll);
    for (const fw of this.playerCar.frontWheels) fw.rotation.y = -this.steerAngle;
    for (const sp of this.playerCar.spinGroups) sp.rotation.x = -this.wheelSpin;
    const brakeLightsOn =
      handbrakeActive || (this.gear === -1 ? ctrl.accelerate && this.vLong < -0.15 : ctrl.brake);
    this.playerCar.setBraking(brakeLightsOn);
    this.playerCar.setNitro(this.nitroActive, this.elapsedSec);

    // Subtle biome atmosphere modulation (desert dust haze / mountain mist)
    if (this.settings.timeOfDay !== 'rain') {
      const fog = this.scene.fog as THREE.FogExp2;
      const baseDensity =
        this.settings.timeOfDay === 'day'
          ? 0.00042
          : this.settings.timeOfDay === 'sunset'
            ? 0.00055
            : 0.00095;
      const targetDensity =
        this.currentBiome === 'mountain'
          ? baseDensity * 1.45
          : this.currentBiome === 'desert'
            ? baseDensity * 1.25
            : baseDensity;
      fog.density = THREE.MathUtils.damp(fog.density, targetDensity, 2.5, dt);
    }

    // Keep shadow camera & local wet-road Reflector centered on player anywhere in the 6 km world
    this.moonKey.position.set(this.playerX + 80, this.playerY + 95, this.playerZ + 60);
    this.moonKey.target.position.set(this.playerX, this.playerY, this.playerZ);
    this.moonKey.target.updateMatrixWorld();
    this.city.update(this.playerX, this.playerZ, this.elapsedSec);

    // Update roaming network traffic + Newtonian collisions
    this.updateTraffic(dt, true);

    const rpmRatio = THREE.MathUtils.clamp((this.engineRpm - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1);
    this.audio.update({
      active: true,
      speedKmh: this.speedKmh,
      rpmRatio,
      nitroActive: this.nitroActive,
    });
  }

  private updateRainAndSparks(dt: number): void {
    const speedFactor = this.screen === 'garage' ? 0.35 : Math.max(0.45, this.speedKmh / 100);
    const streakLen = 0.65 + speedFactor * 1.4;
    const fallSpeed = 24 + speedFactor * 26;
    const fx = Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);

    let ptr = 0;
    for (let i = 0; i < MAX_RAIN; i++) {
      if (i >= this.activeRainCount) {
        this.rainPositions[ptr++] = 0;
        this.rainPositions[ptr++] = -90;
        this.rainPositions[ptr++] = 0;
        this.rainPositions[ptr++] = 0;
        this.rainPositions[ptr++] = -90;
        this.rainPositions[ptr++] = 0;
        continue;
      }
      const bi = i * 4;
      let rx = this.rainSeeds[bi];
      let ry = this.rainSeeds[bi + 1];
      let rz = this.rainSeeds[bi + 2];
      const sp = this.rainSeeds[bi + 3];

      ry -= fallSpeed * sp * dt;

      if (ry < this.playerY) {
        rx = this.playerX + (Math.random() - 0.5) * 68 + fx * 14;
        ry = this.playerY + 14 + Math.random() * 12;
        rz = this.playerZ + (Math.random() - 0.5) * 68 + fz * 14;
      } else {
        // Wrap gently around player box as we roam across the 6 km world
        const dx = rx - this.playerX;
        const dz = rz - this.playerZ;
        if (dx > 38) rx -= 76;
        else if (dx < -38) rx += 76;
        if (dz > 38) rz -= 76;
        else if (dz < -38) rz += 76;
      }
      this.rainSeeds[bi] = rx;
      this.rainSeeds[bi + 1] = ry;
      this.rainSeeds[bi + 2] = rz;

      this.rainPositions[ptr++] = rx;
      this.rainPositions[ptr++] = ry;
      this.rainPositions[ptr++] = rz;
      this.rainPositions[ptr++] = rx + fx * streakLen * 0.85;
      this.rainPositions[ptr++] = ry + streakLen * 0.72;
      this.rainPositions[ptr++] = rz + fz * streakLen * 0.85;
    }
    (this.rainGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.rainMat.opacity = Math.min(0.55, 0.28 + speedFactor * 0.12);

    // Wet road splash rings centered around player
    for (let i = 0; i < MAX_SPLASHES; i++) {
      const s = this.splashes[i];
      s.age += dt;
      if (s.age >= s.maxAge || Math.hypot(s.x - this.playerX, s.z - this.playerZ) > 55) {
        s.age = 0;
        s.maxAge = 0.25 + Math.random() * 0.32;
        s.x = this.playerX + (Math.random() - 0.5) * 34 + fx * 18;
        s.z = this.playerZ + (Math.random() - 0.5) * 34 + fz * 18;
        s.scale = 0.35 + Math.random() * 0.65;
      }
      const p = s.age / s.maxAge;
      const sc = s.scale * (0.25 + p * 1.45);
      this.splashDummy.position.set(s.x, this.playerY + 0.08, s.z);
      this.splashDummy.scale.set(sc, 1, sc);
      this.splashDummy.rotation.set(0, 0, 0);
      this.splashDummy.updateMatrix();
      this.splashMesh.setMatrixAt(i, this.splashDummy.matrix);
    }
    this.splashMesh.instanceMatrix.needsUpdate = true;

    // Sparks update
    let spPtr = 0;
    for (const sp of this.sparks) {
      if (sp.active) {
        sp.life += dt;
        sp.vy -= 18 * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.z += sp.vz * dt;
        if (sp.y < 0.05) {
          sp.y = 0.05;
          sp.vy *= -0.45;
        }
        if (sp.life >= sp.maxLife) {
          sp.active = false;
          sp.y = -50;
        }
      }
      this.sparkPositions[spPtr++] = sp.x;
      this.sparkPositions[spPtr++] = sp.y;
      this.sparkPositions[spPtr++] = sp.z;
    }
    (this.sparkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // Gentle pulse on waypoint beacon
    if (this.waypointGroup.visible) {
      const s = 1 + Math.sin(this.elapsedSec * 3.0) * 0.08;
      this.waypointRingMesh.scale.set(s, s, 1);
    }
  }

  private updateCamera(dt: number): void {
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    if (this.screen === 'garage') {
      const dist = 6.9;
      const tx = this.playerX + Math.sin(this.garageYaw) * Math.cos(this.garagePitch) * dist;
      const ty = this.playerY + 1.2 + Math.sin(this.garagePitch) * dist;
      const tz = this.playerZ + Math.cos(this.garageYaw) * Math.cos(this.garagePitch) * dist;
      this.camPos.x = THREE.MathUtils.damp(this.camPos.x, tx, 8, dt);
      this.camPos.y = THREE.MathUtils.damp(this.camPos.y, ty, 8, dt);
      this.camPos.z = THREE.MathUtils.damp(this.camPos.z, tz, 8, dt);
      this.camLook.set(this.playerX, this.playerY + 0.85, this.playerZ);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 46, 5, dt);
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      return;
    }

    if (this.screen === 'menu') {
      const dist = 7.8;
      const sway = Math.sin(this.elapsedSec * 0.35) * 1.1;
      const tx = this.playerX - sinY * dist + cosY * sway;
      const ty = this.playerY + 2.75 + Math.cos(this.elapsedSec * 0.25) * 0.14;
      const tz = this.playerZ + cosY * dist + sinY * sway;
      this.camPos.lerp(new THREE.Vector3(tx, ty, tz), 1 - Math.exp(-5 * dt));
      this.camLook.set(this.playerX + sinY * 26, this.playerY + 1.8, this.playerZ - cosY * 26);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 58, 4, dt);
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      return;
    }

    if (this.cameraView === 'hood' && this.screen === 'playing') {
      const targetFov = 64 + Math.max(0, (this.speedKmh - 110) / 100) * 10;
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
      this.camera.updateProjectionMatrix();
      const vib = this.speedKmh > 140 ? ((this.speedKmh - 140) / 70) * 0.02 : 0;
      this.camera.position.set(
        this.playerX + sinY * 0.42 + (Math.random() - 0.5) * vib,
        this.playerY + 1.26 + this.suspensionHeave * 0.9,
        this.playerZ - cosY * 0.42,
      );
      this.camera.lookAt(
        this.playerX + sinY * 42,
        this.playerY + 1.05 + (this.bodyPitch + this.slopePitch) * 28,
        this.playerZ - cosY * 42,
      );
      return;
    }

    // 360° Chase Camera orbiting smoothly behind the car's heading yaw & elevation
    const highSpeedNorm = Math.max(0, (this.speedKmh - 130) / 85);
    const targetFov = 58 + highSpeedNorm * 11 + (this.nitroActive ? 4.5 : 0);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
    this.camera.updateProjectionMatrix();

    const followDist = 7.9 + highSpeedNorm * 0.45 + (this.nitroActive ? 0.25 : 0) + this.gLong * 0.24;
    const latOffset = -this.gLat * 0.25;
    const tx = this.playerX - sinY * followDist + cosY * latOffset;
    const ty = this.playerY + 3.15 - highSpeedNorm * 0.18 + this.suspensionHeave * 0.35 - Math.sin(this.slopePitch) * 2.2;
    const tz = this.playerZ + cosY * followDist + sinY * latOffset;

    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, tx, 7.2, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, Math.max(this.playerY + 1.1, ty), 7.5, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, tz, 7.2, dt);

    const speedVib = this.screen === 'playing' && this.speedKmh > 155 ? ((this.speedKmh - 155) / 55) * 0.04 : 0;
    const shakeAmp = this.camShake * 0.26 + speedVib;
    const sx = shakeAmp > 0 ? (Math.random() - 0.5) * shakeAmp : 0;
    const sy = shakeAmp > 0 ? (Math.random() - 0.5) * shakeAmp : 0;
    this.camShake = Math.max(0, this.camShake - dt * 2.5);

    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    const lookX = this.playerX + sinY * 26;
    const lookY = this.playerY + 1.55 + this.bodyPitch * 1.8 + Math.sin(this.slopePitch) * 14;
    const lookZ = this.playerZ - cosY * 26;
    this.camLook.x = THREE.MathUtils.damp(this.camLook.x, lookX, 9.5, dt);
    this.camLook.y = THREE.MathUtils.damp(this.camLook.y, lookY, 8.5, dt);
    this.camLook.z = THREE.MathUtils.damp(this.camLook.z, lookZ, 9.5, dt);
    this.camera.lookAt(this.camLook);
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

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDtMs = now - this.lastTime;
    this.lastTime = now;
    const dt = Math.min(rawDtMs * 0.001, 0.05);
    this.elapsedSec += dt;

    if (!this.isSoftwareGl && this.settings.quality === 'auto') {
      this.avgFrameMs = this.avgFrameMs * 0.94 + rawDtMs * 0.06;
      if (this.avgFrameMs > 30 && this.effectiveQuality === 'high') {
        this.effectiveQuality = 'medium';
        this.activeRainCount = 460;
      }
    }

    this.updateSimulation(dt);
    this.updateRainAndSparks(dt);
    this.updateCamera(dt);

    if (this.postFx && !this.isSoftwareGl) {
      const bloomBase =
        this.effectiveQuality === 'high' ? 0.56 : this.effectiveQuality === 'medium' ? 0.44 : 0.25;
      this.postFx.update({
        timeSec: this.elapsedSec,
        speedKmh: this.screen === 'playing' ? this.speedKmh : this.screen === 'menu' ? 88 : 0,
        nitroActive: this.nitroActive && this.screen === 'playing',
        focusDist: this.screen === 'garage' ? 6.9 : 8.2,
        dofEnabled: this.settings.depthOfField && this.effectiveQuality === 'high' && this.screen !== 'garage',
        motionBlurEnabled: this.settings.motionBlur && this.screen === 'playing',
        bloomStrength: bloomBase,
      });
      this.postFx.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.hudAccum += dt;
    if (this.screen === 'playing' && this.hudAccum >= 0.05) {
      this.hudAccum = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);

    this.city.dispose();
    this.playerCar.dispose();
    this.trafficPool.forEach((e) => e.mesh.dispose());
    this.rainGeo.dispose();
    this.rainMat.dispose();
    this.sparkGeo.dispose();
    (this.sparkPoints.material as THREE.Material).dispose();
    this.splashMesh.geometry.dispose();
    (this.splashMesh.material as THREE.Material).dispose();
    this.waypointBeaconMesh.geometry.dispose();
    (this.waypointBeaconMesh.material as THREE.Material).dispose();
    this.waypointRingMesh.geometry.dispose();
    (this.waypointRingMesh.material as THREE.Material).dispose();
    this.postFx?.dispose();
    this.envRt?.dispose();
    this.pmrem.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
