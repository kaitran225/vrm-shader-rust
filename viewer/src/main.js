import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { SSAOPass } from "three/examples/jsm/postprocessing/SSAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { mountRetexture } from "./mountRetexture.js";
import { createStudio, listAnimationFiles } from "./studio.js";
import { loadHostConfig } from "./host.js";
import { buildUvUnwrap } from "./uvUnwrap.js";
import { setSkinGloss } from "./skinGloss.js";
import { applySylToon, applySylToonPreset, exportSylToonValues, listSylToonControls, listSylToonMaterials, readSylToonValues, removeSylToon, setSylToonValues } from "./syltoon/SylToonMaterial.js";
import { listSylToonPresets } from "./syltoon/syltoonConfig.js";
import { mountShaderPanel } from "./syltoon/mountShaderPanel.js";
import { setOutlineHull } from "./syltoon/outlineHull.js";
import { createAbView } from "./syltoon/abView.js";
import { formatLoadError } from "./loadError.js";
import { failLoader, finishLoader, setLoader } from "./loader.js";

const DEFAULT_OUTFIT = "separates_002";

const canvas = document.getElementById("canvas");
const selectEl = document.getElementById("animation-select");
const playPauseBtn = document.getElementById("play-pause");
const loopEl = document.getElementById("loop");
const statusEl = document.getElementById("status");
const showGridEl = document.getElementById("show-grid");
const skinGlossEl = document.getElementById("skin-gloss");
const sidebarEl = document.getElementById("sidebar");
const sidebarToggle = document.getElementById("sidebar-toggle");
const shaderPanelEl = document.getElementById("shader-panel");
const shaderControlsEl = document.getElementById("shader-controls");
const shaderResetEl = document.getElementById("shader-reset");
const shaderPresetEl = document.getElementById("shader-preset");
const shaderExportEl = document.getElementById("shader-export");
const shaderTargetEl = document.getElementById("shader-target");
const outlineEl = document.getElementById("outline-hull");
const syltoonEl = document.getElementById("syltoon");
const abEl = document.getElementById("ab-split");
const contactEl = document.getElementById("contact-shading");
const aaEl = document.getElementById("aa-select");
const bloomEl = document.getElementById("bloom");
const bloomValueEl = document.getElementById("bloom-value");
const exposureEl = document.getElementById("exposure");
const exposureValueEl = document.getElementById("exposure-value");
const qualityEl = document.getElementById("quality-select");
const glitterEl = document.getElementById("glitter");
const secondLightEl = document.getElementById("second-light");
const backLightEl = document.getElementById("back-light");
let outlineHull = null;
let abView = null;

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("error", isError);
}

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.98;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x121316);

const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
camera.position.set(0, 1.35, 2.8);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 1.1, 0);
controls.enableDamping = true;
controls.minDistance = 0.8;
controls.maxDistance = 8;
controls.update();

const ambient = new THREE.AmbientLight(0xdfe6ff, 0.42);
scene.add(ambient);
const key = new THREE.DirectionalLight(0xfff1e2, Math.PI * 0.8);
key.position.set(1.2, 2, 1.5);
scene.add(key);
const fill = new THREE.DirectionalLight(0x9db8ff, Math.PI * 0.28);
fill.position.set(-2, 0.5, -1);
scene.add(fill);
const backLight = new THREE.DirectionalLight(0xffd2b0, Math.PI * 0.6);
backLight.position.set(-0.8, 1.7, -2.4);
backLight.visible = false;
scene.add(backLight);

let composer = null;
let bloom = null;
let ssao = null;
let msaaSamples = 2;

function buildComposer(samples = msaaSamples) {
  msaaSamples = samples;
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
    type: THREE.HalfFloatType,
    samples,
  });
  composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  composer.addPass(new RenderPass(scene, camera));
  ssao = new SSAOPass(scene, camera, Math.max(1, size.x), Math.max(1, size.y));
  ssao.kernelRadius = 6;
  ssao.minDistance = 0.001;
  ssao.maxDistance = 0.06;
  ssao.enabled = contactEl?.checked === true;
  composer.addPass(ssao);
  bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.35, 1.15);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
}

buildComposer();

const grid = new THREE.GridHelper(4, 16, 0x333540, 0x25262c);
scene.add(grid);

/** @type {Awaited<ReturnType<typeof createStudio>> | null} */
let studio = null;
let textureBaseUrl = "/textures/";
/** @type {THREE.Group | null} */
let unwrapView = null;
const clock = new THREE.Clock();

