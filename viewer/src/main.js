import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { SSAOPass } from "three/examples/jsm/postprocessing/SSAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { createStudio, listAnimationFiles } from "./studio.js";
import { mountDebugHandle } from "./debugHandle.js";
import { AsciiPass } from "./ascii/AsciiPass.js";
import { ColorGradePass } from "./post/ColorGradePass.js";
import { SharpenPass } from "./post/SharpenPass.js";
import { loadHostConfig } from "./host.js";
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
const asciiModeEl = document.getElementById("ascii-mode");
const asciiColorEl = document.getElementById("ascii-color");
const asciiEdgesEl = document.getElementById("ascii-edges");
const asciiInvertEl = document.getElementById("ascii-invert");
const asciiColumnsEl = document.getElementById("ascii-columns");
const asciiColumnsValueEl = document.getElementById("ascii-columns-value");
const asciiTallEl = document.getElementById("ascii-tall");
const gradeSaturationEl = document.getElementById("grade-saturation");
const gradeContrastEl = document.getElementById("grade-contrast");
const gradeSaturationValueEl = document.getElementById("grade-saturation-value");
const gradeContrastValueEl = document.getElementById("grade-contrast-value");
const sharpenEl = document.getElementById("sharpen");
const sharpenValueEl = document.getElementById("sharpen-value");
const shaderPanelEl = document.getElementById("shader-panel");
const shaderConfigToggle = document.getElementById("shader-config-toggle");
const shaderConfigClose = document.getElementById("shader-config-close");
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
let asciiPass = null;
let gradePass = null;
let sharpenPass = null;
const asciiState = { config: null, enabled: false };
let abView = null;
let shaderPanelListeners = null;
let shaderPanelMounted = false;

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("error", isError);
}

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false,
  alpha: false,
});
const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(pixelRatio);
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
let msaaSamples = 0;

function buildComposer(samples = msaaSamples) {
  msaaSamples = samples;
  asciiPass?.dispose();
  asciiPass = null;
  gradePass?.dispose();
  gradePass = null;
  sharpenPass?.dispose();
  sharpenPass = null;
  composer?.dispose();
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
    type: THREE.HalfFloatType,
    samples,
  });
  composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(pixelRatio);
  composer.addPass(new RenderPass(scene, camera));
  ssao = new SSAOPass(scene, camera, Math.max(1, size.x), Math.max(1, size.y));
  ssao.kernelRadius = 6;
  ssao.minDistance = 0.001;
  ssao.maxDistance = 0.06;
  ssao.enabled = contactEl?.checked === true;
  composer.addPass(ssao);
  bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.35, 1.15);
  bloom.strength = Number(bloomEl?.value ?? 0);
  bloom.enabled = bloom.strength > 0;
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  gradePass = new ColorGradePass({
    saturation: Number(gradeSaturationEl?.value ?? 1.12),
    contrast: Number(gradeContrastEl?.value ?? 1.04),
  });
  composer.addPass(gradePass);
  if (asciiState.config) {
    asciiPass = new AsciiPass(asciiState.config);
    asciiPass.setPixelRatio(pixelRatio);
    asciiPass.enabled = asciiState.enabled;
    if (asciiState.controls) {
      asciiPass.setCellSize(asciiState.controls.cellSize);
      asciiPass.setColor(asciiState.controls.color);
      asciiPass.setEdges(asciiState.controls.edges);
      asciiPass.setInvert(asciiState.controls.invert);
    }
    composer.addPass(asciiPass);
  }
  sharpenPass = new SharpenPass({ amount: Number(sharpenEl?.value ?? 0.25) });
  composer.addPass(sharpenPass);
}

function syncComposer(rebuild = false) {
  msaaSamples = Number(aaEl?.value ?? 0);
  const needed =
    asciiState.enabled || msaaSamples > 0 || contactEl?.checked || Number(bloomEl?.value ?? 0) > 0;
  if (!needed) {
    asciiPass?.dispose();
    asciiPass = null;
    composer?.dispose();
    composer = null;
    ssao = null;
    bloom = null;
    return;
  }
  if (rebuild || !composer) buildComposer(msaaSamples);
  composer?.setSize(canvas.clientWidth, canvas.clientHeight);
}

const grid = new THREE.GridHelper(4, 16, 0x333540, 0x25262c);
scene.add(grid);

/** @type {Awaited<ReturnType<typeof createStudio>> | null} */
let studio = null;
let textureBaseUrl = "/textures/";
const clock = new THREE.Clock();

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
  if (syltoonEl.checked && shaderPanelMounted && studio) mountSylToonPanel(studio.vrm.scene);
});

shaderConfigToggle?.addEventListener("click", () => {
  if (!shaderPanelEl || !studio) return;
  shaderPanelEl.hidden = !shaderPanelEl.hidden;
  if (!shaderPanelEl.hidden && !shaderPanelMounted) {
    mountSylToonPanel(studio.vrm.scene);
    shaderPanelMounted = true;
  }
});
shaderConfigClose?.addEventListener("click", () => {
  if (shaderPanelEl) shaderPanelEl.hidden = true;
});

glitterEl?.addEventListener("change", () => {
  applyShader();
  if (shaderPanelMounted && studio) mountSylToonPanel(studio.vrm.scene);
});

