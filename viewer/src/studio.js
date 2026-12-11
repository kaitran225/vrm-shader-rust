import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMExpression, VRMExpressionMorphTargetBind, VRMUtils } from "@pixiv/three-vrm";
import {
  createVRMAnimationClip,
  VRMAnimationLoaderPlugin,
  VRMLookAtQuaternionProxy,
} from "@pixiv/three-vrm-animation";
import { createWardrobeController } from "./setOutfit.js";
import { createTextureManager } from "./applyTextures.js";
import { createHairOutlinePlugin, setHairOutline } from "./hairOutline.js";
import { buildSpeechTimeline, speechSegmentAtChar, speechVisemeAt, VISEME_NAMES } from "./speech.js";
import { CUSTOM_EXPRESSIONS, TALK_EXPRESSION, customExpressionKey } from "./expressions.js";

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

  const mouthNames = VISEME_NAMES.filter((name) => vrm.expressionManager?.getExpression?.(name));
  const mouthWeights = Object.fromEntries(VISEME_NAMES.map((name) => [name, 0]));
  let speechTimeline = null;
  let speechElapsed = 0;

  function stepSpeech(delta) {
    const dt = Math.min(Math.max(delta, 0), 0.1);
    let active = null;
    if (speechTimeline) {
      speechElapsed += dt;
      if (speechElapsed >= speechTimeline.duration) speechTimeline = null;
      else active = speechVisemeAt(speechTimeline, speechElapsed);
    }
    if (!mouthNames.length) return;
    const k = 1 - Math.exp(-dt * 16);
    for (const name of mouthNames) {
      const target = name === active ? 1 : 0;
      const prev = mouthWeights[name];
      let next = prev + (target - prev) * k;
      if (Math.abs(next - target) < 0.002) next = target;
      if (next !== prev) {
        mouthWeights[name] = next;
        vrm.expressionManager.setValue(name, next);
      }
    }
  }

  const morphMeshes = [];
  vrm.scene.traverse((obj) => {
    if (obj.isMesh && obj.morphTargetDictionary && obj.morphTargetInfluences) {
      morphMeshes.push({ mesh: obj, dict: obj.morphTargetDictionary });
    }
  });
  const customHeld = new Map();
  const customWeights = new Map();
  const customTimers = new Map();
  let talkWeight = 0;

  function registerCustomExpression(name, recipe) {
    const expression = new VRMExpression(name);
    for (const { mesh, dict } of morphMeshes) {
      for (const [morph, weight] of Object.entries(recipe)) {
        const index = dict[morph];
        if (index == null) continue;
        expression.addBind(new VRMExpressionMorphTargetBind({ primitives: [mesh], index, weight }));
      }
    }
    vrm.expressionManager.registerExpression(expression);
  }

  for (const [name, recipe] of Object.entries(CUSTOM_EXPRESSIONS)) {
    registerCustomExpression(name, recipe);
  }
  registerCustomExpression("_talkBase", TALK_EXPRESSION);

  function clearCustomTimer(key) {
    const timer = customTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      customTimers.delete(key);
    }
  }

  function setCustomExpression(name, weight = 1) {
    const key = customExpressionKey(name);
    if (!key) return null;
    const w = Math.max(0, Math.min(1, Number(weight)));
    if (Number.isNaN(w)) return null;
    clearCustomTimer(key);
    customHeld.set(key, w);
    return key;
  }

  function releaseCustomExpression(name) {
    const key = customExpressionKey(name);
    if (!key) return false;
    clearCustomTimer(key);
    customHeld.delete(key);
    return true;
  }

  function stepCustomExpressions(delta) {
    const dt = Math.min(Math.max(delta, 0), 0.1);
    const k = 1 - Math.exp(-dt * 10);
    const names = new Set([...customWeights.keys(), ...customHeld.keys()]);
    for (const name of names) {
      const target = customHeld.get(name) ?? 0;
      const prev = customWeights.get(name) ?? 0;
      let next = prev + (target - prev) * k;
      if (Math.abs(next - target) < 0.002) next = target;
      if (next !== prev) vrm.expressionManager.setValue(name, next);
      if (next === 0) customWeights.delete(name);
      else customWeights.set(name, next);
    }
    const talkTarget = speechTimeline && customHeld.size === 0 ? 1 : 0;
    const prevTalk = talkWeight;
    talkWeight += (talkTarget - talkWeight) * k;
    if (Math.abs(talkWeight - talkTarget) < 0.002) talkWeight = talkTarget;
    if (talkWeight !== prevTalk) vrm.expressionManager.setValue("_talkBase", talkWeight);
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
    get speaking() {
      return Boolean(speechTimeline);
    },
    get mouthWeights() {
      return { ...mouthWeights };
    },
    speak(text, opts = {}) {
      if (!mouthNames.length) return 0;
      const timeline = buildSpeechTimeline(String(text ?? ""), opts);
      if (!timeline.duration) return 0;
      speechTimeline = timeline;
      speechElapsed = 0;
      return timeline.duration;
    },
    stopSpeaking() {
      speechTimeline = null;
    },
    syncSpeech(charIndex) {
      if (!speechTimeline) return false;
      const seg = speechSegmentAtChar(speechTimeline, charIndex);
      if (!seg) return false;
      speechElapsed = seg.start + Math.min(0.03, (seg.end - seg.start) * 0.25);
      return true;
    },
    listExpressions() {
      return Object.keys(CUSTOM_EXPRESSIONS);
    },
    getExpression(name) {
      const key = customExpressionKey(name);
      if (!key) return null;
      return customWeights.get(key) ?? 0;
    },
    setExpression(name, weight = 1) {
      return Boolean(setCustomExpression(name, weight));
    },
    releaseExpression(name) {
      return releaseCustomExpression(name);
    },
    triggerExpression(name, weight = 1, opts = {}) {
      const key = setCustomExpression(name, weight);
      if (!key) return false;
      const duration = Math.max(0, Number(typeof opts === "number" ? opts : opts?.duration ?? opts?.durationMs ?? 1500) || 0);
      if (duration > 0) {
        customTimers.set(key, setTimeout(() => releaseCustomExpression(key), duration));
      }
      return true;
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
      stepSpeech(delta);
      stepCustomExpressions(delta);
      vrm.update(delta);
    },
    dispose() {
      speechTimeline = null;
      for (const timer of customTimers.values()) clearTimeout(timer);
      customTimers.clear();
      customHeld.clear();
      customWeights.clear();
      for (const name of mouthNames) {
        mouthWeights[name] = 0;
        vrm.expressionManager.setValue(name, 0);
      }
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