const uvCanvas = document.getElementById("uv-canvas");
const uvRenderer = new THREE.WebGLRenderer({ canvas: uvCanvas, antialias: false });
uvRenderer.setPixelRatio(1);
const uvScene = new THREE.Scene();
uvScene.background = new THREE.Color(0x8a8a8a);
const uvCamera = new THREE.OrthographicCamera(-0.15, 1.15, 1.15, -0.15, 0.1, 10);
uvCamera.position.set(0.5, 0.5, 5);
uvCamera.lookAt(0.5, 0.5, 0);
const uvControls = new OrbitControls(uvCamera, uvCanvas);
uvControls.target.set(0.5, 0.5, 0);
uvControls.enableRotate = false;
uvControls.enableDamping = true;
uvControls.update();

function frameUvCamera() {
  const panel = uvCanvas.parentElement;
  const side = Math.floor(Math.min(panel.clientWidth, window.innerHeight * 0.46));
  if (side < 2) return;
  uvCanvas.style.width = `${side}px`;
  uvCanvas.style.height = `${side}px`;
  const w = side;
  const h = side;
  const b = unwrapView?.userData?.bounds;
  const minX = b?.minX ?? 0;
  const maxX = b?.maxX ?? 1;
  const minY = b?.minY ?? 0;
  const maxY = b?.maxY ?? 1;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const span = Math.max(maxX - minX, maxY - minY, 0.001) * 1.06;
  const aspect = w / h;
  let halfW = span / 2;
  let halfH = span / 2;
  if (aspect >= 1) halfW = halfH * aspect;
  else halfH = halfW / aspect;
  uvCamera.left = -halfW;
  uvCamera.right = halfW;
  uvCamera.top = halfH;
  uvCamera.bottom = -halfH;
  uvCamera.zoom = 1;
  uvCamera.position.set(cx, cy, 5);
  uvControls.target.set(cx, cy, 0);
  uvCamera.updateProjectionMatrix();
  uvControls.update();
  uvRenderer.setSize(w * 2, h * 2, false);
}

function clearUnwrap() {
  if (!unwrapView) return;
  uvScene.remove(unwrapView);
  const seen = new Set();
  unwrapView.traverse((obj) => {
    if (obj.geometry && !seen.has(obj.geometry)) {
      seen.add(obj.geometry);
      obj.geometry.dispose();
    }
    if (obj.material && !seen.has(obj.material)) {
      seen.add(obj.material);
      obj.material.dispose();
    }
  });
  unwrapView = null;
}

function showUnwrap(material) {
  clearUnwrap();
  if (!studio || !material) return;
  unwrapView = buildUvUnwrap(studio.vrm.scene, material);
  uvScene.add(unwrapView);
  frameUvCamera();
}

showGridEl.addEventListener("change", () => {
  grid.visible = showGridEl.checked;
});

secondLightEl.addEventListener("change", () => {
  fill.visible = secondLightEl.checked;
});

backLightEl.addEventListener("change", () => {
  backLight.visible = backLightEl.checked;
});

syltoonEl?.addEventListener("change", () => {
  applyShader();
  shaderPanelEl?.classList.toggle("disabled", syltoonEl.checked === false);
  if (syltoonEl.checked) mountSylToonPanel(studio.vrm.scene);
});

glitterEl?.addEventListener("change", () => {
  applyShader();
  mountSylToonPanel(studio.vrm.scene);
});

function applyQuality(level) {
  if (!aaEl || !bloomEl || !outlineEl) return;
  const preset = level === "fast"
    ? { aa: "0", bloom: "0", outline: false }
    : level === "quality"
      ? { aa: "4", bloom: "0.28", outline: true }
      : { aa: "2", bloom: "0.22", outline: false };
  aaEl.value = preset.aa;
  bloomEl.value = preset.bloom;
  outlineEl.checked = preset.outline;
  aaEl.dispatchEvent(new Event("change"));
  bloomEl.dispatchEvent(new Event("input"));
  outlineEl.dispatchEvent(new Event("change"));
}

qualityEl?.addEventListener("change", () => applyQuality(qualityEl.value));

abEl?.addEventListener("change", () => {
  abView?.setEnabled(abEl.checked);
  outlineHull?.sync?.(renderer);
});

contactEl?.addEventListener("change", () => {
  if (ssao) ssao.enabled = contactEl.checked;
});

aaEl?.addEventListener("change", () => {
  buildComposer(Number(aaEl.value));
  composer.setSize(canvas.clientWidth, canvas.clientHeight);
});

