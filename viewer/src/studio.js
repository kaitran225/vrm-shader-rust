import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import {
  createVRMAnimationClip,
  VRMAnimationLoaderPlugin,
  VRMLookAtQuaternionProxy,
} from "@pixiv/three-vrm-animation";
import { createWardrobeController } from "./setOutfit.js";
import { createTextureManager } from "./applyTextures.js";
import { createHairOutlinePlugin, setHairOutline } from "./hairOutline.js";

export { createWardrobeController, setOutfit, normalizeMaterialBase } from "./setOutfit.js";
export { createTextureManager } from "./applyTextures.js";
export { setHairOutline, hairOutlineDefaults } from "./hairOutline.js";

function joinUrl(base, file) {
  return `${String(base).replace(/\/$/, "")}/${String(file).replace(/^\//, "")}`;
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} (${res.status})`);
  return res.json();
}

async function fetchJsonOptional(url) {
  try {
    return await fetchJson(url);
  } catch {
    return null;
  }
}

/**
 * @param {object} [options]
 * @param {object} [options.hairOutline] - overrides for hairOutlineDefaults
 */
export function createVrmLoader(options = {}) {
  const loader = new GLTFLoader();
  loader.crossOrigin = "anonymous";
  loader.register(
    (parser) =>
      new VRMLoaderPlugin(parser, {
        mtoonMaterialPlugin: createHairOutlinePlugin(parser, options.hairOutline),
      })
  );
  loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
  return loader;
}

/**
 * @param {object} options
 * @param {import('three').Object3D} options.parent
 * @param {string} options.vrmUrl
 * @param {object} [options.wardrobe]
 * @param {string} [options.wardrobeUrl]
 * @param {string} [options.textureBaseUrl]
 * @param {object} [options.manifest]
 * @param {object} [options.materialParams]
 * @param {string} [options.defaultOutfit]
 * @param {string} [options.animationBaseUrl]
 * @param {GLTFLoader} [options.loader]
 */
export async function createStudio(options) {
  const parent = options.parent;
  const vrmUrl = options.vrmUrl;
  if (!parent) throw new Error("createStudio: parent is required");
  if (!vrmUrl) throw new Error("createStudio: vrmUrl is required");

  const textureBaseUrl = options.textureBaseUrl ?? "/textures/";
  const animationBaseUrl = options.animationBaseUrl ?? "/animations/";
  const loader = options.loader ?? createVrmLoader();

  const report = options.onProgress ?? (() => {});
  report("Opening model", 0.04);
  const gltf = await loader.loadAsync(vrmUrl, (event) => {
    if (!event.total) {
      report("Opening model", 0.15);
      return;
    }
    report("Opening model", 0.05 + (event.loaded / event.total) * 0.55);
  });
  const vrm = gltf.userData.vrm;
  if (!vrm) throw new Error("createStudio: no VRM in file");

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
  parent.add(vrm.scene);

  report("Wardrobe", 0.66);
  const wardrobe =
    options.wardrobe ??
    (options.wardrobeUrl ? await fetchJson(options.wardrobeUrl) : null);
  if (!wardrobe?.slots) throw new Error("createStudio: wardrobe object or wardrobeUrl is required");

  const syltoonConfig =
    options.syltoon ?? (await fetchJsonOptional(options.syltoonUrl ?? "/syltoon.json"));

  const wardrobeCtl = createWardrobeController(vrm, wardrobe);
  const textures = createTextureManager({
    manifest: options.manifest ?? { materials: {} },
    materialParams: options.materialParams ?? null,
    baseUrl: textureBaseUrl,
  });

  report("Textures", 0.74);
  if (!options.manifest) {
    const man = await fetchJsonOptional(joinUrl(textureBaseUrl, "manifest.json"));
    if (man) textures.setManifest(man);
  }
  if (!options.materialParams) {
    const params = await fetchJsonOptional(joinUrl(textureBaseUrl, "material-params.json"));
    if (params) textures.setMaterialParams(params);
  }

  if (options.defaultOutfit) wardrobeCtl.applyPreset(options.defaultOutfit);
  report("Textures", 0.86);
  const applied = await textures.applyAll(vrm.scene);
  report("Ready", 1);
  wardrobeCtl.apply(wardrobeCtl.getSelection());

  const mixer = new THREE.AnimationMixer(vrm.scene);
  let currentAction = null;
  let retiring = null;
  let retireAt = 0;
  let paused = false;

  const hasBlink = Boolean(vrm.expressionManager?.getExpression?.("blink"));
  let autoBlink = options.autoBlink ?? true;
  let blinkPhase = "wait";
  let blinkTimer = 0;
  let blinkWait = 1.4 + Math.random() * 2.2;
  let blinkWeight = 0;
  const BLINK_CLOSE = 0.055;
  const BLINK_HOLD = 0.025;
  const BLINK_OPEN = 0.085;
  const BLINK_TOTAL = BLINK_CLOSE + BLINK_HOLD + BLINK_OPEN;

  function smoothstep(t) {
    const x = Math.max(0, Math.min(1, t));
    return x * x * (3 - 2 * x);
  }

  function nextBlinkWait() {
    return 2.2 + Math.random() * 3.3;
  }

  function applyBlinkWeight(weight) {
    if (!hasBlink || weight === blinkWeight) return;
    blinkWeight = weight;
    vrm.expressionManager.setValue("blink", weight);
  }

  function stepBlink(delta) {
    if (!hasBlink) return;
    if (!autoBlink && blinkPhase === "wait") {
      applyBlinkWeight(0);
      return;
    }
    const dt = Math.min(Math.max(delta, 0), 0.1);
    blinkTimer += dt;
    if (blinkPhase === "wait") {
      if (blinkTimer >= blinkWait) {
        blinkPhase = "blink";
        blinkTimer = 0;
      }
      return;
    }
    if (blinkTimer >= BLINK_TOTAL) {
      applyBlinkWeight(0);
      blinkPhase = "wait";
      blinkTimer = 0;
      blinkWait = Math.random() < 0.16 ? 0.13 : nextBlinkWait();
      return;
    }
    if (blinkTimer < BLINK_CLOSE) {
      applyBlinkWeight(smoothstep(blinkTimer / BLINK_CLOSE));
    } else if (blinkTimer < BLINK_CLOSE + BLINK_HOLD) {
      applyBlinkWeight(1);
    } else {
      applyBlinkWeight(1 - smoothstep((blinkTimer - BLINK_CLOSE - BLINK_HOLD) / BLINK_OPEN));
    }
  }

  function resolveAnimUrl(fileOrUrl) {
    if (/^(https?:|blob:|\/)/.test(fileOrUrl)) return fileOrUrl;
    return joinUrl(animationBaseUrl, encodeURIComponent(fileOrUrl));
  }

  return {
    vrm,
    loader,
    wardrobe,
    wardrobeCtl,
    syltoonConfig,
    textures,
    mixer,
    get action() {
      return currentAction;
    },
    get paused() {
      return paused;
    },
    setPaused(next) {
      paused = !!next;
      if (currentAction) currentAction.paused = paused;
    },
    get autoBlink() {
      return autoBlink;
    },
    setAutoBlink(next) {
      autoBlink = !!next;
      if (!autoBlink) {
        blinkPhase = "wait";
        blinkTimer = 0;
        applyBlinkWeight(0);
      } else {
        blinkWait = Math.min(blinkWait, 0.8);
      }
    },
    blink() {
      if (!hasBlink) return;
      blinkPhase = "blink";
      blinkTimer = 0;
    },
    applyOutfit(outfit) {
      if (typeof outfit === "string") return wardrobeCtl.applyPreset(outfit);
      return wardrobeCtl.apply(outfit);
    },
    async playAnimation(fileOrUrl, opts = {}) {
      const fade = Math.max(0, Number(opts.fade ?? 0.25));
      const previous = currentAction;
      if (previous) {
        if (fade > 0) {
          previous.fadeOut(fade);
          retiring = previous;
          retireAt = performance.now() + fade * 1000 + 50;
        } else {
          previous.stop();
        }
        currentAction = null;
      }
      if (!fileOrUrl) {
        retiring?.stop();
        retiring = null;
        return null;
      }
      const loop = opts.loop !== false;
      const animGltf = await loader.loadAsync(resolveAnimUrl(fileOrUrl));
      const vrmAnimation = animGltf.userData.vrmAnimations?.[0];
      if (!vrmAnimation) throw new Error(`No VRMA in ${fileOrUrl}`);
      const clip = createVRMAnimationClip(vrmAnimation, vrm);
      const action = mixer.clipAction(clip);
      action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce);
      action.clampWhenFinished = !loop;
      action.reset();
      if (fade > 0) action.fadeIn(fade);
      action.play();
      action.paused = paused;
      currentAction = action;
      return action;
    },
    stopAnimation() {
      if (currentAction) currentAction.stop();
      if (retiring) retiring.stop();
      currentAction = null;
      retiring = null;
    },
    setLoop(loop) {
      if (!currentAction) return;
      currentAction.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce);
      currentAction.clampWhenFinished = !loop;
    },
    setSpeed(scale) {
      mixer.timeScale = Math.max(0.1, Math.min(3, Number(scale) || 1));
    },
    seek(fraction) {
      if (!currentAction) return 0;
      const duration = currentAction.getClip().duration || 1;
      const t = Math.max(0, Math.min(1, Number(fraction) || 0));
      currentAction.time = t * duration;
      mixer.update(0);
      return currentAction.time;
    },
    progress() {
      if (!currentAction) return { time: 0, duration: 0, fraction: 0 };
      const duration = currentAction.getClip().duration || 0;
      return {
        time: currentAction.time,
        duration,
        fraction: duration ? currentAction.time / duration : 0,
      };
    },
    update(delta) {
      if (retiring && performance.now() >= retireAt) {
        retiring.stop();
        retiring = null;
      }
      if (!paused) {
        mixer.update(delta);
        stepBlink(delta);
      }
      vrm.update(delta);
    },
    dispose() {
      if (currentAction) currentAction.stop();
      currentAction = null;
      parent.remove(vrm.scene);
      if (typeof VRMUtils.deepDispose === "function") VRMUtils.deepDispose(vrm.scene);
    },
    textureErrors: applied.failed ?? [],
  };
}

export async function listAnimationFiles(indexUrl = "/animations/index.json") {
  const data = await fetchJsonOptional(`${indexUrl}${indexUrl.includes("?") ? "&" : "?"}v=${Date.now()}`);
  return Array.isArray(data?.files) ? data.files : [];
}