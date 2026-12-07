const WEB = {
  vrmUrl: "/model/Sylvia.vrm",
  wardrobeUrl: `/wardrobe.json?v=${Date.now()}`,
  textureBaseUrl: "/textures/",
  animationBaseUrl: "/animations/",
  animationFiles: null,
};

export function isTauri() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function loadHostConfig() {
  if (!isTauri()) return WEB;
  const { invoke } = await import("@tauri-apps/api/core");
  const layout = await invoke("studio_layout");
  const base = "http://sylvia.localhost";
  return {
    vrmUrl: `${base}/model/${layout.modelFile}`,
    wardrobeUrl: `${base}/wardrobe.json`,
    textureBaseUrl: `${base}/textures/`,
    animationBaseUrl: `${base}/animations/`,
    animationFiles: layout.animationFiles,
  };
}