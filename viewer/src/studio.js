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
import { applyRetextureLayer, listRetextureLayerOptions } from "./retexture.js";
import { createHairOutlinePlugin, setHairOutline } from "./hairOutline.js";

export { createWardrobeController, setOutfit, normalizeMaterialBase } from "./setOutfit.js";
export { createTextureManager } from "./applyTextures.js";
export { applyRetextureLayer, listRetextureLayerOptions, resetRetextureLayer } from "./retexture.js";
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
 * @param {object} [options.imagesManifest]
 * @param {object} [options.swapsManifest]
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

  const imagesManifest =
    options.imagesManifest ??
    (await fetchJsonOptional(joinUrl(textureBaseUrl, "images-manifest.json"))) ??
    { layers: [], images: [] };
  const swapsManifest =
    options.swapsManifest ??
    (await fetchJsonOptional(joinUrl(textureBaseUrl, "swaps-manifest.json"))) ??
    { images: {} };

  if (options.defaultOutfit) wardrobeCtl.applyPreset(options.defaultOutfit);
  report("Textures", 0.86);
  const applied = await textures.applyAll(vrm.scene);
  report("Ready", 1);
  wardrobeCtl.apply(wardrobeCtl.getSelection());

  const mixer = new THREE.AnimationMixer(vrm.scene);
  let currentAction = null;
  let paused = false;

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
    imagesManifest,
    swapsManifest,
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
    applyOutfit(outfit) {
      if (typeof outfit === "string") return wardrobeCtl.applyPreset(outfit);
      return wardrobeCtl.apply(outfit);
    },
    listLayers() {
      return listRetextureLayerOptions(imagesManifest);
    },
    listSwaps(imageIndex) {
      return swapsManifest?.images?.[String(imageIndex)]?.options ?? [];
    },
    async applySwap(imageIndex, url, materialBase) {
      const layer = listRetextureLayerOptions(imagesManifest).find(
        (l) => l.imageIndex === Number(imageIndex)
      );
      const material = materialBase ?? layer?.material;
      if (!material) throw new Error(`No material for image ${imageIndex}`);
      await applyRetextureLayer(textures, vrm, material, Number(imageIndex), url, wardrobe);
    },
    async playAnimation(fileOrUrl, opts = {}) {
      if (currentAction) {
        currentAction.stop();
        currentAction = null;
      }
      if (!fileOrUrl) return null;
      const loop = opts.loop !== false;
      const animGltf = await loader.loadAsync(resolveAnimUrl(fileOrUrl));
      const vrmAnimation = animGltf.userData.vrmAnimations?.[0];
      if (!vrmAnimation) throw new Error(`No VRMA in ${fileOrUrl}`);
      const clip = createVRMAnimationClip(vrmAnimation, vrm);
      const action = mixer.clipAction(clip);
      action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce);
      action.clampWhenFinished = !loop;
      action.reset().fadeIn(0.2).play();
      action.paused = paused;
      currentAction = action;
      return action;
    },
    stopAnimation() {
      if (currentAction) currentAction.stop();
      currentAction = null;
    },
    setLoop(loop) {
      if (!currentAction) return;
      currentAction.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce);
      currentAction.clampWhenFinished = !loop;
    },
    update(delta) {
      if (!paused) mixer.update(delta);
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