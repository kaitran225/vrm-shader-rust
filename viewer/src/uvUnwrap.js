import * as THREE from "three";
import { normalizeMaterialBase } from "./setOutfit.js";

function unwrapGeometry(geo, indexOverride) {
  const uv = geo.attributes?.uv;
  if (!uv) return null;
  const positions = new Float32Array(uv.count * 3);
  for (let v = 0; v < uv.count; v++) {
    positions[v * 3] = uv.getX(v);
    positions[v * 3 + 1] = uv.getY(v);
    positions[v * 3 + 2] = 0;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  if (indexOverride) g.setIndex(indexOverride);
  else if (geo.index) g.setIndex(geo.index.clone());
  return g;
}

function edgeWire(g) {
  const pos = g.getAttribute("position");
  const index = g.getIndex();
  if (!pos || !index) return null;
  const src = index.array;
  const seen = new Set();
  const out = [];
  const push = (a, b) => {
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = lo * pos.count + hi;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(pos.getX(a), pos.getY(a), 0.02, pos.getX(b), pos.getY(b), 0.02);
  };
  for (let i = 0; i + 2 < src.length; i += 3) {
    push(src[i], src[i + 1]);
    push(src[i + 1], src[i + 2]);
    push(src[i + 2], src[i]);
  }
  if (!out.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  return new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({ color: 0xffffff })
  );
}

function uvSheet() {
  const group = new THREE.Group();
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x8e8e8e, side: THREE.DoubleSide })
  );
  plane.position.set(0.5, 0.5, -0.01);
  group.add(plane);

  const divs = 24;
  const pts = [];
  for (let i = 0; i <= divs; i++) {
    const t = i / divs;
    pts.push(t, 0, 0, t, 1, 0);
    pts.push(0, t, 0, 1, t, 0);
  }
  const grid = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)),
    new THREE.LineBasicMaterial({ color: 0xb5b5b5 })
  );
  grid.position.z = 0;
  group.add(grid);
  return group;
}

function includeBounds(bounds, g) {
  const pos = g.getAttribute("position");
  const index = g.getIndex();
  if (!pos || !index) return;
  const src = index.array;
  for (let i = 0; i < src.length; i++) {
    const x = pos.getX(src[i]);
    const y = pos.getY(src[i]);
    if (x < bounds.minX) bounds.minX = x;
    if (y < bounds.minY) bounds.minY = y;
    if (x > bounds.maxX) bounds.maxX = x;
    if (y > bounds.maxY) bounds.maxY = y;
  }
}

export function buildUvUnwrap(root, materialBase) {
  const want = normalizeMaterialBase(materialBase);
  const group = uvSheet();
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

  root.traverse((obj) => {
    if (!obj.isMesh && !obj.isSkinnedMesh) return;
    const geo = obj.geometry;
    if (!geo?.attributes?.uv) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach((mat, i) => {
      if (!mat || /outline/i.test(mat.name)) return;
      if (normalizeMaterialBase(mat.name) !== want) return;
      let indexOverride = null;
      if (Array.isArray(obj.material) && geo.index && geo.groups?.length) {
        const groupInfo = geo.groups.find((gr) => gr.materialIndex === i);
        if (!groupInfo) return;
        const src = geo.index.array;
        indexOverride = Array.from(src.slice(groupInfo.start, groupInfo.start + groupInfo.count));
      }
      const g = unwrapGeometry(geo, indexOverride);
      if (!g) return;
      includeBounds(bounds, g);
      const wire = edgeWire(g);
      g.dispose();
      if (!wire) return;
      group.add(wire);
    });
  });

  if (Number.isFinite(bounds.minX)) group.userData.bounds = bounds;
  return group;
}