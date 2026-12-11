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
    setControl(id, value) {
      const el = document.getElementById(id);
      if (!el) return null;
      if (el.type === "checkbox") el.checked = Boolean(value);
      else el.value = String(value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return el.type === "checkbox" ? el.checked : el.value;
    },
    ascii(patch = {}) {
      const map = {
        enabled: "ascii-mode",
        cell: "ascii-columns",
        color: "ascii-color",
        edges: "ascii-edges",
        autoLevels: "ascii-auto-levels",
        edge: "ascii-edge",
        exposure: "ascii-exposure",
        ramp: "ascii-ramp",
        invert: "ascii-invert",
        tall: "ascii-tall",
        dither: "ascii-dither",
        crt: "ascii-crt",
        vignette: "ascii-vignette",
      };
      for (const [key, id] of Object.entries(map)) {
        if (patch[key] != null) this.setControl(id, patch[key]);
      }
      return {
        enabled: document.getElementById("ascii-mode")?.checked,
        cell: Number(document.getElementById("ascii-columns")?.value),
        color: document.getElementById("ascii-color")?.checked,
        edges: document.getElementById("ascii-edges")?.checked,
        autoLevels: document.getElementById("ascii-auto-levels")?.checked,
        edge: Number(document.getElementById("ascii-edge")?.value),
        exposure: Number(document.getElementById("ascii-exposure")?.value),
        ramp: Number(document.getElementById("ascii-ramp")?.value),
        invert: document.getElementById("ascii-invert")?.checked,
        tall: document.getElementById("ascii-tall")?.checked,
        dither: document.getElementById("ascii-dither")?.checked,
        crt: document.getElementById("ascii-crt")?.checked,
        vignette: document.getElementById("ascii-vignette")?.checked,
      };
    },
    look(name) {
      const el = document.getElementById("grade-look");
      if (name) this.setControl("grade-look", name);
      return el?.value ?? null;
    },
    camera(name) {
      const el = document.getElementById("camera-preset");
      if (name) this.setControl("camera-preset", name);
      return el?.value ?? null;
    },
    output(mode) {
      const modes = { off: null, ascii: "ascii-mode", halftone: "halftone-mode", palette: "palette-mode", glyph: "glyph-mode" };
      if (mode in modes) {
        for (const id of ["ascii-mode", "halftone-mode", "palette-mode", "glyph-mode"]) {
          this.setControl(id, modes[mode] === id);
        }
      }
      return {
        ascii: document.getElementById("ascii-mode")?.checked,
        halftone: document.getElementById("halftone-mode")?.checked,
        palette: document.getElementById("palette-mode")?.checked,
        glyph: document.getElementById("glyph-mode")?.checked,
      };
    },
    expression(name, weight, opts) {
      if (name == null) {
        return {
          expressions: studio.listExpressions().map((n) => ({ name: n, weight: studio.getExpression(n) })),
        };
      }
      const duration = opts?.durationMs ?? opts?.duration ?? null;
      const ok = duration != null
        ? studio.triggerExpression(name, weight ?? 1, { duration })
        : studio.setExpression(name, weight ?? 1);
      const canonical = studio.listExpressions().includes(name) ? name : null;
      const sel = document.getElementById("expression-name");
      if (canonical && sel) sel.value = canonical;
      const slider = document.getElementById("expression-weight");
      if (slider && weight != null) {
        slider.value = String(Math.max(0, Math.min(1, Number(weight) || 0)));
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return { ok, name, weight: studio.getExpression(name) };
    },
    releaseExpression(name) {
      const ok = studio.releaseExpression(name);
      return { ok, name, weight: studio.getExpression(name) };
    },
    companion(on) {
      if (on != null) {
        document.querySelector(`[data-tab="${on ? "companion" : "stage"}"]`)?.click();
      }
      const frame = document.getElementById("companion-frame");
      const rect = frame && !frame.hidden ? frame.getBoundingClientRect() : null;
      return {
        view: document.querySelector(".tab-btn.is-active")?.dataset.tab ?? null,
        frameVisible: Boolean(frame && !frame.hidden),
        frame: rect ? { x: rect.x, y: rect.y, w: rect.width, h: rect.height } : null,
      };
    },
    speak(text) {
      if (text != null) {
        const ta = document.getElementById("speech-text");
        if (ta) ta.value = String(text);
        document.getElementById("speech-speak")?.click();
      }
      return {
        speaking: studio.speaking,
        mouth: studio.mouthWeights,
        caption: document.getElementById("companion-caption")?.textContent ?? "",
      };
    },
    stopSpeaking() {
      document.getElementById("speech-stop")?.click();
      return { speaking: studio.speaking, mouth: studio.mouthWeights };
    },
    wuwa(on) {
      const el = document.getElementById("wuwa-mode");
      if (el && on != null) this.setControl("wuwa-mode", Boolean(on));
      return { enabled: el?.checked };
    },
    light(patch = {}) {
      if (patch.rig != null) this.setControl("light-rig", patch.rig);
      for (const [key, id] of Object.entries({
        key: "light-key",
        fill: "light-fill",
        rim: "light-rim",
        warmth: "light-warmth",
      })) {
        if (patch[key] != null) this.setControl(id, patch[key]);
      }
      if (patch.target != null) this.setControl("light-target", patch.target);
      if (patch.azimuth != null) this.setControl("light-azimuth", patch.azimuth);
      if (patch.elevation != null) this.setControl("light-elevation", patch.elevation);
      const read = (id) => document.getElementById(id);
      return {
        rig: read("light-rig")?.value,
        target: read("light-target")?.value,
        azimuth: Number(read("light-azimuth")?.value),
        elevation: Number(read("light-elevation")?.value),
        key: Number(read("light-key")?.value),
        fill: Number(read("light-fill")?.value),
        rim: Number(read("light-rim")?.value),
        warmth: Number(read("light-warmth")?.value),
      };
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
