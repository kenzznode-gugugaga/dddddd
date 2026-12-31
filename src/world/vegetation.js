// Vegetation: instanced trees built per chunk (so off-screen chunks cost nothing),
// with per-instance seasonal colour, plus park blocks.
import * as THREE from 'three';
import { P, HALF } from './roads.js';
import { rectsOverlap, aabb } from '../core/utils.js';

let leafMat = null;
let trunkGeo = null;
let canopyGeo = null;

function ensureShared() {
  if (leafMat) return;
  leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1.0 });
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 1.0 });
  leafMat.userData.bark = barkMat;
  trunkGeo = new THREE.CylinderGeometry(0.16, 0.3, 2.6, 6);
  trunkGeo.translate(0, 1.3, 0);
  canopyGeo = new THREE.IcosahedronGeometry(1.8, 0);
  canopyGeo.translate(0, 3.6, 0);
  canopyGeo.scale(1, 1.25, 1);
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

// Builds a small group of two InstancedMeshes for a list of tree positions.
export function buildTreeInstances(positions, seasonColor) {
  ensureShared();
  const group = new THREE.Group();
  const n = positions.length;
  if (!n) return group;
  const trunk = new THREE.InstancedMesh(trunkGeo, leafMat.userData.bark, n);
  const canopy = new THREE.InstancedMesh(canopyGeo, leafMat, n);
  trunk.castShadow = true;
  canopy.castShadow = true;
  for (let i = 0; i < n; i++) {
    const p = positions[i];
    _q.setFromAxisAngle(_v.set(0, 1, 0), p.rot || 0);
    const sc = p.scale || 1;
    _m.compose(new THREE.Vector3(p.x, p.y, p.z), _q, _s.set(sc, sc * (0.85 + (p.vary || 0) * 0.4), sc));
    trunk.setMatrixAt(i, _m);
    canopy.setMatrixAt(i, _m);
    const t = 0.82 + (p.vary || 0) * 0.36;
    _c.set(seasonColor).multiplyScalar(t);
    canopy.setColorAt(i, _c);
  }
  trunk.instanceMatrix.needsUpdate = true;
  canopy.instanceMatrix.needsUpdate = true;
  if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
  group.add(trunk, canopy);
  group.userData.canopy = canopy;
  return group;
}

export function setTreeSeason(group, seasonColor) {
  const canopy = group.userData.canopy;
  if (!canopy) return;
  const n = canopy.count;
  for (let i = 0; i < n; i++) {
    canopy.getColorAt(i, _c);
    const t = _c.r / Math.max(0.001, _lastSeason.r || 1);
    _c.set(seasonColor).multiplyScalar(Math.min(1.6, Math.max(0.5, t)));
    canopy.setColorAt(i, _c);
  }
  if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
}

const _lastSeason = new THREE.Color(0x4a7a34);

// Sample tree positions inside a block, avoiding building colliders.
export function treePositionsForBlock(rng, district, blockI, blockJ, isPark, colliders) {
  const x0 = blockI * P + HALF, z0 = blockJ * P + HALF;
  const S = P - HALF * 2;
  const density = district.tree;
  const positions = [];
  const target = isPark ? Math.round(26 + density * 26) : Math.round(4 + density * 9);
  let attempts = 0;
  while (positions.length < target && attempts < target * 12) {
    attempts++;
    let x, z;
    if (isPark) {
      x = x0 + 3 + rng() * (S - 6);
      z = z0 + 3 + rng() * (S - 6);
    } else {
      // ring near the block edge, on the sidewalk
      const edge = Math.floor(rng() * 4);
      const t = 2 + rng() * (S - 4);
      if (edge === 0) { x = x0 + t; z = z0 + 2.5; }
      else if (edge === 1) { x = x0 + t; z = z0 + S - 2.5; }
      else if (edge === 2) { x = x0 + 2.5; z = z0 + t; }
      else { x = x0 + S - 2.5; z = z0 + t; }
    }
    const probe = aabb(x - 1.4, z - 1.4, x + 1.4, z + 1.4);
    let blocked = false;
    for (const c of colliders) {
      if (rectsOverlap(probe, c)) { blocked = true; break; }
    }
    if (blocked) continue;
    positions.push({ x, z, y: isPark ? 0.0 : 0.12, rot: rng() * 6.28, scale: 0.75 + rng() * 0.8, vary: rng() });
  }
  return positions;
}

export function parkGround(out, blockI, blockJ, district) {
  const x0 = blockI * P + HALF, z0 = blockJ * P + HALF;
  const S = P - HALF * 2;
  out.ground.groundQuad(x0 + S / 2, z0 + S / 2, S - 2, S - 2, 0.06, [0, 0, S / 10, S / 10], new THREE.Color(0x44603a));
  // winding path
  out.ground.groundQuad(x0 + S / 2, z0 + S / 2, 3, S - 4, 0.075, [0, 0, 1, S / 8], new THREE.Color(0x9a968c));
}

export function disposeVegetation() {
  if (leafMat) { leafMat.dispose(); leafMat.userData.bark.dispose(); }
  if (trunkGeo) trunkGeo.dispose();
  if (canopyGeo) canopyGeo.dispose();
  leafMat = null;
}
