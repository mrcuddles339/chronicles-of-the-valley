// =========================================================================
// BOT/V18_ROUTES.JS — СЕРВЕРНЫЕ МОДУЛИ V18:
// 1. Валюта «Монеты Долины» (valley_coins), Монетный пресс (лимит 4/сутки UTC, 30 мин)
// 2. «Заказы Долины» (4 контракта под уровень Печи, обновление 2ч / слот 30м)
// 3. «Ларец коллекционера» (обновление раз в 24ч, покупка строго за Монеты Долины)
// 4. Расширение витрины Рынка до 10 платных слотов за Telegram Stars (XTR)
// 5. Реальные набеги в стиле Clash of Clans (загрузка реальной базы, сохранение разрушений)
// 6. Синхронизация погоды из Админ-панели через Socket.io + мульти-админ (ADMIN_IDS)
// =========================================================================

'use strict';

function getAdminIdsList() {
  return String(process.env.ADMIN_TG_ID || process.env.ADMIN_ID || '')
    .split(',')
    .map(id => id.trim())
    .filter(Boolean);
}

function getTodayUtcResetTs(now = Date.now()) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0);
}

const PAID_SLOT_STARS_PRICES = [15, 20, 25, 30, 35, 45, 55, 65, 80, 100]; // Максимум 10 платных слотов!

function generateValleyOrdersForFurnace(furnaceLv = 1, seedBase = Date.now()) {
  const fLv = Math.max(1, Math.min(10, Number(furnaceLv || 1)));
  const templates = [
    { minLv: 1, customer: 'farm_elder',   need: { wheat: 8, bread: 2 },                              coins: 75,  xp: 25, bpChance: 0.08 },
    { minLv: 1, customer: 'lumber_guild', need: { wood: 14, stone: 10 },                             coins: 85,  xp: 28, bpChance: 0.10 },
    { minLv: 1, customer: 'miner_clan',   need: { coal: 10, iron: 6 },                               coins: 95,  xp: 30, bpChance: 0.12 },
    { minLv: 1, customer: 'hunter_camp',  need: { rawMeat: 5, carrot: 6 },                           coins: 90,  xp: 28, bpChance: 0.10 },
    { minLv: 2, customer: 'desert_carav', need: { res_quartz_sand: 6, res_berries: 6 },              coins: 130, xp: 36, bpChance: 0.15 },
    { minLv: 2, customer: 'rope_maker',   need: { mat_rope: 3, res_tree_resin: 4 },                  coins: 145, xp: 38, bpChance: 0.16 },
    { minLv: 3, customer: 'tavern_chef',  need: { food_hearty_stew: 3, mat_tanned_leather: 2 },      coins: 185, xp: 45, bpChance: 0.22 },
    { minLv: 3, customer: 'glass_smith',  need: { mat_glass: 3, res_cactus_juice: 4 },               coins: 195, xp: 48, bpChance: 0.22 },
    { minLv: 4, customer: 'north_fort',   need: { res_frost_crystal: 3, steel: 6 },                  coins: 240, xp: 55, bpChance: 0.28 },
    { minLv: 5, customer: 'war_smith',    need: { item_repair_kit: 2, ammo_fire_arrows: 10 },        coins: 280, xp: 65, bpChance: 0.30 },
    { minLv: 7, customer: 'alch_order',   need: { potion_healing_elixir: 2, potion_energy_brew: 1 }, coins: 390, xp: 85, bpChance: 0.38 }
  ];
  const eligible = templates.filter(t => t.minLv <= fLv);
  const pool = eligible.length >= 4 ? eligible : templates.slice(0, 4);
  const out = [];
  const used = new Set();
  for (let i = 0; i < 4; i++) {
    let idx = Math.abs(Math.floor((seedBase / 997 + i * 7 + fLv * 3))) % pool.length;
    let tries = 0;
    while (used.has(idx) && tries < pool.length) { idx = (idx + 1) % pool.length; tries++; }
    used.add(idx);
    const tpl = pool[idx];
    const scale = 1 + Math.max(0, fLv - tpl.minLv) * 0.12;
    const needScaled = {};
    for (const [k, v] of Object.entries(tpl.need)) {
      needScaled[k] = Math.max(1, Math.round(v * (fLv >= 4 ? Math.min(1.6, scale) : 1)));
    }
    out.push({
      slotIdx: i,
      id: `ord_${seedBase}_${i}`,
      customer: tpl.customer,
      need: needScaled,
      coins: Math.round(tpl.coins * Math.min(1.65, scale)),
      xp: Math.round(tpl.xp * Math.min(1.5, scale)),
      bpChance: tpl.bpChance,
      cooldownUntil: 0
    });
  }
  return out;
}

