// =========================================================================
// ONLINE.JS — ОНЛАЙН-КЛИЕНТ «ХРОНИКИ ДОЛИНЫ» (v3.0 ПРЕДРЕЛИЗ)
// Socket.io + Онлайн-счётчик + Кланы/Чат/Помощь/Подарки + Мировой Босс + PvP
// + Пропуск Долины (Season Pass) + Рефералы + Telegram Stars (XTR) + Пуш-настройки
// =========================================================================

const DEFAULT_DAILY_QUEST_DEFS = [
  { id: 'furnace_refuel', target: 1, xp: 40, reward: { coal: 25, gold: 25 } },
  { id: 'clan_help',      target: 1, xp: 45, reward: { gold: 35, speedups: 1 } },
  { id: 'boss_attack',    target: 1, xp: 50, reward: { steel: 15, parts: 8 } },
  { id: 'gather_res',     target: 5, xp: 35, reward: { wood: 30, stone: 25 } },
  { id: 'train_unit',     target: 1, xp: 45, reward: { provisions: 30, gold: 30 } },
  { id: 'build_upgrade',  target: 1, xp: 45, reward: { coal: 30, speedups: 1 } }
];

const DEFAULT_PASS_TIERS = [
  { lv: 1,  xpReq: 40,  free: { coal: 40, gold: 40 },              premium: { coal: 90, speedups: 2 } },
  { lv: 2,  xpReq: 90,  free: { wood: 50, stone: 40 },             premium: { steel: 25, parts: 15 } },
  { lv: 3,  xpReq: 150, free: { iron: 45, provisions: 40 },        premium: { gold: 150, speedups: 3 } },
  { lv: 4,  xpReq: 220, free: { steel: 20, speedups: 1 },          premium: { blueprints: 1, parts: 25 } },
  { lv: 5,  xpReq: 300, free: { gold: 120, coal: 60 },             premium: { steel: 45, speedups: 4 } },
  { lv: 6,  xpReq: 390, free: { parts: 20, provisions: 55 },       premium: { blueprints: 2, gold: 220 } },
  { lv: 7,  xpReq: 490, free: { steel: 30, speedups: 2 },          premium: { coal: 180, parts: 40 } },
  { lv: 8,  xpReq: 600, free: { gold: 180, blueprints: 1 },        premium: { steel: 65, speedups: 5 } },
  { lv: 9,  xpReq: 720, free: { coal: 100, parts: 30 },            premium: { blueprints: 3, gold: 320 } },
  { lv: 10, xpReq: 850, free: { blueprints: 2, speedups: 3, gold: 250 }, premium: { blueprints: 5, speedups: 8, steel: 100, parts: 70, gold: 500 } }
];

