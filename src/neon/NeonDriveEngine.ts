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
  getTrafficDensityMultiplier,
  sampleGroundHeight,
  sampleGroundInfo,
  type MapEdge,
} from './cityMap.ts';
import { buildOpenCity, type OpenCityEnvironment } from './openCityBuilder.ts';
import { createNeonPostFx, type NeonPostFx } from './postFx.ts';
import { createGlowSpriteTexture, createSplashRingTexture } from './textures.ts';
import { buildTrafficVehicle, type TrafficMesh } from './trafficModels.ts';
import {
  NPC_VEHICLE_DATA,
  pickPersonalityForKind,
  type DriverPersonality,
} from './npcCatalog.ts';
import {
  createWorldTransportSystem,
  type WorldTransportSystem,
} from './worldTransport.ts';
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
import {
  AIR_DENSITY,
  FUEL_DENSITY_KG_PER_L,
  GRAVITY,
  SURFACE_MATERIALS,
  VEHICLE_CLASSES,
  clamp,
  computeBrakeFadeFactor,
  computeEffectiveMu,
  computeFuelBurnRateLps,
  computeSlipRatio,
  computeWindVector,
  createInitialWheels,
  pacejkaNormalized,
  resolveBuildingCollision,
  resolveOBBCollision,
  resolveVehiclePairImpulse,
  sampleVehicleEngineTorque,
  stepWheelThermals,
  type VehiclePhysicsSpec,
  type WheelState,
} from './vehiclePhysics.ts';

interface TrafficEntity {
  active: boolean;
  edge: MapEdge;
  dir: 1 | -1; // 1 = from -> to, -1 = to -> from
  distAlong: number; // meters from travel start node
  laneOffset: number; // positive right-hand offset from centerline
  x: number;
  z: number;
  speedMs: number;
  targetSpeedMs: number;
  vx: number; // world X velocity m/s
  vz: number; // world Z velocity m/s
  bumpVx: number; // temporary post-collision lateral/long impulse velocity
  bumpVz: number;
  bumpOffsetX: number; // persistent post-collision world displacement so hit cars slide aside
  bumpOffsetZ: number;
  yaw: number; // rightward heading rad (0 = North -Z, +PI/2 = East +X)
  prevYaw: number;
  yawRate: number;
  mass: number;
  wheelRadius: number;
  personality: DriverPersonality;
  trailerAngle: number;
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
const POOL_SIZE = 28;
const TRAFFIC_POOL_KINDS: TrafficKind[] = [
  'sedan',
  'sedan',
  'hatchback',
  'hatchback',
  'suv',
  'suv',
  'taxi',
  'taxi',
  'coupe',
  'convertible',
  'wagon',
  'offroad_suv',
  'sports',
  'supercar',
  'pickup',
  'pickup',
  'van',
  'bus',
  'school_bus',
  'coach',
  'truck',
  'semi_truck',
  'tanker',
  'mixer',
  'police',
  'ambulance',
  'fire_engine',
  'motorcycle',
  'bicycle',
  'tractor',
];
const START_X = 1750;
const START_Z = 1220;
const FIXED_DT = 1 / 120; // 120 Hz deterministic fixed physics timestep (frame-rate independent)
const MU_ROAD = SURFACE_MATERIALS.asphalt.muPeak;
const WHEEL_RADIUS = VEHICLE_CLASSES.supercar.wheelRadius;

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
  private worldTransport!: WorldTransportSystem;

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
  private engineRpm = VEHICLE_CLASSES.supercar.idleRpm;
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

  // Extended SI-unit physics state (4-wheel, airborne, fuel, thermals, damage, fixed-timestep)
  private vehicleSpec: VehiclePhysicsSpec = VEHICLE_CLASSES.supercar;
  private wheels: [WheelState, WheelState, WheelState, WheelState] = createInitialWheels();
  private physicsAccum = 0;
  private playerVy = 0;
  private airborne = false;
  private fuelL = VEHICLE_CLASSES.supercar.fuelCapacityL;
  private integrity = 100;
  private steeringPullRad = 0;
  private windSpeedMs = 0;
  private buildingCooldown = 0;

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
    this.vehicleSpec = VEHICLE_CLASSES[this.settings.vehicleClass] ?? VEHICLE_CLASSES.supercar;
    this.fuelL = this.vehicleSpec.fuelCapacityL;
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

