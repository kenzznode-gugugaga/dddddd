// Vehicle system: procedurally built vehicles with an arcade physics model
// (throttle, braking, speed-sensitive steering, grip, body roll, damage).
import * as THREE from 'three';
import { clamp, lerp, damp, angleLerp } from '../core/utils.js';

export const VEHICLE_SPECS = {
  sedan: { name: 'Sedan', top: 42, accel: 9.5, brake: 17, turn: 1.95, w: 1.86, d: 4.4, h: 1.42, mass: 1.0, seats: 4, kind: 'car' },
  sport: { name: 'Sport Coupe', top: 58, accel: 15, brake: 21, turn: 2.35, w: 1.9, d: 4.35, h: 1.18, mass: 0.9, seats: 2, kind: 'car' },
  taxi: { name: 'Taxi', top: 41, accel: 9, brake: 17, turn: 1.9, w: 1.88, d: 4.6, h: 1.45, mass: 1.05, seats: 4, kind: 'car' },
  suv: { name: 'SUV', top: 38, accel: 8.2, brake: 15, turn: 1.7, w: 2.0, d: 4.8, h: 1.9, mass: 1.35, seats: 5, kind: 'car' },
  van: { name: 'Van', top: 34, accel: 7.2, brake: 14, turn: 1.6, w: 2.02, d: 5.2, h: 2.2, mass: 1.5, seats: 6, kind: 'car' },
  truck: { name: 'Box Truck', top: 30, accel: 5.0, brake: 13, turn: 1.4, w: 2.5, d: 9.0, h: 3.2, mass: 2.6, seats: 2, kind: 'truck' },
  bus: { name: 'City Bus', top: 26, accel: 4.0, brake: 12, turn: 1.25, w: 2.5, d: 11.0, h: 3.2, mass: 3.2, seats: 24, kind: 'bus' },
  police: { name: 'Police Cruiser', top: 52, accel: 13, brake: 20, turn: 2.2, w: 1.92, d: 4.7, h: 1.45, mass: 1.1, seats: 4, kind: 'police' },
  motorbike: { name: 'Motorbike', top: 48, accel: 14, brake: 18, turn: 3.0, w: 0.62, d: 2.2, h: 1.25, mass: 0.35, seats: 1, kind: 'bike' },
};

const PAINT = [0xc0c4c8, 0x1c2126, 0x22354a, 0x6a2230, 0x3f5a3a, 0xc8a03a, 0xd8d8d8, 0x2f5f63, 0x7d8288, 0x4a3a5a];

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

export class Vehicle {
  constructor(game, specKey, x, z, heading = 0, opts = {}) {
    this.game = game;
    this.spec = VEHICLE_SPECS[specKey] || VEHICLE_SPECS.sedan;
    this.specKey = specKey;
    this.pos = new THREE.Vector3(x, 0, z);
    this.heading = heading;
    this.speed = 0;
    this.steer = 0;
    this.damage = 0;
    this.engineOn = false;
    this.driver = null;
    this.ai = null;
    this.color = opts.color ?? PAINT[(Math.random() * PAINT.length) | 0];
    this.group = new THREE.Group();
    this.wheels = [];
    this.body = new THREE.Group();
    this._build(opts);
    this.group.position.copy(this.pos);
    this.group.rotation.y = heading;
    game.scene.add(this.group);
    this.roll = 0; this.pitch = 0;
    this.wheelSpin = 0;
    this.crush = 0;
    this._smokeAcc = 0;
    this.headlights = null;
    this._scratch = [];
  }