bloomEl?.addEventListener("input", () => {
  const value = Number(bloomEl.value);
  if (bloomValueEl) bloomValueEl.textContent = value.toFixed(2);
  if (bloom) {
    bloom.strength = value;
    bloom.enabled = value > 0;
  }
});

exposureEl?.addEventListener("input", () => {
  const value = Number(exposureEl.value);
  if (exposureValueEl) exposureValueEl.textContent = value.toFixed(2);
  renderer.toneMappingExposure = value;
});

outlineEl?.addEventListener("change", () => {
  if (!studio) return;
  outlineHull?.dispose?.();
  outlineHull = setOutlineHull(studio.vrm.scene, {
    ...(studio.syltoonConfig?.outline ?? {}),
    enabled: outlineEl.checked,
  });
});

skinGlossEl.addEventListener("change", () => {
  if (studio) setSkinGloss(studio.vrm.scene, skinGlossEl.checked, textureBaseUrl);
});

sidebarToggle.addEventListener("click", () => {
  sidebarEl.classList.toggle("collapsed");
  sidebarToggle.textContent = sidebarEl.classList.contains("collapsed") ? "⟩" : "⟨";
  requestAnimationFrame(() => frameUvCamera());
});

function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  frameUvCamera();
}
window.addEventListener("resize", resize);
resize();

async function setupAnimationUI(animationFiles) {
  selectEl.innerHTML = "";
  const none = document.createElement("option");
  none.value = "";
  none.textContent = "(T-pose / none)";
  selectEl.appendChild(none);

  const files = animationFiles ?? (await listAnimationFiles());
  if (!files.length) {
    const miss = document.createElement("option");
    miss.value = "";
    miss.textContent = "(no clips — add .vrma to animations/)";
    miss.disabled = true;
    selectEl.appendChild(miss);
  }
  for (const name of files) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name.replace(/\.vrma$/i, "");
    selectEl.appendChild(opt);
  }
  selectEl.disabled = false;
  playPauseBtn.disabled = false;

  const defaultIdle = files.find((f) => /^idle\.vrma$/i.test(f)) ?? files[0];
  if (defaultIdle) {
    selectEl.value = defaultIdle;
    playAnimation(defaultIdle).catch((e) => console.warn(e));
  }
}

function shaderOptions() {
  const specular = studio?.syltoonConfig?.specular;
  return {
    config: studio?.syltoonConfig,
    preset: shaderPresetEl?.value || "default",
    glitter: glitterEl?.checked === true,
    specMap: specular?.fromAlbedo ? "albedo" : undefined,
    specMapStrength: specular?.strength,
    specMapChannel: specular?.channel,
    specMapInvert: specular?.invert,
  };
}

function applyShader() {
  if (!studio) return;
  removeSylToon(studio.vrm.scene);
  if (syltoonEl && !syltoonEl.checked) return;
  applySylToon(studio.vrm.scene, shaderOptions());
}

