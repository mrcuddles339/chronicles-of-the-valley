// =========================================================================
// LIVING_WORLD.JS — ТОСТ-УВЕДОМЛЕНИЯ, ОЖИВЛЕНИЕ МИРА (ПТИЦЫ, СВЕТЛЯЧКИ, ДЫМ,
// ЧАСТИЦЫ, ТРЯСКА КАМЕРЫ), СЛУЧАЙНЫЕ МИНИ-СОБЫТИЯ, ЖИВАЯ ЛЕНТА СЕРВЕРА
// И АСИНХРОННЫЕ ВИЗИТЫ НА БАЗЫ ДРУГИХ ИГРОКОВ (V17)
// =========================================================================

// =========================================================================
// 1. СИСТЕМА ВСПЛЫВАЮЩИХ ТОСТ-УВЕДОМЛЕНИЙ (TOP-CENTER)
// =========================================================================
function showGameToast(text, kind = 'info', icon = '') {
  try {
    const box = document.getElementById('toastContainer');
    if (!box || !text) return;
    const item = document.createElement('div');
    item.className = `game-toast toast-${kind}`;
    const ico = icon || (kind === 'success' ? '✅' : kind === 'gold' ? '🪙' : kind === 'event' ? '✨' : kind === 'warn' ? '⚠️' : '📣');
    item.innerHTML = `<span class="gt-ico">${ico}</span><span class="gt-txt">${escapeHtml(String(text))}</span>`;
    box.appendChild(item);
    // Ограничиваем до 3 одновременных тостов
    while (box.children.length > 3) box.removeChild(box.firstChild);
    requestAnimationFrame(() => item.classList.add('show'));
    setTimeout(() => {
      item.classList.remove('show');
      setTimeout(() => item.remove(), 260);
    }, 3400);
  } catch (e) {}
}

