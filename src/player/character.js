// Procedural humanoid rig shared by the player and NPCs.
// Jointed boxes driven by a code-based animation system (walk / run / idle / sit),
// with customizable skin, hair, clothing and accessories.
import * as THREE from 'three';
import { clamp, lerp } from '../core/utils.js';

function part(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

export const HAIR_STYLES = ['Buzz', 'Short', 'Side Part', 'Long', 'Bun', 'Mohawk'];
export const SHIRTS = ['White', 'Black', 'Navy', 'Olive', 'Burgundy', 'Grey', 'Sand', 'Teal'];
export const PANTS = ['Charcoal', 'Navy', 'Black', 'Khaki', 'Denim', 'Brown'];
export const SKIN_TONES = ['Porcelain', 'Fair', 'Tan', 'Olive', 'Brown', 'Dark'];

export const COLOR_SWATCH = {
  skin: [0xf2c9a4, 0xe0ac82, 0xc98b5e, 0xa86b45, 0x7d4f31, 0x54351f],
  hair: [0x1d1a17, 0x3a2a1c, 0x6b4a2c, 0xa8763a, 0xc8c2b8, 0x8a8f96, 0x4a3a5a],
  shirt: [0xeceae4, 0x1c1f24, 0x22354a, 0x4a5240, 0x6a2230, 0x7d8288, 0xc8b89a, 0x2f5f63],
  pants: [0x2b2e33, 0x22303f, 0x17191d, 0x6b6152, 0x3a4d6a, 0x4a3a2c],
  shoes: [0x1a1a1a, 0x4a3222, 0x6a6a6a, 0x8a2a22],
};

export class CharacterRig {
  constructor(mats, opts = {}) {
    this.mats = mats;
    this.skinMat = mats.skin.clone();
    this.clothMat = mats.cloth.clone();
    this.pantsMat = mats.cloth.clone();
    this.hairMat = mats.hair.clone();
    this.shoeMat = mats.cloth.clone();

    this.group = new THREE.Group();
    this.inner = new THREE.Group();       // used for crouch/lean offsets
    this.group.add(this.inner);

    const skin = this.skinMat, shirt = this.clothMat, pants = this.pantsMat;

    // pelvis / torso
    this.pelvis = new THREE.Group(); this.pelvis.position.y = 0.98; this.inner.add(this.pelvis);
    this.pelvis.add(part(0.34, 0.2, 0.22, pants, 0, 0, 0));

    this.torso = new THREE.Group(); this.torso.position.y = 0.1; this.pelvis.add(this.torso);
    this.torso.add(part(0.4, 0.52, 0.24, shirt, 0, 0.34, 0));
    this.torso.add(part(0.42, 0.1, 0.26, pants, 0, 0.06, 0));

    // head
    this.neck = new THREE.Group(); this.neck.position.y = 0.62; this.torso.add(this.neck);
    this.neck.add(part(0.1, 0.1, 0.1, skin, 0, 0.03, 0));
    this.head = new THREE.Group(); this.head.position.y = 0.12; this.neck.add(this.head);
    this.headMesh = part(0.24, 0.26, 0.24, skin, 0, 0.14, 0);
    this.head.add(this.headMesh);
    // eyes
    this.head.add(part(0.035, 0.045, 0.02, new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.4 }), -0.06, 0.16, 0.125));
    this.head.add(part(0.035, 0.045, 0.02, new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.4 }), 0.06, 0.16, 0.125));
    // nose
    this.head.add(part(0.03, 0.06, 0.03, skin, 0, 0.11, 0.13));
    this.hair = new THREE.Group(); this.head.add(this.hair);

    // arms
    const mkArm = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(0.245 * side, 0.56, 0);
      this.torso.add(shoulder);
      shoulder.add(part(0.11, 0.32, 0.12, shirt, 0, -0.15, 0));
      const elbow = new THREE.Group(); elbow.position.y = -0.31; shoulder.add(elbow);
      elbow.add(part(0.09, 0.3, 0.1, skin, 0, -0.14, 0));
      elbow.add(part(0.09, 0.07, 0.1, shirt, 0, -0.02, 0));
      return { shoulder, elbow };
    };
    this.armL = mkArm(-1); this.armR = mkArm(1);

    // legs
    const mkLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(0.11 * side, -0.06, 0);
      this.pelvis.add(hip);
      hip.add(part(0.14, 0.44, 0.16, pants, 0, -0.22, 0));
      const knee = new THREE.Group(); knee.position.y = -0.45; hip.add(knee);
      knee.add(part(0.12, 0.42, 0.14, pants, 0, -0.21, 0));
      knee.add(part(0.13, 0.09, 0.24, this.shoeMat, 0, -0.44, 0.04));
      return { hip, knee };
    };
    this.legL = mkLeg(-1); this.legR = mkLeg(1);

    this.phase = 0;
    this.speed01 = 0;
    this.pose = 'idle';
    this.breathe = Math.random() * 6.28;
    this._applyCustomization(opts.custom || {});

    // Shadow flags
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  }

  _applyCustomization(c) {
    if (c.skin !== undefined) this.skinMat.color.set(COLOR_SWATCH.skin[c.skin] ?? 0xe0ac82);
    if (c.hairColor !== undefined) this.hairMat.color.set(COLOR_SWATCH.hair[c.hairColor] ?? 0x3a2a1c);
    if (c.shirt !== undefined) this.clothMat.color.set(COLOR_SWATCH.shirt[c.shirt] ?? 0x22354a);
    if (c.pants !== undefined) this.pantsMat.color.set(COLOR_SWATCH.pants[c.pants] ?? 0x2b2e33);
    if (c.shoes !== undefined) this.shoeMat.color.set(COLOR_SWATCH.shoes[c.shoes] ?? 0x1a1a1a);
    this.setHairStyle(c.hairStyle || 0);
    this.setAccessory(c.accessory || 'none');
  }

  customize(c) { this._applyCustomization(c); }

  setHairStyle(i) {
    while (this.hair.children.length) {
      const ch = this.hair.children.pop();
      ch.geometry.dispose();
      this.hair.remove(ch);
    }
    const m = this.hairMat;
    switch (i % 6) {
      case 0: // buzz
        this.hair.add(part(0.25, 0.07, 0.25, m, 0, 0.28, -0.01)); break;
      case 1: // short
        this.hair.add(part(0.26, 0.1, 0.26, m, 0, 0.29, -0.01));
        this.hair.add(part(0.26, 0.12, 0.08, m, 0, 0.22, -0.12)); break;
      case 2: // side part
        this.hair.add(part(0.27, 0.11, 0.27, m, 0.02, 0.29, -0.01));
        this.hair.add(part(0.2, 0.1, 0.1, m, -0.1, 0.25, 0.06)); break;
      case 3: // long
        this.hair.add(part(0.27, 0.12, 0.27, m, 0, 0.29, -0.01));
        this.hair.add(part(0.28, 0.4, 0.09, m, 0, 0.1, -0.12));
        this.hair.add(part(0.09, 0.3, 0.2, m, -0.13, 0.12, -0.03));
        this.hair.add(part(0.09, 0.3, 0.2, m, 0.13, 0.12, -0.03)); break;
      case 4: // bun
        this.hair.add(part(0.26, 0.1, 0.26, m, 0, 0.29, -0.01));
        this.hair.add(part(0.12, 0.12, 0.12, m, 0, 0.33, -0.14)); break;
      default: // mohawk
        this.hair.add(part(0.08, 0.16, 0.3, m, 0, 0.34, -0.02)); break;
    }
  }

  setAccessory(a) {
    if (this._acc) { this.head.remove(this._acc); this._acc = null; }
    if (a === 'glasses') {
      const g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.3, metalness: 0.4 });
      g.add(part(0.07, 0.05, 0.02, mat, -0.06, 0.16, 0.13));
      g.add(part(0.07, 0.05, 0.02, mat, 0.06, 0.16, 0.13));
      g.add(part(0.05, 0.015, 0.015, mat, 0, 0.17, 0.13));
      this.head.add(g); this._acc = g;
    } else if (a === 'cap') {
      const g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: 0x22354a, roughness: 0.85 });
      g.add(part(0.27, 0.08, 0.27, mat, 0, 0.3, -0.01));
      g.add(part(0.26, 0.03, 0.14, mat, 0, 0.27, 0.18));
      this.head.add(g); this._acc = g;
    } else if (a === 'beanie') {
      const g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: 0x6a2230, roughness: 0.95 });
      g.add(part(0.27, 0.14, 0.27, mat, 0, 0.3, -0.01));
      this.head.add(g); this._acc = g;
    }
  }

  setPose(p) { this.pose = p; }

  // moveSpeed in m/s; dt seconds
  update(dt, moveSpeed = 0, opts = {}) {
    const target = clamp(moveSpeed / 6.2, 0, 1);
    this.speed01 = lerp(this.speed01, target, 1 - Math.exp(-9 * dt));
    const rate = 7.4 * this.speed01 + 0.6;
    this.phase += dt * rate * (this.speed01 > 0.02 ? 1 : 0.15);
    this.breathe += dt * 1.7;

    const s = Math.sin(this.phase), c = Math.cos(this.phase);
    const amp = 0.35 + this.speed01 * 0.55;

    if (this.pose === 'sit') {
      this.legL.hip.rotation.x = -1.5; this.legR.hip.rotation.x = -1.5;
      this.legL.knee.rotation.x = 1.4; this.legR.knee.rotation.x = 1.4;
      this.torso.rotation.x = 0.08;
      this.armL.shoulder.rotation.x = -0.5; this.armR.shoulder.rotation.x = -0.5;
      this.pelvis.position.y = 0.62;
      return;
    }

    this.pelvis.position.y = 0.98 + Math.abs(c) * 0.05 * this.speed01;
    this.legL.hip.rotation.x = s * amp;
    this.legR.hip.rotation.x = -s * amp;
    this.legL.knee.rotation.x = Math.max(0, -c) * amp * 1.25;
    this.legR.knee.rotation.x = Math.max(0, c) * amp * 1.25;
    this.armL.shoulder.rotation.x = -s * amp * 0.85;
    this.armR.shoulder.rotation.x = s * amp * 0.85;
    this.armL.elbow.rotation.x = -0.25 - Math.max(0, s) * 0.35;
    this.armR.elbow.rotation.x = -0.25 - Math.max(0, -s) * 0.35;
    this.torso.rotation.x = 0.06 * this.speed01;
    this.torso.rotation.y = s * 0.09 * this.speed01;
    this.neck.rotation.x = -0.04 * this.speed01 + Math.sin(this.breathe) * 0.012;
    this.inner.position.y = 0;

    if (opts.lean) this.inner.rotation.x = opts.lean;
    if (opts.crouch) {
      this.pelvis.position.y = 0.78;
      this.legL.hip.rotation.x = -0.5; this.legR.hip.rotation.x = -0.5;
      this.legL.knee.rotation.x = 0.9; this.legR.knee.rotation.x = 0.9;
    }
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.isMesh) o.geometry.dispose();
    });
    this.skinMat.dispose(); this.clothMat.dispose(); this.pantsMat.dispose();
    this.hairMat.dispose(); this.shoeMat.dispose();
  }
}