function mountSylToonPanel(root) {
  if (!shaderPanelEl || !shaderControlsEl) return;
  shaderPanelEl.hidden = false;
  const controls = listSylToonControls(root);
  const keys = controls.map((control) => control.key);
  let target = null;
  const initial = readSylToonValues(root, keys);
  for (const control of controls) control.value = initial[control.key] ?? control.value;
  const panel = mountShaderPanel({
    container: shaderControlsEl,
    resetButton: shaderResetEl,
    controls,
    onChange: (key, value) => setSylToonValues(root, { [key]: value }, { target }),
    onReset: () => {
      setSylToonValues(root, initial, { target });
      panel?.syncAll(readSylToonValues(root, keys, { target }));
      if (shaderPresetEl) shaderPresetEl.value = "default";
    },
  });

  if (shaderTargetEl) {
    shaderTargetEl.textContent = "";
    const all = document.createElement("option");
    all.value = "";
    all.textContent = "All";
    shaderTargetEl.appendChild(all);
    for (const name of listSylToonMaterials(root)) {
      const option = document.createElement("option");
      option.value = name;
      option.textContent = name.replace(/\s*\(Instance\)\s*/i, "");
      shaderTargetEl.appendChild(option);
    }
    shaderTargetEl.addEventListener("change", () => {
      target = shaderTargetEl.value || null;
      panel?.syncAll(readSylToonValues(root, keys, { target }));
    });
  }

  const config = studio?.syltoonConfig;
  if (!shaderPresetEl || !config) return;
  const presets = listSylToonPresets(config);
  shaderPresetEl.textContent = "";
  for (const name of presets) {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    shaderPresetEl.appendChild(option);
  }
  shaderPresetEl.value = "default";
  shaderPresetEl.addEventListener("change", () => {
    applySylToonPreset(root, config, shaderPresetEl.value);
    panel?.syncAll(readSylToonValues(root, keys));
  });

  if (shaderExportEl) {
    shaderExportEl.addEventListener("click", async () => {
      const data = exportSylToonValues(root);
      if (!data) return;
      const text = JSON.stringify(data, null, 2);
      try {
        await navigator.clipboard.writeText(text);
        shaderExportEl.textContent = "Copied";
      } catch {
        const blob = new Blob([text], { type: "application/json" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = "syltoon.json";
        link.click();
        URL.revokeObjectURL(link.href);
        shaderExportEl.textContent = "Saved";
      }
      setTimeout(() => {
        shaderExportEl.textContent = "Copy JSON";
      }, 1200);
    });
  }
}

async function loadVrm() {
  const host = await loadHostConfig();
  textureBaseUrl = host.textureBaseUrl;
  studio = await createStudio({
    parent: scene,
    vrmUrl: host.vrmUrl,
    wardrobeUrl: host.wardrobeUrl,
    textureBaseUrl: host.textureBaseUrl,
    animationBaseUrl: host.animationBaseUrl,
    defaultOutfit: DEFAULT_OUTFIT,
    onProgress: setLoader,
  });

  const audit = studio.wardrobeCtl.audit();
  if (audit.missing.length) {
    console.warn("Wardrobe materials not found on model:", audit.missing);
  }

  applyShader();
  mountSylToonPanel(studio.vrm.scene);

  const outlineConfig = studio.syltoonConfig?.outline ?? {};
  outlineEl.checked = outlineConfig.enabled !== false;
  outlineHull = setOutlineHull(studio.vrm.scene, { ...outlineConfig, enabled: outlineEl.checked });
  abView = createAbView({ renderer, scene, camera, source: studio.vrm.scene });

  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
  studio.vrm.scene.traverse((obj) => {
    for (const mat of [].concat(obj.material ?? [])) {
      for (const value of Object.values(mat)) {
        if (!value?.isTexture) continue;
        value.anisotropy = maxAnisotropy;
        value.needsUpdate = true;
      }
    }
  });

  await setSkinGloss(studio.vrm.scene, skinGlossEl.checked, textureBaseUrl);

  await mountRetexture({
    imagesManifest: studio.imagesManifest,
    textureBaseUrl: host.textureBaseUrl,
    onUnwrap: showUnwrap,
  });

  await setupAnimationUI(host.animationFiles);

  if (studio.textureErrors.length) {
    console.warn("Texture load issues:", studio.textureErrors);
    setStatus(`Model OK. ${studio.textureErrors.length} texture(s) failed — see console.`);
  } else {
    setStatus("Ready.");
  }
  finishLoader();
}

async function playAnimation(fileName) {
  if (!studio) return;
  if (!fileName) {
    studio.stopAnimation();
    setStatus("T-pose (no animation).");
    return;
  }
  setStatus(`Loading ${fileName}…`);
  try {
    studio.setPaused(false);
    await studio.playAnimation(fileName, { loop: loopEl.checked });
    playPauseBtn.textContent = "Pause";
    setStatus(`Playing: ${fileName.replace(/\.vrma$/, "")}`);
  } catch (e) {
    setStatus(String(e.message || e), true);
  }
}

selectEl.addEventListener("change", () => {
  playAnimation(selectEl.value).catch((e) => {
    console.error(e);
    setStatus(String(e.message || e), true);
  });
});

playPauseBtn.addEventListener("click", () => {
  if (!studio?.action) return;
  studio.setPaused(!studio.paused);
  playPauseBtn.textContent = studio.paused ? "Play" : "Pause";
});

loopEl.addEventListener("change", () => {
  studio?.setLoop(loopEl.checked);
});

function animate() {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();
  controls.update();
  uvControls.update();
  studio?.update(delta);
  outlineHull?.sync(renderer);
  const abRendered = abView?.render();
  if (!abRendered) composer.render();
  uvRenderer.render(uvScene, uvCamera);
}
animate();

loadVrm().catch((e) => {
  console.error(e);
  const message = formatLoadError(e);
  failLoader(message);
  setStatus(`Failed to load VRM: ${message}`, true);
});