import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { ACTIVE_CHUNKS, CHUNK_LENGTH, ROAD_WIDTH } from './types.ts';
import {
  createBuildingFacadeSets,
  createNeonSignTextures,
  createNightCityHdriTexture,
  createRoadReflectionPoolTexture,
  createSidewalkTextures,
  createWetRoadTextures,
} from './textures.ts';

export interface CityEnvironment {
  group: THREE.Group;
  hdriTexture: THREE.DataTexture;
  reflector: Reflector | null;
  roadMesh: THREE.Mesh;
  roadMat: THREE.MeshPhysicalMaterial;
  setWetReflectionsEnabled: (enabled: boolean) => void;
  update: (distanceDeltaM: number, timeSec: number) => void;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function buildNeonCity(
  anisotropy: number,
  isSoftwareGl: boolean,
  allowReflector: boolean,
): CityEnvironment {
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

  const roadRepeatV = 26;
  wetRoad.map.repeat.set(1, roadRepeatV);
  wetRoad.roughnessMap.repeat.set(1, roadRepeatV);
  wetRoad.alphaMap.repeat.set(1, roadRepeatV);
  wetRoad.normalMap.repeat.set(1, roadRepeatV);

  const sidewalkTex = createSidewalkTextures(anisotropy);
  tTex(sidewalkTex.map);
  tTex(sidewalkTex.roughnessMap);

  const facades = createBuildingFacadeSets(anisotropy);
  facades.forEach((f) => {
    tTex(f.map);
    tTex(f.emissiveMap);
  });

  const signTexSets = createNeonSignTextures(anisotropy);
  signTexSets.wide.forEach((s) => tTex(s.texture));
  signTexSets.vertical.forEach((s) => tTex(s.texture));

  const poolTex = tTex(createRoadReflectionPoolTexture());

  // 1. Dynamic Real-Time Planar Road Reflector underneath wet puddles
  const totalRoadLen = ACTIVE_CHUNKS * CHUNK_LENGTH;
  const roadCenterZ = -totalRoadLen * 0.5 + CHUNK_LENGTH;
  const roadGeo = tGeo(new THREE.PlaneGeometry(ROAD_WIDTH, totalRoadLen));

  let reflector: Reflector | null = null;
  if (!isSoftwareGl && allowReflector) {
    reflector = new Reflector(roadGeo, {
      clipBias: 0.004,
      textureWidth: 512,
      textureHeight: 512,
      color: 0x7b8594,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set(0, -0.02, roadCenterZ);
    group.add(reflector);
  }

  // Glossy Wet Asphalt Surface layered over Reflector using puddle alphaMap & roughnessMap
  const roadMat = tMat(
    new THREE.MeshPhysicalMaterial({
      map: wetRoad.map,
      roughness: 1.0,
      roughnessMap: wetRoad.roughnessMap,
      alphaMap: reflector ? wetRoad.alphaMap : null,
      transparent: Boolean(reflector),
      normalMap: wetRoad.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      metalness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.85,
      depthWrite: !reflector,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.rotation.x = -Math.PI / 2;
  roadMesh.position.set(0, 0.0, roadCenterZ);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Dark infinite ground skirt beyond sidewalks so no empty void ever shows
  const groundSkirtGeo = tGeo(new THREE.PlaneGeometry(560, totalRoadLen + 260));
  groundSkirtGeo.rotateX(-Math.PI / 2);
  const groundSkirt = new THREE.Mesh(
    groundSkirtGeo,
    tMat(new THREE.MeshStandardMaterial({ color: 0x050811, roughness: 0.85, metalness: 0.1 })),
  );
  groundSkirt.position.set(0, -0.08, roadCenterZ - 60);
  group.add(groundSkirt);

  // 2. Shared reusable city materials
  const facadeMats = facades.map((f) =>
    tMat(
      new THREE.MeshStandardMaterial({
        map: f.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: f.emissiveMap,
        emissiveIntensity: 0.72,
        roughness: 0.42,
        metalness: 0.35,
      }),
    ),
  );

  const darkSteelMat = tMat(
    new THREE.MeshStandardMaterial({ color: 0x1d2128, roughness: 0.46, metalness: 0.72 }),
  );
  const sidewalkMat = tMat(
    new THREE.MeshStandardMaterial({
      map: sidewalkTex.map,
      roughness: 1.0,
      roughnessMap: sidewalkTex.roughnessMap,
      metalness: 0.08,
    }),
  );
  // Subtle muted architectural accent lighting (warm amber, pale steel, muted slate)
  const railStripColors = [0x9ea8b4, 0xc9a36a, 0x8999aa, 0xa89f91, 0x93a0ad];
  const neonTrimMats = railStripColors.map((hex) =>
    tMat(
      new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.65,
        roughness: 0.35,
      }),
    ),
  );

  const streetLampGlowMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xf6e6c8,
      emissive: 0xffd79a,
      emissiveIntensity: 2.2,
      roughness: 0.16,
    }),
  );

  const beaconMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xb83030,
      emissive: 0xd12c2c,
      emissiveIntensity: 1.8,
      roughness: 0.3,
    }),
  );

  const bridgeGlassMat = tMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x12161c,
      roughness: 0.12,
      metalness: 0.35,
      clearcoat: 0.85,
      transparent: true,
      opacity: 0.9,
    }),
  );

  const wideSignMats = signTexSets.wide.map((s) =>
    tMat(
      new THREE.MeshStandardMaterial({
        map: s.texture,
        emissive: new THREE.Color(s.color),
        emissiveMap: s.texture,
        emissiveIntensity: 0.78,
        roughness: 0.35,
      }),
    ),
  );
  const vertSignMats = signTexSets.vertical.map((s) =>
    tMat(
      new THREE.MeshStandardMaterial({
        map: s.texture,
        emissive: new THREE.Color(s.color),
        emissiveMap: s.texture,
        emissiveIntensity: 0.82,
        roughness: 0.35,
      }),
    ),
  );

  const signalGreenMat = tMat(
    new THREE.MeshStandardMaterial({ color: 0x2b8a64, emissive: 0x3ba87c, emissiveIntensity: 1.8 }),
  );
  const signalCyanMat = tMat(
    new THREE.MeshStandardMaterial({ color: 0x3b8a64, emissive: 0x3ba87c, emissiveIntensity: 1.6 }),
  );
  const signalRedMat = tMat(
    new THREE.MeshStandardMaterial({ color: 0x9c2c2c, emissive: 0xc93636, emissiveIntensity: 1.6 }),
  );

  // Shared chunk geometries
  const sidewalkGeo = tGeo(new THREE.BoxGeometry(10, 0.34, CHUNK_LENGTH));
  const barrierGeo = tGeo(new THREE.BoxGeometry(0.45, 0.78, CHUNK_LENGTH));
  const barrierLedGeo = tGeo(new THREE.BoxGeometry(0.12, 0.09, CHUNK_LENGTH));
  const unitBox = tGeo(new THREE.BoxGeometry(1, 1, 1));
  const lampPoleGeo = tGeo(new THREE.CylinderGeometry(0.12, 0.16, 8.6, 8));
  const lampArmGeo = tGeo(new THREE.BoxGeometry(3.8, 0.14, 0.18));
  const lampHeadGeo = tGeo(new THREE.BoxGeometry(1.5, 0.14, 0.42));
  const roadPoolGeo = tGeo(new THREE.PlaneGeometry(7.2, 16));
  roadPoolGeo.rotateX(-Math.PI / 2);
  const wideSignGeo = tGeo(new THREE.BoxGeometry(11.5, 4.2, 0.4));
  const vertSignGeo = tGeo(new THREE.BoxGeometry(0.42, 13.5, 3.2));
  const beaconGeo = tGeo(new THREE.SphereGeometry(0.42, 8, 8));

  const chunks: THREE.Group[] = [];
  const reflectionPools: THREE.Mesh[] = [];

  for (let ci = 0; ci < ACTIVE_CHUNKS; ci++) {
    const rand = seededRand(1000 + ci * 137);
    const chunk = new THREE.Group();
    chunk.position.z = CHUNK_LENGTH * 0.5 - ci * CHUNK_LENGTH;

    // Raised wet sidewalks & glowing barriers on both sides
    for (const side of [-1, 1]) {
      const sw = new THREE.Mesh(sidewalkGeo, sidewalkMat);
      sw.position.set(side * (ROAD_WIDTH * 0.5 + 5), 0.17, 0);
      sw.receiveShadow = true;
      chunk.add(sw);

      const barrier = new THREE.Mesh(barrierGeo, darkSteelMat);
      barrier.position.set(side * (ROAD_WIDTH * 0.5 + 0.25), 0.42, 0);
      chunk.add(barrier);

      const ledMat = neonTrimMats[(ci + (side > 0 ? 1 : 0)) % neonTrimMats.length];
      const strip = new THREE.Mesh(barrierLedGeo, ledMat);
      strip.position.set(side * (ROAD_WIDTH * 0.5 + 0.01), 0.72, 0);
      chunk.add(strip);
    }

    // Streetlights + neon wet road reflection pools every 30m
    for (let zOff = -30; zOff <= 30; zOff += 30) {
      for (const side of [-1, 1]) {
        const pole = new THREE.Mesh(lampPoleGeo, darkSteelMat);
        pole.position.set(side * (ROAD_WIDTH * 0.5 + 1.0), 4.3, zOff);
        chunk.add(pole);

        const arm = new THREE.Mesh(lampArmGeo, darkSteelMat);
        arm.position.set(side * (ROAD_WIDTH * 0.5 - 0.8), 8.6, zOff);
        chunk.add(arm);

        const head = new THREE.Mesh(lampHeadGeo, streetLampGlowMat);
        head.position.set(side * (ROAD_WIDTH * 0.5 - 2.2), 8.48, zOff);
        chunk.add(head);

        // Subtle warm sodium-vapor reflection pool directly on wet asphalt beneath each streetlamp
        const pMat = tMat(
          new THREE.MeshBasicMaterial({
            map: poolTex,
            color: 0xe6c896,
            transparent: true,
            opacity: reflector ? 0.14 : 0.22,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        const pool = new THREE.Mesh(roadPoolGeo, pMat);
        pool.position.set(side * 6.0, 0.025, zOff);
        chunk.add(pool);
        reflectionPools.push(pool);
      }
    }

    // Skyscrapers lining both sides (varied heights, setbacks, neon trim & signs)
    for (const side of [-1, 1]) {
      let zCursor = -CHUNK_LENGTH * 0.5;
      let bi = 0;
      while (zCursor < CHUNK_LENGTH * 0.5 - 10) {
        const depth = 16 + rand() * 14;
        const width = 14 + rand() * 12;
        const height = 38 + rand() * 88;
        const centerZ = zCursor + depth * 0.5;
        const distX = ROAD_WIDTH * 0.5 + 10.5 + width * 0.5 + rand() * 4.5;
        const mat = facadeMats[Math.floor(rand() * facadeMats.length)];

        const tower = new THREE.Mesh(unitBox, mat);
        tower.scale.set(width, height, depth);
        tower.position.set(side * distX, height * 0.5, centerZ);
        chunk.add(tower);

        // Architectural setback crown
        if (rand() > 0.35) {
          const cw = width * 0.62;
          const cd = depth * 0.62;
          const ch = 8 + rand() * 14;
          const crown = new THREE.Mesh(unitBox, mat);
          crown.scale.set(cw, ch, cd);
          crown.position.set(side * distX, height + ch * 0.5, centerZ);
          chunk.add(crown);

          const trimMat = neonTrimMats[Math.floor(rand() * neonTrimMats.length)];
          const ring = new THREE.Mesh(unitBox, trimMat);
          ring.scale.set(cw + 0.4, 0.5, cd + 0.4);
          ring.position.set(side * distX, height + ch - 0.6, centerZ);
          chunk.add(ring);

          if (height > 82) {
            const beacon = new THREE.Mesh(beaconGeo, beaconMat);
            beacon.position.set(side * distX, height + ch + 1.0, centerZ);
            chunk.add(beacon);
          }
        }

        // Protruding glowing vertical neon blade signboard facing the road
        if (bi % 2 === 0 || rand() > 0.45) {
          const vMat = vertSignMats[Math.floor(rand() * vertSignMats.length)];
          const vs = new THREE.Mesh(vertSignGeo, vMat);
          const signY = 12 + rand() * Math.min(26, height * 0.45);
          vs.position.set(side * (distX - width * 0.5 - 1.75), signY, centerZ);
          chunk.add(vs);

          // Matching neon puddle reflection right onto the wet road edge!
          const spMat = tMat(
            new THREE.MeshBasicMaterial({
              map: poolTex,
              color: 0xc8c0b4,
              transparent: true,
              opacity: reflector ? 0.08 : 0.14,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            }),
          );
          const sPool = new THREE.Mesh(roadPoolGeo, spMat);
          sPool.scale.set(1.25, 1.35, 1);
          sPool.position.set(side * 7.8, 0.028, centerZ);
          chunk.add(sPool);
          reflectionPools.push(sPool);
        }

        // Wide glowing horizontal billboard on lower/mid facade
        if (rand() > 0.48) {
          const wMat = wideSignMats[Math.floor(rand() * wideSignMats.length)];
          const ws = new THREE.Mesh(wideSignGeo, wMat);
          ws.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
          ws.position.set(side * (distX - width * 0.5 - 0.35), 11 + rand() * 14, centerZ);
          chunk.add(ws);
        }

        // Background distant skyscraper silhouette row for rich urban density
        const bgHeight = 55 + rand() * 105;
        const bgTower = new THREE.Mesh(
          unitBox,
          facadeMats[(Math.floor(rand() * facadeMats.length) + 1) % facadeMats.length],
        );
        bgTower.scale.set(22 + rand() * 14, bgHeight, 22 + rand() * 16);
        bgTower.position.set(side * (distX + 26 + rand() * 18), bgHeight * 0.5, centerZ);
        chunk.add(bgTower);

        zCursor += depth + 2.5 + rand() * 4;
        bi++;
      }
    }

    // Futuristic overhead skybridge connecting left & right skyscrapers on alternating chunks
    if (ci % 2 === 0) {
      const bridgeY = 18 + (ci % 3) * 4.5;
      const bridgeBeam = new THREE.Mesh(
        tGeo(new THREE.BoxGeometry(ROAD_WIDTH + 24, 3.8, 6.2)),
        bridgeGlassMat,
      );
      bridgeBeam.position.set(0, bridgeY, -12);
      chunk.add(bridgeBeam);

      const bTrimMat = neonTrimMats[ci % neonTrimMats.length];
      const topStrip = new THREE.Mesh(
        tGeo(new THREE.BoxGeometry(ROAD_WIDTH + 24.4, 0.34, 6.5)),
        bTrimMat,
      );
      topStrip.position.set(0, bridgeY + 1.95, -12);
      chunk.add(topStrip);
      const botStrip = new THREE.Mesh(
        tGeo(new THREE.BoxGeometry(ROAD_WIDTH + 24.4, 0.34, 6.5)),
        bTrimMat,
      );
      botStrip.position.set(0, bridgeY - 1.95, -12);
      chunk.add(botStrip);
    }

    // Overhead highway traffic signal gantry with glowing signal lights
    if (ci % 2 === 1) {
      const gZ = 14;
      for (const side of [-1, 1]) {
        const col = new THREE.Mesh(
          tGeo(new THREE.BoxGeometry(0.65, 8.8, 0.65)),
          darkSteelMat,
        );
        col.position.set(side * (ROAD_WIDTH * 0.5 + 1.0), 4.4, gZ);
        chunk.add(col);
      }
      const beam = new THREE.Mesh(
        tGeo(new THREE.BoxGeometry(ROAD_WIDTH + 2.8, 0.9, 0.72)),
        darkSteelMat,
      );
      beam.position.set(0, 8.4, gZ);
      chunk.add(beam);

      // Signal pods over each of the 4 lanes
      const laneXs = [-7.5, -2.5, 2.5, 7.5];
      laneXs.forEach((lx, li) => {
        const pod = new THREE.Mesh(
          tGeo(new THREE.BoxGeometry(1.15, 0.65, 0.5)),
          darkSteelMat,
        );
        pod.position.set(lx, 7.72, gZ + 0.35);
        chunk.add(pod);

        const lightMat = li < 2 ? signalRedMat : li === 2 ? signalGreenMat : signalCyanMat;
        const bulb = new THREE.Mesh(
          tGeo(new THREE.CircleGeometry(0.22, 12)),
          lightMat,
        );
        bulb.position.set(lx, 7.72, gZ + 0.62);
        chunk.add(bulb);
      });
    }

    group.add(chunk);
    chunks.push(chunk);
  }

  // Distant atmospheric skyline wall fading into horizon fog so the city looks endless
  const horizonGroup = new THREE.Group();
  const hRand = seededRand(999);
  for (let i = 0; i < 16; i++) {
    const x = -165 + i * 22 + (hRand() - 0.5) * 8;
    const h = 55 + hRand() * 145;
    const w = 18 + hRand() * 16;
    const mat = facadeMats[i % facadeMats.length];
    const t = new THREE.Mesh(unitBox, mat);
    t.scale.set(w, h, 24);
    t.position.set(x, h * 0.5, -totalRoadLen + 25 - hRand() * 35);
    horizonGroup.add(t);
  }
  group.add(horizonGroup);

  const setWetReflectionsEnabled = (enabled: boolean) => {
    if (reflector) {
      reflector.visible = enabled;
      roadMat.alphaMap = enabled ? wetRoad.alphaMap : null;
      roadMat.transparent = enabled;
      roadMat.depthWrite = !enabled;
      roadMat.needsUpdate = true;
    }
    roadMat.clearcoat = enabled ? 1.0 : 0.25;
    roadMat.envMapIntensity = enabled ? 1.85 : 0.9;
    for (const pool of reflectionPools) {
      const m = pool.material as THREE.MeshBasicMaterial;
      m.opacity = enabled && reflector ? 0.18 : enabled ? 0.34 : 0.12;
    }
  };

  let scrollAccum = 0;
  const uvPerMeter = roadRepeatV / totalRoadLen;
  const wrapBackZ = CHUNK_LENGTH * 0.5 + CHUNK_LENGTH; // z > 135 wraps behind horizon

  const update = (distanceDeltaM: number, timeSec: number) => {
    scrollAccum += distanceDeltaM;
    // Scroll wet road albedo, puddles, roughness & normal UVs seamlessly toward player
    const offsetV = (scrollAccum * uvPerMeter) % 1;
    wetRoad.map.offset.y = offsetV;
    wetRoad.roughnessMap.offset.y = offsetV;
    wetRoad.alphaMap.offset.y = offsetV;
    wetRoad.normalMap.offset.y = offsetV + Math.sin(timeSec * 0.8) * 0.0008;

    // Recycle city chunks forward past camera
    const wrapSpan = ACTIVE_CHUNKS * CHUNK_LENGTH;
    for (const ch of chunks) {
      ch.position.z += distanceDeltaM;
      if (ch.position.z > wrapBackZ) {
        ch.position.z -= wrapSpan;
      }
    }

    // Gentle living pulse on aviation beacons
    beaconMat.emissiveIntensity = 1.6 + Math.max(0, Math.sin(timeSec * 3.2)) * 2.6;
  };

  return {
    group,
    hdriTexture,
    reflector,
    roadMesh,
    roadMat,
    setWetReflectionsEnabled,
    update,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
