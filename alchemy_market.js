// =========================================================================
// ALCHEMY_MARKET.JS — ЕДИНЫЙ БАЛАНС РЕСУРСОВ, АЛХИМИЧЕСКАЯ ЛАБОРАТОРИЯ,
// ЗЕЛЬЕВАРЕНИЕ, ПЕРЕПЛАВКА СТЕКЛА, РЕМКОМПЛЕКТ И «РЫНОК ДОЛИНЫ» (V16)
// =========================================================================

function isCurrentPlayerAdmin() {
  try {
    if (typeof AdminNews !== 'undefined' && AdminNews.isAdminSession) return true;
    if (typeof OnlineClient !== 'undefined' && OnlineClient.profile && OnlineClient.profile.isAdmin) {
      return true;
    }
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('admin') === '1' && ['localhost', '127.0.0.1'].includes(window.location.hostname)) {
      return true;
    }
  } catch (e) {}
  return false;
}

function isPlayerNearBase() {
  if (!state) return false;
  if (state.scene === 'interior') {
    const bType = state.interiorType || '';
    if (typeof BIOME_INTERIOR_TYPES !== 'undefined' && BIOME_INTERIOR_TYPES.has(bType)) return false;
    return true;
  }
  if (state.scene !== 'world' || typeof player === 'undefined') return false;
  const ptx = player.x / TILE_W;
  const pty = player.y / TILE_H;
  return ptx >= 176 && ptx <= 246 && pty >= 120 && pty <= 182;
}

function getBaseStorageChestBag() {
  if (!state) return null;
  if (!state.chestStorage) state.chestStorage = {};
  if (!state.chestStorage.b_loot_storage) state.chestStorage.b_loot_storage = {};
  return state.chestStorage.b_loot_storage;
}

// Учитывает ресурсы из личного инвентаря + Склада базы (когда игрок на базе), без дублирования!
function getAvailableResourceCount(key) {
  if (!state || !key) return 0;
  const invVal = Math.max(0, Number(state[key] || 0));
  if (!isPlayerNearBase()) return invVal;
  const bag = getBaseStorageChestBag();
  const storeVal = Math.max(0, Number((bag && bag[key]) || 0));
  return invVal + storeVal;
}

function hasResourcesSmart(costObj) {
  if (!costObj) return true;
  for (const [k, v] of Object.entries(costObj)) {
    if (v > 0 && getAvailableResourceCount(k) < v) return false;
  }
  return true;
}

function getFirstMissingResourceSmart(costObj) {
  if (!costObj) return null;
  for (const [k, v] of Object.entries(costObj)) {
    if (v > 0 && getAvailableResourceCount(k) < v) return k;
  }
  return null;
}

function consumeResourcesSmart(costObj) {
  if (!costObj || !hasResourcesSmart(costObj)) return false;
  const bag = isPlayerNearBase() ? getBaseStorageChestBag() : null;
  for (const [k, rawNeed] of Object.entries(costObj)) {
    let need = Math.max(0, Number(rawNeed || 0));
    if (need <= 0) continue;
    const invHave = Math.max(0, Number(state[k] || 0));
    const takeInv = Math.min(invHave, need);
    state[k] = Math.max(0, invHave - takeInv);
    need -= takeInv;
    if (need > 0 && bag) {
      const storeHave = Math.max(0, Number(bag[k] || 0));
      const takeStore = Math.min(storeHave, need);
      bag[k] = Math.max(0, storeHave - takeStore);
    }
  }
  return true;
}

function getResourceSourceHint(key) {
  const i18nKey = `src.${key}`;
  if (typeof I18N !== 'undefined' && typeof currentLang !== 'undefined') {
    const dict = I18N[currentLang] || I18N.ru || {};
    if (dict[i18nKey]) return dict[i18nKey];
    if (I18N.ru && I18N.ru[i18nKey]) return I18N.ru[i18nKey];
  }
  return '';
}

function renderFurnaceSmeltingHTML() {
  const qHave = Math.floor(getAvailableResourceCount('res_quartz_sand'));
  const cHave = Math.floor(getAvailableResourceCount('coal'));
  const gHave = Math.floor(getAvailableResourceCount('mat_glass'));
  const canSmelt = qHave >= 2 && cHave >= 1;
  return `
    <div class="tribes-hint" style="border-color:#38bdf8; background:rgba(14,116,144,0.18); margin:8px 0;">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
        <div style="display:flex; align-items:center; gap:8px;">
          ${texIcon('mat_glass', 32)}
          <div>
            <div style="font-weight:900; color:#e0f2fe;">🔥 ${t('furnace.smelt_glass_title')} <span style="color:#7dd3fc;">(${gHave})</span></div>
            <div style="font-size:10.5px; color:#cbd5e1;">${t('furnace.smelt_glass_desc')}</div>
          </div>
        </div>
        <div style="display:flex; gap:5px;">
          <button class="dlg-btn ${canSmelt ? 'green' : ''}" onclick="smeltQuartzToGlass(1)">×1</button>
          <button class="dlg-btn ${qHave >= 10 && cHave >= 5 ? 'gold' : ''}" onclick="smeltQuartzToGlass(5)">×5</button>
        </div>
      </div>
      <div class="ic-costs" style="margin-top:6px;">${formatCosts({ res_quartz_sand: 2, coal: 1 })}</div>
    </div>
    ${typeof ValleyCoinsEconomy !== 'undefined' ? ValleyCoinsEconomy.renderGoldSmeltAndMintHTML() : ''}
  `;
}

function smeltQuartzToGlass(times = 1) {
  const n = Math.max(1, Math.min(20, Math.floor(Number(times) || 1)));
  const cost = { res_quartz_sand: 2 * n, coal: 1 * n };
  const miss = getFirstMissingResourceSmart(cost);
  if (miss) {
    addFloatingText(player.x, player.y - 44, t('msg.missing_res', { name: getResName(miss) }), '#f87171');
    return;
  }
  consumeResourcesSmart(cost);
  state.mat_glass = (state.mat_glass || 0) + n;
  SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 46, `+${n} ${getResName('mat_glass')} ✨`, '#38bdf8');
  updateHUD();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

