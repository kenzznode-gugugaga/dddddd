// Economy: cash & bank accounts, inventory with usable items, shops,
// vehicle dealership and property ownership.
import { formatMoney } from '../core/utils.js';

export const ITEM_DEFS = {
  coffee:    { name: 'Coffee',        icon: '☕', type: 'FOOD',   price: 6,   desc: 'Fresh espresso. Restores stamina.',                 use: { stamina: 40 } },
  burger:    { name: 'Burger',        icon: '🍔', type: 'FOOD',   price: 14,  desc: 'A proper Meridian burger. Restores health.',          use: { health: 30 } },
  salad:     { name: 'Garden Salad',  icon: '🥗', type: 'FOOD',   price: 11,  desc: 'Light and fresh. Small health and stamina.',          use: { health: 15, stamina: 15 } },
  energydrink:{ name: 'Energy Drink', icon: '⚡', type: 'DRINK',  price: 18,  desc: 'Very fizzy. Big stamina boost.',                      use: { stamina: 70 } },
  medkit:    { name: 'Medkit',        icon: '✚', type: 'MEDICAL', price: 120, desc: 'Trauma kit. Restores 60 health.',                     use: { health: 60 } },
  armor:     { name: 'Kevlar Vest',   icon: '🛡', type: 'GEAR',   price: 450, desc: 'Ballistic vest. Sets armor to 100.',                  use: { armor: 100 } },
  repairkit: { name: 'Repair Kit',    icon: '🔧', type: 'TOOLS',  price: 150, desc: 'Roadside repair kit. Fixes 60 vehicle damage.',       use: { repair: 60 } },
  flowers:   { name: 'Flowers',       icon: '💐', type: 'GIFT',   price: 35,  desc: 'A bouquet. A thoughtful gift.',                       use: { respect: 2 } },
  wine:      { name: 'Fine Wine',     icon: '🍷', type: 'GIFT',   price: 65,  desc: 'A vintage from the old country.',                     use: { respect: 4 } },
  chocolate: { name: 'Chocolate',     icon: '🍫', type: 'FOOD',   price: 9,   desc: 'Sweet. Small health boost.',                          use: { health: 10, stamina: 10 } },
};

export const VEHICLE_DEALER = [
  { spec: 'sedan',     price: 4200,  label: 'Sedan — reliable daily driver' },
  { spec: 'taxi',      price: 6800,  label: 'Taxi — your own cab business' },
  { spec: 'suv',       price: 8900,  label: 'SUV — roomy and tough' },
  { spec: 'sport',     price: 14500, label: 'Sport Coupe — serious speed' },
  { spec: 'van',       price: 7200,  label: 'Van — haul anything' },
  { spec: 'motorbike', price: 3100,  label: 'Motorbike — nimble city runner' },
  { spec: 'truck',     price: 16800, label: 'Box Truck — commercial workhorse' },
];

export const PROPERTY_DEFS = [
  { id: 'prop-oldtown',    name: 'Old Town Studio',      district: 'oldtown',      price: 45000 },
  { id: 'prop-university', name: 'Campus Loft',          district: 'university',   price: 38000 },
  { id: 'prop-suburban',   name: 'Suburban House',       district: 'suburban',     price: 64000 },
  { id: 'prop-luxury',     name: 'Luxury Penthouse',     district: 'luxury',       price: 320000 },
  { id: 'prop-residential',name: 'Garden Apartment',     district: 'residential',  price: 78000 },
  { id: 'prop-harbor',     name: 'Harbor Warehouse Loft',district: 'harbor',       price: 95000 },
];

export class Economy {
  constructor(game) {
    this.game = game;
    this.cash = 2500;
    this.bank = 0;
    this.respect = 0;
    this.totalEarned = 0;
    this.inventory = new Map(); // itemId -> qty
    this.ownedVehicles = [];    // {spec, color}
    this.properties = new Set();
    this.rentedNightly = 0;
  }

  money() { return this.cash + this.bank; }

  addCash(n, label) {
    this.cash += n;
    if (n > 0) {
      this.totalEarned += n;
      this.game.audio.play('cash');
      if (label) this.game.ui.notify(`${label} +${formatMoney(n)}`, n >= 500 ? 'good' : '');
    }
    return this.cash;
  }

  spend(n, label) {
    if (this.cash + this.bank < n) {
      this.game.ui.notify('Not enough money', 'warn');
      this.game.audio.play('fail');
      return false;
    }
    // cash first, then bank
    const fromCash = Math.min(this.cash, n);
    this.cash -= fromCash;
    this.bank -= (n - fromCash);
    if (label) this.game.ui.notify(`${label} −${formatMoney(n)}`);
    return true;
  }

  fine(n) {
    const paid = Math.min(this.money(), n);
    const fromCash = Math.min(this.cash, paid);
    this.cash -= fromCash;
    this.bank -= (paid - fromCash);
    return paid;
  }

