// Cinematic camera: third-person orbit with collision, first-person head camera,
// smooth transitions, speed-FOV and impact shake.
//
// Convention: yaw/pitch describe the orbit offset direction from the focus point
// to the camera: offset = (sin yaw * cos pitch, sin pitch, cos yaw * cos pitch) * dist.
// The view direction (movement "forward") is therefore -(sin yaw, cos yaw).
import * as THREE from 'three';
import { clamp, damp } from '../core/utils.js';

export class CameraController {
  constructor(camera, game) {
    this.camera = camera;
    this.game = game;
    this.mode = 'third';
    this.yaw = 0;
    this.pitch = 0.34; // elevation of the orbit offset
    this.dist = 5.4;
    this.targetDist = 5.4;
    this.curPos = new THREE.Vector3();
    this.curLook = new THREE.Vector3();
    this.shake = 0;
    this.fovBase = 62;
    this.fov = 62;
    this.sensitivity = 0.0022;
    this.transition = 1;
    this.orbitHeight = 1.55;
    this._scratch = [];
    this._initialized = false;
    this._colDist = undefined;
  }

  setMode(m) {
    if (this.mode === m) return;
    this.mode = m;
    this.transition = 0;
    this._colDist = undefined;
  }

  addShake(amount) {
    const s = this.game.settings ? this.game.settings.get('cameraShake') : 1;
    this.shake = Math.min(1.4, this.shake + amount * s);
  }

  snapBehind(heading) {
    // Place the orbit so the camera sits behind the focus subject.
    this.yaw = heading + Math.PI;
    this.transition = 0;
    this._initialized = false;
    this._colDist = undefined;
  }

  update(dt, input) {
    const g = this.game;
    const focus = g.vehicle && g.vehicle.isDriving ? g.vehicle.pos : g.player ? g.player.pos : null;
    if (!focus) return;

    if (input && input.pointerLocked) {
      this.yaw -= input.mouseDX * this.sensitivity;
      this.pitch += input.mouseDY * this.sensitivity;
      this.pitch = clamp(this.pitch, -0.35, 1.25);
    }
    if (input && input.wheel) {
      this.targetDist = clamp(this.targetDist + input.wheel * 0.005, 2.4, 14);
      input.wheel = 0;
    }

    const look = new THREE.Vector3(focus.x, (focus.y || 0) + (this.mode === 'first' ? 1.62 : this.orbitHeight), focus.z);

    if (this.mode === 'first') {
      const dir = new THREE.Vector3(
        -Math.sin(this.yaw) * Math.cos(this.pitch * 0.6),
        Math.sin(this.pitch * 0.6) * -1 + 0.0,
        -Math.cos(this.yaw) * Math.cos(this.pitch * 0.6)
      );
      // First-person view looks along the horizontal forward with slight pitch influence.
      const lookDir = new THREE.Vector3(
        -Math.sin(this.yaw),
        Math.tan(-this.pitch * 0.55),
        -Math.cos(this.yaw)
      ).normalize();
      this.curLook.lerp(look, 1 - Math.exp(-24 * dt));
      this.camera.position.copy(this.curLook).addScaledVector(lookDir, 0.05);
      const ahead = this.curLook.clone().addScaledVector(lookDir, 10);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(ahead);
      this.fov = damp(this.fov, this.fovBase, 8, dt);
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
      this.transition = Math.min(1, this.transition + dt * 4);
      this._initialized = true;
      return;
    }

    this.dist = damp(this.dist, this.targetDist, 8, dt);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dir = new THREE.Vector3(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp);
    let desired = look.clone().addScaledVector(dir, this.dist);
    desired = this.resolveCollision(look, desired, dt);

    if (!this._initialized || this.transition < 0.15) {
      this.curPos.copy(desired);
      this.curLook.copy(look);
    } else {
      const posSmooth = this.transition < 1 ? 2.4 : 18;
      this.curPos.x = damp(this.curPos.x, desired.x, posSmooth, dt);
      this.curPos.y = damp(this.curPos.y, desired.y, posSmooth, dt);
      this.curPos.z = damp(this.curPos.z, desired.z, posSmooth, dt);
      this.curLook.x = damp(this.curLook.x, look.x, 22, dt);
      this.curLook.y = damp(this.curLook.y, look.y, 22, dt);
      this.curLook.z = damp(this.curLook.z, look.z, 22, dt);
    }
    const groundY = g.world ? g.world.groundHeight(this.curPos.x, this.curPos.z) : 0;
    if (this.curPos.y < groundY + 0.35) this.curPos.y = groundY + 0.35;

    this.camera.position.copy(this.curPos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.curLook);

    let targetFov = this.fovBase;
    if (g.vehicle && g.vehicle.isDriving) {
      const s = Math.abs(g.vehicle.speed) / (g.vehicle.spec.top || 40);
      targetFov = this.fovBase + s * 16;
    }
    this.fov = damp(this.fov, targetFov, 4, dt);
    if (this.shake > 0.001) {
      const s = this.shake;
      this.camera.position.x += (Math.random() - 0.5) * s * 0.3;
      this.camera.position.y += (Math.random() - 0.5) * s * 0.3;
      this.camera.rotation.z += (Math.random() - 0.5) * s * 0.018;
      this.shake = damp(this.shake, 0, 5.5, dt);
    }
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    this.transition = Math.min(1, this.transition + dt * 2.6);
    this._initialized = true;
  }