// =========================================================================
// ИСПОЛЬЗОВАНИЕ ЗЕЛИЙ, БЛЮД, РЕМКОМПЛЕКТА И ОХЛАЖДЕНИЯ БУРА
// =========================================================================
function usePotionOrConsumable(key) {
  if (!state || (state[key] || 0) <= 0) {
    addFloatingText(player.x, player.y - 42, t('msg.missing_res', { name: getResName(key) }), '#f87171');
    return false;
  }
  if (!state.activeBuffs) state.activeBuffs = {};
  if (!state.statusEffects) state.statusEffects = {};
  const now = Date.now();
  const maxHp = getPlayerMaxHp();

  if (key === 'food_hearty_stew') {
    state.food_hearty_stew--;
    state.food = Math.min(100, (state.food || 0) + 80);
    state.hp = Math.min(maxHp, (state.hp || 0) + 30);
    state.activeBuffs.travelerSpeedUntil = now + 10 * 60 * 1000;
    if (typeof SoundManager !== 'undefined') SoundManager.playSfx('eat', 90);
    addFloatingText(player.x, player.y - 48, t('msg.eat_hearty_stew'), '#4ade80');
  } else if (key === 'food_berry_pie') {
    state.food_berry_pie--;
    state.food = Math.min(100, (state.food || 0) + 50);
    state.drillEnergy = Math.min(100, (state.drillEnergy || 0) + 15);
    if (typeof EndgameSystem !== 'undefined') EndgameSystem.updateMineDrillBarUI();
    if (typeof SoundManager !== 'undefined') SoundManager.playSfx('eat', 90);
    addFloatingText(player.x, player.y - 48, t('msg.eat_berry_pie'), '#a78bfa');
  } else if (key === 'potion_energy_brew') {
    state.potion_energy_brew--;
    state.drillEnergy = Math.min(100, (state.drillEnergy || 0) + 30);
    state.drillUpdatedAt = now;
    if (typeof EndgameSystem !== 'undefined') EndgameSystem.updateMineDrillBarUI();
    SoundEngine.playJump();
    addFloatingText(player.x, player.y - 48, t('msg.potion_energy_used'), '#38bdf8');
  } else if (key === 'potion_healing_elixir') {
    state.potion_healing_elixir--;
    state.hp = maxHp;
    state.statusEffects.poisonUntil = 0;
    state.statusEffects.burnUntil = 0;
    SoundEngine.playJump();
    addFloatingText(player.x, player.y - 48, t('msg.potion_heal_used'), '#4ade80');
  } else if (key === 'potion_frost_shield') {
    state.potion_frost_shield--;
    state.activeBuffs.frostShieldUntil = now + 15 * 60 * 1000;
    SoundEngine.playJump();
    addFloatingText(player.x, player.y - 48, t('msg.potion_frost_used'), '#7dd3fc');
  } else if (key === 'potion_stone_skin') {
    state.potion_stone_skin--;
    state.activeBuffs.stoneSkinUntil = now + 10 * 60 * 1000;
    SoundEngine.playJump();
    addFloatingText(player.x, player.y - 48, t('msg.potion_stone_used'), '#fbbf24');
  } else if (key === 'item_repair_kit') {
    // Находим ближайшее повреждённое здание базы и чиним его мгновенно!
    const damagedList = (scenes.world.buildings || []).filter(b => {
      const mHp = b.maxHp || getBuildingMaxHp(b);
      return Boolean(b.isDamaged || (typeof b.hp === 'number' && b.hp < mHp));
    });
    if (damagedList.length === 0) {
      addFloatingText(player.x, player.y - 44, t('msg.no_damaged_buildings'), '#fbbf24');
      return false;
    }
    let best = damagedList[0], bestD = Infinity;
    damagedList.forEach(b => {
      const d = Math.hypot((b.tx + b.w / 2) * TILE_W - player.x, (b.ty + b.h / 2) * TILE_H - player.y);
      if (d < bestD) { bestD = d; best = b; }
    });
    return repairBuildingWithKit(best.uid);
  } else {
    return false;
  }

  updateHUD();
  if (document.getElementById('chestModal')?.classList.contains('open')) renderChestAndInventoryUI();
  saveGameProgress(false);
  return true;
}

function repairBuildingWithKit(uid) {
  const b = (scenes.world.buildings || []).find(x => x.uid === uid);
  if (!b) return false;
  const maxHp = b.maxHp || getBuildingMaxHp(b);
  const needsRepair = Boolean(b.isDamaged || (typeof b.hp === 'number' && b.hp < maxHp));
  if (!needsRepair) return false;
  if (getAvailableResourceCount('item_repair_kit') < 1) {
    addFloatingText(player.x, player.y - 44, t('msg.missing_res', { name: getResName('item_repair_kit') }), '#f87171');
    return false;
  }
  consumeResourcesSmart({ item_repair_kit: 1 });
  b.isDamaged = false;
  b.maxHp = getBuildingMaxHp(b);
  b.hp = b.maxHp;
  SoundEngine.playBuild();
  addFloatingText(player.x, player.y - 46, t('msg.repaired_with_kit', { name: getBuildingName(b) }), '#4ade80');
  if (typeof showGameToast === 'function') showGameToast(t('toast.building_repaired', { name: getBuildingName(b) }), 'success', '🔧');
  updateHUD();
  if (state.activePanel === 'base') renderBasePanel();
  if (state.scene === 'interior') renderInteriorUi();
  saveGameProgress(false);
  return true;
}

function coolDrillWithFrostCrystal() {
  if (getAvailableResourceCount('res_frost_crystal') < 1) {
    addFloatingText(player.x, player.y - 42, t('msg.missing_res', { name: getResName('res_frost_crystal') }), '#f87171');
    return;
  }
  consumeResourcesSmart({ res_frost_crystal: 1 });
  state.drillEnergy = Math.min(100, (state.drillEnergy || 0) + 25);
  state.drillUpdatedAt = Date.now();
  if (typeof EndgameSystem !== 'undefined') EndgameSystem.updateMineDrillBarUI();
  SoundEngine.playJump();
  addFloatingText(player.x, player.y - 46, t('msg.drill_cooled_crystal'), '#7dd3fc');
  updateHUD();
  saveGameProgress(false);
}

