// =========================================================================
// ENDGAME.JS — БЕСКОНЕЧНАЯ ПРОГРЕССИЯ, ЗАКАЛКА ЯДРА ПЕЧИ (10★N),
// ФИКСИРОВАННЫЕ УСКОРИТЕЛИ, БЕСКОНЕЧНАЯ ШАХТА, АРХИВ ТЕХНОЛОГИЙ (3×30),
// ТИРЫ ЮНИТОВ (I–V) И ЕЖЕНЕДЕЛЬНАЯ БИТВА ЗА ЦИТАДЕЛЬ ДОЛИНЫ
// =========================================================================

const FIXED_SPEEDUP_DEFS = [
  { kind: '5m',  sec: 300,   icon: 'speedup_5m_icon',  labelKey: 'speedup.5m',  fallback: '-5m' },
  { kind: '15m', sec: 900,   icon: 'speedup_15m_icon', labelKey: 'speedup.15m', fallback: '-15m' },
  { kind: '1h',  sec: 3600,  icon: 'speedup_1h_icon',  labelKey: 'speedup.1h',  fallback: '-1h' },
  { kind: '4h',  sec: 14400, icon: 'speedup_4h_icon',  labelKey: 'speedup.4h',  fallback: '-4h' }
];

const ROMAN_TIERS = ['I', 'II', 'III', 'IV', 'V'];

const TECH_BRANCH_SPECS = [
  { id: 'economy',     icon: 'tech_branch_economy',     bonusPerLv: '+3%', color: '#fbbf24' },
  { id: 'engineering', icon: 'tech_branch_engineering', bonusPerLv: '+4%', color: '#38bdf8' },
  { id: 'military',    icon: 'tech_branch_military',    bonusPerLv: '+3%', color: '#f87171' }
];

