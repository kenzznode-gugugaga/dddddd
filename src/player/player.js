// Player controller: walking / sprinting / jumping, capsule-vs-AABB collision,
// health & stamina, vehicle entry/exit and contextual interaction.
import * as THREE from 'three';
import { CharacterRig } from './character.js';
import { clamp, lerp, damp, angleLerp, circleVsAABB } from '../core/utils.js';

const WALK = 3.3, SPRINT = 6.6, ACCEL = 14, GRAV = 22, JUMP = 7.4;

export class Player {
  constructor(game) {
    this.game = game;
    this.rig = new CharacterRig(game.materials, {});
    game.scene.add(this.rig.group);

    this.pos = new THREE.Vector3(1152, 0.12, 1152);
    this.vel = new THREE.Vector3();
    this.vy = 0;
    this.grounded = true;
    this.radius = 0.42;
    this.heading = 0;
    this.health = 100;
    this.maxHealth = 100;
    this.stamina = 100;
    this.armor = 0;
    this.dead = false;
    this.inVehicle = null;
    this.inInterior = false;
    this.sprinting = false;
    this.crouching = false;
    this._stepAcc = 0;
    this._scratch = [];
    this.lastDamage = 0;
    this.ragdoll = 0;
  }

  setPosition(x, y, z) {
    this.pos.set(x, y, z);
    this.vy = 0;
    this.rig.group.position.copy(this.pos);
  }

  teleport(x, z) {
    const y = this.game.world.groundHeight(x, z);
    this.setPosition(x, y, z);
    this.vel.set(0, 0, 0);
  }

  get speed() { return Math.hypot(this.vel.x, this.vel.z); }

  update(dt, input) {
    const g = this.game;
    if (this.dead) { this.rig.update(dt, 0); return; }

    if (this.inVehicle) {
      this.rig.group.position.copy(this.inVehicle.driverSeatPos());
      this.rig.group.visible = false;
      this.rig.update(dt, 0, {});
      return;
    }
    this.rig.group.visible = g.camera.mode === 'third';

    // ----- movement input -----
    const cam = g.camera;
    const fwd = cam.forward();
    const right = cam.right();
    let mx = 0, mz = 0;
    if (input.down('KeyW') || input.down('ArrowUp')) { mx += fwd.x; mz += fwd.z; }
    if (input.down('KeyS') || input.down('ArrowDown')) { mx -= fwd.x; mz -= fwd.z; }
    if (input.down('KeyD') || input.down('ArrowRight')) { mx += right.x; mz += right.z; }
    if (input.down('KeyA') || input.down('ArrowLeft')) { mx -= right.x; mz -= right.z; }
    const len = Math.hypot(mx, mz);
    if (len > 0) { mx /= len; mz /= len; }

    this.sprinting = (input.down('ShiftLeft') || input.down('ShiftRight')) && len > 0 && this.stamina > 1;
    const targetSpeed = len > 0 ? (this.sprinting ? SPRINT : WALK) : 0;

    const accel = this.grounded ? ACCEL : ACCEL * 0.35;
    this.vel.x = damp(this.vel.x, mx * targetSpeed, accel / targetSpeed * 2.2, dt);
    this.vel.z = damp(this.vel.z, mz * targetSpeed, accel / targetSpeed * 2.2, dt);
    if (len === 0 && this.grounded) {
      this.vel.x = damp(this.vel.x, 0, 12, dt);
      this.vel.z = damp(this.vel.z, 0, 12, dt);
    }

    // stamina
    if (this.sprinting && this.speed > 1) this.stamina = Math.max(0, this.stamina - 14 * dt);
    else this.stamina = Math.min(100, this.stamina + 9 * dt);

    // ----- vertical -----
    const floor = g.world.groundHeight(this.pos.x, this.pos.z);
    if (input.justPressed('Space') && this.grounded) {
      this.vy = JUMP; this.grounded = false;
      g.audio.play('jump');
    }
    this.vy -= GRAV * dt;
    this.pos.y += this.vy * dt;
    if (this.pos.y <= floor) {
      if (!this.grounded && this.vy < -9) { g.audio.play('land'); g.camera.addShake(0.18); }
      this.pos.y = floor;
      this.vy = 0;
      this.grounded = true;
    } else if (this.pos.y > floor + 0.05) {
      this.grounded = false;
    }

    // ----- horizontal integrate + collide -----
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.resolveCollisions();

    // keep inside the world
    const lim = 4000;
    this.pos.x = clamp(this.pos.x, -lim, lim);
    this.pos.z = clamp(this.pos.z, -lim, lim);

    // ----- rig -----
    const sp = this.speed;
    if (sp > 0.2) this.heading = angleLerp(this.heading, Math.atan2(this.vel.x, this.vel.z), 1 - Math.exp(-12 * dt));
    this.rig.group.position.copy(this.pos);
    this.rig.group.rotation.y = this.heading;
    this.rig.setPose(this.inInterior && this.game.interiorSit ? 'sit' : 'idle');
    this.rig.update(dt, sp, { lean: clamp(this.speed / SPRINT, 0, 1) * 0.12 });

    // footsteps
    if (this.grounded && sp > 0.6) {
      this._stepAcc += dt * sp;
      const stride = this.sprinting ? 2.4 : 1.9;
      if (this._stepAcc > stride) {
        this._stepAcc = 0;
        g.audio.footstep(this.pos, this.sprinting);
      }
    }

    // regen
    this.health = Math.min(this.maxHealth, this.health + 1.1 * dt);
    this.lastDamage += dt;
  }

