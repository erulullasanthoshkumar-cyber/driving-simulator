import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import {
  AIRPORT_APRONS,
  CITY_BUILDINGS,
  CITY_HALF_SIZE,
  CITY_MAP,
  RAILWAY_POINTS,
  WORLD_SIZE,
  getEdgeDeckY,
  getLandFactor,
  isPointNearAnyRoad,
  sampleBiome,
  sampleTerrainHeight,
} from './cityMap.ts';
import type { MapEdge } from './cityMap.ts';
import type { TimeOfDay } from './types.ts';
import {
  createBuildingFacadeSets,
  createNeonSignTextures,
  createNightCityHdriTexture,
  createRoadReflectionPoolTexture,
  createWetRoadTextures,
} from './textures.ts';

export interface OpenCityEnvironment {
  group: THREE.Group;
  hdriTexture: THREE.DataTexture;
  reflector: Reflector | null;
  roadMat: THREE.MeshPhysicalMaterial;
  setWetReflectionsEnabled: (enabled: boolean) => void;
  setTimeOfDay: (mode: TimeOfDay) => void;
  update: (playerX: number, playerZ: number, timeSec: number) => void;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function createRunwayTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, 256, 512);
  // Subtle tire rubber wear down center
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0.0)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 512);
  // Edge stripes
  ctx.fillStyle = '#e5e7eb';
  ctx.fillRect(10, 0, 8, 512);
  ctx.fillRect(238, 0, 8, 512);
  // Centerline dashes
  ctx.fillStyle = '#f8fafc';
  for (let y = 16; y < 512; y += 96) {
    ctx.fillRect(122, y, 12, 56);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createDirtRoadTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#9c7d56';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 1 + Math.random() * 3.5;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(130,96,58,0.35)' : 'rgba(190,164,120,0.28)';
    ctx.fillRect(x, y, r, r);
  }
  // Faint tire ruts
  ctx.fillStyle = 'rgba(82, 60, 38, 0.25)';
  ctx.fillRect(58, 0, 32, 256);
  ctx.fillRect(166, 0, 32, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/** Builds a smooth subdivided ribbon BufferGeometry hugging terrain / arched bridges. */
function buildRoadRibbonGeometry(edge: MapEdge, yOffset = 0.08, stepMeters = 22): THREE.BufferGeometry {
  const segs = Math.max(4, Math.ceil(edge.length / stepMeters));
  const hw = edge.halfWidth;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const uvs = new Float32Array((segs + 1) * 2 * 2);
  const indices: number[] = [];

  const vRepeat = Math.max(1, edge.length / (edge.tier === 'runway' ? 85 : 32));
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const cx = edge.ax + edge.dx * (t * edge.length);
    const cz = edge.az + edge.dz * (t * edge.length);
    const cy = getEdgeDeckY(edge, t) + yOffset;
    const lx = cx - edge.nx * hw;
    const lz = cz - edge.nz * hw;
    const rx = cx + edge.nx * hw;
    const rz = cz + edge.nz * hw;

    const vi = i * 6;
    positions[vi] = lx;
    positions[vi + 1] = cy;
    positions[vi + 2] = lz;
    positions[vi + 3] = rx;
    positions[vi + 4] = cy;
    positions[vi + 5] = rz;

    const ui = i * 4;
    uvs[ui] = 0;
    uvs[ui + 1] = t * vRepeat;
    uvs[ui + 2] = 1;
    uvs[ui + 3] = t * vRepeat;

    if (i < segs) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a vertical bridge parapet / girder skirt along either left or right edge of a bridge. */
function buildBridgeRailGeometry(edge: MapEdge, side: -1 | 1, height = 1.6, depth = 3.2): THREE.BufferGeometry {
  const segs = Math.max(6, Math.ceil(edge.length / 26));
  const hw = edge.halfWidth + 0.35;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const cx = edge.ax + edge.dx * (t * edge.length) + edge.nx * hw * side;
    const cz = edge.az + edge.dz * (t * edge.length) + edge.nz * hw * side;
    const topY = getEdgeDeckY(edge, t) + height;
    const botY = getEdgeDeckY(edge, t) - depth;

    const vi = i * 6;
    positions[vi] = cx;
    positions[vi + 1] = topY;
    positions[vi + 2] = cz;
    positions[vi + 3] = cx;
    positions[vi + 4] = botY;
    positions[vi + 5] = cz;

    if (i < segs) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildOpenCity(
  anisotropy: number,
  isSoftwareGl: boolean,
  allowReflector: boolean,
): OpenCityEnvironment {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const tGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const tMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };
  const tTex = <T extends THREE.Texture>(t: T): T => {
    texs.push(t);
    return t;
  };

  const hdriTexture = tTex(createNightCityHdriTexture());
  const wetRoad = createWetRoadTextures(anisotropy);
  tTex(wetRoad.map);
  tTex(wetRoad.roughnessMap);
  tTex(wetRoad.alphaMap);
  tTex(wetRoad.normalMap);

  const runwayTex = tTex(createRunwayTexture(anisotropy));
  const dirtTex = tTex(createDirtRoadTexture(anisotropy));

  const facades = createBuildingFacadeSets(anisotropy);
  facades.forEach((f) => {
    tTex(f.map);
    tTex(f.emissiveMap);
  });

  const signTexSets = createNeonSignTextures(anisotropy);
  signTexSets.wide.forEach((s) => tTex(s.texture));
  signTexSets.vertical.forEach((s) => tTex(s.texture));

  const poolTex = tTex(createRoadReflectionPoolTexture());

  // ---------- 1. ENDLESS OCEAN ----------
  const oceanGeo = tGeo(new THREE.PlaneGeometry(16000, 16000, 1, 1));
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = tMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x163d5c,
      roughness: 0.24,
      metalness: 0.12,
      clearcoat: 0.85,
      clearcoatRoughness: 0.16,
      envMapIntensity: 1.5,
    }),
  );
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = 0.0;
  oceanMesh.receiveShadow = true;
  group.add(oceanMesh);

  // ---------- 2. 6 KM × 6 KM MULTI-BIOME TERRAIN ----------
  const SEG = 180;
  const terrainGeo = tGeo(new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, SEG, SEG));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const cTmp = new THREE.Color();

  const landEdges = CITY_MAP.edges.filter(
    (e) => e.tier !== 'bridge' && e.tier !== 'suspension_bridge' && e.tier !== 'tunnel',
  );
  const roadClearanceAt = (x: number, z: number): number => {
    let minC = 999;
    for (let j = 0; j < landEdges.length; j++) {
      const e = landEdges[j];
      const wx = x - e.ax;
      const wz = z - e.az;
      const proj = wx * e.dx + wz * e.dz;
      if (proj < -16 || proj > e.length + 16) continue;
      const t = Math.max(0, Math.min(1, proj / e.length));
      const px = e.ax + e.dx * (t * e.length);
      const pz = e.az + e.dz * (t * e.length);
      const c = Math.hypot(x - px, z - pz) - e.halfWidth;
      if (c < minC) minC = c;
    }
    return minC;
  };

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    let y = sampleTerrainHeight(x, z);
    const land = getLandFactor(x, z);
    const biome = sampleBiome(x, z);

    // Depress terrain slightly inside road corridors so hillsides/sand never poke through pavement
    if (land >= 0.4) {
      const rc = roadClearanceAt(x, z);
      if (rc < 14) {
        const pull = 1 - smoothstep(-2, 14, rc);
        y -= pull * 0.48;
      }
    }
    posAttr.setY(i, y);

    if (land < 0.29) {
      cTmp.setHex(0x1b3042);
    } else if (biome === 'beach') {
      cTmp.setHex(0xcab68b);
    } else if (biome === 'lakebed') {
      cTmp.setHex(0xd4cbb6);
    } else if (biome === 'desert') {
      const rock = smoothstep(14, 42, y);
      cTmp.setHex(0xb8925e).lerp(new THREE.Color(0x915b38), rock);
    } else if (biome === 'mountain') {
      if (z > 0) {
        // Whetstone Mount Chiliad: lush lower pine, rocky grey slopes, crisp summit cap
        const rock = smoothstep(48, 92, y);
        const snow = smoothstep(118, 148, y);
        cTmp.setHex(0x415c3d).lerp(new THREE.Color(0x636661), rock).lerp(new THREE.Color(0xd5dbe0), snow);
      } else {
        // Tierra Robada: warm terracotta-brown rocky hills (no snow!)
        const rock = smoothstep(28, 62, y);
        cTmp.setHex(0x8c7050).lerp(new THREE.Color(0x8a5b3e), rock);
      }
    } else if (biome === 'forest') {
      cTmp.setHex(0x365239);
    } else if (biome === 'los_santos') {
      cTmp.setHex(y > 14 ? 0x4f6847 : 0x3b414a);
    } else if (biome === 'san_fierro') {
      cTmp.setHex(y > 16 ? 0x4f5a4a : 0x40464e);
    } else if (biome === 'las_venturas') {
      cTmp.setHex(0x7c6f5e);
    } else if (biome === 'industrial') {
      cTmp.setHex(0x393d42);
    } else if (biome === 'airport') {
      cTmp.setHex(0x4a4f55);
    } else {
      // Countryside grass with subtle elevation warmth
      const dry = smoothstep(10, 26, y) * 0.35;
      cTmp.setHex(0x4d6b42).lerp(new THREE.Color(0x7c7b50), dry);
    }

    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  const terrainMat = tMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // ---------- 3. LOCAL WET-ROAD PLANAR REFLECTOR ----------
  let reflector: Reflector | null = null;
  if (!isSoftwareGl && allowReflector) {
    const reflGeo = tGeo(new THREE.PlaneGeometry(140, 140));
    reflector = new Reflector(reflGeo, {
      clipBias: 0.004,
      textureWidth: 512,
      textureHeight: 512,
      color: 0x707b8a,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set(1750, -0.5, 1150);
    reflector.visible = false; // Enabled automatically in rain/night wet mode
    group.add(reflector);
  }

  // ---------- 4. ROAD MATERIALS & TERRAIN-HUGGING RIBBONS ----------
  const asphaltMat = tMat(
    new THREE.MeshPhysicalMaterial({
      map: wetRoad.map,
      roughness: 0.72,
      roughnessMap: wetRoad.roughnessMap,
      normalMap: wetRoad.normalMap,
      normalScale: new THREE.Vector2(0.22, 0.22),
      metalness: 0.14,
      clearcoat: 0.45,
      clearcoatRoughness: 0.28,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const stripRoadMat = tMat(
    new THREE.MeshPhysicalMaterial({
      map: wetRoad.map,
      color: 0xd9d2c5,
      roughness: 0.56,
      metalness: 0.2,
      clearcoat: 0.65,
      clearcoatRoughness: 0.2,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const runwayMat = tMat(
    new THREE.MeshStandardMaterial({
      map: runwayTex,
      roughness: 0.85,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const dirtMat = tMat(
    new THREE.MeshStandardMaterial({
      map: dirtTex,
      roughness: 0.96,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const junctionMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x262a31,
      roughness: 0.86,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
  );
  const apronMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x454a52,
      roughness: 0.9,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const crosswalkMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xdbe1e8,
      roughness: 0.82,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const bridgeConcreteMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x6f747c,
      roughness: 0.82,
      metalness: 0.15,
    }),
  );
  const gantRedMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xb83828,
      roughness: 0.48,
      metalness: 0.45,
      side: THREE.DoubleSide,
    }),
  );
  const steelArchMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x525d69,
      roughness: 0.44,
      metalness: 0.72,
      side: THREE.DoubleSide,
    }),
  );
  const goldTrimMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xdba958,
      emissive: 0xdba958,
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.6,
    }),
  );

  // Build every road edge, bridge deck, piers, suspension cables & tunnel roof
  const pierGeo = tGeo(new THREE.BoxGeometry(3.8, 1, 3.8));
  const pierMatrices: THREE.Matrix4[] = [];
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const tmpS = new THREE.Vector3(1, 1, 1);

  const lampPoleMatrices: THREE.Matrix4[] = [];
  const lampHeadMatrices: THREE.Matrix4[] = [];
  const poolMatrices: THREE.Matrix4[] = [];

  for (const edge of CITY_MAP.edges) {
    const isBridge = edge.tier === 'bridge' || edge.tier === 'suspension_bridge';
    const rGeo = tGeo(buildRoadRibbonGeometry(edge, isBridge ? 0.12 : 0.34, isBridge ? 18 : 24));
    const rMat =
      edge.tier === 'runway'
        ? runwayMat
        : edge.tier === 'dirt'
          ? dirtMat
          : edge.tier === 'strip'
            ? stripRoadMat
            : asphaltMat;
    const mesh = new THREE.Mesh(rGeo, rMat);
    mesh.receiveShadow = true;
    group.add(mesh);

    if (isBridge) {
      const railMat = edge.tier === 'suspension_bridge' ? gantRedMat : steelArchMat;
      for (const side of [-1, 1] as const) {
        const rail = new THREE.Mesh(tGeo(buildBridgeRailGeometry(edge, side, 1.5, 2.8)), railMat);
        rail.castShadow = true;
        rail.receiveShadow = true;
        group.add(rail);
        // Solid concrete edge curb cap
        const curbSeg = tGeo(buildBridgeRailGeometry(edge, side, 0.55, 0.15));
        const curb = new THREE.Mesh(curbSeg, bridgeConcreteMat);
        curb.position.y = 0.05;
        group.add(curb);
      }

      // Support piers extending down into the water / riverbed
      const pierCount = Math.max(2, Math.floor(edge.length / 115));
      for (let p = 1; p < pierCount; p++) {
        const t = p / pierCount;
        const px = edge.ax + edge.dx * (t * edge.length);
        const pz = edge.az + edge.dz * (t * edge.length);
        const deckY = getEdgeDeckY(edge, t);
        const base = Math.min(-6, sampleTerrainHeight(px, pz) - 4);
        const h = Math.max(4, deckY - base - 0.5);
        for (const side of [-1, 1]) {
          tmpE.set(0, -Math.atan2(edge.dx, -edge.dz), 0);
          tmpQ.setFromEuler(tmpE);
          tmpM.compose(
            new THREE.Vector3(px + edge.nx * (edge.halfWidth - 2.2) * side, base + h * 0.5, pz + edge.nz * (edge.halfWidth - 2.2) * side),
            tmpQ,
            new THREE.Vector3(1, h, 1),
          );
          pierMatrices.push(tmpM.clone());
        }
      }

      // Iconic Red Suspension Bridge towers & parabolic cables (Gant Bridge!)
      if (edge.tier === 'suspension_bridge') {
        const towerTs = [0.28, 0.72];
        const towerPoints: Array<{ left: THREE.Vector3; right: THREE.Vector3 }> = [];
        for (const tt of towerTs) {
          const tx = edge.ax + edge.dx * (tt * edge.length);
          const tz = edge.az + edge.dz * (tt * edge.length);
          const deckY = getEdgeDeckY(edge, tt);
          const towerTopY = deckY + 62;
          const twAngle = -Math.atan2(edge.dx, -edge.dz);

          const tower = new THREE.Group();
          tower.position.set(tx, 0, tz);
          tower.rotation.y = twAngle;
          const colGeo = tGeo(new THREE.BoxGeometry(4.2, towerTopY + 10, 4.2));
          for (const side of [-1, 1]) {
            const col = new THREE.Mesh(colGeo, gantRedMat);
            col.position.set(side * (edge.halfWidth + 1.8), (towerTopY - 10) * 0.5, 0);
            col.castShadow = true;
            tower.add(col);
          }
          // Cross-bracing portal beams
          const strutGeo = tGeo(new THREE.BoxGeometry((edge.halfWidth + 1.8) * 2 + 2, 3.6, 3.4));
          for (const hFrac of [0.38, 0.68, 0.94]) {
            const st = new THREE.Mesh(strutGeo, gantRedMat);
            st.position.set(0, deckY + (towerTopY - deckY) * hFrac, 0);
            tower.add(st);
          }
          // Aviation warning beacons
          const bGeo = tGeo(new THREE.SphereGeometry(1.1, 8, 8));
          const bMat = tMat(new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
          for (const side of [-1, 1]) {
            const bc = new THREE.Mesh(bGeo, bMat);
            bc.position.set(side * (edge.halfWidth + 1.8), towerTopY + 1.4, 0);
            tower.add(bc);
          }
          group.add(tower);

          towerPoints.push({
            left: new THREE.Vector3(tx - edge.nx * (edge.halfWidth + 1.8), towerTopY, tz - edge.nz * (edge.halfWidth + 1.8)),
            right: new THREE.Vector3(tx + edge.nx * (edge.halfWidth + 1.8), towerTopY, tz + edge.nz * (edge.halfWidth + 1.8)),
          });
        }

        // Main sweeping suspension cables from shore -> tower 1 -> mid dip -> tower 2 -> shore
        const anchorStartY = getEdgeDeckY(edge, 0) + 4;
        const anchorEndY = getEdgeDeckY(edge, 1) + 4;
        for (const side of ['left', 'right'] as const) {
          const sSign = side === 'left' ? -1 : 1;
          const off = (edge.halfWidth + 1.8) * sSign;
          const p0 = new THREE.Vector3(edge.ax + edge.nx * off, anchorStartY, edge.az + edge.nz * off);
          const p1 = towerPoints[0][side];
          const pMid = new THREE.Vector3(
            (edge.ax + edge.bx) * 0.5 + edge.nx * off,
            getEdgeDeckY(edge, 0.5) + 8,
            (edge.az + edge.bz) * 0.5 + edge.nz * off,
          );
          const p2 = towerPoints[1][side];
          const p3 = new THREE.Vector3(edge.bx + edge.nx * off, anchorEndY, edge.bz + edge.nz * off);
          const curve = new THREE.CatmullRomCurve3([p0, p1, pMid, p2, p3]);
          const cableGeo = tGeo(new THREE.TubeGeometry(curve, 38, 0.55, 6, false));
          group.add(new THREE.Mesh(cableGeo, gantRedMat));

          // Vertical suspender cables
          for (let s = 1; s < 20; s++) {
            const st = s / 20;
            const cPt = curve.getPoint(st);
            const dY = getEdgeDeckY(edge, st);
            const sh = Math.max(0.5, cPt.y - dY);
            const susp = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(0.14, 0.14, sh, 4)), steelArchMat);
            susp.position.set(cPt.x, dY + sh * 0.5, cPt.z);
            group.add(susp);
          }
        }
      } else if (edge.length > 260 && edge.name !== 'Sherman Dam Road') {
        // Steel arch truss ribs along Garver, Kincaid & major river bridges
        const midY = getEdgeDeckY(edge, 0.5);
        for (const side of [-1, 1]) {
          const off = (edge.halfWidth + 0.5) * side;
          const p0 = new THREE.Vector3(edge.ax + edge.dx * edge.length * 0.14 + edge.nx * off, getEdgeDeckY(edge, 0.14), edge.az + edge.dz * edge.length * 0.14 + edge.nz * off);
          const pm = new THREE.Vector3((edge.ax + edge.bx) * 0.5 + edge.nx * off, midY + 26, (edge.az + edge.bz) * 0.5 + edge.nz * off);
          const p1 = new THREE.Vector3(edge.ax + edge.dx * edge.length * 0.86 + edge.nx * off, getEdgeDeckY(edge, 0.86), edge.az + edge.dz * edge.length * 0.86 + edge.nz * off);
          const archCurve = new THREE.CatmullRomCurve3([p0, pm, p1]);
          const archGeo = tGeo(new THREE.TubeGeometry(archCurve, 20, 0.85, 6, false));
          group.add(new THREE.Mesh(archGeo, steelArchMat));
        }
      }
    }

    // Bayside Mountain Tunnel arch shell + concrete portal headwalls (correctly arched overhead!)
    if (edge.tier === 'tunnel') {
      const segCount = 12;
      const segLen = edge.length / segCount + 4;
      const archRadius = edge.halfWidth + 2.4;
      // theta in [-PI/2, +PI/2] gives +Z half-cylinder; rotateX(-PI/2) puts arch cleanly overhead (+Y) running along local Z!
      const archGeo = tGeo(
        new THREE.CylinderGeometry(archRadius, archRadius, segLen, 14, 1, true, -Math.PI * 0.5, Math.PI),
      );
      archGeo.rotateX(-Math.PI / 2);
      const tunnelMat = tMat(new THREE.MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.9, side: THREE.DoubleSide }));
      const yaw = -Math.atan2(edge.dx, -edge.dz);
      for (let k = 1; k < segCount - 1; k++) {
        const kt = (k + 0.5) / segCount;
        const cx = edge.ax + edge.dx * (kt * edge.length);
        const cz = edge.az + edge.dz * (kt * edge.length);
        const cy = getEdgeDeckY(edge, kt);
        const shell = new THREE.Mesh(archGeo, tunnelMat);
        shell.position.set(cx, cy, cz);
        shell.rotation.y = yaw;
        group.add(shell);
      }
      // Solid concrete portal walls framing both tunnel mouths
      const pillarGeo = tGeo(new THREE.BoxGeometry(4.5, 16, 4.2));
      const lintelGeo = tGeo(new THREE.BoxGeometry(archRadius * 2 + 6, 4.5, 4.5));
      for (const pt of [1 / segCount, (segCount - 1) / segCount]) {
        const px = edge.ax + edge.dx * (pt * edge.length);
        const pz = edge.az + edge.dz * (pt * edge.length);
        const py = getEdgeDeckY(edge, pt);
        const portal = new THREE.Group();
        portal.position.set(px, py, pz);
        portal.rotation.y = yaw;
        for (const side of [-1, 1]) {
          const p = new THREE.Mesh(pillarGeo, bridgeConcreteMat);
          p.position.set(side * (archRadius + 1.1), 8, 0);
          portal.add(p);
        }
        const lintel = new THREE.Mesh(lintelGeo, bridgeConcreteMat);
        lintel.position.set(0, archRadius + 1.4, 0);
        portal.add(lintel);
        group.add(portal);
      }
    }

    // Region-scaled street lighting (Section 12): bright & dense in cities/Strip, sparse rural/desert, dark trails!
    const isRuralOrDesertRoad =
      edge.tier === 'dirt' ||
      edge.tier === 'mountain' ||
      edge.name.includes('Desert') ||
      edge.name.includes('Canyon') ||
      edge.name.includes('Red Rock');
    const isLighted =
      edge.tier === 'strip' ||
      edge.tier === 'city' ||
      isBridge ||
      (edge.tier === 'highway' && !isRuralOrDesertRoad);
    if (isLighted) {
      const step =
        edge.tier === 'strip'
          ? 44
          : edge.tier === 'city'
            ? 66
            : isBridge
              ? 68
              : 108;
      const angle = Math.atan2(edge.dx, -edge.dz);
      for (let d = 38; d < edge.length - 32; d += step) {
        const t = d / edge.length;
        const cx = edge.ax + edge.dx * d;
        const cz = edge.az + edge.dz * d;
        const cy = getEdgeDeckY(edge, t);
        for (const side of [-1, 1]) {
          const lat = edge.halfWidth + 1.2;
          tmpE.set(0, -angle, 0);
          tmpQ.setFromEuler(tmpE);
          tmpM.compose(
            new THREE.Vector3(cx + edge.nx * lat * side, cy + 4.3, cz + edge.nz * lat * side),
            tmpQ,
            tmpS,
          );
          lampPoleMatrices.push(tmpM.clone());

          tmpM.compose(
            new THREE.Vector3(cx + edge.nx * (edge.halfWidth - 1.2) * side, cy + 8.5, cz + edge.nz * (edge.halfWidth - 1.2) * side),
            tmpQ,
            tmpS,
          );
          lampHeadMatrices.push(tmpM.clone());

          if (edge.tier === 'strip' || edge.tier === 'city') {
            tmpM.compose(
              new THREE.Vector3(cx + edge.nx * (edge.halfWidth - 4.0) * side, cy + 0.22, cz + edge.nz * (edge.halfWidth - 4.0) * side),
              tmpQ,
              tmpS,
            );
            poolMatrices.push(tmpM.clone());
          }
        }
      }
    }
  }

  // ---------- 4B. STATEWIDE RAILWAY LOOP (gravel ballast + wooden ties + twin steel rails) ----------
  const railBedMat = tMat(new THREE.MeshStandardMaterial({ color: 0x4b4640, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  const railSteelMat = tMat(new THREE.MeshStandardMaterial({ color: 0x8e959e, roughness: 0.35, metalness: 0.88 }));
  const railTieMat = tMat(new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.94 }));
  const tieMatrices: THREE.Matrix4[] = [];
  const railMatrices: THREE.Matrix4[] = [];
  const bedMatrices: THREE.Matrix4[] = [];
  for (let i = 0; i < RAILWAY_POINTS.length - 1; i++) {
    const a = RAILWAY_POINTS[i];
    const b = RAILWAY_POINTS[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    if (segLen < 1) continue;
    const dx = (b.x - a.x) / segLen;
    const dz = (b.z - a.z) / segLen;
    const nx = -dz;
    const nz = dx;
    const yaw = -Math.atan2(dx, -dz);
    const steps = Math.max(2, Math.ceil(segLen / 18));
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const tm = (t0 + t1) * 0.5;
      const mx = a.x + dx * segLen * tm;
      const mz = a.z + dz * segLen * tm;
      const my = Math.max(2.6, sampleTerrainHeight(mx, mz)) + 0.24;
      const chunkLen = segLen / steps + 0.6;
      tmpE.set(0, yaw, 0);
      tmpQ.setFromEuler(tmpE);
      tmpM.compose(new THREE.Vector3(mx, my, mz), tmpQ, new THREE.Vector3(4.6, 0.22, chunkLen));
      bedMatrices.push(tmpM.clone());
      for (const side of [-1, 1]) {
        tmpM.compose(new THREE.Vector3(mx + nx * side * 1.15, my + 0.24, mz + nz * side * 1.15), tmpQ, new THREE.Vector3(0.22, 0.24, chunkLen));
        railMatrices.push(tmpM.clone());
      }
      if (s % 1 === 0) {
        tmpM.compose(new THREE.Vector3(mx, my + 0.14, mz), tmpQ, new THREE.Vector3(3.4, 0.14, 0.45));
        tieMatrices.push(tmpM.clone());
      }
    }
  }
  const railBox = tGeo(new THREE.BoxGeometry(1, 1, 1));
  if (bedMatrices.length > 0) {
    const bm = new THREE.InstancedMesh(railBox, railBedMat, bedMatrices.length);
    bedMatrices.forEach((m, i) => bm.setMatrixAt(i, m));
    bm.instanceMatrix.needsUpdate = true;
    group.add(bm);
  }
  if (railMatrices.length > 0) {
    const rm = new THREE.InstancedMesh(railBox, railSteelMat, railMatrices.length);
    railMatrices.forEach((m, i) => rm.setMatrixAt(i, m));
    rm.instanceMatrix.needsUpdate = true;
    group.add(rm);
  }
  if (tieMatrices.length > 0) {
    const tm = new THREE.InstancedMesh(railBox, railTieMat, tieMatrices.length);
    tieMatrices.forEach((m, i) => tm.setMatrixAt(i, m));
    tm.instanceMatrix.needsUpdate = true;
    group.add(tm);
  }

  // Clean matte intersection caps (no stretched lane stripes) + crosswalk bars + traffic signals at city hubs
  const nodeCapGeo = tGeo(new THREE.CircleGeometry(14.5, 18));
  nodeCapGeo.rotateX(-Math.PI / 2);
  const nodeCaps = new THREE.InstancedMesh(nodeCapGeo, junctionMat, CITY_MAP.nodes.length);
  const cwMatrices: THREE.Matrix4[] = [];
  const sigPoleMatrices: THREE.Matrix4[] = [];
  const sigGreenMatrices: THREE.Matrix4[] = [];
  const sigRedMatrices: THREE.Matrix4[] = [];
  CITY_MAP.nodes.forEach((n, i) => {
    const ny = Math.max(1.8, sampleTerrainHeight(n.x, n.z)) + 0.36;
    tmpM.compose(new THREE.Vector3(n.x, ny, n.z), new THREE.Quaternion(), tmpS);
    nodeCaps.setMatrixAt(i, tmpM);
    if (n.kind === 'hub' && (n.region === 'Los Santos' || n.region === 'San Fierro' || n.region === 'Las Venturas')) {
      for (const ang of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
        const dx = Math.sin(ang);
        const dz = -Math.cos(ang);
        const nx = -dz;
        const nz = dx;
        for (let s = -2; s <= 2; s++) {
          tmpE.set(0, -ang, 0);
          tmpQ.setFromEuler(tmpE);
          tmpM.compose(
            new THREE.Vector3(n.x + dx * 13.5 + nx * s * 3.1, ny + 0.04, n.z + dz * 13.5 + nz * s * 3.1),
            tmpQ,
            new THREE.Vector3(1.5, 0.05, 3.8),
          );
          cwMatrices.push(tmpM.clone());
        }
        // Overhead traffic signal poles at opposite corners
        if (ang === 0 || ang === Math.PI) {
          tmpE.set(0, -ang, 0);
          tmpQ.setFromEuler(tmpE);
          const px = n.x + dx * 15 + nx * 13;
          const pz = n.z + dz * 15 + nz * 13;
          tmpM.compose(new THREE.Vector3(px, ny + 3.4, pz), tmpQ, new THREE.Vector3(0.32, 6.8, 0.32));
          sigPoleMatrices.push(tmpM.clone());
          tmpM.compose(new THREE.Vector3(px - nx * 2.1, ny + 6.4, pz - nz * 2.1), tmpQ, new THREE.Vector3(4.2, 0.28, 0.28));
          sigPoleMatrices.push(tmpM.clone());
          const lightMatList = ang === 0 ? sigGreenMatrices : sigRedMatrices;
          tmpM.compose(new THREE.Vector3(px - nx * 3.2, ny + 6.0, pz - nz * 3.2), tmpQ, new THREE.Vector3(0.55, 0.55, 0.55));
          lightMatList.push(tmpM.clone());
        }
      }
    }
  });
  nodeCaps.instanceMatrix.needsUpdate = true;
  group.add(nodeCaps);
  if (cwMatrices.length > 0) {
    const cwInst = new THREE.InstancedMesh(railBox, crosswalkMat, cwMatrices.length);
    cwMatrices.forEach((m, i) => cwInst.setMatrixAt(i, m));
    cwInst.instanceMatrix.needsUpdate = true;
    group.add(cwInst);
  }
  if (sigPoleMatrices.length > 0) {
    const sp = new THREE.InstancedMesh(railBox, steelArchMat, sigPoleMatrices.length);
    sigPoleMatrices.forEach((m, i) => sp.setMatrixAt(i, m));
    sp.instanceMatrix.needsUpdate = true;
    group.add(sp);
  }
  const greenSigMat = tMat(new THREE.MeshBasicMaterial({ color: 0x34d399 }));
  const redSigMat = tMat(new THREE.MeshBasicMaterial({ color: 0xf87171 }));
  if (sigGreenMatrices.length > 0) {
    const sg = new THREE.InstancedMesh(tGeo(new THREE.SphereGeometry(0.45, 6, 6)), greenSigMat, sigGreenMatrices.length);
    sigGreenMatrices.forEach((m, i) => sg.setMatrixAt(i, m));
    sg.instanceMatrix.needsUpdate = true;
    group.add(sg);
  }
  if (sigRedMatrices.length > 0) {
    const sr = new THREE.InstancedMesh(tGeo(new THREE.SphereGeometry(0.45, 6, 6)), redSigMat, sigRedMatrices.length);
    sigRedMatrices.forEach((m, i) => sr.setMatrixAt(i, m));
    sr.instanceMatrix.needsUpdate = true;
    group.add(sr);
  }

  // Airport tarmac apron slabs matching the 2D topographic atlas 1-to-1
  for (const a of AIRPORT_APRONS) {
    const w = a.x1 - a.x0;
    const d = a.z1 - a.z0;
    const pad = new THREE.Mesh(tGeo(new THREE.BoxGeometry(w, 0.5, d)), apronMat);
    pad.position.set((a.x0 + a.x1) * 0.5, a.y - 0.12, (a.z0 + a.z1) * 0.5);
    pad.receiveShadow = true;
    group.add(pad);
  }

  // Bridge piers instanced
  if (pierMatrices.length > 0) {
    const pierInst = new THREE.InstancedMesh(pierGeo, bridgeConcreteMat, pierMatrices.length);
    pierMatrices.forEach((m, i) => pierInst.setMatrixAt(i, m));
    pierInst.instanceMatrix.needsUpdate = true;
    group.add(pierInst);
  }

  // Streetlights instanced
  const poleGeo = tGeo(new THREE.CylinderGeometry(0.11, 0.16, 8.6, 5));
  const poleInst = new THREE.InstancedMesh(poleGeo, steelArchMat, lampPoleMatrices.length);
  lampPoleMatrices.forEach((m, i) => poleInst.setMatrixAt(i, m));
  poleInst.instanceMatrix.needsUpdate = true;
  group.add(poleInst);

  const lampGlowMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xffc875,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    }),
  );
  const headGeo = tGeo(new THREE.BoxGeometry(2.4, 0.22, 0.55));
  const headInst = new THREE.InstancedMesh(headGeo, lampGlowMat, lampHeadMatrices.length);
  lampHeadMatrices.forEach((m, i) => headInst.setMatrixAt(i, m));
  headInst.instanceMatrix.needsUpdate = true;
  group.add(headInst);

  const poolGeo = tGeo(new THREE.PlaneGeometry(8.2, 13.5));
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = tMat(
    new THREE.MeshBasicMaterial({
      map: poolTex,
      color: 0xf5d496,
      transparent: true,
      opacity: 0.08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const poolInst = new THREE.InstancedMesh(poolGeo, poolMat, poolMatrices.length);
  poolMatrices.forEach((m, i) => poolInst.setMatrixAt(i, m));
  poolInst.instanceMatrix.needsUpdate = true;
  group.add(poolInst);

  // ---------- 5. 1-TO-1 STREET-ALIGNED CITY BUILDINGS (driven by CITY_BUILDINGS) ----------
  const facadeMats = facades.map((f) =>
    tMat(
      new THREE.MeshStandardMaterial({
        map: f.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: f.emissiveMap,
        emissiveIntensity: 0.55,
        roughness: 0.45,
        metalness: 0.34,
      }),
    ),
  );
  const colorBodyMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.08,
    }),
  );
  const industrialMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x626b73,
      roughness: 0.78,
      metalness: 0.32,
    }),
  );
  const roofDarkMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b3f46,
      roughness: 0.85,
      metalness: 0.22,
    }),
  );
  const roofTerracottaMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x8d4c3b,
      roughness: 0.84,
      metalness: 0.08,
    }),
  );
  const neonSignMats = signTexSets.wide.map((s) =>
    tMat(
      new THREE.MeshStandardMaterial({
        map: s.texture,
        emissive: new THREE.Color(s.color),
        emissiveMap: s.texture,
        emissiveIntensity: 1.25,
        roughness: 0.3,
      }),
    ),
  );

  const facadeLists: THREE.Matrix4[][] = facades.map(() => []);
  const colorLists: THREE.Matrix4[] = [];
  const colorValues: THREE.Color[] = [];
  const indLists: THREE.Matrix4[] = [];
  const roofCapLists: THREE.Matrix4[] = [];
  const pitchedRoofLists: THREE.Matrix4[] = [];
  const signLists: THREE.Matrix4[][] = neonSignMats.map(() => []);
  const unitBox = tGeo(new THREE.BoxGeometry(1, 1, 1));
  const pyramidRoofGeo = tGeo(new THREE.ConeGeometry(0.72, 1, 4));
  pyramidRoofGeo.rotateY(Math.PI * 0.25);

  for (const b of CITY_BUILDINGS) {
    // Deeply grounded foundation spanning from minCornerY - 3 m up to maxCornerY + h (zero floating on hills!)
    const baseY = b.minCornerY - 3.0;
    const topY = b.maxCornerY + b.h;
    const totalH = topY - baseY;
    const midY = baseY + totalH * 0.5;
    tmpE.set(0, b.rotY, 0);
    tmpQ.setFromEuler(tmpE);

    if (b.style === 'tower' || b.style === 'midrise' || b.style === 'casino' || b.style === 'hotel') {
      const fi = b.facadeIdx % facades.length;
      tmpM.compose(new THREE.Vector3(b.x, midY, b.z), tmpQ, new THREE.Vector3(b.w, totalH, b.d));
      facadeLists[fi].push(tmpM.clone());

      // Rooftop mechanical crown / stepped setback tower
      if (b.hasSetback) {
        tmpM.compose(
          new THREE.Vector3(b.x, topY + b.setbackH * 0.5, b.z),
          tmpQ,
          new THREE.Vector3(b.w * b.setbackScale, b.setbackH, b.d * b.setbackScale),
        );
        facadeLists[fi].push(tmpM.clone());
        tmpM.compose(
          new THREE.Vector3(b.x, topY + b.setbackH + 1.1, b.z),
          tmpQ,
          new THREE.Vector3(b.w * b.setbackScale * 0.65, 2.2, b.d * b.setbackScale * 0.65),
        );
        roofCapLists.push(tmpM.clone());
      } else {
        tmpM.compose(
          new THREE.Vector3(b.x, topY + 0.9, b.z),
          tmpQ,
          new THREE.Vector3(b.w * 0.94, 1.8, b.d * 0.94),
        );
        roofCapLists.push(tmpM.clone());
      }

      // Bright casino neon billboards facing Las Venturas Strip
      if (b.signSide !== 0) {
        const si = b.signIdx % neonSignMats.length;
        const faceDir = b.signSide === 1 ? Math.PI * 0.5 : -Math.PI * 0.5;
        tmpE.set(0, faceDir, 0);
        tmpQ.setFromEuler(tmpE);
        tmpM.compose(
          new THREE.Vector3(b.x + b.signSide * (b.w * 0.52), b.maxCornerY + b.signY, b.z),
          tmpQ,
          new THREE.Vector3(Math.min(22, b.d * 0.72), 6.2, 0.55),
        );
        signLists[si].push(tmpM.clone());
      }
    } else if (b.style === 'warehouse') {
      tmpM.compose(new THREE.Vector3(b.x, midY, b.z), tmpQ, new THREE.Vector3(b.w, totalH, b.d));
      indLists.push(tmpM.clone());
      tmpM.compose(new THREE.Vector3(b.x, topY + 0.7, b.z), tmpQ, new THREE.Vector3(b.w * 1.02, 1.4, b.d * 1.02));
      roofCapLists.push(tmpM.clone());
    } else {
      // SF row houses, Luxury Hills mansions, rural barns & low residential homes
      tmpM.compose(new THREE.Vector3(b.x, midY, b.z), tmpQ, new THREE.Vector3(b.w, totalH, b.d));
      colorLists.push(tmpM.clone());
      colorValues.push(new THREE.Color(b.colorHex));
      if (b.style === 'mansion' || b.style === 'barn' || b.style === 'house') {
        const rh = b.style === 'barn' ? 4.8 : b.style === 'mansion' ? 3.6 : 2.8;
        tmpM.compose(
          new THREE.Vector3(b.x, topY + rh * 0.5, b.z),
          tmpQ,
          new THREE.Vector3(b.w * 1.08, rh, b.d * 1.08),
        );
        pitchedRoofLists.push(tmpM.clone());
      } else {
        tmpM.compose(new THREE.Vector3(b.x, topY + 0.55, b.z), tmpQ, new THREE.Vector3(b.w * 1.03, 1.1, b.d * 1.03));
        roofCapLists.push(tmpM.clone());
      }
    }
  }

  facadeLists.forEach((list, i) => {
    if (list.length === 0) return;
    const inst = new THREE.InstancedMesh(unitBox, facadeMats[i], list.length);
    list.forEach((m, idx) => inst.setMatrixAt(idx, m));
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  });

  if (colorLists.length > 0) {
    const cInst = new THREE.InstancedMesh(unitBox, colorBodyMat, colorLists.length);
    colorLists.forEach((m, idx) => {
      cInst.setMatrixAt(idx, m);
      cInst.setColorAt(idx, colorValues[idx]);
    });
    cInst.instanceMatrix.needsUpdate = true;
    if (cInst.instanceColor) cInst.instanceColor.needsUpdate = true;
    group.add(cInst);
  }

  if (indLists.length > 0) {
    const indInst = new THREE.InstancedMesh(unitBox, industrialMat, indLists.length);
    indLists.forEach((m, idx) => indInst.setMatrixAt(idx, m));
    indInst.instanceMatrix.needsUpdate = true;
    group.add(indInst);
  }

  if (roofCapLists.length > 0) {
    const rcInst = new THREE.InstancedMesh(unitBox, roofDarkMat, roofCapLists.length);
    roofCapLists.forEach((m, idx) => rcInst.setMatrixAt(idx, m));
    rcInst.instanceMatrix.needsUpdate = true;
    group.add(rcInst);
  }

  if (pitchedRoofLists.length > 0) {
    const prInst = new THREE.InstancedMesh(pyramidRoofGeo, roofTerracottaMat, pitchedRoofLists.length);
    pitchedRoofLists.forEach((m, idx) => prInst.setMatrixAt(idx, m));
    prInst.instanceMatrix.needsUpdate = true;
    group.add(prInst);
  }

  signLists.forEach((list, i) => {
    if (list.length === 0) return;
    const inst = new THREE.InstancedMesh(unitBox, neonSignMats[i], list.length);
    list.forEach((m, idx) => inst.setMatrixAt(idx, m));
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  });

  const rand = seededRand(8871);

  // ---------- 6. HERO LANDMARKS (Las Vegas, Desert, Airports, Dam, Countryside) ----------
  // Solaris Pyramid Resort + Sky Beam in Las Venturas
  const pyrY = sampleTerrainHeight(1580, -1380);
  const pyrGeo = tGeo(new THREE.ConeGeometry(78, 92, 4));
  const pyrMat = tMat(new THREE.MeshPhysicalMaterial({ color: 0x1c2028, roughness: 0.16, metalness: 0.72, clearcoat: 1.0 }));
  const pyramid = new THREE.Mesh(pyrGeo, pyrMat);
  pyramid.position.set(1580, pyrY + 46, -1380);
  pyramid.rotation.y = Math.PI * 0.25;
  group.add(pyramid);
  const beamGeo = tGeo(new THREE.CylinderGeometry(2.5, 4.2, 420, 12, 1, true));
  const beamMat = tMat(
    new THREE.MeshBasicMaterial({
      color: 0xf7e1a0,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.position.set(1580, pyrY + 92 + 210, -1380);
  group.add(beamMesh);

  // Starlight Roundabout Monument in Las Venturas
  const rbY = sampleTerrainHeight(1750, -1660);
  const obelisk = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(2, 5.5, 38, 6)), goldTrimMat);
  obelisk.position.set(1750, rbY + 19, -1660);
  group.add(obelisk);

  // Big Ear Giant Parabolic Satellite Dish in Bone County Desert
  const earY = sampleTerrainHeight(-340, -760);
  const earGroup = new THREE.Group();
  earGroup.position.set(-340, earY, -760);
  const earPedestal = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(9, 13, 28, 12)), bridgeConcreteMat);
  earPedestal.position.y = 14;
  const earDish = new THREE.Mesh(
    tGeo(new THREE.SphereGeometry(28, 18, 10, 0, Math.PI * 2, 0, 1.15)),
    tMat(new THREE.MeshStandardMaterial({ color: 0xe6e8eb, roughness: 0.52, metalness: 0.28, side: THREE.DoubleSide })),
  );
  earDish.position.set(0, 32, 0);
  earDish.rotation.x = Math.PI * 0.72;
  earGroup.add(earPedestal, earDish);
  group.add(earGroup);

  // Area 69 Restricted Military Base radar towers & bunker domes
  const a69Y = sampleTerrainHeight(220, -1100);
  const a69Hang = new THREE.Mesh(tGeo(new THREE.BoxGeometry(56, 16, 36)), industrialMat);
  a69Hang.position.set(270, a69Y + 8, -1040);
  const a69Dome = new THREE.Mesh(tGeo(new THREE.SphereGeometry(24, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)), bridgeConcreteMat);
  a69Dome.position.set(170, a69Y, -1040);
  const a69Tower = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(1.5, 4.5, 64, 6)), steelArchMat);
  a69Tower.position.set(260, a69Y + 32, -1160);
  group.add(a69Hang, a69Dome, a69Tower);

  // Sherman Dam wall cleanly seated beneath the exact Sherman Dam Road crest
  const damEdge = CITY_MAP.edges.find((e) => e.name === 'Sherman Dam Road');
  if (damEdge) {
    const damDeckY = getEdgeDeckY(damEdge, 0.5);
    const damTop = damDeckY - 0.1;
    const damBottom = -14;
    const damH = damTop - damBottom;
    const damWall = new THREE.Mesh(tGeo(new THREE.BoxGeometry(damEdge.length + 12, damH, 24)), bridgeConcreteMat);
    damWall.position.set((damEdge.ax + damEdge.bx) * 0.5, damBottom + damH * 0.5, (damEdge.az + damEdge.bz) * 0.5);
    group.add(damWall);
    // Downstream spillway buttresses
    for (let s = -2; s <= 2; s++) {
      const but = new THREE.Mesh(tGeo(new THREE.BoxGeometry(10, damH * 0.78, 36)), bridgeConcreteMat);
      but.position.set(
        (damEdge.ax + damEdge.bx) * 0.5 + s * 76,
        damBottom + damH * 0.39,
        (damEdge.az + damEdge.bz) * 0.5 + 16,
      );
      group.add(but);
    }
  }

  // The Four Dragons Casino (East Asian tiered red-and-gold pagoda in Las Venturas)
  const fdY = sampleTerrainHeight(1920, -960);
  const fdRedMat = tMat(new THREE.MeshStandardMaterial({ color: 0x8f221e, roughness: 0.52, metalness: 0.18 }));
  const fdGroup = new THREE.Group();
  fdGroup.position.set(1920, fdY, -960);
  const fdBase = new THREE.Mesh(tGeo(new THREE.BoxGeometry(68, 22, 62)), fdRedMat);
  fdBase.position.y = 11;
  fdGroup.add(fdBase);
  for (let tier = 0; tier < 3; tier++) {
    const s = 1 - tier * 0.22;
    const h = 16;
    const body = new THREE.Mesh(tGeo(new THREE.BoxGeometry(46 * s, h, 46 * s)), fdRedMat);
    body.position.y = 22 + tier * 17 + h * 0.5;
    const eave = new THREE.Mesh(tGeo(new THREE.ConeGeometry(42 * s, 6.5, 4)), goldTrimMat);
    eave.rotation.y = Math.PI * 0.25;
    eave.position.y = 22 + tier * 17 + h + 2.5;
    fdGroup.add(body, eave);
  }
  group.add(fdGroup);

  // Caligula's Palace (grand Roman cream-marble resort + golden dome in Las Venturas)
  const cpY = sampleTerrainHeight(1920, -1420);
  const cpMarbleMat = tMat(new THREE.MeshStandardMaterial({ color: 0xe6dac4, roughness: 0.65, metalness: 0.12 }));
  const cpGroup = new THREE.Group();
  cpGroup.position.set(1920, cpY, -1420);
  const cpPod = new THREE.Mesh(tGeo(new THREE.BoxGeometry(82, 24, 62)), cpMarbleMat);
  cpPod.position.y = 12;
  const cpTower = new THREE.Mesh(tGeo(new THREE.BoxGeometry(42, 62, 34)), cpMarbleMat);
  cpTower.position.y = 24 + 31;
  const cpDome = new THREE.Mesh(tGeo(new THREE.SphereGeometry(20, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)), goldTrimMat);
  cpDome.position.y = 86;
  cpGroup.add(cpPod, cpTower, cpDome);
  group.add(cpGroup);

  // Missionary Hill Giant Radio Tower (overlooking South San Fierro / Whetstone)
  const beaconRedMat = tMat(new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
  const mhY = sampleTerrainHeight(-1960, 1340);
  const mhTower = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(0.9, 5.2, 108, 4)), gantRedMat);
  mhTower.position.set(-1960, mhY + 54, 1340);
  const mhBeacon = new THREE.Mesh(tGeo(new THREE.SphereGeometry(1.8, 8, 8)), beaconRedMat);
  mhBeacon.position.set(-1960, mhY + 109, 1340);
  group.add(mhTower, mhBeacon);

  // Mount Chiliad Summit Observation Deck & Aviation Beacon (Whetstone highest peak!)
  const chY = sampleTerrainHeight(-2020, 1920);
  const chDeck = new THREE.Mesh(tGeo(new THREE.BoxGeometry(22, 4, 22)), bridgeConcreteMat);
  chDeck.position.set(-2020, chY + 1.2, 1920);
  const chPole = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(0.5, 1.2, 26, 6)), steelArchMat);
  chPole.position.set(-2020, chY + 16, 1920);
  const chTop = new THREE.Mesh(tGeo(new THREE.SphereGeometry(1.4, 8, 8)), beaconRedMat);
  chTop.position.set(-2020, chY + 29.5, 1920);
  group.add(chDeck, chPole, chTop);

  // Fort Carson Desert Water Tower (Bone County)
  const fcY = sampleTerrainHeight(500, -780);
  const fcLegs = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(4.5, 6.2, 24, 6)), steelArchMat);
  fcLegs.position.set(500, fcY + 12, -780);
  const fcTank = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(8.5, 8.5, 10, 10)), bridgeConcreteMat);
  fcTank.position.set(500, fcY + 26, -780);
  group.add(fcLegs, fcTank);

  // Airport Control Towers & Terminals anchored cleanly off the runway inside all 4 AIRPORT_APRONS
  const addAirportComplex = (ax: number, az: number, offX = 0, offZ = -58) => {
    const ay = 3.05;
    const term = new THREE.Mesh(tGeo(new THREE.BoxGeometry(86, 16, 32)), bridgeConcreteMat);
    term.position.set(ax + offX, ay + 8, az + offZ);
    const roofTrim = new THREE.Mesh(tGeo(new THREE.BoxGeometry(90, 2.2, 36)), roofDarkMat);
    roofTrim.position.set(ax + offX, ay + 16.5, az + offZ);
    const ctlShaft = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(4.5, 6.5, 44, 8)), bridgeConcreteMat);
    ctlShaft.position.set(ax + offX + 62, ay + 22, az + offZ);
    const ctlCab = new THREE.Mesh(
      tGeo(new THREE.CylinderGeometry(9, 6, 9, 8)),
      tMat(new THREE.MeshPhysicalMaterial({ color: 0x1e3a52, roughness: 0.15, metalness: 0.65, clearcoat: 1.0 })),
    );
    ctlCab.position.set(ax + offX + 62, ay + 46, az + offZ);
    group.add(term, roofTrim, ctlShaft, ctlCab);
  };
  addAirportComplex(1460, 2010, 0, -28); // LS Intl
  addAirportComplex(1270, -780, -18, 0); // LV Airport
  addAirportComplex(-1410, 920, -10, 0); // Easter Bay Airport (San Fierro!)
  addAirportComplex(-180, -2175, 0, -24); // Verdant Meadows Airfield

  // Spinning Windmills in Red County Countryside
  const windmillBlades: THREE.Object3D[] = [];
  const windCoords: Array<[number, number]> = [
    [-120, 740],
    [120, 820],
    [400, 720],
    [-40, 1280],
    [420, 1280],
  ];
  const mastGeo = tGeo(new THREE.CylinderGeometry(0.9, 2.2, 42, 8));
  const bladeGeo = tGeo(new THREE.BoxGeometry(1.6, 20, 0.35));
  const whiteMat = tMat(new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.55, metalness: 0.15 }));
  for (const [wx, wz] of windCoords) {
    const wy = sampleTerrainHeight(wx, wz);
    const mast = new THREE.Mesh(mastGeo, whiteMat);
    mast.position.set(wx, wy + 21, wz);
    const hub = new THREE.Group();
    hub.position.set(wx, wy + 41, wz + 1.8);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(bladeGeo, whiteMat);
      const wrap = new THREE.Group();
      wrap.rotation.z = (b / 3) * Math.PI * 2;
      blade.position.y = 10;
      wrap.add(blade);
      hub.add(wrap);
    }
    group.add(mast, hub);
    windmillBlades.push(hub);
  }

  // Harbor Cargo Cranes & Shipping Containers at LS Industrial Docks & SF Port
  const craneRedMat = tMat(new THREE.MeshStandardMaterial({ color: 0xc24c32, roughness: 0.55, metalness: 0.55 }));
  const containerColors = [0x2b5f8c, 0xa83c2c, 0x3b7a57, 0xd49a3a];
  for (const [cx, cz, rot] of [
    [2320, 1720, 0],
    [2240, 1980, 0],
    [-1230, 920, Math.PI * 0.5],
    [-1230, 1140, Math.PI * 0.5],
  ] as Array<[number, number, number]>) {
    if (getLandFactor(cx, cz) < 0.45) continue;
    const cy = sampleTerrainHeight(cx, cz);
    const cg = new THREE.Group();
    cg.position.set(cx, cy, cz);
    cg.rotation.y = rot;
    for (const sx of [-7, 7]) {
      const leg = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.6, 36, 1.8)), craneRedMat);
      leg.position.set(sx, 18, 0);
      cg.add(leg);
    }
    const boom = new THREE.Mesh(tGeo(new THREE.BoxGeometry(44, 2.2, 2.6)), craneRedMat);
    boom.position.set(4, 34, 0);
    cg.add(boom);
    // Stacked containers beside the crane
    for (let k = 0; k < 3; k++) {
      const cMat = tMat(new THREE.MeshStandardMaterial({ color: containerColors[(k + Math.abs(Math.round(cx))) % containerColors.length], roughness: 0.72 }));
      const box = new THREE.Mesh(tGeo(new THREE.BoxGeometry(12, 3.2, 3.4)), cMat);
      box.position.set(-14, 1.6 + (k === 2 ? 3.2 : 0), (k % 2 === 0 ? -4.2 : 4.2));
      cg.add(box);
    }
    group.add(cg);
  }

  // ---------- 7. INSTANCED VEGETATION & DESERT ROCKS ----------
  const pineTrunkMatrices: THREE.Matrix4[] = [];
  const pineCanopyMatrices: THREE.Matrix4[] = [];
  const pineColors: THREE.Color[] = [];
  const palmTrunkMatrices: THREE.Matrix4[] = [];
  const palmCrownMatrices: THREE.Matrix4[] = [];
  const rockMatrices: THREE.Matrix4[] = [];
  const rockColors: THREE.Color[] = [];

  for (let i = 0; i < 4200; i++) {
    const x = -CITY_HALF_SIZE + 160 + rand() * (WORLD_SIZE - 320);
    const z = -CITY_HALF_SIZE + 160 + rand() * (WORLD_SIZE - 320);
    const land = getLandFactor(x, z);
    if (land < 0.43) continue;
    const biome = sampleBiome(x, z);
    if (biome === 'los_santos' || biome === 'san_fierro' || biome === 'las_venturas' || biome === 'industrial' || biome === 'airport' || biome === 'lakebed') {
      continue;
    }
    if (isPointNearAnyRoad(x, z, 15)) continue;
    const y = sampleTerrainHeight(x, z);
    if (y > 96) continue;

    if (biome === 'desert') {
      if (rand() > 0.35) continue;
      const sc = 4 + rand() * 14;
      tmpE.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
      tmpQ.setFromEuler(tmpE);
      tmpM.compose(new THREE.Vector3(x, y + sc * 0.25, z), tmpQ, new THREE.Vector3(sc * 1.4, sc * 0.85, sc * 1.2));
      rockMatrices.push(tmpM.clone());
      rockColors.push(new THREE.Color(rand() > 0.4 ? 0x9b6540 : 0x7a5438));
    } else if (biome === 'beach') {
      if (rand() > 0.42) continue;
      const h = 10 + rand() * 6;
      tmpE.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
      tmpQ.setFromEuler(tmpE);
      tmpM.compose(new THREE.Vector3(x, y + h * 0.5, z), tmpQ, new THREE.Vector3(1, h, 1));
      palmTrunkMatrices.push(tmpM.clone());
      tmpM.compose(new THREE.Vector3(x, y + h, z), tmpQ, new THREE.Vector3(1, 1, 1));
      palmCrownMatrices.push(tmpM.clone());
    } else {
      // Pine forests & countryside groves
      if (biome === 'countryside' && rand() > 0.38) continue;
      const s = 0.85 + rand() * 0.8;
      tmpE.set(0, rand() * Math.PI * 2, 0);
      tmpQ.setFromEuler(tmpE);
      tmpM.compose(new THREE.Vector3(x, y + 3.2 * s, z), tmpQ, new THREE.Vector3(s, s, s));
      pineTrunkMatrices.push(tmpM.clone());
      tmpM.compose(new THREE.Vector3(x, y + 10.5 * s, z), tmpQ, new THREE.Vector3(s, s, s));
      pineCanopyMatrices.push(tmpM.clone());
      pineColors.push(new THREE.Color(rand() > 0.45 ? 0x2d4c31 : 0x3b613c));
    }
  }

  // Palm trees lining Santa Marina Beach & Las Venturas Strip!
  for (let z = -2050; z <= -420; z += 76) {
    for (const side of [-1, 1]) {
      const px = 1750 + side * 19.5;
      const py = sampleTerrainHeight(px, z);
      tmpQ.identity();
      tmpM.compose(new THREE.Vector3(px, py + 6.5, z), tmpQ, new THREE.Vector3(1, 13, 1));
      palmTrunkMatrices.push(tmpM.clone());
      tmpM.compose(new THREE.Vector3(px, py + 13, z), tmpQ, new THREE.Vector3(1.1, 1.1, 1.1));
      palmCrownMatrices.push(tmpM.clone());
    }
  }

  const trunkMat = tMat(new THREE.MeshStandardMaterial({ color: 0x4f3d2f, roughness: 0.94 }));
  const pineMat = tMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }));
  const palmMat = tMat(new THREE.MeshStandardMaterial({ color: 0x4c7c3e, roughness: 0.86 }));
  const rockMat = tMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }));

  if (pineTrunkMatrices.length > 0) {
    const pt = new THREE.InstancedMesh(tGeo(new THREE.CylinderGeometry(0.45, 0.72, 6.4, 5)), trunkMat, pineTrunkMatrices.length);
    const pc = new THREE.InstancedMesh(tGeo(new THREE.ConeGeometry(4.4, 15.5, 6)), pineMat, pineCanopyMatrices.length);
    pineTrunkMatrices.forEach((m, i) => pt.setMatrixAt(i, m));
    pineCanopyMatrices.forEach((m, i) => {
      pc.setMatrixAt(i, m);
      pc.setColorAt(i, pineColors[i]);
    });
    pt.instanceMatrix.needsUpdate = true;
    pc.instanceMatrix.needsUpdate = true;
    if (pc.instanceColor) pc.instanceColor.needsUpdate = true;
    group.add(pt, pc);
  }

  if (palmTrunkMatrices.length > 0) {
    const pt = new THREE.InstancedMesh(tGeo(new THREE.CylinderGeometry(0.28, 0.48, 1, 6)), trunkMat, palmTrunkMatrices.length);
    const pc = new THREE.InstancedMesh(tGeo(new THREE.DodecahedronGeometry(3.2, 0)), palmMat, palmCrownMatrices.length);
    palmTrunkMatrices.forEach((m, i) => pt.setMatrixAt(i, m));
    palmCrownMatrices.forEach((m, i) => pc.setMatrixAt(i, m));
    pt.instanceMatrix.needsUpdate = true;
    pc.instanceMatrix.needsUpdate = true;
    group.add(pt, pc);
  }

  if (rockMatrices.length > 0) {
    const rk = new THREE.InstancedMesh(tGeo(new THREE.DodecahedronGeometry(1, 0)), rockMat, rockMatrices.length);
    rockMatrices.forEach((m, i) => {
      rk.setMatrixAt(i, m);
      rk.setColorAt(i, rockColors[i]);
    });
    rk.instanceMatrix.needsUpdate = true;
    if (rk.instanceColor) rk.instanceColor.needsUpdate = true;
    group.add(rk);
  }

  // ---------- 8. DYNAMIC TIME-OF-DAY & WEATHER STATE ----------
  let wetEnabled = allowReflector;
  let currentMode: TimeOfDay = 'sunset';

  const applyVisualMode = (mode: TimeOfDay) => {
    currentMode = mode;
    const isDark = mode === 'night' || mode === 'rain';
    const isRain = mode === 'rain';

    asphaltMat.clearcoat = isRain && wetEnabled ? 0.96 : mode === 'night' ? 0.6 : 0.25;
    asphaltMat.roughness = isRain && wetEnabled ? 0.24 : 0.72;
    asphaltMat.needsUpdate = true;

    lampGlowMat.emissiveIntensity = isDark ? 2.5 : mode === 'sunset' ? 1.5 : 0.2;
    poolMat.opacity = isRain && wetEnabled ? 0.24 : mode === 'night' ? 0.16 : mode === 'sunset' ? 0.08 : 0.0;
    beamMat.opacity = mode === 'night' ? 0.24 : mode === 'sunset' ? 0.16 : mode === 'rain' ? 0.14 : 0.04;

    facadeMats.forEach((m) => {
      m.emissiveIntensity = mode === 'night' ? 0.85 : mode === 'rain' ? 0.72 : mode === 'sunset' ? 0.42 : 0.08;
    });
    neonSignMats.forEach((m) => {
      m.emissiveIntensity = mode === 'night' ? 1.65 : mode === 'rain' ? 1.35 : mode === 'sunset' ? 1.0 : 0.35;
    });

    oceanMat.color.setHex(
      mode === 'day' ? 0x1e608e : mode === 'sunset' ? 0x1c4160 : mode === 'rain' ? 0x122230 : 0x0b1a2a,
    );

    if (reflector) {
      reflector.visible = wetEnabled && isRain;
    }
  };

  applyVisualMode(currentMode);

  const setWetReflectionsEnabled = (enabled: boolean) => {
    wetEnabled = enabled;
    applyVisualMode(currentMode);
  };

  const update = (playerX: number, playerZ: number, timeSec: number) => {
    if (reflector && reflector.visible) {
      reflector.position.x = playerX;
      reflector.position.z = playerZ;
      reflector.position.y = Math.max(-0.5, sampleTerrainHeight(playerX, playerZ) - 0.1);
    }
    for (let i = 0; i < windmillBlades.length; i++) {
      windmillBlades[i].rotation.z = timeSec * 0.75 + i * 1.1;
    }
  };

  return {
    group,
    hdriTexture,
    reflector,
    roadMat: asphaltMat,
    setWetReflectionsEnabled,
    setTimeOfDay: applyVisualMode,
    update,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
