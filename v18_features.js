// =========================================================================
// V18_FEATURES.JS — ЕДИНЫЙ МОДУЛЬ ОБНОВЛЕНИЯ V18:
// 1. Монетарная экономика «Монеты Долины» (valley_coins), Монетный пресс (4/день UTC),
//    переплавка золотой руды, «Заказы Долины», «Ларец коллекционера» и Мешочки за Stars
// 2. Послойный рендер экипировки Paper Doll (броня, шлем, предмет в руке, конь + седло + конская броня)
// 3. Реальные набеги в стиле Clash of Clans на базы игроков + универсальный резолвер _damaged.png
// =========================================================================

const V18_PAID_SLOT_PRICES = [15, 20, 25, 30, 35, 45, 55, 65, 80, 100];

// =========================================================================
// 1. УНИВЕРСАЛЬНЫЙ РЕЗОЛВЕР РАЗРУШЕННЫХ ЗДАНИЙ (<имя>_damaged.png)
// =========================================================================
function resolveDamagedSpriteKey(baseSpriteKey) {
  if (!baseSpriteKey) return null;
  const clean = String(baseSpriteKey).replace(/^furnace_lvl_(\d+)$/, 'furnace_lv$1');
  const candidate = `${clean}_damaged`;
  if (typeof SPRITE_PATHS !== 'undefined' && SPRITE_PATHS[candidate]) {
    if (typeof ensureSpriteLoaded === 'function') ensureSpriteLoaded(candidate);
    if (typeof isSpriteReady === 'function' && isSpriteReady(candidate)) return candidate;
  }
  return null;
}

function getEffectiveFurnaceSprite(b) {
  if (!b) return 'furnace_lv1';
  const isTempered = Boolean(state?.furnaceTempered || (state?.furnaceStar || 0) >= 1);
  if ((b.level || 1) >= 10 && isTempered) {
    if (b.isDamaged) {
      return resolveDamagedSpriteKey('furnace_tempered_aura') || 'furnace_tempered_aura';
    }
    return 'furnace_tempered_aura';
  }
  const lv = Math.max(1, Math.min(10, b.level || 1));
  const baseKey = `furnace_lv${lv}`;
  if (b.isDamaged) {
    return resolveDamagedSpriteKey(baseKey) || baseKey;
  }
  return baseKey;
}