function buildDailyCollectorShop(dayKey) {
  return {
    dayKey,
    refreshAt: getTodayUtcResetTs() + 24 * 3600 * 1000,
    boughtIds: [],
    items: [
      { id: 'horse_skin_black',    kind: 'horse_skin', value: 'black',   icon: 'horse_skin_black',   priceCoins: 350 },
      { id: 'horse_skin_white',    kind: 'horse_skin', value: 'white',   icon: 'horse_skin_white',   priceCoins: 420 },
      { id: 'decor_fountain',      kind: 'decor',      value: 'decor_fountain', icon: 'decor_fountain', priceCoins: 240 },
      { id: 'decor_statue',        kind: 'decor',      value: 'decor_statue',   icon: 'decor_statue',   priceCoins: 290 },
      { id: 'seed_golden_apple_3', kind: 'item',       value: 'seed_golden_apple', qty: 3, icon: 'seed_golden_apple', priceCoins: 180 },
      { id: 'warehouse_expand',    kind: 'warehouse',  value: 1,         icon: 'warehouse_lv2',      priceCoins: 260 }
    ]
  };
}

function registerV18Routes({ app, db, io, requireAuth, requireAdminSession, telegramBot, safeJsonParse, broadcastServerFeed }) {
  const ADMIN_IDS = getAdminIdsList();

  // =========================================================================
  // 1. МИГРАЦИИ SQLITE V18 (СТРОГО ПО ТЗ)
  // =========================================================================
  const V18_COLS = [
    'valley_coins INTEGER NOT NULL DEFAULT 100',
    'daily_mints_used INTEGER NOT NULL DEFAULT 0',
    'last_mint_reset_at INTEGER NOT NULL DEFAULT 0',
    'mint_finish_at INTEGER NOT NULL DEFAULT 0',
    "active_orders_json TEXT NOT NULL DEFAULT '[]'",
    'orders_refresh_at INTEGER NOT NULL DEFAULT 0',
    "collector_shop_json TEXT NOT NULL DEFAULT '{}'",
    'paid_market_slots INTEGER NOT NULL DEFAULT 0',
    'unlocked_horse_skins TEXT NOT NULL DEFAULT \'["default"]\'',
    "active_horse_skin TEXT NOT NULL DEFAULT 'default'",
    "equipped_armor TEXT NOT NULL DEFAULT 'none'",
    "equipped_helmet TEXT NOT NULL DEFAULT 'none'",
    "equipped_horse_armor TEXT NOT NULL DEFAULT 'none'",
    'furnace_tempered INTEGER NOT NULL DEFAULT 0',
    "damaged_buildings_json TEXT NOT NULL DEFAULT '[]'",
    'warehouse_bonus_slots INTEGER NOT NULL DEFAULT 0'
  ];
  for (const col of V18_COLS) {
    try { db.exec(`ALTER TABLE players ADD COLUMN ${col}`); } catch {}
  }

  // Помечаем ВСЕХ админов из ADMIN_IDS флагом is_admin = 1
  for (const aid of ADMIN_IDS) {
    try {
      db.prepare('UPDATE players SET is_admin = 1 WHERE telegram_id = ? OR user_id = ?').run(aid, `tg_${aid}`);
    } catch {}
  }

  // Глобальное состояние погоды мира (синхронизируется через Socket.io всем игрокам!)
  let activeWorldWeather = 'sunny';
  const VALID_WEATHERS = new Set(['sunny', 'rain', 'snow', 'storm', 'fog']);

  function getOrResetDailyMints(row) {
    const todayTs = getTodayUtcResetTs();
    if (Number(row.last_mint_reset_at || 0) < todayTs) {
      db.prepare('UPDATE players SET daily_mints_used = 0, last_mint_reset_at = ? WHERE user_id = ?').run(todayTs, row.user_id);
      return { used: 0, resetAt: todayTs };
    }
    return { used: Number(row.daily_mints_used || 0), resetAt: Number(row.last_mint_reset_at || todayTs) };
  }

  function getOrRefreshOrders(row) {
    const now = Date.now();
    let orders = safeJsonParse(row.active_orders_json, []);
    let refreshAt = Number(row.orders_refresh_at || 0);
    if (!Array.isArray(orders) || orders.length < 4 || refreshAt <= now) {
      orders = generateValleyOrdersForFurnace(row.furnace_lv || 1, now);
      refreshAt = now + 2 * 3600 * 1000; // обновление доски каждые 2 часа
      db.prepare('UPDATE players SET active_orders_json = ?, orders_refresh_at = ? WHERE user_id = ?')
        .run(JSON.stringify(orders), refreshAt, row.user_id);
    }
    return { orders, refreshAt };
  }

  function getOrRefreshCollector(row) {
    const dayKey = new Date().toISOString().slice(0, 10);
    let shop = safeJsonParse(row.collector_shop_json, null);
    if (!shop || shop.dayKey !== dayKey || !Array.isArray(shop.items) || shop.items.length === 0) {
      shop = buildDailyCollectorShop(dayKey);
      db.prepare('UPDATE players SET collector_shop_json = ? WHERE user_id = ?')
        .run(JSON.stringify(shop), row.user_id);
    }
    return shop;
  }

  // =========================================================================
  // 2. ПОГОДА МИРА (ИСПРАВЛЕНИЕ АДМИНСКОГО ПЕРЕКЛЮЧАТЕЛЯ + SOCKET.IO)
  // =========================================================================
  app.get('/api/world/weather', (req, res) => {
    res.json({ ok: true, weather: activeWorldWeather });
  });

  app.post('/api/admin/weather', requireAuth, requireAdminSession, (req, res) => {
    const w = String(req.body?.weather || '').trim().toLowerCase();
    if (!VALID_WEATHERS.has(w)) {
      return res.status(400).json({ ok: false, error: 'Unsupported weather type' });
    }
    activeWorldWeather = w;
    io.emit('world:weather', { weather: activeWorldWeather, changedAt: Date.now() });
    if (typeof broadcastServerFeed === 'function') {
      broadcastServerFeed(`🌤️ Погода в Долине изменена: ${w}`, '🌤️');
    }
    res.json({ ok: true, weather: activeWorldWeather });
  });

  // Админские V18-действия (+10 000 Монет Долины, Обновить Ларец и Заказы, Починить все здания)
  app.post('/api/admin/v18-action', requireAuth, requireAdminSession, (req, res) => {
    const action = String(req.body?.action || '');
    const now = Date.now();
    if (action === 'grant_valley_coins') {
      db.prepare('UPDATE players SET valley_coins = COALESCE(valley_coins, 0) + 10000, updated_at = ? WHERE user_id = ?')
        .run(now, req.auth.userId);
      const row = db.prepare('SELECT valley_coins FROM players WHERE user_id = ?').get(req.auth.userId);
      return res.json({ ok: true, valleyCoins: Number(row?.valley_coins || 10000) });
    }
    if (action === 'refresh_orders_collector') {
      const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
      const orders = generateValleyOrdersForFurnace(row?.furnace_lv || 1, now + Math.floor(Math.random() * 9999));
      const refreshAt = now + 2 * 3600 * 1000;
      const shop = buildDailyCollectorShop(new Date(now).toISOString().slice(0, 10));
      shop.boughtIds = [];
      db.prepare('UPDATE players SET active_orders_json = ?, orders_refresh_at = ?, collector_shop_json = ?, daily_mints_used = 0, mint_finish_at = 0 WHERE user_id = ?')
        .run(JSON.stringify(orders), refreshAt, JSON.stringify(shop), req.auth.userId);
      return res.json({ ok: true, orders, ordersRefreshAt: refreshAt, collectorShop: shop });
    }
    if (action === 'repair_all_buildings') {
      const row = db.prepare('SELECT buildings_json FROM players WHERE user_id = ?').get(req.auth.userId);
      const blds = safeJsonParse(row?.buildings_json, []).map(b => ({
        ...b, isDamaged: false, isConstructing: false, buildFinishAt: 0, hp: b.maxHp || 650
      }));
      db.prepare("UPDATE players SET buildings_json = ?, damaged_buildings_json = '[]', updated_at = ? WHERE user_id = ?")
        .run(JSON.stringify(blds), now, req.auth.userId);
      return res.json({ ok: true, buildings: blds });
    }
    res.status(400).json({ ok: false, error: 'Unknown admin action' });
  });

  // =========================================================================
  // 3. ЭКОНОМИКА «МОНЕТЫ ДОЛИНЫ», МОНЕТНЫЙ ПРЕСС, ЗАКАЗЫ И ЛАРЕЦ КОЛЛЕКЦИОНЕРА
  // =========================================================================
  app.get('/api/economy/state', requireAuth, (req, res) => {
    const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
    const mints = getOrResetDailyMints(row);
    const { orders, refreshAt } = getOrRefreshOrders(row);
    const collectorShop = getOrRefreshCollector(row);
    const paidSlots = Math.max(0, Math.min(10, Number(row.paid_market_slots || 0)));
    res.json({
      ok: true,
      valleyCoins: Number(row.valley_coins ?? 100),
      dailyMintsUsed: mints.used,
      dailyMintsMax: 4,
      mintFinishAt: Number(row.mint_finish_at || 0),
      orders,
      ordersRefreshAt: refreshAt,
      collectorShop,
      paidMarketSlots: paidSlots,
      maxPaidMarketSlots: 10,
      nextPaidSlotStars: paidSlots < 10 ? PAID_SLOT_STARS_PRICES[paidSlots] : null,
      unlockedHorseSkins: safeJsonParse(row.unlocked_horse_skins, ['default']),
      activeHorseSkin: row.active_horse_skin || 'default',
      equippedArmor: row.equipped_armor || 'none',
      equippedHelmet: row.equipped_helmet || 'none',
      equippedHorseArmor: row.equipped_horse_armor || 'none',
      furnaceTempered: Boolean(Number(row.furnace_tempered || 0) === 1 || Number(row.furnace_star || 0) >= 1),
      damagedBuildings: safeJsonParse(row.damaged_buildings_json, []),
      warehouseBonusSlots: Number(row.warehouse_bonus_slots || 0),
      weather: activeWorldWeather
    });
  });

  // Запуск чеканки в Монетном прессе (1x Золотой слиток + 2x Уголь -> 50 Монет Долины, 30 мин, макс 4/сутки UTC)
  app.post('/api/coin-press/start', requireAuth, (req, res) => {
    const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
    const now = Date.now();
    const mints = getOrResetDailyMints(row);
    if (mints.used >= 4) {
      return res.status(400).json({ ok: false, error: 'Daily mint limit reached (4/4 UTC)' });
    }
    if (Number(row.mint_finish_at || 0) > now) {
      return res.status(400).json({ ok: false, error: 'Coin press is already minting' });
    }
    const finishAt = now + 30 * 60 * 1000;
    db.prepare('UPDATE players SET daily_mints_used = ?, mint_finish_at = ?, updated_at = ? WHERE user_id = ?')
      .run(mints.used + 1, finishAt, now, req.auth.userId);
    res.json({ ok: true, dailyMintsUsed: mints.used + 1, dailyMintsMax: 4, mintFinishAt: finishAt });
  });

  app.post('/api/coin-press/claim', requireAuth, (req, res) => {
    const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
    const now = Date.now();
    const finishAt = Number(row.mint_finish_at || 0);
    if (!finishAt || finishAt > now) {
      return res.status(400).json({ ok: false, error: 'Minting not finished yet' });
    }
    const nextCoins = Number(row.valley_coins ?? 100) + 50;
    db.prepare('UPDATE players SET valley_coins = ?, mint_finish_at = 0, updated_at = ? WHERE user_id = ?')
      .run(nextCoins, now, req.auth.userId);
    res.json({ ok: true, gained: 50, valleyCoins: nextCoins });
  });

  // Выполнение заказа на доске «Заказы Долины»
  app.post('/api/orders/complete', requireAuth, (req, res) => {
    const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
    const slotIdx = Number(req.body?.slotIdx);
    const now = Date.now();
    const { orders, refreshAt } = getOrRefreshOrders(row);
    const order = orders[slotIdx];
    if (!order || (order.cooldownUntil || 0) > now) {
      return res.status(400).json({ ok: false, error: 'Order not available' });
    }
    const coinsReward = Math.max(20, Number(order.coins || 80));
    const xpReward = Math.max(10, Number(order.xp || 25));
    const gotBlueprint = Math.random() < Number(order.bpChance || 0.1);
    const nextCoins = Number(row.valley_coins ?? 100) + coinsReward;

    // Генерируем новый заказ в этот слот с коротким кулдауном 3 мин
    const freshList = generateValleyOrdersForFurnace(row.furnace_lv || 1, now + slotIdx * 1337);
    orders[slotIdx] = { ...freshList[slotIdx % freshList.length], slotIdx, cooldownUntil: now + 3 * 60 * 1000 };

    db.prepare('UPDATE players SET valley_coins = ?, xp = xp + ?, active_orders_json = ?, updated_at = ? WHERE user_id = ?')
      .run(nextCoins, xpReward, JSON.stringify(orders), now, req.auth.userId);
    res.json({
      ok: true,
      valleyCoins: nextCoins,
      gainedCoins: coinsReward,
      gainedXp: xpReward,
      gotBlueprint,
      orders,
      ordersRefreshAt: refreshAt
    });
  });

  // Обновление отдельного слота заказов (кулдаун 30 мин)
  app.post('/api/orders/refresh', requireAuth, (req, res) => {
    const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
    const slotIdx = req.body?.slotIdx;
    const now = Date.now();
    const { orders, refreshAt } = getOrRefreshOrders(row);
    if (typeof slotIdx === 'number' && orders[slotIdx]) {
      if ((orders[slotIdx].slotRefreshCd || 0) > now) {
        return res.status(400).json({ ok: false, error: 'Slot refresh on 30m cooldown' });
      }
      const fresh = generateValleyOrdersForFurnace(row.furnace_lv || 1, now + Math.floor(Math.random() * 99999));
      orders[slotIdx] = { ...fresh[0], slotIdx, cooldownUntil: 0, slotRefreshCd: now + 30 * 60 * 1000 };
      db.prepare('UPDATE players SET active_orders_json = ? WHERE user_id = ?').run(JSON.stringify(orders), req.auth.userId);
      return res.json({ ok: true, orders, ordersRefreshAt: refreshAt });
    }
    if (refreshAt > now) {
      return res.status(400).json({ ok: false, error: 'Board refresh not ready yet' });
    }
    const freshAll = generateValleyOrdersForFurnace(row.furnace_lv || 1, now);
    const nextRef = now + 2 * 3600 * 1000;
    db.prepare('UPDATE players SET active_orders_json = ?, orders_refresh_at = ? WHERE user_id = ?')
      .run(JSON.stringify(freshAll), nextRef, req.auth.userId);
    res.json({ ok: true, orders: freshAll, ordersRefreshAt: nextRef });
  });

  // Покупка в «Ларце коллекционера» (СТРОГО за Монеты Долины!)
  app.post('/api/collector/buy', requireAuth, (req, res) => {
    const itemId = String(req.body?.itemId || '');
    const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
    const shop = getOrRefreshCollector(row);
    const item = shop.items.find(x => x.id === itemId);
    if (!item) return res.status(404).json({ ok: false, error: 'Item not found' });
    if ((shop.boughtIds || []).includes(itemId)) return res.status(400).json({ ok: false, error: 'Already bought today' });

    const curCoins = Number(row.valley_coins ?? 100);
    if (curCoins < item.priceCoins) {
      return res.status(400).json({ ok: false, error: 'Not enough Valley Coins' });
    }
    const nextCoins = curCoins - item.priceCoins;
    shop.boughtIds = [...(shop.boughtIds || []), itemId];

    let skins = safeJsonParse(row.unlocked_horse_skins, ['default']);
    let activeSkin = row.active_horse_skin || 'default';
    let whBonus = Number(row.warehouse_bonus_slots || 0);

    if (item.kind === 'horse_skin') {
      if (!skins.includes(item.value)) skins.push(item.value);
      activeSkin = item.value;
    } else if (item.kind === 'warehouse') {
      whBonus += 1;
    }

    db.prepare(`
      UPDATE players SET valley_coins = ?, collector_shop_json = ?, unlocked_horse_skins = ?, active_horse_skin = ?, warehouse_bonus_slots = ?, updated_at = ?
      WHERE user_id = ?
    `).run(nextCoins, JSON.stringify(shop), JSON.stringify(skins), activeSkin, whBonus, Date.now(), req.auth.userId);

    res.json({
      ok: true,
      item,
      valleyCoins: nextCoins,
      collectorShop: shop,
      unlockedHorseSkins: skins,
      activeHorseSkin: activeSkin,
      warehouseBonusSlots: whBonus
    });
  });

  // Сохранение экипировки Paper Doll (броня, шлем, скин коня, броня коня)
  app.post('/api/gear/equip', requireAuth, (req, res) => {
    const b = req.body || {};
    const validArmors = new Set(['none', 'leather', 'iron', 'obsidian', 'mithril']);
    const validHelmets = new Set(['none', 'leather', 'iron', 'mithril']);
    const validHorseArmors = new Set(['none', 'iron', 'mithril']);
    const validSkins = new Set(['default', 'black', 'white']);
    const row = db.prepare('SELECT equipped_armor, equipped_helmet, equipped_horse_armor, active_horse_skin FROM players WHERE user_id = ?').get(req.auth.userId);

    const eqArmor = validArmors.has(b.equippedArmor) ? b.equippedArmor : (row?.equipped_armor || 'none');
    const eqHelmet = validHelmets.has(b.equippedHelmet) ? b.equippedHelmet : (row?.equipped_helmet || 'none');
    const eqHArmor = validHorseArmors.has(b.equippedHorseArmor) ? b.equippedHorseArmor : (row?.equipped_horse_armor || 'none');
    const hSkin = validSkins.has(b.activeHorseSkin) ? b.activeHorseSkin : (row?.active_horse_skin || 'default');

    db.prepare(`
      UPDATE players SET equipped_armor = ?, equipped_helmet = ?, equipped_horse_armor = ?, active_horse_skin = ?, updated_at = ?
      WHERE user_id = ?
    `).run(eqArmor, eqHelmet, eqHArmor, hSkin, Date.now(), req.auth.userId);
    res.json({ ok: true, equippedArmor: eqArmor, equippedHelmet: eqHelmet, equippedHorseArmor: eqHArmor, activeHorseSkin: hSkin });
  });

  // =========================================================================
  // 4. РЕАЛЬНЫЕ НАБЕГИ В СТИЛЕ CLASH OF CLANS (ЗАГРУЗКА БАЗЫ + СОХРАНЕНИЕ РАЗРУШЕНИЙ)
  // =========================================================================
  app.get('/api/pvp/raid-base/:targetUserId', requireAuth, (req, res) => {
    const tid = String(req.params.targetUserId || '').trim();
    if (!tid || tid === req.auth.userId) return res.status(400).json({ ok: false, error: 'Invalid raid target' });
    const def = db.prepare('SELECT * FROM players WHERE user_id = ?').get(tid);
    if (!def) return res.status(404).json({ ok: false, error: 'Defender not found' });
    const now = Date.now();
    if ((def.shield_until || 0) > now) {
      return res.status(400).json({ ok: false, error: 'Target base is protected by Peace Shield' });
    }
    const blds = safeJsonParse(def.buildings_json, []);
    const fallbackBuildings = blds.length > 0 ? blds : [
      { uid: 'def_furnace', type: 'central_furnace', level: Math.max(1, def.furnace_lv || 1), isPlayerOwned: true, tx: 209, ty: 148, w: 3, h: 3 },
      { uid: 'def_mine', type: 'base_mine', level: Math.min(3, Math.max(1, def.furnace_lv || 1)), isPlayerOwned: true, tx: 215, ty: 147, w: 3, h: 2 },
      { uid: 'def_shop', type: 'base_shop', level: Math.min(3, Math.max(1, def.furnace_lv || 1)), isPlayerOwned: true, tx: 203, ty: 147, w: 3, h: 3 },
      { uid: 'def_house', type: 'house', level: 1, isPlayerOwned: true, tx: 198, ty: 152, w: 3, h: 3 },
      { uid: 'def_wh', type: 'warehouse', level: Math.min(3, Math.max(1, def.furnace_lv || 1)), isPlayerOwned: true, tx: 203, ty: 153, w: 3, h: 3 },
      { uid: 'def_bar', type: 'barracks', level: Math.min(3, Math.max(1, def.furnace_lv || 1)), isPlayerOwned: true, tx: 215, ty: 153, w: 3, h: 3 }
    ];
    res.json({
      ok: true,
      defender: {
        userId: def.user_id,
        name: def.name,
        level: def.level || 1,
        furnaceLv: def.furnace_lv || 1,
        furnaceTempered: Boolean(Number(def.furnace_tempered || 0) === 1 || Number(def.furnace_star || 0) >= 1),
        buildings: fallbackBuildings,
        army: safeJsonParse(def.army_json, []),
        resources: safeJsonParse(def.resources_json, {}),
        valleyCoins: Number(def.valley_coins ?? 100)
      }
    });
  });

  app.post('/api/pvp/raid-finish', requireAuth, (req, res) => {
    const tid = String(req.body?.targetUserId || '').trim();
    const destructionPct = Math.max(0, Math.min(100, Math.round(Number(req.body?.destructionPct || 0))));
    const destroyedUids = Array.isArray(req.body?.destroyedBuildingUids) ? req.body.destroyedBuildingUids.map(String) : [];
    const def = db.prepare('SELECT * FROM players WHERE user_id = ?').get(tid);
    if (!def) return res.status(404).json({ ok: false, error: 'Defender not found' });

    const now = Date.now();
    const stars = destructionPct >= 90 ? 3 : (destructionPct >= 60 ? 2 : (destructionPct >= 30 ? 1 : 0));
    const won = stars >= 1;

    // Сохраняем повреждённые здания защитника в SQLite (до ремонта!)
    const defBlds = safeJsonParse(def.buildings_json, []);
    const destroyedSet = new Set(destroyedUids);
    const damagedList = safeJsonParse(def.damaged_buildings_json, []);
    defBlds.forEach(b => {
      if (destroyedSet.has(b.uid)) {
        b.isDamaged = true;
        b.hp = 0;
        if (!damagedList.includes(b.uid)) damagedList.push(b.uid);
      }
    });

    const defRes = safeJsonParse(def.resources_json, {});
    const lootFactor = Math.min(0.28, (destructionPct / 100) * 0.28);
    const loot = {
      gold: Math.max(stars * 18, Math.floor((defRes.gold || 120) * lootFactor)),
      coal: Math.max(stars * 10, Math.floor((defRes.coal || 60) * lootFactor)),
      steel: Math.max(stars * 4, Math.floor((defRes.steel || 25) * lootFactor)),
      valley_coins: stars * 22 + Math.floor(destructionPct * 0.4)
    };
    defRes.gold = Math.max(0, (defRes.gold || 0) - Math.floor(loot.gold * 0.5));
    defRes.coal = Math.max(0, (defRes.coal || 0) - Math.floor(loot.coal * 0.5));
    const nextShield = now + 4 * 3600 * 1000;

    db.prepare(`
      UPDATE players SET buildings_json = ?, damaged_buildings_json = ?, resources_json = ?, shield_until = ?, updated_at = ?
      WHERE user_id = ?
    `).run(JSON.stringify(defBlds), JSON.stringify(damagedList.slice(-40)), JSON.stringify(defRes), nextShield, now, def.user_id);

    // Начисляем награды и звёзды атакующему
    const atk = db.prepare('SELECT valley_coins, clan_id FROM players WHERE user_id = ?').get(req.auth.userId);
    const newAtkCoins = Number(atk?.valley_coins ?? 100) + loot.valley_coins;
    db.prepare('UPDATE players SET valley_coins = ?, war_stars = war_stars + ?, updated_at = ? WHERE user_id = ?')
      .run(newAtkCoins, stars, now, req.auth.userId);
    if (atk?.clan_id && stars > 0) {
      db.prepare('UPDATE clans SET war_stars = war_stars + ? WHERE id = ?').run(stars, atk.clan_id);
    }

    try {
      db.prepare(`
        INSERT INTO pvp_battles (attacker_id, attacker_name, defender_id, defender_name, attacker_power, defender_power, won, stars, loot_json, summary_json, created_at)
        VALUES (?, ?, ?, ?, 100, 100, ?, ?, ?, ?, ?)
      `).run(req.auth.userId, req.playerRow.name, def.user_id, def.name, won ? 1 : 0, stars, JSON.stringify(loot), JSON.stringify({ destructionPct, destroyedCount: destroyedUids.length }), now);
    } catch {}

    io.to(`user:${def.user_id}`).emit('pvp:baseDamaged', {
      attackerName: req.playerRow.name,
      destructionPct,
      stars,
      destroyedBuildingUids: destroyedUids,
      shieldUntil: nextShield
    });

    if (telegramBot && typeof telegramBot.sendPushNotification === 'function') {
      telegramBot.sendPushNotification(def.user_id, 'push_pvp_attack', { name: req.playerRow.name, stars }).catch(() => {});
    }

    res.json({ ok: true, won, stars, destructionPct, loot, valleyCoins: newAtkCoins });
  });

  return {
    getWorldWeather: () => activeWorldWeather,
    PAID_SLOT_STARS_PRICES
  };
}

module.exports = { registerV18Routes, getAdminIdsList, PAID_SLOT_STARS_PRICES };
