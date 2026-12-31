// District definitions: 12 distinct city quarters, each with its own architecture,
// density, palette, vegetation and ambient character.
// Layout is expressed in block-grid coordinates (see city.js for the grid model).

export const CITY = {
  pitch: 96,        // distance between road centrelines
  roads: 24,        // road centrelines per axis (0..23)
  halfRoad: 8,      // half road width
  block: 80,        // buildable block size (pitch - 2*halfRoad)
  get min() { return -this.halfRoad; },
  get max() { return this.roads * this.pitch + this.halfRoad; },
  get center() { return (this.roads * this.pitch) / 2; },
};

// rect: [blockI0, blockJ0, blockI1, blockJ1] inclusive
export const DISTRICTS = [
  {
    id: 'cbd', name: 'Central Business District',
    desc: 'The corporate heart of Meridian. Glass towers, dense traffic and constant foot traffic.',
    rect: [10, 10, 13, 13], traffic: 1.0, tree: 0.35, lamps: 1.0,
    facades: [0, 1, 13, 2], heights: [42, 118], density: 0.92,
    ground: 0x3a3d40, sidewalk: 0x8b8f92, roof: 0x3c4045, ambient: 'city',
  },
  {
    id: 'financial', name: 'Financial District',
    desc: 'Banks, exchanges and premium offices. The tallest skyline in the city.',
    rect: [14, 9, 16, 12], traffic: 1.0, tree: 0.3, lamps: 1.0,
    facades: [0, 13, 1, 10], heights: [62, 158], density: 0.95,
    ground: 0x35383c, sidewalk: 0x8f9296, roof: 0x33373c, ambient: 'city',
  },
  {
    id: 'shopping', name: 'Shopping District',
    desc: 'Department stores, boutiques and crowded pedestrianised avenues.',
    rect: [10, 7, 13, 9], traffic: 0.85, tree: 0.5, lamps: 1.0,
    facades: [9, 0, 15, 7], heights: [10, 28], density: 0.85,
    ground: 0x41444a, sidewalk: 0x9a9da0, roof: 0x40444a, ambient: 'city',
  },
  {
    id: 'entertainment', name: 'Entertainment District',
    desc: 'Cinemas, clubs, theatres and late-night food stalls. Alive after dark.',
    rect: [11, 15, 14, 18], traffic: 0.8, tree: 0.45, lamps: 1.0,
    facades: [15, 1, 5, 9], heights: [12, 34], density: 0.88,
    ground: 0x3b3a40, sidewalk: 0x8d8b90, roof: 0x3a383e, ambient: 'city',
  },
  {
    id: 'oldtown', name: 'Old Commercial District',
    desc: 'Cobbled side streets, stone facades and family shops that survived the modern city.',
    rect: [8, 10, 9, 10 + 3], traffic: 0.7, tree: 0.55, lamps: 0.9,
    facades: [6, 5, 9, 3], heights: [10, 26], density: 0.8,
    ground: 0x4a463e, sidewalk: 0x9c968a, roof: 0x4a443c, ambient: 'old',
  },
  {
    id: 'university', name: 'University District',
    desc: 'Campus quads, lecture halls, bookshops and student housing.',
    rect: [5, 6, 8, 9], traffic: 0.6, tree: 0.95, lamps: 0.85,
    facades: [11, 6, 4, 7], heights: [8, 22], density: 0.7,
    ground: 0x3f4a37, sidewalk: 0x94988f, roof: 0x464a42, ambient: 'campus',
  },
  {
    id: 'luxury', name: 'Luxury Apartment District',
    desc: 'Marble lobbies, balconied residences and quiet, tree-lined avenues.',
    rect: [10, 3, 14, 6], traffic: 0.6, tree: 0.8, lamps: 0.9,
    facades: [10, 7, 15, 0], heights: [20, 52], density: 0.78,
    ground: 0x3e4045, sidewalk: 0x9d9fa2, roof: 0x3d3f45, ambient: 'residential',
  },
  {
    id: 'residential', name: 'Residential District',
    desc: 'Brick apartment blocks, corner cafes and playgrounds. Where most citizens live.',
    rect: [3, 11, 8, 16], traffic: 0.65, tree: 0.85, lamps: 0.9,
    facades: [3, 4, 5, 7], heights: [12, 30], density: 0.82,
    ground: 0x3c4038, sidewalk: 0x8f928c, roof: 0x45413c, ambient: 'residential',
  },
  {
    id: 'suburban', name: 'Suburban District',
    desc: 'Low houses, gardens and quiet streets on the north-west edge of the city.',
    rect: [2, 2, 5, 9], traffic: 0.4, tree: 1.0, lamps: 0.7,
    facades: [12, 4, 7, 3], heights: [6, 14], density: 0.55,
    ground: 0x424a38, sidewalk: 0x94978f, roof: 0x4a443c, ambient: 'suburban',
  },
  {
    id: 'industrial', name: 'Industrial District',
    desc: 'Warehouses, factories, container yards and freight depots.',
    rect: [16, 15, 20, 20], traffic: 0.7, tree: 0.1, lamps: 0.8,
    facades: [8, 14, 2], heights: [8, 20], density: 0.6,
    ground: 0x33363a, sidewalk: 0x7d8083, roof: 0x3a3d40, ambient: 'industrial',
  },
  {
    id: 'harbor', name: 'Harbor District',
    desc: 'Docks, cranes, fish markets and converted waterfront lofts beside the bay.',
    rect: [21, 8, 23, 14], traffic: 0.55, tree: 0.25, lamps: 0.85,
    facades: [8, 5, 2, 0], heights: [10, 30], density: 0.62,
    ground: 0x35383c, sidewalk: 0x86898c, roof: 0x3b3e42, ambient: 'harbor',
  },
  {
    id: 'airport', name: 'Airport District',
    desc: 'Runways, hangars and logistics parks on the southern perimeter.',
    rect: [7, 21, 14, 23], traffic: 0.3, tree: 0.2, lamps: 0.6,
    facades: [8, 2, 14], heights: [6, 16], density: 0.22,
    ground: 0x3a3d40, sidewalk: 0x83868a, roof: 0x3c3f43, ambient: 'airport',
  },
];

// Fallback ring around the mapped districts.
export const OUTER = {
  id: 'suburban', name: 'Suburban Belt',
  desc: 'Outlying residential streets and light industry ringing the inner city.',
  rect: [-1, -1, -1, -1], traffic: 0.35, tree: 0.7, lamps: 0.6,
  facades: [12, 4, 7, 5], heights: [6, 16], density: 0.5,
  ground: 0x3f4539, sidewalk: 0x8d9089, roof: 0x474239, ambient: 'suburban',
};

export function blockIndex(v) {
  const i = Math.floor(v / CITY.pitch);
  return Math.max(0, Math.min(CITY.roads - 1, i));
}

export function districtAtBlock(i, j) {
  for (const d of DISTRICTS) {
    const [a, b, c, e] = d.rect;
    if (i >= a && i <= c && j >= b && j <= e) return d;
  }
  return OUTER;
}

export function districtAt(x, z) {
  return districtAtBlock(blockIndex(x), blockIndex(z));
}

export function districtById(id) {
  return DISTRICTS.find((d) => d.id === id) || OUTER;
}

// Deterministic per-block pseudo-random so district sub-areas vary but stay stable.
export function blockSeed(i, j) {
  let h = (i * 73856093) ^ (j * 19349663);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
