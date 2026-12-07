import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import {
  createVRMAnimationClip,
  VRMAnimationLoaderPlugin,
  VRMLookAtQuaternionProxy,
} from "@pixiv/three-vrm-animation";
import { createWardrobeController } from "./setOutfit.js";
import { createTextureManager } from "./applyTextures.js";
import textureManifest from "@textures/manifest.json";
import { mountRetexture } from "./mountRetexture.js";
import { formatLoadError } from "./loadError.js";

const VRM_URL = "/model/Sylvia.vrm";
const DEFAULT_OUTFIT = "separates_002";

const canvas = document.getElementById("canvas");
const selectEl = document.getElementById("animation-select");
const playPauseBtn = document.getElementById("play-pause");
const loopEl = document.getElementById("loop");
const statusEl = document.getElementById("status");
const showGridEl = document.getElementById("show-grid");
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

const loader = new GLTFLoader();
loader.crossOrigin = "anonymous";
loader.register((parser) => new VRMLoaderPlugin(parser));
loader.register((parser) => new VRMAnimationLoaderPlugin(parser));

let vrm = null;
/** @type {ReturnType<typeof createWardrobeController> | null} */
let wardrobeCtl = null;
const textureMgr = createTextureManager({
  manifest: textureManifest,
  baseUrl: "/textures/",
});
let mixer = null;
let currentAction = null;
const clock = new THREE.Clock();
let paused = false;

showGridEl.addEventListener("change", () => {
  grid.visible = showGridEl.checked;
});

sidebarToggle.addEventListener("click", () => {
  sidebarEl.classList.toggle("collapsed");
  sidebarToggle.textContent = sidebarEl.classList.contains("collapsed") ? "⟩" : "⟨";
});

function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
window.addEventListener("resize", resize);
resize();

async function fetchAnimationList() {
  const res = await fetch(`/animations/index.json?v=${Date.now()}`);
  if (res.ok) {
    const data = await res.json();
    if (Array.isArray(data.files) && data.files.length) return data.files;
  }
  return [];
}

