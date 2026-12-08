import * as THREE from "three";

const HULL_NAME = /syloutline$/i;

const defaults = {
  enabled: true,
  widthPx: 1.4,
  color: [0.05, 0.04, 0.06],
  skipTransparent: true,
};

function makeMaterial(color, widthPx, resolution) {
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(color[0], color[1], color[2], THREE.SRGBColorSpace),
    side: THREE.BackSide,
    depthWrite: true,
    toneMapped: false,
  });
  material.name = "SylOutlineHull";
  material.userData.sylHull = { widthPx, resolution };

  material.onBeforeCompile = (shader) => {
    shader.uniforms.sylHullWidth = { value: widthPx };
    shader.uniforms.sylHullResolution = { value: resolution };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float sylHullWidth;\nuniform vec2 sylHullResolution;"
      )
      .replace(
        "#include <project_vertex>",
        `vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_BATCHING
          mvPosition = batchingMatrix * mvPosition;
        #endif
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        mvPosition = modelViewMatrix * mvPosition;
        #if defined( USE_ENVMAP ) || defined( USE_SKINNING )
          vec3 sylHullNormal = normalize( normalMatrix * objectNormal );
        #else
          vec3 sylHullNormal = normalize( normalMatrix * normal );
        #endif
        float sylHullScale = 2.0 * max( -mvPosition.z, 0.0 ) / max( sylHullResolution.y * projectionMatrix[1][1], 1.0e-4 );
        mvPosition.xyz += sylHullNormal * sylHullWidth * sylHullScale;
        gl_Position = projectionMatrix * mvPosition;`
      );
  };
  material.customProgramCacheKey = () => "sylOutlineHull";
  return material;
}

function shouldHull(mesh, options) {
  if (!mesh?.isMesh) return false;
  if (HULL_NAME.test(mesh.name ?? "")) return false;
  if (mesh.visible === false) return false;
  if (mesh.material?.visible === false) return false;
  if (options.skipTransparent) {
    const mat = mesh.material;
    if (mat?.transparent || (mat?.alphaTest ?? 0) > 0 || (mat?.opacity ?? 1) < 1) return false;
  }
  if (!mesh.geometry?.attributes?.normal) return false;
  return true;
}

/**
 * Runtime inverted-hull outline for a loaded VRM (no extra meshes in the file needed).
 * @param {import("three").Object3D} root
 * @param {{ enabled?: boolean, widthPx?: number, color?: number[], skipTransparent?: boolean }} [options]
 */
export function setOutlineHull(root, options = {}) {
  const opts = { ...defaults, ...options };
  const resolution = new THREE.Vector2(1, 1);
  const material = makeMaterial(opts.color ?? defaults.color, opts.widthPx ?? defaults.widthPx, resolution);
  const entries = [];

  const remove = () => {
    for (const entry of entries) entry.hull.removeFromParent();
    entries.length = 0;
    material.dispose();
  };

  remove();
  if (!opts.enabled) return { count: 0, sync() {}, dispose() {} };

  root.traverse((mesh) => {
    if (!shouldHull(mesh, opts)) return;
    const hull = mesh.clone();
    hull.name = `${mesh.name} (SylOutline)`;
    hull.material = material;
    hull.castShadow = false;
    hull.receiveShadow = false;
    hull.renderOrder = -1;
    hull.frustumCulled = mesh.frustumCulled;
    if (hull.isSkinnedMesh && mesh.skeleton) hull.bind(mesh.skeleton, mesh.bindMatrix);
    mesh.parent?.add(hull);
    entries.push({ hull, source: mesh });
  });

  return {
    count: entries.length,
    sync(renderer) {
      if (renderer) {
        renderer.getSize(resolution);
        resolution.multiplyScalar(renderer.getPixelRatio());
      }
      for (const entry of entries) {
        entry.hull.visible = entry.source.visible && entry.source.material?.visible !== false;
      }
    },
    setWidth(widthPx) {
      material.userData.sylHull.widthPx = widthPx;
      material.needsUpdate = true;
    },
    dispose: remove,
  };
}