const EndgameSystem = {
  citadel: null,
  techTimer: null,

  hasCost(costObj) {
    if (!costObj || typeof costObj !== 'object') return true;
    return Object.entries(costObj).every(([k, v]) => (state?.[k] || 0) >= v);
  },

  spendCost(costObj) {
    if (!costObj || typeof costObj !== 'object') return;
    Object.entries(costObj).forEach(([k, v]) => {
      state[k] = Math.max(0, (state[k] || 0) - v);
    });
  },

  // -----------------------------------------------------------------------
  // 1. ХЕЛПЕРЫ ЗАКАЛКИ ЯДРА ПЕЧИ (10★1, 10★2, ...) И ЛИМИТОВ УРОВНЕЙ
  // -----------------------------------------------------------------------
  getFurnaceDisplayRank() {
    const lv = typeof getFurnaceLevel === 'function' ? getFurnaceLevel() : 1;
    const star = Math.max(0, Number(state?.furnaceStar || 0));
    return star > 0 ? `10★${star}` : `${lv}`;
  },

  getFurnaceStarProdMult() {
    return 1 + Math.max(0, Number(state?.furnaceStar || 0)) * 0.05;
  },

  getFurnaceStarGarrisonBonus() {
    return Math.max(0, Number(state?.furnaceStar || 0)) * 2;
  },

  getBuildingDynamicMaxLevel(type) {
    const def = BUILDINGS_CATALOG[type];
    if (!def) return 1;
    if (type === 'central_furnace') return 10;
    const baseMax = def.maxLevel || 1;
    if (baseMax <= 1) return baseMax;
    return baseMax + Math.max(0, Number(state?.furnaceStar || 0));
  },

  getTemperStageCost() {
    const nextStar = Math.max(0, Number(state?.furnaceStar || 0)) + 1;
    return Math.ceil(10 * Math.pow(1.25, nextStar - 1));
  },

  getTechBonus(branch) {
    const lv = Math.max(0, Number(state?.techLevels?.[branch] || 0));
    if (branch === 'economy') return lv * 0.03;
    if (branch === 'engineering') return lv * 0.04;
    if (branch === 'military') return lv * 0.03;
    return 0;
  },

  // -----------------------------------------------------------------------
  // 2. ФИКСИРОВАННЫЕ УСКОРИТЕЛИ (-5м / -15м / -1ч / -4ч) С UTC ЛИМИТОМ 10/ДЕНЬ
  // -----------------------------------------------------------------------
  ensureSpeedupsPack() {
    if (!state.speedupsPack || typeof state.speedupsPack !== 'object') {
      state.speedupsPack = { '5m': Math.max(2, Number(state.speedups || 0)), '15m': 2, '1h': 0, '4h': 0 };
    }
    if (!state.localSpeedupDaily || state.localSpeedupDaily.date !== new Date().toISOString().slice(0, 10)) {
      state.localSpeedupDaily = { date: new Date().toISOString().slice(0, 10), byBuilding: {} };
    }
    return state.speedupsPack;
  },

  getBuildingSpeedupUsedToday(uid) {
    this.ensureSpeedupsPack();
    return Number(state.localSpeedupDaily.byBuilding[uid] || 0);
  },

  renderFixedSpeedupButtonsHTML(b) {
    if (!b || !isBuildingUnderConstruction(b)) return '';
    const pack = this.ensureSpeedupsPack();
    const used = this.getBuildingSpeedupUsedToday(b.uid);
    const rem = Math.max(0, 10 - used);
    const btns = FIXED_SPEEDUP_DEFS.map(sp => {
      const cnt = Number(pack[sp.kind] || 0);
      const disabled = cnt <= 0 || rem <= 0;
      return `
        <button class="fixed-sp-btn ${disabled ? 'disabled' : ''}" ${disabled ? 'disabled' : ''}
          onclick="EndgameSystem.useFixedSpeedup('${b.uid}','${sp.kind}')">
          <span class="res-icon-wrap">${texIcon(sp.icon, 16)}</span>
          <span class="ltr-num">${t(sp.labelKey)}</span>
          <span class="sp-cnt ltr-num">×${cnt}</span>
        </button>
      `;
    }).join('');
    return `
      <div class="fixed-sp-wrap">
        <div class="fixed-sp-head">
          <span>⏱️ ${t('speedup.title')}</span>
          <span class="ltr-num" style="color:${rem > 0 ? '#6ee7b7' : '#f87171'};">${t('speedup.daily_cap', { used, max: 10 })}</span>
        </div>
        <div class="fixed-sp-row">${btns}</div>
      </div>
    `;
  },

  async useFixedSpeedup(uid, kind) {
    const b = scenes.world.buildings.find(x => x.uid === uid);
    if (!b || !isBuildingUnderConstruction(b)) return;
    const def = FIXED_SPEEDUP_DEFS.find(x => x.kind === kind);
    if (!def) return;
    const pack = this.ensureSpeedupsPack();
    const used = this.getBuildingSpeedupUsedToday(uid);
    if (used >= 10) {
      addFloatingText(player.x, player.y - 44, t('speedup.err_daily_cap'), '#f87171');
      return;
    }
    if (Number(pack[kind] || 0) <= 0) {
      addFloatingText(player.x, player.y - 44, t('speedup.err_none'), '#f87171');
      return;
    }

    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/speedup/use', 'POST', { buildingUid: uid, kind });
      if (!r || !r.ok) {
        addFloatingText(player.x, player.y - 44, r?.data?.error || t('speedup.err_daily_cap'), '#f87171');
        return;
      }
      if (r.data.speedupsPack) state.speedupsPack = r.data.speedupsPack;
      state.localSpeedupDaily.byBuilding[uid] = Number(r.data.usedToday || (used + 1));
      if (r.data.newFinishAt) b.buildFinishAt = Math.min(b.buildFinishAt, r.data.newFinishAt);
      else b.buildFinishAt = Math.max(Date.now(), b.buildFinishAt - def.sec * 1000);
    } else {
      pack[kind] = Math.max(0, Number(pack[kind] || 0) - 1);
      state.localSpeedupDaily.byBuilding[uid] = used + 1;
      b.buildFinishAt = Math.max(Date.now(), b.buildFinishAt - def.sec * 1000);
    }

    state.speedups = (state.speedupsPack['5m'] || 0) + (state.speedupsPack['15m'] || 0) + (state.speedupsPack['1h'] || 0) + (state.speedupsPack['4h'] || 0);
    if (typeof SoundEngine !== 'undefined') SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 48, `⚡ ${t(def.labelKey)}!`, '#fde047');
    if (typeof tickConstructionTimers === 'function') tickConstructionTimers();
    if (state.activePanel === 'base' && typeof renderBasePanel === 'function') renderBasePanel();
    if (state.scene === 'interior' && typeof renderInteriorUi === 'function') renderInteriorUi();
    if (typeof saveGameProgress === 'function') saveGameProgress(false);
  },

  // -----------------------------------------------------------------------
  // 3. ЗАКАЛКА ЯДРА ПЕЧИ (10★1, 10★2, ...) — 5 ЭТАПОВ ПО 20%
  // -----------------------------------------------------------------------
  renderFurnaceTemperBox(f) {
    if (!f || (f.level || 1) < 10) return '';
    const star = Math.max(0, Number(state.furnaceStar || 0));
    const stage = Math.max(0, Math.min(4, Number(state.furnaceTemperStage || 0)));
    const pct = stage * 20;
    const cost = this.getTemperStageCost();
    const curCry = Math.floor(state.energy_crystals || 0);
    const curBp = Math.floor(state.valley_blueprints || 0);
    const canTemper = curCry >= cost && curBp >= cost;
    const stagesDots = [0, 1, 2, 3, 4].map(i => `<span class="temper-seg ${i < stage ? 'filled' : ''}">20%</span>`).join('');

    return `
      <div class="temper-card">
        <div class="temper-head">
          <div>
            <div style="font-size:13px; font-weight:900; color:#67e8f9;">💎 ${t('temper.title')} · <span class="ltr-num">10★${star}</span> ➔ <span class="ltr-num">10★${star + 1}</span></div>
            <div style="font-size:10.5px; color:#cbd5e1; margin-top:2px;">${t('temper.bonus_desc', { prod: star * 5, cap: star, gar: star * 2 })}</div>
          </div>
          <span class="res-icon-wrap">${texIcon('furnace_tempered_aura', 38)}</span>
        </div>
        <div class="temper-bar-row">${stagesDots}</div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-top:8px;">
          <div style="font-size:11px; display:flex; gap:10px; flex-wrap:wrap;">
            <span class="res-icon-wrap">${texIcon('energy_crystal_icon', 16)} ${t('res.energy_crystals')}: <b class="ltr-num" style="color:${curCry >= cost ? '#6ee7b7' : '#f87171'};">${curCry}/${cost}</b></span>
            <span class="res-icon-wrap">${texIcon('valley_blueprint_icon', 16)} ${t('res.valley_blueprints')}: <b class="ltr-num" style="color:${curBp >= cost ? '#6ee7b7' : '#f87171'};">${curBp}/${cost}</b></span>
          </div>
          <button class="dlg-btn ${canTemper ? 'gold' : ''}" ${canTemper ? '' : 'disabled'} onclick="EndgameSystem.doTemperStage()">
            ✨ ${t('temper.btn_stage', { pct: pct + 20 })}
          </button>
        </div>
      </div>
    `;
  },

  async doTemperStage() {
    const f = typeof getFurnaceBuilding === 'function' ? getFurnaceBuilding() : null;
    if (!f || (f.level || 1) < 10) return;
    const cost = this.getTemperStageCost();
    if ((state.energy_crystals || 0) < cost || (state.valley_blueprints || 0) < cost) {
      addFloatingText(player.x, player.y - 44, t('temper.err_res'), '#f87171');
      return;
    }

    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      await OnlineClient.syncNow();
      const r = await OnlineClient.api('/api/furnace/temper', 'POST', {});
      if (!r || !r.ok) {
        addFloatingText(player.x, player.y - 44, r?.data?.error || t('temper.err_res'), '#f87171');
        return;
      }
      state.furnaceStar = r.data.furnaceStar;
      state.furnaceTemperStage = r.data.furnaceTemperStage;
      state.energy_crystals = r.data.energyCrystals;
      state.valley_blueprints = r.data.valleyBlueprints;
      if (r.data.starUp) {
        addFloatingText(player.x, player.y - 60, t('temper.star_up', { star: state.furnaceStar }), '#67e8f9');
      } else {
        addFloatingText(player.x, player.y - 50, t('temper.stage_ok', { pct: state.furnaceTemperStage * 20 }), '#fde047');
      }
    } else {
      state.energy_crystals -= cost;
      state.valley_blueprints -= cost;
      state.furnaceTemperStage = (state.furnaceTemperStage || 0) + 1;
      if (state.furnaceTemperStage >= 5) {
        state.furnaceTemperStage = 0;
        state.furnaceStar = (state.furnaceStar || 0) + 1;
        addFloatingText(player.x, player.y - 60, t('temper.star_up', { star: state.furnaceStar }), '#67e8f9');
      } else {
        addFloatingText(player.x, player.y - 50, t('temper.stage_ok', { pct: state.furnaceTemperStage * 20 }), '#fde047');
      }
    }
    if (typeof SoundEngine !== 'undefined') SoundEngine.playCraft();
    if (typeof updateHUD === 'function') updateHUD();
    if (state.activePanel === 'base' && typeof renderBasePanel === 'function') renderBasePanel();
    if (typeof saveGameProgress === 'function') saveGameProgress(false);
  },

  // -----------------------------------------------------------------------
  // 4. БЕСКОНЕЧНАЯ ГЛУБОКАЯ ШАХТА (ЭТАЖ 1..N), ЭНЕРГИЯ БУРА, РЕСПАУН 5 МИН, АВТО-БУР
  // -----------------------------------------------------------------------
  getCurrentMineFloorNum() {
    if (!state || !state.scene || !state.scene.startsWith('mine')) return 0;
    return Math.max(1, parseInt(state.scene.slice(4), 10) || 1);
  },

  // Полноценная 5-уровневая Шахта открыта сразу (Этажи 1–5); глубины 6+ открываются прокачкой Бура и Инженерии!
  getUnlockedMaxMineFloor() {
    const pickLv = Math.max(1, Number(state?.pickTier || 1));
    const engLv = Math.max(0, Number(state?.techLevels?.engineering || 0));
    if (pickLv < 3 || engLv < 3) return 5;
    return Math.min(500, 5 + (engLv - 2) * 2 + Math.max(0, pickLv - 3) * 2);
  },

  syncDrillEnergy() {
    const now = Date.now();
    if (typeof state.drillEnergy !== 'number') state.drillEnergy = 100;
    if (!state.drillUpdatedAt) state.drillUpdatedAt = now;
    if (state.drillEnergy < 100) {
      // Строго +10 энергии каждые 10 минут (600 000 мс) — синхронизировано с сервером!
      const ticks = Math.floor(Math.max(0, now - state.drillUpdatedAt) / 600000);
      if (ticks > 0) {
        state.drillEnergy = Math.min(100, state.drillEnergy + ticks * 10);
        state.drillUpdatedAt = state.drillEnergy >= 100 ? now : (state.drillUpdatedAt + ticks * 600000);
      }
    }
    this.updateMineDrillBarUI();
  },

  updateMineDrillBarUI() {
    const bar = document.getElementById('mineDrillBar');
    if (!bar) return;
    const inMine = typeof isMineScene === 'function' && isMineScene();
    bar.style.display = inMine ? 'flex' : 'none';
    if (!inMine) return;
    const floorNum = this.getCurrentMineFloorNum();
    const flEl = document.getElementById('mineFloorBadge');
    const enEl = document.getElementById('mineDrillEnergyText');
    const fillEl = document.getElementById('mineDrillFill');
    const regenEl = document.getElementById('mineDrillRegenInfo');
    const refBtn = document.getElementById('btnDrillRefill');
    if (flEl) flEl.textContent = t('mine.floor_badge', { n: floorNum });
    const en = Math.max(0, Math.min(100, Math.floor(state.drillEnergy ?? 100)));
    if (enEl) enEl.textContent = `${en}/100 ⚡`;
    if (fillEl) fillEl.style.width = `${en}%`;
    if (regenEl) {
      if (en >= 100) {
        regenEl.textContent = t('mine.regen_rate_short');
      } else {
        const remMs = Math.max(0, 600000 - (Date.now() - (state.drillUpdatedAt || Date.now())));
        const remSec = Math.ceil(remMs / 1000);
        const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
        const ss = String(remSec % 60).padStart(2, '0');
        regenEl.textContent = `${t('mine.regen_rate_short')} (${mm}:${ss})`;
      }
    }
    const today = new Date().toISOString().slice(0, 10);
    const usedToday = state.drillRefillDate === today;
    if (refBtn) {
      refBtn.disabled = usedToday || en >= 100;
      refBtn.textContent = usedToday ? t('mine.refill_used') : t('mine.refill_btn');
    }
  },

  async consumeDrillEnergyForMineHit(node, floorNum, energyCost = 5) {
    this.syncDrillEnergy();
    const cost = Math.max(1, Number(energyCost || 5));
    if (state.drillEnergy <= 0 || state.drillEnergy < cost) {
      addFloatingText(player.x, player.y - 44, t('mine.no_drill_energy'), '#f87171');
      return false;
    }
    const isCrystal = node?.type === 'mine_crystal_vein';
    const isHeavy = node?.type === 'mine_rock_pile' || isCrystal;
    if (isHeavy && typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/mine/drill-strike', 'POST', { floorNum, isCrystal });
      if (!r || !r.ok) {
        addFloatingText(player.x, player.y - 44, t('mine.no_drill_energy'), '#f87171');
        return false;
      }
      state.drillEnergy = r.data.drillEnergy;
      state.drillUpdatedAt = r.data.drillUpdatedAt;
      if (r.data.gainedCrystals > 0) {
        state.energy_crystals = r.data.energyCrystals;
        addFloatingText(player.x, player.y - 54, `+${r.data.gainedCrystals} 💎`, '#67e8f9');
      }
      if (r.data.gainedBp > 0) {
        state.valley_blueprints = r.data.valleyBlueprints;
        addFloatingText(player.x, player.y - 68, `+${r.data.gainedBp} 📜`, '#fde047');
      }
    } else {
      state.drillEnergy = Math.max(0, state.drillEnergy - cost);
      if (state.drillEnergy < 100 && !state.drillUpdatedAt) state.drillUpdatedAt = Date.now();
      if (isCrystal) {
        const gain = Math.max(1, Math.floor(1 + floorNum / 4));
        state.energy_crystals = (state.energy_crystals || 0) + gain;
        addFloatingText(player.x, player.y - 54, `+${gain} 💎`, '#67e8f9');
      }
    }
    this.updateMineDrillBarUI();
    return true;
  },

  async refillDrillEnergy() {
    const today = new Date().toISOString().slice(0, 10);
    if (state.drillRefillDate === today) {
      addFloatingText(player.x, player.y - 44, t('mine.refill_used'), '#fbbf24');
      return;
    }
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/mine/drill-refill', 'POST', {});
      if (!r || !r.ok) {
        addFloatingText(player.x, player.y - 44, r?.data?.error || t('mine.refill_used'), '#f87171');
        return;
      }
      state.drillEnergy = r.data.drillEnergy;
      state.drillUpdatedAt = r.data.drillUpdatedAt;
    } else {
      state.drillEnergy = Math.min(100, (state.drillEnergy || 0) + 50);
      state.drillUpdatedAt = Date.now();
    }
    state.drillRefillDate = today;
    if (typeof SoundEngine !== 'undefined') SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 48, `⚡ +50 ${t('mine.drill_energy')}`, '#4ade80');
    this.updateMineDrillBarUI();
    if (typeof saveGameProgress === 'function') saveGameProgress(false);
  },

  async claimAutoDrillRig() {
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/mine/auto-drill-claim', 'POST', {});
      if (!r || !r.ok) {
        addFloatingText(player.x, player.y - 44, t('mine.auto_drill_wait'), '#fbbf24');
        return;
      }
      const rw = r.data.reward || {};
      Object.entries(rw).forEach(([k, v]) => {
        if (k === 'energy_crystals') state.energy_crystals = (state.energy_crystals || 0) + v;
        else if (typeof addCappedResource === 'function') addCappedResource(k, v);
      });
      state.autoDrillClaimedAt = Date.now();
      const summary = Object.entries(rw).filter(([, v]) => v > 0).map(([k, v]) => `+${v} ${getResName(k)}`).join(', ');
      addFloatingText(player.x, player.y - 52, `⚙️ ${t('mine.auto_drill_claimed')}: ${summary}`, '#67e8f9');
    } else {
      const now = Date.now();
      const last = state.autoDrillClaimedAt || (now - 30 * 60 * 1000);
      const mins = Math.min(480, Math.floor((now - last) / 60000));
      if (mins < 1) {
        addFloatingText(player.x, player.y - 44, t('mine.auto_drill_wait'), '#fbbf24');
        return;
      }
      const floor = Math.max(1, Number(state.maxMineFloor || 1));
      const engMult = 1 + this.getTechBonus('engineering');
      const coal = Math.max(2, Math.round(mins * (0.6 + floor * 0.12) * engMult));
      const iron = Math.max(1, Math.round(mins * (0.4 + floor * 0.10) * engMult));
      const stone = Math.max(2, Math.round(mins * (0.5 + floor * 0.08) * engMult));
      addCappedResource('coal', coal);
      addCappedResource('iron', iron);
      addCappedResource('stone', stone);
      state.autoDrillClaimedAt = now;
      addFloatingText(player.x, player.y - 52, `⚙️ +${coal} ${getResName('coal')}, +${iron} ${getResName('iron')}, +${stone} ${getResName('stone')}`, '#67e8f9');
    }
    if (typeof SoundEngine !== 'undefined') SoundEngine.playCraft();
    if (typeof updateHUD === 'function') updateHUD();
    if (typeof saveGameProgress === 'function') saveGameProgress(false);
  },

  scheduleMineNodeRespawn(sceneKey, objSnapshot) {
    if (!Array.isArray(state.mineRespawnQueue)) state.mineRespawnQueue = [];
    state.mineRespawnQueue.push({
      sceneKey,
      respawnAt: Date.now() + 300000, // 5 минут реального времени
      obj: {
        uid: `resp_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
        type: objSnapshot.type,
        tx: objSnapshot.tx,
        ty: objSnapshot.ty,
        hp: objSnapshot.maxHp || 3,
        maxHp: objSnapshot.maxHp || 3
      }
    });
  },

  tickMineRespawns() {
    if (!Array.isArray(state.mineRespawnQueue) || state.mineRespawnQueue.length === 0) return;
    const now = Date.now();
    const stillWaiting = [];
    for (const item of state.mineRespawnQueue) {
      if (item.respawnAt <= now) {
        const sc = scenes[item.sceneKey];
        if (sc && Array.isArray(sc.resources)) {
          const exists = sc.resources.some(o => o.tx === item.obj.tx && o.ty === item.obj.ty);
          if (!exists) sc.resources.push({ tool: 'pickaxe', ...item.obj });
        }
      } else {
        stillWaiting.push(item);
      }
    }
    state.mineRespawnQueue = stillWaiting;
  },

  getOrGenerateMineFloor(floorNum) {
    const num = Math.max(1, Math.min(500, Math.floor(Number(floorNum) || 1)));
    const key = `mine${num}`;
    if (scenes[key]) return scenes[key];
    if (typeof generateMineScene === 'function') {
      scenes[key] = generateMineScene(num);
    }
    if (!state.placedTorches) state.placedTorches = {};
    if (!Array.isArray(state.placedTorches[key])) state.placedTorches[key] = [];
    if (!state.mineMonsters) state.mineMonsters = {};
    if (!Array.isArray(state.mineMonsters[key]) || state.mineMonsters[key].length === 0) {
      if (typeof spawnMineFloorMonsters === 'function') {
        state.mineMonsters[key] = spawnMineFloorMonsters(num);
      }
    }
    return scenes[key];
  },

  // -----------------------------------------------------------------------
  // 5. АРХИВ ТЕХНОЛОГИЙ (3 ВЕТКИ × 30 УРОВНЕЙ, ПАРАЛЛЕЛЬНАЯ ОЧЕРЕДЬ)
  // -----------------------------------------------------------------------
  getTechBranchCost(branch, targetLv) {
    return {
      gold: Math.round(60 * Math.pow(1.32, targetLv - 1)),
      coal: Math.round(25 * Math.pow(1.28, targetLv - 1)),
      steel: Math.round(12 * Math.pow(1.30, targetLv - 1)),
      parts: Math.round(8 * Math.pow(1.28, targetLv - 1)),
      durationSec: Math.min(86400, Math.round(30 * Math.pow(1.35, targetLv - 1)))
    };
  },

  async refreshTechPanel() {
    if (!state.techLevels) state.techLevels = { economy: 0, engineering: 0, military: 0 };
    if (!state.techResearch) state.techResearch = {};
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/tech');
      if (r?.ok) {
        state.techLevels = r.data.techLevels || state.techLevels;
        state.techResearch = r.data.techResearch || {};
      }
    } else {
      this.tickLocalTechResearch();
    }
    this.renderTechPanel();
  },

  tickLocalTechResearch() {
    if (!state.techResearch) return;
    const now = Date.now();
    let doneAny = false;
    Object.keys(state.techResearch).forEach(br => {
      const job = state.techResearch[br];
      if (job && job.finishAt <= now) {
        state.techLevels[br] = Math.min(30, Number(job.targetLv || ((state.techLevels[br] || 0) + 1)));
        delete state.techResearch[br];
        doneAny = true;
        if (typeof addFloatingText === 'function') {
          addFloatingText(player.x, player.y - 54, `🔬 ${t(`tech.branch.${br}`)} Lv.${state.techLevels[br]}!`, '#67e8f9');
        }
        if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
          OnlineClient.api('/api/tech/finish', 'POST', { branch: br }).catch(() => {});
        }
      }
    });
    if (doneAny && state.activePanel === 'tech') this.renderTechPanel();
  },

  async startTechResearch(branch) {
    if (!state.techLevels) state.techLevels = { economy: 0, engineering: 0, military: 0 };
    if (!state.techResearch) state.techResearch = {};
    const curLv = Number(state.techLevels[branch] || 0);
    if (curLv >= 30) return;
    if (state.techResearch[branch] && state.techResearch[branch].finishAt > Date.now()) return;

    const targetLv = curLv + 1;
    const cost = this.getTechBranchCost(branch, targetLv);
    const needed = { gold: cost.gold, coal: cost.coal, steel: cost.steel, parts: cost.parts };
    if (!this.hasCost(needed)) {
      addFloatingText(player.x, player.y - 44, t('msg.not_enough_res'), '#f87171');
      return;
    }
    this.spendCost(needed);

    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/tech/start', 'POST', { branch });
      if (r?.ok) {
        state.techLevels = r.data.techLevels || state.techLevels;
        state.techResearch = r.data.techResearch || state.techResearch;
      }
    } else {
      const now = Date.now();
      state.techResearch[branch] = { targetLv, startedAt: now, finishAt: now + cost.durationSec * 1000 };
    }
    if (typeof SoundEngine !== 'undefined') SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 48, `🔬 ${t(`tech.branch.${branch}`)} ➔ Lv.${targetLv}`, '#67e8f9');
    if (typeof updateHUD === 'function') updateHUD();
    this.renderTechPanel();
    if (typeof saveGameProgress === 'function') saveGameProgress(false);
  },

  renderTechPanel() {
    const box = document.getElementById('techPanelBody');
    if (!box) return;
    const hasArchive = Boolean(typeof scenes !== 'undefined' && scenes.world && scenes.world.buildings.some(b => b.type === 'tech_archive' && !b.isConstructing));
    const levels = state.techLevels || { economy: 0, engineering: 0, military: 0 };
    const research = state.techResearch || {};
    const now = Date.now();

    const banner = `
      <div class="tech-header-card">
        <span class="res-icon-wrap">${texIcon('tech_archive_building', 48)}</span>
        <div style="flex:1; min-width:0;">
          <div style="font-size:13px; font-weight:900; color:#67e8f9;">${t('tech.header')}</div>
          <div style="font-size:10.5px; color:#cbd5e1;">${hasArchive ? t('tech.parallel_hint') : t('tech.need_building')}</div>
        </div>
      </div>
    `;

    const cards = TECH_BRANCH_SPECS.map(sp => {
      const lv = Number(levels[sp.id] || 0);
      const job = research[sp.id];
      const active = Boolean(job && job.finishAt > now);
      const targetLv = Math.min(30, lv + 1);
      const cost = this.getTechBranchCost(sp.id, targetLv);
      const canPay = lv < 30 && (!active) && hasArchive && this.hasCost({ gold: cost.gold, coal: cost.coal, steel: cost.steel, parts: cost.parts });
      const remSec = active ? Math.max(0, Math.ceil((job.finishAt - now) / 1000)) : 0;
      const durText = typeof formatDurationShort === 'function' ? formatDurationShort(active ? remSec : cost.durationSec) : `${cost.durationSec}s`;

      return `
        <div class="tech-branch-card" style="border-color:${sp.color}55;">
          <div style="display:flex; align-items:center; gap:10px;">
            <span class="res-icon-wrap">${texIcon(sp.icon, 42)}</span>
            <div style="flex:1; min-width:0;">
              <div style="font-size:12.5px; font-weight:900; color:${sp.color};">${t(`tech.branch.${sp.id}`)}</div>
              <div style="font-size:10.5px; color:#e7e5e4;">${t(`tech.desc.${sp.id}`)}</div>
            </div>
            <div class="tech-lv-badge ltr-num">Lv.${lv}/30</div>
          </div>
          <div class="base-progress-track" style="margin:7px 0;"><div class="base-progress-fill" style="width:${Math.round((lv / 30) * 100)}%; background:${sp.color};"></div></div>
          <div style="font-size:10.5px; color:#a7f3d0; margin-bottom:6px;">${t('tech.cur_bonus')}: <b class="ltr-num">+${lv * (sp.id === 'engineering' ? 4 : 3)}%</b></div>
          ${lv >= 30
            ? `<div style="font-size:11px; color:#fde047; font-weight:900;">✅ ${t('base.max_level')}</div>`
            : (active
              ? `<div style="font-size:11px; color:#67e8f9; font-weight:800;">⏳ ${t('tech.researching', { lv: job.targetLv, time: durText })}</div>`
              : `<div class="cat-cost" style="margin-bottom:6px;">
                   <span class="res-icon-wrap">${texIcon('gold', 13)} <span class="ltr-num">${cost.gold}</span></span>
                   <span class="res-icon-wrap">${texIcon('coal', 13)} <span class="ltr-num">${cost.coal}</span></span>
                   <span class="res-icon-wrap">${texIcon('steel', 13)} <span class="ltr-num">${cost.steel}</span></span>
                   <span class="res-icon-wrap">${texIcon('parts', 13)} <span class="ltr-num">${cost.parts}</span></span>
                   <span class="ltr-num" style="color:#94a3b8;">⏱ ${durText}</span>
                 </div>
                 <button class="dlg-btn ${canPay ? 'green' : ''}" ${canPay ? '' : 'disabled'} onclick="EndgameSystem.startTechResearch('${sp.id}')">
                   🔬 ${t('tech.btn_research', { lv: targetLv })}
                 </button>`)}
        </div>
      `;
    }).join('');

    box.innerHTML = banner + `<div class="tech-branches-grid">${cards}</div>`;
  },

  // -----------------------------------------------------------------------
  // 6. ТИРЫ ЮНИТОВ (Tier I – Tier V) — ЗАЩИТА ОТ ОТЗЕРКАЛИВАНИЯ В RTL
  // -----------------------------------------------------------------------
  renderUnitTierBadge(lv) {
    const tierIdx = Math.max(0, Math.min(4, (Number(lv) || 1) - 1));
    const roman = ROMAN_TIERS[tierIdx] || 'I';
    return `<span class="tier-badge ltr-num"><span class="res-icon-wrap">${texIcon(`tier_rank_${tierIdx + 1}`, 15)}</span> Tier ${roman}</span>`;
  },

  // -----------------------------------------------------------------------
  // 7. ЕЖЕНЕДЕЛЬНАЯ БИТВА ЗА ЦИТАДЕЛЬ ДОЛИНЫ (КЛАНОВОЕ СОБЫТИЕ)
  // -----------------------------------------------------------------------
  async refreshCitadel() {
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/citadel');
      if (r?.ok && r.data?.citadel) this.citadel = r.data.citadel;
    } else if (!this.citadel) {
      this.citadel = {
        seasonNum: 1, hp: 500000, maxHp: 500000, phase: 'prep', assaultOpen: false,
        devAssaultOpen: false, guardianClanName: '', guardianClanTag: '', standings: [], isGuardian: false
      };
    }
    this.renderCitadelPanel();
  },

  async donateCitadel(kind) {
    const costMap = { wood: { wood: 40 }, stone: { stone: 40 }, steel: { steel: 20 } };
    const cost = costMap[kind] || costMap.steel;
    if (!this.hasCost(cost)) {
      addFloatingText(player.x, player.y - 44, t('msg.not_enough_res'), '#f87171');
      return;
    }
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      const r = await OnlineClient.api('/api/citadel/donate', 'POST', { kind });
      if (!r || !r.ok) {
        addFloatingText(player.x, player.y - 44, r?.data?.error || t('citadel.need_clan'), '#f87171');
        return;
      }
      this.spendCost(cost);
      state.energy_crystals = (state.energy_crystals || 0) + (r.data.bonusCrystals || 1);
      this.citadel = r.data.citadel;
      addFloatingText(player.x, player.y - 52, `🏰 +${r.data.inflGain} ${t('citadel.influence')} · +1 💎`, '#fde047');
    } else {
      addFloatingText(player.x, player.y - 44, t('online.need_server'), '#fbbf24');
      return;
    }
    if (typeof SoundEngine !== 'undefined') SoundEngine.playCraft();
    if (typeof updateHUD === 'function') updateHUD();
    this.renderCitadelPanel();
  },

  async attackCitadel() {
    if (typeof OnlineClient === 'undefined' || !OnlineClient.connected) {
      addFloatingText(player.x, player.y - 44, t('online.need_server'), '#fbbf24');
      return;
    }
    await OnlineClient.syncNow();
    const r = await OnlineClient.api('/api/citadel/attack', 'POST', {});
    if (!r || !r.ok) {
      addFloatingText(player.x, player.y - 44, r?.data?.error || t('citadel.assault_closed'), '#f87171');
      return;
    }
    this.citadel = r.data.citadel;
    state.energy_crystals = (state.energy_crystals || 0) + 2;
    state.valley_blueprints = (state.valley_blueprints || 0) + 1;
    if (typeof SoundEngine !== 'undefined') SoundEngine.playHitAnimal();
    addFloatingText(player.x, player.y - 54, `⚔️ -${r.data.dealt} HP! +2 💎 +1 📜`, '#fde047');
    this.renderCitadelPanel();
  },

  async claimGuardianChest() {
    if (typeof OnlineClient === 'undefined' || !OnlineClient.connected) return;
    const r = await OnlineClient.api('/api/citadel/claim-guardian', 'POST', {});
    if (!r || !r.ok) {
      addFloatingText(player.x, player.y - 44, r?.data?.error || t('citadel.chest_claimed'), '#fbbf24');
      return;
    }
    const rw = r.data.reward || {};
    state.energy_crystals = (state.energy_crystals || 0) + (rw.energy_crystals || 0);
    state.valley_blueprints = (state.valley_blueprints || 0) + (rw.valley_blueprints || 0);
    state.gold = (state.gold || 0) + (rw.gold || 0);
    this.citadel = r.data.citadel;
    if (typeof SoundEngine !== 'undefined') SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 54, `👑 +${rw.energy_crystals} 💎 +${rw.valley_blueprints} 📜`, '#fde047');
    this.renderCitadelPanel();
  },

  async toggleDevCitadelAssault() {
    if (typeof OnlineClient === 'undefined' || !OnlineClient.connected) return;
    const r = await OnlineClient.api('/api/citadel/dev-toggle', 'POST', {});
    if (r?.ok && r.data?.citadel) {
      this.citadel = r.data.citadel;
      this.renderCitadelPanel();
    }
  },

  renderCitadelPanel() {
    const box = document.getElementById('citadelPanelBody');
    if (!box) return;
    const c = this.citadel || {
      seasonNum: 1, hp: 500000, maxHp: 500000, phase: 'prep', assaultOpen: false,
      guardianClanName: '', guardianClanTag: '', standings: [], isGuardian: false
    };
    const hpPct = Math.max(0, Math.min(100, Math.round((c.hp / Math.max(1, c.maxHp)) * 100)));
    const phaseText = c.assaultOpen ? t('citadel.phase_assault') : (c.phase === 'prep' ? t('citadel.phase_prep') : t('citadel.phase_reign'));
    const isDev = Boolean(typeof OnlineClient !== 'undefined' && OnlineClient.isDev);

    const guardianHtml = c.guardianClanName
      ? `<div class="citadel-guardian-banner">
           <span class="res-icon-wrap">${texIcon('guardian_crown_badge', 28)}</span>
           <div style="flex:1;">
             <div style="font-size:12px; font-weight:900; color:#fde047;">${t('citadel.guardians_title')}: [${escapeHtml(c.guardianClanTag)}] ${escapeHtml(c.guardianClanName)}</div>
             <div style="font-size:10px; color:#fef3c7;">${t('citadel.guardians_buff')}</div>
           </div>
           ${c.isGuardian
             ? `<button class="dlg-btn gold" ${c.guardianClaimedToday ? 'disabled' : ''} onclick="EndgameSystem.claimGuardianChest()">${c.guardianClaimedToday ? t('citadel.chest_claimed') : t('citadel.claim_chest')}</button>`
             : ''}
         </div>`
      : `<div class="tribes-hint">${t('citadel.no_guardian_yet')}</div>`;

    const standingsHtml = (c.standings && c.standings.length)
      ? c.standings.map((s, idx) => `
          <div class="lb-row">
            <span class="ltr-num" style="font-weight:900; color:#fde047; width:24px;">#${idx + 1}</span>
            <span style="flex:1; font-weight:800;">[${escapeHtml(s.clan_tag)}] ${escapeHtml(s.clan_name)}</span>
            <span class="ltr-num" style="color:#93c5fd;">🏛️ ${s.influence}</span>
            <span class="ltr-num" style="color:#fca5a5;">⚔️ ${s.assault_damage}</span>
          </div>
        `).join('')
      : `<div style="font-size:11px; color:#94a3b8; padding:8px;">${t('citadel.no_standings')}</div>`;

    box.innerHTML = `
      <div class="citadel-hero-card">
        <span class="res-icon-wrap">${texIcon('citadel_fortress', 78)}</span>
        <div style="flex:1; min-width:0;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
            <span style="font-size:13.5px; font-weight:900; color:#fde047;">🏰 ${t('citadel.title')} · #${c.seasonNum}</span>
            <span class="unlock-badge" style="border-color:${c.assaultOpen ? '#ef4444' : '#38bdf8'}; color:${c.assaultOpen ? '#fca5a5' : '#93c5fd'};">${phaseText}</span>
          </div>
          <div style="font-size:10.5px; color:#cbd5e1; margin:4px 0;">${t('citadel.schedule_desc')}</div>
          <div class="base-progress-track" style="height:10px;"><div class="base-progress-fill" style="width:${hpPct}%; background:linear-gradient(90deg,#ef4444,#f59e0b);"></div></div>
          <div class="ltr-num" style="font-size:10.5px; color:#fef3c7; margin-top:3px;">HP: ${c.hp.toLocaleString()} / ${c.maxHp.toLocaleString()} (${hpPct}%)</div>
        </div>
      </div>

      ${guardianHtml}

      <div class="citadel-actions-grid">
        <div class="citadel-action-box">
          <div style="font-size:11.5px; font-weight:900; color:#93c5fd; margin-bottom:6px;">🏛️ ${t('citadel.prep_title')}</div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="tribe-btn" onclick="EndgameSystem.donateCitadel('wood')">🪵 40 ➔ +25</button>
            <button class="tribe-btn" onclick="EndgameSystem.donateCitadel('stone')">🪨 40 ➔ +30</button>
            <button class="tribe-btn green" onclick="EndgameSystem.donateCitadel('steel')">🔩 20 ➔ +60</button>
          </div>
        </div>
        <div class="citadel-action-box">
          <div style="font-size:11.5px; font-weight:900; color:#fca5a5; margin-bottom:6px;">⚔️ ${t('citadel.assault_title')}</div>
          <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            <button class="dlg-btn ${c.assaultOpen ? 'gold' : ''}" ${c.assaultOpen ? '' : 'disabled'} onclick="EndgameSystem.attackCitadel()">🔥 ${t('citadel.btn_attack')}</button>
            ${isDev ? `<button class="tribe-btn blue" onclick="EndgameSystem.toggleDevCitadelAssault()">🧪 Dev: ${c.devAssaultOpen ? 'Close' : 'Open'} Assault</button>` : ''}
          </div>
        </div>
      </div>

      <div class="storage-col-head" style="color:#fde68a; margin:8px 0 5px;">🏆 ${t('citadel.standings_head')}</div>
      <div class="citadel-standings">${standingsHtml}</div>
    `;
  }
};

setInterval(() => {
  if (typeof state === 'undefined') return;
  EndgameSystem.syncDrillEnergy();
  EndgameSystem.tickMineRespawns();
  EndgameSystem.tickLocalTechResearch();
}, 2000);