// =========================================================================
// 2. МОНЕТАРНАЯ ЭКОНОМИКА «МОНЕТЫ ДОЛИНЫ» (valley_coins)
// =========================================================================
const ValleyCoinsEconomy = {
  dailyMintsUsed: 0,
  dailyMintsMax: 4,
  mintFinishAt: 0,
  orders: [],
  ordersRefreshAt: 0,
  collectorShop: null,
  paidMarketSlots: 0,
  maxPaidMarketSlots: 10,
  PAID_SLOT_STARS_PRICES: [15, 20, 25, 35, 45, 55, 70, 85, 100, 120],

  getNextPaidSlotStarsPrice() {
    const paid = Math.max(0, Math.min(this.maxPaidMarketSlots, Number(this.paidMarketSlots || 0)));
    if (paid >= this.maxPaidMarketSlots) return null;
    return this.PAID_SLOT_STARS_PRICES[paid] || 120;
  },

  init() {
    if (typeof state !== 'undefined') {
      if (typeof state.valley_coins !== 'number') state.valley_coins = 100;
      if (!Array.isArray(state.unlockedHorseSkins)) state.unlockedHorseSkins = ['default'];
      if (!state.activeHorseSkin) state.activeHorseSkin = 'default';
      if (!state.equippedHelmet) state.equippedHelmet = 'none';
      if (!state.equippedHorseArmor) state.equippedHorseArmor = 'none';
      if (!state.ownedHelmets) state.ownedHelmets = { leather: false, iron: false, mithril: false };
      if (!state.ownedHorseArmors) state.ownedHorseArmors = { iron: false, mithril: false };
    }
    this.ensureLocalOrders();
    this.ensureLocalCollector();
    setTimeout(() => this.fetchState(), 1200);
    setInterval(() => this.updateCoinHudBadge(), 2500);
  },

  ensureLocalOrders() {
    if (Array.isArray(this.orders) && this.orders.length >= 4) return;
    const fLv = typeof getFurnaceLevel === 'function' ? getFurnaceLevel() : 1;
    const now = Date.now();
    this.orders = [
      { slotIdx: 0, id: `loc_ord_0_${now}`, customer: 'farm_elder',   need: { wheat: 6, bread: 2 },     coins: 75,  xp: 25, bpChance: 0.10, cooldownUntil: 0 },
      { slotIdx: 1, id: `loc_ord_1_${now}`, customer: 'lumber_guild', need: { wood: 12, stone: 8 },     coins: 85,  xp: 28, bpChance: 0.12, cooldownUntil: 0 },
      { slotIdx: 2, id: `loc_ord_2_${now}`, customer: 'miner_clan',   need: { coal: 8, iron: 5 },       coins: 95,  xp: 30, bpChance: 0.15, cooldownUntil: 0 },
      { slotIdx: 3, id: `loc_ord_3_${now}`, customer: 'tavern_chef',  need: fLv >= 3 ? { food_hearty_stew: 2, mat_tanned_leather: 2 } : { rawMeat: 4, carrot: 4 }, coins: fLv >= 3 ? 185 : 90, xp: fLv >= 3 ? 45 : 28, bpChance: 0.22, cooldownUntil: 0 }
    ];
    this.ordersRefreshAt = now + 2 * 3600 * 1000;
  },

  ensureLocalCollector() {
    const dayKey = new Date().toISOString().slice(0, 10);
    if (this.collectorShop && this.collectorShop.dayKey === dayKey) return;
    this.collectorShop = {
      dayKey,
      refreshAt: Date.now() + 24 * 3600 * 1000,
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
  },

  fetchEconomyState() {
    return this.fetchState();
  },

  async fetchState() {
    if (typeof OnlineClient === 'undefined' || !OnlineClient.connected) {
      this.updateCoinHudBadge();
      return;
    }
    const r = await OnlineClient.api('/api/economy/state', 'GET');
    if (r && r.ok && r.data?.ok) {
      const d = r.data;
      state.valley_coins = Number(d.valleyCoins ?? state.valley_coins ?? 100);
      this.dailyMintsUsed = Number(d.dailyMintsUsed || 0);
      this.dailyMintsMax = Number(d.dailyMintsMax || 4);
      this.mintFinishAt = Number(d.mintFinishAt || 0);
      if (Array.isArray(d.orders) && d.orders.length > 0) this.orders = d.orders;
      if (d.ordersRefreshAt) this.ordersRefreshAt = Number(d.ordersRefreshAt);
      if (d.collectorShop && Array.isArray(d.collectorShop.items)) this.collectorShop = d.collectorShop;
      this.paidMarketSlots = Math.max(0, Math.min(10, Number(d.paidMarketSlots || 0)));
      if (Array.isArray(d.unlockedHorseSkins)) state.unlockedHorseSkins = d.unlockedHorseSkins;
      if (d.activeHorseSkin) state.activeHorseSkin = d.activeHorseSkin;
      if (d.equippedArmor) state.equippedArmor = d.equippedArmor;
      if (d.equippedHelmet) state.equippedHelmet = d.equippedHelmet;
      if (d.equippedHorseArmor) state.equippedHorseArmor = d.equippedHorseArmor;
      if (d.furnaceTempered) state.furnaceTempered = true;
      if (typeof d.warehouseBonusSlots === 'number') state.warehouseBonusSlots = d.warehouseBonusSlots;
      if (d.weather && typeof setWeather === 'function') setWeather(d.weather, true);
      this.updateCoinHudBadge();
      if (state.activePanel === 'market' && typeof ValleyMarket !== 'undefined') ValleyMarket.render();
      if (state.activePanel === 'collector') this.renderCollectorPanel();
    }
  },

  updateCoinHudBadge() {
    const el = document.getElementById('hudValleyCoinsVal');
    if (el) el.textContent = String(Math.floor(state?.valley_coins ?? 100));
  },

  spawnFlyingCoinsAnimation(count = 7) {
    try {
      const target = document.getElementById('hudValleyCoinsChip');
      const rect = target ? target.getBoundingClientRect() : { left: 160, top: 20 };
      const sx = window.innerWidth * 0.5;
      const sy = window.innerHeight * 0.52;
      for (let i = 0; i < count; i++) {
        const img = document.createElement('img');
        img.src = 'assets/currency_valley_coin.png?v=18';
        img.className = 'flying-valley-coin';
        img.style.left = `${sx + (Math.random() - 0.5) * 60}px`;
        img.style.top = `${sy + (Math.random() - 0.5) * 40}px`;
        document.body.appendChild(img);
        const delay = i * 55;
        setTimeout(() => {
          img.style.transform = `translate(${Math.round(rect.left - sx)}px, ${Math.round(rect.top - sy)}px) scale(0.55)`;
          img.style.opacity = '0.2';
        }, 30 + delay);
        setTimeout(() => img.remove(), 750 + delay);
      }
    } catch {}
  },

  // --- ПЕРЕПЛАВКА ЗОЛОТОЙ РУДЫ В СЛИТОК (ПЕЧЬ УР. 4+) ---
  renderGoldSmeltAndMintHTML() {
    const fLv = typeof getFurnaceLevel === 'function' ? getFurnaceLevel() : 1;
    const oreHave = Math.floor(typeof getAvailableResourceCount === 'function' ? getAvailableResourceCount('res_gold_ore') : (state.res_gold_ore || 0));
    const coalHave = Math.floor(typeof getAvailableResourceCount === 'function' ? getAvailableResourceCount('coal') : (state.coal || 0));
    const ingotHave = Math.floor(typeof getAvailableResourceCount === 'function' ? getAvailableResourceCount('mat_gold_ingot') : (state.mat_gold_ingot || 0));
    const canSmelt = fLv >= 4 && oreHave >= 2 && coalHave >= 1;

    const hasPress = (scenes?.world?.buildings || []).some(b => b.type === 'coin_press' && !b.isConstructing && !b.isDamaged);
    const now = Date.now();
    const isMinting = this.mintFinishAt > now;
    const mintReady = this.mintFinishAt > 0 && this.mintFinishAt <= now;
    const remMints = Math.max(0, (this.dailyMintsMax || 4) - (this.dailyMintsUsed || 0));
    const remSec = isMinting ? Math.ceil((this.mintFinishAt - now) / 1000) : 0;

    return `
      <div class="tribes-hint" style="border-color:#facc15; background:rgba(133,77,14,0.22); margin:8px 0;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:8px;">
            ${texIcon('mat_gold_ingot', 32)}
            <div>
              <div style="font-weight:900; color:#fef08a;">🪙 ${t('v18.smelt_gold_title')} <span style="color:#fde047;">(${ingotHave})</span></div>
              <div style="font-size:10.5px; color:#cbd5e1;">${fLv >= 4 ? t('v18.smelt_gold_desc') : t('panel.base.need_furnace_lv', { lv: 4 })}</div>
            </div>
          </div>
          <button class="dlg-btn ${canSmelt ? 'gold' : ''}" ${fLv < 4 ? 'disabled' : ''} onclick="ValleyCoinsEconomy.smeltGoldOreToIngot(1)">🔥 ×1</button>
        </div>
        <div class="ic-costs" style="margin-top:6px;">${formatCosts({ res_gold_ore: 2, coal: 1 })}</div>
      </div>

      <div class="tribes-hint" style="border-color:#fbbf24; background:rgba(120,53,15,0.26); margin:8px 0;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:8px;">
            ${texIcon('building_coin_press', 36)}
            <div>
              <div style="font-weight:900; color:#fde047;">${texIcon('currency_valley_coin', 16)} ${t('v18.coin_press_title')} <span class="ltr-num" style="color:#93c5fd;">(${remMints}/4)</span></div>
              <div style="font-size:10.5px; color:#cbd5e1;">${t('v18.coin_press_desc')}</div>
            </div>
          </div>
          <div>
            ${mintReady
              ? `<button class="dlg-btn green" onclick="ValleyCoinsEconomy.claimCoinPress()">${texIcon('currency_valley_coin', 16)} +50 ${t('v18.claim_coins')}</button>`
              : (isMinting
                ? `<span class="cost-chip ltr-num" style="color:#fde047;">⏱️ ${formatDuration(remSec)}</span>`
                : `<button class="dlg-btn ${hasPress && remMints > 0 && ingotHave >= 1 && coalHave >= 2 ? 'gold' : ''}" onclick="ValleyCoinsEconomy.startCoinPress()">🪙 ${t('v18.mint_start_btn')}</button>`)}
          </div>
        </div>
        <div class="ic-costs" style="margin-top:6px;">
          ${formatCosts({ mat_gold_ingot: 1, coal: 2 })}
          ${!hasPress ? `<span class="unlock-badge locked">🔒 ${t('v18.need_coin_press')}</span>` : ''}
        </div>
      </div>
    `;
  },

  smeltGoldOreToIngot(times = 1) {
    const fLv = typeof getFurnaceLevel === 'function' ? getFurnaceLevel() : 1;
    if (fLv < 4 && !isCurrentPlayerAdmin()) {
      showGameToast(t('panel.base.need_furnace_lv', { lv: 4 }), 'warn');
      return;
    }
    const cost = { res_gold_ore: 2 * times, coal: 1 * times };
    const miss = typeof getFirstMissingResourceSmart === 'function' ? getFirstMissingResourceSmart(cost) : null;
    if (miss && !isCurrentPlayerAdmin()) {
      addFloatingText(player.x, player.y - 44, t('msg.missing_res', { name: getResName(miss) }), '#f87171');
      return;
    }
    if (!isCurrentPlayerAdmin()) consumeResourcesSmart(cost);
    state.mat_gold_ingot = (state.mat_gold_ingot || 0) + times;
    SoundEngine.playCraft();
    showGameToast(`+${times} ${getResName('mat_gold_ingot')}`, 'gold', '🪙');
    updateHUD();
    if (state.activePanel === 'base') renderBasePanel();
    saveGameProgress(false);
  },

  async startCoinPress() {
    const hasPress = (scenes?.world?.buildings || []).some(b => b.type === 'coin_press' && !b.isConstructing && !b.isDamaged);
    if (!hasPress && !isCurrentPlayerAdmin()) {
      showGameToast(t('v18.need_coin_press'), 'warn');
      return;
    }
    if ((this.dailyMintsUsed || 0) >= 4) {
      showGameToast(t('v18.mint_limit_reached'), 'warn');
      return;
    }
    const cost = { mat_gold_ingot: 1, coal: 2 };
    const miss = typeof getFirstMissingResourceSmart === 'function' ? getFirstMissingResourceSmart(cost) : null;
    if (miss && !isCurrentPlayerAdmin()) {
      addFloatingText(player.x, player.y - 44, t('msg.missing_res', { name: getResName(miss) }), '#f87171');
      return;
    }
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/coin-press/start', 'POST', {});
      if (!r || !r.ok) {
        showGameToast(r?.data?.error || t('v18.mint_limit_reached'), 'warn');
        return;
      }
      this.dailyMintsUsed = r.data.dailyMintsUsed;
      this.mintFinishAt = r.data.mintFinishAt;
    } else {
      this.dailyMintsUsed = (this.dailyMintsUsed || 0) + 1;
      this.mintFinishAt = Date.now() + 30 * 60 * 1000;
    }
    if (!isCurrentPlayerAdmin()) consumeResourcesSmart(cost);
    SoundEngine.playBuild();
    showGameToast(t('v18.mint_started_toast'), 'gold', '🪙');
    updateHUD();
    if (state.activePanel === 'base') renderBasePanel();
    saveGameProgress(false);
  },

  async claimCoinPress() {
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/coin-press/claim', 'POST', {});
      if (!r || !r.ok) { showGameToast(r?.data?.error || 'Wait', 'warn'); return; }
      state.valley_coins = Number(r.data.valleyCoins || ((state.valley_coins || 0) + 50));
      this.mintFinishAt = 0;
    } else {
      state.valley_coins = (state.valley_coins || 0) + 50;
      this.mintFinishAt = 0;
    }
    this.spawnFlyingCoinsAnimation(8);
    SoundEngine.playCraft();
    showGameToast(`+50 ${t('v18.valley_coins')}`, 'gold', '🪙');
    this.updateCoinHudBadge();
    if (state.activePanel === 'base') renderBasePanel();
    saveGameProgress(false);
  },

  // --- ДОСКА КОНТРАКТОВ «ЗАКАЗЫ ДОЛИНЫ» (4 ЗАКАЗА) ---
  renderOrdersBoardHTML() {
    this.ensureLocalOrders();
    const now = Date.now();
    const remBoard = Math.max(0, Math.ceil(((this.ordersRefreshAt || now) - now) / 1000));
    const cards = this.orders.map((ord, idx) => {
      const onCd = (ord.cooldownUntil || 0) > now;
      const cdSec = onCd ? Math.ceil((ord.cooldownUntil - now) / 1000) : 0;
      const canSend = !onCd && (isCurrentPlayerAdmin() || (typeof hasResourcesSmart === 'function' ? hasResourcesSmart(ord.need) : false));
      const canSlotRefresh = !onCd && ((ord.slotRefreshCd || 0) <= now);
      return `
        <div class="item-card order-card" style="flex-direction:column; align-items:stretch;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:5px;">
            <span class="ic-title">🐴 ${t(`v18.ord_cust.${ord.customer || 'farm_elder'}`)}</span>
            <span class="cost-chip" style="color:#fde047; font-weight:900;">${texIcon('currency_valley_coin', 15)} +${ord.coins} · ⭐ +${ord.xp} XP</span>
          </div>
          ${onCd
            ? `<div class="ic-meta" style="padding:10px 0; text-align:center;">⏳ ${t('v18.order_next_in', { time: formatDuration(cdSec) })}</div>`
            : `
              <div class="ic-costs" style="margin-bottom:8px;">${formatCosts(ord.need)}</div>
              <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center; justify-content:space-between;">
                <button class="dlg-btn ${canSend ? 'green' : ''}" onclick="ValleyCoinsEconomy.completeOrder(${idx})">🚚 ${t('v18.send_caravan_btn')}</button>
                <button class="tribe-btn" ${canSlotRefresh ? '' : 'disabled style="opacity:0.45;"'} onclick="ValleyCoinsEconomy.refreshOrderSlot(${idx})">🔄 30m</button>
              </div>
            `}
        </div>
      `;
    }).join('');
    return `
      <div class="tribes-hint" style="margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
        <span>🚚 ${t('v18.orders_hint', { time: formatDuration(remBoard) })}</span>
        <span style="font-weight:900; color:#fde047;">${texIcon('currency_valley_coin', 16)} ${Math.floor(state.valley_coins ?? 100)}</span>
      </div>
      <div class="catalog-grid">${cards}</div>
    `;
  },

  async completeOrder(slotIdx) {
    const ord = this.orders[slotIdx];
    if (!ord || (ord.cooldownUntil || 0) > Date.now()) return;
    if (!isCurrentPlayerAdmin()) {
      const miss = typeof getFirstMissingResourceSmart === 'function' ? getFirstMissingResourceSmart(ord.need) : null;
      if (miss) {
        addFloatingText(player.x, player.y - 44, t('msg.missing_res', { name: getResName(miss) }), '#f87171');
        return;
      }
    }
    let gainedCoins = ord.coins || 80;
    let gainedXp = ord.xp || 25;
    let gotBp = false;
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/orders/complete', 'POST', { slotIdx });
      if (!r || !r.ok) { showGameToast(r?.data?.error || 'Error', 'warn'); return; }
      state.valley_coins = Number(r.data.valleyCoins);
      gainedCoins = Number(r.data.gainedCoins || gainedCoins);
      gainedXp = Number(r.data.gainedXp || gainedXp);
      gotBp = Boolean(r.data.gotBlueprint);
      if (Array.isArray(r.data.orders)) this.orders = r.data.orders;
    } else {
      state.valley_coins = (state.valley_coins || 0) + gainedCoins;
      gotBp = Math.random() < (ord.bpChance || 0.12);
      ord.cooldownUntil = Date.now() + 3 * 60 * 1000;
    }
    if (!isCurrentPlayerAdmin()) consumeResourcesSmart(ord.need);
    state.xp = (state.xp || 0) + gainedXp;
    if (gotBp) state.valley_blueprints = (state.valley_blueprints || 0) + 1;
    if (typeof syncPlayerLevel === 'function') syncPlayerLevel();
    this.spawnFlyingCoinsAnimation(8);
    SoundEngine.playCraft();
    showGameToast(t('v18.order_done_toast', { coins: gainedCoins, xp: gainedXp }) + (gotBp ? ' +1 📜!' : ''), 'gold', '🚚');
    this.updateCoinHudBadge();
    updateHUD();
    if (state.activePanel === 'market' && typeof ValleyMarket !== 'undefined') ValleyMarket.render();
    saveGameProgress(false);
  },

  async refreshOrderSlot(slotIdx) {
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/orders/refresh', 'POST', { slotIdx });
      if (!r || !r.ok) { showGameToast(r?.data?.error || 'Cooldown 30m', 'warn'); return; }
      if (Array.isArray(r.data.orders)) this.orders = r.data.orders;
    } else if (this.orders[slotIdx]) {
      this.orders[slotIdx].slotRefreshCd = Date.now() + 30 * 60 * 1000;
      this.orders[slotIdx].coins = 85 + Math.floor(Math.random() * 85);
    }
    SoundEngine.playClick();
    if (state.activePanel === 'market' && typeof ValleyMarket !== 'undefined') ValleyMarket.render();
  },

  // --- «ЛАРЕЦ КОЛЛЕКЦИОНЕРА» (ЕЖЕДНЕВНО ЗА МОНЕТЫ ДОЛИНЫ) + МЕШОЧКИ ЗА STARS ---
  openCollectorPanel() {
    this.ensureLocalCollector();
    togglePanel('collector');
    this.renderCollectorPanel();
    this.fetchState();
  },

  renderCollectorPanel() {
    const body = document.getElementById('collectorPanelBody');
    if (!body) return;
    this.ensureLocalCollector();
    const shop = this.collectorShop;
    const remSec = Math.max(0, Math.ceil(((shop.refreshAt || Date.now() + 3600000) - Date.now()) / 1000));
    const coins = Math.floor(state.valley_coins ?? 100);

    const cards = (shop.items || []).map(it => {
      const bought = (shop.boughtIds || []).includes(it.id);
      const canBuy = !bought && (coins >= it.priceCoins || isCurrentPlayerAdmin());
      return `
        <div class="item-card ${bought ? 'locked-card' : ''}" style="align-items:flex-start;">
          <div class="craft-big-icon">${texIcon(it.icon, 48)}</div>
          <div style="flex:1; min-width:0;">
            <div class="ic-title">${t(`v18.col.${it.id}.name`)}</div>
            <div class="ic-meta">${t(`v18.col.${it.id}.desc`)}</div>
            <div style="margin-top:7px;">
              ${bought
                ? `<span class="cost-chip" style="color:#6ee7b7;">✅ ${t('panel.stars.owned')}</span>`
                : `<button class="dlg-btn ${canBuy ? 'gold' : ''}" onclick="ValleyCoinsEconomy.buyCollectorItem('${it.id}')">${texIcon('currency_valley_coin', 16)} ${it.priceCoins}</button>`}
            </div>
          </div>
        </div>
      `;
    }).join('');

    body.innerHTML = `
      <div class="tribes-hint" style="border-color:#facc15; background:rgba(133,77,14,0.2); margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
        <div>
          <div style="font-weight:900; color:#fde047;">${texIcon('item_collectors_chest', 20)} ${t('v18.collector_hint', { time: formatDuration(remSec) })}</div>
          <div style="font-size:11px; color:#e2e8f0; margin-top:2px;">${t('v18.balance_lbl')}: <b class="ltr-num" style="color:#fde047;">${coins}</b> ${texIcon('currency_valley_coin', 15)}</div>
        </div>
        <button class="dlg-btn gold" onclick="ValleyCoinsEconomy.openCoinPouchesModal()">⭐ + ${t('v18.buy_coins_btn')}</button>
      </div>
      <div class="catalog-grid">${cards}</div>
    `;
  },

  async buyCollectorItem(itemId) {
    this.ensureLocalCollector();
    const it = (this.collectorShop.items || []).find(x => x.id === itemId);
    if (!it) return;
    if ((state.valley_coins ?? 0) < it.priceCoins && !isCurrentPlayerAdmin()) {
      showGameToast(t('v18.err_not_enough_coins'), 'warn');
      return;
    }
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/collector/buy', 'POST', { itemId });
      if (!r || !r.ok) { showGameToast(r?.data?.error || t('v18.err_not_enough_coins'), 'warn'); return; }
      state.valley_coins = Number(r.data.valleyCoins);
      this.collectorShop = r.data.collectorShop;
      state.unlockedHorseSkins = r.data.unlockedHorseSkins || state.unlockedHorseSkins;
      state.activeHorseSkin = r.data.activeHorseSkin || state.activeHorseSkin;
      state.warehouseBonusSlots = Number(r.data.warehouseBonusSlots || 0);
    } else {
      if (!isCurrentPlayerAdmin()) state.valley_coins -= it.priceCoins;
      this.collectorShop.boughtIds.push(itemId);
      if (it.kind === 'horse_skin') {
        if (!state.unlockedHorseSkins.includes(it.value)) state.unlockedHorseSkins.push(it.value);
        state.activeHorseSkin = it.value;
      } else if (it.kind === 'warehouse') {
        state.warehouseBonusSlots = (state.warehouseBonusSlots || 0) + 1;
      }
    }
    if (it.kind === 'item') {
      state[it.value] = (state[it.value] || 0) + (it.qty || 1);
    } else if (it.kind === 'decor') {
      if (!state.unlockedDecors) state.unlockedDecors = {};
      state.unlockedDecors[it.value] = true;
    } else if (it.kind === 'horse_skin') {
      state.ownedMounts = state.ownedMounts || {};
      state.ownedMounts.horse_fast = true;
      if (!state.activeMount) state.activeMount = 'horse_fast';
      if (typeof ensureSpriteLoaded === 'function') {
        ensureSpriteLoaded(it.value === 'white' ? 'horse_skin_white' : 'horse_skin_black', true);
      }
    }
    SoundEngine.playCraft();
    showGameToast(t('toast.purchased', { item: t(`v18.col.${it.id}.name`) }), 'gold', '🎁');
    this.updateCoinHudBadge();
    updateHUD();
    this.renderCollectorPanel();
    saveGameProgress(false);
  },

  openCoinPouchesModal() {
    togglePanel('stars');
  },

  async buyPaidMarketSlot() {
    if (this.paidMarketSlots >= 10) {
      showGameToast(t('v18.max_paid_slots'), 'warn');
      return;
    }
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      await OnlineClient.purchaseStarsItem('market_paid_slot');
      setTimeout(() => {
        this.fetchState();
        if (typeof ValleyMarket !== 'undefined') ValleyMarket.fetchState();
      }, 600);
    } else {
      this.paidMarketSlots = Math.min(10, this.paidMarketSlots + 1);
      if (typeof ValleyMarket !== 'undefined') {
        ValleyMarket.marketSlots = 3 + this.paidMarketSlots;
        ValleyMarket.render();
      }
      showGameToast(t('market.slot_unlocked', { n: 3 + this.paidMarketSlots }), 'gold', '⭐');
    }
  }
};

