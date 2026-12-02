// =========================================================================
// ALCHEMY_MARKET.JS — ЕДИНЫЙ БАЛАНС РЕСУРСОВ, АЛХИМИЧЕСКАЯ ЛАБОРАТОРИЯ,
// ЗЕЛЬЕВАРЕНИЕ, ПЕРЕПЛАВКА СТЕКЛА, РЕМКОМПЛЕКТ И «РЫНОК ДОЛИНЫ» (V16)
// =========================================================================

function isCurrentPlayerAdmin() {
  try {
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
// «РЫНОК ДОЛИНЫ» И «ДОСКА ОБЪЯВЛЕНИЙ» (ЛОТЫ КАРАВАНЩИКОВ + SQLITE)
// =========================================================================
const ValleyMarket = {
  activeTab: 'market', // 'market' | 'board'
  activeCat: 'all',
  prices: {},
  lots: [],
  nextRefreshAt: 0,
  loading: false,

  getTimeBucket() {
    // Обновление рыночных котировок каждые 30 минут
    return Math.floor(Date.now() / (30 * 60 * 1000));
  },

  computeLocalPrices() {
    const bucket = this.getTimeBucket();
    const out = {};
    VALLEY_MARKET_CATALOG.forEach((item, idx) => {
      const seed = Math.abs(Math.sin((bucket + 1) * 12.9898 + (idx + 1) * 78.233) * 43758.5453);
      const frac = seed - Math.floor(seed); // 0..1
      // Строгий коридор цен 50% – 200% (0.50 .. 2.00)
      const mult = Number((0.50 + frac * 1.50).toFixed(2));
      out[item.id] = {
        mult,
        buyPrice: Math.max(1, Math.round(item.basePrice * mult)),
        sellPrice: Math.max(1, Math.round(item.basePrice * mult * 0.70))
      };
    });
    return out;
  },

  generateLocalCaravanLots() {
    const bucket = this.getTimeBucket();
    const pool = [
      { itemId: 'res_quartz_sand', qty: 6, price: 62, minFurnaceLv: 2, caravanKey: 'desert' },
      { itemId: 'res_cactus_juice', qty: 4, price: 54, minFurnaceLv: 3, caravanKey: 'desert' },
      { itemId: 'res_medicinal_herbs', qty: 5, price: 72, minFurnaceLv: 3, caravanKey: 'jungle' },
      { itemId: 'res_tree_resin', qty: 5, price: 64, minFurnaceLv: 2, caravanKey: 'jungle' },
      { itemId: 'res_frost_crystal', qty: 3, price: 78, minFurnaceLv: 4, caravanKey: 'winter' },
      { itemId: 'mat_glass', qty: 3, price: 74, minFurnaceLv: 3, caravanKey: 'desert' },
      { itemId: 'mat_tanned_leather', qty: 3, price: 96, minFurnaceLv: 3, caravanKey: 'winter' },
      { itemId: 'item_repair_kit', qty: 2, price: 88, minFurnaceLv: 3, caravanKey: 'valley' },
      { itemId: 'potion_energy_brew', qty: 1, price: 92, minFurnaceLv: 6, caravanKey: 'alchemist' },
      { itemId: 'potion_healing_elixir', qty: 1, price: 108, minFurnaceLv: 6, caravanKey: 'alchemist' },
      { itemId: 'potion_frost_shield', qty: 1, price: 118, minFurnaceLv: 7, caravanKey: 'winter' },
      { itemId: 'potion_stone_skin', qty: 1, price: 132, minFurnaceLv: 7, caravanKey: 'alchemist' }
    ];
    const picked = [];
    const startIdx = bucket % pool.length;
    for (let i = 0; i < 6; i++) {
      const spec = pool[(startIdx + i * 2) % pool.length];
      picked.push({
        id: `local_${bucket}_${i}`,
        itemId: spec.itemId,
        qty: spec.qty,
        priceGold: spec.price,
        minFurnaceLv: spec.minFurnaceLv,
        caravanKey: spec.caravanKey,
        sold: Boolean(state._boughtLocalLots?.[`local_${bucket}_${i}`])
      });
    }
    return picked;
  },

  async fetchState() {
    this.prices = this.computeLocalPrices();
    this.nextRefreshAt = (this.getTimeBucket() + 1) * 30 * 60 * 1000;
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      this.loading = true;
      const data = await OnlineClient.api('/api/market/state', 'GET');
      this.loading = false;
      if (data && data.ok) {
        if (data.prices && Object.keys(data.prices).length > 0) this.prices = data.prices;
        if (Array.isArray(data.lots)) this.lots = data.lots;
        if (data.nextRefreshAt) this.nextRefreshAt = data.nextRefreshAt;
        if (state.activePanel === 'market') this.render();
        return;
      }
    }
    this.lots = this.generateLocalCaravanLots();
    if (state.activePanel === 'market') this.render();
  },

  open(tab = 'market') {
    this.activeTab = tab === 'board' ? 'board' : 'market';
    togglePanel('market');
    this.fetchState();
  },

  switchTab(tab) {
    SoundEngine.playClick();
    this.activeTab = tab === 'board' ? 'board' : 'market';
    this.render();
  },

  filterCat(cat) {
    SoundEngine.playClick();
    this.activeCat = cat;
    this.render();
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
    if ((state.gold || 0) < totalCost) {
      addFloatingText(player.x, player.y - 44, t('msg.need_gold', { cost: totalCost }), '#f87171');
      return;
    }
    state.gold -= totalCost;
    state[itemId] = (state[itemId] || 0) + pack;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 46, `+${pack} ${getResName(itemId)}`, '#4ade80');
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

  async buyCaravanLot(lotId) {
    const lot = this.lots.find(l => String(l.id) === String(lotId));
    if (!lot || lot.sold) return;
    const fLv = getFurnaceLevel();
    if (fLv < (lot.minFurnaceLv || 1) && !isCurrentPlayerAdmin()) {
      addFloatingText(player.x, player.y - 44, t('msg.need_furnace_lv', { lv: lot.minFurnaceLv }), '#f87171');
      return;
    }
    if ((state.gold || 0) < lot.priceGold) {
      addFloatingText(player.x, player.y - 44, t('msg.need_gold', { cost: lot.priceGold }), '#f87171');
      return;
    }
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected && !String(lot.id).startsWith('local_')) {
      const res = await OnlineClient.api('/api/market/buy-lot', 'POST', { lotId: lot.id, furnaceLv: fLv });
      if (!res || !res.ok) {
        addFloatingText(player.x, player.y - 44, res?.error || t('market.lot_sold'), '#f87171');
        this.fetchState();
        return;
      }
      lot.sold = true;
    } else {
      lot.sold = true;
      if (!state._boughtLocalLots) state._boughtLocalLots = {};
      state._boughtLocalLots[lot.id] = 1;
    }
    state.gold -= lot.priceGold;
    state[lot.itemId] = (state[lot.itemId] || 0) + lot.qty;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 46, `+${lot.qty} ${getResName(lot.itemId)}`, '#4ade80');
    updateHUD();
    this.render();
    saveGameProgress(false);
  },

  render() {
    const body = document.getElementById('marketPanelBody');
    if (!body) return;
    ['market', 'board'].forEach(tb => {
      const el = document.getElementById(`marketTab-${tb}`);
      if (el) el.classList.toggle('active', this.activeTab === tb);
    });
    if (!Object.keys(this.prices).length) this.prices = this.computeLocalPrices();
    if (!this.lots.length) this.lots = this.generateLocalCaravanLots();

    const fLv = getFurnaceLevel();
    const remSec = Math.max(0, Math.ceil(((this.nextRefreshAt || (Date.now() + 600000)) - Date.now()) / 1000));

    if (this.activeTab === 'board') {
      const lotsHtml = this.lots.map(lot => {
        const locked = fLv < (lot.minFurnaceLv || 1) && !isCurrentPlayerAdmin();
        const sellerLbl = t(`market.caravan.${lot.caravanKey || 'valley'}`);
        const srcHint = getResourceSourceHint(lot.itemId);
        return `
          <div class="item-card ${locked || lot.sold ? 'locked-card' : ''}" style="align-items:flex-start;">
            <div class="craft-big-icon">${texIcon(lot.itemId, 44)}</div>
            <div style="flex:1; min-width:0;">
              <div class="ic-title">${getResName(lot.itemId)} <span style="color:#fde047;">×${lot.qty}</span></div>
              <div class="ic-meta">🐫 ${sellerLbl}${srcHint ? ` · ${srcHint}` : ''}</div>
              <div class="ic-costs" style="margin:5px 0;">
                <span class="cost-chip">🪙 <b>${lot.priceGold}</b></span>
                ${locked ? `<span class="unlock-badge locked">🔒 ${t('panel.base.need_furnace_lv', { lv: lot.minFurnaceLv })}</span>` : ''}
              </div>
              <div style="margin-top:5px;">
                ${lot.sold
                  ? `<span class="cost-chip" style="color:#94a3b8;">✅ ${t('market.lot_sold')}</span>`
                  : `<button class="dlg-btn ${!locked && (state.gold || 0) >= lot.priceGold ? 'green' : ''}" onclick="ValleyMarket.buyCaravanLot('${lot.id}')">🛒 ${t('market.buy_lot_btn')}</button>`}
              </div>
            </div>
          </div>
        `;
      }).join('');
      body.innerHTML = `
        <div class="tribes-hint" style="margin-bottom:8px;">
          🐫 ${t('market.board_hint', { time: formatDuration(remSec), gold: Math.floor(state.gold || 0) })}
        </div>
        <div class="catalog-grid">${lotsHtml}</div>
      `;
      return;
    }

    const cats = ['all', 'res', 'mat', 'food', 'consumable', 'potion'];
    const catBar = `
      <div class="sub-tabs" style="margin-bottom:8px;">
        ${cats.map(c => `<button class="sub-tab ${this.activeCat === c ? 'active' : ''}" onclick="ValleyMarket.filterCat('${c}')">${t(`market.cat.${c}`)}</button>`).join('')}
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
              <button class="dlg-btn ${!locked && (state.gold || 0) >= buyTotal ? 'green' : ''}" onclick="ValleyMarket.buyItem('${it.id}')">🛒 +${pack} (${buyTotal} 🪙)</button>
              ${have > 0 ? `<button class="dlg-btn gold" onclick="ValleyMarket.sellItem('${it.id}')">💰 -${sellQty} (+${sellTotal} 🪙)</button>` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');

    body.innerHTML = `
      <div class="tribes-hint" style="margin-bottom:8px;">
        ⚖️ ${t('market.summary', { gold: Math.floor(state.gold || 0), lv: fLv, time: formatDuration(remSec) })}
      </div>
      ${catBar}
      <div class="catalog-grid">${rowsHtml}</div>
    `;
  }
};
