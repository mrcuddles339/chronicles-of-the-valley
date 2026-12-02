// =========================================================================
// WORLD.JS — ПОЛНЫЙ ГОРОД, ВСЕ ПОСТРОЙКИ 4 ПЛЕМЁН, СУХАЯ ПИРАМИДА, ОВРАГИ, A*
// =========================================================================

const scenes = {
  world: { w: 420, h: 300, ground: [], buildings: [], resources: [], npcs: [], ravines: {}, rails: {} },
  mine1: { w: 76, h: 56, ground: [], buildings: [], resources: [], npcs: [], ravines: {}, rails: {} },
  mine2: { w: 76, h: 56, ground: [], buildings: [], resources: [], npcs: [], ravines: {}, rails: {} },
  mine3: { w: 76, h: 56, ground: [], buildings: [], resources: [], npcs: [], ravines: {}, rails: {} },
  mine4: { w: 76, h: 56, ground: [], buildings: [], resources: [], npcs: [], ravines: {}, rails: {} },
  mine5: { w: 76, h: 56, ground: [], buildings: [], resources: [], npcs: [], ravines: {}, rails: {} },
  interior: { w: 16, h: 12, ground: [], buildings: [], resources: [], npcs: [], ravines: {}, rails: {} }
};

function curSceneData() { return scenes[state.scene] || scenes.world; }

