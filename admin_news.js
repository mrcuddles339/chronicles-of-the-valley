// =========================================================================
// ADMIN_NEWS.JS — ЗАЩИЩЁННАЯ СКРЫТАЯ АДМИН-ПАНЕЛЬ (3 ТАПА ПО «МЕНЮ»),
// РАЗДЕЛ «НОВОСТИ» С КАРУСЕЛЬЮ ДО 5 ФОТО/ВИДЕО И АВТОПЕРЕВОДОМ НА 9 ЯЗЫКОВ,
// И АКТИВАЦИЯ ПРОМОКОДОВ (V17)
// =========================================================================

const AdminNews = {
  // === HIDDEN 3-TAP TRIGGER ===
  _menuTapTimes: [],
  adminToken: '',
  isAdminSession: false,

  // === NEWS STATE ===
  newsList: [],
  unreadCount: 0,
  lastSeenNewsId: 0,
  showOriginalMap: {},    // newsId -> boolean
  carouselIdxMap: {},     // newsId -> active slide index
  pendingMediaFiles: [],  // [{ name, type, dataUrl }] (max 5)
  _touchStartX: 0,
  _adminStats: null,

  init() {
    try {
      this.adminToken = sessionStorage.getItem('valley_admin_token_v17') || '';
      if (this.adminToken) this.isAdminSession = true;
      this.lastSeenNewsId = Number(localStorage.getItem('valley_last_news_id_v1') || 0);
    } catch {}
    this.bindHiddenAdminTrigger();
    setTimeout(() => this.fetchNews(false), 1800);
  },

  bindHiddenAdminTrigger() {
    const onSecretTap = () => {
      const now = Date.now();
      this._menuTapTimes = this._menuTapTimes.filter(ts => now - ts <= 1500);
      this._menuTapTimes.push(now);
      if (this._menuTapTimes.length >= 3) {
        this._menuTapTimes = [];
        if (this.isAdminSession) {
          this.openAdminPanel();
        } else {
          this.openAdminLoginModal();
        }
      }
    };
    const targets = [
      document.getElementById('btnMenu'),
      document.querySelector('#menuPanel .panel-header')
    ].filter(Boolean);
    targets.forEach(el => {
      if (el.__adminTapBound) return;
      el.__adminTapBound = true;
      el.addEventListener('click', onSecretTap);
    });
  },

  getAdminHeaders() {
    const base = typeof OnlineClient !== 'undefined' ? OnlineClient.getHeaders() : { 'Content-Type': 'application/json' };
    if (this.adminToken) base['X-Admin-Token'] = this.adminToken;
    return base;
  },

  // =========================================================================
  // 1. АВТОРИЗАЦИЯ И СКРЫТАЯ АДМИН-ПАНЕЛЬ
  // =========================================================================
  openAdminLoginModal() {
    if (typeof togglePanel === 'function') togglePanel(null);
    const modal = document.getElementById('adminLoginModal');
    const backdrop = document.getElementById('panelBackdrop');
    if (!modal) return;
    const idInp = document.getElementById('adminLoginIdInput');
    const passInp = document.getElementById('adminLoginPassInput');
    const errEl = document.getElementById('adminLoginError');
    if (idInp) {
      const tgId = typeof getClientIdentity === 'function' ? (getClientIdentity()?.telegramId || '') : '';
      if (!idInp.value && tgId) idInp.value = tgId;
    }
    if (passInp) passInp.value = '';
    if (errEl) errEl.textContent = '';
    modal.classList.add('open');
    if (backdrop) backdrop.classList.add('show');
  },

  closeAdminLoginModal() {
    document.getElementById('adminLoginModal')?.classList.remove('open');
    document.getElementById('panelBackdrop')?.classList.remove('show');
  },

  async submitAdminLogin() {
    const login = (document.getElementById('adminLoginIdInput')?.value || '').trim();
    const password = (document.getElementById('adminLoginPassInput')?.value || '').trim();
    const errEl = document.getElementById('adminLoginError');
    if (!login || !password) {
      if (errEl) errEl.textContent = t('admin.err_empty');
      return;
    }
    try {
      const headers = typeof OnlineClient !== 'undefined' ? OnlineClient.getHeaders() : { 'Content-Type': 'application/json' };
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          login,
          password,
          platform: typeof TG_PLATFORM !== 'undefined' && TG_PLATFORM ? TG_PLATFORM : (navigator.platform || 'web')
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        if (errEl) {
          if (data.locked) errEl.textContent = t('admin.err_locked', { sec: data.remainingSec || 600 });
          else errEl.textContent = t('admin.err_invalid', { left: data.attemptsLeft ?? 0 });
        }
        return;
      }
      this.adminToken = data.adminToken || '';
      this.isAdminSession = true;
      try { sessionStorage.setItem('valley_admin_token_v17', this.adminToken); } catch {}
      if (typeof OnlineClient !== 'undefined' && OnlineClient.profile) OnlineClient.profile.isAdmin = true;
      this.closeAdminLoginModal();
      showGameToast(t('admin.login_ok'), 'success', '👑');
      this.openAdminPanel();
    } catch {
      if (errEl) errEl.textContent = t('online.need_server');
    }
  },

  openAdminPanel() {
    if (!this.isAdminSession) {
      this.openAdminLoginModal();
      return;
    }
    if (typeof togglePanel === 'function') togglePanel('admin');
    this.renderAdminPanel();
    this.fetchAdminStats();
  },

  async fetchAdminStats() {
    if (!this.isAdminSession) return;
    try {
      const res = await fetch('/api/admin/stats', { headers: this.getAdminHeaders() });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        this._adminStats = data;
        if (state.activePanel === 'admin') this.renderAdminPanel();
      }
    } catch {}
  },

  grantAdminResources(kind) {
    if (!this.isAdminSession) return;
    if (kind === 'all') {
      const keys = [
        'gold', 'valley_coins', 'res_gold_ore', 'mat_gold_ingot', 'seed_golden_apple',
        'wood', 'stone', 'coal', 'iron', 'steel', 'provisions', 'parts', 'blueprints', 'speedups',
        'energy_crystals', 'valley_blueprints', 'obsidian', 'diamond', 'ruby', 'mithril',
        'res_quartz_sand', 'mat_glass', 'res_cactus_juice', 'res_frost_crystal', 'res_medicinal_herbs',
        'res_tree_resin', 'res_plant_fiber', 'res_hide', 'res_berries', 'mat_rope', 'mat_tanned_leather',
        'food_hearty_stew', 'food_berry_pie', 'item_repair_kit', 'ammo_fire_arrows',
        'potion_energy_brew', 'potion_healing_elixir', 'potion_frost_shield', 'potion_stone_skin'
      ];
      keys.forEach(k => { state[k] = (state[k] || 0) + (k === 'gold' ? 25000 : (k === 'valley_coins' ? 5000 : 500)); });
      state.drillEnergy = 100;
      state.furnaceFuelSec = 86400;
      showGameToast(t('admin.granted_all'), 'gold', '👑');
    } else if (kind === 'xp') {
      if (typeof gainXp === 'function') gainXp(5000);
      else state.xp = (state.xp || 0) + 5000;
      showGameToast('+5000 XP', 'success', '⭐');
    } else if (kind === 'unlock_all') {
      state.starsPurchases = state.starsPurchases || {};
      ['starter_pack', 'royal_horse', 'white_wolf_mount', 'snow_elk_mount', 'fire_stallion_mount',
        'wolf_pet', 'arctic_fox_pet', 'firefly_pet', 'return_stone', 'valley_season_pass'].forEach(id => {
        state.starsPurchases[id] = true;
      });
      state.hasWateringCan = 1;
      state.wateringCanWater = 10;
      if (!state.ownedMounts || Array.isArray(state.ownedMounts)) state.ownedMounts = {};
      ['horse_fast', 'horse_war', 'camel', 'snow_elk_mount', 'fire_stallion_mount', 'white_wolf_mount'].forEach(m => {
        state.ownedMounts[m] = true;
      });
      state.activeMount = state.activeMount || 'horse_fast';
      state.ownedArmors = { ...(state.ownedArmors || {}), leather: true, iron: true, obsidian: true, mithril: true };
      state.ownedHelmets = { ...(state.ownedHelmets || {}), leather: true, iron: true, mithril: true };
      state.ownedHorseArmors = { ...(state.ownedHorseArmors || {}), iron: true, mithril: true };
      state.unlockedHorseSkins = ['default', 'black', 'white'];
      state.upgrades = { ...(state.upgrades || {}), reinforced_backpack: true, horse_saddle: true, composite_bow: true };
      showGameToast(t('admin.unlocked_all'), 'event', '✨');
    } else if (kind === 'instant_buildings') {
      const now = Date.now();
      (scenes.world.buildings || []).forEach(b => {
        b.isConstructing = false;
        b.buildFinishAt = 0;
        b.isDamaged = false;
        b.maxHp = typeof getBuildingMaxHp === 'function' ? getBuildingMaxHp(b) : (b.maxHp || 200);
        b.hp = b.maxHp;
      });
      if (typeof tickConstructionTimers === 'function') tickConstructionTimers();
      showGameToast(t('admin.buildings_done'), 'success', '🏗️');
    } else if (kind === 'furnace_up') {
      const f = typeof getFurnaceBuilding === 'function' ? getFurnaceBuilding() : null;
      if (f) {
        f.level = Math.min(10, (f.level || 1) + 1);
        f.isConstructing = false;
        f.buildFinishAt = 0;
        state.furnaceFuelSec = 86400;
        showGameToast(`🔥 Печь -> Lv.${f.level}`, 'gold', '🔥');
      }
    } else if (kind === 'weather') {
      const list = ['sunny', 'rain', 'snow', 'storm', 'fog'];
      const idx = list.indexOf(state.weather || 'sunny');
      this.setServerWeather(list[(idx + 1) % list.length]);
      return;
    } else if (kind === 'daytime') {
      state.dayTimeOffsetMs = ((state.dayTimeOffsetMs || 0) + 6 * 60 * 1000) % (18 * 60 * 1000);
      showGameToast('🕒 Время суток переключено', 'info', '🕒');
    } else if (kind === 'raid_toggle') {
      if (Array.isArray(state.activeRaidEnemies) && state.activeRaidEnemies.length > 0) {
        state.activeRaidEnemies = [];
        showGameToast(t('admin.raid_stopped'), 'success', '🛡️');
      } else if (typeof triggerValleyRaidWaveNow === 'function') {
        triggerValleyRaidWaveNow();
      }
    } else if (kind === 'world_event') {
      if (typeof LivingWorld !== 'undefined') LivingWorld.spawnRandomWorldEvent();
    }
    if (typeof updateHUD === 'function') updateHUD();
    if (typeof saveGameProgress === 'function') saveGameProgress(false);
  },

  async createPromoFromAdmin() {
    const code = (document.getElementById('admPromoCode')?.value || '').trim().toUpperCase();
    const maxUses = Math.max(1, Number(document.getElementById('admPromoMax')?.value || 100));
    const gold = Math.max(0, Number(document.getElementById('admPromoGold')?.value || 250));
    if (!code) return;
    const res = await fetch('/api/admin/promo', {
      method: 'POST',
      headers: this.getAdminHeaders(),
      body: JSON.stringify({ code, maxUses, reward: { gold, coal: 60, speedups: 2 } })
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok) {
      showGameToast(`🎁 Промокод ${data.code} создан!`, 'success', '🎁');
      const inp = document.getElementById('admPromoCode');
      if (inp) inp.value = '';
    } else {
      showGameToast(data?.error || 'Error', 'warn');
    }
  },

  async sendAdminBroadcast() {
    const text = (document.getElementById('admBroadcastText')?.value || '').trim();
    if (!text) return;
    const res = await fetch('/api/admin/broadcast', {
      method: 'POST',
      headers: this.getAdminHeaders(),
      body: JSON.stringify({ text })
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok) {
      showGameToast(t('admin.broadcast_started'), 'success', '📢');
      const inp = document.getElementById('admBroadcastText');
      if (inp) inp.value = '';
    }
  },

  async setServerWeather(weather) {
    if (!this.isAdminSession) return;
    const valid = ['sunny', 'rain', 'snow', 'storm', 'fog'];
    const target = valid.includes(weather) ? weather : 'sunny';
    if (typeof setWeather === 'function') setWeather(target, false);
    else state.weather = target;
    try {
      await fetch('/api/admin/weather', {
        method: 'POST',
        headers: this.getAdminHeaders(),
        body: JSON.stringify({ weather: target })
      });
    } catch {}
    showGameToast(`${t('v18.weather_changed')}: ${t(`weather.${target}`)}`, 'info', '🌤️');
    if (state.activePanel === 'admin') this.renderAdminPanel();
  },

  async runV18AdminAction(action) {
    if (!this.isAdminSession) return;
    if (action === 'grant_valley_coins') {
      state.valley_coins = (state.valley_coins || 0) + 10000;
      if (typeof ValleyCoinsEconomy !== 'undefined') ValleyCoinsEconomy.spawnFlyingCoinsAnimation(10);
    } else if (action === 'repair_all_buildings') {
      (scenes.world?.buildings || []).forEach(b => {
        b.isDamaged = false;
        b.maxHp = typeof getBuildingMaxHp === 'function' ? getBuildingMaxHp(b) : (b.maxHp || 200);
        b.hp = b.maxHp;
      });
    }
    try {
      const res = await fetch('/api/admin/v18-action', {
        method: 'POST',
        headers: this.getAdminHeaders(),
        body: JSON.stringify({ action })
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        if (typeof data.valleyCoins === 'number') state.valley_coins = data.valleyCoins;
        if (action === 'refresh_orders_collector' && typeof ValleyCoinsEconomy !== 'undefined') {
          await ValleyCoinsEconomy.fetchEconomyState();
        }
      }
    } catch {}
    if (action === 'grant_valley_coins') showGameToast('+10 000 Монет Долины!', 'gold', '🪙');
    else if (action === 'refresh_orders_collector') showGameToast(t('v18.admin_refreshed_toast'), 'success', '🔄');
    else if (action === 'repair_all_buildings') showGameToast(t('v18.admin_repaired_toast'), 'success', '🔧');
    if (typeof updateHUD === 'function') updateHUD();
    if (typeof saveGameProgress === 'function') saveGameProgress(false);
  },

  logoutAdmin() {
    this.adminToken = '';
    this.isAdminSession = false;
    try { sessionStorage.removeItem('valley_admin_token_v17'); } catch {}
    if (typeof togglePanel === 'function') togglePanel(null);
    showGameToast(t('admin.logged_out'), 'info', '🔒');
  },

  renderAdminPanel() {
    const body = document.getElementById('adminPanelBody');
    if (!body) return;
    const st = this._adminStats;
    const statsHtml = st ? `
      <div class="tribes-hint" style="border-color:#a855f7; background:rgba(88,28,135,0.22); margin-bottom:10px;">
        <div style="font-weight:900; color:#e9d5ff; margin-bottom:4px;">📊 ${t('admin.stats_title')}</div>
        <div style="display:flex; gap:10px; flex-wrap:wrap; font-size:11px;">
          <span>👥 Всего: <b class="ltr-num">${st.totalPlayers}</b></span>
          <span>🟢 DAU: <b class="ltr-num">${st.dau}</b></span>
          <span>📅 MAU: <b class="ltr-num">${st.mau}</b></span>
          <span>⭐ Stars: <b class="ltr-num">${st.totalStars}</b></span>
        </div>
      </div>
    ` : '';

    body.innerHTML = `
      ${statsHtml}
      <div class="storage-col-head" style="color:#fde047; margin-bottom:6px;">⚡ ${t('admin.quick_cheats')}</div>
      <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;">
        <button class="dlg-btn gold" onclick="AdminNews.grantAdminResources('all')">💰 ${t('admin.btn_res')}</button>
        <button class="dlg-btn gold" onclick="AdminNews.runV18AdminAction('grant_valley_coins')">${typeof texIcon === 'function' ? texIcon('currency_valley_coin', 14) : '🪙'} ${t('v18.admin_add_coins')}</button>
        <button class="dlg-btn green" onclick="AdminNews.runV18AdminAction('refresh_orders_collector')">🔄 ${t('v18.admin_refresh_shop')}</button>
        <button class="dlg-btn green" onclick="AdminNews.runV18AdminAction('repair_all_buildings')">🔧 ${t('v18.admin_repair_all')}</button>
        <button class="dlg-btn green" onclick="AdminNews.grantAdminResources('xp')">⭐ +5000 XP</button>
        <button class="dlg-btn gold" onclick="AdminNews.grantAdminResources('unlock_all')">👑 ${t('admin.btn_unlock')}</button>
        <button class="dlg-btn green" onclick="AdminNews.grantAdminResources('instant_buildings')">🏗️ ${t('admin.btn_finish_bld')}</button>
        <button class="dlg-btn" onclick="AdminNews.grantAdminResources('furnace_up')">🔥 Печь +1</button>
        <button class="dlg-btn" onclick="AdminNews.grantAdminResources('daytime')">🕒 ${t('admin.btn_time')}</button>
        <button class="dlg-btn" onclick="AdminNews.grantAdminResources('raid_toggle')">⚔️ ${t('admin.btn_raid')}</button>
        <button class="dlg-btn" onclick="AdminNews.grantAdminResources('world_event')">☄️ ${t('admin.btn_event')}</button>
        <button class="dlg-btn green" onclick="AdminNews.openNewsPanel(true)">📰 ${t('admin.btn_publish_news')}</button>
      </div>

      <div class="lang-settings-box" style="margin-bottom:10px; border-color:rgba(56,189,248,0.45);">
        <div class="storage-col-head" style="color:#7dd3fc; margin-bottom:6px;">🌤️ ${t('admin.btn_weather')} (Live Server Sync)</div>
        <div class="weather-btn-row" style="display:flex; flex-wrap:wrap; gap:6px;">
          ${[
            { id: 'sunny', ico: '☀️' },
            { id: 'rain', ico: '🌧️' },
            { id: 'snow', ico: '❄️' },
            { id: 'storm', ico: '⛈️' },
            { id: 'fog', ico: '🌫️' }
          ].map(w => `<button class="dlg-btn ${(state.weather || 'sunny') === w.id ? 'gold' : ''}" onclick="AdminNews.setServerWeather('${w.id}')">${w.ico} ${t(`weather.${w.id}`)}</button>`).join('')}
        </div>
      </div>

      <div class="lang-settings-box" style="margin-bottom:10px;">
        <div class="storage-col-head" style="color:#6ee7b7; margin-bottom:6px;">🎁 ${t('admin.promo_create_title')}</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <input id="admPromoCode" class="clan-input" placeholder="VALLEY2026" style="flex:1; min-width:110px;">
          <input id="admPromoMax" class="clan-input" type="number" value="100" style="width:78px;" title="Max uses">
          <input id="admPromoGold" class="clan-input" type="number" value="300" style="width:82px;" title="Gold">
          <button class="dlg-btn green" onclick="AdminNews.createPromoFromAdmin()">➕</button>
        </div>
      </div>

      <div class="lang-settings-box" style="margin-bottom:10px;">
        <div class="storage-col-head" style="color:#93c5fd; margin-bottom:6px;">📢 ${t('admin.broadcast_title')}</div>
        <textarea id="admBroadcastText" class="clan-input" rows="2" placeholder="${t('admin.broadcast_ph')}" style="width:100%; resize:vertical; margin-bottom:6px;"></textarea>
        <button class="dlg-btn gold" onclick="AdminNews.sendAdminBroadcast()">🚀 ${t('admin.broadcast_send')}</button>
      </div>

      <div style="display:flex; justify-content:flex-end;">
        <button class="tribe-btn red" onclick="AdminNews.logoutAdmin()">🔒 ${t('admin.logout')}</button>
      </div>
    `;
  },

  // =========================================================================
  // 2. РАЗДЕЛ «НОВОСТИ» (КАРУСЕЛЬ ДО 5 ФОТО/ВИДЕО + АВТОПЕРЕВОД НА 9 ЯЗЫКОВ)
  // =========================================================================
  async fetchNews(renderIfOpen = true) {
    try {
      const headers = typeof OnlineClient !== 'undefined' ? OnlineClient.getHeaders() : {};
      const res = await fetch('/api/news', { headers });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && Array.isArray(data.items)) {
        this.newsList = data.items;
        this.recalcUnread();
        if (renderIfOpen && state?.activePanel === 'news') this.renderNewsPanel();
      }
    } catch {}
  },

  onSocketNewsPublished(item) {
    if (!item || !item.id) return;
    if (!this.newsList.some(n => n.id === item.id)) {
      this.newsList.unshift(item);
    }
    this.recalcUnread();
    const loc = this.getLocalizedNews(item);
    showGameToast(`📰 ${loc.title}`, 'event', '📰');
    if (state?.activePanel === 'news') this.renderNewsPanel();
  },

  recalcUnread() {
    this.unreadCount = this.newsList.filter(n => Number(n.id) > this.lastSeenNewsId).length;
    const badge = document.getElementById('menuNewsUnreadBadge');
    if (badge) {
      badge.style.display = this.unreadCount > 0 ? 'inline-flex' : 'none';
      badge.textContent = String(Math.min(99, this.unreadCount));
    }
  },

  openNewsPanel(openComposer = false) {
    if (typeof togglePanel === 'function') togglePanel('news');
    this._composerOpen = Boolean(openComposer && this.isAdminSession);
    if (this.newsList.length > 0) {
      const maxId = Math.max(...this.newsList.map(n => Number(n.id) || 0));
      if (maxId > this.lastSeenNewsId) {
        this.lastSeenNewsId = maxId;
        try { localStorage.setItem('valley_last_news_id_v1', String(maxId)); } catch {}
        this.recalcUnread();
      }
    }
    this.renderNewsPanel();
    this.fetchNews(true);
  },

  getLocalizedNews(item) {
    const lang = typeof currentLang !== 'undefined' ? currentLang : 'ru';
    const wantOrig = Boolean(this.showOriginalMap[item.id]);
    if (wantOrig) return { title: item.title, content: item.content, isTranslated: false };
    const tr = item.translations && item.translations[lang];
    if (tr && tr.title && tr.content) {
      return { title: tr.title, content: tr.content, isTranslated: lang !== (item.sourceLang || 'ru') };
    }
    return { title: item.title, content: item.content, isTranslated: false };
  },

  toggleNewsOriginal(newsId) {
    this.showOriginalMap[newsId] = !this.showOriginalMap[newsId];
    this.renderNewsPanel();
  },

  setCarouselSlide(newsId, idx, total) {
    if (total <= 0) return;
    this.carouselIdxMap[newsId] = ((idx % total) + total) % total;
    this.renderNewsPanel();
  },

  handleMediaPick(inputEl) {
    const files = Array.from(inputEl?.files || []);
    if (!files.length) return;
    const space = Math.max(0, 5 - this.pendingMediaFiles.length);
    const chosen = files.slice(0, space);
    chosen.forEach(file => {
      if (file.size > 18 * 1024 * 1024) {
        showGameToast(`${file.name}: > 18MB`, 'warn');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const isVideo = (file.type || '').startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name);
        this.pendingMediaFiles.push({
          name: file.name,
          type: isVideo ? 'video' : 'image',
          dataUrl: String(reader.result || '')
        });
        this.renderNewsPanel();
      };
      reader.readAsDataURL(file);
    });
    inputEl.value = '';
  },

  removePendingMedia(idx) {
    this.pendingMediaFiles.splice(idx, 1);
    this.renderNewsPanel();
  },

  async publishNews() {
    if (!this.isAdminSession) return;
    const title = (document.getElementById('newsComposeTitle')?.value || '').trim();
    const content = (document.getElementById('newsComposeContent')?.value || '').trim();
    const sourceLang = document.getElementById('newsComposeLang')?.value || (typeof currentLang !== 'undefined' ? currentLang : 'ru');
    if (!title || !content) {
      showGameToast(t('news.err_empty'), 'warn');
      return;
    }
    const btn = document.getElementById('btnPublishNews');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ ...'; }
    try {
      const res = await fetch('/api/news', {
        method: 'POST',
        headers: this.getAdminHeaders(),
        body: JSON.stringify({
          title,
          content,
          sourceLang,
          mediaFiles: this.pendingMediaFiles.slice(0, 5)
        })
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && data.item) {
        this.pendingMediaFiles = [];
        this._composerOpen = false;
        if (!this.newsList.some(n => n.id === data.item.id)) this.newsList.unshift(data.item);
        showGameToast(t('news.published_ok'), 'success', '📰');
        this.renderNewsPanel();
      } else {
        showGameToast(data?.error || 'Publish error', 'warn');
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  async deleteNews(id) {
    if (!this.isAdminSession) return;
    const res = await fetch(`/api/news/${id}`, { method: 'DELETE', headers: this.getAdminHeaders() });
    if (res.ok) {
      this.newsList = this.newsList.filter(n => n.id !== id);
      showGameToast(t('news.deleted_ok'), 'info', '🗑️');
      this.renderNewsPanel();
    }
  },

  renderNewsPanel() {
    const body = document.getElementById('newsPanelBody');
    if (!body) return;
    const adminComposerBtn = this.isAdminSession
      ? `<div style="display:flex; justify-content:flex-end; margin-bottom:8px;">
           <button class="dlg-btn green" onclick="AdminNews._composerOpen=!AdminNews._composerOpen; AdminNews.renderNewsPanel();">
             ${this._composerOpen ? '✕ ' + t('common.cancel') : '➕ ' + t('news.add_btn')}
           </button>
         </div>`
      : '';

    const composerHtml = (this.isAdminSession && this._composerOpen) ? `
      <div class="lang-settings-box" style="border-color:#22c55e; margin-bottom:10px;">
        <div class="storage-col-head" style="color:#6ee7b7; margin-bottom:6px;">📝 ${t('news.add_btn')}</div>
        <input id="newsComposeTitle" class="clan-input" maxlength="140" placeholder="${t('news.title_ph')}" style="margin-bottom:6px; width:100%;">
        <textarea id="newsComposeContent" class="clan-input" rows="3" maxlength="4000" placeholder="${t('news.content_ph')}" style="margin-bottom:6px; width:100%; resize:vertical;"></textarea>
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-bottom:6px;">
          <select id="newsComposeLang" class="clan-input" style="width:110px;">
            <option value="ru">RU</option><option value="uk">UK</option><option value="en">EN</option>
          </select>
          <label class="tribe-btn blue" style="cursor:pointer;">
            📎 ${t('news.attach_media')} (${this.pendingMediaFiles.length}/5)
            <input type="file" accept="image/*,video/*" multiple style="display:none;" onchange="AdminNews.handleMediaPick(this)">
          </label>
          <button id="btnPublishNews" class="dlg-btn gold" onclick="AdminNews.publishNews()">🚀 ${t('news.publish_btn')}</button>
        </div>
        ${this.pendingMediaFiles.length > 0 ? `
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${this.pendingMediaFiles.map((m, idx) => `
              <div class="news-preview-chip">
                ${m.type === 'video' ? '🎬' : '🖼️'} ${escapeHtml(m.name.slice(0, 14))}
                <button type="button" onclick="AdminNews.removePendingMedia(${idx})">✕</button>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    ` : '';

    if (!this.newsList.length) {
      body.innerHTML = `${adminComposerBtn}${composerHtml}<div class="tribes-hint" style="text-align:center; padding:18px;">📰 ${t('news.empty')}</div>`;
      return;
    }

    const cardsHtml = this.newsList.map(item => {
      const loc = this.getLocalizedNews(item);
      const dateStr = item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '';
      const media = Array.isArray(item.media) ? item.media : [];
      const curIdx = Math.min(Math.max(0, this.carouselIdxMap[item.id] || 0), Math.max(0, media.length - 1));
      const curMedia = media[curIdx];

      let carouselHtml = '';
      if (media.length > 0 && curMedia) {
        const mediaEl = curMedia.type === 'video'
          ? `<video src="${escapeHtml(curMedia.url)}" controls playsinline preload="metadata" class="news-media-el"></video>`
          : `<img src="${escapeHtml(curMedia.url)}" alt="" class="news-media-el" loading="lazy">`;
        const navArrows = media.length > 1 ? `
          <button type="button" class="news-car-arrow prev" onclick="AdminNews.setCarouselSlide(${item.id}, ${curIdx - 1}, ${media.length})">‹</button>
          <button type="button" class="news-car-arrow next" onclick="AdminNews.setCarouselSlide(${item.id}, ${curIdx + 1}, ${media.length})">›</button>
          <div class="news-car-dots">
            ${media.map((_, i) => `<span class="news-car-dot ${i === curIdx ? 'active' : ''}" onclick="AdminNews.setCarouselSlide(${item.id}, ${i}, ${media.length})"></span>`).join('')}
          </div>
        ` : '';
        carouselHtml = `
          <div class="news-carousel" ontouchstart="AdminNews._touchStartX=event.touches[0].clientX"
            ontouchend="const dx=event.changedTouches[0].clientX-AdminNews._touchStartX; if(Math.abs(dx)>40) AdminNews.setCarouselSlide(${item.id}, ${curIdx} + (dx<0?1:-1), ${media.length});">
            ${mediaEl}
            ${navArrows}
          </div>
        `;
      }

      const showOrigBtn = (item.sourceLang && item.sourceLang !== (typeof currentLang !== 'undefined' ? currentLang : 'ru'))
        ? `<button type="button" class="tribe-btn" style="font-size:10px;" onclick="AdminNews.toggleNewsOriginal(${item.id})">${this.showOriginalMap[item.id] ? '🌐 ' + t('news.show_translated') : '🔤 ' + t('news.show_original')}</button>`
        : '';

      return `
        <div class="news-card">
          <div class="news-card-head">
            <div class="news-card-title">${escapeHtml(loc.title)}</div>
            <div style="display:flex; gap:6px; align-items:center;">
              <span class="ltr-num" style="font-size:10px; color:#94a3b8;">${dateStr}</span>
              ${this.isAdminSession ? `<button class="tribe-btn red" style="padding:2px 6px;" onclick="AdminNews.deleteNews(${item.id})">🗑️</button>` : ''}
            </div>
          </div>
          ${carouselHtml}
          <div class="news-card-body">${escapeHtml(loc.content).replace(/\n/g, '<br>')}</div>
          ${showOrigBtn ? `<div style="margin-top:6px;">${showOrigBtn}</div>` : ''}
        </div>
      `;
    }).join('');

    body.innerHTML = `${adminComposerBtn}${composerHtml}<div class="news-feed-list">${cardsHtml}</div>`;
  },

  // =========================================================================
  // 3. АКТИВАЦИЯ ПРОМОКОДОВ В МЕНЮ
  // =========================================================================
  async redeemPromoCode() {
    const inp = document.getElementById('promoCodeInput');
    const code = (inp?.value || '').trim().toUpperCase();
    if (!code) return;
    if (typeof OnlineClient === 'undefined' || !OnlineClient.connected) {
      showGameToast(t('online.need_server'), 'warn');
      return;
    }
    const r = await OnlineClient.api('/api/promo/redeem', 'POST', { code });
    if (!r || !r.ok) {
      showGameToast(r?.data?.error || t('promo.err_invalid'), 'warn');
      return;
    }
    const rw = r.data.reward || {};
    Object.entries(rw).forEach(([k, v]) => {
      if (k === 'gold') state.gold = (state.gold || 0) + v;
      else if (typeof addCappedResource === 'function') addCappedResource(k, v);
      else state[k] = (state[k] || 0) + v;
    });
    if (inp) inp.value = '';
    SoundEngine.playCraft();
    showGameToast(t('promo.redeemed_ok', { code }), 'gold', '🎁');
    if (typeof updateHUD === 'function') updateHUD();
    if (typeof saveGameProgress === 'function') saveGameProgress(false);
  }
};