  resolveCollisions() {
    const g = this.game;
    const list = g.colliders.queryCircle(this.pos.x, this.pos.z, this.radius + 0.6, this._scratch);
    if (g.interiorActive && g.interiors.worldColliders) {
      for (const c of g.interiors.worldColliders) list.push(c);
    }
    for (let iter = 0; iter < 3; iter++) {
      let any = false;
      for (const c of list) {
        if (c.y0 !== undefined && (this.pos.y + 1.6 < c.y0 || this.pos.y > c.y1)) continue;
        const hit = circleVsAABB(this.pos.x, this.pos.z, this.radius, c);
        if (hit) {
          this.pos.x += hit.nx * hit.depth;
          this.pos.z += hit.nz * hit.depth;
          any = true;
        }
      }
      if (!any) break;
    }
  }

  damage(amount, source = 'generic') {
    if (this.dead) return;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, amount * 0.7);
      this.armor -= absorbed;
      amount -= absorbed;
    }
    this.health -= amount;
    this.lastDamage = 0;
    this.game.camera.addShake(0.4);
    this.game.audio.play('hurt');
    if (this.health <= 0) {
      this.health = 0;
      this.dead = true;
      this.game.onPlayerDeath(source);
    }
  }

  heal(amount) { this.health = Math.min(this.maxHealth, this.health + amount); }

  enterVehicle(vehicle) {
    this.inVehicle = vehicle;
    vehicle.setDriver(this);
    this.game.vehicle = vehicle;
    this.game.ui.notify(`Driving ${vehicle.spec.name}`, 'good');
  }

  exitVehicle() {
    const v = this.inVehicle;
    if (!v) return;
    const p = v.exitPosition();
    this.inVehicle = null;
    v.clearDriver();
    this.game.vehicle = null;
    this.setPosition(p.x, p.y, p.z);
    this.vel.set(0, 0, 0);
  }

  // Nearest contextual interaction, or null.
  getInteraction() {
    const g = this.game;
    if (this.inVehicle) {
      return { key: 'F', label: 'Exit vehicle', action: () => this.exitVehicle() };
    }
    if (g.interiorActive && g.interiors.active) {
      const list = g.interiors.active.interactables;
      let best = null, bd = 2.6 * 2.6;
      for (const it of list) {
        const wx = it.x ?? it.wx, wz = it.z ?? it.wz;
        const dx = wx - this.pos.x, dz = wz - this.pos.z;
        const d = dx * dx + dz * dz;
        if (d < bd) { bd = d; best = it; }
      }
      if (best) {
        if (best.type === 'exit') return { key: 'E', label: best.label, action: () => g.interiors.exit() };
        if (best.type === 'bed') return { key: 'E', label: best.label, action: () => g.restAtBed() };
        if (best.type === 'shop') return { key: 'E', label: best.label, action: () => g.openShop() };
      }
      return { key: 'E', label: 'Exit', action: () => g.interiors.exit() };
    }
    const door = g.world.doorsNear(this.pos.x, this.pos.z, 2.6);
    if (door) {
      return { key: 'E', label: `Enter ${door.type}`, action: () => g.enterBuilding(door) };
    }
    const veh = g.traffic.nearestVehicle(this.pos.x, this.pos.z, 3.6);
    if (veh) {
      return { key: 'F', label: `Drive ${veh.spec.name}`, action: () => this.enterVehicle(veh) };
    }
    return null;
  }
}
