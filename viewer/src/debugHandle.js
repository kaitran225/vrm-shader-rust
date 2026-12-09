import { setMaterialBasesVisible } from "./setOutfit.js";

const baseOf = (name = "") =>
  name.replace(/\s*\(Instance\)\s*$/i, "").replace(/\s*\(Outline\)\s*$/i, "");

/**
 * Dev-only control surface (`window.sylvia`) used by the MCP server.
 * Never mounted in a production build.
 */
export function mountDebugHandle({ studio }) {
  if (!import.meta.env.DEV) return;

  const materials = () => {
    const found = [];
    studio.vrm.scene.traverse((object) => {
      for (const material of [].concat(object.material ?? [])) {
        if (!material?.name || /\(Outline\)$/i.test(material.name)) continue;
        if (found.some((entry) => entry.name === material.name)) continue;
        found.push({
          name: material.name,
          material: baseOf(material.name),
          visible: material.visible !== false,
        });
      }
    });
    return found;
  };

  window.sylvia = {
    studio,
    ready: true,
    materials,
    setVisible(names, visible) {
      const wanted = [].concat(names ?? []);
      setMaterialBasesVisible(studio.vrm.scene, wanted, visible);
      return materials()
        .filter((entry) => wanted.includes(entry.material) || wanted.includes(entry.name))
        .map((entry) => entry.material);
    },
    play(clip) {
      return studio.playAnimation(clip, { loop: true });
    },
    pause(paused) {
      studio.setPaused(Boolean(paused));
      return Boolean(paused);
    },
    animations() {
      return [...document.querySelectorAll("#animation-select option")]
        .map((option) => option.value)
        .filter(Boolean);
    },
    status() {
      const list = materials();
      return {
        ready: true,
        paused: studio.paused,
        clip:
          document.getElementById("animation-select")?.value ||
          studio.action?.getClip?.().name ||
          null,
        materials: list.length,
        hidden: list.filter((entry) => !entry.visible).length,
        outfit: studio.wardrobeCtl.getSelection(),
      };
    },
  };
}