// =========================================================================
// 3. ПОСЛОЙНАЯ ОТРИСОВКА ЭКИПИРОВКИ (PAPER DOLL) + КОНЬ + ПРЕВЬЮ В ИНВЕНТАРЕ
// =========================================================================
const PaperDollRenderer = {
  ARMOR_SPRITE: {
    leather: 'equip_armor_leather',
    iron: 'equip_armor_iron',
    obsidian: 'equip_armor_iron',
    mithril: 'equip_armor_mithril'
  },
  HELMET_SPRITE: {
    leather: 'equip_helmet_leather',
    iron: 'equip_helmet_iron',
    mithril: 'equip_helmet_mithril'
  },
  HORSE_ARMOR_SPRITE: {
    iron: 'equip_horse_armor_iron',
    mithril: 'equip_horse_armor_mithril'
  },

  getHorseSpriteKey(activeMount, horseSkin) {
    if (horseSkin === 'black' || horseSkin === 'horse_skin_black') return 'horse_skin_black';
    if (horseSkin === 'white' || horseSkin === 'horse_skin_white') return 'horse_skin_white';
    const mSpec = typeof MOUNTS_CATALOG !== 'undefined' ? MOUNTS_CATALOG[activeMount] : null;
    return mSpec ? mSpec.sprite : 'horse_fast';
  },

  getHandSpriteForTool(toolId, hasCompositeBow = false) {
    if (!toolId) return null;
    if (toolId === 'bow' || toolId === 'ammo_fire_arrows') {
      return hasCompositeBow ? 'craft_composite_bow' : 'bow_inventory';
    }
    const map = {
      axe: 'axe_inventory',
      pickaxe: 'pickaxe_inventory',
      drill: 'drill_energy_icon',
      sword: 'sword_inventory',
      shovel: 'shovel_inventory',
      hoe: 'hoe_inventory',
      watering_can: 'tool_watering_can',
      torch: 'torch_inventory',
      fishing_rod: 'fishing_rod_inventory'
    };
    return map[toolId] || null;
  },

  drawLayeredEntity(targetCtx, opts) {
    const x = opts.x;
    const baseY = opts.baseY !== undefined ? opts.baseY : (opts.y ?? 0);
    const z = opts.z || 0;
    const kScale = opts.kScale !== undefined ? opts.kScale : (opts.drawWidth ? opts.drawWidth / 50 : 1);
    const flip = opts.flip !== undefined ? Boolean(opts.flip) : Boolean(opts.facingLeft);
    const isMounted = Boolean(opts.isMounted);
    const activeMount = opts.activeMount || 'horse_fast';
    const horseSkin = opts.horseSkin || opts.activeHorseSkin || 'default';
    const hasSaddle = Boolean(opts.hasSaddle);
    const horseArmor = opts.horseArmor || opts.equippedHorseArmor || 'none';
    const armor = opts.armor || opts.equippedArmor || 'none';
    const helmet = opts.helmet || opts.equippedHelmet || 'none';
    const handToolId = opts.handToolId || opts.activeToolId || null;
    const hasCompositeBow = Boolean(opts.hasCompositeBow);
    const hasFireArrows = Boolean(opts.hasFireArrows);
    const swingTimer = opts.swingTimer !== undefined ? opts.swingTimer : (opts.swingProgress ? Math.round((1 - opts.swingProgress) * 12) : 0);
    const bowChargePct = opts.bowChargePct !== undefined ? opts.bowChargePct : (opts.isBowDrawing ? 1 : 0);
    const hitFlash = Boolean(opts.hitFlash);
    const isNightOrMine = opts.isNightOrMine !== undefined ? Boolean(opts.isNightOrMine) : Boolean(typeof isMineScene === 'function' && isMineScene());

    const drawImgCenteredBottom = (sprKey, ax, ay, wPx, flipX = false, extraRot = 0, pivotY = 0.5) => {
      if (!sprKey) return;
      const resolved = typeof resolveSpriteKey === 'function' ? resolveSpriteKey(sprKey) : sprKey;
      if (typeof ensureSpriteLoaded === 'function') ensureSpriteLoaded(resolved);
      const img = typeof SPRITES !== 'undefined' ? SPRITES[resolved] : null;
      if (!img || !img.complete || img.naturalWidth === 0) return;
      const ratio = img.naturalHeight / img.naturalWidth;
      const dw = wPx;
      const dh = wPx * ratio;
      targetCtx.save();
      targetCtx.translate(Math.round(ax), Math.round(ay));
      if (flipX) targetCtx.scale(-1, 1);
      if (extraRot) targetCtx.rotate(extraRot);
      targetCtx.drawImage(img, -dw / 2, -dh * pivotY, dw, dh);
      targetCtx.restore();
    };

    // --- 1. СЛОЙ КОНЯ + СЕДЛА + КОНСКОЙ БРОНИ (если верхом) ---
    if (isMounted) {
      const horseKey = this.getHorseSpriteKey(activeMount, horseSkin);
      const horseY = baseY + 8 * kScale - z * kScale;
      drawImgCenteredBottom(horseKey, x, horseY, 78 * kScale, flip, 0, 1.0);
      if (hasSaddle) {
        drawImgCenteredBottom('equip_horse_saddle', x + (flip ? 2 : -2) * kScale, horseY - 22 * kScale, 36 * kScale, flip, 0, 1.0);
      }
      const haSpr = this.HORSE_ARMOR_SPRITE[horseArmor];
      if (haSpr) {
        drawImgCenteredBottom(haSpr, x + (flip ? -6 : 6) * kScale, horseY - 10 * kScale, 52 * kScale, flip, 0, 1.0);
      }
    }

    // --- 2. ПОСАДКА ПЕРСОНАЖА (ПОДНЯТА ВЫШЕ В СЕДЛЕ, НОГИ СПРЯТАНЫ ЗА КОРПУСОМ КОНЯ!) ---
    const charAnchorY = isMounted
      ? (baseY - (z + 20) * kScale)   // Поднято выше в седле!
      : (baseY - z * kScale + 6 * kScale);
    const charW = (isMounted ? 47 : 50) * kScale;
    const charX = isMounted ? (x + (flip ? 2 : -2) * kScale) : x;

    // Вычисляем точную реальную высоту спрайта main_character для идеального попадания брони и шлема!
    const mcImg = typeof SPRITES !== 'undefined' ? SPRITES.main_character : null;
    const charRatio = (mcImg && mcImg.naturalWidth > 0) ? (mcImg.naturalHeight / mcImg.naturalWidth) : 1.55;
    const charH = charW * charRatio;

    targetCtx.save();
    if (hitFlash) {
      targetCtx.filter = 'brightness(1.5) sepia(1) hue-rotate(-45deg) saturate(3)';
    }
    if (isMounted) {
      // Обрезаем только нижнюю часть ног ниже пояса за седлом, не обрезая шлем сверху!
      targetCtx.beginPath();
      targetCtx.rect(charX - charW * 0.95, charAnchorY - charH * 1.25, charW * 1.9, charH * 0.95);
      targetCtx.clip();
    }

    // Слой 2a: Базовый спрайт персонажа
    drawImgCenteredBottom('main_character', charX, charAnchorY, charW, flip, 0, 1.0);

    // Слой 2b: Нагрудная броня точно поверх торса
    const armorSpr = this.ARMOR_SPRITE[armor];
    if (armorSpr) {
      drawImgCenteredBottom(armorSpr, charX, charAnchorY - charH * 0.36, charW * 0.56, flip, 0, 1.0);
    }

    // Слой 2c: Шлем строго поверх головы персонажа
    const helmSpr = this.HELMET_SPRITE[helmet];
    if (helmSpr) {
      drawImgCenteredBottom(helmSpr, charX, charAnchorY - charH * 0.72, charW * 0.44, flip, 0, 1.0);
    }
    targetCtx.restore();

    // --- 3. АКТИВНЫЙ ПРЕДМЕТ В РУКЕ (С ВЗМАХОМ / НАТЯЖЕНИЕМ ЛУКА / СВЕЧЕНИЕМ ФАКЕЛА) ---
    const handSpr = this.getHandSpriteForTool(handToolId, hasCompositeBow);
    if (handSpr) {
      const dirSign = flip ? -1 : 1;
      const hx = charX + dirSign * 16 * kScale;
      const hy = charAnchorY - 22 * kScale;
      let rot = 0;
      const isBow = handToolId === 'bow' || handToolId === 'ammo_fire_arrows';

      if (swingTimer > 0 && !isBow) {
        // Плавная анимация взмаха -45° -> +65°
        const prog = 1 - Math.min(1, swingTimer / 12);
        const deg = -45 + prog * 110;
        rot = (deg * Math.PI) / 180;
      } else if (isBow && bowChargePct > 0) {
        rot = -0.18 * bowChargePct;
      }

      if (handToolId === 'torch' && isNightOrMine) {
        targetCtx.save();
        const gr = targetCtx.createRadialGradient(hx, hy - 8 * kScale, 2, hx, hy - 8 * kScale, 32 * kScale);
        gr.addColorStop(0, 'rgba(255, 220, 120, 0.72)');
        gr.addColorStop(1, 'rgba(255, 130, 20, 0)');
        targetCtx.fillStyle = gr;
        targetCtx.beginPath();
        targetCtx.arc(hx, hy - 8 * kScale, 32 * kScale, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.restore();
      }

      drawImgCenteredBottom(handSpr, hx, hy, (isBow ? 28 : 26) * kScale, flip, rot, 0.55);

      if (isBow && hasFireArrows) {
        targetCtx.save();
        targetCtx.fillStyle = '#fb923c';
        targetCtx.beginPath();
        targetCtx.arc(hx + dirSign * 11 * kScale, hy - 3 * kScale, 3.8 * kScale, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.restore();
      }
    }

    // Возвращаем точную высоту для никнейма СТРОГО ВЫШЕ ГОЛОВЫ (учитывая реальный рост спрайта и посадку на коне!)
    return charAnchorY - charH * (isMounted ? 1.12 : 1.06);
  },

  renderInventoryPreview() {
    const cv = document.getElementById('paperDollPreviewCanvas');
    if (!cv) return;
    const pctx = cv.getContext('2d');
    pctx.clearRect(0, 0, cv.width, cv.height);
    const bg = pctx.createLinearGradient(0, 0, 0, cv.height);
    bg.addColorStop(0, '#1e293b');
    bg.addColorStop(1, '#0f172a');
    pctx.fillStyle = bg;
    pctx.fillRect(0, 0, cv.width, cv.height);

    // Предзагрузка и авто-перерисовка если спрайт коня/брони ещё подгружается
    const neededSprites = [
      'main_character',
      this.getHorseSpriteKey(state.activeMount || 'horse_fast', state.activeHorseSkin || 'default'),
      this.ARMOR_SPRITE[state.equippedArmor || 'none'],
      this.HELMET_SPRITE[state.equippedHelmet || 'none'],
      this.HORSE_ARMOR_SPRITE[state.equippedHorseArmor || 'none'],
      state.upgrades?.horse_saddle ? 'equip_horse_saddle' : null
    ].filter(Boolean);
    let anyPending = false;
    neededSprites.forEach(sk => {
      const resolved = typeof resolveSpriteKey === 'function' ? resolveSpriteKey(sk) : sk;
      if (typeof ensureSpriteLoaded === 'function') ensureSpriteLoaded(resolved, true);
      const im = typeof SPRITES !== 'undefined' ? SPRITES[resolved] : null;
      if (!im || !im.complete || im.naturalWidth === 0) anyPending = true;
    });

    const activeTool = typeof getActiveHotbarTool === 'function' ? getActiveHotbarTool() : null;
    // Слева — Герой в экипировке
    this.drawLayeredEntity(pctx, {
      x: 72, baseY: 112, kScale: 1.35, flip: false,
      isMounted: false,
      armor: state.equippedArmor || 'none',
      helmet: state.equippedHelmet || 'none',
      handToolId: activeTool?.id || 'sword',
      hasCompositeBow: Boolean(state.upgrades?.composite_bow),
      hasFireArrows: (state.ammo_fire_arrows || 0) > 0
    });
    // Справа — Всадник на коне с мастью, седлом и конской бронёй
    this.drawLayeredEntity(pctx, {
      x: 204, baseY: 112, kScale: 1.15, flip: false,
      isMounted: true,
      activeMount: state.activeMount || 'horse_fast',
      horseSkin: state.activeHorseSkin || 'default',
      hasSaddle: Boolean(state.upgrades?.horse_saddle),
      horseArmor: state.equippedHorseArmor || 'none',
      armor: state.equippedArmor || 'none',
      helmet: state.equippedHelmet || 'none',
      handToolId: activeTool?.id || 'sword'
    });

    if (anyPending && !this._previewRetryScheduled) {
      this._previewRetryScheduled = true;
      setTimeout(() => {
        this._previewRetryScheduled = false;
        this.renderInventoryPreview();
      }, 280);
    }
  },

  equipSlot(slotType, value) {
    if (slotType === 'armor') state.equippedArmor = value;
    else if (slotType === 'helmet') state.equippedHelmet = value;
    else if (slotType === 'horse_armor' || slotType === 'horseArmor') state.equippedHorseArmor = value;
    else if (slotType === 'horse_skin' || slotType === 'horseSkin') {
      state.activeHorseSkin = value === 'horse_skin_black' ? 'black' : (value === 'horse_skin_white' ? 'white' : value);
    }
    SoundEngine.playClick();
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      OnlineClient.api('/api/gear/equip', 'POST', {
        equippedArmor: state.equippedArmor,
        equippedHelmet: state.equippedHelmet,
        equippedHorseArmor: state.equippedHorseArmor,
        activeHorseSkin: state.activeHorseSkin
      });
    }
    this.renderInventoryPreview();
    if (typeof renderChestAndInventoryUI === 'function') renderChestAndInventoryUI();
    if (typeof updateHUD === 'function') updateHUD();
    saveGameProgress(false);
  }
};

// =========================================================================
// 4. РЕАЛЬНЫЕ НАБЕГИ В СТИЛЕ CLASH OF CLANS НА БАЗЫ ИГРОКОВ
// =========================================================================
const CoCBaseRaid = {
  active: null, // { targetUserId, targetName, savedOwnWorld, totalBuildings, destroyedUids: Set, endsAt, defenderGuards: [] }

  async startRealRaid(targetUserId) {
    if (!targetUserId) return;
    if (typeof OnlineClient === 'undefined' || !OnlineClient.connected) {
      showGameToast(t('online.need_server'), 'warn');
      return;
    }
    const r = await OnlineClient.api(`/api/pvp/raid-base/${encodeURIComponent(targetUserId)}`, 'GET');
    if (!r || !r.ok || !r.data?.defender) {
      showGameToast(r?.data?.error || 'Target unavailable', 'warn');
      return;
    }
    const def = r.data.defender;
    const savedOwnWorld = {
      buildings: scenes.world.buildings.map(b => ({ ...b })),
      crops: (state.crops || []).map(c => ({ ...c })),
      raidEnemies: (state.activeRaidEnemies || []).map(e => ({ ...e })),
      cityGuards: (state.cityGuards || []).map(g => ({ ...g })),
      scene: state.scene,
      px: player.x,
      py: player.y
    };

    const defBuildings = (def.buildings || []).map(b => {
      const mhp = typeof getBuildingMaxHp === 'function' ? Math.round(getBuildingMaxHp(b) * 0.25) : 160;
      return { ...b, isDefenderBuilding: true, isDamaged: Boolean(b.isDamaged), maxHp: mhp, hp: b.isDamaged ? 0 : mhp };
    });
    const intactCount = Math.max(1, defBuildings.filter(b => !b.isDamaged && b.type !== 'wooden_bridge' && b.type !== 'rails_track').length);

    // Защитники вражеской базы (стража из казарм/армии)
    const guardCnt = Math.max(2, Math.min(8, (def.army || []).length || (def.furnaceLv || 1) + 1));
    const defEnemies = [];
    for (let i = 0; i < guardCnt; i++) {
      const ang = (i / guardCnt) * Math.PI * 2;
      defEnemies.push({
        uid: `def_g_${i}_${Date.now()}`,
        isRaidEnemy: true,
        isBoss: i === 0 && (def.furnaceLv || 1) >= 4,
        sprite: i % 2 === 0 ? 'unit_infantry' : 'unit_archer',
        name: `🛡️ ${def.name}`,
        x: (210 + Math.cos(ang) * 7.5) * TILE_W,
        y: (150 + Math.sin(ang) * 6.5) * TILE_H,
        vx: 0, vy: 0, facingLeft: false,
        hp: 45 + (def.furnaceLv || 1) * 12,
        maxHp: 45 + (def.furnaceLv || 1) * 12,
        speed: 1.85, dmg: 0.55 + (def.furnaceLv || 1) * 0.08,
        attackCd: 0, hurtAnimTimer: 0
      });
    }

    this.active = {
      targetUserId: def.userId,
      targetName: def.name,
      savedOwnWorld,
      totalBuildings: intactCount,
      destroyedUids: new Set(),
      endsAt: Date.now() + 3 * 60 * 1000 // 3 минуты на штурм базы!
    };

    togglePanel(null);
    state.scene = 'world';
    scenes.world.buildings = defBuildings;
    state.activeRaidEnemies = defEnemies;
    player.x = 210 * TILE_W;
    player.y = 165 * TILE_H;
    // Переносим выбранный атакующий отряд игрока рядом с ним!
    (state.cityGuards || []).forEach((g, idx) => {
      if (g.selectedForRaid) {
        g.x = player.x + ((idx % 4) - 1.5) * 38;
        g.y = player.y + 24 + Math.floor(idx / 4) * 28;
        g.homeX = 210 * TILE_W;
        g.homeY = 150 * TILE_H;
      }
    });

    if (typeof syncSceneBodyClasses === 'function') syncSceneBodyClasses();
    if (typeof invalidateTerrainChunks === 'function') invalidateTerrainChunks();
    if (typeof snapCameraToScene === 'function') snapCameraToScene();
    SoundEngine.playAlert();
    this.updateRaidBannerUI();
    showGameToast(t('v18.coc_started', { name: def.name }), 'event', '⚔️');
  },

  tryAttackDefenderBuilding(dmg = 22) {
    if (!this.active || state.scene !== 'world') return false;
    let best = null, bestD = 125;
    for (const b of (scenes.world.buildings || [])) {
      if (!b.isDefenderBuilding || b.isDamaged) continue;
      if (b.type === 'wooden_bridge' || b.type === 'rails_track') continue;
      const bx = (b.tx + (b.w || 2) / 2) * TILE_W;
      const by = (b.ty + (b.h || 2) / 2) * TILE_H;
      const d = Math.hypot(player.x - bx, player.y - by);
      if (d < bestD) { bestD = d; best = { b, bx, by }; }
    }
    if (!best) return false;
    const { b, bx, by } = best;
    b.hp = Math.max(0, (b.hp || 100) - dmg);
    SoundEngine.playHitStone();
    if (typeof LivingWorld !== 'undefined') {
      LivingWorld.spawnActionParticles('stone', bx, by, 7);
      LivingWorld.triggerScreenShake(3.5, 130);
    }
    addFloatingText(bx, by - 36, `💥 -${dmg}`, '#fb923c');
    if (b.hp <= 0) {
      b.isDamaged = true;
      this.active.destroyedUids.add(b.uid);
      if (typeof spawnCombatEffect === 'function') spawnCombatEffect('explosion', bx, by, 68);
      SoundEngine.playAlert();
      addFloatingText(bx, by - 52, `🔥 ${getBuildingName(b)}!`, '#ef4444');
      this.updateRaidBannerUI();
      if (this.getDestructionPct() >= 100) {
        setTimeout(() => this.finishRaid(), 900);
      }
    }
    return true;
  },

  getDestructionPct() {
    if (!this.active) return 0;
    return Math.min(100, Math.round((this.active.destroyedUids.size / Math.max(1, this.active.totalBuildings)) * 100));
  },

  updateRaidBannerUI() {
    const bar = document.getElementById('cocRaidBanner');
    if (!bar) return;
    if (!this.active) { bar.style.display = 'none'; return; }
    const pct = this.getDestructionPct();
    const stars = pct >= 90 ? 3 : (pct >= 60 ? 2 : (pct >= 30 ? 1 : 0));
    const remSec = Math.max(0, Math.ceil((this.active.endsAt - Date.now()) / 1000));
    bar.style.display = 'flex';
    bar.innerHTML = `
      <div class="vb-info">
        <b>⚔️ ${escapeHtml(this.active.targetName)}</b>
        <span class="ltr-num" style="color:#fde047;">${'⭐'.repeat(stars)}${'☆'.repeat(3 - stars)} · ${pct}% · ⏱️ ${formatDuration(remSec)}</span>
      </div>
      <button class="sap-btn danger" onclick="CoCBaseRaid.finishRaid()">🏁 ${t('v18.coc_finish_btn')}</button>
    `;
  },

  async finishRaid() {
    if (!this.active) return;
    const act = this.active;
    const pct = this.getDestructionPct();
    const destroyedBuildingUids = Array.from(act.destroyedUids);
    this.active = null;
    this.updateRaidBannerUI();

    // Возвращаем игрока на свою базу
    const own = act.savedOwnWorld;
    scenes.world.buildings = own.buildings;
    state.crops = own.crops;
    state.activeRaidEnemies = own.raidEnemies;
    state.cityGuards = own.cityGuards;
    state.scene = own.scene || 'world';
    player.x = own.px;
    player.y = own.py;
    if (typeof syncSceneBodyClasses === 'function') syncSceneBodyClasses();
    if (typeof invalidateTerrainChunks === 'function') invalidateTerrainChunks();
    if (typeof snapCameraToScene === 'function') snapCameraToScene();

    const r = await OnlineClient.api('/api/pvp/raid-finish', 'POST', {
      targetUserId: act.targetUserId,
      destructionPct: pct,
      destroyedBuildingUids
    });
    if (r && r.ok && r.data) {
      const loot = r.data.loot || {};
      if (loot.gold) state.gold = (state.gold || 0) + loot.gold;
      if (loot.coal) addCappedResource('coal', loot.coal);
      if (loot.steel) addCappedResource('steel', loot.steel);
      if (typeof r.data.valleyCoins === 'number') state.valley_coins = r.data.valleyCoins;
      if (loot.valley_coins) ValleyCoinsEconomy.spawnFlyingCoinsAnimation(7);
      showGameToast(t('v18.coc_result_toast', { pct, stars: r.data.stars || 0, coins: loot.valley_coins || 0 }), r.data.won ? 'gold' : 'warn', r.data.won ? '🏆' : '⚔️');
      ValleyCoinsEconomy.updateCoinHudBadge();
    }
    updateHUD();
    saveGameProgress(false);
  }
};

setInterval(() => {
  if (CoCBaseRaid.active) {
    CoCBaseRaid.updateRaidBannerUI();
    if (Date.now() >= CoCBaseRaid.active.endsAt) CoCBaseRaid.finishRaid();
  }
}, 1000);