// =========================================================================
// АЛХИМИЧЕСКАЯ ЛАБОРАТОРИЯ — ОКНО ЗЕЛЬЕВАРЕНИЯ (#alchemyPanel)
// =========================================================================
function openAlchemyPanel() {
  togglePanel('alchemy');
}

function renderAlchemyPanel() {
  const body = document.getElementById('alchemyPanelBody');
  if (!body) return;
  const adminFree = isCurrentPlayerAdmin();
  const hasLab = (scenes.world.buildings || []).some(b => b.type === 'alchemy_lab' && !b.isConstructing && !b.isDamaged);
  const fLv = getFurnaceLevel();

  const headerHtml = `
    <div class="tribes-hint" style="border-color:${adminFree ? '#a855f7' : '#10b981'}; background:${adminFree ? 'rgba(88,28,135,0.28)' : 'rgba(6,78,59,0.24)'}; margin-bottom:10px;">
      ${adminFree
        ? `<div style="font-weight:900; color:#e9d5ff;">👑 ${t('alchemy.admin_free_banner')}</div>`
        : `<div style="font-size:11.5px; color:#d1fae5;">🧪 ${t('alchemy.intro_hint')}</div>`}
      ${(!hasLab && !adminFree)
        ? `<div style="font-size:11px; color:#fca5a5; margin-top:4px;">🔒 ${t('alchemy.need_lab_lv7', { lv: fLv })}</div>`
        : ''}
    </div>
  `;

  const cardsHtml = ALCHEMY_RECIPES.map(rec => {
    const ownedCnt = Math.floor(state[rec.id] || 0);
    const canBrew = adminFree || (hasLab && hasResourcesSmart(rec.cost));
    const costHtml = adminFree
      ? `<span class="cost-chip" style="color:#e9d5ff;">👑 ${t('common.free')}</span>`
      : Object.entries(rec.cost).map(([k, v]) => {
          const have = Math.floor(getAvailableResourceCount(k));
          const col = have >= v ? '#a7f3d0' : '#fca5a5';
          const srcHint = getResourceSourceHint(k);
          return `<span class="cost-chip" style="color:${col};" title="${srcHint}">${texIcon(k, 16)} ${getResName(k)}: <b>${have}/${v}</b></span>`;
        }).join('');
    return `
      <div class="item-card" style="align-items:flex-start;">
        <div class="craft-big-icon">${texIcon(rec.icon, 48)}</div>
        <div style="flex:1; min-width:0;">
          <div class="ic-title">${getResName(rec.id)} <span style="color:#93c5fd; font-size:11px;">(${ownedCnt})</span></div>
          <div class="ic-meta">${t(`alchemy.${rec.id}.desc`)}</div>
          <div class="ic-costs" style="margin:6px 0;">${costHtml}</div>
          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:6px;">
            <button class="dlg-btn ${canBrew ? 'green' : ''}" onclick="brewAlchemyPotion('${rec.id}')">🧪 ${t('alchemy.brew_btn')}</button>
            ${ownedCnt > 0 ? `<button class="dlg-btn gold" onclick="usePotionOrConsumable('${rec.id}'); renderAlchemyPanel();">🥤 ${t('alchemy.drink_btn')}</button>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');

  body.innerHTML = `${headerHtml}<div class="catalog-grid">${cardsHtml}</div>`;
}

function brewAlchemyPotion(id) {
  const rec = ALCHEMY_RECIPES.find(r => r.id === id);
  if (!rec) return;
  const adminFree = isCurrentPlayerAdmin();
  const hasLab = (scenes.world.buildings || []).some(b => b.type === 'alchemy_lab' && !b.isConstructing && !b.isDamaged);
  if (!adminFree && !hasLab) {
    addFloatingText(player.x, player.y - 44, t('alchemy.need_lab_lv7', { lv: getFurnaceLevel() }), '#f87171');
    return;
  }
  if (!adminFree) {
    const miss = getFirstMissingResourceSmart(rec.cost);
    if (miss) {
      addFloatingText(player.x, player.y - 44, t('msg.missing_res', { name: getResName(miss) }), '#f87171');
      return;
    }
    consumeResourcesSmart(rec.cost);
  }
  for (const [k, v] of Object.entries(rec.give)) {
    state[k] = (state[k] || 0) + v;
  }
  SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 48, t('alchemy.brewed_toast', { name: getResName(rec.id) }), '#4ade80');
  updateHUD();
  if (state.activePanel === 'alchemy') renderAlchemyPanel();
  saveGameProgress(false);
}

// =========================================================================
// «ТОРГОВАЯ ЛАВКА» И МЕЖИГРОЦКИЙ «РЫНОК ДОЛИНЫ» (HAY DAY P2P + NPC + ВИТРИНА)
// =========================================================================
const ValleyMarket = {
  activeTab: 'p2p',       // 'merchant' (Лавка торговца) | 'p2p' (Рынок Долины)
  activeSubTab: 'board',  // 'board' (Доска объявлений) | 'stall' (Моя витрина)
  activeCat: 'all',
  prices: {},
  boardListings: [],
  myStall: [],
  marketSlots: 3,
  paidSlots: 0,
  lastPromoteAt: 0,
  nextRefreshAt: 0,
  _autoRefreshTimer: null,
  // Форма выставления лота на свою витрину
  draftItemId: 'wood',
  draftQty: 5,
  draftPricePct: 100,

  getTimeBucket() {
    return Math.floor(Date.now() / (30 * 60 * 1000));
  },

  computeLocalPrices() {
    const bucket = this.getTimeBucket();
    const out = {};
    VALLEY_MARKET_CATALOG.forEach((item, idx) => {
      const seed = Math.abs(Math.sin((bucket + 1) * 12.9898 + (idx + 1) * 78.233) * 43758.5453);
      const frac = seed - Math.floor(seed);
      const mult = Number((0.50 + frac * 1.50).toFixed(2));
      out[item.id] = {
        mult,
        buyPrice: Math.max(1, Math.round(item.basePrice * mult)),
        sellPrice: Math.max(1, Math.round(item.basePrice * mult * 0.70))
      };
    });
    return out;
  },

  generateOfflineBoardListings() {
    const bucket = Math.floor(Date.now() / (3 * 60 * 1000));
    const pool = [
      { item_id: 'wood', quantity: 10, seller_name: 'Староста Дубровки', fLv: 1, base: 3 },
      { item_id: 'stone', quantity: 8, seller_name: 'Кузнец Каменной Долины', fLv: 1, base: 4 },
      { item_id: 'coal', quantity: 8, seller_name: 'Купец Северного форта', fLv: 1, base: 6 },
      { item_id: 'res_quartz_sand', quantity: 6, seller_name: 'Караванщик Оазиса', fLv: 2, base: 12 },
      { item_id: 'res_cactus_juice', quantity: 4, seller_name: 'Караванщик Оазиса', fLv: 3, base: 15 },
      { item_id: 'res_medicinal_herbs', quantity: 5, seller_name: 'Травница из Джунглей', fLv: 3, base: 16 },
      { item_id: 'res_frost_crystal', quantity: 3, seller_name: 'Купец Северного форта', fLv: 4, base: 28 },
      { item_id: 'mat_glass', quantity: 3, seller_name: 'Алхимик Цитадели', fLv: 3, base: 26 },
      { item_id: 'item_repair_kit', quantity: 2, seller_name: 'Кузнец Каменной Долины', fLv: 3, base: 48 },
      { item_id: 'potion_energy_brew', quantity: 1, seller_name: 'Алхимик Цитадели', fLv: 6, base: 95 }
    ];
    return pool.map((p, i) => {
      const id = `off_${bucket}_${i}`;
      const mult = 0.8 + ((bucket + i * 3) % 6) * 0.12;
      const ppu = Math.max(1, Math.round(p.base * mult));
      return {
        id,
        seller_id: `npc_${i}`,
        seller_name: p.seller_name,
        is_npc: 1,
        item_id: p.item_id,
        quantity: p.quantity,
        price_per_unit: ppu,
        total_price: ppu * p.quantity,
        required_furnace_level: p.fLv,
        is_promoted: i === 0 ? 1 : 0,
        status: state._boughtLocalLots?.[id] ? 'sold' : 'active'
      };
    }).filter(x => x.status === 'active');
  },

  async fetchState() {
    this.prices = this.computeLocalPrices();
    this.nextRefreshAt = Date.now() + 3 * 60 * 1000;
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/market/listings', 'GET');
      if (r && r.ok && r.data?.ok) {
        this.boardListings = Array.isArray(r.data.board) ? r.data.board : [];
        this.myStall = Array.isArray(r.data.myStall) ? r.data.myStall : [];
        this.paidSlots = Math.max(0, Math.min(10, Number(r.data.paidMarketSlots || 0)));
        this.marketSlots = Math.max(3, Math.min(13, Number(r.data.marketSlots || (3 + this.paidSlots))));
        this.lastPromoteAt = Number(r.data.lastPromoteAt || 0);
        if (state.activePanel === 'market') this.render();
        return;
      }
    }
    this.boardListings = this.generateOfflineBoardListings();
    if (!Array.isArray(this.myStall)) this.myStall = [];
    if (state.activePanel === 'market') this.render();
  },

  open(tab = 'p2p', subTab = 'board') {
    if (tab === 'orders') { this.activeTab = 'orders'; }
    else if (tab === 'board') { this.activeTab = 'p2p'; this.activeSubTab = 'board'; }
    else if (tab === 'stall') { this.activeTab = 'p2p'; this.activeSubTab = 'stall'; }
    else if (tab === 'merchant' || tab === 'market') { this.activeTab = 'merchant'; }
    else { this.activeTab = 'p2p'; this.activeSubTab = subTab || 'board'; }
    togglePanel('market');
    this.fetchState();
    if (this.activeTab === 'orders' && typeof ValleyCoinsEconomy !== 'undefined') ValleyCoinsEconomy.fetchEconomyState();
    if (!this._autoRefreshTimer) {
      this._autoRefreshTimer = setInterval(() => {
        if (state?.activePanel === 'market' && this.activeTab === 'p2p') this.fetchState();
      }, 3 * 60 * 1000);
    }
  },

  switchTab(tab) {
    SoundEngine.playClick();
    if (tab === 'orders') { this.activeTab = 'orders'; }
    else if (tab === 'board') { this.activeTab = 'p2p'; this.activeSubTab = 'board'; }
    else if (tab === 'stall') { this.activeTab = 'p2p'; this.activeSubTab = 'stall'; }
    else if (tab === 'merchant' || tab === 'market') { this.activeTab = 'merchant'; }
    else { this.activeTab = 'p2p'; }
    this.render();
    if (this.activeTab === 'p2p') this.fetchState();
    if (this.activeTab === 'orders' && typeof ValleyCoinsEconomy !== 'undefined') ValleyCoinsEconomy.fetchEconomyState();
  },

  switchSubTab(sub) {
    SoundEngine.playClick();
    this.activeSubTab = sub === 'stall' ? 'stall' : 'board';
    this.render();
  },

  filterCat(cat) {
    SoundEngine.playClick();
    this.activeCat = cat;
    this.render();
  },

  buyWateringCan() {
    if (state.hasWateringCan) {
      showGameToast(t('watering.already_owned'), 'info', '🚿');
      return;
    }
    const cost = 45;
    if ((state.gold || 0) < cost && !isCurrentPlayerAdmin()) {
      addFloatingText(player.x, player.y - 44, t('msg.need_gold', { cost }), '#f87171');
      return;
    }
    if (!isCurrentPlayerAdmin()) state.gold -= cost;
    state.hasWateringCan = 1;
    state.wateringCanWater = 10;
    SoundEngine.playCraft();
    if (typeof showGameToast === 'function') showGameToast(t('toast.purchased', { item: getResName('tool_watering_can') }), 'success', '🚿');
    updateHUD();
    this.render();
    saveGameProgress(false);
  },

  buyItem(itemId) {
    const spec = VALLEY_MARKET_CATALOG.find(x => x.id === itemId);
    if (!spec) return;
    const fLv = getFurnaceLevel();
    if (fLv < spec.minFurnaceLv && !isCurrentPlayerAdmin()) {
      addFloatingText(player.x, player.y - 44, t('msg.need_furnace_lv', { lv: spec.minFurnaceLv }), '#f87171');
      return;
    }
    const q = this.prices[itemId] || { buyPrice: spec.basePrice };
    const pack = spec.pack || 1;
    const totalCost = Math.max(1, q.buyPrice * pack);
    if ((state.gold || 0) < totalCost && !isCurrentPlayerAdmin()) {
      addFloatingText(player.x, player.y - 44, t('msg.need_gold', { cost: totalCost }), '#f87171');
      return;
    }
    if (!isCurrentPlayerAdmin()) state.gold -= totalCost;
    state[itemId] = (state[itemId] || 0) + pack;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 46, `+${pack} ${getResName(itemId)}`, '#4ade80');
    if (typeof showGameToast === 'function') showGameToast(t('toast.purchased', { item: `${getResName(itemId)} ×${pack}` }), 'success', '🛒');
    updateHUD();
    this.render();
    saveGameProgress(false);
  },

  sellItem(itemId) {
    const spec = VALLEY_MARKET_CATALOG.find(x => x.id === itemId);
    if (!spec) return;
    const pack = spec.pack || 1;
    const have = Math.floor(getAvailableResourceCount(itemId));
    const sellQty = Math.min(have, pack);
    if (sellQty <= 0) {
      addFloatingText(player.x, player.y - 44, t('msg.missing_res', { name: getResName(itemId) }), '#f87171');
      return;
    }
    const q = this.prices[itemId] || { sellPrice: Math.max(1, Math.round(spec.basePrice * 0.7)) };
    const earn = Math.max(1, q.sellPrice * sellQty);
    consumeResourcesSmart({ [itemId]: sellQty });
    state.gold = (state.gold || 0) + earn;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 46, `+${earn} 🪙`, '#fde047');
    updateHUD();
    this.render();
    saveGameProgress(false);
  },

  // --- HAY DAY P2P ACTIONS ---
  async buyBoardLot(lotId) {
    const lot = this.boardListings.find(l => String(l.id) === String(lotId));
    if (!lot) return;
    const fLv = getFurnaceLevel();
    const reqLv = Math.max(1, Number(lot.required_furnace_level || 1) - 1);
    if (!isCurrentPlayerAdmin() && fLv < reqLv) {
      addFloatingText(player.x, player.y - 44, t('msg.need_furnace_lv', { lv: reqLv }), '#f87171');
      return;
    }
    if ((state.gold || 0) < lot.total_price && !isCurrentPlayerAdmin()) {
      addFloatingText(player.x, player.y - 44, t('msg.need_gold', { cost: lot.total_price }), '#f87171');
      return;
    }
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected && !String(lot.id).startsWith('off_')) {
      const r = await OnlineClient.api('/api/market/buy', 'POST', { lotId: lot.id, furnaceLv: fLv });
      if (!r || !r.ok) {
        if (typeof showGameToast === 'function') showGameToast(r?.data?.error || t('market.lot_sold'), 'warn');
        this.fetchState();
        return;
      }
    } else {
      if (!state._boughtLocalLots) state._boughtLocalLots = {};
      state._boughtLocalLots[lot.id] = 1;
    }
    if (!isCurrentPlayerAdmin()) state.gold -= lot.total_price;
    state[lot.item_id] = (state[lot.item_id] || 0) + Number(lot.quantity || 1);
    this.boardListings = this.boardListings.filter(l => String(l.id) !== String(lotId));
    SoundEngine.playCraft();
    if (typeof showGameToast === 'function') showGameToast(t('toast.purchased', { item: `${getResName(lot.item_id)} ×${lot.quantity}` }), 'success', '🛒');
    updateHUD();
    this.render();
    saveGameProgress(false);
  },

  async createStallListing() {
    const itemId = this.draftItemId;
    const spec = VALLEY_MARKET_CATALOG.find(x => x.id === itemId);
    if (!spec) return;
    const have = Math.floor(getAvailableResourceCount(itemId));
    const qty = Math.max(1, Math.min(have, Math.floor(Number(this.draftQty || 1))));
    if (qty <= 0 || have < qty) {
      addFloatingText(player.x, player.y - 44, t('msg.missing_res', { name: getResName(itemId) }), '#f87171');
      return;
    }
    const minP = Math.max(1, Math.floor(spec.basePrice * 0.5));
    const maxP = Math.max(minP + 1, Math.ceil(spec.basePrice * 2.0));
    const ppu = Math.max(minP, Math.min(maxP, Math.round(spec.basePrice * (this.draftPricePct / 100))));

    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/market/list', 'POST', { itemId, quantity: qty, pricePerUnit: ppu });
      if (!r || !r.ok) {
        if (typeof showGameToast === 'function') showGameToast(r?.data?.error || 'Error', 'warn');
        return;
      }
      consumeResourcesSmart({ [itemId]: qty });
      SoundEngine.playCraft();
      if (typeof showGameToast === 'function') showGameToast(t('market.listed_ok', { item: getResName(itemId), qty }), 'success', '🏪');
      updateHUD();
      saveGameProgress(false);
      this.fetchState();
    } else {
      if (this.myStall.length >= this.marketSlots) {
        if (typeof showGameToast === 'function') showGameToast(t('market.stall_full'), 'warn');
        return;
      }
      consumeResourcesSmart({ [itemId]: qty });
      this.myStall.unshift({
        id: `loc_st_${Date.now()}`,
        item_id: itemId,
        quantity: qty,
        price_per_unit: ppu,
        total_price: ppu * qty,
        is_promoted: 0,
        status: 'active',
        proceeds_claimed: 0
      });
      SoundEngine.playCraft();
      updateHUD();
      this.render();
      saveGameProgress(false);
    }
  },

  async cancelStallListing(lotId) {
    const lot = this.myStall.find(l => String(l.id) === String(lotId));
    if (!lot) return;
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected && !String(lotId).startsWith('loc_st_')) {
      const r = await OnlineClient.api('/api/market/cancel', 'POST', { lotId });
      if (!r || !r.ok) { this.fetchState(); return; }
    }
    state[lot.item_id] = (state[lot.item_id] || 0) + Number(lot.quantity || 1);
    this.myStall = this.myStall.filter(l => String(l.id) !== String(lotId));
    SoundEngine.playClick();
    updateHUD();
    this.render();
    saveGameProgress(false);
  },

  async claimStallProceeds(lotId) {
    const lot = this.myStall.find(l => String(l.id) === String(lotId));
    if (!lot) return;
    let netGold = Math.max(1, Math.floor(Number(lot.total_price || 0) * 0.92));
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected && !String(lotId).startsWith('loc_st_')) {
      const r = await OnlineClient.api('/api/market/claim', 'POST', { lotId });
      if (!r || !r.ok) { this.fetchState(); return; }
      netGold = Number(r.data.netGold || netGold);
    }
    state.gold = (state.gold || 0) + netGold;
    this.myStall = this.myStall.filter(l => String(l.id) !== String(lotId));
    SoundEngine.playCraft();
    if (typeof showGameToast === 'function') showGameToast(t('market.claimed_gold', { gold: netGold }), 'gold', '🪙');
    updateHUD();
    this.render();
    saveGameProgress(false);
  },

  async promoteStallListing(lotId, payGold = false) {
    if (payGold && (state.gold || 0) < 35 && !isCurrentPlayerAdmin()) {
      addFloatingText(player.x, player.y - 44, t('msg.need_gold', { cost: 35 }), '#f87171');
      return;
    }
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected && !String(lotId).startsWith('loc_st_')) {
      const r = await OnlineClient.api('/api/market/promote', 'POST', { lotId, payGold });
      if (!r || !r.ok) {
        if (typeof showGameToast === 'function') showGameToast(r?.data?.error || 'Error', 'warn');
        return;
      }
      if (r.data.goldCost > 0 && !isCurrentPlayerAdmin()) state.gold = Math.max(0, (state.gold || 0) - r.data.goldCost);
      this.fetchState();
    } else {
      const lot = this.myStall.find(l => String(l.id) === String(lotId));
      if (lot) lot.is_promoted = 1;
      this.render();
    }
    SoundEngine.playCraft();
    if (typeof showGameToast === 'function') showGameToast(t('market.promoted_ok'), 'event', '📣');
    updateHUD();
  },

  async unlockStallSlot() {
    if (this.marketSlots >= 8) return;
    const goldCost = 120 * (this.marketSlots - 2);
    if ((state.gold || 0) < goldCost && !isCurrentPlayerAdmin()) {
      addFloatingText(player.x, player.y - 44, t('msg.need_gold', { cost: goldCost }), '#f87171');
      return;
    }
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/market/unlock-slot', 'POST', {});
      if (!r || !r.ok) return;
      this.marketSlots = Number(r.data.marketSlots || (this.marketSlots + 1));
    } else {
      this.marketSlots = Math.min(8, this.marketSlots + 1);
    }
    if (!isCurrentPlayerAdmin()) state.gold = Math.max(0, (state.gold || 0) - goldCost);
    SoundEngine.playBuild();
    if (typeof showGameToast === 'function') showGameToast(t('market.slot_unlocked', { n: this.marketSlots }), 'success', '🔓');
    updateHUD();
    this.render();
    saveGameProgress(false);
  },

  render() {
    const body = document.getElementById('marketPanelBody');
    if (!body) return;
    const tMerch = document.getElementById('marketTab-market');
    const tP2p = document.getElementById('marketTab-board');
    const tOrd = document.getElementById('marketTab-orders');
    if (tMerch) tMerch.classList.toggle('active', this.activeTab === 'merchant');
    if (tP2p) tP2p.classList.toggle('active', this.activeTab === 'p2p');
    if (tOrd) tOrd.classList.toggle('active', this.activeTab === 'orders');

    const coinIco = typeof texIcon === 'function' ? texIcon('currency_valley_coin', 15) : '🪙';

    // ==================== ВКЛАДКА 3: «ЗАКАЗЫ ДОЛИНЫ» (V18) ====================
    if (this.activeTab === 'orders') {
      if (typeof ValleyCoinsEconomy !== 'undefined') {
        body.innerHTML = ValleyCoinsEconomy.renderOrdersBoardHTML();
      } else {
        body.innerHTML = `<div class="tribes-hint">${t('v18.orders_title')}</div>`;
      }
      return;
    }

    if (!Object.keys(this.prices).length) this.prices = this.computeLocalPrices();
    const fLv = getFurnaceLevel();

    // ==================== ВКЛАДКА 2: «РЫНОК ДОЛИНЫ» (HAY DAY P2P) ====================
    if (this.activeTab === 'p2p') {
      const unclaimedCnt = this.myStall.filter(l => l.status === 'sold' && !l.proceeds_claimed).length;
      const paidCnt = typeof ValleyCoinsEconomy !== 'undefined' ? Math.max(this.paidSlots, ValleyCoinsEconomy.paidMarketSlots || 0) : this.paidSlots;
      const maxSlots = Math.min(13, 3 + paidCnt);
      this.marketSlots = Math.max(this.marketSlots, maxSlots);
      const nextStarsPrice = typeof ValleyCoinsEconomy !== 'undefined' ? ValleyCoinsEconomy.getNextPaidSlotStarsPrice() : null;

      const subBar = `
        <div class="sub-tabs" style="margin-bottom:8px; justify-content:space-between; align-items:center;">
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="sub-tab ${this.activeSubTab === 'board' ? 'active' : ''}" onclick="ValleyMarket.switchSubTab('board')">📋 ${t('market.tab_board')} (${this.boardListings.length})</button>
            <button class="sub-tab ${this.activeSubTab === 'stall' ? 'active' : ''}" onclick="ValleyMarket.switchSubTab('stall')">🏪 ${t('market.tab_stall')} (${this.myStall.length}/${this.marketSlots})${unclaimedCnt > 0 ? ` ${coinIco}!` : ''}</button>
          </div>
          <button class="tribe-btn blue" onclick="ValleyMarket.fetchState()">🔄 ${t('market.refresh_btn')}</button>
        </div>
      `;

      if (this.activeSubTab === 'stall') {
        const freePromoReady = (Date.now() - (this.lastPromoteAt || 0)) >= 3 * 3600 * 1000;
        const ownedItems = VALLEY_MARKET_CATALOG.filter(it => Math.floor(getAvailableResourceCount(it.id)) > 0);
        if (ownedItems.length > 0 && !ownedItems.some(it => it.id === this.draftItemId)) {
          this.draftItemId = ownedItems[0].id;
        }
        const curSpec = VALLEY_MARKET_CATALOG.find(x => x.id === this.draftItemId) || VALLEY_MARKET_CATALOG[0];
        const curHave = Math.floor(getAvailableResourceCount(curSpec.id));
        const curQty = Math.max(1, Math.min(Math.max(1, curHave), this.draftQty));
        this.draftQty = curQty;
        const minP = Math.max(1, Math.floor(curSpec.basePrice * 0.5));
        const maxP = Math.max(minP + 1, Math.ceil(curSpec.basePrice * 2.0));
        const ppu = Math.max(minP, Math.min(maxP, Math.round(curSpec.basePrice * (this.draftPricePct / 100))));
        const totalP = ppu * curQty;

        const visualGridHtml = ownedItems.map(it => {
          const cnt = Math.floor(getAvailableResourceCount(it.id));
          const sel = it.id === curSpec.id;
          const hint = getResourceSourceHint(it.id);
          return `
            <button type="button" class="visual-sell-card ${sel ? 'selected' : ''}" onclick="ValleyMarket.draftItemId='${it.id}'; ValleyMarket.draftQty=1; ValleyMarket.render();">
              <div class="vsc-ico">${texIcon(it.id, 38)}</div>
              <div class="vsc-name">${getResName(it.id)}</div>
              <div class="vsc-cnt ltr-num">×${cnt}</div>
              ${hint ? `<div class="vsc-hint">${escapeHtml(hint).slice(0, 42)}</div>` : ''}
            </button>
          `;
        }).join('');

        const sellFormHtml = `
          <div class="lang-settings-box" style="border-color:rgba(250,204,21,0.45); margin-bottom:10px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
              <div class="storage-col-head" style="color:#fde047;">➕ ${t('market.sell_new_lot')} <span style="font-size:10px; color:#cbd5e1;">(${this.marketSlots}/13)</span></div>
              ${nextStarsPrice !== null
                ? `<button class="dlg-btn gold" style="padding:4px 10px; font-size:11px;" onclick="ValleyCoinsEconomy.buyPaidMarketSlot()">⭐ ${t('v18.unlock_slot_stars', { stars: nextStarsPrice, cur: paidCnt, max: 10 })}</button>`
                : `<span class="cost-chip" style="color:#6ee7b7;">✅ 13/13 (MAX)</span>`}
            </div>
            ${ownedItems.length === 0
              ? `<div style="font-size:11px; color:#94a3b8;">${t('market.no_items_to_sell')}</div>`
              : `
                <div class="visual-sell-grid" id="marketVisualSellGrid">${visualGridHtml}</div>
                <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin:8px 0 6px; padding-top:6px; border-top:1px solid rgba(255,255,255,0.08);">
                  <div style="display:flex; align-items:center; gap:6px;">
                    ${texIcon(curSpec.id, 28)}
                    <b style="color:#fef3c7;">${getResName(curSpec.id)}</b>
                  </div>
                  <label style="font-size:11px; display:flex; align-items:center; gap:4px;">
                    ×<input type="number" class="clan-input" min="1" max="${curHave}" value="${curQty}" style="width:66px;"
                      onchange="ValleyMarket.draftQty=Math.max(1,Math.min(${curHave},Number(this.value)||1)); ValleyMarket.render();">
                  </label>
                </div>
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
                  <span style="font-size:11px; color:#cbd5e1;">${t('market.price_corridor')}: <b class="ltr-num" style="color:#fde047;">${this.draftPricePct}%</b> (${ppu} ${coinIco})</span>
                  <input type="range" min="50" max="200" step="5" value="${this.draftPricePct}" style="flex:1; min-width:120px;"
                    oninput="ValleyMarket.draftPricePct=Number(this.value); ValleyMarket.render();">
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                  <span style="font-size:11px; color:#a7f3d0;">${coinIco} ${t('market.total_after_tax', { total: totalP, net: Math.max(1, Math.floor(totalP * 0.92)) })}</span>
                  <button class="dlg-btn green" ${this.myStall.length >= this.marketSlots ? 'disabled' : ''} onclick="ValleyMarket.createStallListing()">🏪 ${t('market.list_btn')}</button>
                </div>
              `}
          </div>
        `;

        const stallCards = this.myStall.length === 0
          ? `<div class="tribes-hint" style="text-align:center;">${t('market.stall_empty')}</div>`
          : `<div class="catalog-grid">${this.myStall.map(l => {
              const isSold = l.status === 'sold';
              return `
                <div class="item-card" style="align-items:flex-start; ${isSold ? 'border-color:#fde047; background:rgba(161,98,7,0.2);' : ''}">
                  <div class="craft-big-icon">${texIcon(l.item_id, 42)}</div>
                  <div style="flex:1; min-width:0;">
                    <div class="ic-title">${getResName(l.item_id)} <span style="color:#fde047;">×${l.quantity}</span> ${l.is_promoted ? '📣' : ''}</div>
                    <div class="ic-meta">${isSold ? `✅ ${t('market.bought_by', { name: escapeHtml(l.buyer_name || 'Караван') })}` : `${coinIco} ${l.total_price} (${l.price_per_unit}/шт)`}</div>
                    <div style="display:flex; gap:5px; flex-wrap:wrap; margin-top:6px;">
                      ${isSold
                        ? `<button class="dlg-btn gold" onclick="ValleyMarket.claimStallProceeds('${l.id}')">${coinIco} ${t('market.claim_gold_btn')} (+${Math.max(1, Math.floor(l.total_price * 0.92))})</button>`
                        : `
                          ${!l.is_promoted ? `<button class="tribe-btn blue" onclick="ValleyMarket.promoteStallListing('${l.id}', ${freePromoReady ? 'false' : 'true'})">📣 ${freePromoReady ? t('market.promo_free') : `35 ${coinIco}`}</button>` : ''}
                          <button class="tribe-btn red" onclick="ValleyMarket.cancelStallListing('${l.id}')">✕ ${t('common.cancel')}</button>
                        `}
                    </div>
                  </div>
                </div>
              `;
            }).join('')}</div>`;

        body.innerHTML = `${subBar}<div class="tribes-hint" style="margin-bottom:8px;">🏪 ${t('market.stall_hint')}</div>${sellFormHtml}${stallCards}`;
        return;
      }

      // Доска объявлений (лоты игроков + NPC-жителей)
      const boardHtml = this.boardListings.length === 0
        ? `<div class="tribes-hint" style="text-align:center;">📋 ${t('market.board_empty')}</div>`
        : `<div class="catalog-grid">${this.boardListings.map(lot => {
            const reqLv = Math.max(1, Number(lot.required_furnace_level || 1) - 1);
            const locked = !isCurrentPlayerAdmin() && fLv < reqLv;
            return `
              <div class="item-card ${locked ? 'locked-card' : ''}" style="align-items:flex-start; ${lot.is_promoted ? 'border-color:#fde047;' : ''}">
                <div class="craft-big-icon">${texIcon(lot.item_id, 44)}</div>
                <div style="flex:1; min-width:0;">
                  <div class="ic-title">${lot.is_promoted ? '⭐ ' : ''}${getResName(lot.item_id)} <span style="color:#fde047;">×${lot.quantity}</span></div>
                  <div class="ic-meta">${lot.is_npc ? '🏡' : '👤'} ${escapeHtml(lot.seller_name || 'Торговец')} · <span class="ltr-num">${lot.price_per_unit} ${coinIco}</span></div>
                  <div class="ic-costs" style="margin:5px 0;">
                    <span class="cost-chip">${coinIco} <b>${lot.total_price}</b></span>
                    ${locked ? `<span class="unlock-badge locked">🔒 ${t('panel.base.need_furnace_lv', { lv: reqLv })}</span>` : ''}
                  </div>
                  <div style="margin-top:5px;">
                    <button class="dlg-btn ${!locked && (state.gold || 0) >= lot.total_price ? 'green' : ''}" onclick="ValleyMarket.buyBoardLot('${lot.id}')">🛒 ${t('market.buy_lot_btn')}</button>
                  </div>
                </div>
              </div>
            `;
          }).join('')}</div>`;

      body.innerHTML = `${subBar}<div class="tribes-hint" style="margin-bottom:8px;">⚖️ ${t('market.p2p_hint', { gold: Math.floor(state.gold || 0), lv: fLv })}</div>${boardHtml}`;
      return;
    }

    // ==================== ВКЛАДКА 1: «ЛАВКА ТОРГОВЦА» ====================
    const cats = ['all', 'res', 'mat', 'food', 'consumable', 'potion'];
    const catBar = `
      <div class="sub-tabs" style="margin-bottom:8px;">
        ${cats.map(c => `<button class="sub-tab ${this.activeCat === c ? 'active' : ''}" onclick="ValleyMarket.filterCat('${c}')">${t(`market.cat.${c}`)}</button>`).join('')}
      </div>
    `;
    const wateringCard = `
      <div class="item-card" style="align-items:flex-start; border-color:#38bdf8; background:rgba(14,116,144,0.18);">
        <div class="craft-big-icon">${texIcon('tool_watering_can', 42)}</div>
        <div style="flex:1; min-width:0;">
          <div class="ic-title">${getResName('tool_watering_can')}</div>
          <div class="ic-meta">${t('watering.desc')}</div>
          <div style="margin-top:6px;">
            ${state.hasWateringCan
              ? `<span class="cost-chip" style="color:#6ee7b7;">✅ ${t('watering.owned_badge')}</span>`
              : `<button class="dlg-btn ${(state.gold || 0) >= 45 ? 'green' : ''}" onclick="ValleyMarket.buyWateringCan()">🛒 45 ${coinIco}</button>`}
          </div>
        </div>
      </div>
    `;

    const list = VALLEY_MARKET_CATALOG.filter(it => this.activeCat === 'all' || it.cat === this.activeCat);
    const rowsHtml = list.map(it => {
      const q = this.prices[it.id] || { mult: 1, buyPrice: it.basePrice, sellPrice: Math.round(it.basePrice * 0.7) };
      const pct = Math.round((q.mult || 1) * 100);
      const trendCol = pct <= 85 ? '#4ade80' : (pct >= 130 ? '#f87171' : '#fde047');
      const trendIco = pct <= 85 ? '📉' : (pct >= 130 ? '📈' : '➖');
      const locked = fLv < it.minFurnaceLv && !isCurrentPlayerAdmin();
      const have = Math.floor(getAvailableResourceCount(it.id));
      const pack = it.pack || 1;
      const buyTotal = Math.max(1, q.buyPrice * pack);
      const sellQty = Math.min(have, pack);
      const sellTotal = Math.max(1, q.sellPrice * Math.max(1, sellQty));
      const srcHint = getResourceSourceHint(it.id);

      return `
        <div class="item-card ${locked ? 'locked-card' : ''}" style="align-items:flex-start;">
          <div class="craft-big-icon">${texIcon(it.id, 42)}</div>
          <div style="flex:1; min-width:0;">
            <div class="ic-title">${getResName(it.id)} <span style="color:#93c5fd; font-size:11px;">(${have})</span></div>
            ${srcHint ? `<div class="ic-meta" style="font-size:10px;">${srcHint}</div>` : ''}
            <div class="ic-costs" style="margin:5px 0;">
              <span class="cost-chip" style="color:${trendCol};">${trendIco} ${pct}% (50–200%)</span>
              ${locked ? `<span class="unlock-badge locked">🔒 ${t('panel.base.need_furnace_lv', { lv: it.minFurnaceLv })}</span>` : ''}
            </div>
            <div style="display:flex; gap:5px; flex-wrap:wrap; margin-top:5px;">
              <button class="dlg-btn ${!locked && (state.gold || 0) >= buyTotal ? 'green' : ''}" onclick="ValleyMarket.buyItem('${it.id}')">🛒 +${pack} (${buyTotal} ${coinIco})</button>
              ${have > 0 ? `<button class="dlg-btn gold" onclick="ValleyMarket.sellItem('${it.id}')">💰 -${sellQty} (+${sellTotal} ${coinIco})</button>` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');

    body.innerHTML = `
      <div class="tribes-hint" style="margin-bottom:8px;">
        🛒 ${t('market.merchant_hint', { gold: Math.floor(state.gold || 0), lv: fLv })}
      </div>
      ${catBar}
      <div class="catalog-grid">${this.activeCat === 'all' ? wateringCard : ''}${rowsHtml}</div>
    `;
  }
};