const OnlineClient = {
  connected: false,
  isDev: false,
  socket: null,
  auth: null,
  profile: null,
  botUsername: 'ValleyChroniclesBot',
  onlineCount: 0,
  onlineUserIds: [],
  pushEnabled: true,
  clanDetail: null,
  openClans: [],
  boss: null,
  pvpTargets: [],
  pvpLeaderboard: null,
  lastPvpReport: null,
  activePvpTab: 'targets',
  activePassTab: 'quests',
  passTiers: DEFAULT_PASS_TIERS,
  dailyQuestDefs: DEFAULT_DAILY_QUEST_DEFS,
  syncTimer: null,
  bossTimerInterval: null,
  devUser: '',
  devName: '',
  clientIdentity: null,

  initIdentity() {
    try {
      window.Telegram?.WebApp?.ready();
    } catch (e) {}
    this.clientIdentity = typeof getClientIdentity === 'function' ? getClientIdentity() : null;
    if (this.clientIdentity?.mode === 'dev') {
      this.devUser = this.clientIdentity.userId;
      this.devName = this.clientIdentity.name;
    } else {
      this.devUser = '';
      this.devName = '';
    }
  },

  isServerAvailable() {
    return location.protocol === 'http:' || location.protocol === 'https:';
  },

  getHeaders() {
    const h = { 'Content-Type': 'application/json' };
    const ident = (typeof getClientIdentity === 'function' ? getClientIdentity() : null) || this.clientIdentity;
    if (ident?.isTelegram) {
      if (ident.initData) h['X-Telegram-Init-Data'] = ident.initData;
      if (ident.telegramId) h['X-Telegram-User-Id'] = ident.telegramId;
      if (ident.tgUser) h['X-Telegram-User'] = encodeURIComponent(JSON.stringify(ident.tgUser));
    } else if (ident?.isGuest && ident.userId) {
      h['X-Guest-Id'] = ident.userId;
    } else if (this.devUser) {
      h['X-Dev-User'] = this.devUser;
      if (this.devName) h['X-Dev-Name'] = this.devName;
    }
    return h;
  },

  async api(path, method = 'GET', body = null) {
    if (!this.isServerAvailable()) return null;
    try {
      const res = await fetch(path, {
        method,
        headers: this.getHeaders(),
        body: body ? JSON.stringify(body) : undefined
      });
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data };
    } catch {
      return null;
    }
  },

  async init() {
    this.initIdentity();
    if (!this.isServerAvailable()) {
      this.updateOnlineBadge();
      this.updatePushToggleUI();
      return;
    }

    const meRes = await this.api('/api/me');
    if (!meRes || !meRes.ok || !meRes.data?.ok) {
      this.updateOnlineBadge();
      this.updatePushToggleUI();
      return;
    }

    this.connected = true;
    this.auth = meRes.data.auth;
    this.isDev = Boolean(this.auth?.isDev);
    this.botUsername = meRes.data.botUsername || 'ValleyChroniclesBot';
    this.onlineCount = Number(meRes.data.onlineCount || 1);
    this.profile = meRes.data.player;
    this.pushEnabled = this.profile?.pushEnabled !== false;
    this.boss = meRes.data.boss || null;
    if (Array.isArray(meRes.data.passTiers)) this.passTiers = meRes.data.passTiers;
    if (Array.isArray(meRes.data.dailyQuestDefs)) this.dailyQuestDefs = meRes.data.dailyQuestDefs;

    if (this.devName && state && (!state.playerName || state.playerName === 'Герой')) {
      state.playerName = this.devName.slice(0, 20);
    } else if (this.profile?.name && state && (!state.playerName || state.playerName === 'Герой')) {
      state.playerName = this.profile.name;
    }

    if (this.profile) {
      state.dailyStreak = Math.max(state.dailyStreak || 0, this.profile.dailyStreak || 0);
      if (this.profile.lastDailyClaim) state.lastDailyClaimDate = this.profile.lastDailyClaim;
      state.referralsCount = Math.max(state.referralsCount || 0, this.profile.referralsCount || 0);
      if (typeof this.profile.furnaceStar === 'number') state.furnaceStar = this.profile.furnaceStar;
      if (typeof this.profile.furnaceTemperStage === 'number') state.furnaceTemperStage = this.profile.furnaceTemperStage;
      if (typeof this.profile.energyCrystals === 'number') state.energy_crystals = Math.max(state.energy_crystals || 0, this.profile.energyCrystals);
      if (typeof this.profile.valleyBlueprints === 'number') state.valley_blueprints = Math.max(state.valley_blueprints || 0, this.profile.valleyBlueprints);
      if (this.profile.speedupsPack) state.speedupsPack = { ...this.profile.speedupsPack };
      if (typeof this.profile.drillEnergy === 'number') state.drillEnergy = this.profile.drillEnergy;
      if (typeof this.profile.drillUpdatedAt === 'number') state.drillUpdatedAt = this.profile.drillUpdatedAt;
      if (this.profile.drillRefillUsedToday) state.drillRefillDate = new Date().toISOString().slice(0, 10);
      if (typeof this.profile.maxMineFloor === 'number') state.maxMineFloor = Math.max(state.maxMineFloor || 1, this.profile.maxMineFloor);
      if (this.profile.techLevels) state.techLevels = { ...state.techLevels, ...this.profile.techLevels };
      if (this.profile.techResearch) state.techResearch = { ...this.profile.techResearch };
      if (this.profile.returnStoneOwned) state.starsPurchases.return_stone = true;
      // V18 profile hydration
      if (typeof this.profile.valleyCoins === 'number') state.valley_coins = this.profile.valleyCoins;
      if (this.profile.furnaceTempered) state.furnaceTempered = true;
      if (this.profile.equippedArmor) state.equippedArmor = this.profile.equippedArmor;
      if (this.profile.equippedHelmet) state.equippedHelmet = this.profile.equippedHelmet;
      if (this.profile.equippedHorseArmor) state.equippedHorseArmor = this.profile.equippedHorseArmor;
      if (this.profile.activeHorseSkin) state.activeHorseSkin = this.profile.activeHorseSkin;
      if (Array.isArray(this.profile.unlockedHorseSkins) && this.profile.unlockedHorseSkins.length) {
        state.unlockedHorseSkins = Array.from(new Set([...(state.unlockedHorseSkins || ['default']), ...this.profile.unlockedHorseSkins]));
      }
      if (typeof ValleyCoinsEconomy !== 'undefined' && typeof this.profile.paidMarketSlots === 'number') {
        ValleyCoinsEconomy.paidMarketSlots = this.profile.paidMarketSlots;
      }
    }

    this.hydrateFromServerIfNeeded(this.profile);
    await this.bindReferralFromUrl();

    if (this.profile?.pendingRewards?.length > 0) {
      this.claimPendingRewards();
    }

    await this.connectSocket();
    if (typeof SocialCoop !== 'undefined') {
      SocialCoop.bindSocketEvents(this.socket);
      SocialCoop.refreshFriends();
      SocialCoop.checkCoopDeepLink();
    }
    await this.refreshMyClan();
    this.scheduleSync(true);
    this.updateOnlineBadge();
    this.updatePushToggleUI();
    this.renderDevAccountBox();
    if (typeof updateHUD === 'function') updateHUD();

    if (!this.bossTimerInterval) {
      this.bossTimerInterval = setInterval(() => {
        if (state?.activePanel === 'boss') this.renderWorldBossPanel();
        if (state?.activePanel === 'clan' && this.clanDetail?.helps?.length) this.renderOnlineClanPanel();
        if (state?.activePanel === 'pvp' && this.activePvpTab === 'targets') this.renderPvpWarsPanel();
      }, 2000);
    }

    // Единый кроссплатформенный автосинк (ПК + Телефон): каждые 15с + при закрытии вкладки!
    if (!this._crossDeviceSyncInterval) {
      this._crossDeviceSyncInterval = setInterval(() => {
        if (this.connected) this.syncNow();
      }, 15000);
      const flushSync = () => {
        try {
          if (!this.connected || typeof state === 'undefined') return;
          this.syncNow();
        } catch {}
      };
      window.addEventListener('pagehide', flushSync);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushSync();
      });
    }
  },

  async bindReferralFromUrl() {
    try {
      const webApp = typeof getTelegramWebApp === 'function' ? getTelegramWebApp() : null;
      const qs = new URLSearchParams(window.location.search);
      const startParam = webApp?.initDataUnsafe?.start_param || qs.get('startapp') || qs.get('ref') || '';
      if (startParam && startParam.startsWith('ref_')) {
        await this.api('/api/referral/bind', 'POST', { refCode: startParam });
      }
    } catch {}
  },

  hydrateFromServerIfNeeded(srvPlayer) {
    if (!srvPlayer || !state) return;
    const localSaveKey = typeof getScopedSaveKey === 'function' ? getScopedSaveKey() : 'valley_chronicles_save_v10';
    let localRaw = null;
    try { localRaw = localStorage.getItem(localSaveKey); } catch {}
    let localSavedAt = 0;
    if (localRaw) {
      try {
        const parsed = JSON.parse(localRaw);
        localSavedAt = Number(parsed?.state?.savedAt || parsed?.savedAt || 0);
      } catch {}
    }
    const srvUpdatedAt = Number(srvPlayer.updatedAt || srvPlayer.lastSeen || 0);
    // Приоритет серверного сохранения SQLite, если локального нет ИЛИ серверное новее (ПК <-> Телефон)!
    const shouldHydrate = (!localRaw || (srvUpdatedAt > localSavedAt + 1500)) && srvPlayer.buildings && srvPlayer.buildings.length > 0;
    if (shouldHydrate) {
      const r = srvPlayer.resources || {};
      [
        'gold', 'wood', 'stone', 'coal', 'iron', 'steel', 'provisions', 'parts', 'blueprints', 'speedups', 'depth_relics',
        'res_quartz_sand', 'mat_glass', 'res_cactus_juice', 'res_frost_crystal', 'res_medicinal_herbs',
        'res_tree_resin', 'res_plant_fiber', 'res_hide', 'res_berries', 'mat_rope', 'mat_tanned_leather',
        'food_hearty_stew', 'food_berry_pie', 'item_repair_kit', 'ammo_fire_arrows',
        'potion_energy_brew', 'potion_healing_elixir', 'potion_frost_shield', 'potion_stone_skin',
        'res_gold_ore', 'mat_gold_ingot', 'seed_golden_apple',
        'hasWateringCan', 'wateringCanWater'
      ].forEach(k => {
        if (typeof r[k] === 'number') state[k] = r[k];
      });
      if (srvPlayer.fullState?.upgrades && typeof srvPlayer.fullState.upgrades === 'object') {
        state.upgrades = { ...(state.upgrades || {}), ...srvPlayer.fullState.upgrades };
      }
      if (Array.isArray(srvPlayer.fullState?.tilledTiles)) {
        state.tilledTiles = [...srvPlayer.fullState.tilledTiles];
        if (typeof scenes !== 'undefined' && scenes.world && scenes.world.ground) {
          state.tilledTiles.forEach(k => {
            const [tx, ty] = String(k).split(',').map(Number);
            if (scenes.world.ground[ty] && (scenes.world.ground[ty][tx] === 0 || scenes.world.ground[ty][tx] === 11)) {
              scenes.world.ground[ty][tx] = 3;
            }
          });
          if (typeof invalidateTerrainChunks === 'function') invalidateTerrainChunks();
        }
      }
      if (srvPlayer.xp) { state.xp = Math.max(state.xp || 0, srvPlayer.xp); if (typeof syncPlayerLevel === 'function') syncPlayerLevel(); }
      if (srvPlayer.unitLevels) state.unitLevels = { ...state.unitLevels, ...srvPlayer.unitLevels };
      if (Array.isArray(srvPlayer.slots) && srvPlayer.slots.length > 0) state.baseSlots = srvPlayer.slots;
      if (typeof scenes !== 'undefined' && scenes.world && srvPlayer.buildings.length > 0) {
        scenes.world.buildings = srvPlayer.buildings;
      }
      if (srvPlayer.name) state.playerName = srvPlayer.name;
      state.savedAt = srvUpdatedAt || Date.now();
    }
  },

  loadSocketIoScript() {
    return new Promise(resolve => {
      if (typeof io === 'function') { resolve(true); return; }
      const s = document.createElement('script');
      s.src = '/socket.io/socket.io.js';
      s.onload = () => resolve(typeof io === 'function');
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
  },

  async connectSocket() {
    const ok = await this.loadSocketIoScript();
    if (!ok || typeof io !== 'function') return;
    const ident = (typeof getClientIdentity === 'function' ? getClientIdentity() : null) || this.clientIdentity;
    this.socket = io({
      auth: {
        initData: ident?.isTelegram ? (ident.initData || '') : '',
        telegramId: ident?.isTelegram ? (ident.telegramId || '') : '',
        telegramUser: ident?.isTelegram ? (ident.tgUser || null) : null,
        guestId: ident?.isGuest ? (ident.userId || '') : '',
        devUser: ident?.mode === 'dev' ? (this.devUser || '') : '',
        devName: ident?.mode === 'dev' ? (this.devName || '') : ''
      },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 4500,
      timeout: 15000
    });

    this.socket.on('connect', () => {
      if (this.offlineDebounceTimer) {
        clearTimeout(this.offlineDebounceTimer);
        this.offlineDebounceTimer = null;
      }
      this.connected = true;
      this.isSoftOffline = false;
      this.updateOnlineBadge();
    });

    this.socket.on('disconnect', () => {
      // Debounce 3.5 сек перед переключением на "Офлайн", чтобы краткие просадки сети не мигали!
      if (this.offlineDebounceTimer) clearTimeout(this.offlineDebounceTimer);
      this.offlineDebounceTimer = setTimeout(() => {
        if (!this.socket || !this.socket.connected) {
          this.isSoftOffline = true;
          this.updateOnlineBadge();
        }
      }, 3500);
    });

    this.socket.on('online_stats', data => {
      if (!data) return;
      this.onlineCount = Number(data.totalOnline || 0);
      this.onlineUserIds = Array.isArray(data.onlineUserIds) ? data.onlineUserIds : [];
      this.updateOnlineBadge();
      if (this.clanDetail && Array.isArray(this.clanDetail.members)) {
        const set = new Set(this.onlineUserIds);
        this.clanDetail.members.forEach(m => { m.is_online = set.has(m.user_id); });
        if (state?.activePanel === 'clan' || (state?.activePanel === 'clanHub' && state?.clanHubTab === 'clan')) this.renderOnlineClanPanel();
      }
    });

    this.socket.on('clan:updated', detail => {
      this.clanDetail = detail;
      if (this.profile && detail?.clan) this.profile.clanId = detail.clan.id;
      if (state?.activePanel === 'clan' || (state?.activePanel === 'clanHub' && state?.clanHubTab === 'clan')) this.renderOnlineClanPanel();
    });

    this.socket.on('clan:gift:dropped', gift => {
      if (typeof addFloatingText === 'function' && gift) {
        addFloatingText(player.x, player.y - 58, t('online.clan_gift_from', { name: gift.sender_name, got: 0, max: gift.max_claims }), '#fde047');
      }
      if (state?.activePanel === 'clan' || (state?.activePanel === 'clanHub' && state?.clanHubTab === 'clan')) this.renderOnlineClanPanel();
    });

    // V17 Socket events: News, P2P Valley Market Sold, Live Server Ticker, Offline Base Visits
    this.socket.on('news:published', item => {
      if (typeof AdminNews !== 'undefined') AdminNews.onSocketNewsPublished(item);
    });
    this.socket.on('market:sold', ev => {
      if (!ev) return;
      if (typeof showGameToast === 'function') {
        showGameToast(t('market.sold_toast', { item: getResName(ev.itemId), qty: ev.quantity, gold: ev.totalPrice }), 'gold', '🪙');
      }
      if (state?.activePanel === 'market' && typeof ValleyMarket !== 'undefined') ValleyMarket.fetchState();
    });
    this.socket.on('server:feed', entry => {
      if (typeof LivingWorld !== 'undefined') LivingWorld.pushServerFeed(entry);
    });
    this.socket.on('visit:notified', ev => {
      if (!ev || typeof showGameToast !== 'function') return;
      showGameToast(t(`visit.notify_${ev.action || 'like'}`, { name: ev.visitorName || 'Герой' }), 'event', '🏡');
    });
    // V18 Socket events: Live Server Weather & Real CoC Base Damage
    this.socket.on('world:weather', ev => {
      if (!ev || !ev.weather) return;
      if (typeof setWeather === 'function') setWeather(ev.weather, true);
      else if (typeof state !== 'undefined') state.weather = ev.weather;
      if (ev.byAdmin && typeof showGameToast === 'function') {
        showGameToast(`${t('v18.weather_changed')}: ${t(`weather.${ev.weather}`)}`, 'info', '🌤️');
      }
    });
    this.socket.on('pvp:baseDamaged', ev => {
      if (!ev || !Array.isArray(ev.destroyedUids)) return;
      const uidSet = new Set(ev.destroyedUids);
      (scenes.world?.buildings || []).forEach(b => {
        if (uidSet.has(b.uid)) {
          b.isDamaged = true;
          b.hp = 0;
        }
      });
      if (typeof showGameToast === 'function') {
        showGameToast(t('v18.base_raided_damaged', { name: ev.attackerName || 'Raider', pct: ev.destructionPct || 0 }), 'warn', '🔥');
      }
    });

    this.socket.on('clan:chat:message', msg => {
      if (!this.clanDetail) return;
      if (!Array.isArray(this.clanDetail.messages)) this.clanDetail.messages = [];
      if (!this.clanDetail.messages.some(m => m.id === msg.id)) {
        this.clanDetail.messages.push(msg);
        if (this.clanDetail.messages.length > 50) this.clanDetail.messages.shift();
      }
      if (state?.activePanel === 'clan' || (state?.activePanel === 'clanHub' && state?.clanHubTab === 'clan')) {
        this.renderOnlineClanPanel();
        const log = document.getElementById('clanChatLog');
        if (log) log.scrollTop = log.scrollHeight;
      } else if (msg.user_id !== this.auth?.userId && typeof addFloatingText === 'function') {
        addFloatingText(player.x, player.y - 54, `💬 ${msg.user_name}: ${msg.text.slice(0, 32)}`, '#93c5fd');
      }
    });

    this.socket.on('clan:help:updated', payload => {
      if (this.clanDetail && payload?.helps) {
        this.clanDetail.helps = payload.helps;
        if (state?.activePanel === 'clan' || (state?.activePanel === 'clanHub' && state?.clanHubTab === 'clan')) this.renderOnlineClanPanel();
      }
      if (payload?.fromName && payload.fromName !== state?.playerName && typeof addFloatingText === 'function') {
        addFloatingText(player.x, player.y - 54, t('online.help_toast_req', { name: payload.fromName, bld: payload.buildingName }), '#fde047');
      }
    });

    this.socket.on('build:timer:reduced', data => {
      if (!data || !data.buildingUid) return;
      const b = typeof scenes !== 'undefined' && scenes.world
        ? scenes.world.buildings.find(x => x.uid === data.buildingUid)
        : null;
      if (b && b.buildFinishAt) {
        b.buildFinishAt = Math.min(b.buildFinishAt, data.newFinishAt);
        if (typeof addFloatingText === 'function') {
          addFloatingText(player.x, player.y - 56, t('online.help_received', { name: data.helperName, sec: data.reduceSec }), '#4ade80');
        }
        if (typeof SoundEngine !== 'undefined') SoundEngine.playCraft();
        if (state?.activePanel === 'base' && typeof renderBasePanel === 'function') renderBasePanel();
        if (state?.scene === 'interior' && typeof renderInteriorUi === 'function') renderInteriorUi();
        if (typeof saveGameProgress === 'function') saveGameProgress(false);
      }
    });

    this.socket.on('boss:update', bossData => {
      const prevMyDmg = this.boss?.myDamage || 0;
      const prevCd = this.boss?.cooldownUntil || 0;
      this.boss = {
        ...bossData,
        myDamage: bossData.myDamage !== undefined ? bossData.myDamage : prevMyDmg,
        cooldownUntil: bossData.cooldownUntil || prevCd
      };
      const myEntry = (this.boss.topPlayers || []).find(p => p.user_id === this.auth?.userId);
      if (myEntry) this.boss.myDamage = myEntry.damage;
      if (state?.activePanel === 'boss' || (state?.activePanel === 'clanHub' && state?.clanHubTab === 'boss')) this.renderWorldBossPanel();
    });

    this.socket.on('stars:purchased', payload => {
      this.applyStarsFulfillment(payload);
    });

    this.socket.on('reward:received', () => {
      this.claimPendingRewards();
    });

    this.socket.on('pvp:attacked', ev => {
      if (this.profile && ev?.shieldUntil) this.profile.shieldUntil = ev.shieldUntil;
      if (typeof addFloatingText === 'function') {
        addFloatingText(player.x, player.y - 58, t('online.pvp_attacked_toast', { name: ev.attackerName, stars: ev.stars }), '#fca5a5');
      }
      if (state?.activePanel === 'pvp' || (state?.activePanel === 'clanHub' && state?.clanHubTab === 'pvp')) this.refreshPvpData();
    });

    this.socket.on('citadel:update', data => {
      if (typeof EndgameSystem !== 'undefined' && data) {
        EndgameSystem.citadel = { ...(EndgameSystem.citadel || {}), ...data };
        if (state?.activePanel === 'citadel' || (state?.activePanel === 'clanHub' && state?.clanHubTab === 'citadel')) EndgameSystem.renderCitadelPanel();
      }
    });
  },

  updateOnlineBadge() {
    const el = document.getElementById('onlineStatusBadge');
    const txt = document.getElementById('onlineStatusText');
    if (!el) return;
    const isOnline = this.connected && !this.isSoftOffline;
    if (isOnline) {
      el.className = 'loc-chip online-chip online clickable';
      const label = t('hud.online_count', { n: Math.max(1, this.onlineCount || 1) });
      if (txt) txt.textContent = label;
      else el.innerHTML = `<span class="online-dot"></span><span>${escapeHtml(label)}</span>`;
    } else {
      el.className = 'loc-chip online-chip offline clickable';
      if (txt) txt.textContent = t('online.status_offline');
    }
  },

  formatLastSeen(ts, isOnline) {
    if (isOnline) return `<span style="color:#4ade80; font-weight:800;">${t('online.in_network')}</span>`;
    const diffMs = Math.max(60000, Date.now() - Number(ts || Date.now()));
    const mins = Math.floor(diffMs / 60000);
    if (mins < 60) return `<span style="color:#a8a29e;">${t('online.seen_min', { m: mins })}</span>`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `<span style="color:#a8a29e;">${t('online.seen_hour', { h: hrs })}</span>`;
    return `<span style="color:#a8a29e;">${t('online.seen_day', { d: Math.floor(hrs / 24) })}</span>`;
  },

  async saveSettings({ lang, pushEnabled }) {
    if (!this.connected) return;
    const body = {};
    if (lang) body.lang = lang;
    if (typeof pushEnabled === 'boolean') body.pushEnabled = pushEnabled;
    const r = await this.api('/api/settings', 'POST', body);
    if (r?.ok && r.data?.player) {
      this.profile = r.data.player;
      this.pushEnabled = this.profile.pushEnabled !== false;
    }
  },

  updatePushToggleUI() {
    const btn = document.getElementById('btnPushToggle');
    if (!btn) return;
    btn.textContent = this.pushEnabled ? t('push.on') : t('push.off');
  },

  async togglePushNotifications() {
    this.pushEnabled = !this.pushEnabled;
    if (typeof SoundEngine !== 'undefined') SoundEngine.playClick();
    this.updatePushToggleUI();
    await this.saveSettings({ pushEnabled: this.pushEnabled });
  },

  scheduleSync(immediate = false) {
    if (!this.connected) return;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => this.syncNow(), immediate ? 150 : 1200);
  },

  async syncNow() {
    if (!this.connected || typeof state === 'undefined') return;
    const payload = {
      name: state.playerName || this.auth?.name || 'Герой',
      lang: typeof getLang === 'function' ? getLang() : 'ru',
      furnaceLv: typeof getFurnaceLevel === 'function' ? getFurnaceLevel() : 1,
      xp: state.xp || 0,
      difficulty: state.difficulty || 'normal',
      resources: {
        gold: Math.floor(state.gold || 0),
        wood: Math.floor(state.wood || 0),
        stone: Math.floor(state.stone || 0),
        coal: Math.floor(state.coal || 0),
        iron: Math.floor(state.iron || 0),
        steel: Math.floor(state.steel || 0),
        provisions: Math.floor(state.provisions || 0),
        parts: Math.floor(state.parts || 0),
        blueprints: Math.floor(state.blueprints || 0),
        speedups: Math.floor(state.speedups || 0),
        depth_relics: Math.floor(state.depth_relics || 0),
        res_quartz_sand: Math.floor(state.res_quartz_sand || 0),
        mat_glass: Math.floor(state.mat_glass || 0),
        res_cactus_juice: Math.floor(state.res_cactus_juice || 0),
        res_frost_crystal: Math.floor(state.res_frost_crystal || 0),
        res_medicinal_herbs: Math.floor(state.res_medicinal_herbs || 0),
        res_tree_resin: Math.floor(state.res_tree_resin || 0),
        res_plant_fiber: Math.floor(state.res_plant_fiber || 0),
        res_hide: Math.floor(state.res_hide || 0),
        res_berries: Math.floor(state.res_berries || 0),
        mat_rope: Math.floor(state.mat_rope || 0),
        mat_tanned_leather: Math.floor(state.mat_tanned_leather || 0),
        food_hearty_stew: Math.floor(state.food_hearty_stew || 0),
        food_berry_pie: Math.floor(state.food_berry_pie || 0),
        item_repair_kit: Math.floor(state.item_repair_kit || 0),
        ammo_fire_arrows: Math.floor(state.ammo_fire_arrows || 0),
        potion_energy_brew: Math.floor(state.potion_energy_brew || 0),
        potion_healing_elixir: Math.floor(state.potion_healing_elixir || 0),
        potion_frost_shield: Math.floor(state.potion_frost_shield || 0),
        potion_stone_skin: Math.floor(state.potion_stone_skin || 0),
        res_gold_ore: Math.floor(state.res_gold_ore || 0),
        mat_gold_ingot: Math.floor(state.mat_gold_ingot || 0),
        seed_golden_apple: Math.floor(state.seed_golden_apple || 0)
      },
      fullState: {
        upgrades: state.upgrades || { reinforced_backpack: false, horse_saddle: false, composite_bow: false }
      },
      tilledTiles: Array.isArray(state.tilledTiles) ? state.tilledTiles.slice(0, 600) : [],
      buildings: (typeof scenes !== 'undefined' && scenes.world) ? scenes.world.buildings : [],
      slots: state.baseSlots || [],
      army: (state.cityGuards || []).map(g => ({
        uid: g.uid,
        unitClass: g.unitClass || 'infantry',
        shortName: g.shortName || g.name,
        hp: Math.round(g.hp || 100),
        maxHp: Math.round(g.maxHp || 100),
        dmg: g.dmg || 0.9,
        armor: g.armor || 0,
        isElite: Boolean(g.isElite),
        selectedForRaid: g.selectedForRaid !== false
      })),
      unitLevels: state.unitLevels || { infantry: 1, archer: 1, armored_car: 1 },
      maxMineFloor: Math.max(1, Number(state.maxMineFloor || 1)),
      energyCrystals: Math.floor(state.energy_crystals || 0),
      valleyBlueprints: Math.floor(state.valley_blueprints || 0)
    };
    const r = await this.api('/api/state/sync', 'POST', payload);
    if (r?.ok && r.data?.player) {
      this.profile = r.data.player;
      state.referralsCount = Math.max(state.referralsCount || 0, this.profile.referralsCount || 0);
    }
  },

  async claimPendingRewards() {
    const r = await this.api('/api/rewards/claim', 'POST', {});
    if (!r?.ok || !Array.isArray(r.data?.claimed) || !r.data.claimed.length) return;
    r.data.claimed.forEach(item => {
      const rw = item.reward || {};
      Object.entries(rw).forEach(([k, v]) => {
        if (k === 'energy_crystals') state.energy_crystals = (state.energy_crystals || 0) + v;
        else if (k === 'valley_blueprints') state.valley_blueprints = (state.valley_blueprints || 0) + v;
        else if (k.startsWith('speedup_')) {
          const spK = k.slice(8);
          if (!state.speedupsPack) state.speedupsPack = { '5m': 0, '15m': 0, '1h': 0, '4h': 0 };
          state.speedupsPack[spK] = (state.speedupsPack[spK] || 0) + v;
          state.speedups = (state.speedupsPack['5m'] || 0) + (state.speedupsPack['15m'] || 0) + (state.speedupsPack['1h'] || 0) + (state.speedupsPack['4h'] || 0);
        } else if (typeof addCappedResource === 'function') addCappedResource(k, v);
        else state[k] = (state[k] || 0) + v;
      });
      if (typeof addFloatingText === 'function') {
        addFloatingText(player.x, player.y - 54, `🎁 ${item.reason}`, '#fde047');
      }
    });
    if (typeof updateHUD === 'function') updateHUD();
    if (typeof saveGameProgress === 'function') saveGameProgress(false);
  },

  // =========================================================================
  // TELEGRAM STARS (XTR) — ПОКУПКА И ПРИМЕНЕНИЕ БОНУСОВ
  // =========================================================================
  async purchaseStarsItem(itemId) {
    if (!this.connected) {
      // Локальный офлайн-фолбэк для теста без сервера
      this.applyStarsFulfillment({
        itemId,
        grant: itemId === 'fuel_boost_pack' ? { coal: 180, speedup_15m: 4, speedup_1h: 2 }
          : (itemId === 'return_stone' ? {}
          : (itemId === 'starter_survivor_pack' ? { wood: 150, stone: 120, iron: 80, coal: 100, speedup_15m: 5 }
          : (itemId === 'valley_shield_24h' ? { coal: 360 }
          : (itemId === 'armored_commander_pack' ? { blueprints: 3, parts: 60, steel: 35 } : { gold: 150 })))),
        returnStoneOwned: itemId === 'return_stone',
        grantArmoredCar: itemId === 'armored_commander_pack',
        passPremiumUntil: itemId === 'valley_season_pass' ? Date.now() + 30 * 86400000 : 0,
        vipUntil: itemId === 'vip_keeper_30d' ? Date.now() + 30 * 86400000 : 0
      });
      return;
    }

    await this.syncNow();
    const r = await this.api('/api/create-stars-invoice', 'POST', { itemId });
    if (!r || !r.ok) {
      const errCode = r?.data?.error || '';
      const msgKey = errCode === 'pay_err_clan' ? 'star.err_clan'
        : (errCode === 'pay_err_furnace' ? 'star.err_furnace3' : 'star.err_limit');
      addFloatingText(player.x, player.y - 44, t(msgKey), '#f87171');
      return;
    }

    if (r.data.mode === 'live' && r.data.invoiceUrl) {
      const webApp = typeof getTelegramWebApp === 'function' ? getTelegramWebApp() : null;
      if (webApp && typeof webApp.openInvoice === 'function') {
        webApp.openInvoice(r.data.invoiceUrl, status => {
          if (status === 'paid') {
            setTimeout(() => { this.claimPendingRewards(); this.refreshPass(); }, 800);
          }
        });
      } else {
        window.open(r.data.invoiceUrl, '_blank');
      }
      return;
    }

    // Dev Sandbox mode: сервер уже начислил покупку
    if (r.data.result) {
      this.applyStarsFulfillment(r.data.result);
    }
  },

  applyStarsFulfillment(payload) {
    if (!payload) return;
    if (this.profile) {
      if (payload.shieldUntil) this.profile.shieldUntil = payload.shieldUntil;
      if (payload.passPremiumUntil) this.profile.passPremiumUntil = payload.passPremiumUntil;
      if (payload.vipUntil) this.profile.vipUntil = payload.vipUntil;
      if (payload.secondQueueUntil) this.profile.secondQueueUntil = payload.secondQueueUntil;
      if (payload.furnaceSkin) this.profile.furnaceSkin = payload.furnaceSkin;
      if (payload.starsOwned) this.profile.starsOwned = payload.starsOwned;
    }
    if (payload.itemId === 'starter_survivor_pack') state.starsPurchases.starter_survivor_pack = true;
    if (payload.itemId === 'return_stone' || payload.returnStoneOwned) state.starsPurchases.return_stone = true;
    if (payload.itemId === 'valley_season_pass') state.starsPurchases.valley_season_pass = true;
    if (payload.itemId === 'vip_keeper_30d') state.starsPurchases.vip_keeper_30d = true;
    if (payload.speedupsPack) {
      state.speedupsPack = { ...payload.speedupsPack };
      state.speedups = (state.speedupsPack['5m'] || 0) + (state.speedupsPack['15m'] || 0) + (state.speedupsPack['1h'] || 0) + (state.speedupsPack['4h'] || 0);
    }
    if (typeof payload.fuelPackDailyUsed === 'number' && this.profile) {
      this.profile.fuelPackDailyUsed = payload.fuelPackDailyUsed;
    }
    if (typeof payload.valleyCoins === 'number') {
      state.valley_coins = payload.valleyCoins;
      if (typeof ValleyCoinsEconomy !== 'undefined') ValleyCoinsEconomy.spawnFlyingCoinsAnimation(8);
    } else if (payload.itemId && payload.itemId.startsWith('coin_pouch_')) {
      const addC = payload.itemId === 'coin_pouch_2000' ? 2000 : (payload.itemId === 'coin_pouch_750' ? 750 : 250);
      state.valley_coins = (state.valley_coins || 0) + addC;
      if (typeof ValleyCoinsEconomy !== 'undefined') ValleyCoinsEconomy.spawnFlyingCoinsAnimation(8);
    }
    if (typeof payload.paidMarketSlots === 'number') {
      if (typeof ValleyCoinsEconomy !== 'undefined') ValleyCoinsEconomy.paidMarketSlots = payload.paidMarketSlots;
      if (typeof ValleyMarket !== 'undefined') {
        ValleyMarket.paidSlots = payload.paidMarketSlots;
        ValleyMarket.marketSlots = Math.min(13, 3 + payload.paidMarketSlots);
        if (state?.activePanel === 'market') ValleyMarket.render();
      }
    }

    if (payload.grantArmoredCar && typeof createNamedGuard === 'function') {
      const sp = getSafeBaseSpawnPoint(state.cityGuards.length + 1);
      state.cityGuards.push(createNamedGuard({
        uid: `ac_star_${Date.now()}`, unitClass: 'armored_car', isElite: true,
        gx: sp.x, gy: sp.y, index: state.cityGuards.length
      }));
    }
    if (!this.connected && payload.grant) {
      Object.entries(payload.grant).forEach(([k, v]) => {
        if (typeof addCappedResource === 'function') addCappedResource(k, v);
        else state[k] = (state[k] || 0) + v;
      });
    } else if (this.connected) {
      this.claimPendingRewards();
    }

    if (typeof SoundEngine !== 'undefined') SoundEngine.playCraft();
    const itemName = t(`star.${payload.itemId}.name`);
    addFloatingText(player.x, player.y - 52, t('star.buy_ok_toast', { name: itemName }), '#fde047');
    if (typeof updateHUD === 'function') updateHUD();
    if (state?.activePanel === 'stars' && typeof renderStarsPanel === 'function') renderStarsPanel();
    if (state?.activePanel === 'pass') this.renderPassPanel();
    if (state?.activePanel === 'clan') this.refreshMyClan();
    if (typeof saveGameProgress === 'function') saveGameProgress(false);
  },

  // =========================================================================
  // ПРОПУСК ДОЛИНЫ (SEASON PASS) И 6 ЕЖЕДНЕВНЫХ ЗАДАНИЙ
  // =========================================================================
  switchPassTab(tab) {
    this.activePassTab = tab;
    if (typeof SoundEngine !== 'undefined') SoundEngine.playClick();
    this.renderPassPanel();
  },

  ensureLocalPassState() {
    const today = new Date().toISOString().slice(0, 10);
    if (!state.localPass || state.localPass.date !== today) {
      const q = {};
      this.dailyQuestDefs.forEach(d => { q[d.id] = { progress: 0, claimed: false }; });
      state.localPass = {
        date: today,
        xp: state.localPass?.xp || 0,
        claimed: state.localPass?.claimed || { free: [], premium: [] },
        quests: q
      };
    }
    return state.localPass;
  },

  async refreshPass() {
    if (!this.connected) { this.renderPassPanel(); return; }
    const r = await this.api('/api/pass');
    if (r?.ok && this.profile) {
      this.profile.passXp = r.data.passXp || 0;
      this.profile.passPremiumUntil = r.data.passPremiumUntil || 0;
      this.profile.passClaimed = r.data.passClaimed || { free: [], premium: [] };
      this.profile.dailyQuests = r.data.dailyQuests || {};
      if (Array.isArray(r.data.passTiers)) this.passTiers = r.data.passTiers;
      if (Array.isArray(r.data.dailyQuestDefs)) this.dailyQuestDefs = r.data.dailyQuestDefs;
    }
    if (state?.activePanel === 'pass') this.renderPassPanel();
  },

  async reportQuestProgress(questId, delta = 1) {
    const lp = this.ensureLocalPassState();
    const def = this.dailyQuestDefs.find(q => q.id === questId);
    if (def && lp.quests[questId]) {
      lp.quests[questId].progress = Math.min(def.target, (lp.quests[questId].progress || 0) + delta);
    }
    if (this.connected) {
      const r = await this.api('/api/pass/progress', 'POST', { questId, delta });
      if (r?.ok && this.profile) this.profile.dailyQuests = r.data.dailyQuests;
    }
    if (state?.activePanel === 'pass') this.renderPassPanel();
  },

  async claimDailyQuest(questId) {
    const def = this.dailyQuestDefs.find(q => q.id === questId);
    if (!def) return;
    if (this.connected) {
      const r = await this.api('/api/pass/claim', 'POST', { kind: 'quest', questId });
      if (!r?.ok) return;
      Object.entries(r.data.reward || {}).forEach(([k, v]) => addCappedResource(k, v));
      if (this.profile) {
        this.profile.passXp = r.data.passXp;
        this.profile.dailyQuests = r.data.dailyQuests;
      }
    } else {
      const lp = this.ensureLocalPassState();
      const st = lp.quests[questId];
      if (!st || st.claimed || st.progress < def.target) return;
      st.claimed = true;
      lp.xp += def.xp;
      Object.entries(def.reward).forEach(([k, v]) => addCappedResource(k, v));
    }
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 48, t('pass.quest_claimed_toast', { xp: def.xp }), '#4ade80');
    updateHUD();
    this.renderPassPanel();
    saveGameProgress(false);
  },

  async claimPassTier(tierLv, track) {
    const tier = this.passTiers.find(x => x.lv === tierLv);
    if (!tier) return;
    if (this.connected) {
      const r = await this.api('/api/pass/claim', 'POST', { kind: track, tierLv });
      if (!r?.ok) return;
      Object.entries(r.data.reward || {}).forEach(([k, v]) => addCappedResource(k, v));
      if (this.profile) this.profile.passClaimed = r.data.passClaimed;
    } else {
      const lp = this.ensureLocalPassState();
      if (lp.xp < tier.xpReq) return;
      if (track === 'premium' && !state.starsPurchases?.valley_season_pass) return;
      if (lp.claimed[track].includes(tierLv)) return;
      lp.claimed[track].push(tierLv);
      Object.entries(tier[track]).forEach(([k, v]) => addCappedResource(k, v));
    }
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 50, t('pass.tier_claimed_toast', { lv: tierLv }), '#fde047');
    updateHUD();
    this.renderPassPanel();
    saveGameProgress(false);
  },

  renderPassPanel() {
    const box = document.getElementById('passPanelBody');
    if (!box) return;
    ['quests', 'track'].forEach(tab => {
      const el = document.getElementById(`passTab-${tab}`);
      if (el) el.classList.toggle('active', this.activePassTab === tab);
    });

    const lp = this.ensureLocalPassState();
    const xp = this.connected ? (this.profile?.passXp || 0) : lp.xp;
    const isPrem = this.connected
      ? ((this.profile?.passPremiumUntil || 0) > Date.now())
      : Boolean(state.starsPurchases?.valley_season_pass);
    const quests = this.connected ? (this.profile?.dailyQuests || {}) : lp.quests;
    const claimed = this.connected ? (this.profile?.passClaimed || { free: [], premium: [] }) : lp.claimed;
    const curLv = this.passTiers.reduce((acc, ti) => (xp >= ti.xpReq ? ti.lv : acc), 0);
    const maxXp = this.passTiers[this.passTiers.length - 1]?.xpReq || 850;
    const xpPct = Math.min(100, Math.round((xp / maxXp) * 100));

    const headerHtml = `
      <div class="pass-header-card">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <div style="font-size:13px; font-weight:900; color:#6ee7b7;">${t('pass.xp_lbl', { xp, lv: curLv })}</div>
          ${isPrem
            ? `<span class="unlock-badge" style="border-color:#fde047; color:#fde047;">${t('pass.prem_active')}</span>`
            : `<button class="dlg-btn gold" onclick="OnlineClient.purchaseStarsItem('valley_season_pass')">${t('pass.unlock_prem_btn')}</button>`}
        </div>
        <div class="base-progress-track" style="margin-top:7px;"><div class="base-progress-fill" style="width:${xpPct}%"></div></div>
        ${!isPrem ? `<div style="font-size:10px; color:#cbd5e1; margin-top:4px;">${t('pass.prem_locked')}</div>` : ''}
      </div>
    `;

    if (this.activePassTab === 'quests') {
      box.innerHTML = headerHtml + this.dailyQuestDefs.map(q => {
        const st = quests[q.id] || { progress: 0, claimed: false };
        const ready = !st.claimed && (st.progress || 0) >= q.target;
        const rewStr = Object.entries(q.reward).map(([k, v]) => `+${v} ${getResName(k)}`).join(' · ');
        return `
          <div class="pass-quest-row ${ready || st.claimed ? 'done' : ''}">
            <div style="min-width:0; flex:1;">
              <div style="font-size:12px; font-weight:800; color:#fef3c7;">${t(`pass.q.${q.id}`)}</div>
              <div style="font-size:10px; color:#cbd5e1;">
                <span class="ltr-num">${Math.min(q.target, st.progress || 0)}/${q.target}</span> · <span class="ltr-num">+${q.xp} XP</span> · ${rewStr}
              </div>
            </div>
            ${st.claimed
              ? `<span style="font-size:10.5px; color:#6ee7b7; font-weight:800;">${t('pass.claimed_lbl')}</span>`
              : (ready
                ? `<button class="transfer-btn" onclick="OnlineClient.claimDailyQuest('${q.id}')">${t('pass.claim_btn')}</button>`
                : `<span class="ltr-num" style="font-size:10.5px; color:#94a3b8;">${Math.min(q.target, st.progress || 0)}/${q.target}</span>`)}
          </div>
        `;
      }).join('');
      return;
    }

    const fmtRew = obj => Object.entries(obj).map(([k, v]) => `<span class="ltr-num">+${v}</span> ${getResName(k)}`).join(', ');
    box.innerHTML = headerHtml + `<div class="pass-tier-grid">` + this.passTiers.map(ti => {
      const unlocked = xp >= ti.xpReq;
      const freeDone = (claimed.free || []).includes(ti.lv);
      const premDone = (claimed.premium || []).includes(ti.lv);
      return `
        <div class="pass-tier-row">
          <div class="pass-tier-lv"><div class="ltr-num">Lv.${ti.lv}</div><div class="ltr-num" style="font-size:9px; color:#cbd5e1;">${ti.xpReq} XP</div></div>
          <div class="pass-tier-cell">
            <div><div style="font-size:9px; color:#94a3b8;">${t('pass.free_lbl')}</div><div>${fmtRew(ti.free)}</div></div>
            ${freeDone ? `<span style="color:#6ee7b7;">✅</span>`
              : (unlocked ? `<button class="transfer-btn" onclick="OnlineClient.claimPassTier(${ti.lv},'free')">${t('pass.claim_btn')}</button>` : `<span>${t('pass.locked_lbl')}</span>`)}
          </div>
          <div class="pass-tier-cell prem">
            <div><div style="font-size:9px; color:#fde047;">⭐ ${t('pass.prem_lbl')}</div><div>${fmtRew(ti.premium)}</div></div>
            ${premDone ? `<span style="color:#6ee7b7;">✅</span>`
              : (unlocked && isPrem ? `<button class="transfer-btn" style="background:#b45309;" onclick="OnlineClient.claimPassTier(${ti.lv},'premium')">${t('pass.claim_btn')}</button>` : `<span>${t('pass.locked_lbl')}</span>`)}
          </div>
        </div>
      `;
    }).join('') + `</div>`;
  },

  // =========================================================================
  // КЛАНЫ, ОНЛАЙН-СТАТУС, ПОДАРКИ КЛАНА, ЧАТ И ПОМОЩЬ СО СТРОЙКОЙ
  // =========================================================================
  async refreshMyClan(searchQuery = '') {
    if (!this.connected) return;
    const mine = await this.api('/api/clans/mine');
    if (mine?.ok) this.clanDetail = mine.data?.detail || null;
    if (!this.clanDetail) {
      const q = searchQuery ? `?q=${encodeURIComponent(searchQuery)}` : '';
      const listRes = await this.api(`/api/clans${q}`);
      if (listRes?.ok) this.openClans = listRes.data?.clans || [];
    }
    if (this.socket) this.socket.emit('clan:syncRoom');
    if (state?.activePanel === 'clan') this.renderOnlineClanPanel();
  },

  async createClan() {
    const name = (document.getElementById('onClanName')?.value || '').trim();
    const tag = (document.getElementById('onClanTag')?.value || 'VLY').trim().toUpperCase();
    const color = document.getElementById('onClanColor')?.value || '#f59e0b';
    const emblem = document.getElementById('onClanEmblem')?.value || '🛡️';
    const isOpen = document.getElementById('onClanOpen')?.checked !== false;
    if (name.length < 2) {
      addFloatingText(player.x, player.y - 44, t('msg.clan_need_name'), '#f87171');
      return;
    }
    const r = await this.api('/api/clans/create', 'POST', { name, tag, color, emblem, isOpen });
    if (!r?.ok) {
      addFloatingText(player.x, player.y - 44, r?.data?.error || 'Error', '#f87171');
      return;
    }
    this.clanDetail = r.data.detail;
    if (this.socket) this.socket.emit('clan:syncRoom');
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 48, t('msg.clan_created', { name }), '#fde047');
    this.renderOnlineClanPanel();
  },

  async joinClan(clanId) {
    const r = await this.api(`/api/clans/${clanId}/join`, 'POST', {});
    if (!r?.ok) {
      addFloatingText(player.x, player.y - 44, r?.data?.error || 'Error', '#f87171');
      return;
    }
    this.clanDetail = r.data.detail;
    if (this.socket) this.socket.emit('clan:syncRoom');
    SoundEngine.playJump();
    addFloatingText(player.x, player.y - 48, t('online.clan_joined_toast', { name: this.clanDetail.clan.name }), '#4ade80');
    this.renderOnlineClanPanel();
  },

  async leaveClan() {
    const r = await this.api('/api/clans/leave', 'POST', {});
    if (!r?.ok) return;
    this.clanDetail = null;
    if (this.socket) this.socket.emit('clan:syncRoom');
    SoundEngine.playClick();
    await this.refreshMyClan();
  },

  async setMemberRole(targetUserId, role) {
    const r = await this.api('/api/clans/role', 'POST', { targetUserId, role });
    if (r?.ok && r.data?.detail) {
      this.clanDetail = r.data.detail;
      SoundEngine.playClick();
      this.renderOnlineClanPanel();
    }
  },

  async claimClanGift(giftId) {
    const r = await this.api(`/api/clans/gift/${giftId}/claim`, 'POST', {});
    if (!r?.ok) {
      addFloatingText(player.x, player.y - 44, r?.data?.error || 'Error', '#fbbf24');
      return;
    }
    Object.entries(r.data.reward || {}).forEach(([k, v]) => addCappedResource(k, v));
    this.clanDetail = r.data.detail || this.clanDetail;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 50, t('online.clan_gift_toast'), '#fde047');
    updateHUD();
    this.renderOnlineClanPanel();
  },

  sendChatMessage() {
    const inp = document.getElementById('clanChatInput');
    if (!inp || !this.socket || !this.clanDetail) return;
    const text = inp.value.trim();
    if (!text) return;
    this.socket.emit('clan:chat:send', { text });
    inp.value = '';
  },

  async requestBuildHelp(buildingUid) {
    if (!this.connected) {
      addFloatingText(player.x, player.y - 44, t('online.need_server'), '#fbbf24');
      return;
    }
    if (!this.clanDetail?.clan) {
      addFloatingText(player.x, player.y - 44, t('online.need_clan_for_help'), '#fbbf24');
      return;
    }
    const b = scenes.world.buildings.find(x => x.uid === buildingUid);
    if (!b || !b.buildFinishAt || b.buildFinishAt <= Date.now()) return;
    await this.syncNow();
    const r = await this.api('/api/clans/help/request', 'POST', {
      buildingUid: b.uid,
      buildingName: getBuildingName(b),
      targetLevel: b.buildTargetLevel || (b.level || 1) + 1,
      finishAt: b.buildFinishAt
    });
    if (r?.ok) {
      this.clanDetail = r.data.detail || this.clanDetail;
      b.helpRequested = true;
      SoundEngine.playCraft();
      addFloatingText(player.x, player.y - 48, t('online.help_sent_toast'), '#4ade80');
      if (state.activePanel === 'base') renderBasePanel();
      if (state.scene === 'interior' && typeof renderInteriorUi === 'function') renderInteriorUi();
    }
  },

  async assistBuildHelp(helpId) {
    const r = await this.api(`/api/clans/help/${helpId}/assist`, 'POST', {});
    if (!r?.ok) {
      addFloatingText(player.x, player.y - 44, r?.data?.error || 'Error', '#f87171');
      return;
    }
    this.clanDetail = r.data.detail || this.clanDetail;
    state.gold = (state.gold || 0) + (r.data.reward?.gold || 15);
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 50, t('online.help_assisted_toast', { sec: r.data.reduceSec, pts: r.data.reward?.clanPoints || 15 }), '#4ade80');
    updateHUD();
    this.renderOnlineClanPanel();
  },

  renderOnlineClanPanel() {
    const box = document.getElementById('clanContentBox');
    if (!box) return;
    if (!this.connected) return false;

    if (!this.clanDetail) {
      const qVal = document.getElementById('clanSearchInp')?.value || '';
      box.innerHTML = `
        <div class="tribes-hint">${t('online.clan_intro')}</div>
        <div class="online-two-col">
          <div class="storage-col" style="gap:7px;">
            <div class="storage-col-head">🚩 ${t('online.clan_create_head')}</div>
            <input id="onClanName" class="clan-input" type="text" placeholder="${t('panel.clan.name_ph')}" maxlength="24">
            <div style="display:flex; gap:6px;">
              <input id="onClanTag" class="clan-input" type="text" placeholder="${t('online.clan_tag_ph')}" maxlength="5" style="width:92px; text-transform:uppercase;">
              <select id="onClanEmblem" class="clan-input" style="width:74px;">
                <option value="🛡️">🛡️</option><option value="⚔️">⚔️</option><option value="🐺">🐺</option><option value="🔥">🔥</option><option value="👑">👑</option>
              </select>
              <input id="onClanColor" type="color" value="#f59e0b" style="width:44px;height:34px;border:none;background:none;cursor:pointer;">
            </div>
            <label style="font-size:11px; display:flex; align-items:center; gap:6px;">
              <input id="onClanOpen" type="checkbox" checked> ${t('online.clan_is_open')}
            </label>
            <button class="dlg-btn gold" onclick="OnlineClient.createClan()">${t('online.clan_create_btn')}</button>
          </div>

          <div class="storage-col" style="gap:7px;">
            <div class="storage-col-head">🔍 ${t('online.clan_search_head')}</div>
            <div style="display:flex; gap:6px;">
              <input id="clanSearchInp" class="clan-input" type="text" value="${escapeHtml(qVal)}" placeholder="${t('online.clan_search_ph')}">
              <button class="tribe-btn blue" onclick="OnlineClient.refreshMyClan(document.getElementById('clanSearchInp')?.value || '')">${t('online.search_btn')}</button>
            </div>
            <div style="display:flex; flex-direction:column; gap:5px; max-height:220px; overflow-y:auto;">
              ${this.openClans.length === 0
                ? `<div style="font-size:11px; color:#a8a29e; padding:6px;">${t('online.clan_none_open')}</div>`
                : this.openClans.map(c => `
                  <div class="lb-row" style="border-inline-start:3px solid ${c.color};">
                    <div>
                      <b>${escapeHtml(c.emblem || '🛡️')} [${escapeHtml(c.tag)}] ${escapeHtml(c.name)}</b>
                      <div style="font-size:9.5px; color:#cbd5e1;"><span class="ltr-num">👥 ${c.member_count}/30 · ⭐ ${c.war_stars} · 🏅 ${c.clan_points}</span></div>
                    </div>
                    <button class="transfer-btn" onclick="OnlineClient.joinClan(${c.id})">${t('online.clan_join_btn')}</button>
                  </div>
                `).join('')}
            </div>
          </div>
        </div>
      `;
      return true;
    }

    const { clan, members = [], messages = [], helps = [], gifts = [] } = this.clanDetail;
    const myId = this.auth?.userId;
    const myMember = members.find(m => m.user_id === myId);
    const isLeader = myMember?.clan_role === 'leader';
    const roleLabel = r => r === 'leader' ? `👑 ${t('online.role_leader')}` : (r === 'officer' ? `⭐ ${t('online.role_officer')}` : t('online.role_member'));

    const activeGifts = gifts.filter(g => (g.claimers || []).length < g.max_claims);
    const giftsHtml = activeGifts.length > 0 ? `
      <div class="storage-col" style="margin-bottom:8px; border-color:rgba(251,191,36,0.55);">
        <div class="storage-col-head" style="color:#fde047;">🎁 ${t('online.clan_gifts_head', { n: activeGifts.length })}</div>
        ${activeGifts.map(g => {
          const got = (g.claimers || []).includes(myId);
          return `
            <div class="clan-gift-card">
              <span>${t('online.clan_gift_from', { name: escapeHtml(g.sender_name), got: (g.claimers || []).length, max: g.max_claims })}</span>
              ${got
                ? `<span style="color:#6ee7b7; font-weight:800;">✅ ${t('online.clan_gift_claimed')}</span>`
                : `<button class="transfer-btn" style="background:#b45309;" onclick="OnlineClient.claimClanGift(${g.id})">${t('online.clan_gift_claim')}</button>`}
            </div>
          `;
        }).join('')}
      </div>
    ` : '';

    box.innerHTML = `
      <div class="referral-card" style="border-color:${clan.color}; margin-bottom:8px;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:9px;">
            <div class="clan-emblem-badge" style="background:${clan.color};">${escapeHtml(clan.emblem || '🛡️')}</div>
            <div>
              <div style="font-size:14px; font-weight:900; color:#fff;">[${escapeHtml(clan.tag)}] ${escapeHtml(clan.name)}</div>
              <div style="font-size:10.5px; color:#cbd5e1;">
                <span class="ltr-num">👥 ${members.length}/30</span> · ⭐ ${t('online.war_stars_short', { n: clan.war_stars })} · 🐉 ${t('online.boss_dmg_short', { n: clan.boss_damage })} · <span class="ltr-num">🏅 ${clan.clan_points}</span>
              </div>
            </div>
          </div>
          <div style="display:flex; gap:6px;">
            <button class="tribe-btn blue" onclick="OnlineClient.refreshMyClan()">🔄</button>
            <button class="tribe-btn red" onclick="OnlineClient.leaveClan()">${t('online.clan_leave_btn')}</button>
          </div>
        </div>
      </div>

      ${giftsHtml}

      <div class="storage-col" style="margin-bottom:8px; border-color:rgba(74,222,128,0.45);">
        <div class="storage-col-head" style="color:#6ee7b7;">🤝 ${t('online.help_section_head', { n: helps.length })}</div>
        ${helps.length === 0
          ? `<div style="font-size:10.5px; color:#a8a29e;">${t('online.help_empty')}</div>`
          : helps.map(h => {
            const remSec = Math.max(0, Math.ceil((h.finish_at - Date.now()) / 1000));
            const already = h.requester_id === myId || (h.helpers || []).includes(myId);
            return `
              <div class="lb-row">
                <div>
                  <b>${escapeHtml(h.requester_name)}</b> — ${escapeHtml(h.building_name)} (${t('panel.base.lv_badge', { lv: h.target_level })})
                  <div style="font-size:9.5px; color:#93c5fd;"><span class="ltr-num">⏱️ ${formatDuration(remSec)} · 🤝 ${h.helps_count}/${h.max_helps}</span></div>
                </div>
                ${already
                  ? `<span style="font-size:10px; color:#94a3b8;">${h.requester_id === myId ? t('online.help_yours') : t('online.help_done')}</span>`
                  : `<button class="transfer-btn" onclick="OnlineClient.assistBuildHelp(${h.id})">🤝 ${t('online.help_assist_btn')}</button>`}
              </div>
            `;
          }).join('')}
      </div>

      <div class="online-two-col">
        <div class="storage-col">
          <div class="storage-col-head" style="color:#93c5fd;">💬 ${t('online.chat_head')}</div>
          <div class="clan-chat-log" id="clanChatLog">
            ${messages.length === 0
              ? `<div style="font-size:10.5px; color:#a8a29e; text-align:center; padding:12px;">${t('online.chat_empty')}</div>`
              : messages.map(m => `
                <div class="chat-msg ${m.user_id === myId ? 'mine' : ''}">
                  <div class="chat-msg-head">
                    <span class="chat-author">${escapeHtml(m.user_name)}${m.is_guardian ? `<span class="guardian-crown-badge">${texIcon('guardian_crown_badge', 12)} 👑</span>` : ''}${m.is_vip ? `<span class="vip-badge">${t('online.vip_badge')}</span>` : ''}</span>
                    <span class="chat-role">${roleLabel(m.role)}</span>
                  </div>
                  <div class="chat-msg-text">${escapeHtml(m.text)}</div>
                </div>
              `).join('')}
          </div>
          <div style="display:flex; gap:6px; margin-top:6px;">
            <input id="clanChatInput" class="clan-input" type="text" maxlength="240" placeholder="${t('online.chat_ph')}" onkeydown="if(event.key==='Enter') OnlineClient.sendChatMessage()">
            <button class="dlg-btn green" style="padding:6px 12px;" onclick="OnlineClient.sendChatMessage()">➤</button>
          </div>
        </div>

        <div class="storage-col">
          <div class="storage-col-head" style="color:#fde68a;">👥 ${t('panel.clan.members', { n: members.length })}</div>
          <div style="display:flex; flex-direction:column; gap:5px; max-height:240px; overflow-y:auto;">
            ${members.map(m => `
              <div class="lb-row ${m.user_id === myId ? 'me' : ''}">
                <div>
                  <div>
                    <span class="member-status-dot ${m.is_online ? 'on' : 'off'}"></span>
                    <b>${escapeHtml(m.name)}</b>${m.is_guardian ? `<span class="guardian-crown-badge">${texIcon('guardian_crown_badge', 12)} 👑</span>` : ''}${m.is_vip ? `<span class="vip-badge">${t('online.vip_badge')}</span>` : ''}
                    <small style="color:#fde68a;">${roleLabel(m.clan_role)}</small>
                  </div>
                  <div style="font-size:9.5px; color:#cbd5e1;">
                    ${this.formatLastSeen(m.last_seen, m.is_online)} · <span class="ltr-num">🔥 Lv.${m.furnace_lv} · 🏅 ${m.clan_points} · ⭐ ${m.war_stars}</span>
                  </div>
                </div>
                ${isLeader && m.user_id !== myId ? `
                  <div style="display:flex; gap:3px;">
                    ${m.clan_role === 'member'
                      ? `<button class="tribe-btn blue" style="padding:2px 6px;font-size:9.5px;" onclick="OnlineClient.setMemberRole('${m.user_id}','officer')">⬆️</button>`
                      : `<button class="tribe-btn" style="padding:2px 6px;font-size:9.5px;" onclick="OnlineClient.setMemberRole('${m.user_id}','member')">⬇️</button>`}
                  </div>
                ` : ''}
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    const log = document.getElementById('clanChatLog');
    if (log) log.scrollTop = log.scrollHeight;
    return true;
  },

  // =========================================================================
  // ОБЩИЙ МИРОВОЙ БОСС В РЕАЛЬНОМ ВРЕМЕНИ
  // =========================================================================
  async refreshBoss() {
    if (!this.connected) return;
    const r = await this.api('/api/boss');
    if (r?.ok && r.data?.boss) {
      this.boss = r.data.boss;
      if (state?.activePanel === 'boss') this.renderWorldBossPanel();
    }
  },

  async attackWorldBoss() {
    if (!this.connected) {
      addFloatingText(player.x, player.y - 44, t('online.need_server'), '#fbbf24');
      return;
    }
    await this.syncNow();
    const r = await this.api('/api/boss/attack', 'POST', {});
    if (!r?.ok) {
      addFloatingText(player.x, player.y - 44, r?.data?.error || 'Cooldown', '#fbbf24');
      if (r?.data?.boss) { this.boss = r.data.boss; this.renderWorldBossPanel(); }
      return;
    }
    this.boss = r.data.boss;
    SoundEngine.playHitAnimal();
    const bossHitMsg = t('v18.boss_hit_msg', { dmg: r.data.dealt });
    addFloatingText(player.x, player.y - 58, bossHitMsg, r.data.isCrit ? '#fde047' : '#fb923c');
    if (typeof showGameToast === 'function') showGameToast(bossHitMsg, r.data.isCrit ? 'gold' : 'warn', '🐉');
    if (r.data.defeated) {
      addFloatingText(player.x, player.y - 78, t('online.boss_defeated_toast'), '#4ade80');
      this.claimPendingRewards();
    }
    this.renderWorldBossPanel();
  },

  async respawnWorldBossDev() {
    const r = await this.api('/api/boss/respawn', 'POST', {});
    if (r?.ok && r.data?.boss) {
      this.boss = r.data.boss;
      this.renderWorldBossPanel();
    }
  },

  renderWorldBossPanel() {
    const box = document.getElementById('bossPanelBody');
    if (!box) return;
    if (!this.connected || !this.boss) {
      box.innerHTML = `<div class="tribes-hint">${t('online.offline_boss_hint')}</div>`;
      return;
    }
    const b = this.boss;
    const hpPct = Math.max(0, Math.min(100, (b.hp / Math.max(1, b.maxHp)) * 100));
    const cdSec = Math.max(0, Math.ceil(((b.cooldownUntil || 0) - Date.now()) / 1000));
    const respawnSec = Math.max(0, Math.ceil(((b.nextSpawnAt || 0) - Date.now()) / 1000));
    const isAlive = b.status === 'active' && b.hp > 0;
    const lastHitHtml = b.lastHit
      ? `<div class="boss-hit-ticker">💥 <b>${escapeHtml(b.lastHit.userName)}</b>: <span class="ltr-num">-${Number(b.lastHit.damage).toLocaleString()} HP</span> ${b.lastHit.isCrit ? '🔥 CRIT!' : ''}</div>`
      : '';

    box.innerHTML = `
      <div class="boss-arena-card">
        <div class="boss-sprite-wrap">
          <img src="assets/world_boss_leviathan.png" alt="World Boss" class="boss-sprite-img ${isAlive ? '' : 'defeated'}">
        </div>
        <div style="flex:1; min-width:0;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
            <div style="font-size:15px; font-weight:900; color:#fde047;">🐉 ${t('online.boss_name')} <span class="ltr-num">#${b.cycleNum}</span></div>
            <span class="status-pill-mini ${isAlive ? 'live' : 'cd'}">${isAlive ? t('online.boss_live') : t('online.boss_cooldown', { time: formatDuration(respawnSec) })}</span>
          </div>
          <div style="font-size:10.5px; color:#cbd5e1; margin:4px 0 6px;">${t('online.boss_desc')}</div>

          <div class="boss-hp-bar-wrap">
            <div class="boss-hp-bar-fill" style="width:${hpPct.toFixed(1)}%"></div>
            <span class="boss-hp-bar-text">❤️ ${Number(b.hp).toLocaleString()} / ${Number(b.maxHp).toLocaleString()} (${hpPct.toFixed(1)}%)</span>
          </div>

          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-top:8px;">
            <button class="dlg-btn red" id="btnAttackWorldBoss" ${(!isAlive || cdSec > 0) ? 'disabled' : ''} onclick="OnlineClient.attackWorldBoss()">
              ${!isAlive ? `⏳ ${formatDuration(respawnSec)}` : (cdSec > 0 ? `⏳ ${t('online.boss_cd_btn', { sec: cdSec })}` : `⚔️ ${t('online.boss_attack_btn')}`)}
            </button>
            <span class="cost-chip">🎯 ${t('online.boss_my_dmg', { dmg: Number(b.myDamage || 0).toLocaleString() })}</span>
            ${this.isDev && !isAlive ? `<button class="tribe-btn blue" onclick="OnlineClient.respawnWorldBossDev()">🔄 Dev Respawn</button>` : ''}
          </div>
          ${lastHitHtml}
        </div>
      </div>

      <div class="online-two-col" style="margin-top:8px;">
        <div class="storage-col">
          <div class="storage-col-head" style="color:#fde68a;">🏆 ${t('online.boss_lb_players')}</div>
          ${(b.topPlayers || []).length === 0
            ? `<div style="font-size:11px; color:#a8a29e;">${t('online.boss_lb_empty')}</div>`
            : b.topPlayers.map((p, idx) => `
              <div class="lb-row ${p.user_id === this.auth?.userId ? 'me' : ''}">
                <span>#${idx + 1} ${p.clan_tag ? `[${escapeHtml(p.clan_tag)}] ` : ''}<b>${escapeHtml(p.user_name)}</b>${p.is_vip ? `<span class="vip-badge">${t('online.vip_badge')}</span>` : ''}</span>
                <span class="ltr-num" style="color:#fb923c; font-weight:900;">⚔️ ${Number(p.damage).toLocaleString()}</span>
              </div>
            `).join('')}
        </div>

        <div class="storage-col">
          <div class="storage-col-head" style="color:#93c5fd;">🚩 ${t('online.boss_lb_clans')}</div>
          ${(b.topClans || []).length === 0
            ? `<div style="font-size:11px; color:#a8a29e;">${t('online.boss_lb_empty')}</div>`
            : b.topClans.map((c, idx) => `
              <div class="lb-row" style="border-inline-start:3px solid ${c.color || '#f59e0b'};">
                <span>#${idx + 1} [${escapeHtml(c.tag)}] <b>${escapeHtml(c.name)}</b></span>
                <span class="ltr-num" style="color:#fde047; font-weight:900;">💥 ${Number(c.damage).toLocaleString()}</span>
              </div>
            `).join('')}
        </div>
      </div>
    `;
  },

  // =========================================================================
  // КЛАНОВЫЕ ВОЙНЫ И АСИНХРОННЫЕ PVP-РЕЙДЫ НА БАЗЫ
  // =========================================================================
  switchPvpTab(tab) {
    this.activePvpTab = tab;
    if (typeof SoundEngine !== 'undefined') SoundEngine.playClick();
    this.renderPvpWarsPanel();
  },

  async refreshPvpData() {
    if (!this.connected) return;
    await this.syncNow();
    const [tRes, lbRes] = await Promise.all([
      this.api('/api/pvp/targets'),
      this.api('/api/pvp/leaderboard')
    ]);
    if (tRes?.ok) this.pvpTargets = tRes.data?.targets || [];
    if (lbRes?.ok) this.pvpLeaderboard = lbRes.data || null;
    if (state?.activePanel === 'pvp') this.renderPvpWarsPanel();
  },

  async attackPvpBase(targetUserId) {
    if (!this.connected) return;
    await this.syncNow();
    const r = await this.api('/api/pvp/attack', 'POST', { targetUserId });
    if (!r?.ok) {
      addFloatingText(player.x, player.y - 44, r?.data?.error || 'Error', '#f87171');
      return;
    }
    const rep = r.data;
    this.lastPvpReport = rep;
    if (rep.won && rep.loot) {
      Object.entries(rep.loot).forEach(([k, v]) => {
        if (typeof addCappedResource === 'function') addCappedResource(k, v);
        else state[k] = (state[k] || 0) + v;
      });
      state.xp = (state.xp || 0) + (rep.stars || 1) * 40;
      if (typeof syncPlayerLevel === 'function') syncPlayerLevel();
      SoundEngine.playCraft();
      addFloatingText(player.x, player.y - 54, t('online.pvp_win_toast', { name: rep.defenderName, stars: rep.stars }), '#4ade80');
    } else {
      SoundEngine.playAlert();
      addFloatingText(player.x, player.y - 54, t('online.pvp_lose_toast', { name: rep.defenderName }), '#f87171');
    }
    if (typeof updateHUD === 'function') updateHUD();
    if (typeof saveGameProgress === 'function') saveGameProgress(false);
    await this.refreshPvpData();
  },

  renderPvpWarsPanel() {
    const box = document.getElementById('pvpPanelBody');
    if (!box) return;
    ['targets', 'leaderboard', 'history'].forEach(tab => {
      const el = document.getElementById(`pvpTab-${tab}`);
      if (el) el.classList.toggle('active', this.activePvpTab === tab);
    });
    if (!this.connected) {
      box.innerHTML = `<div class="tribes-hint">${t('online.offline_pvp_hint')}</div>`;
      return;
    }

    const myShieldSec = Math.max(0, Math.ceil(((this.profile?.shieldUntil || 0) - Date.now()) / 1000));
    const myShieldBanner = myShieldSec > 0
      ? `<div class="tribes-hint" style="border-color:#38bdf8; color:#bae6fd;">🛡️ ${t('online.my_shield_active', { time: formatDuration(myShieldSec) })}</div>`
      : '';

    const rep = this.lastPvpReport;
    const reportHtml = rep ? `
      <div class="pvp-report-card ${rep.won ? 'win' : 'lose'}">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <b style="font-size:13px;">${rep.won ? '🏆' : '💥'} ${t(rep.won ? 'online.pvp_report_win' : 'online.pvp_report_lose', { name: rep.defenderName })}</b>
          <span style="font-size:14px;">${'⭐'.repeat(rep.stars || 0)}${'☆'.repeat(3 - (rep.stars || 0))}</span>
        </div>
        <div style="font-size:10.5px; color:#e7e5e4; margin:4px 0;">
          ⚔️ ${t('online.pvp_powers', { atk: rep.summary?.attackerPower || 0, def: rep.summary?.defenderPower || 0, traps: (rep.summary?.trapsTriggered || []).length })}
        </div>
        ${rep.won && rep.loot ? `<div class="ic-costs">${Object.entries(rep.loot).map(([k, v]) => `<span class="cost-chip"><span class="ltr-num">+${v}</span> ${getResName(k)}</span>`).join('')}</div>` : ''}
        <div style="font-size:10px; color:#93c5fd; margin-top:4px;">🛡️ ${t('online.pvp_shield_activated')}</div>
      </div>
    ` : '';

    if (this.activePvpTab === 'targets') {
      box.innerHTML = `
        ${myShieldBanner}
        ${reportHtml}
        <div class="tribes-hint">${t('online.pvp_hint')}</div>
        <div class="catalog-grid">
          ${this.pvpTargets.map(tgItem => {
            const shSec = Math.max(0, Math.ceil(((tgItem.shieldUntil || 0) - Date.now()) / 1000));
            return `
              <div class="item-card" style="flex-direction:column; align-items:stretch; cursor:default;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                  <div class="ic-title">${tgItem.clanTag ? `<span style="color:${tgItem.clanColor}">[${escapeHtml(tgItem.clanTag)}]</span> ` : ''}${escapeHtml(tgItem.name)}${tgItem.isVip ? `<span class="vip-badge">${t('online.vip_badge')}</span>` : ''}</div>
                  <span class="unlock-badge ltr-num">🔥 Lv.${tgItem.furnaceLv}</span>
                </div>
                <div class="ic-meta">🛡️ ${t('online.pvp_def_meta', { power: tgItem.defensePower, army: tgItem.armyCount, traps: tgItem.trapCount })}</div>
                <div class="ic-costs">
                  <span class="cost-chip ltr-num">💰 ~${tgItem.estLoot?.gold || 0}</span>
                  <span class="cost-chip ltr-num">🪨 ~${tgItem.estLoot?.coal || 0}</span>
                  <span class="cost-chip ltr-num">⚙️ ~${tgItem.estLoot?.steel || 0}</span>
                </div>
                <div style="margin-top:6px;">
                  ${shSec > 0
                    ? `<span class="unlock-badge" style="background:rgba(14,165,233,0.28); border-color:#38bdf8; color:#bae6fd;">🛡️ ${t('online.pvp_shielded', { time: formatDuration(shSec) })}</span>`
                    : `<div style="display:flex; gap:6px; flex-wrap:wrap;">
                        <button class="dlg-btn red" style="flex:1;" onclick="CoCBaseRaid.startRealRaid('${escapeHtml(tgItem.userId)}')">⚔️ ${t('v18.coc_real_raid_btn')}</button>
                        <button class="tribe-btn" onclick="OnlineClient.attackPvpBase('${escapeHtml(tgItem.userId)}')" title="${t('online.pvp_attack_btn')}">⚡</button>
                      </div>`}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
      return;
    }

    if (this.activePvpTab === 'leaderboard') {
      const lb = this.pvpLeaderboard || { clans: [], players: [] };
      box.innerHTML = `
        <div class="online-two-col">
          <div class="storage-col">
            <div class="storage-col-head" style="color:#fde047;">🚩 ${t('online.pvp_lb_clans')}</div>
            ${lb.clans.length === 0
              ? `<div style="font-size:11px; color:#a8a29e;">${t('online.boss_lb_empty')}</div>`
              : lb.clans.map((c, i) => `
                <div class="lb-row" style="border-inline-start:3px solid ${c.color};">
                  <span>#${i + 1} ${escapeHtml(c.emblem || '🛡️')} [${escapeHtml(c.tag)}] <b>${escapeHtml(c.name)}</b></span>
                  <span class="ltr-num" style="color:#fde047; font-weight:900;">⭐ ${c.war_stars}</span>
                </div>
              `).join('')}
          </div>
          <div class="storage-col">
            <div class="storage-col-head" style="color:#93c5fd;">👑 ${t('online.pvp_lb_players')}</div>
            ${lb.players.length === 0
              ? `<div style="font-size:11px; color:#a8a29e;">${t('online.boss_lb_empty')}</div>`
              : lb.players.map((p, i) => `
                <div class="lb-row ${p.user_id === this.auth?.userId ? 'me' : ''}">
                  <span>#${i + 1} ${p.clan_tag ? `[${escapeHtml(p.clan_tag)}] ` : ''}<b>${escapeHtml(p.name)}</b>${p.is_guardian ? `<span class="guardian-crown-badge">${texIcon('guardian_crown_badge', 12)} 👑</span>` : ''}${p.is_vip ? `<span class="vip-badge">${t('online.vip_badge')}</span>` : ''} <span class="ltr-num">(🔥${p.furnace_star > 0 ? `10★${p.furnace_star}` : p.furnace_lv})</span></span>
                  <div style="display:flex; align-items:center; gap:6px;">
                    ${p.user_id !== this.auth?.userId ? `<button class="tribe-btn" style="padding:2px 6px; font-size:10px;" onclick="LivingWorld.visitPlayerBase('${escapeHtml(p.user_id)}','${escapeHtml(p.name)}')">🏡</button>` : ''}
                    <span class="ltr-num" style="color:#fde047; font-weight:900;">⭐ ${p.war_stars}</span>
                  </div>
                </div>
              `).join('')}
          </div>
        </div>
      `;
      return;
    }

    const hist = this.pvpLeaderboard?.recentBattles || [];
    box.innerHTML = `
      <div class="storage-col">
        <div class="storage-col-head" style="color:#fca5a5;">📜 ${t('online.pvp_history_head')}</div>
        ${hist.length === 0
          ? `<div style="font-size:11px; color:#a8a29e;">${t('online.boss_lb_empty')}</div>`
          : hist.map(b => `
            <div class="lb-row">
              <span><b>${escapeHtml(b.attacker_name)}</b> ⚔️ <b>${escapeHtml(b.defender_name)}</b></span>
              <span>${'⭐'.repeat(b.stars || 0)}${'☆'.repeat(3 - (b.stars || 0))}</span>
            </div>
          `).join('')}
      </div>
    `;
  },

  switchDevAccount(userId, displayName) {
    const url = new URL(window.location.href);
    url.searchParams.set('devUser', userId);
    url.searchParams.set('devName', displayName);
    window.location.href = url.toString();
  },

  renderDevAccountBox() {
    const menuPanel = document.getElementById('menuPanel');
    if (!menuPanel) return;
    let box = document.getElementById('devAccountBox');
    if (!this.isDev || !this.connected) {
      if (box) box.remove();
      return;
    }
    if (!box) {
      box = document.createElement('div');
      box.id = 'devAccountBox';
      box.className = 'lang-settings-box';
      box.style.borderColor = 'rgba(56, 189, 248, 0.45)';
      const grid = menuPanel.querySelector('.menu-grid');
      if (grid) menuPanel.insertBefore(box, grid);
      else menuPanel.appendChild(box);
    }
    box.innerHTML = `
      <div class="storage-col-head" style="color:#7dd3fc; margin-bottom:6px;">🧪 Dev Sandbox: ${escapeHtml(this.auth?.userId || '')} (${escapeHtml(state?.playerName || '')})</div>
      <div class="lang-pill-group">
        <button type="button" class="lang-pill" onclick="OnlineClient.switchDevAccount('alice','Alice')">👤 Alice</button>
        <button type="button" class="lang-pill" onclick="OnlineClient.switchDevAccount('bob','Bob')">👤 Bob</button>
        <button type="button" class="lang-pill" onclick="OnlineClient.switchDevAccount('charlie','Charlie')">👤 Charlie</button>
      </div>
    `;
  }
};

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

window.addEventListener('load', () => {
  setTimeout(() => OnlineClient.init(), 120);
});