  resolveCollision(from, to, dt = 0.016) {
    const g = this.game;
    if (!g.colliders) return to;
    const dir = to.clone().sub(from);
    const len = dir.length();
    if (len < 0.01) return to;
    dir.divideScalar(len);
    const steps = clamp(Math.ceil(len / 0.3), 8, 28);
    let best = len;
    for (let i = 1; i <= steps; i++) {
      const d = (i / steps) * len;
      const px = from.x + dir.x * d, py = from.y + dir.y * d, pz = from.z + dir.z * d;
      // Don't collide with the ground plane itself.
      if (py < 0.3 && !g.interiorActive) { best = Math.max(0.5, d - 0.3); break; }
      const hits = g.colliders.queryCircle(px, pz, 0.45, this._scratch);
      let blocked = false;
      for (const c of hits) {
        if (c.y0 !== undefined && (py < c.y0 || py > c.y1)) continue;
        // Skip small props (streetlights, traffic lights, hydrants, ...):
        // they are everywhere along streets and would make the camera
        // strobe in/out as they pass through the orbit ray.
        if ((c.maxX - c.minX) < 1.1 && (c.maxZ - c.minZ) < 1.1) continue;
        blocked = true; break;
      }
      if (blocked) { best = Math.max(0.5, d - 0.4); break; }
    }
    if (g.interiorActive && g.interiors && g.interiors.worldColliders) {
      for (const c of g.interiors.worldColliders) {
        const py = from.y + dir.y * best;
        if (c.y0 !== undefined && (py < c.y0 || py > c.y1)) continue;
        const cx = clamp(from.x + dir.x * best, c.minX, c.maxX);
        const cz = clamp(from.z + dir.z * best, c.minZ, c.maxZ);
        if (Math.hypot(from.x + dir.x * best - cx, from.z + dir.z * best - cz) < 0.45) {
          best = Math.max(0.5, best * 0.8);
        }
      }
    }
    // Never let the camera collapse into the character, and ease the
    // distance back out slowly after an obstruction passes — pulling in
    // is instant (avoids clipping walls), pushing out is damped so the
    // camera doesn't strobe/vibrate as props cross the orbit ray.
    const minDist = Math.min(g.interiorActive ? 1.0 : 1.6, len);
    best = clamp(best, minDist, len);
    if (this._colDist === undefined || this._colDist > len) {
      this._colDist = best;
    } else if (best < this._colDist) {
      this._colDist = best;
    } else {
      this._colDist = damp(this._colDist, best, 2.4, dt);
    }
    return from.clone().addScaledVector(dir, this._colDist);
  }

  // Movement forward on the ground plane = from camera toward focus.
  forward() {
    return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }
  right() {
    const f = this.forward();
    return new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0));
  }

  orbitDir() {
    return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }
}