// =========================================================================
// 2. ЖИВОЙ МИР: ПТИЦЫ, СВЕТЛЯЧКИ, ДЫМ, ЧАСТИЦЫ, ТРЯСКА, СОБЫТИЯ И ВИЗИТЫ
// =========================================================================
const LivingWorld = {
  birds: [],        // { x, y, vx, vy, flap, life, maxLife }
  fireflies: [],    // { x, y, phase, speed, driftX, driftY }
  smokePuffs: [],   // { x, y, vx, vy, scale, alpha, life, maxLife }
  particles: [],    // { kind, x, y, vx, vy, z, vz, size, life, maxLife, color }
  shakePower: 0,
  shakeUntil: 0,
  cameraZoom: 1,
  targetZoom: 1,

  // Случайные мини-события на карте (раз в 10-15 мин, длительность 5 мин)
  activeEvent: null, // { id, kind, tx, ty, x, y, expiresAt, claimed, hp, maxHp, guards: [] }
  nextEventAt: 0,
  _lastSmokeAt: 0,
  _lastDustAt: 0,

  // Живая лента событий сервера (Ticker)
  feedQueue: [],
  feedShownUntil: 0,

  // Режим асинхронного визита на базу другого игрока
  visitMode: null, // { targetUserId, targetName, publicId, level, furnaceLv, baseLikes, savedOwnWorld, acted: {} }

  init() {
    this.nextEventAt = Date.now() + (6 + Math.random() * 5) * 60 * 1000;
    this.initFireflies();
  },

  initFireflies() {
    this.fireflies = [];
    for (let i = 0; i < 28; i++) {
      this.fireflies.push({
        x: (185 + Math.random() * 60) * TILE_W,
        y: (125 + Math.random() * 55) * TILE_H,
        phase: Math.random() * Math.PI * 2,
        speed: 0.4 + Math.random() * 0.5,
        driftX: (Math.random() - 0.5) * 14,
        driftY: (Math.random() - 0.5) * 12
      });
    }
  },

  triggerScreenShake(power = 4, ms = 180) {
    if (typeof state !== 'undefined' && state.graphicsQuality === 'low') return;
    this.shakePower = Math.max(this.shakePower, power);
    this.shakeUntil = Math.max(this.shakeUntil, Date.now() + ms);
  },

  getCameraShakeOffset() {
    const now = Date.now();
    if (now >= this.shakeUntil || this.shakePower <= 0.1) {
      this.shakePower = 0;
      return { x: 0, y: 0 };
    }
    const rem = Math.min(1, (this.shakeUntil - now) / 180);
    const amp = this.shakePower * rem;
    return {
      x: (Math.random() - 0.5) * 2 * amp,
      y: (Math.random() - 0.5) * 2 * amp
    };
  },

  spawnTreeBirds(wx, wy, count = 2) {
    if (typeof state !== 'undefined' && state.graphicsQuality === 'low') return;
    const n = Math.min(3, Math.max(1, count));
    for (let i = 0; i < n; i++) {
      const dir = Math.random() < 0.5 ? -1 : 1;
      this.birds.push({
        x: wx + (Math.random() - 0.5) * 20,
        y: wy - 36 + (Math.random() - 0.5) * 16,
        vx: dir * (72 + Math.random() * 48),
        vy: -(52 + Math.random() * 34),
        flap: Math.random() * 6,
        life: 0,
        maxLife: 2.6 + Math.random() * 1.2
      });
    }
    if (this.birds.length > 24) this.birds.splice(0, this.birds.length - 24);
  },

  spawnActionParticles(kind, wx, wy, count = 6) {
    const low = typeof state !== 'undefined' && state.graphicsQuality === 'low';
    const n = low ? Math.min(3, count) : count;
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = kind === 'water' ? (24 + Math.random() * 38) : (32 + Math.random() * 62);
      this.particles.push({
        kind, // 'wood' | 'stone' | 'dust' | 'water'
        x: wx + (Math.random() - 0.5) * 14,
        y: wy + (Math.random() - 0.5) * 10,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd * 0.55 - (kind === 'dust' ? 8 : 22),
        size: kind === 'dust' ? (14 + Math.random() * 8) : (10 + Math.random() * 6),
        life: 0,
        maxLife: kind === 'dust' ? 0.55 : 0.65 + Math.random() * 0.25
      });
    }
    if (this.particles.length > 90) this.particles.splice(0, this.particles.length - 90);
  },

  // -------------------------------------------------------------------------
  // СЛУЧАЙНЫЕ МИНИ-СОБЫТИЯ (РАЗБИТАЯ ПОВОЗКА · МЕТЕОРИТ · БРОДЯЧИЙ ТОРГОВЕЦ)
  // -------------------------------------------------------------------------
  spawnRandomWorldEvent(forcedKind = null) {
    if (typeof scenes === 'undefined' || !scenes.world || !scenes.world.ground) return;
    const kinds = ['broken_wagon', 'meteorite', 'wandering_merchant'];
    const kind = forcedKind && kinds.includes(forcedKind) ? forcedKind : kinds[Math.floor(Math.random() * kinds.length)];

    // Выбираем проходимую точку в радиусе 18–45 тайлов от центра базы (212, 152)
    let bestTx = 228, bestTy = 160;
    for (let tries = 0; tries < 50; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 18 + Math.random() * 26;
      const tx = Math.round(212 + Math.cos(ang) * dist);
      const ty = Math.round(152 + Math.sin(ang) * dist);
      if (tx < 30 || tx >= scenes.world.cols - 30 || ty < 30 || ty >= scenes.world.rows - 30) continue;
      const g = scenes.world.ground[ty]?.[tx];
      if (g === 2 || g === 12 || g === 13) continue;
      const hasBld = (scenes.world.buildings || []).some(b => tx >= b.tx - 2 && tx <= b.tx + (b.w || 2) + 2 && ty >= b.ty - 2 && ty <= b.ty + (b.h || 2) + 2);
      if (hasBld) continue;
      bestTx = tx; bestTy = ty;
      break;
    }

    const wx = (bestTx + 0.5) * TILE_W;
    const wy = (bestTy + 0.5) * TILE_H;
    const now = Date.now();
    this.activeEvent = {
      id: `wev_${now}`,
      kind,
      tx: bestTx,
      ty: bestTy,
      x: wx,
      y: wy,
      expiresAt: now + 5 * 60 * 1000, // 5 минут
      claimed: false,
      hp: kind === 'meteorite' ? 4 : 1,
      maxHp: kind === 'meteorite' ? 4 : 1,
      boughtIds: {}
    };

    // Для «Разбитой повозки» ставим пару диких волков-стражей рядом
    if (kind === 'broken_wagon' && Array.isArray(scenes.world.animals)) {
      for (let i = 0; i < 2; i++) {
        scenes.world.animals.push({
          uid: `wagon_guard_${now}_${i}`,
          type: 'wild_boar',
          sprite: 'wild_boar',
          name: 'Лесной страж',
          x: wx + (i === 0 ? -44 : 44),
          y: wy + 20,
          hp: 28,
          maxHp: 28,
          hostile: true,
          aggro: true,
          speed: 1.55,
          dmg: 5,
          homeX: wx,
          homeY: wy
        });
      }
    }

    this.nextEventAt = now + (10 + Math.random() * 5) * 60 * 1000;
    const toastKey = kind === 'broken_wagon' ? 'event.spawn.broken_wagon'
      : (kind === 'meteorite' ? 'event.spawn.meteorite' : 'event.spawn.wandering_merchant');
    showGameToast(t(toastKey), 'event', kind === 'meteorite' ? '☄️' : kind === 'broken_wagon' ? '🛞' : '⛺');
  },

  interactActiveEvent() {
    const ev = this.activeEvent;
    if (!ev || ev.claimed || state.scene !== 'world') return false;
    const dist = Math.hypot(player.x - ev.x, player.y - ev.y);
    if (dist > 115) return false;

    if (ev.kind === 'broken_wagon') {
      ev.claimed = true;
      const gold = 80 + Math.floor(Math.random() * 70);
      const iron = 8 + Math.floor(Math.random() * 8);
      const coal = 12 + Math.floor(Math.random() * 10);
      state.gold = (state.gold || 0) + gold;
      addCappedResource('iron', iron);
      addCappedResource('coal', coal);
      state.item_repair_kit = (state.item_repair_kit || 0) + 1;
      SoundEngine.playCraft();
      this.spawnActionParticles('wood', ev.x, ev.y, 10);
      addFloatingText(ev.x, ev.y - 42, `+${gold} 🪙 +${iron} ⚙️ +1 🔧`, '#fde047');
      showGameToast(t('event.claimed.wagon', { gold }), 'gold', '🎁');
      this.activeEvent = null;
      updateHUD();
      saveGameProgress(false);
      return true;
    }

    if (ev.kind === 'meteorite') {
      ev.hp = Math.max(0, (ev.hp || 1) - 1);
      this.triggerScreenShake(5, 160);
      this.spawnActionParticles('stone', ev.x, ev.y, 9);
      SoundEngine.playMine();
      if (ev.hp > 0) {
        addFloatingText(ev.x, ev.y - 36, `☄️ ${ev.hp}/${ev.maxHp}`, '#7dd3fc');
        return true;
      }
      ev.claimed = true;
      const cry = 2 + Math.floor(Math.random() * 3);
      const mithril = 3 + Math.floor(Math.random() * 4);
      const coal = 18;
      state.energy_crystals = (state.energy_crystals || 0) + cry;
      addCappedResource('mithril', mithril);
      addCappedResource('coal', coal);
      addFloatingText(ev.x, ev.y - 44, `+${cry} 💎 +${mithril} 💠 +${coal} 🪨`, '#67e8f9');
      showGameToast(t('event.claimed.meteorite', { cry, mithril }), 'event', '☄️');
      this.activeEvent = null;
      updateHUD();
      saveGameProgress(false);
      return true;
    }

    if (ev.kind === 'wandering_merchant') {
      this.openWanderingMerchantDialog();
      return true;
    }
    return false;
  },

  openWanderingMerchantDialog() {
    const ev = this.activeEvent;
    if (!ev || ev.kind !== 'wandering_merchant') return;
    const deals = [
      { id: 'wm_crystals', give: { energy_crystals: 3 }, costGold: 95, label: '3 💎 ' + getResName('energy_crystals') },
      { id: 'wm_elixir', give: { potion_healing_elixir: 2 }, costGold: 85, label: '2 🧪 ' + getResName('potion_healing_elixir') },
      { id: 'wm_frost', give: { res_frost_crystal: 4, mat_glass: 3 }, costGold: 75, label: '4 ❄️ + 3 🪟' },
      { id: 'wm_kit', give: { item_repair_kit: 2, ammo_fire_arrows: 10 }, costGold: 70, label: '2 🔧 + 10 🔥🏹' }
    ];
    const btns = deals.map(d => {
      const bought = Boolean(ev.boughtIds?.[d.id]);
      return {
        text: bought ? `✅ ${d.label}` : `🛒 ${d.label} (${d.costGold} 🪙)`,
        cls: bought ? '' : 'gold',
        action: () => {
          if (bought) return;
          if ((state.gold || 0) < d.costGold) {
            addFloatingText(player.x, player.y - 42, t('msg.need_gold', { cost: d.costGold }), '#f87171');
            return;
          }
          state.gold -= d.costGold;
          Object.entries(d.give).forEach(([k, v]) => { state[k] = (state[k] || 0) + v; });
          ev.boughtIds[d.id] = true;
          SoundEngine.playCraft();
          showGameToast(t('toast.purchased', { item: d.label }), 'success', '🛒');
          updateHUD();
          saveGameProgress(false);
          this.openWanderingMerchantDialog();
        }
      };
    });
    btns.push({ text: t('common.close'), cls: '', action: () => closeDialog() });
    if (typeof openDialog === 'function') {
      openDialog(`⛺ ${t('event.merchant_title')}`, t('event.merchant_desc'), btns);
    }
  },

  // -------------------------------------------------------------------------
  // ЖИВАЯ ЛЕНТА СОБЫТИЙ СЕРВЕРА (TICKER)
  // -------------------------------------------------------------------------
  pushServerFeed(entry) {
    if (!entry || !entry.text) return;
    this.feedQueue.push(entry);
    if (this.feedQueue.length > 8) this.feedQueue.shift();
    this.renderNextFeedTicker();
  },

  renderNextFeedTicker() {
    const el = document.getElementById('serverFeedTicker');
    if (!el) return;
    if (Date.now() < this.feedShownUntil || this.feedQueue.length === 0) return;
    const next = this.feedQueue.shift();
    el.innerHTML = `<span class="sft-ico">${escapeHtml(next.icon || '📣')}</span><span class="sft-txt">${escapeHtml(next.text)}</span>`;
    el.classList.add('show');
    this.feedShownUntil = Date.now() + 5200;
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => {
        this.feedShownUntil = 0;
        if (this.feedQueue.length > 0) this.renderNextFeedTicker();
      }, 320);
    }, 4800);
  },

  // -------------------------------------------------------------------------
  // АСИНХРОННЫЙ ВИЗИТ НА БАЗУ ДРУГОГО ИГРОКА (ОФЛАЙН-ВЗАИМОДЕЙСТВИЕ)
  // -------------------------------------------------------------------------
  async visitPlayerBase(targetUserId, fallbackName = '') {
    if (!targetUserId) return;
    if (typeof OnlineClient === 'undefined' || !OnlineClient.connected) {
      showGameToast(t('online.need_server'), 'warn');
      return;
    }
    if (targetUserId === OnlineClient.auth?.userId) {
      showGameToast(t('visit.own_base_hint'), 'info');
      return;
    }
    const r = await OnlineClient.api(`/api/visit/${encodeURIComponent(targetUserId)}`, 'GET');
    if (!r || !r.ok || !r.data?.target) {
      showGameToast(r?.data?.error || t('visit.err_load'), 'warn');
      return;
    }
    const target = r.data.target;
    if (!this.visitMode) {
      this.visitMode = {
        savedOwnWorld: {
          buildings: scenes.world.buildings.map(b => ({ ...b })),
          crops: (state.crops || []).map(c => ({ ...c })),
          scene: state.scene,
          px: player.x,
          py: player.y
        },
        acted: {}
      };
    }
    this.visitMode.targetUserId = target.userId;
    this.visitMode.targetName = target.name || fallbackName || 'Правитель';
    this.visitMode.publicId = target.publicId || '#10000';
    this.visitMode.level = target.level || 1;
    this.visitMode.furnaceLv = target.furnaceLv || 1;
    this.visitMode.baseLikes = target.baseLikes || 0;
    this.visitMode.acted = {};

    if (typeof togglePanel === 'function') togglePanel(null);
    state.scene = 'world';
    if (Array.isArray(target.buildings) && target.buildings.length > 0) {
      scenes.world.buildings = target.buildings.map(b => ({ ...b }));
    }
    player.x = 212 * TILE_W;
    player.y = 158 * TILE_H;
    if (typeof syncSceneBodyClasses === 'function') syncSceneBodyClasses();
    if (typeof invalidateTerrainChunks === 'function') invalidateTerrainChunks();
    if (typeof snapCameraToScene === 'function') snapCameraToScene();

    this.updateVisitBanner();
    showGameToast(t('visit.entered_toast', { name: this.visitMode.targetName }), 'event', '🏡');
  },

  async performVisitAction(action) {
    if (!this.visitMode) return;
    if (this.visitMode.acted[action]) {
      showGameToast(t('visit.already_done'), 'warn');
      return;
    }
    const r = await OnlineClient.api(`/api/visit/${encodeURIComponent(this.visitMode.targetUserId)}/action`, 'POST', { action });
    if (!r || !r.ok) {
      showGameToast(r?.data?.error || t('visit.already_done'), 'warn');
      return;
    }
    this.visitMode.acted[action] = true;
    if (typeof r.data?.baseLikes === 'number') this.visitMode.baseLikes = r.data.baseLikes;
    const rw = r.data?.visitorReward || { gold: 15, xp: 20 };
    state.gold = (state.gold || 0) + (rw.gold || 15);
    if (typeof gainXp === 'function') gainXp(rw.xp || 20);
    if (action === 'water') this.spawnActionParticles('water', player.x, player.y, 12);
    SoundEngine.playCraft();
    showGameToast(t(`visit.act_${action}_ok`, { gold: rw.gold || 15 }), 'success', action === 'like' ? '❤️' : action === 'gift' ? '🎁' : '💧');
    this.updateVisitBanner();
    if (typeof updateHUD === 'function') updateHUD();
  },

  exitVisitMode() {
    if (!this.visitMode || !this.visitMode.savedOwnWorld) return;
    const own = this.visitMode.savedOwnWorld;
    scenes.world.buildings = own.buildings;
    state.crops = own.crops;
    state.scene = own.scene || 'world';
    player.x = own.px;
    player.y = own.py;
    this.visitMode = null;
    this.updateVisitBanner();
    if (typeof syncSceneBodyClasses === 'function') syncSceneBodyClasses();
    if (typeof invalidateTerrainChunks === 'function') invalidateTerrainChunks();
    if (typeof snapCameraToScene === 'function') snapCameraToScene();
    if (typeof updateHUD === 'function') updateHUD();
    showGameToast(t('visit.returned_home'), 'info', '🏠');
  },

  updateVisitBanner() {
    const bar = document.getElementById('visitBanner');
    if (!bar) return;
    if (!this.visitMode) {
      bar.style.display = 'none';
      return;
    }
    const v = this.visitMode;
    bar.style.display = 'flex';
    bar.innerHTML = `
      <div class="vb-info">
        <b>🏡 ${escapeHtml(v.targetName)}</b>
        <span class="ltr-num">Lv.${v.level} · 🔥${v.furnaceLv} · ❤️${v.baseLikes}</span>
      </div>
      <div class="vb-actions">
        <button class="sap-btn ${v.acted.water ? '' : 'active'}" onclick="LivingWorld.performVisitAction('water')">💧 ${t('visit.btn_water')}</button>
        <button class="sap-btn ${v.acted.like ? '' : 'active'}" onclick="LivingWorld.performVisitAction('like')">❤️ ${t('visit.btn_like')}</button>
        <button class="sap-btn ${v.acted.gift ? '' : 'active'}" onclick="LivingWorld.performVisitAction('gift')">🎁 ${t('visit.btn_gift')}</button>
        <button class="sap-btn danger" onclick="LivingWorld.exitVisitMode()">🏠 ${t('visit.btn_home')}</button>
      </div>
    `;
  },

  // -------------------------------------------------------------------------
  // ОБНОВЛЕНИЕ И ОТРИСОВКА ЖИВОГО МИРА НА CANVAS
  // -------------------------------------------------------------------------
  update(dt) {
    const now = Date.now();
    // 1) Плавный зум камеры при езде верхом (отдаление на 10% для лучшего обзора)
    this.targetZoom = (typeof state !== 'undefined' && state.isMounted && state.scene === 'world') ? 0.90 : 1.0;
    this.cameraZoom += (this.targetZoom - this.cameraZoom) * Math.min(1, dt * 4.5);

    // 2) Пыль из-под копыт скакуна при движении
    if (typeof state !== 'undefined' && state.isMounted && state.scene === 'world' && typeof player !== 'undefined' && (Math.abs(player.vx || 0) > 0.2 || Math.abs(player.vy || 0) > 0.2)) {
      if (now - this._lastDustAt > 150) {
        this._lastDustAt = now;
        this.spawnActionParticles('dust', player.x, player.y + 8, 2);
      }
    }

    // 3) Дым из труб работающей Центральной Печи и домов
    if (typeof state !== 'undefined' && state.scene === 'world' && state.graphicsQuality !== 'low' && now - this._lastSmokeAt > 650) {
      this._lastSmokeAt = now;
      const blds = scenes?.world?.buildings || [];
      for (const b of blds) {
        if (b.isConstructing || b.isDamaged) continue;
        if (b.type === 'central_furnace' || b.type === 'forge' || b.type === 'characters_hut' || b.type === 'tavern') {
          if (b.type === 'central_furnace' && (state.furnaceFuelSec || 0) <= 0) continue;
          const bx = (b.tx + (b.w || 2) * 0.55) * TILE_W;
          const by = (b.ty + 0.1) * TILE_H;
          if (Math.hypot(bx - player.x, by - player.y) > 950) continue;
          this.smokePuffs.push({
            x: bx + (Math.random() - 0.5) * 10,
            y: by - 26,
            vx: 6 + Math.random() * 8,
            vy: -(18 + Math.random() * 10),
            scale: 0.45 + Math.random() * 0.25,
            life: 0,
            maxLife: 2.2 + Math.random() * 0.8
          });
        }
      }
      if (this.smokePuffs.length > 36) this.smokePuffs.splice(0, this.smokePuffs.length - 36);
    }

    // 4) Обновляем птиц
    for (let i = this.birds.length - 1; i >= 0; i--) {
      const b = this.birds[i];
      b.life += dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.flap += dt * 11;
      if (b.life >= b.maxLife) this.birds.splice(i, 1);
    }

    // 5) Обновляем дым
    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const s = this.smokePuffs[i];
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.scale += dt * 0.35;
      if (s.life >= s.maxLife) this.smokePuffs.splice(i, 1);
    }

    // 6) Обновляем частицы
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind !== 'dust') p.vy += 120 * dt;
      if (p.life >= p.maxLife) this.particles.splice(i, 1);
    }

    // 7) Таймер случайного события на карте (только в собственном мире)
    if (!this.visitMode && typeof state !== 'undefined' && state.scene === 'world' && !(typeof SocialCoop !== 'undefined' && SocialCoop.isGuest)) {
      if (this.activeEvent && now > this.activeEvent.expiresAt) {
        this.activeEvent = null;
      }
      if (!this.activeEvent && this.nextEventAt > 0 && now >= this.nextEventAt) {
        this.spawnRandomWorldEvent();
      }
    }
  },

  renderWorldEvent(ctx, camX, camY) {
    const ev = this.activeEvent;
    if (!ev || state.scene !== 'world') return;
    const sx = ev.x - camX;
    const sy = ev.y - camY;
    if (typeof player !== 'undefined' && Math.hypot(ev.x - player.x, ev.y - player.y) > 1250) return;

    const pulse = 0.85 + Math.sin(Date.now() / 320) * 0.15;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(sx, sy + 16, 42 * pulse, 18 * pulse, 0, 0, Math.PI * 2);
    ctx.fillStyle = ev.kind === 'meteorite' ? 'rgba(56,189,248,0.22)' : 'rgba(250,204,21,0.20)';
    ctx.fill();

    if (ev.kind === 'broken_wagon') {
      const spW = typeof getSprite === 'function' ? getSprite('event_broken_wagon') : null;
      const spC = typeof getSprite === 'function' ? getSprite('event_wagon_chest') : null;
      if (spW) ctx.drawImage(spW, sx - 46, sy - 46, 92, 76);
      if (spC) ctx.drawImage(spC, sx + 14, sy - 10, 34, 34);
    } else if (ev.kind === 'meteorite') {
      const spCr = typeof getSprite === 'function' ? getSprite('event_meteorite_crater') : null;
      const spOr = typeof getSprite === 'function' ? getSprite('event_meteorite_ore') : null;
      if (spCr) ctx.drawImage(spCr, sx - 48, sy - 30, 96, 68);
      if (spOr) ctx.drawImage(spOr, sx - 28, sy - 42, 56, 56);
    } else if (ev.kind === 'wandering_merchant') {
      const spT = typeof getSprite === 'function' ? getSprite('event_wandering_tent') : null;
      const spN = typeof getSprite === 'function' ? getSprite('npc_wandering_merchant') : null;
      if (spT) ctx.drawImage(spT, sx - 52, sy - 58, 104, 88);
      if (spN) ctx.drawImage(spN, sx + 16, sy - 22, 42, 52);
    }

    const remSec = Math.max(0, Math.ceil((ev.expiresAt - Date.now()) / 1000));
    const lbl = ev.kind === 'meteorite' ? `☄️ ${formatDuration(remSec)}`
      : (ev.kind === 'broken_wagon' ? `🛞 ${formatDuration(remSec)}` : `⛺ ${formatDuration(remSec)}`);
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(15,23,42,0.82)';
    ctx.fillRect(sx - 38, sy - 68, 76, 18);
    ctx.fillStyle = '#fde047';
    ctx.fillText(lbl, sx, sy - 55);
    ctx.restore();
  },

  renderOverlayEffects(ctx, camX, camY) {
    if (state.scene !== 'world') return;
    const now = Date.now();
    const isNight = typeof getDayPhaseInfo === 'function' ? (getDayPhaseInfo().phase === 'night') : false;

    // 1) Тёплый свет в окнах зданий ночью
    if (isNight && state.graphicsQuality !== 'low') {
      ctx.save();
      const blds = scenes?.world?.buildings || [];
      for (const b of blds) {
        if (b.isConstructing || b.isDamaged) continue;
        const bxW = (b.tx + (b.w || 2) * 0.5) * TILE_W;
        const byW = (b.ty + (b.h || 2) * 0.52) * TILE_H;
        if (typeof player !== 'undefined' && Math.hypot(bxW - player.x, byW - player.y) > 1050) continue;
        const sx = bxW - camX;
        const sy = byW - camY;
        const rad = b.type === 'central_furnace' ? 76 : 42;
        const grad = ctx.createRadialGradient(sx, sy, 4, sx, sy, rad);
        grad.addColorStop(0, 'rgba(255, 200, 90, 0.34)');
        grad.addColorStop(1, 'rgba(255, 160, 40, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 2) Дым из труб
    const spSmoke = typeof getSprite === 'function' ? getSprite('smoke_puff') : null;
    for (const s of this.smokePuffs) {
      const a = Math.max(0, 1 - s.life / s.maxLife) * 0.55;
      const sx = s.x - camX, sy = s.y - camY;
      ctx.save();
      ctx.globalAlpha = a;
      const sz = 28 * s.scale;
      if (spSmoke) ctx.drawImage(spSmoke, sx - sz / 2, sy - sz / 2, sz, sz);
      else {
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(sx, sy, sz * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 3) Ночные светлячки
    if (isNight && state.graphicsQuality !== 'low') {
      const spFf = typeof getSprite === 'function' ? getSprite('ambient_firefly') : null;
      const tSec = now / 1000;
      for (const f of this.fireflies) {
        const fwX = f.x + Math.sin(tSec * f.speed + f.phase) * 32;
        const fwY = f.y + Math.cos(tSec * f.speed * 0.8 + f.phase) * 24;
        if (typeof player !== 'undefined' && Math.hypot(fwX - player.x, fwY - player.y) > 950) continue;
        const fx = fwX - camX;
        const fy = fwY - camY;
        const alpha = 0.35 + 0.65 * Math.abs(Math.sin(tSec * 2.2 + f.phase));
        ctx.save();
        ctx.globalAlpha = alpha;
        if (spFf) ctx.drawImage(spFf, fx - 10, fy - 10, 20, 20);
        else {
          ctx.fillStyle = '#bef264';
          ctx.beginPath();
          ctx.arc(fx, fy, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 4) Частицы (щепки, искры, пыль, капли воды)
    const spWood = typeof getSprite === 'function' ? getSprite('wood_chip_particle') : null;
    const spStone = typeof getSprite === 'function' ? getSprite('stone_spark_particle') : null;
    const spDust = typeof getSprite === 'function' ? getSprite('horse_dust_particle') : null;
    for (const p of this.particles) {
      const a = Math.max(0, 1 - p.life / p.maxLife);
      const sx = p.x - camX, sy = p.y - camY;
      ctx.save();
      ctx.globalAlpha = a;
      if (p.kind === 'wood' && spWood) ctx.drawImage(spWood, sx - p.size / 2, sy - p.size / 2, p.size, p.size);
      else if (p.kind === 'stone' && spStone) ctx.drawImage(spStone, sx - p.size / 2, sy - p.size / 2, p.size, p.size);
      else if (p.kind === 'dust' && spDust) ctx.drawImage(spDust, sx - p.size / 2, sy - p.size / 2, p.size, p.size);
      else {
        ctx.fillStyle = p.kind === 'water' ? '#38bdf8' : (p.kind === 'stone' ? '#fde047' : '#d97706');
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(2, p.size * 0.25), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 5) Птицы, вылетающие из деревьев
    const spB1 = typeof getSprite === 'function' ? getSprite('ambient_bird_fly_1') : null;
    const spB2 = typeof getSprite === 'function' ? getSprite('ambient_bird_fly_2') : null;
    for (const b of this.birds) {
      const sx = b.x - camX, sy = b.y - camY;
      const frame = Math.floor(b.flap) % 2 === 0 ? spB1 : spB2;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - b.life / b.maxLife);
      ctx.translate(sx, sy);
      if (b.vx < 0) ctx.scale(-1, 1);
      if (frame) ctx.drawImage(frame, -14, -14, 28, 28);
      else {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(-5, -2, 10, 4);
      }
      ctx.restore();
    }
  }
};
