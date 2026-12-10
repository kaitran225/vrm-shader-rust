/**
 * ASCII post-process pass — architecture ported from AcerolaFX
 * `Shaders/AcerolaFX_ASCII.fx` (MIT, github.com/GarrettGunnell/AcerolaFX):
 * 8x8 glyph atlases, per-cell dominant edge direction, 10-step fill ramp,
 * base-colour blend. Collapsed into one fullscreen pass for this renderer.
 */
import * as THREE from "three";
import { Pass, FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import fillAtlasUrl from "./atlas/fillASCII.png?url";
import edgesAtlasUrl from "./atlas/edgesASCII.png?url";

const VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = `
uniform sampler2D tDiffuse;
uniform sampler2D uFill;
uniform sampler2D uEdges;
uniform vec2 uResolution;
uniform float uCell;
uniform float uRatio;
uniform float uCellAspect;
uniform sampler2D uDepth;
uniform float uHasDepth;
uniform float uDepthThreshold;
uniform float uDither;
uniform float uCrt;
uniform float uVignette;
uniform float uBlackPoint;
uniform float uExposure;
uniform float uAttenuation;
uniform float uInvert;
uniform float uUseEdges;
uniform float uEdgeThreshold;
uniform float uBlend;
uniform vec3 uAsciiColor;
uniform vec3 uBackground;
varying vec2 vUv;

const float PI = 3.14159265;

float depthAt(vec2 uv) {
  return texture2D(uDepth, uv).x;
}

float bayer2(vec2 a) {
  a = floor(a);
  return fract(a.x / 2.0 + a.y * a.y * 0.75);
}

float bayer4(vec2 a) {
  return bayer2(0.5 * a) * 0.25 + bayer2(a);
}

float lumaAt(vec2 uv) {
  return dot(texture2D(tDiffuse, uv).rgb, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec2 cellPx = vec2(uCell * uRatio, uCell * uRatio * uCellAspect);
  vec2 px = vUv * uResolution;
  vec2 cell = floor(px / cellPx);
  vec2 local = fract(px / cellPx);
  vec2 center = (cell + 0.5) * cellPx / uResolution;

  vec3 base = texture2D(tDiffuse, center).rgb;
  float luma = dot(base, vec3(0.299, 0.587, 0.114));

  float glyph = 0.0;
  bool drawn = false;
  bool inkable = luma > uBlackPoint;

  if (inkable && uUseEdges > 0.5) {
    vec2 s = cellPx / uResolution;
    float tl = lumaAt(center + vec2(-s.x, -s.y));
    float tc = lumaAt(center + vec2(0.0, -s.y));
    float tr = lumaAt(center + vec2(s.x, -s.y));
    float ml = lumaAt(center + vec2(-s.x, 0.0));
    float mr = lumaAt(center + vec2(s.x, 0.0));
    float bl = lumaAt(center + vec2(-s.x, s.y));
    float bc = lumaAt(center + vec2(0.0, s.y));
    float br = lumaAt(center + vec2(s.x, s.y));
    float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
    float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
    float magnitude = length(vec2(gx, gy));

    if (magnitude > uEdgeThreshold) {
      float theta = atan(gy, gx);
      float a = abs(theta) / PI;
      int direction = -1;
      if (a <= 0.05 || a >= 0.95) direction = 0;
      else if (a > 0.45 && a < 0.55) direction = 1;
      else if (a > 0.05 && a < 0.45) direction = theta > 0.0 ? 3 : 2;
      else direction = theta > 0.0 ? 2 : 3;

      float x = float(direction + 1) * 8.0 + local.x * 8.0;
      glyph = texture2D(uEdges, vec2(x / 40.0, local.y)).r;
      drawn = true;
    }
  }

  if (!drawn) {
    if (!inkable) { gl_FragColor = vec4(uBackground, 1.0); return; }
    float q = clamp(pow(clamp((luma - uBlackPoint) / max(1e-4, 1.0 - uBlackPoint) * uExposure, 0.0, 1.0), uAttenuation), 0.0, 1.0);
    if (uInvert > 0.5) q = 1.0 - q;
    if (uDither > 0.5) q = clamp(q + (bayer4(px / cellPx) - 0.5) * 0.1, 0.0, 1.0);
    float index = max(0.0, floor(q * 10.0) - 1.0);
    float x = index * 8.0 + local.x * 8.0;
    glyph = texture2D(uFill, vec2(x / 80.0, local.y)).r;
  }

  float baseLuma = dot(base, vec3(0.299, 0.587, 0.114));
  vec3 vivid = clamp(mix(vec3(baseLuma), base, 1.8) * 1.15, 0.0, 1.0);
  vec3 ink = mix(uAsciiColor, vivid, uBlend);
  gl_FragColor = vec4(mix(uBackground, ink, glyph), 1.0);
}
`;

function loadAtlas(url) {
  const texture = new THREE.TextureLoader().load(url);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

export class AsciiPass extends Pass {
  constructor(config = {}) {
    super();
    this.config = {
      cellSize: 8,
      pixelRatio: 1,
      cellAspect: 1,
      depthThreshold: 12,
      dither: false,
      crt: false,
      vignette: 0,
      blackPoint: 0.05,
      exposure: 1,
      attenuation: 1.25,
      invert: false,
      edges: true,
      edgeThreshold: 0.85,
      color: true,
      asciiColor: "#dfe7ff",
      background: "#07080b",
      ...config,
    };
    this.uniforms = {
      tDiffuse: { value: null },
      uFill: { value: loadAtlas(fillAtlasUrl) },
      uEdges: { value: loadAtlas(edgesAtlasUrl) },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uCell: { value: this.config.cellSize },
      uRatio: { value: this.config.pixelRatio ?? 1 },
      uCellAspect: { value: this.config.cellAspect ?? 1 },
      uDepth: { value: null },
      uHasDepth: { value: 0 },
      uDepthThreshold: { value: this.config.depthThreshold ?? 12 },
      uDither: { value: this.config.dither ? 1 : 0 },
      uCrt: { value: this.config.crt ? 1 : 0 },
      uVignette: { value: this.config.vignette ?? 0 },
      uBlackPoint: { value: this.config.blackPoint },
      uExposure: { value: this.config.exposure },
      uAttenuation: { value: this.config.attenuation },
      uInvert: { value: this.config.invert ? 1 : 0 },
      uUseEdges: { value: this.config.edges ? 1 : 0 },
      uEdgeThreshold: { value: this.config.edgeThreshold },
      uBlend: { value: this.config.color ? 1 : 0 },
      uAsciiColor: { value: new THREE.Color(this.config.asciiColor) },
      uBackground: { value: new THREE.Color(this.config.background) },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setPixelRatio(ratio) {
    this.uniforms.uRatio.value = Math.max(1, Math.min(3, Number(ratio) || 1));
  }

  setDepthTexture(texture) {
    this.uniforms.uDepth.value = texture;
    this.uniforms.uHasDepth.value = texture ? 1 : 0;
  }

  setDither(on) {
    this.uniforms.uDither.value = on ? 1 : 0;
  }

  setCrt(on) {
    this.uniforms.uCrt.value = on ? 1 : 0;
  }

  setVignette(amount) {
    this.uniforms.uVignette.value = Math.max(0, Math.min(1, Number(amount) || 0));
  }

  setCellAspect(aspect) {
    this.uniforms.uCellAspect.value = Math.max(1, Math.min(2, Number(aspect) || 1));
  }

  setCellSize(size) {
    this.uniforms.uCell.value = Math.max(2, Math.min(16, Number(size) || 6));
  }

  setColor(on) {
    this.uniforms.uBlend.value = on ? 1 : 0;
  }

  setEdges(on) {
    this.uniforms.uUseEdges.value = on ? 1 : 0;
  }

  setInvert(on) {
    this.uniforms.uInvert.value = on ? 1 : 0;
  }

  setEdgeThreshold(value) {
    this.uniforms.uEdgeThreshold.value = Math.max(0.05, Math.min(2, Number(value) || 0.45));
  }

  setRamp({ exposure, attenuation, blackPoint } = {}) {
    if (exposure != null) {
      this.uniforms.uExposure.value = Math.max(0.4, Math.min(2.5, Number(exposure) || 1));
    }
    if (attenuation != null) {
      this.uniforms.uAttenuation.value = Math.max(0.4, Math.min(3, Number(attenuation) || 1));
    }
    if (blackPoint != null) {
      this.uniforms.uBlackPoint.value = Math.max(0, Math.min(0.5, Number(blackPoint) || 0));
    }
  }

  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.uResolution.value.set(readBuffer.width, readBuffer.height);
    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
      this.quad.render(renderer);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) renderer.clear();
      this.quad.render(renderer);
    }
  }

  dispose() {
    this.uniforms.uFill.value?.dispose();
    this.uniforms.uEdges.value?.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}
