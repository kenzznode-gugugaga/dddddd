// Static collision world: axis-aligned boxes stored in a spatial hash.
import { SpatialHash, aabb } from '../core/utils.js';

export class Colliders {
  constructor(cell = 32) {
    this.hash = new SpatialHash(cell);
    this.all = [];
    this._scratch = [];
  }

  add(minX, minZ, maxX, maxZ, tag = 'solid') {
    const b = aabb(minX, minZ, maxX, maxZ, { tag });
    this.hash.insert(b);
    this.all.push(b);
    return b;
  }

  remove(b) {
    this.hash.remove(b);
    const i = this.all.indexOf(b);
    if (i >= 0) this.all.splice(i, 1);
  }

  // Returns colliders overlapping the given circle in `out` (array reused).
  queryCircle(x, z, r, out = this._scratch) {
    return this.hash.query(x - r, z - r, x + r, z + r, out);
  }

  queryBox(minX, minZ, maxX, maxZ, out = []) {
    return this.hash.query(minX, minZ, maxX, maxZ, out);
  }

  clear() { this.all.length = 0; this.hash.map.clear(); }
}