async function setupAnimationUI() {
  selectEl.innerHTML = "";
  const none = document.createElement("option");
  none.value = "";
  none.textContent = "(T-pose / none)";
  selectEl.appendChild(none);

  const files = await fetchAnimationList();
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

async function probeAsset(url) {
  try {
    const res = await fetch(url, { method: "HEAD" });
    return res.ok;
  } catch {
    return false;
  }
}

async function fetchImagesManifest() {
  const res = await fetch(`/textures/images-manifest.json?v=${Date.now()}`);
  if (!res.ok) {
    throw new Error("Missing images-manifest.json — run: npm run textures");
  }
  return await res.json();
}

async function loadVrm() {
  const vrmOk = await probeAsset(VRM_URL);
  if (!vrmOk) {
    throw new Error(
      `Cannot reach ${VRM_URL}. Start the viewer with: cd viewer → npm run dev (do not open index.html directly).`
    );
  }

  let gltf;
  try {
    gltf = await loader.loadAsync(VRM_URL);
  } catch (err) {
    throw new Error(`VRM parse/load failed: ${formatLoadError(err)}`);
  }

  vrm = gltf.userData.vrm;
  if (!vrm) throw new Error("No VRM in file");

  VRMUtils.removeUnnecessaryVertices(vrm.scene);
  VRMUtils.removeUnnecessaryJoints(vrm.scene);
  vrm.scene.traverse((obj) => {
    obj.frustumCulled = false;
  });

  if (vrm.lookAt) {
    const proxy = new VRMLookAtQuaternionProxy(vrm.lookAt);
    proxy.name = "lookAtQuaternionProxy";
    vrm.scene.add(proxy);
  }

  scene.add(vrm.scene);
  mixer = new THREE.AnimationMixer(vrm.scene);

  const wardrobeRes = await fetch(`/wardrobe.json?v=${Date.now()}`);
  if (!wardrobeRes.ok) {
    throw new Error("Cannot load /wardrobe.json — use: cd viewer → npm run dev");
  }
  const wardrobe = await wardrobeRes.json();

  wardrobeCtl = createWardrobeController(vrm, wardrobe);
  const audit = wardrobeCtl.audit();
  if (audit.missing.length) {
    console.warn("Wardrobe materials not found on model:", audit.missing);
  }

  async function refreshTextures() {
    try {
      const v = Date.now();
      const man = await fetch(`/textures/manifest.json?v=${v}`);
      if (man.ok) textureMgr.setManifest(await man.json());
      const par = await fetch(`/textures/material-params.json?v=${v}`);
      if (par.ok) textureMgr.setMaterialParams(await par.json());
    } catch (e) {
      console.warn("Could not reload texture manifest/params:", e);
    }
    const { failed } = await textureMgr.applyAll(vrm.scene);
    if (failed?.length) {
      console.warn("Texture load issues:", failed);
      return failed;
    }
    return [];
  }

  wardrobeCtl.applyPreset(DEFAULT_OUTFIT);

  try {
    const par = await fetch(`/textures/material-params.json?v=${Date.now()}`);
    if (par.ok) textureMgr.setMaterialParams(await par.json());
  } catch (e) {
    console.warn("material-params.json not loaded:", e);
  }

  const imagesManifest = await fetchImagesManifest();
  await mountRetexture({
    vrm,
    textureMgr,
    imagesManifest,
    wardrobe,
    setStatus,
  });

  await setupAnimationUI();

  const texErrors = await refreshTextures();
  wardrobeCtl.apply(wardrobeCtl.getSelection());
  if (texErrors.length) {
    setStatus(
      `Model OK. ${texErrors.length} texture(s) failed — see console; try Reload manifest.`
    );
  } else {
    setStatus("Ready.");
  }
}

async function playAnimation(fileName) {
  if (!vrm || !mixer) return;
  if (currentAction) {
    currentAction.stop();
    currentAction = null;
  }
  if (!fileName) {
    setStatus("T-pose (no animation).");
    return;
  }

  setStatus(`Loading ${fileName}…`);
  const url = `/animations/${encodeURIComponent(fileName)}`;
  const gltf = await loader.loadAsync(url);
  const vrmAnimation = gltf.userData.vrmAnimations?.[0];
  if (!vrmAnimation) {
    setStatus(`No VRMA data in ${fileName}`, true);
    return;
  }

  const clip = createVRMAnimationClip(vrmAnimation, vrm);
  const action = mixer.clipAction(clip);
  action.setLoop(loopEl.checked ? THREE.LoopRepeat : THREE.LoopOnce);
  action.clampWhenFinished = !loopEl.checked;
  action.reset().fadeIn(0.2).play();
  currentAction = action;
  paused = false;
  playPauseBtn.textContent = "Pause";
  setStatus(`Playing: ${fileName.replace(/\.vrma$/, "")}`);
}

selectEl.addEventListener("change", () => {
  playAnimation(selectEl.value).catch((e) => {
    console.error(e);
    setStatus(String(e.message || e), true);
  });
});

playPauseBtn.addEventListener("click", () => {
  if (!currentAction) return;
  paused = !paused;
  currentAction.paused = paused;
  playPauseBtn.textContent = paused ? "Play" : "Pause";
});

loopEl.addEventListener("change", () => {
  if (currentAction) {
    currentAction.setLoop(loopEl.checked ? THREE.LoopRepeat : THREE.LoopOnce);
    currentAction.clampWhenFinished = !loopEl.checked;
  }
});

function animate() {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();
  controls.update();
  if (mixer && !paused) mixer.update(delta);
  if (vrm) vrm.update(delta);
  renderer.render(scene, camera);
}
animate();

loadVrm().catch((e) => {
  console.error(e);
  setStatus(`Failed to load VRM: ${formatLoadError(e)}`, true);
});