import * as THREE from 'three';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const NeonSpeedShader = {
  uniforms: {
    tDiffuse: { value: null },
    uBlurAmount: { value: 0.0 },
    uStreakAmount: { value: 0.0 },
    uChroma: { value: 0.0 },
    uExposure: { value: 1.04 },
    uTime: { value: 0.0 },
    uVignette: { value: 0.36 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uBlurAmount;
    uniform float uStreakAmount;
    uniform float uChroma;
    uniform float uExposure;
    uniform float uTime;
    uniform float uVignette;
    varying vec2 vUv;

    float hash(float n) { return fract(sin(n) * 43758.5453123); }

    void main() {
      vec2 center = vec2(0.5, 0.48);
      vec2 dir = vUv - center;
      float dist = length(dir);

      // Protect center lane readability so oncoming traffic stays crystal sharp
      float edgeMask = smoothstep(0.18, 0.72, dist);

      vec3 color = vec3(0.0);
      if (uBlurAmount > 0.001) {
        // 8-tap radial zoom motion blur
        float total = 0.0;
        for (int i = 0; i < 8; i++) {
          float t = float(i) / 7.0;
          float scale = 1.0 - t * uBlurAmount * edgeMask;
          vec2 sampleUv = clamp(center + dir * scale, 0.0, 1.0);
          float w = 1.0 - t * 0.4;
          color += texture2D(tDiffuse, sampleUv).rgb * w;
          total += w;
        }
        color /= total;
      } else {
        color = texture2D(tDiffuse, vUv).rgb;
      }

      // Subtle lens chromatic aberration at outer edges during high speed / nitro
      if (uChroma > 0.0002) {
        vec2 offset = dir * uChroma * edgeMask;
        color.r = mix(color.r, texture2D(tDiffuse, clamp(vUv + offset, 0.0, 1.0)).r, 0.75);
        color.b = mix(color.b, texture2D(tDiffuse, clamp(vUv - offset, 0.0, 1.0)).b, 0.75);
      }

      // High-speed radial neon speed lines around outer perimeter (>170 km/h)
      if (uStreakAmount > 0.01) {
        float ang = atan(dir.y, dir.x);
        float sector = floor((ang + 3.14159265) * 18.0);
        float rnd = hash(sector * 13.37 + floor(uTime * 18.0) * 1.7);
        float pulse = step(0.68, rnd);
        float line = smoothstep(0.28, 0.74, dist) * pulse;
        float streakAlpha = line * uStreakAmount * (0.4 + 0.6 * hash(sector * 4.2));
        vec3 streakCol = mix(vec3(0.45, 0.85, 1.0), vec3(0.92, 0.96, 1.0), rnd);
        color += streakCol * streakAlpha * 0.42;
      }

      // Dynamic exposure & filmic desaturated night colour grade (muted realistic contrast)
      color *= uExposure;
      float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(lum), color, 0.74); // lower color vibrance for realistic cinema look
      vec3 shadowTint = vec3(0.004, 0.006, 0.01) * (1.0 - smoothstep(0.0, 0.35, lum));
      vec3 highTint = mix(vec3(1.0), vec3(1.02, 1.0, 0.96), smoothstep(0.42, 1.0, lum));
      color = (color + shadowTint) * highTint;

      // Gentle filmic S-curve contrast
      color = max(vec3(0.0), mix(color, color * color * (3.0 - 2.0 * color), 0.1));

      // Subtle natural optical vignette
      float vig = smoothstep(0.95, 0.34, dist);
      color *= mix(1.0 - uVignette, 1.0, vig);

      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

export interface NeonPostFx {
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  bokehPass: BokehPass;
  speedPass: ShaderPass;
  setSize: (w: number, h: number, pixelRatio: number) => void;
  update: (params: {
    timeSec: number;
    speedKmh: number;
    nitroActive: boolean;
    focusDist: number;
    dofEnabled: boolean;
    motionBlurEnabled: boolean;
    bloomStrength: number;
  }) => void;
  render: () => void;
  dispose: () => void;
}

export function createNeonPostFx(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
): NeonPostFx {
  const composer = new EffectComposer(renderer);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Subtle half-res bloom strictly for headlamps, brake lamps, and streetlamps
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
    0.26,
    0.28,
    0.92,
  );
  composer.addPass(bloomPass);

  const bokehPass = new BokehPass(scene, camera, {
    focus: 10,
    aperture: 0.00014,
    maxblur: 0.0028,
  });
  composer.addPass(bokehPass);

  const speedPass = new ShaderPass(NeonSpeedShader);
  composer.addPass(speedPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  return {
    composer,
    bloomPass,
    bokehPass,
    speedPass,
    setSize: (w: number, h: number, pixelRatio: number) => {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(w, h);
      bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    },
    update: ({
      timeSec,
      speedKmh,
      nitroActive,
      focusDist,
      dofEnabled,
      motionBlurEnabled,
      bloomStrength,
    }) => {
      bloomPass.strength = bloomStrength * 0.5 + (nitroActive ? 0.08 : 0);
      bokehPass.enabled = dofEnabled;
      if (dofEnabled) {
        const u = bokehPass.uniforms as Record<string, { value: number }>;
        u.focus.value = focusDist;
        u.aperture.value = nitroActive ? 0.00018 : 0.00012;
        u.maxblur.value = nitroActive ? 0.0034 : 0.0024;
      }

      const speedNorm = Math.max(0, Math.min(1, (speedKmh - 135) / 80));
      const extremeNorm = Math.max(0, Math.min(1, (speedKmh - 175) / 35));

      speedPass.uniforms.uTime.value = timeSec;
      speedPass.uniforms.uBlurAmount.value = motionBlurEnabled
        ? speedNorm * 0.026 + (nitroActive ? 0.012 : 0)
        : 0;
      // Subtle realistic light streaks rather than arcade anime lines
      speedPass.uniforms.uStreakAmount.value = motionBlurEnabled
        ? extremeNorm * 0.24 + (nitroActive ? 0.14 : 0)
        : 0;
      speedPass.uniforms.uChroma.value = motionBlurEnabled
        ? extremeNorm * 0.0022 + (nitroActive ? 0.0018 : 0)
        : 0;
      speedPass.uniforms.uExposure.value = 1.0 + extremeNorm * 0.03 + (nitroActive ? 0.04 : 0);
      speedPass.uniforms.uVignette.value = 0.28 + extremeNorm * 0.1;
    },
    render: () => {
      composer.render();
    },
    dispose: () => {
      bloomPass.dispose();
      bokehPass.dispose();
      speedPass.dispose();
      outputPass.dispose();
      composer.dispose();
    },
  };
}
