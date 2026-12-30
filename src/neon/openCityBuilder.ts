import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import {
  CITY_HALF_SIZE,
  CITY_MAP,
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

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = sampleTerrainHeight(x, z);
    posAttr.setY(i, y);

    const land = getLandFactor(x, z);
    const biome = sampleBiome(x, z);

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
      const rock = smoothstep(42, 78, y);
      const snow = smoothstep(104, 136, y);
      cTmp.setHex(0x415c3d).lerp(new THREE.Color(0x636661), rock).lerp(new THREE.Color(0xd5dbe0), snow);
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
    }),
  );
  const steelArchMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x525d69,
      roughness: 0.44,
      metalness: 0.72,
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
    const rGeo = tGeo(buildRoadRibbonGeometry(edge, isBridge ? 0.12 : 0.18, isBridge ? 18 : 26));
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

    // Bayside Mountain Tunnel arch shell over the tunnel segment
    if (edge.tier === 'tunnel') {
      const segCount = 12;
      const archGeo = tGeo(new THREE.CylinderGeometry(edge.halfWidth + 2.2, edge.halfWidth + 2.2, edge.length / segCount + 4, 10, 1, true, 0, Math.PI));
      const tunnelMat = tMat(new THREE.MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.9, side: THREE.DoubleSide }));
      for (let k = 1; k < segCount - 1; k++) {
        const kt = (k + 0.5) / segCount;
        const cx = edge.ax + edge.dx * (kt * edge.length);
        const cz = edge.az + edge.dz * (kt * edge.length);
        const cy = getEdgeDeckY(edge, kt);
        const shell = new THREE.Mesh(archGeo, tunnelMat);
        shell.position.set(cx, cy, cz);
        shell.rotation.y = -Math.atan2(edge.dx, -edge.dz) + Math.PI * 0.5;
        shell.rotation.z = Math.PI * 0.5;
        group.add(shell);
      }
    }

    // Streetlights along cities, strip, highways, bridges
    if (edge.tier === 'city' || edge.tier === 'strip' || edge.tier === 'highway' || isBridge) {
      const step = edge.tier === 'strip' ? 52 : edge.tier === 'highway' ? 110 : isBridge ? 64 : 78;
      const angle = Math.atan2(edge.dx, -edge.dz);
      for (let d = 40; d < edge.length - 35; d += step) {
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

  // Intersection circular pavement caps at every node
  const nodeCapGeo = tGeo(new THREE.CircleGeometry(15, 16));
  nodeCapGeo.rotateX(-Math.PI / 2);
  const nodeCaps = new THREE.InstancedMesh(nodeCapGeo, asphaltMat, CITY_MAP.nodes.length);
  CITY_MAP.nodes.forEach((n, i) => {
    const ny = Math.max(1.8, sampleTerrainHeight(n.x, n.z)) + 0.22;
    tmpM.compose(new THREE.Vector3(n.x, ny, n.z), new THREE.Quaternion(), tmpS);
    nodeCaps.setMatrixAt(i, tmpM);
  });
  nodeCaps.instanceMatrix.needsUpdate = true;
  group.add(nodeCaps);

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

  // ---------- 5. DISTINCT CITY ARCHITECTURES (InstancedMesh) ----------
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
  const sfColorMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9d2c5,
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

  const rand = seededRand(8871);
  const facadeLists: THREE.Matrix4[][] = facades.map(() => []);
  const sfLists: THREE.Matrix4[] = [];
  const sfColors: THREE.Color[] = [];
  const indLists: THREE.Matrix4[] = [];
  const signLists: THREE.Matrix4[][] = neonSignMats.map(() => []);
  const unitBox = tGeo(new THREE.BoxGeometry(1, 1, 1));

  // Los Santos Downtown, Residential, Luxury Hills & Industrial
  for (let x = 1120; x <= 2460; x += 66) {
    for (let z = 400; z <= 2160; z += 66) {
      const bx = x + (rand() - 0.5) * 16;
      const bz = z + (rand() - 0.5) * 16;
      if (getLandFactor(bx, bz) < 0.48) continue;
      if (Math.abs(bx - 1420) < 390 && Math.abs(bz - 2080) < 175) continue; // LS Airport
      const bw = 24 + rand() * 18;
      const bd = 24 + rand() * 18;
      if (isPointNearAnyRoad(bx, bz, Math.hypot(bw, bd) * 0.5 + 8)) continue;
      const gy = sampleTerrainHeight(bx, bz);
      const rotY = Math.floor(rand() * 4) * (Math.PI / 2);
      tmpE.set(0, rotY, 0);
      tmpQ.setFromEuler(tmpE);

      if (bx > 1880 && bz > 1560) {
        // Industrial warehouses & factories
        const bh = 12 + rand() * 16;
        tmpM.compose(new THREE.Vector3(bx, gy + bh * 0.5, bz), tmpQ, new THREE.Vector3(bw * 1.25, bh, bd * 1.15));
        indLists.push(tmpM.clone());
      } else if (bz < 780) {
        // Luxury Hills mansions
        const bh = 8 + rand() * 9;
        tmpM.compose(new THREE.Vector3(bx, gy + bh * 0.5, bz), tmpQ, new THREE.Vector3(24 + rand() * 10, bh, 18 + rand() * 8));
        sfLists.push(tmpM.clone());
        sfColors.push(new THREE.Color(rand() > 0.5 ? 0xebe6dc : 0xd9cfc1));
      } else {
        // Modern skyscrapers downtown, mid-rise residential on flanks
        const distDt = Math.hypot(bx - 1750, bz - 1150);
        const isCore = distDt < 430;
        const bh = isCore ? 55 + (1 - distDt / 430) * 145 + rand() * 55 : 18 + rand() * 36;
        const fi = Math.floor(rand() * facades.length);
        tmpM.compose(new THREE.Vector3(bx, gy + bh * 0.5, bz), tmpQ, new THREE.Vector3(bw, bh, bd));
        facadeLists[fi].push(tmpM.clone());
        if (isCore && rand() > 0.55) {
          tmpM.compose(new THREE.Vector3(bx, gy + bh + 12, bz), tmpQ, new THREE.Vector3(bw * 0.62, 24, bd * 0.62));
          facadeLists[fi].push(tmpM.clone());
        }
      }
    }
  }

  // San Fierro colorful hillside mid-rises & harbor warehouses
  const sfPalette = [0xc97f6a, 0xd8c8a9, 0x8ea4b5, 0xc7a372, 0xb8b2aa, 0x7b968a, 0xbd8d88];
  for (let x = -2380; x <= -1220; x += 68) {
    for (let z = -140; z <= 2020; z += 68) {
      const bx = x + (rand() - 0.5) * 18;
      const bz = z + (rand() - 0.5) * 18;
      if (getLandFactor(bx, bz) < 0.48) continue;
      const bw = 20 + rand() * 14;
      const bd = 20 + rand() * 14;
      if (isPointNearAnyRoad(bx, bz, Math.hypot(bw, bd) * 0.5 + 8)) continue;
      const gy = sampleTerrainHeight(bx, bz);
      const rotY = Math.floor(rand() * 4) * (Math.PI / 2);
      tmpE.set(0, rotY, 0);
      tmpQ.setFromEuler(tmpE);

      if (bx > -1420 && bz > 740) {
        const bh = 12 + rand() * 14;
        tmpM.compose(new THREE.Vector3(bx, gy + bh * 0.5, bz), tmpQ, new THREE.Vector3(bw * 1.2, bh, bd * 1.2));
        indLists.push(tmpM.clone());
      } else {
        const distDt = Math.hypot(bx + 1680, bz - 320);
        const bh = distDt < 380 ? 36 + rand() * 78 : 14 + rand() * 24;
        if (distDt < 360 && rand() > 0.4) {
          const fi = Math.floor(rand() * facades.length);
          tmpM.compose(new THREE.Vector3(bx, gy + bh * 0.5, bz), tmpQ, new THREE.Vector3(bw, bh, bd));
          facadeLists[fi].push(tmpM.clone());
        } else {
          tmpM.compose(new THREE.Vector3(bx, gy + bh * 0.5, bz), tmpQ, new THREE.Vector3(bw, bh, bd));
          sfLists.push(tmpM.clone());
          sfColors.push(new THREE.Color(sfPalette[Math.floor(rand() * sfPalette.length)]));
        }
      }
    }
  }

  // Las Venturas neon casinos, luxury resorts & desert hotels flanking The Strip
  for (let x = 1040; x <= 2460; x += 72) {
    for (let z = -2220; z <= -320; z += 72) {
      const bx = x + (rand() - 0.5) * 16;
      const bz = z + (rand() - 0.5) * 16;
      if (getLandFactor(bx, bz) < 0.46) continue;
      if (Math.abs(bx - 1360) < 250 && Math.abs(bz + 790) < 310) continue; // LV Airport
      const bw = 28 + rand() * 20;
      const bd = 28 + rand() * 20;
      if (isPointNearAnyRoad(bx, bz, Math.hypot(bw, bd) * 0.5 + 9)) continue;
      const gy = sampleTerrainHeight(bx, bz);
      const nearStrip = Math.abs(bx - 1750) < 260;
      const bh = nearStrip ? 42 + rand() * 98 : 18 + rand() * 34;
      const rotY = Math.floor(rand() * 4) * (Math.PI / 2);
      tmpE.set(0, rotY, 0);
      tmpQ.setFromEuler(tmpE);
      const fi = Math.floor(rand() * facades.length);
      tmpM.compose(new THREE.Vector3(bx, gy + bh * 0.5, bz), tmpQ, new THREE.Vector3(bw, bh, bd));
      facadeLists[fi].push(tmpM.clone());

      // Bright casino neon billboards facing The Strip
      if (nearStrip) {
        const si = Math.floor(rand() * neonSignMats.length);
        const faceDir = bx < 1750 ? Math.PI * 0.5 : -Math.PI * 0.5;
        tmpE.set(0, faceDir, 0);
        tmpQ.setFromEuler(tmpE);
        tmpM.compose(
          new THREE.Vector3(bx + (bx < 1750 ? bw * 0.52 : -bw * 0.52), gy + 18 + rand() * 22, bz),
          tmpQ,
          new THREE.Vector3(18, 6.2, 0.5),
        );
        signLists[si].push(tmpM.clone());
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

  if (sfLists.length > 0) {
    const sfInst = new THREE.InstancedMesh(unitBox, sfColorMat, sfLists.length);
    sfLists.forEach((m, idx) => {
      sfInst.setMatrixAt(idx, m);
      sfInst.setColorAt(idx, sfColors[idx]);
    });
    sfInst.instanceMatrix.needsUpdate = true;
    if (sfInst.instanceColor) sfInst.instanceColor.needsUpdate = true;
    group.add(sfInst);
  }

  if (indLists.length > 0) {
    const indInst = new THREE.InstancedMesh(unitBox, industrialMat, indLists.length);
    indLists.forEach((m, idx) => indInst.setMatrixAt(idx, m));
    indInst.instanceMatrix.needsUpdate = true;
    group.add(indInst);
  }

  signLists.forEach((list, i) => {
    if (list.length === 0) return;
    const inst = new THREE.InstancedMesh(unitBox, neonSignMats[i], list.length);
    list.forEach((m, idx) => inst.setMatrixAt(idx, m));
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  });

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

  // Sherman Dam wall spanning the Alpine Lake canyon
  const damWall = new THREE.Mesh(tGeo(new THREE.BoxGeometry(490, 26, 22)), bridgeConcreteMat);
  damWall.position.set(-910, 6, -1260);
  group.add(damWall);

  // Airport Control Towers & Hangars (LS Intl, LV Airport, Verdant Meadows)
  const addAirportComplex = (ax: number, az: number) => {
    const ay = sampleTerrainHeight(ax, az);
    const term = new THREE.Mesh(tGeo(new THREE.BoxGeometry(88, 16, 36)), bridgeConcreteMat);
    term.position.set(ax, ay + 8, az - 68);
    const ctlShaft = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(4.5, 6.5, 44, 8)), bridgeConcreteMat);
    ctlShaft.position.set(ax + 64, ay + 22, az - 68);
    const ctlCab = new THREE.Mesh(
      tGeo(new THREE.CylinderGeometry(9, 6, 9, 8)),
      tMat(new THREE.MeshPhysicalMaterial({ color: 0x1e3a52, roughness: 0.15, metalness: 0.65, clearcoat: 1.0 })),
    );
    ctlCab.position.set(ax + 64, ay + 46, az - 68);
    group.add(term, ctlShaft, ctlCab);
  };
  addAirportComplex(1460, 2080);
  addAirportComplex(1360, -780);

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

  // Rural Barns in Blueberry / Montgomery / Palomino
  const barnMat = tMat(new THREE.MeshStandardMaterial({ color: 0x7a2d28, roughness: 0.85 }));
  for (const [rx, rz] of [
    [-220, 960],
    [-340, 1100],
    [180, 560],
    [540, 580],
    [-180, 1820],
  ]) {
    const ry = sampleTerrainHeight(rx, rz);
    const barn = new THREE.Mesh(tGeo(new THREE.BoxGeometry(24, 11, 16)), barnMat);
    barn.position.set(rx, ry + 5.5, rz);
    group.add(barn);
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
