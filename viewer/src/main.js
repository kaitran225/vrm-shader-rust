import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { mountRetexture } from "./mountRetexture.js";
import { createStudio, listAnimationFiles } from "./studio.js";
import { loadHostConfig } from "./host.js";
import { buildUvUnwrap } from "./uvUnwrap.js";
import { setSkinGloss } from "./skinGloss.js";
import { applySylToon } from "./syltoon/SylToonMaterial.js";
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

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("error", isError);
}

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;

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

const ambient = new THREE.AmbientLight(0xffffff, 0.55);
scene.add(ambient);
const key = new THREE.DirectionalLight(0xffffff, Math.PI * 0.85);
key.position.set(1.2, 2, 1.5);
scene.add(key);
const fill = new THREE.DirectionalLight(0xb8c8ff, Math.PI * 0.35);
fill.position.set(-2, 0.5, -1);
scene.add(fill);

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

  if (new URLSearchParams(location.search).get("shader") === "syltoon") {
    applySylToon(studio.vrm.scene);
  }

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
  renderer.render(scene, camera);
  uvRenderer.render(uvScene, uvCamera);
}
animate();

loadVrm().catch((e) => {
  console.error(e);
  const message = formatLoadError(e);
  failLoader(message);
  setStatus(`Failed to load VRM: ${message}`, true);
});