  _build(opts) {
    const s = this.spec;
    const mats = this.game.materials;
    const paint = new THREE.MeshStandardMaterial({ color: this.color, roughness: 0.3, metalness: 0.6 });
    const glass = mats.vehicleGlass;
    const dark = new THREE.MeshStandardMaterial({ color: 0x14171b, roughness: 0.7 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.5, metalness: 0.3 });

    this.paintMat = paint;
    this.bodyMat = paint;

    if (s.kind === 'bike') { this._buildBike(paint, glass, dark); return; }

    const w = s.w, d = s.d, h = s.h;
    const bodyY = 0.35;
    // chassis
    this.body.add(box(w, h * 0.42, d, paint, 0, bodyY + h * 0.21, 0));
    // cabin
    const cabinLen = s.kind === 'truck' ? d * 0.3 : d * (s.kind === 'bus' ? 0.86 : 0.5);
    const cabinH = s.kind === 'bus' ? h * 0.5 : h * 0.5;
    const cabinZ = s.kind === 'bus' ? -d * 0.02 : -d * 0.02;
    this.body.add(box(w * 0.92, cabinH, cabinLen, paint, 0, bodyY + h * 0.42 + cabinH / 2, cabinZ));
    // glasshouse
    const gh = cabinH * 0.62;
    this.body.add(box(w * 0.86, gh, cabinLen * 0.94, glass, 0, bodyY + h * 0.42 + cabinH * 0.55, cabinZ));
    // bumpers
    this.body.add(box(w * 1.02, h * 0.2, 0.35, trim, 0, bodyY + 0.05, d / 2 + 0.05));
    this.body.add(box(w * 1.02, h * 0.2, 0.35, trim, 0, bodyY + 0.05, -d / 2 - 0.05));
    // grille
    this.body.add(box(w * 0.6, h * 0.16, 0.1, dark, 0, bodyY + h * 0.3, d / 2 + 0.02));
    // mirrors
    this.body.add(box(0.1, 0.12, 0.2, paint, w / 2 + 0.08, bodyY + h * 0.55, cabinZ + cabinLen * 0.3));
    this.body.add(box(0.1, 0.12, 0.2, paint, -w / 2 - 0.08, bodyY + h * 0.55, cabinZ + cabinLen * 0.3));

    if (s.kind === 'truck') {
      this.body.add(box(w * 0.98, h * 0.72, d * 0.62, new THREE.MeshStandardMaterial({ color: 0xd8d5cc, roughness: 0.7, metalness: 0.2 }), 0, bodyY + h * 0.5, -d * 0.16));
      this.body.add(box(w * 1.0, 0.14, d * 0.64, trim, 0, bodyY + h * 0.88, -d * 0.16));
    }
    if (s.kind === 'bus') {
      this.body.add(box(w * 0.99, gh * 0.5, d * 0.8, glass, 0, bodyY + h * 0.62, -d * 0.02));
      this.body.add(box(w * 0.4, 0.5, 0.06, dark, w / 2 + 0.02, bodyY + h * 0.4, d * 0.2));
    }
    if (s.kind === 'police') {
      this.body.add(box(w * 0.9, h * 0.3, d * 0.5, new THREE.MeshStandardMaterial({ color: 0xf0f0ee, roughness: 0.4 }), 0, bodyY + h * 0.2, 0));
      const bar = new THREE.Group();
      bar.add(box(0.5, 0.1, 0.24, new THREE.MeshStandardMaterial({ color: 0x222, emissive: 0xff2a2a, emissiveIntensity: 1 }), -0.28, 0, 0));
      bar.add(box(0.5, 0.1, 0.24, new THREE.MeshStandardMaterial({ color: 0x222, emissive: 0x2a6aff, emissiveIntensity: 1 }), 0.28, 0, 0));
      bar.position.set(0, bodyY + h * 0.42 + cabinH + 0.06, cabinZ);
      this.lightBar = bar;
      this.body.add(bar);
    }
    if (s.kind === 'car' && this.specKey === 'taxi') {
      this.body.add(box(0.5, 0.22, 0.3, new THREE.MeshStandardMaterial({ color: 0xf2c020, emissive: 0xf2c020, emissiveIntensity: 0.5 }), 0, bodyY + h * 0.42 + cabinH + 0.12, cabinZ));
    }

    // headlights / taillights (emissive)
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfff4d0, emissive: 0xfff0c0, emissiveIntensity: 0 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x881111, emissive: 0xff2020, emissiveIntensity: 0 });
    this.headMat = headMat; this.tailMat = tailMat;
    this.body.add(box(w * 0.28, h * 0.13, 0.06, headMat, -w * 0.3, bodyY + h * 0.34, d / 2 + 0.03));
    this.body.add(box(w * 0.28, h * 0.13, 0.06, headMat, w * 0.3, bodyY + h * 0.34, d / 2 + 0.03));
    this.body.add(box(w * 0.24, h * 0.11, 0.06, tailMat, -w * 0.3, bodyY + h * 0.36, -d / 2 - 0.03));
    this.body.add(box(w * 0.24, h * 0.11, 0.06, tailMat, w * 0.3, bodyY + h * 0.36, -d / 2 - 0.03));

    // wheels
    const wheelR = s.kind === 'truck' ? 0.5 : s.kind === 'bus' ? 0.5 : 0.34;
    const wx = w / 2 - 0.06, wz = d / 2 - (s.kind === 'bus' ? 1.6 : 1.0);
    const positions = [[-wx, wz], [wx, wz], [-wx, -wz], [wx, -wz]];
    for (let i = 0; i < 4; i++) {
      const wg = new THREE.Group();
      const tyre = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, 0.24, 12), mats.tyre);
      tyre.rotation.z = Math.PI / 2;
      tyre.castShadow = true;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.55, wheelR * 0.55, 0.26, 8), trim);
      hub.rotation.z = Math.PI / 2;
      wg.add(tyre, hub);
      wg.position.set(positions[i][0], wheelR, positions[i][1]);
      this.wheels.push({ group: wg, front: i < 2, r: wheelR });
      this.group.add(wg);
    }
    this.wheelRadius = wheelR;
    this.bodyY = bodyY;
    this.group.add(this.body);
  }

  _buildBike(paint, glass, dark) {
    const mats = this.game.materials;
    this.body.add(box(0.24, 0.3, 1.4, paint, 0, 0.85, 0.1));
    this.body.add(box(0.3, 0.22, 0.5, dark, 0, 0.72, -0.5));
    this.body.add(box(0.06, 0.5, 0.06, dark, 0, 1.1, 0.72));
    this.body.add(box(0.5, 0.08, 0.1, dark, 0, 1.36, 0.72));
    this.body.add(box(0.2, 0.24, 0.2, this.headMat = new THREE.MeshStandardMaterial({ color: 0xfff4d0, emissive: 0xfff0c0, emissiveIntensity: 0 }), 0, 1.1, 0.82));
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x881111, emissive: 0xff2020, emissiveIntensity: 0 });
    this.body.add(box(0.16, 0.1, 0.08, this.tailMat, 0, 0.9, -0.78));
    const wheelR = 0.34;
    for (const z of [0.78, -0.72]) {
      const wg = new THREE.Group();
      const tyre = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, 0.18, 12), mats.tyre);
      tyre.rotation.z = Math.PI / 2; tyre.castShadow = true;
      wg.add(tyre);
      wg.position.set(0, wheelR, z);
      this.wheels.push({ group: wg, front: z > 0, r: wheelR });
      this.group.add(wg);
    }
    this.wheelRadius = wheelR;
    this.bodyY = 0;
    this.group.add(this.body);
  }

  get isDriving() { return !!this.driver; }
  get kmh() { return Math.abs(this.speed) * 3.6; }
  get forward() { return new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading)); }

  driverSeatPos() {
    const f = this.forward;
    return new THREE.Vector3(this.pos.x + f.x * 0.1, this.pos.y + this.bodyY + 0.7, this.pos.z + f.z * 0.1);
  }

  exitPosition() {
    const r = new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading));
    const p = this.pos.clone().addScaledVector(r, this.spec.w / 2 + 0.9);
    p.y = this.game.world.groundHeight(p.x, p.z);
    return p;
  }

  setDriver(p) { this.driver = p; this.engineOn = true; }
  clearDriver() { this.driver = null; this.engineOn = false; }

  applyInput(dt, input) {
    const s = this.spec;
    let throttle = 0;
    if (input.down('KeyW') || input.down('ArrowUp')) throttle = 1;
    else if (input.down('KeyS') || input.down('ArrowDown')) throttle = -0.55;
    let steerIn = 0;
    if (input.down('KeyA') || input.down('ArrowLeft')) steerIn = 1;
    if (input.down('KeyD') || input.down('ArrowRight')) steerIn = -1;
    const braking = input.down('Space');

    this.steer = damp(this.steer, steerIn, 8, dt);
    this.step(dt, throttle, braking);
  }

  // Shared physics step used by player input and AI.
  step(dt, throttle, braking) {
    const s = this.spec;
    const top = s.top;
    if (this.engineOn || this.ai) {
      this.speed += throttle * s.accel * dt;
    }
    // drag + rolling resistance
    this.speed -= this.speed * 0.55 * dt;
    this.speed -= Math.sign(this.speed) * 0.6 * dt;
    if (braking) this.speed = damp(this.speed, 0, s.brake / 6, dt);
    this.speed = clamp(this.speed, -top * 0.4, top);

    const speedFactor = clamp(Math.abs(this.speed) / top, 0, 1);
    const turn = this.steer * s.turn * dt * (0.35 + speedFactor * 0.85) * Math.sign(this.speed || 1);
    this.heading += turn;

    const f = this.forward;
    this.pos.x += f.x * this.speed * dt;
    this.pos.z += f.z * this.speed * dt;

    // body roll / pitch visuals
    this.roll = damp(this.roll, -this.steer * speedFactor * 0.09, 8, dt);
    this.pitch = damp(this.pitch, -throttle * 0.03 + (braking ? 0.05 : 0), 6, dt);

    // wheels
    this.wheelSpin += (this.speed / Math.max(0.2, this.wheelRadius)) * dt;
    for (const w of this.wheels) {
      w.group.rotation.x = this.wheelSpin;
      if (w.front) w.group.rotation.y = this.steer * 0.45;
    }

    this.collide(dt);
  }

  collide(dt) {
    const g = this.game;
    const s = this.spec;
    const f = this.forward;
    const r = Math.max(0.5, s.w * 0.5);
    const samples = [1, 0, -1];
    let impact = 0;
    for (const t of samples) {
      const px = this.pos.x + f.x * t * s.d * 0.34;
      const pz = this.pos.z + f.z * t * s.d * 0.34;
      const hits = g.colliders.queryCircle(px, pz, r, this._scratch);
      for (const c of hits) {
        if (c.y0 !== undefined && (this.pos.y + 1.8 < c.y0 || this.pos.y > c.y1)) continue;
        const dx = px - clamp(px, c.minX, c.maxX);
        const dz = pz - clamp(pz, c.minZ, c.maxZ);
        const d2 = dx * dx + dz * dz;
        if (d2 < r * r) {
          const d = Math.sqrt(d2) || 0.001;
          const nx = dx / d, nz = dz / d;
          const depth = r - d;
          this.pos.x += nx * depth;
          this.pos.z += nz * depth;
          const vn = this.speed * (f.x * nx + f.z * nz);
          if (vn < 0) {
            impact = Math.max(impact, -vn);
            this.speed *= 0.55;
            // push away
            this.speed += (f.x * nx + f.z * nz) * vn * 0.4;
          }
        }
      }
    }
    if (impact > 3) {
      this.addDamage(impact * 1.6);
      g.camera.addShake(clamp(impact / 20, 0.1, 0.6));
      g.audio.play('crash');
      g.effects.spawnDebris(this.pos, Math.min(14, 3 + impact), 0x8a8d90);
    }
    return impact;
  }

  addDamage(amount) {
    this.damage = clamp(this.damage + amount, 0, 100);
    this.crush = clamp(this.damage / 100, 0, 1);
    // visual deformation: squash body, offset panels
    const c = this.crush;
    this.body.scale.set(1 + c * 0.08, 1 - c * 0.22, 1 - c * 0.12);
    this.body.position.x = (Math.random() - 0.5) * c * 0.12;
    this.body.rotation.z = (Math.random() - 0.5) * c * 0.06;
    if (this.damage > 55) {
      this._smokeAcc += 0.016;
      if (this._smokeAcc > 0.09) {
        this._smokeAcc = 0;
        this.game.effects.spawnSmoke(this.pos.x, this.pos.y + 1.0, this.pos.z);
      }
    }
  }

  update(dt, input) {
    if (this.driver) this.applyInput(dt, input);
    else if (this.ai) this.ai.drive(dt, this);

    this.group.position.copy(this.pos);
    this.group.rotation.y = this.heading;
    this.body.rotation.x = this.pitch;
    this.body.rotation.z = this.roll;

    // lights
    const night = this.game.time.nightFactor;
    if (this.headMat) this.headMat.emissiveIntensity = (this.engineOn ? 1.6 : 0) * (0.25 + night * 0.75);
    if (this.tailMat) this.tailMat.emissiveIntensity = this.engineOn ? 0.9 : 0;
    if (this.lightBar) {
      const t = performance.now() * 0.012;
      const a = Math.sin(t) > 0;
      this.lightBar.children[0].material.emissiveIntensity = a ? 2.4 : 0.2;
      this.lightBar.children[1].material.emissiveIntensity = a ? 0.2 : 2.4;
    }

    // engine audio
    if (this.engineOn && this.driver) {
      const rpm = clamp(Math.abs(this.speed) / this.spec.top, 0, 1);
      this.game.audio.engine(rpm, Math.abs(this.speed));
    }
  }

  dispose() {
    this.game.scene.remove(this.group);
    this.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.paintMat.dispose();
  }
}