  deposit(n) {
    n = Math.min(n, this.cash);
    if (n <= 0) return false;
    this.cash -= n; this.bank += n;
    this.game.audio.play('click');
    return true;
  }

  withdraw(n) {
    n = Math.min(n, this.bank);
    if (n <= 0) return false;
    this.bank -= n; this.cash += n;
    this.game.audio.play('click');
    return true;
  }

  addRespect(n) {
    this.respect = Math.max(0, this.respect + n);
  }

  /* ---------------- inventory ---------------- */
  count(itemId) { return this.inventory.get(itemId) || 0; }

  addItem(itemId, qty = 1) {
    if (!ITEM_DEFS[itemId]) return;
    this.inventory.set(itemId, this.count(itemId) + qty);
  }

  removeItem(itemId, qty = 1) {
    const c = this.count(itemId);
    if (c < qty) return false;
    if (c - qty <= 0) this.inventory.delete(itemId); else this.inventory.set(itemId, c - qty);
    return true;
  }

  useItem(itemId) {
    const def = ITEM_DEFS[itemId];
    const g = this.game;
    if (!def || this.count(itemId) <= 0) return false;
    const p = g.player;
    let consumed = true;
    if (def.use.health) p.heal(def.use.health);
    if (def.use.stamina && p) p.stamina = Math.min(100, p.stamina + def.use.stamina);
    if (def.use.armor && p) p.armor = Math.min(150, def.use.armor);
    if (def.use.respect) this.addRespect(def.use.respect);
    if (def.use.repair) {
      const v = g.vehicle;
      if (v) { v.damage = Math.max(0, v.damage - def.use.repair); v.addDamage(0); v.crush = clamp01(v.damage / 100); v.body.scale.set(1, 1, 1); v.body.rotation.z = 0; v.body.position.x = 0; }
      else consumed = false;
    }
    if (consumed) {
      this.removeItem(itemId);
      g.audio.play('success');
      g.ui.notify(`Used ${def.name}`);
      g.ui.refreshInventory();
    } else {
      g.ui.notify('You need a vehicle nearby to use that', 'warn');
    }
    return consumed;
  }

  /* ---------------- shops ---------------- */
  shopFor(interiorType) {
    const all = Object.keys(ITEM_DEFS);
    if (interiorType === 'club') return ['wine', 'coffee', 'chocolate', 'energydrink', 'flowers'];
    if (interiorType === 'shop') return all.filter((k) => ITEM_DEFS[k].type !== 'GIFT');
    if (interiorType === 'apartment' || interiorType === 'loft') return ['coffee', 'burger', 'salad', 'medkit', 'repairkit'];
    return ['coffee', 'burger', 'energydrink', 'medkit'];
  }

  buyItem(itemId) {
    const def = ITEM_DEFS[itemId];
    if (!def) return false;
    if (!this.spend(def.price, `Bought ${def.name}`)) return false;
    this.addItem(itemId);
    this.game.audio.play('cash');
    return true;
  }

  /* ---------------- vehicles & property ---------------- */
  buyVehicle(specKey, price) {
    if (!this.spend(price, `Purchased vehicle`)) return false;
    const v = this.game.trafficSpawnVehicle(specKey);
    this.ownedVehicles.push({ spec: specKey, color: v ? v.color : 0 });
    this.game.ui.notify('Vehicle delivered to the street beside you', 'good');
    return true;
  }

  buyProperty(id) {
    const def = PROPERTY_DEFS.find((p) => p.id === id);
    if (!def || this.properties.has(id)) return false;
    if (!this.spend(def.price, `Bought ${def.name}`)) return false;
    this.properties.add(id);
    this.game.audio.play('success');
    return true;
  }

  onNewDay() {
    // Bank interest 0.4%/day
    if (this.bank > 0) {
      const interest = Math.floor(this.bank * 0.004);
      if (interest > 0) { this.bank += interest; this.game.ui.notify(`Bank interest +${formatMoney(interest)}`, 'good'); }
    }
  }

  serialize() {
    return {
      cash: this.cash, bank: this.bank, respect: this.respect, totalEarned: this.totalEarned,
      inventory: [...this.inventory.entries()],
      ownedVehicles: this.ownedVehicles,
      properties: [...this.properties],
    };
  }

  deserialize(d) {
    if (!d) return;
    this.cash = d.cash ?? 2500;
    this.bank = d.bank ?? 0;
    this.respect = d.respect ?? 0;
    this.totalEarned = d.totalEarned ?? 0;
    this.inventory = new Map(d.inventory || []);
    this.ownedVehicles = d.ownedVehicles || [];
    this.properties = new Set(d.properties || []);
  }

  reset() {
    this.cash = 2500; this.bank = 0; this.respect = 0; this.totalEarned = 0;
    this.inventory.clear(); this.ownedVehicles = []; this.properties.clear();
  }
}

function clamp01(v) { return Math.max(0, Math.min(1, v)); }