function applyQuality(level) {
  if (!aaEl || !bloomEl || !outlineEl) return;
  const preset = level === "fast"
    ? { aa: "0", bloom: "0", outline: false }
    : level === "quality"
      ? { aa: "2", bloom: "0.22", outline: true }
      : { aa: "0", bloom: "0.08", outline: false };
  aaEl.value = preset.aa;
  bloomEl.value = preset.bloom;
  outlineEl.checked = preset.outline;
  aaEl.dispatchEvent(new Event("change"));
  bloomEl.dispatchEvent(new Event("input"));
  outlineEl.dispatchEvent(new Event("change"));
}

qualityEl?.addEventListener("change", () => applyQuality(qualityEl.value));

gradeSaturationEl?.addEventListener("input", () => {
  gradeSaturationValueEl.textContent = Number(gradeSaturationEl.value).toFixed(2);
  gradePass?.setSaturation(gradeSaturationEl.value);
});
gradeContrastEl?.addEventListener("input", () => {
  gradeContrastValueEl.textContent = Number(gradeContrastEl.value).toFixed(2);
  gradePass?.setContrast(gradeContrastEl.value);
});
sharpenEl?.addEventListener("input", () => {
  sharpenValueEl.textContent = Number(sharpenEl.value).toFixed(2);
  sharpenPass?.setAmount(sharpenEl.value);
});

abEl?.addEventListener("change", () => {
  abView?.setEnabled(abEl.checked);
  outlineHull?.sync?.(renderer);
});

contactEl?.addEventListener("change", () => {
  if (ssao) ssao.enabled = contactEl.checked;
  syncComposer();
});

aaEl?.addEventListener("change", () => {
  syncComposer(true);
});

bloomEl?.addEventListener("input", () => {
  const value = Number(bloomEl.value);
  if (bloomValueEl) bloomValueEl.textContent = value.toFixed(2);
  if (bloom) {
    bloom.strength = value;
    bloom.enabled = value > 0;
  }
  syncComposer();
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

const sidebarTab = document.getElementById("sidebar-tab");

function setSidebarCollapsed(collapsed) {
  sidebarEl.classList.toggle("collapsed", collapsed);
  sidebarToggle.textContent = collapsed ? "›" : "‹";
  if (sidebarTab) sidebarTab.hidden = !collapsed;
}

sidebarToggle.addEventListener("click", () => {
  setSidebarCollapsed(!sidebarEl.classList.contains("collapsed"));
});

sidebarTab?.addEventListener("click", () => setSidebarCollapsed(false));

function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  composer?.setSize(w, h);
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
  shaderPanelListeners?.abort();
  shaderPanelListeners = new AbortController();
  const { signal } = shaderPanelListeners;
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
      if (shaderPresetEl) shaderPresetEl.value = studio?.syltoonConfig?.startPreset ?? "default";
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
    }, { signal });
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
  shaderPresetEl.value = config.startPreset ?? "default";
  shaderPresetEl.addEventListener("change", () => {
    applySylToonPreset(root, config, shaderPresetEl.value);
    panel?.syncAll(readSylToonValues(root, keys));
  }, { signal });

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
    }, { signal });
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
  const outlineConfig = studio.syltoonConfig?.outline ?? {};
  outlineEl.checked = false;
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

  await setupAnimationUI(host.animationFiles);

  mountDebugHandle({ studio });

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

async function setupAscii() {
  let config = null;
  try {
    const response = await fetch("/ascii.json");
    if (response.ok) config = await response.json();
  } catch {
    config = null;
  }
  if (!config) return;
  asciiState.config = config;
  asciiState.enabled = Boolean(config.enabled);

  asciiModeEl.checked = asciiState.enabled;
  asciiColorEl.checked = config.color !== false;
  asciiEdgesEl.checked = config.edges !== false;
  asciiInvertEl.checked = Boolean(config.invert);
  asciiColumnsEl.value = String(config.cellSize ?? 8);
  asciiColumnsValueEl.textContent = `${asciiColumnsEl.value} px`;

  const apply = () => {
    asciiState.controls = {
      cellSize: Number(asciiColumnsEl.value),
      color: asciiColorEl.checked,
      edges: asciiEdgesEl.checked,
      invert: asciiInvertEl.checked,
    };
    if (!asciiPass) return;
    asciiPass.setCellSize(asciiState.controls.cellSize);
    asciiPass.setColor(asciiState.controls.color);
    asciiPass.setEdges(asciiState.controls.edges);
    asciiPass.setInvert(asciiState.controls.invert);
  };

  asciiModeEl.addEventListener("change", () => {
    asciiState.enabled = asciiModeEl.checked;
    apply();
    syncComposer(true);
  });
  asciiColorEl.addEventListener("change", apply);
  asciiEdgesEl.addEventListener("change", apply);
  asciiInvertEl.addEventListener("change", apply);
  asciiColumnsEl.addEventListener("input", () => {
    asciiColumnsValueEl.textContent = `${asciiColumnsEl.value} px`;
    apply();
  });

  apply();
  if (asciiState.enabled) syncComposer(true);
}

function animate() {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();
  controls.update();
  studio?.update(delta);
  outlineHull?.sync(renderer);
  const abRendered = abView?.render();
  if (!abRendered) {
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }
}
setupAscii();

animate();

loadVrm().catch((e) => {
  console.error(e);
  const message = formatLoadError(e);
  failLoader(message);
  setStatus(`Failed to load VRM: ${message}`, true);
});