// Детерминированный PRNG (Mulberry32) для 100% синхронизации карты и Шахты в Кооперативе!
function makeSeededRng(seed) {
  let a = (Number(seed) || 133742) >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GUARD_NAMES = [
  'Бран', 'Олег', 'Ратибор', 'Торин', 'Мирон', 'Глеб', 'Ярослав', 'Дамир',
  'Вальтер', 'Роман', 'Святослав', 'Корвин', 'Артур', 'Богдан', 'Эрик', 'Драго'
];

const GUARD_TRAITS = [
  { id: 'shield', label: 'Стойкий', desc: '+30% к здоровью', hpMult: 1.3, dmgMult: 1.0, spdMult: 1.0 },
  { id: 'berserk', label: 'Берсерк', desc: '×2 урон при HP ниже 50%', hpMult: 1.05, dmgMult: 1.15, spdMult: 1.05 },
  { id: 'hawkeye', label: 'Соколиный глаз', desc: 'Стреляет по врагам из лука издалека', hpMult: 0.95, dmgMult: 1.0, spdMult: 1.05 },
  { id: 'lucky', label: 'Удачливый', desc: '+30% золота за каждого врага', hpMult: 1.0, dmgMult: 1.05, spdMult: 1.1 },
  { id: 'swift', label: 'Стремительный', desc: '+20% скорость бега в рейдах', hpMult: 1.0, dmgMult: 1.05, spdMult: 1.2 }
];

function createNamedGuard({ uid, isElite = false, unitClass = 'infantry', sprite = null, gx, gy, index = 0 }) {
  const shortName = GUARD_NAMES[index % GUARD_NAMES.length];
  const trait = GUARD_TRAITS[index % GUARD_TRAITS.length];
  const clsSpec = (typeof UNIT_CLASSES !== 'undefined' && UNIT_CLASSES[unitClass]) ? UNIT_CLASSES[unitClass] : {
    id: 'infantry', sprite: 'unit_infantry', atkSprite: 'unit_infantry_atk', hurtSprite: 'unit_infantry_hurt',
    isRanged: false, isVehicle: false, baseHp: 115, armor: 0.25, baseDmg: 9, range: 42, speed: 2.35, attackCd: 34
  };
  const techLv = typeof getUnitClassLevel === 'function' ? getUnitClassLevel(unitClass) : 1;
  const lvHpMult = 1 + (techLv - 1) * 0.22;
  const lvDmgMult = 1 + (techLv - 1) * 0.20;
  const eliteMult = isElite ? 1.35 : 1.0;

  const maxHp = Math.round(clsSpec.baseHp * trait.hpMult * lvHpMult * eliteMult);
  const finalDmg = Number(((clsSpec.baseDmg / 10) * trait.dmgMult * lvDmgMult * eliteMult).toFixed(2));
  const finalSprite = sprite || clsSpec.sprite;
  const safeSp = (gx === undefined || gy === undefined) ? getSafeBaseSpawnPoint(index + 1) : { x: gx, y: gy };

  return {
    uid: uid || `guard_${Date.now()}_${index}`,
    unitClass: clsSpec.id,
    name: `${isElite ? 'Элита ' : 'Страж '}${shortName}`,
    shortName, isElite, isVeteran: false, battlesWon: 0,
    traitId: trait.id, traitLabel: trait.label, traitDesc: `${trait.label}: ${trait.desc}`,
    sprite: finalSprite,
    atkSprite: clsSpec.atkSprite || finalSprite,
    hurtSprite: clsSpec.hurtSprite || finalSprite,
    isRanged: Boolean(clsSpec.isRanged || trait.id === 'hawkeye'),
    isVehicle: Boolean(clsSpec.isVehicle),
    armor: clsSpec.armor || 0,
    aoeRadius: clsSpec.aoeRadius || 0,
    siegeMult: clsSpec.siegeMult || 1.0,
    attackRange: clsSpec.range || 42,
    attackCdMax: clsSpec.attackCd || 36,
    homeX: safeSp.x, homeY: safeSp.y, x: safeSp.x, y: safeSp.y, vx: 0, vy: 0, facingLeft: false,
    hp: maxHp, maxHp, dmg: finalDmg,
    speed: Number((clsSpec.speed * trait.spdMult).toFixed(2)),
    shootCooldown: 0, recoveringUntil: 0, selectedForRaid: true,
    animState: 'idle', attackAnimTimer: 0, hurtAnimTimer: 0, walkPhase: index * 1.2,
    assaultTargetTribeId: null, navPath: null, navPathTimer: 0
  };
}

function revealFogAtTile(tx, ty, radius = 10) {
  const rStep = 3;
  const minX = Math.max(0, Math.floor((tx - radius) / rStep) * rStep);
  const maxX = Math.min(scenes.world.w - 1, Math.ceil((tx + radius) / rStep) * rStep);
  const minY = Math.max(0, Math.floor((ty - radius) / rStep) * rStep);
  const maxY = Math.min(scenes.world.h - 1, Math.ceil((ty + radius) / rStep) * rStep);
  const r2 = radius * radius;
  for (let y = minY; y <= maxY; y += rStep) {
    for (let x = minX; x <= maxX; x += rStep) {
      if ((x - tx) * (x - tx) + (y - ty) * (y - ty) <= r2) state.exploredFog[`${x},${y}`] = 1;
    }
  }
}

function isTileExplored(tx, ty) {
  const sx = Math.floor(tx / 3) * 3;
  const sy = Math.floor(ty / 3) * 3;
  return Boolean(state.exploredFog && state.exploredFog[`${sx},${sy}`]);
}

function getBiomeAtTile(tx, ty) {
  if (state.scene === 'interior') return getBuildingName(state.interiorType) || t('biome.interior_fallback');
  if (state.scene === 'mine1') return t('biome.mine1');
  if (state.scene === 'mine2') return t('biome.mine2');
  if (state.scene === 'mine3') return t('biome.mine3');
  if (state.scene && state.scene.startsWith('mine')) {
    const fl = parseInt(state.scene.slice(4), 10) || 4;
    return t('mine.floor_badge', { n: fl });
  }

  const g = scenes.world.ground[ty] && scenes.world.ground[ty][tx];
  if (g === 14) return t('biome.ocean');
  if (tx >= 184 && tx <= 236 && ty >= 128 && ty <= 172) return t('biome.center');
  if (ty < 84) return t('biome.snow');
  if (ty > 204 && tx >= 210) return t('biome.desert');
  if (ty > 204 && tx < 210) return t('biome.jungle');
  return t('biome.outskirts');
}

// 4 Племени со своими реальными спрайтами лагерей, бойцов и биомных зданий (рассредоточены на карте 420×300)
function createInitialTribes() {
  return [
    {
      id: 'forest', name: 'Лесное Братство', biome: 'Предместья', suffix: 'forest',
      campType: 'tribe_camp_forest', campSprite: 'forest_tribe_camp',
      unitSprites: ['forest_warrior_one', 'forest_warrior_two'], bossSprite: 'forest_warrior_boss',
      campTx: 78, campTy: 124, status: 'neutral', relation: 10, captured: false,
      captureWave: 1, nextTributeAt: 0, warWithTribeId: null, relicReward: null,
      tradeOffer: { label: '8 Дерева ➔ 35 Зо.', wantKey: 'wood', wantAmt: 8, giveKey: 'gold', giveAmt: 35 },
      tribute: { wood: 45, seeds: 16, gold: 80 }
    },
    {
      id: 'snow', name: 'Северный Клан', biome: 'Снежные Пустоши', suffix: 'winter',
      campType: 'tribe_camp_snow', campSprite: 'snow_tribe_camp',
      unitSprites: ['snow_warrior_one', 'snow_warrior_two'], bossSprite: 'snow_warrior_boss',
      campTx: 122, campTy: 38, status: 'war', relation: -45, captured: false,
      captureWave: 1, nextTributeAt: 0, warWithTribeId: null, relicReward: 'relic_ice',
      tradeOffer: { label: '6 Железа ➔ 2 Алмаза', wantKey: 'iron', wantAmt: 6, giveKey: 'diamond', giveAmt: 2 },
      tribute: { iron: 25, diamond: 6, gold: 120 }
    },
    {
      id: 'jungle', name: 'Стражи Джунглей', biome: 'Дикие Джунгли', suffix: 'jungle',
      campType: 'tribe_camp_jungle', campSprite: 'jungle_tribe_camp',
      unitSprites: ['jungle_warrior_one', 'jungle_warrior_two'], bossSprite: 'jungle_warrior_boss',
      campTx: 64, campTy: 228, status: 'neutral', relation: 0, captured: false,
      captureWave: 1, nextTributeAt: 0, warWithTribeId: null, relicReward: 'relic_jungle',
      tradeOffer: { label: '6 Пшеницы ➔ 2 Рубина', wantKey: 'wheat', wantAmt: 6, giveKey: 'ruby', giveAmt: 2 },
      tribute: { wood: 40, ruby: 5, gold: 110 }
    },
    {
      id: 'desert', name: 'Кочевники Песков', biome: 'Великая Пустыня', suffix: 'desert',
      campType: 'tribe_camp_desert', campSprite: 'desert_tribe_camp',
      unitSprites: ['desert_warrior_one', 'desert_warrior_two'], bossSprite: 'desert_warrior_boss',
      campTx: 342, campTy: 224, status: 'war', relation: -35, captured: false,
      captureWave: 1, nextTributeAt: 0, warWithTribeId: null, relicReward: 'relic_desert',
      tradeOffer: { label: '8 Камня ➔ 2 Мифрила', wantKey: 'stone', wantAmt: 8, giveKey: 'mithril', giveAmt: 2 },
      tribute: { sand: 30, mithril: 5, gold: 130 }
    }
  ];
}

function makeTribeUnit(tr, isBoss, roleMode = 'patrol', spawnOffsetX = 0, spawnOffsetY = 0) {
  // Спаун СТРОГО на проходимой площадке ПЕРЕД лагерем вождя (никогда внутри хитбокса здания!)
  const homeX = (tr.campTx + 2.0) * TILE_W;
  const homeY = (tr.campTy + 5.3) * TILE_H;
  const spr = isBoss
    ? tr.bossSprite
    : tr.unitSprites[Math.floor(Math.random() * tr.unitSprites.length)];
  let sx = homeX + spawnOffsetX;
  let sy = homeY + Math.max(12, spawnOffsetY);
  const w = typeof scenes !== 'undefined' ? scenes.world : null;
  if (w && Array.isArray(w.buildings)) {
    const insideAny = (px, py) => w.buildings.some(b => {
      if (b.type === 'wooden_bridge' || b.type === 'rails_track' || b.type === 'trap_spikes') return false;
      return px >= b.tx * TILE_W - 14 && px <= (b.tx + b.w) * TILE_W + 14 &&
             py >= b.ty * TILE_H - 14 && py <= (b.ty + b.h) * TILE_H + 14;
    });
    if (insideAny(sx, sy)) {
      const rings = [
        [0, 48], [-58, 48], [58, 48], [-96, 22], [96, 22],
        [0, 92], [-72, 86], [72, 86], [-115, 64], [115, 64]
      ];
      for (const [ox, oy] of rings) {
        const cx = homeX + ox, cy = homeY + oy;
        if (!insideAny(cx, cy)) { sx = cx; sy = cy; break; }
      }
    }
  }
  return {
    uid: `tu_${tr.id}_${isBoss ? 'boss' : 'u'}_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
    tribeId: tr.id, isBoss,
    isRanged: tr.id === 'desert' || tr.id === 'jungle' || isBoss,
    sprite: spr,
    name: isBoss ? `Вождь «${tr.name}»` : `Воин «${tr.name}»`,
    homeX, homeY, x: sx, y: sy,
    vx: 0, vy: 0, facingLeft: false,
    hp: isBoss ? 145 : 44, maxHp: isBoss ? 145 : 44,
    speed: isBoss ? 2.1 : 2.25, dmg: isBoss ? 0.8 : 0.48,
    shootCooldown: 30 + Math.floor(Math.random() * 40),
    roleMode, targetTribeId: null, moveTimer: 40 + Math.floor(Math.random() * 60),
    navPath: null, navPathTimer: 0
  };
}

function spawnTribeReinforcementWave(tribeId, waveNum) {
  const tr = state.tribes.find(t => t.id === tribeId);
  if (!tr || tr.captured) return;
  const count = waveNum === 3 ? 4 : 5;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2;
    state.tribeUnits.push(makeTribeUnit(tr, false, 'patrol', Math.cos(ang) * 75, Math.sin(ang) * 55));
  }
  if (waveNum >= 3) state.tribeUnits.push(makeTribeUnit(tr, true, 'patrol', 0, 34));
}

function spawnTribeRaidParty(tribeId, raidSize = 5) {
  const tr = state.tribes.find(t => t.id === tribeId);
  if (!tr || tr.captured || tr.status !== 'war') return 0;

  let existing = state.tribeUnits.filter(u => u.tribeId === tribeId && !u.isBoss);
  while (existing.length < raidSize) {
    const ang = Math.random() * Math.PI * 2;
    const nu = makeTribeUnit(tr, false, 'raid', Math.cos(ang) * 70, Math.sin(ang) * 55);
    state.tribeUnits.push(nu);
    existing.push(nu);
  }
  let sent = 0;
  for (const u of existing) {
    if (sent >= raidSize) break;
    u.roleMode = 'raid'; u.navPath = null; u.navPathTimer = 0; sent++;
  }
  return sent;
}

function fillGroundRect(w, x1, y1, x2, y2, tileVal) {
  for (let y = Math.max(0, y1); y <= Math.min(w.h - 1, y2); y++) {
    for (let x = Math.max(0, x1); x <= Math.min(w.w - 1, x2); x++) w.ground[y][x] = tileVal;
  }
}

function carveDryPad(w, cx, cy, rx, ry, tileVal) {
  for (let y = cy - ry; y <= cy + ry; y++) {
    for (let x = cx - rx; x <= cx + rx; x++) {
      if (y < 4 || y >= w.h - 4 || x < 4 || x >= w.w - 4) continue;
      const nx = (x - cx) / rx, ny = (y - cy) / ry;
      if (nx * nx + ny * ny <= 1.08) {
        w.ground[y][x] = tileVal;
        if (w.ravines) delete w.ravines[`${x},${y}`];
      }
    }
  }
}

function carveStraightRavine(w, x1, y1, x2, y2, biome, variant = 0) {
  if (biome === 'desert') return;
  const isVert = x1 === x2;
  const start = isVert ? Math.min(y1, y2) : Math.min(x1, x2);
  const end = isVert ? Math.max(y1, y2) : Math.max(x1, x2);
  const varIdx = variant ? 1 : 0;

  // Широкий разлом/овраг: 3 клетки в ширину (единый вариант 0 или 1 на весь разлом — без мигания по тайлам!)
  for (let v = start; v <= end; v++) {
    let part = 'mid';
    if (v === start) part = isVert ? 'end_up' : 'end_left';
    else if (v === end) part = isVert ? 'end_down' : 'end_right';

    for (let lat = -1; lat <= 1; lat++) {
      const x = isVert ? (x1 + lat) : v;
      const y = isVert ? v : (y1 + lat);
      if (x < 22 || x >= w.w - 22 || y < 12 || y >= w.h - 22) continue;
      const g = w.ground[y][x];
      if (g === 2 || g === 5 || g === 14) continue;
      if (x >= 180 && x <= 240 && y >= 122 && y <= 178) continue;
      if (y > 198 && x >= 205) continue;

      const key = `${x},${y}`;
      const lane = lat === -1 ? 'left' : (lat === 1 ? 'right' : 'center');
      if (!w.ravines[key]) {
        w.ravines[key] = { dir: isVert ? 'v' : 'h', part, biome, lane, variant: varIdx };
        w.ground[y][x] = 12;
      }
    }
  }
}

function createInitialBaseSlots() {
  return [
    // Внутренний круг вокруг Печи (210, 150)
    { id: 'slot_sw', tx: 203, ty: 153, w: 3, h: 3, slotKind: 'economy', unlocked: true, minFurnaceLv: 1, buildingUid: null, clearCost: { wood: 10, stone: 8 } },
    { id: 'slot_se', tx: 215, ty: 153, w: 3, h: 3, slotKind: 'economy', unlocked: true, minFurnaceLv: 1, buildingUid: null, clearCost: { wood: 10, stone: 8 } },
    { id: 'slot_n',  tx: 209, ty: 142, w: 3, h: 3, slotKind: 'economy', unlocked: false, minFurnaceLv: 1, buildingUid: null, clearCost: { wood: 14, stone: 10 } },
    { id: 'slot_s',  tx: 209, ty: 155, w: 3, h: 3, slotKind: 'economy', unlocked: false, minFurnaceLv: 2, buildingUid: null, clearCost: { wood: 18, stone: 14 } },
    { id: 'slot_w',  tx: 197, ty: 149, w: 3, h: 3, slotKind: 'economy', unlocked: false, minFurnaceLv: 2, buildingUid: null, clearCost: { wood: 20, stone: 16 } },
    { id: 'slot_e',  tx: 221, ty: 149, w: 3, h: 3, slotKind: 'military', unlocked: false, minFurnaceLv: 3, buildingUid: null, clearCost: { wood: 24, stone: 18 } },
    // Периметр обороны (ловушки и турели, открываются на Печи ур. 3)
    { id: 'slot_def_n', tx: 209, ty: 137, w: 2, h: 2, slotKind: 'defense', unlocked: false, minFurnaceLv: 3, buildingUid: null, clearCost: { wood: 12, stone: 12 } },
    { id: 'slot_def_s', tx: 209, ty: 160, w: 2, h: 2, slotKind: 'defense', unlocked: false, minFurnaceLv: 3, buildingUid: null, clearCost: { wood: 12, stone: 12 } },
    { id: 'slot_def_w', tx: 193, ty: 149, w: 2, h: 2, slotKind: 'defense', unlocked: false, minFurnaceLv: 3, buildingUid: null, clearCost: { wood: 12, stone: 12 } },
    { id: 'slot_def_e', tx: 226, ty: 149, w: 2, h: 2, slotKind: 'defense', unlocked: false, minFurnaceLv: 3, buildingUid: null, clearCost: { wood: 12, stone: 12 } },
    // Внешнее расширение периметра (Ангар и тяжёлые постройки, Печь ур. 4+)
    { id: 'slot_outer_nw', tx: 197, ty: 140, w: 3, h: 3, slotKind: 'heavy', unlocked: false, minFurnaceLv: 4, buildingUid: null, clearCost: { wood: 28, stone: 22, steel: 12 } },
    { id: 'slot_outer_ne', tx: 221, ty: 140, w: 3, h: 3, slotKind: 'heavy', unlocked: false, minFurnaceLv: 4, buildingUid: null, clearCost: { wood: 28, stone: 22, steel: 12 } }
  ];
}

function generateWorldScene(explicitSeed = null) {
  if (explicitSeed !== null) state.worldSeed = Number(explicitSeed) || 133742;
  else if (!state.worldSeed) state.worldSeed = Math.floor((Date.now() % 899999) + 100000);
  const rng = makeSeededRng(state.worldSeed);

  const w = scenes.world;
  w.ground = []; w.buildings = []; w.resources = []; w.npcs = [];
  w.ravines = {}; w.rails = {};
  state.lilyPads = []; state.animals = []; state.tribeUnits = [];
  state.cityGuards = []; state.birds = []; state.exploredFog = {};

  // 1) Биомы и Большой Океан (расширенная карта 420×300)
  for (let y = 0; y < w.h; y++) {
    const row = new Array(w.w).fill(0);
    for (let x = 0; x < w.w; x++) {
      const waveEdge = Math.round(Math.sin(y * 0.08) * 3 + Math.cos(x * 0.07) * 3);
      if (x < 16 + waveEdge || x > w.w - 17 + waveEdge || y > w.h - 17 + waveEdge || y < 8) {
        row[x] = 14; continue;
      }
      if (y < 82 + Math.round(Math.sin(x * 0.04) * 5)) row[x] = 4;
      else if (y > 204 + Math.round(Math.cos(x * 0.04) * 5)) {
        row[x] = x >= 210 + Math.round(Math.sin(y * 0.05) * 6) ? 5 : 6;
      } else row[x] = 0;
    }
    w.ground.push(row);
  }

  // 2) Реки (обходят Пустыню и Пирамиду; в зимнем биоме вода ЗАМЕРЗАЕТ в проходимый лёд = 7!)
  for (let y = 10; y < w.h - 16; y++) {
    const rxEast = Math.round(264 + Math.sin(y * 0.04) * 7);
    const rxWest = Math.round(148 + Math.cos(y * 0.038) * 7);
    const isWinterRow = y < 86;
    const waterTile = isWinterRow ? 7 : 2;
    if (y < 200) {
      for (let dx = -2; dx <= 2; dx++) {
        if (rxEast + dx > 18 && rxEast + dx < w.w - 18) w.ground[y][rxEast + dx] = waterTile;
      }
    }
    for (let dx = -2; dx <= 1; dx++) {
      if (rxWest + dx > 18 && rxWest + dx < w.w - 18) w.ground[y][rxWest + dx] = waterTile;
    }
  }

  // 3) Овраги — строго ровные прямые линии с чередованием 2 вариантов текстур (0 в Пустыне!)
  carveStraightRavine(w, 108, 102, 108, 134, 'grass', 0);
  carveStraightRavine(w, 118, 146, 138, 146, 'grass', 1);
  carveStraightRavine(w, 304, 108, 304, 146, 'grass', 1);
  carveStraightRavine(w, 316, 158, 340, 158, 'grass', 0);
  carveStraightRavine(w, 174, 34, 174, 62, 'snow', 0);
  carveStraightRavine(w, 248, 32, 248, 60, 'snow', 1);
  carveStraightRavine(w, 212, 184, 234, 184, 'land', 0);

  // 4) Очищенный стартовый участок базы выживания (строго 3 стартовых объекта + размеченные слоты!)
  carveDryPad(w, 210, 150, 26, 20, 0);
  fillGroundRect(w, 207, 147, 213, 152, 1); // Каменный постамент Центральной Печи
  fillGroundRect(w, 194, 149, 227, 150, 1); // Дорога Запад-Восток
  fillGroundRect(w, 210, 138, 210, 161, 1); // Дорога Север-Юг

  // Стартовые постройки базы (Зал Клана открывается с Печи Ур.3, Архив Технологий — с Печи Ур.6 через меню «Строить»!)
  w.buildings.push(
    { uid: 'b_central_furnace', type: 'central_furnace', level: 1, isPlayerOwned: true, tx: 209, ty: 148, w: 3, h: 3, label: 'Центральная Печь' },
    { uid: 'b_base_mine', type: 'base_mine', level: 1, isPlayerOwned: true, tx: 215, ty: 147, w: 3, h: 2, label: 'Шахта Базы' },
    { uid: 'b_base_shop', type: 'base_shop', level: 1, isPlayerOwned: true, tx: 203, ty: 147, w: 3, h: 3, label: 'Торговая Лавка' },
    { uid: 'b_hero_house', type: 'house', level: 1, isPlayerOwned: true, tx: 198, ty: 152, w: 3, h: 3, label: 'Дом Героя' }
  );

  // Размеченные строительные площадки вокруг базы (расчищаются за ресурсы, открываются по уровню Печи)
  state.baseSlots = createInitialBaseSlots();

  // Древний Алтарь вынесен на северное святилище за пределами стартовой базы
  carveDryPad(w, 210, 102, 5, 4, 1);
  w.buildings.push(
    { uid: 'b_ancient_altar', type: 'ancient_altar', tx: 209, ty: 101, w: 3, h: 3, label: 'Древний Алтарь' }
  );

  // Готовые 2 моста через Западную и Восточную реки у дороги базы
  const rxWestCenter = Math.round(148 + Math.cos(150 * 0.038) * 7);
  const rxEastCenter = Math.round(264 + Math.sin(150 * 0.04) * 7);
  for (let dx = -3; dx <= 3; dx += 2) {
    w.buildings.push({ uid: `br_w_${dx}`, type: 'wooden_bridge', dir: 'h', tx: rxWestCenter + dx, ty: 149, w: 2, h: 2, label: '' });
    w.buildings.push({ uid: `br_e_${dx}`, type: 'wooden_bridge', dir: 'h', tx: rxEastCenter + dx, ty: 149, w: 2, h: 2, label: '' });
  }

  // 5) Полноценные поселения всех 4 племён (Главный лагерь + Лавка + Лазарет + Башни + Шахта + Склад + Тотем!)
  state.tribes = createInitialTribes();
  state.tribes.forEach(tr => {
    const padTile = tr.id === 'snow' ? 4 : (tr.id === 'desert' ? 5 : (tr.id === 'jungle' ? 6 : 0));
    carveDryPad(w, tr.campTx + 2, tr.campTy + 2, 13, 11, padTile);

    const s = tr.suffix;
    w.buildings.push(
      { uid: `camp_${tr.id}`, type: tr.campType, tribeId: tr.id, tx: tr.campTx, ty: tr.campTy, w: 4, h: 4, label: tr.name },
      { uid: `tr_shop_${tr.id}`, type: `shop_${s}`, tribeId: tr.id, tx: tr.campTx - 5, ty: tr.campTy + 1, w: 3, h: 3, label: '' },
      { uid: `tr_hosp_${tr.id}`, type: `hospital_${s}`, tribeId: tr.id, tx: tr.campTx + 6, ty: tr.campTy + 1, w: 3, h: 3, label: '' },
      { uid: `tr_mine_${tr.id}`, type: `mine_${s}`, tribeId: tr.id, tx: tr.campTx - 4, ty: tr.campTy - 4, w: 3, h: 2, label: '' },
      { uid: `tr_loot_${tr.id}`, type: `loot_storage_${s}`, tribeId: tr.id, tx: tr.campTx + 6, ty: tr.campTy - 3, w: 2, h: 2, label: '' },
      { uid: `tr_tow1_${tr.id}`, type: `tower_${s}`, tribeId: tr.id, tx: tr.campTx - 6, ty: tr.campTy + 6, w: 2, h: 2, label: '' },
      { uid: `tr_tow2_${tr.id}`, type: `tower_${s}`, tribeId: tr.id, tx: tr.campTx + 8, ty: tr.campTy + 6, w: 2, h: 2, label: '' },
      { uid: `tr_totem_${tr.id}`, type: 'tribe_totem', tribeId: tr.id, tx: tr.campTx + 1, ty: tr.campTy + 5, w: 1, h: 1, label: '' }
    );

    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      state.tribeUnits.push(makeTribeUnit(tr, false, 'patrol', Math.cos(ang) * 85, Math.sin(ang) * 65));
    }
  });

  // 6) Особые здания и руины биомов (Великая Пирамида строго на сухой пустыне!)
  const landmarkDefs = [
    { uid: 'lm_pyramid', type: 'pyramid', tx: 306, ty: 236, w: 4, h: 4, padTile: 5, label: 'Великая Пирамида' },
    { uid: 'lm_caravan', type: 'caravan_tent', tx: 268, ty: 222, w: 3, h: 3, padTile: 5, label: 'Шатёр Караванщика' },
    { uid: 'lm_ice_citadel', type: 'ice_citadel', tx: 206, ty: 32, w: 4, h: 4, padTile: 4, label: 'Ледяная Цитадель' },
    { uid: 'lm_winter_hunter', type: 'winter_hunter', tx: 296, ty: 44, w: 3, h: 3, padTile: 4, label: 'Дом Зимнего Охотника' },
    { uid: 'lm_jungle_temple', type: 'jungle_temple', tx: 96, ty: 238, w: 4, h: 4, padTile: 6, label: 'Храм Джунглей' },
    { uid: 'lm_shamans_hut', type: 'shamans_hut', tx: 138, ty: 226, w: 3, h: 3, padTile: 6, label: 'Хижина Шамана' }
  ];
  landmarkDefs.forEach(lm => {
    carveDryPad(w, lm.tx + 2, lm.ty + 2, 9, 8, lm.padTile);
    w.buildings.push({ uid: lm.uid, type: lm.type, tx: lm.tx, ty: lm.ty, w: lm.w, h: lm.h, label: lm.label });
  });

  // 7) Только РЕДКИЕ сундуки с Реликвиями на карте (обычный сундук — только в Доме Героя)
  w.buildings.push(
    { uid: 'rare_chest_ice', type: 'rare_chest', relicGrant: 'relic_ice', tx: 208, ty: 38, w: 1, h: 1, label: 'Редкий Сундук Льда' },
    { uid: 'rare_chest_jungle', type: 'rare_chest', relicGrant: 'relic_jungle', tx: 98, ty: 244, w: 1, h: 1, label: 'Редкий Сундук Джунглей' },
    { uid: 'rare_chest_desert', type: 'rare_chest', relicGrant: 'relic_desert', tx: 308, ty: 242, w: 1, h: 1, label: 'Редкий Сундук Песков' }
  );
  state.chestStorage['rare_chest_ice'] = { diamond: 4, iron: 8, gold: 90 };
  state.chestStorage['rare_chest_jungle'] = { ruby: 4, wood: 20, gold: 90 };
  state.chestStorage['rare_chest_desert'] = { mithril: 4, gold: 120 };

  // 8) Стартовый отряд защиты базы (на безопасной площади южнее Печи — никогда внутри Печи!) и NPC
  for (let i = 0; i < 2; i++) {
    const sp = getSafeBaseSpawnPoint(i + 1);
    state.cityGuards.push(createNamedGuard({
      uid: `guard_start_${i}`, isElite: false, unitClass: 'infantry',
      gx: sp.x, gy: sp.y, index: i
    }));
  }

  w.npcs.push(
    { id: 'marcus', name: 'Купец Маркус', role: 'Торговец', sprite: 'dealer', x: 204.5 * TILE_W, y: 150.7 * TILE_H },
    { id: 'miner', name: 'Бригадир Шахт', role: 'Рабочие', sprite: 'miner', x: 216.5 * TILE_W, y: 149.8 * TILE_H }
  );

  // 9) Кувшинки (только там, где нет моста)
  for (let i = 0; i < 95; i++) {
    const tx = 20 + Math.floor(rng() * (w.w - 40));
    const ty = 12 + Math.floor(rng() * (w.h - 28));
    if (w.ground[ty][tx] === 2 && !hasBridgeAtTile(w, tx, ty)) {
      state.lilyPads.push({ tx, ty, x: (tx + 0.5) * TILE_W, y: (ty + 0.5) * TILE_H });
    }
  }

  // 10) Деревья, кусты, руды (строго по единому worldSeed для синхронизации коопа!)
  const isAreaOccupied = (tx, ty) => {
    if (tx >= 184 && tx <= 236 && ty >= 128 && ty <= 172) return true;
    return w.buildings.some(b => tx >= b.tx - 2 && tx <= b.tx + b.w + 1 && ty >= b.ty - 2 && ty <= b.ty + b.h + 1);
  };

  for (let i = 0; i < 2450; i++) {
    const tx = 18 + Math.floor(rng() * (w.w - 36));
    const ty = 10 + Math.floor(rng() * (w.h - 24));
    const g = w.ground[ty][tx];
    if (g === 2 || g === 7 || g === 12 || g === 14 || g === 1) continue;
    if (isAreaOccupied(tx, ty)) continue;
    if (w.resources.some(r => Math.abs(r.tx - tx) < 2 && Math.abs(r.ty - ty) < 2)) continue;

    let type = 'oak', tool = 'axe', hp = 5, isYoung = false;
    const roll = rng();
    const isNearWater = (
      (w.ground[ty - 1]?.[tx] === 2) || (w.ground[ty + 1]?.[tx] === 2) ||
      (w.ground[ty]?.[tx - 1] === 2) || (w.ground[ty]?.[tx + 1] === 2) ||
      (w.ground[ty - 2]?.[tx] === 2) || (w.ground[ty + 2]?.[tx] === 2)
    );
    // На поверхности карты — деревья, кусты, целебные травы, морозные кристаллы в Зиме, кактусы в Пустыне и камни; руды в Шахте!
    if (g === 4) {
      if (roll < 0.62) { type = 'snow_pine'; isYoung = roll < 0.14; }
      else if (roll < 0.80) { type = 'frost_crystal_node'; tool = 'pickaxe'; hp = 5; }
      else { type = 'rock'; tool = 'pickaxe'; hp = 5; }
    } else if (g === 5) {
      if (roll < 0.62) { type = 'cactus'; hp = 3; }
      else { type = 'rock'; tool = 'pickaxe'; hp = 5; }
    } else if (g === 6) {
      if (roll < 0.58) { type = 'jungle_tree'; isYoung = roll < 0.13; }
      else if (roll < 0.78) { type = 'herb_patch'; tool = 'axe'; hp = 2; }
      else if (roll < 0.89) { type = 'berry_bush'; hp = 2; }
      else { type = 'rock'; tool = 'pickaxe'; hp = 5; }
    } else {
      if (isNearWater && roll < 0.42) { type = 'herb_patch'; tool = 'axe'; hp = 2; }
      else if (roll < 0.34) { type = 'oak'; isYoung = roll < 0.08; }
      else if (roll < 0.58) { type = 'pine'; isYoung = roll < 0.40; }
      else if (roll < 0.72) { type = 'berry_bush'; hp = 2; }
      else if (roll < 0.80) { type = 'bush'; hp = 2; }
      else { type = 'rock'; tool = 'pickaxe'; hp = 5; }
    }
    w.resources.push({ uid: `res_${i}`, type, tool, tx, ty, hp, maxHp: hp, isYoung, growTimer: 0 });
  }

  // 11) Животные (точные спрайты из assets: cow, pig, deer, horse_fast, wild_boar, polar_bear, tiger, scorpion, camel)
  const animalConfigs = [
    { kind: 'cow', sprite: 'cow', count: 10, ground: 0, hp: 20, speed: 0.7, chaseSpeed: 1.6, dmg: 0, hostile: false, farmable: true },
    { kind: 'pig', sprite: 'pig', count: 10, ground: 0, hp: 18, speed: 0.8, chaseSpeed: 1.7, dmg: 0, hostile: false, farmable: true },
    { kind: 'wild_horse', sprite: 'horse_fast', count: 8, ground: 0, hp: 35, speed: 1.1, chaseSpeed: 2.6, dmg: 0, hostile: false, timid: true },
    { kind: 'deer', sprite: 'deer', count: 10, ground: 0, hp: 22, speed: 1.0, chaseSpeed: 2.3, dmg: 0, hostile: false },
    { kind: 'wild_boar', sprite: 'wild_boar', count: 8, ground: 0, hp: 28, speed: 0.95, chaseSpeed: 2.2, dmg: 0.36, hostile: true },
    { kind: 'polar_bear', sprite: 'polar_bear', count: 8, ground: 4, hp: 50, speed: 0.85, chaseSpeed: 2.0, dmg: 0.62, hostile: true },
    { kind: 'tiger', sprite: 'tiger', count: 8, ground: 6, hp: 42, speed: 1.1, chaseSpeed: 2.45, dmg: 0.55, hostile: true },
    { kind: 'scorpion', sprite: 'scorpion', count: 8, ground: 5, hp: 28, speed: 1.0, chaseSpeed: 2.2, dmg: 0.42, hostile: true },
    { kind: 'camel', sprite: 'camel', count: 7, ground: 5, hp: 35, speed: 0.9, chaseSpeed: 1.9, dmg: 0, hostile: false, rideableCamel: true }
  ];

  animalConfigs.forEach(cfg => {
    let placed = 0;
    for (let tries = 0; tries < 320 && placed < cfg.count; tries++) {
      const tx = 22 + Math.floor(Math.random() * (w.w - 44));
      const ty = 12 + Math.floor(Math.random() * (w.h - 26));
      if (w.ground[ty][tx] !== cfg.ground) continue;
      if (tx >= 184 && tx <= 236 && ty >= 128 && ty <= 172) continue;
      state.animals.push({
        uid: `an_${cfg.kind}_${placed}`, kind: cfg.kind, sprite: cfg.sprite,
        x: (tx + 0.5) * TILE_W, y: (ty + 0.5) * TILE_H,
        vx: 0, vy: 0, tvx: 0, tvy: 0, facingLeft: false,
        hp: cfg.hp, maxHp: cfg.hp, speed: cfg.speed, chaseSpeed: cfg.chaseSpeed,
        dmg: cfg.dmg, hostile: cfg.hostile, timid: Boolean(cfg.timid),
        farmable: Boolean(cfg.farmable), rideableCamel: Boolean(cfg.rideableCamel),
        tamed: false, penX: null, penY: null, produceTimer: 0,
        aggroTimer: 0, moveTimer: 50 + Math.floor(Math.random() * 90)
      });
      placed++;
    }
  });

  for (let i = 0; i < 14; i++) {
    state.birds.push({
      x: Math.random() * w.w * TILE_W, y: Math.random() * w.h * TILE_H,
      vx: 0.7 + Math.random() * 0.6, vy: (Math.random() - 0.5) * 0.25, wingPhase: Math.random() * 6
    });
  }

  revealFogAtTile(210, 150, 26);
}

function spawnMineFloorMonsters(levelNum) {
  const mW = 76, mH = 56;
  const list = [];
  const monCount = Math.min(18, 6 + Math.floor(levelNum * 1.4));
  // 5-уровневая Шахта: Эт.1–2 Пауки; Эт.3 Пауки + редкие Каменные Големы; Эт.4–5 Големы + Подземный Босс!
  for (let i = 0; i < monCount; i++) {
    const isGolem = levelNum === 3 ? (i < 2) : (levelNum >= 4 && i < Math.min(7, levelNum + 1));
    const kind = isGolem ? 'stone_golem' : 'cave_spider';
    const scale = 1 + (levelNum - 1) * 0.18;
    const hp = Math.round((isGolem ? 145 : 32) * scale);
    list.push({
      uid: `mon_m${levelNum}_${i}`, kind, sprite: kind,
      name: isGolem ? 'Каменный Голем' : 'Пещерный Паук',
      x: (6 + Math.floor(Math.random() * (mW - 12))) * TILE_W,
      y: (5 + Math.floor(Math.random() * (mH - 14))) * TILE_H,
      vx: 0, vy: 0, tvx: 0, tvy: 0, facingLeft: false,
      hp, maxHp: hp,
      speed: isGolem ? 1.45 : 2.15,
      dmg: Number(((isGolem ? 0.95 : 0.48) * (1 + (levelNum - 1) * 0.10)).toFixed(2)),
      moveTimer: 50
    });
  }
  // 4-й и 5-й уровни (и далее каждый 5-й) — Подземный Босс (mine_boss_marauder)!
  if (levelNum >= 4 && (levelNum <= 5 || levelNum % 5 === 0)) {
    const bossHp = Math.round(280 * (1 + (levelNum - 4) * 0.35));
    list.push({
      uid: `mon_m${levelNum}_boss`,
      kind: 'mine_boss_marauder',
      sprite: 'mine_boss_marauder',
      isBoss: true,
      name: `Подземный Босс-Мародёр (Эт.${levelNum})`,
      x: Math.floor(mW / 2) * TILE_W,
      y: 9 * TILE_H,
      vx: 0, vy: 0, tvx: 0, tvy: 0, facingLeft: false,
      hp: bossHp, maxHp: bossHp,
      speed: 1.7,
      dmg: Number((1.25 + levelNum * 0.06).toFixed(2)),
      moveTimer: 40
    });
  }
  return list;
}

function generateMineScene(levelNum) {
  const floorKey = `mine${levelNum}`;
  if (!scenes[floorKey]) {
    scenes[floorKey] = { w: 76, h: 56, ground: [], buildings: [], resources: [], npcs: [] };
  }
  generateMineFloor(floorKey, levelNum);
  return scenes[floorKey];
}

function generateMineFloor(floorKey, levelNum, explicitSeed = null) {
  if (!scenes[floorKey]) {
    scenes[floorKey] = { w: 76, h: 56, ground: [], buildings: [], resources: [], npcs: [] };
  }
  const baseSeed = explicitSeed !== null ? Number(explicitSeed) : (Number(state.worldSeed) || 133742);
  const rng = makeSeededRng(baseSeed + levelNum * 7919);

  const m = scenes[floorKey];
  m.ground = []; m.buildings = []; m.resources = []; m.npcs = [];
  if (!state.mineMonsters) state.mineMonsters = {};
  state.mineMonsters[floorKey] = [];

  const cx = Math.floor(m.w / 2); // 38
  const branchTopY = 16;
  const branchBotY = 34;

  for (let y = 0; y < m.h; y++) {
    const row = [];
    for (let x = 0; x < m.w; x++) {
      if (x <= 1 || y <= 1 || x >= m.w - 2 || y >= m.h - 2) {
        row.push(11);
      } else if (
        (x === cx && y >= 7 && y <= m.h - 6) ||
        (y === branchTopY && x >= 10 && x <= m.w - 11) ||
        (y === branchBotY && x >= 12 && x <= m.w - 13)
      ) {
        row.push(13);
      } else {
        row.push(8);
      }
    }
    m.ground.push(row);
  }

  // Подземные разломы (трещины/провалы, tile = 15): чередуем 2 варианта (ravine_land_one/two), нужно обходить или ПЕРЕПРЫГИВАТЬ!
  m.chasmMeta = {};
  const chasmCount = Math.min(8, 2 + levelNum);
  for (let c = 0; c < chasmCount; c++) {
    const horiz = rng() < 0.55;
    const len = 3 + Math.floor(rng() * 4);
    const sx = 6 + Math.floor(rng() * (m.w - 14));
    const sy = 6 + Math.floor(rng() * (m.h - 16));
    const variant = c % 2;
    for (let k = 0; k < len; k++) {
      const tx = horiz ? sx + k : sx;
      const ty = horiz ? sy : sy + k;
      if (tx <= 3 || ty <= 3 || tx >= m.w - 4 || ty >= m.h - 8) continue;
      if (m.ground[ty][tx] === 13) continue; // не рвём главные рельсы и лифт
      if (Math.abs(tx - cx) <= 2 && ty >= m.h - 10) continue;
      m.ground[ty][tx] = 15;
      m.chasmMeta[`${tx},${ty}`] = { dir: horiz ? 'h' : 'v', variant };
    }
  }

  m.buildings.push({ uid: `elev_${floorKey}`, type: 'elevator_pad', tx: cx - 1, ty: m.h - 6, w: 2, h: 2, label: 'Шахтный Лифт' });
  m.buildings.push({ uid: `trol_${floorKey}_1`, type: 'mine_trolley', tx: cx, ty: 12, w: 1, h: 1, label: '' });
  m.buildings.push({ uid: `trol_${floorKey}_2`, type: 'mine_trolley', tx: 18, ty: branchBotY, w: 1, h: 1, label: '' });

  // Сбалансированные сундуки шахты: 1–2 на этаж, 3–10 ед. руды или редкие расходники!
  const oreLow = 3 + Math.min(7, levelNum);
  const floorChests = [
    {
      uid: `mine_chest_${levelNum}_west`,
      type: 'chest_box',
      tx: 8, ty: branchTopY,
      label: `Сундук Штольни (Эт.${levelNum})`,
      loot: levelNum === 1
        ? { coal: 6, iron: 4, torches: 2 }
        : (levelNum === 2 ? { iron: 7, coal: 6, medkits: 1 } : { obsidian: 5, diamond: 3, iron: 6, medkits: 1 })
    }
  ];
  if (levelNum >= 2) {
    floorChests.push({
      uid: `mine_chest_${levelNum}_east`,
      type: 'rare_chest',
      tx: m.w - 9, ty: branchTopY,
      label: `Глубинный Тайник (Эт.${levelNum})`,
      loot: levelNum === 2
        ? { obsidian: 4, iron: 8, gold: 45 }
        : { diamond: Math.min(10, oreLow), ruby: 4, mithril: 3, gold: 65 }
    });
  }

  floorChests.forEach(ch => {
    m.buildings.push({ uid: ch.uid, type: ch.type, tx: ch.tx, ty: ch.ty, w: 1, h: 1, label: ch.label });
    if (!state.chestStorage[ch.uid]) state.chestStorage[ch.uid] = { ...ch.loot };
  });

  if (levelNum === 3) {
    m.buildings.push({ uid: 'rare_chest_mine_3', type: 'rare_chest', relicGrant: 'relic_mine', tx: cx, ty: 4, w: 1, h: 1, label: 'Редкий Сундук Бездны' });
    if (!state.chestStorage['rare_chest_mine_3']) {
      state.chestStorage['rare_chest_mine_3'] = { mithril: 6, ruby: 5, diamond: 5, gold: 120 };
    }
  }

  // 5-уровневая таблица руд Шахты (с 3-го этажа и ниже — также Морозные кристаллы!):
  // Эт.1: Камень + Уголь | Эт.2: Железо + Золото + Камень | Эт.3: Алмазы + Мифрил + Обсидиан + Морозные кристаллы
  // Эт.4: Рубины + Мифрил + Морозные кристаллы | Эт.5: Реликвии глубин + Рубины + Морозные кристаллы
  let pool;
  if (levelNum === 1) pool = ['rock', 'rock', 'mine_rock_pile', 'coal_rock', 'coal_rock', 'coal_rock'];
  else if (levelNum === 2) pool = ['rock', 'mine_rock_pile', 'iron_rock', 'iron_rock', 'gold_rock', 'gold_rock'];
  else if (levelNum === 3) pool = ['rock', 'diamond_rock', 'diamond_rock', 'mithril_rock', 'obsidian_rock', 'mine_crystal_vein', 'frost_crystal_node'];
  else if (levelNum === 4) pool = ['rock', 'ruby_rock', 'ruby_rock', 'mithril_rock', 'mithril_rock', 'mine_crystal_vein', 'frost_crystal_node'];
  else pool = ['rock', 'ruby_rock', 'ruby_rock', 'depth_relic_node', 'depth_relic_node', 'mine_crystal_vein', 'frost_crystal_node'];

  const isNearMineBuilding = (tx, ty) =>
    m.buildings.some(b => tx >= b.tx - 1 && tx <= b.tx + b.w && ty >= b.ty - 1 && ty <= b.ty + b.h);

  for (let i = 0; i < 185; i++) {
    const tx = 3 + Math.floor(rng() * (m.w - 6));
    const ty = 3 + Math.floor(rng() * (m.h - 9));
    if (m.ground[ty][tx] === 13 || m.ground[ty][tx] === 15) continue;
    if (Math.abs(tx - cx) <= 2 || Math.abs(ty - branchTopY) <= 1 || Math.abs(ty - branchBotY) <= 1) continue;
    if (isNearMineBuilding(tx, ty)) continue;
    if (m.resources.some(r => Math.abs(r.tx - tx) < 2 && Math.abs(r.ty - ty) < 2)) continue;
    const type = pool[Math.floor(rng() * pool.length)];
    const hp = Math.min(18, 4 + Math.floor(levelNum * 1.4));
    m.resources.push({ uid: `mres_${floorKey}_${i}`, type, tool: 'pickaxe', tx, ty, hp, maxHp: hp });
  }

  state.mineMonsters[floorKey] = spawnMineFloorMonsters(levelNum);
}

// Кровать и сундук ТОЛЬКО внутри Дома Героя; в остальных — интерьеры на весь экран
function buildInteriorRoom(bType) {
  const r = scenes.interior;
  r.ground = []; r.buildings = []; r.resources = []; r.npcs = [];
  for (let y = 0; y < r.h; y++) r.ground.push(new Array(r.w).fill(10));

  const bgKey = INTERIOR_BG_MAP[bType] || 'characters_hut_interior';
  ensureSpriteLoaded(bgKey);

  if (bType === 'house') {
    r.buildings.push(
      { uid: 'house_main_bed', type: 'bed_furniture', tx: 2, ty: 2, w: 2, h: 2, label: 'Кровать' },
      { uid: 'house_main_chest', type: 'chest_box', tx: 12, ty: 2, w: 1, h: 1, label: 'Личный Сундук' }
    );
    if (!state.chestStorage['house_main_chest']) state.chestStorage['house_main_chest'] = {};
  } else if (bType.startsWith('shop') || bType === 'base_shop') {
    r.npcs.push({ id: 'marcus', name: 'Купец Маркус', role: 'Торговец', sprite: 'dealer', x: 8 * TILE_W, y: 4.5 * TILE_H });
  } else if (bType.startsWith('hospital')) {
    r.npcs.push({ id: 'doctor', name: 'Лекарь Гиппократ', role: 'Целитель', sprite: 'doctor', x: 8 * TILE_W, y: 4.5 * TILE_H });
  } else if (bType === 'blacksmith' || bType === 'workshop') {
    r.npcs.push({ id: 'brutus', name: 'Кузнец Брут', role: 'Оружейник', sprite: 'blacksmith', x: 8 * TILE_W, y: 4.5 * TILE_H });
  } else if (bType === 'forester_hut') {
    r.npcs.push({ id: 'forester', name: 'Лесник', role: 'Охотник', sprite: 'forester', x: 8 * TILE_W, y: 4.8 * TILE_H });
  } else if (bType === 'warehouse') {
    r.buildings.push({ uid: 'b_loot_storage', type: 'chest_box', tx: 7, ty: 3, w: 1, h: 1, label: 'Склад Ресурсов' });
    if (!state.chestStorage['b_loot_storage']) state.chestStorage['b_loot_storage'] = {};
  } else if (bType === 'barracks') {
    r.npcs.push({ id: 'commander', name: 'Командир', role: 'Армия', sprite: 'unit_infantry', x: 8 * TILE_W, y: 4.6 * TILE_H });
  } else if (bType === 'hangar') {
    r.npcs.push({ id: 'mechanic', name: 'Инженер', role: 'Бронетехника', sprite: 'unit_armored_car', x: 8 * TILE_W, y: 5.0 * TILE_H });
  } else if (bType === 'ice_citadel') {
    r.buildings.push(
      { uid: 'chest_ice_citadel', type: 'rare_chest', relicGrant: 'relic_ice', tx: 11, ty: 3, w: 1, h: 1, label: 'Сокровищница Льда' }
    );
    if (!state.chestStorage['chest_ice_citadel']) {
      state.chestStorage['chest_ice_citadel'] = { mithril: 4, diamond: 4, coal: 20, gold: 120 };
    }
    r.npcs.push({ id: 'frost_keeper', name: 'Хранитель Льда', role: 'Северная Цитадель', sprite: 'snow_warrior_boss', x: 6 * TILE_W, y: 4.8 * TILE_H });
  } else if (bType === 'winter_hunter') {
    r.buildings.push(
      { uid: 'bed_winter_hunter', type: 'bed_furniture', tx: 2, ty: 3, w: 2, h: 2, label: 'Тёплая Постель' },
      { uid: 'chest_winter_hunter', type: 'chest_box', tx: 12, ty: 3, w: 1, h: 1, label: 'Припасы Охотника' }
    );
    if (!state.chestStorage['chest_winter_hunter']) {
      state.chestStorage['chest_winter_hunter'] = { arrows: 24, cookedMeat: 3, pumpkinSoup: 2, coal: 16 };
    }
    r.npcs.push({ id: 'winter_hunter_npc', name: 'Северный Охотник', role: 'Следопыт', sprite: 'forester', x: 8 * TILE_W, y: 4.8 * TILE_H });
  } else if (bType === 'caravan_tent') {
    r.buildings.push(
      { uid: 'chest_caravan_tent', type: 'chest_box', tx: 12, ty: 3, w: 1, h: 1, label: 'Сундук Каравана' }
    );
    if (!state.chestStorage['chest_caravan_tent']) {
      state.chestStorage['chest_caravan_tent'] = { gold: 90, sand: 18, strawberryPie: 2, steel: 8 };
    }
    r.npcs.push({ id: 'caravan_master', name: 'Караванщик Азиз', role: 'Купец Пустыни', sprite: 'wandering_merchant', x: 7.5 * TILE_W, y: 4.8 * TILE_H });
  } else if (bType === 'pyramid') {
    r.buildings.push(
      { uid: 'chest_pyramid', type: 'rare_chest', relicGrant: 'relic_desert', tx: 11, ty: 3, w: 1, h: 1, label: 'Саркофаг Фараона' }
    );
    if (!state.chestStorage['chest_pyramid']) {
      state.chestStorage['chest_pyramid'] = { gold: 180, mithril: 5, ruby: 4, diamond: 3 };
    }
    r.npcs.push({ id: 'pyramid_scribe', name: 'Жрец Песков', role: 'Великая Пирамида', sprite: 'desert_warrior_boss', x: 5.5 * TILE_W, y: 4.8 * TILE_H });
  } else if (bType === 'shamans_hut') {
    r.buildings.push(
      { uid: 'chest_shamans_hut', type: 'chest_box', tx: 12, ty: 3, w: 1, h: 1, label: 'Травы Шамана' }
    );
    if (!state.chestStorage['chest_shamans_hut']) {
      state.chestStorage['chest_shamans_hut'] = { medkits: 3, pumpkinSoup: 2, strawberryPie: 2, seed_palm: 4 };
    }
    r.npcs.push({ id: 'jungle_shaman', name: 'Шаман Джунглей', role: 'Целитель Духов', sprite: 'doctor', x: 7.5 * TILE_W, y: 4.8 * TILE_H });
  } else if (bType === 'jungle_temple') {
    r.buildings.push(
      { uid: 'chest_jungle_temple', type: 'rare_chest', relicGrant: 'relic_jungle', tx: 11, ty: 3, w: 1, h: 1, label: 'Алтарь Храма' }
    );
    if (!state.chestStorage['chest_jungle_temple']) {
      state.chestStorage['chest_jungle_temple'] = { ruby: 5, diamond: 4, obsidian: 6, gold: 150 };
    }
    r.npcs.push({ id: 'temple_keeper', name: 'Страж Храма', role: 'Древний Храм', sprite: 'jungle_warrior_boss', x: 5.5 * TILE_W, y: 4.8 * TILE_H });
  } else if (bType === 'alchemy_lab') {
    // Интерактивные станции внутри «Алхимической лаборатории» (совпадают с фоном alchemy_lab_interior.png!)
    r.buildings.push(
      { uid: 'alchemy_cauldron_station', type: 'alchemy_station', hiddenSprite: true, tx: 1.5, ty: 4.9, w: 2.0, h: 2.3, label: '🧪 Алхимический котёл' },
      { uid: 'alchemy_table_station', type: 'alchemy_station', hiddenSprite: true, tx: 4.0, ty: 5.9, w: 2.6, h: 2.0, label: '⚗️ Алхимический стол' }
    );
  }
}

function initAllScenes() {
  generateWorldScene();
  generateMineFloor('mine1', 1);
  generateMineFloor('mine2', 2);
  generateMineFloor('mine3', 3);
  generateMineFloor('mine4', 4);
  generateMineFloor('mine5', 5);
  buildInteriorRoom('house');
}

function clearLilyPadsInRect(tx, ty, w, h) {
  if (!state.lilyPads || !state.lilyPads.length) return;
  const x1 = tx * TILE_W - 10, y1 = ty * TILE_H - 10;
  const x2 = (tx + w) * TILE_W + 10, y2 = (ty + h) * TILE_H + 10;
  state.lilyPads = state.lilyPads.filter(lp => lp.x < x1 || lp.x > x2 || lp.y < y1 || lp.y > y2);
}

function hasBridgeAtTile(cur, tx, ty) {
  return cur.buildings.some(b => b.type === 'wooden_bridge' && tx >= b.tx && tx < b.tx + b.w && ty >= b.ty && ty < b.ty + b.h);
}

function isPointBlocked(wx, wy, radius = 12, isJumping = false, isBoat = false) {
  const cur = curSceneData();
  const minX = TILE_W * 1.1, maxX = (cur.w - 1.1) * TILE_W;
  const minY = state.scene === 'interior' ? TILE_H * 1.8 : TILE_H * 1.1;
  const maxY = state.scene === 'interior' ? (cur.h - 0.5) * TILE_H : (cur.h - 1.1) * TILE_H;
  if (wx < minX || wx > maxX || wy < minY || wy > maxY) return true;

  const tx = Math.floor(wx / TILE_W), ty = Math.floor(wy / TILE_H);
  const g = cur.ground[ty] && cur.ground[ty][tx];
  if (isBoat) return g !== 2 && g !== 14;
  if (state.scene === 'interior') {
    // Корректные коллизии стен и мебели внутри интерьеров (с проходом к выходу внизу по центру!)
    const wallLeft = TILE_W * 1.45;
    const wallRight = (cur.w - 1.45) * TILE_W;
    const wallTop = state.interiorType === 'alchemy_lab' ? TILE_H * 3.05 : TILE_H * 2.15;
    const inExitCorridor = wx >= 6.4 * TILE_W && wx <= 9.6 * TILE_W;
    const wallBottom = inExitCorridor ? (cur.h - 0.65) * TILE_H : (cur.h - 1.35) * TILE_H;
    if (wx < wallLeft || wx > wallRight || wy < wallTop || wy > wallBottom) return true;
    // Специальные коллизии перегонных аппаратов, прилавка и стеллажей в Алхимической лаборатории
    if (state.interiorType === 'alchemy_lab') {
      const labBoxes = [
        [1.4, 2.0, 5.5, 3.6],   // Верхний левый перегонный аппарат
        [10.7, 2.0, 14.6, 5.3], // Правая стойка алхимика
        [10.8, 6.5, 14.6, 10.3],// Нижние правые стеллажи с зельями
        [1.4, 7.8, 3.4, 10.4]   // Бочки и дрова в левом нижнем углу
      ];
      for (const [x1, y1, x2, y2] of labBoxes) {
        if (wx + radius > x1 * TILE_W && wx - radius < x2 * TILE_W && wy + radius > y1 * TILE_H && wy - radius < y2 * TILE_H) {
          return true;
        }
      }
    }
    for (const b of cur.buildings) {
      const bx1 = b.tx * TILE_W + 4, by1 = b.ty * TILE_H + 6;
      const bx2 = (b.tx + b.w) * TILE_W - 4, by2 = (b.ty + b.h) * TILE_H - 4;
      if (wx + radius > bx1 && wx - radius < bx2 && wy + radius > by1 && wy - radius < by2) return true;
    }
    return false;
  }
  if (isMineScene() && g === 11) return true;
  if ((g === 2 || g === 14) && !hasBridgeAtTile(cur, tx, ty)) return true;
  // Наземный овраг (tile = 12): пешком нельзя без моста, но ВЕРХОМ НА СКАКУНЕ можно перепрыгнуть!
  if (g === 12 && !hasBridgeAtTile(cur, tx, ty)) {
    const canHorseLeap = Boolean(isJumping && typeof state !== 'undefined' && state.isMounted);
    if (!canHorseLeap) return true;
  }
  // Подземный разлом (tile = 15): нельзя пройти пешком, но МОЖНО перепрыгнуть!
  if (g === 15 && !isJumping) return true;

  for (const b of cur.buildings) {
    if (b.type === 'wooden_bridge' || b.type === 'rails_track' || b.type === 'elevator_pad' || b.type === 'trap_spikes' || b.type === 'trap_minefield') continue;
    const isFenceType = b.type === 'fence' || b.type === 'stone_wall' || b.type === 'green_fence';
    if (isFenceType) {
      // Заборы непроходимы по всей текстуре пешком и для врагов, но игрок может их перепрыгнуть (isJumping)!
      if (isJumping) continue;
      const fx1 = b.tx * TILE_W, fy1 = b.ty * TILE_H;
      const fx2 = (b.tx + b.w) * TILE_W, fy2 = (b.ty + b.h) * TILE_H;
      if (wx + radius > fx1 && wx - radius < fx2 && wy + radius > fy1 && wy - radius < fy2) return true;
      continue;
    }
    const bx1 = b.tx * TILE_W + 4, by1 = b.ty * TILE_H + 8;
    const bx2 = (b.tx + b.w) * TILE_W - 4, by2 = (b.ty + b.h) * TILE_H - 4;
    if (wx + radius > bx1 && wx - radius < bx2 && wy + radius > by1 && wy - radius < by2) return true;
  }

  if (!isJumping) {
    for (const r of cur.resources) {
      if (Math.hypot(wx - (r.tx + 0.5) * TILE_W, wy - (r.ty + 0.72) * TILE_H) < radius + 12) return true;
    }
  }
  return false;
}

function canPlaceBuildingStrict(tx, ty, w, h, ignoreUid = null, isBridge = false, isRail = false) {
  const cur = curSceneData();
  if (tx < 2 || ty < 2 || tx + w >= cur.w - 2 || ty + h >= cur.h - 2) return { ok: false, reason: t('place.edge') };

  let hasWaterOrRavine = false;
  for (let y = ty; y < ty + h; y++) {
    for (let x = tx; x < tx + w; x++) {
      const g = cur.ground[y] && cur.ground[y][x];
      if (isBridge) { if (g === 2 || g === 12 || g === 14) hasWaterOrRavine = true; }
      else if (isRail) { if ((g === 2 || g === 12 || g === 14) && !hasBridgeAtTile(cur, x, y)) return { ok: false, reason: t('place.need_bridge') }; }
      else { if (g === 2 || g === 12 || g === 14) return { ok: false, reason: t('place.no_water') }; }
    }
  }
  if (isBridge && !hasWaterOrRavine) return { ok: false, reason: t('place.bridge_only_water') };

  for (const b of cur.buildings) {
    if (b.uid === ignoreUid) continue;
    if (isRail && b.type === 'wooden_bridge') continue;
    if (tx < b.tx + b.w && tx + w > b.tx && ty < b.ty + b.h && ty + h > b.ty) return { ok: false, reason: t('place.occupied') };
  }
  if (!isBridge && !isRail && state.scene === 'world' && Array.isArray(state.baseSlots)) {
    for (const sl of state.baseSlots) {
      if (!sl.buildingUid && tx < sl.tx + sl.w && tx + w > sl.tx && ty < sl.ty + sl.h && ty + h > sl.ty) {
        return { ok: false, reason: t('place.reserved_slot') };
      }
    }
  }
  if (!isBridge && !isRail) {
    for (const r of cur.resources) {
      if (r.tx >= tx && r.tx < tx + w && r.ty >= ty && r.ty < ty + h) return { ok: false, reason: t('place.clear_res') };
    }
  }
  return { ok: true };
}

function isTileWalkableForUnit(cur, tx, ty) {
  if (tx < 2 || ty < 2 || tx >= cur.w - 2 || ty >= cur.h - 2) return false;
  const g = cur.ground[ty] && cur.ground[ty][tx];
  if ((g === 2 || g === 12 || g === 14) && !hasBridgeAtTile(cur, tx, ty)) return false;
  if (g === 15) return false;
  if (isMineScene() && g === 11) return false;
  for (const b of cur.buildings) {
    if (b.type === 'wooden_bridge' || b.type === 'rails_track' || b.type === 'elevator_pad' || b.type === 'trap_spikes' || b.type === 'trap_minefield') continue;
    if (tx >= b.tx && tx < b.tx + b.w && ty >= b.ty && ty < b.ty + b.h) return false;
  }
  for (const r of cur.resources) { if (r.tx === tx && r.ty === ty) return false; }
  return true;
}

function computeSmartUnitPath(startWx, startWy, goalWx, goalWy, maxSteps = 240) {
  const cur = curSceneData();
  const sx = Math.floor(startWx / TILE_W), sy = Math.floor(startWy / TILE_H);
  let gx = Math.floor(goalWx / TILE_W), gy = Math.floor(goalWy / TILE_H);

  const totalDist = Math.hypot(gx - sx, gy - sy);
  if (totalDist > 22) {
    const bridges = cur.buildings.filter(b => b.type === 'wooden_bridge');
    let bestBridge = null, bestScore = Infinity;
    for (const br of bridges) {
      const bx = br.tx + Math.floor(br.w / 2), by = br.ty + Math.floor(br.h / 2);
      const dToBridge = Math.hypot(bx - sx, by - sy), dBridgeToGoal = Math.hypot(gx - bx, gy - by);
      if (dToBridge > 2 && dToBridge < 26 && dBridgeToGoal < totalDist) {
        const sc = dToBridge + dBridgeToGoal;
        if (sc < bestScore) { bestScore = sc; bestBridge = { x: bx, y: by }; }
      }
    }
    if (bestBridge) { gx = bestBridge.x; gy = bestBridge.y; }
    else { gx = Math.round(sx + ((gx - sx) / totalDist) * 18); gy = Math.round(sy + ((gy - sy) / totalDist) * 18); }
  }

  const startKey = `${sx},${sy}`;
  const open = [{ x: sx, y: sy, g: 0, f: Math.abs(gx - sx) + Math.abs(gy - sy) }];
  const cameFrom = {}, gScore = { [startKey]: 0 }, closed = new Set();
  let bestNode = open[0], bestH = Math.abs(gx - sx) + Math.abs(gy - sy), steps = 0;

  while (open.length > 0 && steps < maxSteps) {
    steps++;
    let minIdx = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[minIdx].f) minIdx = i;
    const curNode = open.splice(minIdx, 1)[0];
    const ck = `${curNode.x},${curNode.y}`;
    if (closed.has(ck)) continue;
    closed.add(ck);

    const hCur = Math.abs(gx - curNode.x) + Math.abs(gy - curNode.y);
    if (hCur < bestH) { bestH = hCur; bestNode = curNode; }
    if (hCur <= 1) { bestNode = curNode; break; }

    const dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]];
    for (const [dx, dy] of dirs) {
      const nx = curNode.x + dx, ny = curNode.y + dy, nk = `${nx},${ny}`;
      if (closed.has(nk) || !isTileWalkableForUnit(cur, nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!isTileWalkableForUnit(cur, curNode.x + dx, curNode.y) || !isTileWalkableForUnit(cur, curNode.x, curNode.y + dy))) continue;
      const ng = curNode.g + (dx !== 0 && dy !== 0 ? 1.41 : 1);
      if (gScore[nk] === undefined || ng < gScore[nk]) {
        gScore[nk] = ng; cameFrom[nk] = curNode;
        open.push({ x: nx, y: ny, g: ng, f: ng + Math.hypot(gx - nx, gy - ny) });
      }
    }
  }

  const path = [];
  let trace = bestNode;
  while (trace && !(trace.x === sx && trace.y === sy)) {
    path.unshift({ x: (trace.x + 0.5) * TILE_W, y: (trace.y + 0.5) * TILE_H });
    trace = cameFrom[`${trace.x},${trace.y}`];
  }
  return path;
}