    // Pre-allocate diverse 25-archetype roaming road traffic pool
    this.scene.add(this.trafficGroup);
    const defaultEdge = CITY_MAP.edges[0];
    for (let i = 0; i < POOL_SIZE; i++) {
      const kind = TRAFFIC_POOL_KINDS[i % TRAFFIC_POOL_KINDS.length];
      const spec = NPC_VEHICLE_DATA[kind];
      const personality = pickPersonalityForKind(kind);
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
        speedMs: spec.citySpeedMs * personality.speedMult,
        targetSpeedMs: spec.citySpeedMs * personality.speedMult,
        vx: 0,
        vz: 0,
        bumpVx: 0,
        bumpVz: 0,
        bumpOffsetX: 0,
        bumpOffsetZ: 0,
        yaw: 0,
        prevYaw: 0,
        yawRate: 0,
        mass: spec.massKg,
        wheelRadius: spec.wheelRadius,
        personality,
        trailerAngle: 0,
        mesh,
        collisionCooldown: 0,
      });
    }

    // Live railway trains, airplanes, helicopters, ocean/bay ships & animated site vehicles
    this.worldTransport = createWorldTransportSystem();
    this.scene.add(this.worldTransport.group);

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
    this.playerVy = 0;
    this.airborne = false;
    this.speedKmh = 0;
    this.gear = 1;
    this.physicsAccum = 0;
    this.fuelL = this.vehicleSpec.fuelCapacityL;
    this.integrity = 100;
    this.steeringPullRad = 0;
    this.wheels = createInitialWheels();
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
    this.playerVy = 0;
    this.airborne = false;
    this.yaw = 0;
    this.yawRate = 0;
    this.aLong = 0;
    this.aLat = 0;
    this.gLong = 0;
    this.gLat = 0;
    this.gripUsage = 0;
    this.gear = 1;
    this.vehicleSpec = VEHICLE_CLASSES[this.settings.vehicleClass] ?? VEHICLE_CLASSES.supercar;
    this.engineRpm = this.vehicleSpec.idleRpm;
    this.fuelL = this.vehicleSpec.fuelCapacityL;
    this.integrity = 100;
    this.steeringPullRad = 0;
    this.buildingCooldown = 0;
    this.physicsAccum = 0;
    this.wheels = createInitialWheels();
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
    const prevClass = this.settings.vehicleClass;
    this.settings = { ...settings };
    const nextSpec = VEHICLE_CLASSES[settings.vehicleClass] ?? VEHICLE_CLASSES.supercar;
    if (prevClass !== nextSpec.id || this.vehicleSpec.id !== nextSpec.id) {
      this.vehicleSpec = nextSpec;
      this.fuelL = nextSpec.fuelCapacityL;
      this.wheels = createInitialWheels();
      this.integrity = 100;
      this.steeringPullRad = 0;
      if (this.engineRpm < nextSpec.idleRpm || this.engineRpm > nextSpec.redlineRpm) {
        this.engineRpm = nextSpec.idleRpm;
      }
    }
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
    ent.bumpOffsetX = 0;
    ent.bumpOffsetZ = 0;
    ent.yawRate = 0;
    ent.collisionCooldown = 0;
    ent.trailerAngle = 0;
    const spec = NPC_VEHICLE_DATA[ent.mesh.kind];
    const isHighway = edge.tier === 'highway' || edge.tier === 'bridge' || edge.tier === 'suspension_bridge';
    const base = isHighway ? spec.highwaySpeedMs : spec.citySpeedMs;
    ent.targetSpeedMs = base * ent.personality.speedMult;
    ent.speedMs = ent.targetSpeedMs * (0.88 + Math.random() * 0.22);
    this.syncTrafficPose(ent);
    ent.prevYaw = ent.yaw;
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
    ent.x = startX + fx * ent.distAlong + rx * ent.laneOffset + ent.bumpOffsetX;
    ent.z = startZ + fz * ent.distAlong + rz * ent.laneOffset + ent.bumpOffsetZ;
    const edgeT = ent.edge.length > 0 ? ent.distAlong / ent.edge.length : 0;
    const deckT = ent.dir === 1 ? edgeT : 1 - edgeT;
    const isBridge = ent.edge.tier === 'bridge' || ent.edge.tier === 'suspension_bridge';
    // Exact rendered surface match (+0.14 bridge, +0.36 land road) so NPC tires sit on asphalt
    const ty = getEdgeDeckY(ent.edge, deckT) + (isBridge ? 0.14 : 0.36);
    const dtT = ent.edge.length > 0 ? Math.min(0.06, 4.0 / ent.edge.length) : 0.02;
    const tAhead = Math.max(0, Math.min(1, deckT + ent.dir * dtT));
    const tBehind = Math.max(0, Math.min(1, deckT - ent.dir * dtT));
    const yAhead = getEdgeDeckY(ent.edge, tAhead);
    const yBehind = getEdgeDeckY(ent.edge, tBehind);
    const spanDist = Math.max(0.5, Math.abs(tAhead - tBehind) * ent.edge.length);
    const slopePitch = Math.max(-0.42, Math.min(0.42, Math.atan2(yAhead - yBehind, spanDist)));
    ent.yaw = Math.atan2(fx, -fz);
    ent.vx = fx * ent.speedMs + ent.bumpVx;
    ent.vz = fz * ent.speedMs + ent.bumpVz;
    ent.mesh.group.position.set(ent.x, ty, ent.z);
    // Vehicle models face local -Z, so rotation.order = 'YXZ', x = +slopePitch uphill, y = -yaw
    ent.mesh.group.rotation.order = 'YXZ';
    ent.mesh.group.rotation.set(slopePitch, -ent.yaw, 0);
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

  private getVehicleMassKg(): number {
    return this.vehicleSpec.dryMassKg + this.fuelL * FUEL_DENSITY_KG_PER_L;
  }

  private sampleEngineTorque(rpm: number, boostActive: boolean): number {
    return sampleVehicleEngineTorque(this.vehicleSpec, rpm, boostActive);
  }

  private buildHudSnapshot(isNewBest = false): HudSnapshot {
    const spec = this.vehicleSpec;
    const rpmRatio = THREE.MathUtils.clamp(
      (this.engineRpm - spec.idleRpm) / Math.max(1000, spec.redlineRpm - spec.idleRpm),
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
      if (ent.active && ent.mesh.group.visible) {
        trafficDots.push({ x: Math.round(ent.x), z: Math.round(ent.z) });
      }
    }

    let avgTireTemp = 0;
    let maxBrakeTemp = 0;
    let avgWear = 0;
    for (let i = 0; i < 4; i++) {
      avgTireTemp += this.wheels[i].tempC;
      if (this.wheels[i].brakeTempC > maxBrakeTemp) maxBrakeTemp = this.wheels[i].brakeTempC;
      avgWear += this.wheels[i].wear;
    }
    avgTireTemp *= 0.25;
    avgWear *= 0.25;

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
      integrity: Math.round(this.integrity),
      absActive: this.absActive,
      tcsActive: this.tcsActive,
      escActive: this.escActive,
      gLong: this.gLong,
      gLat: this.gLat,
      gripUsage: this.gripUsage,
      throttleInput: this.throttleInput,
      brakeInput: this.brakeInput,
      fuelPct: Math.round((this.fuelL / Math.max(1, spec.fuelCapacityL)) * 100),
      tireTempC: Math.round(avgTireTemp),
      brakeTempC: Math.round(maxBrakeTemp),
      tireWearPct: Math.round((1 - avgWear) * 100),
      airborne: this.airborne,
      windSpeedMs: Math.round(this.windSpeedMs * 10) / 10,
      realismMode: this.settings.realismMode,
      vehicleClass: spec.id,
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

  private updateTraffic(dt: number, _collideWithPlayer: boolean): void {
    const nearby = this.findNearbyEdges(this.playerX, this.playerZ, 1200);
    const maxVisible = Math.max(
      4,
      Math.round(this.trafficPool.length * getTrafficDensityMultiplier(this.playerX, this.playerZ)),
    );

    for (let tIdx = 0; tIdx < this.trafficPool.length; tIdx++) {
      const ent = this.trafficPool[tIdx];
      const shouldShow = tIdx < maxVisible;
      ent.mesh.group.visible = shouldShow && ent.active;
      if (!ent.active || !shouldShow) continue;

      const spec = NPC_VEHICLE_DATA[ent.mesh.kind];
      const isHighway = ent.edge.tier === 'highway' || ent.edge.tier === 'bridge' || ent.edge.tier === 'suspension_bridge';
      const rainMult = this.settings.timeOfDay === 'rain' ? 0.82 : 1.0;
      let desiredSpeed = (isHighway ? spec.highwaySpeedMs : spec.citySpeedMs) * ent.personality.speedMult * rainMult;

      // Active Traffic Sensor: maintain physical following gap (minGap + speed * timeGap) ahead on same edge/lane
      const desiredGap = ent.personality.minGapM + ent.speedMs * ent.personality.timeGapSec * (this.settings.timeOfDay === 'rain' ? 1.25 : 1.0);
      let braking = false;
      for (let j = 0; j < maxVisible; j++) {
        if (j === tIdx) continue;
        const other = this.trafficPool[j];
        if (!other.active || other.edge.id !== ent.edge.id || other.dir !== ent.dir) continue;
        if (Math.abs(other.laneOffset - ent.laneOffset) > 1.8) continue;
        const gap = other.distAlong - ent.distAlong - (ent.mesh.halfLength + other.mesh.halfLength);
        if (gap > -1 && gap < desiredGap) {
          desiredSpeed = Math.min(desiredSpeed, Math.max(0, other.speedMs * (gap / Math.max(1, desiredGap))));
          if (gap < desiredGap * 0.72) braking = true;
        }
      }

      // Railway level-crossing yield when a live train is crossing nearby
      if (this.worldTransport.isTrainNear(ent.x, ent.z, 26)) {
        desiredSpeed = 0;
        braking = true;
      }

      ent.targetSpeedMs = desiredSpeed;
      const dv = ent.targetSpeedMs - ent.speedMs;
      const rate = dv >= 0 ? spec.accelMs2 * ent.personality.accelMult : spec.brakeMs2 * 1.45;
      ent.speedMs = Math.max(0, ent.speedMs + clamp(dv, -rate * dt, rate * dt));
      ent.mesh.setBraking(braking || dv < -0.8);

      // Integrate and smoothly damp post-collision slide offset & velocity
      ent.bumpOffsetX = clamp(ent.bumpOffsetX + ent.bumpVx * dt, -6.5, 6.5);
      ent.bumpOffsetZ = clamp(ent.bumpOffsetZ + ent.bumpVz * dt, -6.5, 6.5);
      ent.bumpVx = THREE.MathUtils.damp(ent.bumpVx, 0, 2.4, dt);
      ent.bumpVz = THREE.MathUtils.damp(ent.bumpVz, 0, 2.4, dt);
      ent.bumpOffsetX = THREE.MathUtils.damp(ent.bumpOffsetX, 0, 0.75, dt);
      ent.bumpOffsetZ = THREE.MathUtils.damp(ent.bumpOffsetZ, 0, 0.75, dt);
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

      ent.prevYaw = ent.yaw;
      this.syncTrafficPose(ent);

      // Articulated semi-truck trailer swings smoothly during turns
      if (ent.mesh.trailerPivot) {
        let dYaw = ent.yaw - ent.prevYaw;
        if (dYaw > Math.PI) dYaw -= Math.PI * 2;
        if (dYaw < -Math.PI) dYaw += Math.PI * 2;
        ent.trailerAngle = THREE.MathUtils.damp(ent.trailerAngle + dYaw * 0.8, 0, 2.4, dt);
        ent.mesh.trailerPivot.rotation.y = clamp(ent.trailerAngle, -0.55, 0.55);
      }

      // Motorcycles & bicycles lean gently into turns
      if (spec.isTwoWheeler) {
        let dYaw = ent.yaw - ent.prevYaw;
        if (dYaw > Math.PI) dYaw -= Math.PI * 2;
        if (dYaw < -Math.PI) dYaw += Math.PI * 2;
        ent.mesh.group.rotation.z = clamp(dYaw * 6.5, -0.32, 0.32);
      }

      // Rotating concrete mixer drum
      if (ent.mesh.rotatingDrum) {
        ent.mesh.rotatingDrum.rotation.z += dt * 1.45;
      }

      // Flashing emergency light bars (police, ambulance, fire engine) & amber beacons
      if (ent.mesh.emergencyRed && ent.mesh.emergencyBlue) {
        const flash = Math.floor(this.elapsedSec * 7 + tIdx) % 2 === 0;
        for (const m of ent.mesh.emergencyRed) m.visible = flash;
        for (const m of ent.mesh.emergencyBlue) m.visible = !flash;
      }
      if (ent.mesh.amberBeacons) {
        const blink = Math.sin(this.elapsedSec * 5 + tIdx) > 0;
        for (const b of ent.mesh.amberBeacons) b.visible = blink;
      }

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
    }

    // Lightweight solid NPC-vs-NPC separation so traffic never passes through other vehicles
    for (let i = 0; i < maxVisible; i++) {
      const a = this.trafficPool[i];
      if (!a.active || !a.mesh.group.visible) continue;
      for (let j = i + 1; j < maxVisible; j++) {
        const b = this.trafficPool[j];
        if (!b.active || !b.mesh.group.visible) continue;
        const maxR = a.mesh.halfLength + b.mesh.halfLength + 1.0;
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        if (dx * dx + dz * dz > maxR * maxR) continue;
        const hit = resolveOBBCollision(
          a.x, a.z, a.yaw, a.mesh.halfWidth, a.mesh.halfLength,
          b.x, b.z, b.yaw, b.mesh.halfWidth, b.mesh.halfLength,
        );
        if (hit.collided) {
          const invA = 1 / a.mass;
          const invB = 1 / b.mass;
          const sum = invA + invB;
          const pushA = (hit.penetration + 0.05) * (invA / sum);
          const pushB = (hit.penetration + 0.05) * (invB / sum);
          a.bumpOffsetX = clamp(a.bumpOffsetX + hit.nx * pushA, -6.5, 6.5);
          a.bumpOffsetZ = clamp(a.bumpOffsetZ + hit.nz * pushA, -6.5, 6.5);
          b.bumpOffsetX = clamp(b.bumpOffsetX - hit.nx * pushB, -6.5, 6.5);
          b.bumpOffsetZ = clamp(b.bumpOffsetZ - hit.nz * pushB, -6.5, 6.5);
          this.syncTrafficPose(a);
          this.syncTrafficPose(b);
        }
      }
    }
  }

  /**
   * 120 Hz fixed-timestep solid rigid-body collision solver for player vs:
   * - All 25 NPC road vehicle archetypes (exact 2D SAT OBB)
   * - Articulated semi-truck trailers (real world rotated pose)
   * - All 3 railway trains & 4 site vehicles
   * - Solid bridge guardrails
   */
  private resolveSolidWorldVehicles(
    massKg: number,
    spec: VehiclePhysicsSpec,
    pVxIn: number,
    pVzIn: number,
  ): { pVx: number; pVz: number } {
    let pVx = pVxIn;
    let pVz = pVzIn;
    const playerHalfW = Math.max(0.95, spec.trackF * 0.5 + 0.16);
    const playerHalfL = Math.max(2.15, (spec.wheelbaseF + spec.wheelbaseR) * 0.5 + 0.92);

    const recordImpact = (
      contactX: number,
      contactZ: number,
      deltaV: number,
      tangentialSpeed: number,
      energyLossJ: number,
      cooldownHolder?: TrafficEntity,
    ) => {
      if (deltaV < 0.85 && tangentialSpeed < 3.0) return;
      if (cooldownHolder && cooldownHolder.collisionCooldown > 0) return;
      if (!cooldownHolder && this.buildingCooldown > 0) return;
      if (cooldownHolder) cooldownHolder.collisionCooldown = 0.42;
      else this.buildingCooldown = 0.32;

      this.contacts += 1;
      const sparkCount = Math.min(28, Math.max(6, Math.round(deltaV * 1.6 + tangentialSpeed * 0.4)));
      this.spawnSparks(contactX, this.playerY + 0.78, contactZ, sparkCount);
      this.camShake = Math.max(this.camShake, clamp(deltaV * 0.055, 0.12, 0.72));
      this.audio.playImpact(deltaV > 6.5);
      this.pitchVel -= Math.min(0.65, deltaV * 0.06);
      if (this.settings.realismMode !== 'accessible' && deltaV > 1.8) {
        const dmg = Math.min(22, deltaV * (this.settings.realismMode === 'advanced' ? 1.35 : 0.7));
        this.integrity = Math.max(15, this.integrity - dmg);
      }
      this.nearMissText =
        deltaV > 2.2
          ? `Impact · ${Math.round(energyLossJ / 1000)} kJ`
          : 'Vehicle contact';
      this.nearMissTimer = 1.25;
    };

    // 1. All active NPC road vehicles + articulated semi-truck trailers
    for (let i = 0; i < this.trafficPool.length; i++) {
      const ent = this.trafficPool[i];
      if (!ent.active || !ent.mesh.group.visible) continue;
      // Fast broadphase reject
      const reach = playerHalfL + ent.mesh.halfLength + 3.0;
      const ddx = this.playerX - ent.x;
      const ddz = this.playerZ - ent.z;
      if (ddx * ddx + ddz * ddz > reach * reach) continue;

      if (ent.mesh.kind === 'semi_truck' && ent.mesh.trailerPivot) {
        const sinE = Math.sin(ent.yaw);
        const cosE = Math.cos(ent.yaw);
        const fx = sinE;
        const fz = -cosE;
        const baseVx = fx * ent.speedMs;
        const baseVz = fz * ent.speedMs;

        // Tractor cab OBB (local z = -6.54 .. -3.4 -> center +4.97 * fwd)
        const cabX = ent.x + fx * 4.97;
        const cabZ = ent.z + fz * 4.97;
        const cabHit = resolveOBBCollision(
          this.playerX, this.playerZ, this.yaw, playerHalfW, playerHalfL,
          cabX, cabZ, ent.yaw, 1.27, 1.65,
        );
        if (cabHit.collided) {
          const res = resolveVehiclePairImpulse(
            this.playerX, this.playerZ, pVx, pVz, massKg, spec.iz,
            cabX, cabZ, ent.vx, ent.vz, 8200,
            cabHit.nx, cabHit.nz, cabHit.penetration, cabHit.contactX, cabHit.contactZ,
          );
          this.playerX = res.ax;
          this.playerZ = res.az;
          pVx = res.aVx;
          pVz = res.aVz;
          this.yawRate = clamp(this.yawRate + res.aYawRateDelta, -2.5, 2.5);
          ent.bumpOffsetX = clamp(ent.bumpOffsetX + (res.bx - cabX), -6.5, 6.5);
          ent.bumpOffsetZ = clamp(ent.bumpOffsetZ + (res.bz - cabZ), -6.5, 6.5);
          ent.bumpVx = clamp(res.bVx - baseVx, -24, 24);
          ent.bumpVz = clamp(res.bVz - baseVz, -24, 24);
          this.syncTrafficPose(ent);
          recordImpact(cabHit.contactX, cabHit.contactZ, res.dvA, res.tangentialSpeed, res.energyLossJ, ent);
        }

        // Articulated trailer OBB (pivot at local z = -3.4, body center at local +5.2 inside trailerPivot)
        const pivotX = ent.x + fx * 3.4;
        const pivotZ = ent.z + fz * 3.4;
        const trailerYaw = ent.yaw - ent.trailerAngle;
        const trFwdX = Math.sin(trailerYaw);
        const trFwdZ = -Math.cos(trailerYaw);
        const trX = pivotX - trFwdX * 5.2;
        const trZ = pivotZ - trFwdZ * 5.2;
        const trHit = resolveOBBCollision(
          this.playerX, this.playerZ, this.yaw, playerHalfW, playerHalfL,
          trX, trZ, trailerYaw, 1.24, 5.3,
        );
        if (trHit.collided) {
          const res = resolveVehiclePairImpulse(
            this.playerX, this.playerZ, pVx, pVz, massKg, spec.iz,
            trX, trZ, ent.vx, ent.vz, 16500,
            trHit.nx, trHit.nz, trHit.penetration, trHit.contactX, trHit.contactZ,
          );
          this.playerX = res.ax;
          this.playerZ = res.az;
          pVx = res.aVx;
          pVz = res.aVz;
          this.yawRate = clamp(this.yawRate + res.aYawRateDelta, -2.5, 2.5);
          ent.bumpOffsetX = clamp(ent.bumpOffsetX + (res.bx - trX), -6.5, 6.5);
          ent.bumpOffsetZ = clamp(ent.bumpOffsetZ + (res.bz - trZ), -6.5, 6.5);
          ent.bumpVx = clamp(res.bVx - baseVx, -20, 20);
          ent.bumpVz = clamp(res.bVz - baseVz, -20, 20);
          this.syncTrafficPose(ent);
          recordImpact(trHit.contactX, trHit.contactZ, res.dvA, res.tangentialSpeed, res.energyLossJ, ent);
        }
        continue;
      }

      const hit = resolveOBBCollision(
        this.playerX, this.playerZ, this.yaw, playerHalfW, playerHalfL,
        ent.x, ent.z, ent.yaw, ent.mesh.halfWidth, ent.mesh.halfLength,
      );
      if (hit.collided) {
        const fx = Math.sin(ent.yaw);
        const fz = -Math.cos(ent.yaw);
        const baseVx = fx * ent.speedMs;
        const baseVz = fz * ent.speedMs;
        const res = resolveVehiclePairImpulse(
          this.playerX, this.playerZ, pVx, pVz, massKg, spec.iz,
          ent.x, ent.z, ent.vx, ent.vz, ent.mass,
          hit.nx, hit.nz, hit.penetration, hit.contactX, hit.contactZ,
        );
        this.playerX = res.ax;
        this.playerZ = res.az;
        pVx = res.aVx;
        pVz = res.aVz;
        this.yawRate = clamp(this.yawRate + res.aYawRateDelta, -2.5, 2.5);
        ent.bumpOffsetX = clamp(ent.bumpOffsetX + (res.bx - ent.x), -6.5, 6.5);
        ent.bumpOffsetZ = clamp(ent.bumpOffsetZ + (res.bz - ent.z), -6.5, 6.5);
        ent.bumpVx = clamp(res.bVx - baseVx, -28, 28);
        ent.bumpVz = clamp(res.bVz - baseVz, -28, 28);
        // Slow down NPC slightly if hit from front, nudge faster if rear-ended
        const hitAlongNpcFwd = -(hit.nx * fx + hit.nz * fz);
        ent.speedMs = clamp(ent.speedMs + hitAlongNpcFwd * (res.normalImpulse / Math.max(150, ent.mass)) * 0.45, 0, 48);
        this.syncTrafficPose(ent);
        recordImpact(hit.contactX, hit.contactZ, res.dvA, res.tangentialSpeed, res.energyLossJ, ent);
      }
    }

    // 2. All 3 full-consist railway trains & 4 site vehicles
    const worldObs = this.worldTransport.getSolidObstacles();
    for (let i = 0; i < worldObs.length; i++) {
      const ob = worldObs[i];
      if (Math.abs(this.playerY - ob.y) > 5.0) continue;
      const hit = resolveOBBCollision(
        this.playerX, this.playerZ, this.yaw, playerHalfW, playerHalfL,
        ob.x, ob.z, ob.yaw, ob.halfW, ob.halfL,
      );
      if (hit.collided) {
        const res = resolveVehiclePairImpulse(
          this.playerX, this.playerZ, pVx, pVz, massKg, spec.iz,
          ob.x, ob.z, ob.vx, ob.vz, ob.kind === 'train' ? Infinity : ob.massKg,
          hit.nx, hit.nz, hit.penetration, hit.contactX, hit.contactZ,
          ob.kind === 'train' ? 0.34 : 0.22,
          0.38,
        );
        this.playerX = res.ax;
        this.playerZ = res.az;
        pVx = res.aVx;
        pVz = res.aVz;
        this.yawRate = clamp(this.yawRate + res.aYawRateDelta, -2.8, 2.8);
        recordImpact(hit.contactX, hit.contactZ, res.dvA, res.tangentialSpeed, res.energyLossJ);
      }
    }

    return { pVx, pVz };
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
      this.worldTransport.update(dt, this.elapsedSec, this.settings.timeOfDay);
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

    // Speed-sensitive power steering rack + subtle alignment pull if damaged
    const spec = this.vehicleSpec;
    const wheelbase = spec.wheelbaseF + spec.wheelbaseR;
    const maxSteerRad = THREE.MathUtils.lerp(
      spec.maxSteerLowRad,
      spec.maxSteerHighRad,
      THREE.MathUtils.clamp(Math.abs(this.vLong) / 58, 0, 1),
    );
    const dmgPull = this.settings.realismMode === 'accessible' ? 0 : this.steeringPullRad;
    const targetDelta = steerInput * maxSteerRad + dmgPull;
    const steerRate = Math.abs(steerInput) > 0.05 ? 7.4 : 11.5;
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetDelta, steerRate, dt);

    if (this.buildingCooldown > 0) {
      this.buildingCooldown = Math.max(0, this.buildingCooldown - dt);
    }

    // Wind vector (world m/s) scaled by weather, elevation & realism mode
    const wind = computeWindVector(
      this.settings.timeOfDay,
      this.elapsedSec,
      this.playerY,
      this.settings.realismMode,
    );
    this.windSpeedMs = wind.speedMs;

    // Fixed-timestep accumulator (120 Hz) for frame-rate independent SI physics
    this.physicsAccum = Math.min(0.1, this.physicsAccum + dt);
    let totalDistDelta = 0;
    let frameAbs = false;
    let frameTcs = false;
    let frameEsc = false;
    let maxWheelMu = MU_ROAD;
    const mode = this.settings.realismMode;
    const useAbs = this.settings.absEnabled || mode === 'accessible';
    const useTcs = this.settings.tcsEnabled || mode === 'accessible';
    const useEsc = this.settings.escEnabled || mode === 'accessible';

    while (this.physicsAccum >= FIXED_DT) {
      const subDt = FIXED_DT;
      this.physicsAccum -= FIXED_DT;

      const massKg = this.getVehicleMassKg();
      const invMass = 1 / massKg;
      const damagePowerScale = mode === 'accessible' ? 1.0 : clamp(0.65 + (this.integrity / 100) * 0.35, 0.65, 1.0);
      const damageBrakeScale = mode === 'accessible' ? 1.0 : clamp(0.75 + (this.integrity / 100) * 0.25, 0.75, 1.0);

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
      const safeGearIdx = Math.max(0, Math.min(spec.gearRatios.length - 1, this.gear - 1));
      const totalRatio = (inReverse ? spec.reverseRatio : spec.gearRatios[safeGearIdx]) * spec.finalDrive;
      const wheelOmegaAbs = Math.abs(this.vLong) / spec.wheelRadius;
      const coupledRpm = (wheelOmegaAbs * totalRatio * 60) / (2 * Math.PI);
      const revThrottleCmd = inReverse && ctrl.brake && !ctrl.accelerate && !handbrakeActive ? this.brakeInput : 0;
      const fwdThrottleCmd = !inReverse ? this.throttleInput : 0;
      const activeDriveCmd = inReverse ? revThrottleCmd : fwdThrottleCmd;
      const clutchRpm =
        activeDriveCmd > 0.05 && Math.abs(this.vLong) < 6
          ? spec.idleRpm + 1500 * activeDriveCmd
          : spec.idleRpm;
      this.engineRpm = THREE.MathUtils.clamp(
        Math.max(clutchRpm, coupledRpm),
        spec.idleRpm,
        spec.redlineRpm,
      );

      if (!inReverse && this.shiftDipTimer <= 0) {
        if (this.gear < spec.gearRatios.length && coupledRpm > spec.shiftUpRpm) {
          this.gear += 1;
          this.shiftDipTimer = 0.14;
          this.pitchVel -= 0.12;
        } else if (this.gear > 1 && coupledRpm < spec.shiftDownRpm && this.vLong > 2) {
          this.gear -= 1;
          this.shiftDipTimer = 0.1;
          this.pitchVel += 0.08;
        }
      }

      // Fuel burn reducing mass gradually (keeps at least 5% reserve in Accessible/Simulation so player isn't stranded)
      const burnRate = computeFuelBurnRateLps(
        this.engineRpm,
        activeDriveCmd,
        !inReverse && this.nitroActive,
        spec.idleRpm,
        spec.redlineRpm,
        mode,
      );
      if (burnRate > 0) {
        const minFuel = mode === 'advanced' ? 0 : spec.fuelCapacityL * 0.05;
        this.fuelL = Math.max(minFuel, this.fuelL - burnRate * subDt);
      }
      const hasFuel = this.fuelL > 0.02 || mode !== 'advanced';

      // 2. Aerodynamics (drag + downforce + crosswind relative velocity)
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      const pVxPrev = this.vLong * sinY + this.vLat * cosY;
      const pVzPrev = -this.vLong * cosY + this.vLat * sinY;
      const relVx = pVxPrev - wind.wx;
      const relVz = pVzPrev - wind.wz;
      const relLong = relVx * sinY - relVz * cosY;
      const relLat = relVx * cosY + relVz * sinY;

      const aeroDragLong = 0.5 * AIR_DENSITY * spec.cd * spec.frontalArea * relLong * Math.abs(relLong);
      const aeroSideDrag = 0.5 * AIR_DENSITY * (spec.cd * 1.45) * (spec.frontalArea * 1.85) * relLat * Math.abs(relLat);
      const aeroDownforce = 0.5 * AIR_DENSITY * spec.clA * relLong * relLong;
      const aeroYawWind = -relLat * Math.abs(relLat) * (spec.frontalArea * 0.24);

      // 3. Per-wheel ground contact sampling (FL, FR, RL, RR) for true split-grip & terrain slopes
      const hfTrack = spec.trackF * 0.5;
      const hrTrack = spec.trackR * 0.5;
      const wheelLocal: Array<[number, number]> = [
        [spec.wheelbaseF, -hfTrack], // FL
        [spec.wheelbaseF, hfTrack],  // FR
        [-spec.wheelbaseR, -hrTrack], // RL
        [-spec.wheelbaseR, hrTrack],  // RR
      ];
      let sumGroundY = 0;
      let contactCount = 0;
      let onAnyBridge = false;
      for (let i = 0; i < 4; i++) {
        const [lx, ly] = wheelLocal[i];
        const wx = this.playerX + lx * sinY + ly * cosY;
        const wz = this.playerZ - lx * cosY + ly * sinY;
        const g = sampleGroundInfo(wx, wz);
        const w = this.wheels[i];
        w.surface = g.surface;
        w.contactY = g.y;
        const wheelClearance = this.playerY - g.y;
        w.onGround = wheelClearance <= 0.28 + spec.maxSuspTravel * 0.35;
        if (w.onGround) contactCount += 1;
        if (g.onBridge) onAnyBridge = true;
        sumGroundY += g.y;
      }

      const centerGround = sampleGroundInfo(this.playerX, this.playerZ);
      this.currentBiome = centerGround.biome;
      this.currentSurface = centerGround.surface;
      const avgGroundY = sumGroundY * 0.25;

      // Exact slope pitch and roll from 4 wheel contact patch heights
      const frontGroundY = (this.wheels[0].contactY + this.wheels[1].contactY) * 0.5;
      const rearGroundY = (this.wheels[2].contactY + this.wheels[3].contactY) * 0.5;
      const rightGroundY = (this.wheels[1].contactY + this.wheels[3].contactY) * 0.5;
      const leftGroundY = (this.wheels[0].contactY + this.wheels[2].contactY) * 0.5;
      const targetSlopePitch = clamp(Math.atan2(frontGroundY - rearGroundY, wheelbase), -0.46, 0.46);
      const targetSlopeRoll = clamp(-Math.atan2(rightGroundY - leftGroundY, spec.trackF), -0.38, 0.38);

      // Vertical ballistic check (airborne over crests / cliffs) with strict non-penetration floor
      const maxWheelY = Math.max(
        this.wheels[0].contactY,
        this.wheels[1].contactY,
        this.wheels[2].contactY,
        this.wheels[3].contactY,
      );
      const groundTargetY = Math.max(centerGround.y, avgGroundY, maxWheelY - 0.18);
      const distAboveGround = this.playerY - groundTargetY;
      if (this.airborne) {
        this.playerVy -= GRAVITY * subDt;
        this.playerY += this.playerVy * subDt;
        if (this.playerY <= groundTargetY) {
          const impactVy = Math.abs(this.playerVy);
          this.playerY = groundTargetY;
          this.playerVy = 0;
          this.airborne = false;
          if (impactVy > 2.2) {
            this.heaveVel -= Math.min(2.2, impactVy * 0.22);
            this.pitchVel -= Math.min(0.45, impactVy * 0.04);
            this.camShake = Math.max(this.camShake, clamp(impactVy * 0.035, 0.08, 0.55));
            if (impactVy > 6.5 && mode !== 'accessible') {
              const landDmg = Math.min(22, (impactVy - 6.0) * (mode === 'advanced' ? 2.2 : 1.0));
              this.integrity = Math.max(15, this.integrity - landDmg);
              this.audio.playImpact(impactVy > 11);
            }
          }
        }
      } else if (distAboveGround > 0.38 && !onAnyBridge && this.playerY > groundTargetY + 0.38) {
        this.airborne = true;
        this.playerVy = Math.sin(this.slopePitch) * this.vLong;
      }

      // 4. Static + Dynamic weight transfer (longitudinal, lateral, ARB split, aero balance)
      const staticFront = massKg * GRAVITY * (spec.wheelbaseR / wheelbase) * Math.cos(targetSlopePitch);
      const staticRear = massKg * GRAVITY * (spec.wheelbaseF / wheelbase) * Math.cos(targetSlopePitch);
      const longTransfer = (massKg * this.aLong * spec.cgHeight) / wheelbase;
      const latTransferTotal = (massKg * this.aLat * spec.cgHeight) / ((spec.trackF + spec.trackR) * 0.5);
      const latTransferF = latTransferTotal * spec.arbRollRatioFront;
      const latTransferR = latTransferTotal * (1 - spec.arbRollRatioFront);

      const fzFrontAxle = Math.max(massKg * GRAVITY * 0.14, staticFront + aeroDownforce * spec.aeroFrontBalance - longTransfer);
      const fzRearAxle = Math.max(massKg * GRAVITY * 0.14, staticRear + aeroDownforce * (1 - spec.aeroFrontBalance) + longTransfer);

      // Right turn (positive aLat) loads LEFT (outside) wheels more
      const fzFL = Math.max(0, fzFrontAxle * 0.5 + latTransferF * 0.5);
      const fzFR = Math.max(0, fzFrontAxle * 0.5 - latTransferF * 0.5);
      const fzRL = Math.max(0, fzRearAxle * 0.5 + latTransferR * 0.5);
      const fzRR = Math.max(0, fzRearAxle * 0.5 - latTransferR * 0.5);
      const wheelFz = [fzFL, fzFR, fzRL, fzRR];
      const nomFz = [staticFront * 0.5, staticFront * 0.5, staticRear * 0.5, staticRear * 0.5];

      // 5. Drivetrain & braking torques distributed to all 4 wheels
      const shiftCut = this.shiftDipTimer > 0 ? 0.18 : 1.0;
      const engineTorque =
        hasFuel
          ? this.sampleEngineTorque(this.engineRpm, !inReverse && this.nitroActive) *
            activeDriveCmd *
            shiftCut *
            damagePowerScale
          : 0;
      const revLimiterCut =
        !inReverse && this.gear === spec.gearRatios.length && this.engineRpm >= spec.redlineRpm - 120
          ? 0.0
          : 1.0;
      const rawTotalDriveTorque = engineTorque * totalRatio * spec.drivetrainEff * revLimiterCut;

      const serviceBrakeCmd = inReverse ? (ctrl.accelerate ? 1 : 0) : this.brakeInput;
      const effectiveBrakeCmd = Math.max(serviceBrakeCmd, handbrakeActive ? 0.9 : 0);

      let sumFx = 0;
      let sumFy = 0;
      let yawTorqueFromWheels = 0;
      let maxAbsSlipRatio = 0;
      let maxSlipAngleRear = 0;
      const speedAbs = Math.hypot(this.vLong, this.vLat);
      const avgSpeedCheck = Math.max(0.1, speedAbs);
      maxWheelMu = 0;

      // Torque split per wheel (front/rear)
      const fSplit = spec.torqueSplitFront;
      const rSplit = 1 - fSplit;
      const driveTorqueShares = [fSplit * 0.5, fSplit * 0.5, rSplit * 0.5, rSplit * 0.5];

      for (let i = 0; i < 4; i++) {
        const w = this.wheels[i];
        const [lx, ly] = wheelLocal[i];
        w.fz = this.airborne || !w.onGround ? 0 : wheelFz[i];

        if (w.fz <= 1) {
          w.fx = 0;
          w.fy = 0;
          w.slipRatio = 0;
          w.slipAngle = 0;
          // Free-spin wheel slightly when airborne
          w.omega = THREE.MathUtils.damp(w.omega, this.vLong / spec.wheelRadius, 2.2, subDt);
          stepWheelThermals(w, 0, 0, speedAbs, mode, subDt);
          continue;
        }

        const mat = SURFACE_MATERIALS[w.surface] ?? SURFACE_MATERIALS.asphalt;
        const muEff = computeEffectiveMu(
          w.surface,
          spec,
          speedAbs,
          w.fz,
          nomFz[i],
          w.tempC,
          w.wear,
          this.settings.timeOfDay,
          mode,
        );
        w.muEff = muEff;
        if (muEff > maxWheelMu) maxWheelMu = muEff;

        // Per-wheel brake torque (front/rear bias + thermal fade + handbrake locks rear)
        const bias = w.isFront ? spec.brakeBiasFront * 0.5 : (1 - spec.brakeBiasFront) * 0.5;
        const fade = computeBrakeFadeFactor(w.brakeTempC, mode);
        const hbExtra = !w.isFront && handbrakeActive ? spec.brakeMaxNm * 0.34 : 0;
        const brakeTorque = Math.max(serviceBrakeCmd * spec.brakeMaxNm * bias, hbExtra) * fade * damageBrakeScale;

        // Wheel longitudinal contact velocity (includes yaw contribution at track offset)
        const vwx = this.vLong - this.yawRate * ly;
        const vwy = this.vLat + this.yawRate * lx;
        const steer = w.isFront ? this.steerAngle : 0;

        // Drive force requested at this wheel
        let fxReq = 0;
        if (inReverse) {
          const revCap =
            this.vLong <= -spec.maxReverseMs
              ? 0
              : clamp((-spec.maxReverseMs - this.vLong) / -1.6, 0, 1);
          fxReq = -((rawTotalDriveTorque * driveTorqueShares[i]) / spec.wheelRadius) * revCap;
        } else {
          fxReq = (rawTotalDriveTorque * driveTorqueShares[i]) / spec.wheelRadius;
        }

        // ABS & TCS modulation vs raw slip lock/spin
        const muFz = muEff * w.fz;
        const brakeForceReq = brakeTorque / spec.wheelRadius;
        let fxDrive = fxReq;
        if (useTcs && Math.abs(fxDrive) > muFz * 0.96) {
          fxDrive = Math.sign(fxDrive) * muFz * 0.96;
          frameTcs = true;
        }

        let fxBrake = brakeForceReq;
        if (Math.abs(vwx) > 2.2 && brakeForceReq > muFz * 0.92) {
          if (useAbs) {
            fxBrake = muFz * 0.96;
            frameAbs = true;
          } else {
            // Without ABS, locked wheel drops toward kinetic slide friction
            fxBrake = muFz * (mat.muSlide / Math.max(0.1, mat.muPeak));
          }
        }
        const fxBrakeSigned = Math.abs(vwx) > 0.05 ? Math.sign(vwx) * fxBrake : 0;
        const fxNetReq = fxDrive - fxBrakeSigned;

        // Regularized wheel angular velocity update (I_w * w_dot = T_drive - T_brake - R*Fx)
        const targetOmega = vwx / spec.wheelRadius;
        const slipTargetOffset = clamp((fxDrive - fxBrakeSigned) / Math.max(400, muFz) * 0.14, -0.35, 0.35);
        const omegaDesired = targetOmega * (1 + slipTargetOffset);
        w.omega = THREE.MathUtils.damp(w.omega, omegaDesired, 18, subDt);
        w.slipRatio = computeSlipRatio(w.omega * spec.wheelRadius, vwx);
        if (Math.abs(w.slipRatio) > maxAbsSlipRatio) maxAbsSlipRatio = Math.abs(w.slipRatio);

        // Rolling resistance at this contact patch
        const fRollW = Math.abs(vwx) > 0.08 ? Math.sign(vwx) * mat.crr * w.fz : 0;

        // Longitudinal force limited by Pacejka-shaped friction capacity
        const fxGripScale =
          !useTcs && Math.abs(w.slipRatio) > 0.25
            ? mat.muSlide / Math.max(0.1, mat.muPeak)
            : 1.0;
        const fxCap = muFz * fxGripScale;
        const fxLong = clamp(fxNetReq, -fxCap, fxCap) - fRollW;

        // Lateral slip angle + Pacejka Magic Formula + combined-slip friction ellipse
        const vxSafe = Math.max(2.0, Math.abs(vwx));
        const alpha = Math.atan2(vwy, vxSafe) - steer;
        w.slipAngle = alpha;
        if (!w.isFront && Math.abs(alpha) > maxSlipAngleRear) maxSlipAngleRear = Math.abs(alpha);

        let fyLat = 0;
        if (!inReverse && this.vLong >= 4.2) {
          const pacejkaB = (w.isFront ? 9.8 : 11.4) * spec.cornerStiffnessScale;
          const pacejkaC = 1.45;
          const pacejkaE = 0.25;
          const fyRaw = -muFz * pacejkaNormalized(alpha, pacejkaB, pacejkaC, pacejkaE);
          // Combined-slip friction ellipse reduction using normalized longitudinal utilization
          const fxRatio = Math.min(0.96, Math.abs(fxLong) / Math.max(150, muFz));
          const fyEllipticCap = Math.max(120, muFz * Math.sqrt(Math.max(0.04, 1 - fxRatio * fxRatio)));
          fyLat = clamp(fyRaw, -fyEllipticCap, fyEllipticCap);
          // Handbrake releases rear lateral bite slightly for drifting
          if (!w.isFront && handbrakeActive) fyLat *= 0.62;
        }

        w.fx = fxLong;
        w.fy = fyLat;
        sumFx += fxLong;
        sumFy += fyLat;
        // Split-grip yaw moment from differential L/R longitudinal forces + front/rear lateral forces
        yawTorqueFromWheels += fxLong * (-ly) + fyLat * lx;

        // Tire & brake thermal work
        const slipWorkW = Math.abs(fxLong * (w.omega * spec.wheelRadius - vwx)) + Math.abs(fyLat * vwy * 0.22);
        const brakeWorkW = Math.abs(brakeTorque * w.omega);
        stepWheelThermals(w, slipWorkW, brakeWorkW, avgSpeedCheck, mode, subDt);
      }

      // 6. Slope gravity components (longitudinal uphill/downhill & lateral side-slope)
      const gravLong = -massKg * GRAVITY * Math.sin(targetSlopePitch);
      const gravLat = massKg * GRAVITY * Math.sin(targetSlopeRoll) * 0.6;
      const fNetLong = sumFx + gravLong - aeroDragLong;
      const axNoCoriolis = fNetLong * invMass;

      if (this.airborne) {
        // Ballistic air flight: minimal control while tires are off the ground
        this.vLong = clamp(this.vLong - (aeroDragLong * invMass) * subDt, -spec.maxReverseMs, spec.maxForwardMs);
        this.yaw += this.yawRate * subDt * 0.65;
        this.aLong = -aeroDragLong * invMass;
        this.aLat = 0;
      } else if (inReverse || this.vLong < 4.5) {
        // Crisp signed Ackermann kinematics for reverse & low-speed city parking maneuvers
        const prevVLong = this.vLong;
        let nextVLong = prevVLong + axNoCoriolis * subDt;
        if (inReverse && prevVLong < 0 && nextVLong > 0 && activeDriveCmd === 0) nextVLong = 0;
        if (!inReverse && prevVLong > 0 && nextVLong < 0 && effectiveBrakeCmd > 0.05) nextVLong = 0;
        this.vLong = clamp(nextVLong, -spec.maxReverseMs, spec.maxForwardMs);

        const targetYawRate = clamp((this.vLong / wheelbase) * Math.tan(this.steerAngle), -1.65, 1.65);
        this.yawRate = THREE.MathUtils.damp(this.yawRate, targetYawRate, 11, subDt);
        this.yaw += this.yawRate * subDt;
        this.vLat = THREE.MathUtils.damp(this.vLat, 0, 12, subDt);

        if (Math.abs(this.vLong) < 0.08 && activeDriveCmd === 0 && (effectiveBrakeCmd > 0.05 || Math.abs(targetSlopePitch) < 0.03)) {
          this.vLong = 0;
          this.yawRate *= Math.exp(-16 * subDt);
        }

        this.aLong = axNoCoriolis;
        this.aLat = this.vLong * this.yawRate;
      } else {
        // Full high-speed 4-wheel lateral + yaw dynamics with crosswind and ESC
        let escYawTorque = 0;
        if (useEsc && (Math.abs(this.yawRate) > 1.15 || maxSlipAngleRear > 0.19)) {
          escYawTorque = -this.yawRate * (spec.iz * 1.45);
          frameEsc = true;
        }
        const straightDampTorque =
          Math.abs(steerInput) < 0.02 ? -this.yawRate * (spec.iz * 0.68) : -this.yawRate * (spec.iz * 0.11);

        const aLatInertial = (sumFy + gravLat - aeroSideDrag) * invMass;
        const dvLong = axNoCoriolis + this.vLat * this.yawRate;
        const dvLat = aLatInertial - this.vLong * this.yawRate;
        const dYawRate = (yawTorqueFromWheels + aeroYawWind + escYawTorque + straightDampTorque) / spec.iz;

        this.vLong = clamp(this.vLong + dvLong * subDt, -spec.maxReverseMs, spec.maxForwardMs);
        this.vLat = clamp(this.vLat + dvLat * subDt, -16, 16);
        this.yawRate = clamp(this.yawRate + dYawRate * subDt, -2.2, 2.2);
        this.yaw += this.yawRate * subDt;

        this.aLong = axNoCoriolis;
        this.aLat = aLatInertial;
      }

      // 7. World displacement & solid collision checks (ocean shore + CITY_BUILDINGS)
      const sinNext = Math.sin(this.yaw);
      const cosNext = Math.cos(this.yaw);
      let pVx = this.vLong * sinNext + this.vLat * cosNext;
      let pVz = -this.vLong * cosNext + this.vLat * sinNext;
      this.playerX += pVx * subDt;
      this.playerZ += pVz * subDt;
      totalDistDelta += Math.hypot(pVx, pVz) * subDt;

      // Solid building collision response (Newtonian impulse, scraping friction, angular deflection, energy loss)
      const bHit = resolveBuildingCollision(
        this.playerX,
        this.playerY,
        this.playerZ,
        pVx,
        pVz,
        this.yaw,
        spec.chassisRadius,
        massKg,
        spec.iz,
      );
      if (bHit.collided) {
        this.playerX = bHit.outX;
        this.playerZ = bHit.outZ;
        pVx = bHit.outVx;
        pVz = bHit.outVz;
        this.yawRate = clamp(this.yawRate + bHit.outYawRateDelta, -2.4, 2.4);
        this.vLong = clamp(pVx * sinNext - pVz * cosNext, -spec.maxReverseMs, spec.maxForwardMs);
        this.vLat = clamp(pVx * cosNext + pVz * sinNext, -16, 16);

        if (bHit.dv > 1.2 && this.buildingCooldown <= 0) {
          this.buildingCooldown = 0.28;
          this.contacts += 1;
          const sparkCount = Math.min(28, Math.max(8, Math.round(bHit.dv * 1.8)));
          this.spawnSparks(bHit.contactX, this.playerY + 0.72, bHit.contactZ, sparkCount);
          this.camShake = Math.max(this.camShake, clamp(bHit.dv * 0.055, 0.14, 0.72));
          this.audio.playImpact(bHit.dv > 6.5);
          this.pitchVel -= Math.min(0.65, bHit.dv * 0.06);
          if (mode !== 'accessible') {
            const dmg = Math.min(24, bHit.dv * (mode === 'advanced' ? 1.45 : 0.75));
            this.integrity = Math.max(15, this.integrity - dmg);
            if (bHit.dv > 6.0 && Math.abs(this.steeringPullRad) < 0.035) {
              this.steeringPullRad += (Math.random() > 0.5 ? 1 : -1) * 0.008;
            }
          }
          this.nearMissText =
            bHit.dv > 3 ? `Impact · ${Math.round(bHit.energyLossJ / 1000)} kJ` : 'Wall scrape';
          this.nearMissTimer = 1.2;
        }
      }

      // Solid vehicles, articulated semi-trailers, trains & site vehicles inside 120 Hz loop (zero tunneling!)
      const vHit = this.resolveSolidWorldVehicles(massKg, spec, pVx, pVz);
      if (vHit.pVx !== pVx || vHit.pVz !== pVz) {
        pVx = vHit.pVx;
        pVz = vHit.pVz;
        this.vLong = clamp(pVx * sinNext - pVz * cosNext, -spec.maxReverseMs, spec.maxForwardMs);
        this.vLat = clamp(pVx * cosNext + pVz * sinNext, -18, 18);
      }

      // Natural ocean shoreline guard & solid bridge guardrails
      const postGround = sampleGroundInfo(this.playerX, this.playerZ);
      if (postGround.onBridge && postGround.roadEdge) {
        const bEdge = postGround.roadEdge;
        const proj = findNearestRoad(this.playerX, this.playerZ);
        const sideDot = (this.playerX - proj.px) * bEdge.nx + (this.playerZ - proj.pz) * bEdge.nz;
        const maxBridgeLat = Math.max(1.8, bEdge.halfWidth - Math.max(1.35, spec.trackF * 0.5 + 0.55));
        if (Math.abs(sideDot) > maxBridgeLat) {
          const sign = sideDot >= 0 ? 1 : -1;
          const pen = Math.abs(sideDot) - maxBridgeLat;
          // Inward unit normal pushing car back onto bridge deck
          const inNx = -bEdge.nx * sign;
          const inNz = -bEdge.nz * sign;
          this.playerX += inNx * (pen + 0.02);
          this.playerZ += inNz * (pen + 0.02);
          const vn = pVx * inNx + pVz * inNz;
          if (vn < 0) {
            const jn = -1.26 * vn;
            pVx += jn * inNx;
            pVz += jn * inNz;
            const tx = -inNz;
            const tz = inNx;
            const vt = pVx * tx + pVz * tz;
            const jt = clamp(-vt, -0.34 * jn, 0.34 * jn);
            pVx += jt * tx;
            pVz += jt * tz;
            this.vLong = clamp(pVx * sinNext - pVz * cosNext, -spec.maxReverseMs, spec.maxForwardMs);
            this.vLat = clamp(pVx * cosNext + pVz * sinNext, -16, 16);
            if (Math.abs(vn) > 1.6 && this.buildingCooldown <= 0) {
              this.buildingCooldown = 0.25;
              this.contacts += 1;
              this.spawnSparks(this.playerX - inNx * 0.9, this.playerY + 0.72, this.playerZ - inNz * 0.9, 12);
              this.camShake = Math.max(this.camShake, clamp(Math.abs(vn) * 0.05, 0.12, 0.55));
              this.audio.playImpact(Math.abs(vn) > 6.5);
            }
          }
        }
      }

      this.worldVx = pVx;
      this.worldVz = pVz;

      if (!postGround.onBridge && postGround.y < -0.55) {
        this.playerX -= pVx * subDt * 1.45;
        this.playerZ -= pVz * subDt * 1.45;
        this.vLong *= 0.65;
        this.vLat *= 0.65;
        this.worldVx *= 0.65;
        this.worldVz *= 0.65;
        this.playerVy = 0;
        this.airborne = false;
      } else {
        // Hard non-penetration floor clamp across center and all 4 wheel contact patches
        let postFloorY = postGround.y;
        for (let wi = 0; wi < 4; wi++) {
          const [lx, ly] = wheelLocal[wi];
          const wx = this.playerX + lx * sinNext + ly * cosNext;
          const wz = this.playerZ - lx * cosNext + ly * sinNext;
          const wy = sampleGroundInfo(wx, wz).y;
          if (wy - 0.18 > postFloorY) postFloorY = wy - 0.18;
        }
        if (!this.airborne) {
          this.playerY = postFloorY;
        } else if (this.playerY < postFloorY) {
          this.playerY = postFloorY;
          this.playerVy = 0;
          this.airborne = false;
        }
      }

      this.slopePitch = THREE.MathUtils.damp(this.slopePitch, targetSlopePitch, 10, subDt);
      this.slopeRoll = THREE.MathUtils.damp(this.slopeRoll, targetSlopeRoll, 10, subDt);

      // 8. Critically damped coilover suspension driven by class CG height, stiffness & surface roughness
      const pitchScale = 0.0034 * (spec.cgHeight / 0.44);
      const rollScale = 0.0039 * (spec.cgHeight / 0.44);
      const targetPitch = clamp(this.aLong * pitchScale, -0.065, 0.055);
      const targetRoll = clamp(this.aLat * rollScale, -0.09, 0.09);
      const surfMat = SURFACE_MATERIALS[this.currentSurface] ?? SURFACE_MATERIALS.asphalt;
      const roadBump =
        (Math.sin((this.distanceM + totalDistDelta) * 0.42) * surfMat.roughness +
          Math.sin((this.distanceM + totalDistDelta) * 1.37) * surfMat.roughness * 0.4) *
        Math.min(1, Math.abs(this.vLong) / 22) *
        (this.airborne ? 0 : 1);
      const kScale = spec.springKFront / 46000;
      const cScale = spec.damperCFront / 4200;
      this.pitchVel += (78 * kScale * (targetPitch - this.bodyPitch) - 14.2 * cScale * this.pitchVel) * subDt;
      this.bodyPitch += this.pitchVel * subDt;
      this.rollVel += (74 * kScale * (targetRoll - this.bodyRoll) - 13.8 * cScale * this.rollVel) * subDt;
      this.bodyRoll += this.rollVel * subDt;
      this.heaveVel += (110 * kScale * (roadBump - this.suspensionHeave) - 17.5 * cScale * this.heaveVel) * subDt;
      this.suspensionHeave += this.heaveVel * subDt;

      // Average wheel spin angle for 3D visual rims
      const avgOmega =
        (this.wheels[0].omega + this.wheels[1].omega + this.wheels[2].omega + this.wheels[3].omega) * 0.25;
      this.wheelSpin += avgOmega * subDt;
      void contactCount;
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
    this.gripUsage = THREE.MathUtils.clamp(
      Math.hypot(this.gLong, this.gLat) / Math.max(0.4, maxWheelMu),
      0,
      1,
    );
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
    // Never let suspension heave push splitter/tires below road surface
    this.playerCar.bodyPivot.position.y = Math.max(0, this.suspensionHeave);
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

    // Update trains, aircraft, helicopters, ocean/bay ships, site vehicles & roaming road traffic
    this.worldTransport.update(dt, this.elapsedSec, this.settings.timeOfDay);
    this.updateTraffic(dt, true);

    const rpmRatio = THREE.MathUtils.clamp(
      (this.engineRpm - spec.idleRpm) / Math.max(1000, spec.redlineRpm - spec.idleRpm),
      0,
      1,
    );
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
    this.worldTransport.dispose();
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
