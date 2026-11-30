// =========================================================================
// SOUND_MANAGER.JS — ПОЛНАЯ ЗВУКОВАЯ СИСТЕМА «ХРОНИКИ ДОЛИНЫ» (ВСЕ 27 ФАЙЛОВ)
// Тихие дефолты (BGM 15%, SFX 25%), мгновенная остановка action-SFX (90мс),
// Web Audio прыжок/приземление, плейлисты с crossfade и 1.2с fade-out боя
// =========================================================================

const SOUND_PREFS_KEY = 'valley_chronicles_sound_prefs_v4';

const SoundManager = {
  // Тихая комфортная громкость по умолчанию (15% музыка, 25% эффекты)
  musicVolume: 0.15,
  sfxVolume: 0.25,
  musicEnabled: true,
  sfxEnabled: true,
  manifestLoaded: false,

  // Все 8 музыкальных треков из sounds/
  bgmPlaylists: {
    base: [
      'sounds/bgm_main_one.mp3',
      'sounds/bgm_main_two.mp3',
      'sounds/bgm_main_three.mp3',
      'sounds/bgm_main_four.mp3'
    ],
    mine_shallow: [
      'sounds/bgm_mine_1_and_2_lvl.mp3'
    ],
    mine_deep: [
      'sounds/bgm_mine_3_lvl.mp3'
    ],
    battle: [
      'sounds/bgm_battle_one.mp3',
      'sounds/bgm_battle_two.mp3'
    ]
  },

  // Все 19 звуковых эффектов из sounds/
  sfxPools: {
    step_grass: ['sounds/sfx_walking_grass.mp3'],
    step_mine: ['sounds/sfx_walking_mine.mp3'],
    step_sand: ['sounds/sfx_walking_sand.mp3'],
    step_snow: ['sounds/sfx_walking_snow.mp3'],
    boat: ['sounds/sfx_swim_boat.mp3'],
    furnace: ['sounds/sfx_furnace.mp3'],
    hit_tree: ['sounds/sfx_hit_tree.mp3'],
    hit_bush: ['sounds/sfx_hit_bush.mp3'],
    hit_stone: ['sounds/sfx_hit_stone_one.mp3', 'sounds/sfx_hit_stone_two.mp3'],
    hit_ore: ['sounds/sfx_hit_ore.mp3'],
    harvest: ['sounds/sfx_harvesting.mp3'],
    sow: ['sounds/sfx_sowing_seeds.mp3'],
    eat: ['sounds/sfx_eating.mp3'],
    sword: ['sounds/sfx_sword_fight.mp3'],
    bow: ['sounds/sfx_bow_shot.mp3'],
    armored_shot: ['sounds/sfx_armored_car_shot.mp3'],
    hit_mob: ['sounds/sfx_hit_mobe_one.mp3', 'sounds/sfx_hit_mobe_two.mp3']
  },

  activeBgmKey: null,
  activeBgmUrl: null,
  activeBgmAudio: null,
  bgmGapTimer: null,
  lastTrackByPlaylist: {},
  fadeTimers: new Set(),

  // Активные каналы длинных/действенных SFX (останавливаются при остановке действия!)
  loopChannels: {},     // channel -> { kind, audio, stopping }
  clippedChannels: {},  // channel -> { audio, stopTimer }
  lastSfxAt: {},
  wasPlayingBeforeHide: false,
  unlocked: false,

  loadPrefs() {
    try {
      const raw = localStorage.getItem(SOUND_PREFS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.musicVolume === 'number') this.musicVolume = Math.max(0, Math.min(1, p.musicVolume));
        if (typeof p.sfxVolume === 'number') this.sfxVolume = Math.max(0, Math.min(1, p.sfxVolume));
        if (typeof p.musicEnabled === 'boolean') this.musicEnabled = p.musicEnabled;
        if (typeof p.sfxEnabled === 'boolean') this.sfxEnabled = p.sfxEnabled;
      }
    } catch {}
    this.syncToSoundEngine();
  },

  savePrefs() {
    try {
      localStorage.setItem(SOUND_PREFS_KEY, JSON.stringify({
        musicVolume: this.musicVolume,
        sfxVolume: this.sfxVolume,
        musicEnabled: this.musicEnabled,
        sfxEnabled: this.sfxEnabled
      }));
    } catch {}
  },

  async fetchManifest() {
    if (this.manifestLoaded) return;
    this.manifestLoaded = true;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    try {
      const res = await fetch('/api/media-manifest');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.assets) && typeof window !== 'undefined') {
        window.AVAILABLE_SERVER_ASSETS = new Set(data.assets);
        if (typeof refreshFutureSpriteBindings === 'function') refreshFutureSpriteBindings();
      }
      if (Array.isArray(data?.sounds)) {
        this.bindSoundFiles(data.sounds);
      }
    } catch {}
  },

  addUnique(arr, url) {
    if (Array.isArray(arr) && !arr.includes(url)) arr.push(url);
  },

  bindSoundFiles(fileList) {
    if (!Array.isArray(fileList)) return;
    fileList.forEach(fname => {
      const low = fname.toLowerCase();
      const url = `sounds/${fname}`;
      if (low.startsWith('bgm_battle')) this.addUnique(this.bgmPlaylists.battle, url);
      else if (low.includes('bgm_mine_3')) this.addUnique(this.bgmPlaylists.mine_deep, url);
      else if (low.includes('bgm_mine')) this.addUnique(this.bgmPlaylists.mine_shallow, url);
      else if (low.startsWith('bgm_main') || low.startsWith('bgm_base')) this.addUnique(this.bgmPlaylists.base, url);
      else if (low.includes('walking_grass')) this.addUnique(this.sfxPools.step_grass, url);
      else if (low.includes('walking_mine')) this.addUnique(this.sfxPools.step_mine, url);
      else if (low.includes('walking_sand')) this.addUnique(this.sfxPools.step_sand, url);
      else if (low.includes('walking_snow')) this.addUnique(this.sfxPools.step_snow, url);
      else if (low.includes('swim_boat')) this.addUnique(this.sfxPools.boat, url);
      else if (low.includes('furnace')) this.addUnique(this.sfxPools.furnace, url);
      else if (low.includes('hit_tree')) this.addUnique(this.sfxPools.hit_tree, url);
      else if (low.includes('hit_bush')) this.addUnique(this.sfxPools.hit_bush, url);
      else if (low.includes('hit_stone')) this.addUnique(this.sfxPools.hit_stone, url);
      else if (low.includes('hit_ore')) this.addUnique(this.sfxPools.hit_ore, url);
      else if (low.includes('harvest')) this.addUnique(this.sfxPools.harvest, url);
      else if (low.includes('sowing')) this.addUnique(this.sfxPools.sow, url);
      else if (low.includes('eating')) this.addUnique(this.sfxPools.eat, url);
      else if (low.includes('sword')) this.addUnique(this.sfxPools.sword, url);
      else if (low.includes('bow')) this.addUnique(this.sfxPools.bow, url);
      else if (low.includes('armored_car')) this.addUnique(this.sfxPools.armored_shot, url);
      else if (low.includes('hit_mobe') || low.includes('hit_mob')) this.addUnique(this.sfxPools.hit_mob, url);
    });
    if (this.unlocked) this.syncSceneBgm();
  },

  getTargetMusicVol() {
    return this.musicEnabled ? Math.max(0, Math.min(1, this.musicVolume)) : 0;
  },

  getTargetSfxVol(mult = 1.0) {
    return this.sfxEnabled ? Math.max(0, Math.min(1, this.sfxVolume * mult)) : 0;
  },

  syncToSoundEngine() {
    if (typeof SoundEngine !== 'undefined') {
      const anyOn = this.musicEnabled || this.sfxEnabled;
      SoundEngine.enabled = anyOn;
      if (SoundEngine.ctx) {
        const now = SoundEngine.ctx.currentTime;
        if (SoundEngine.ambientGain) {
          const hasMp3Bgm = Boolean(this.activeBgmAudio && !this.activeBgmAudio.paused);
          const musGain = (this.musicEnabled && !hasMp3Bgm) ? (0.08 * this.musicVolume) : 0;
          SoundEngine.ambientGain.gain.setTargetAtTime(musGain, now, 0.05);
        }
        if (SoundEngine.sfxGain) {
          const sfxG = this.sfxEnabled ? (0.30 * this.sfxVolume) : 0;
          SoundEngine.sfxGain.gain.setTargetAtTime(sfxG, now, 0.03);
        }
        if (SoundEngine.alertGain) {
          const alG = this.sfxEnabled ? (0.20 * this.sfxVolume) : 0;
          SoundEngine.alertGain.gain.setTargetAtTime(alG, now, 0.03);
        }
      }
    }
    if (this.activeBgmAudio) {
      this.activeBgmAudio.muted = !this.musicEnabled;
      if (!this.musicEnabled && !this.activeBgmAudio.paused) {
        try { this.activeBgmAudio.pause(); } catch {}
      } else if (this.musicEnabled && this.unlocked && !document.hidden) {
        this.activeBgmAudio.volume = this.getTargetMusicVol();
        if (this.activeBgmAudio.paused) this.activeBgmAudio.play().catch(() => {});
      }
    }
    Object.values(this.loopChannels).forEach(ch => {
      if (ch && ch.audio && !ch.stopping) {
        ch.audio.volume = this.getTargetSfxVol(ch.volMult || 0.7);
        if (!this.sfxEnabled) { try { ch.audio.pause(); } catch {} }
      }
    });
    this.updateVolumeControlsUI();
  },

  setMusicVolume(val) {
    this.musicVolume = Math.max(0, Math.min(1, Number(val)));
    if (this.musicVolume > 0 && !this.musicEnabled) this.musicEnabled = true;
    this.savePrefs();
    this.syncToSoundEngine();
  },

  setSfxVolume(val) {
    this.sfxVolume = Math.max(0, Math.min(1, Number(val)));
    if (this.sfxVolume > 0 && !this.sfxEnabled) this.sfxEnabled = true;
    this.savePrefs();
    this.syncToSoundEngine();
  },

  toggleMusic() {
    this.musicEnabled = !this.musicEnabled;
    this.savePrefs();
    if (typeof SoundEngine !== 'undefined') SoundEngine.init();
    this.syncToSoundEngine();
    if (this.musicEnabled) this.syncSceneBgm();
  },

  toggleSfx() {
    this.sfxEnabled = !this.sfxEnabled;
    this.savePrefs();
    if (typeof SoundEngine !== 'undefined') SoundEngine.init();
    this.syncToSoundEngine();
    if (!this.sfxEnabled) this.stopAllLoopSfx(60);
  },

  // Случайный выбор без повторения одного трека подряд
  pickNextTrack(playlistKey) {
    const list = this.bgmPlaylists[playlistKey] || this.bgmPlaylists.base || [];
    if (list.length === 0) return null;
    if (list.length === 1) return list[0];
    const last = this.lastTrackByPlaylist[playlistKey];
    const candidates = list.filter(u => u !== last);
    const pick = candidates[Math.floor(Math.random() * candidates.length)] || list[0];
    this.lastTrackByPlaylist[playlistKey] = pick;
    return pick;
  },

  fadeAudio(audio, fromVol, toVol, durationMs, onDone) {
    if (!audio) { if (onDone) onDone(); return; }
    const steps = Math.max(3, Math.round(durationMs / 25));
    let step = 0;
    const iv = setInterval(() => {
      step++;
      const tNorm = Math.min(1, step / steps);
      try {
        audio.volume = Math.max(0, Math.min(1, fromVol + (toVol - fromVol) * tNorm));
      } catch {}
      if (tNorm >= 1) {
        clearInterval(iv);
        this.fadeTimers.delete(iv);
        if (onDone) onDone();
      }
    }, 25);
    this.fadeTimers.add(iv);
  },

  playBgm(kind = 'base', forceNextTrack = false) {
    const playlist = this.bgmPlaylists[kind] || this.bgmPlaylists.base;
    if (!playlist || playlist.length === 0) return;

    if (this.bgmGapTimer) {
      clearTimeout(this.bgmGapTimer);
      this.bgmGapTimer = null;
    }

    if (!forceNextTrack && this.activeBgmKey === kind && this.activeBgmAudio) {
      if (this.musicEnabled && this.unlocked && !document.hidden && this.activeBgmAudio.paused) {
        this.activeBgmAudio.volume = this.getTargetMusicVol();
        this.activeBgmAudio.play().catch(() => {});
      }
      return;
    }

    const nextUrl = this.pickNextTrack(kind);
    if (!nextUrl) return;

    const prevAudio = this.activeBgmAudio;
    const wasBattle = this.activeBgmKey === 'battle' && kind !== 'battle';
    // После окончания боя боевая музыка плавно затухает за 1.2 сек; обычная смена — crossfade 850мс
    const fadeOutMs = wasBattle ? 1200 : 850;
    const fadeInMs = wasBattle ? 900 : 850;

    if (prevAudio) {
      const startVol = prevAudio.volume || 0;
      prevAudio.onended = null;
      this.fadeAudio(prevAudio, startVol, 0, fadeOutMs, () => {
        try { prevAudio.pause(); prevAudio.currentTime = 0; } catch {}
      });
    }

    const audio = new Audio(nextUrl);
    audio.preload = 'auto';
    audio.loop = (kind === 'battle' && playlist.length <= 1) || playlist.length <= 1;
    audio.muted = !this.musicEnabled;
    audio.volume = 0;

    // По окончании трека: в бою без паузы переключаем, в мирном мире — короткая атмосферная пауза 2.5 сек!
    audio.onended = () => {
      if (this.activeBgmAudio !== audio || this.activeBgmKey !== kind) return;
      if (kind === 'battle') {
        this.playBgm('battle', true);
      } else {
        this.bgmGapTimer = setTimeout(() => {
          this.bgmGapTimer = null;
          if (this.activeBgmKey === kind && this.musicEnabled && !document.hidden) {
            this.playBgm(kind, true);
          }
        }, 2500);
      }
    };

    this.activeBgmKey = kind;
    this.activeBgmUrl = nextUrl;
    this.activeBgmAudio = audio;

    if (this.musicEnabled && this.unlocked && !document.hidden) {
      audio.play().then(() => {
        this.fadeAudio(audio, 0, this.getTargetMusicVol(), fadeInMs);
        this.syncToSoundEngine();
      }).catch(() => {});
    }
  },

  syncSceneBgm() {
    if (typeof state === 'undefined') return;
    const inActiveBossFight = Boolean(
      (state.activeRaidEnemies && state.activeRaidEnemies.length > 0) ||
      state.activePanel === 'boss' ||
      state.activePanel === 'citadel' ||
      (typeof isMineScene === 'function' && isMineScene() && (state.mineMonsters?.[state.scene] || []).some(m => m.isBoss && Math.hypot(m.x - player.x, m.y - player.y) < 340))
    );
    if (inActiveBossFight) {
      this.playBgm('battle');
    } else if (typeof isMineScene === 'function' && isMineScene()) {
      const fl = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getCurrentMineFloorNum() : 1;
      // Этажи 1-2: bgm_mine_1_and_2_lvl.mp3; этажи 3-5: bgm_mine_3_lvl.mp3
      this.playBgm(fl >= 3 ? 'mine_deep' : 'mine_shallow');
    } else {
      this.playBgm('base');
    }
  },

  // =========================================================================
  // НЕПРЕРЫВНЫЕ ACTION-BOUND SFX (ШАГИ ПО БИОМАМ, ЛОДКА, ПЕЧЬ)
  // Мгновенно затухают за 90-100мс как только игрок остановился или закрыл окно!
  // =========================================================================
  startLoopSfx(channel, kind, volMult = 0.65) {
    if (!this.sfxEnabled || !this.unlocked || this.sfxVolume <= 0.005 || document.hidden) return;
    const cur = this.loopChannels[channel];
    if (cur && cur.kind === kind && !cur.stopping && cur.audio && !cur.audio.paused) {
      cur.audio.volume = this.getTargetSfxVol(volMult);
      return;
    }
    if (cur) this.stopLoopSfx(channel, 80);

    const pool = this.sfxPools[kind];
    if (!Array.isArray(pool) || pool.length === 0) return;
    const url = pool[Math.floor(Math.random() * pool.length)];
    try {
      const audio = new Audio(url);
      audio.loop = true;
      audio.volume = this.getTargetSfxVol(volMult);
      this.loopChannels[channel] = { kind, audio, volMult, stopping: false };
      audio.play().catch(() => {});
    } catch {}
  },

  stopLoopSfx(channel, fadeMs = 95) {
    const cur = this.loopChannels[channel];
    if (!cur || cur.stopping) return;
    cur.stopping = true;
    const audio = cur.audio;
    delete this.loopChannels[channel];
    if (!audio) return;
    const startVol = audio.volume || 0;
    if (fadeMs <= 20 || startVol <= 0.01) {
      try { audio.pause(); audio.currentTime = 0; } catch {}
      return;
    }
    this.fadeAudio(audio, startVol, 0, fadeMs, () => {
      try { audio.pause(); audio.currentTime = 0; } catch {}
    });
  },

  stopAllLoopSfx(fadeMs = 90) {
    Object.keys(this.loopChannels).forEach(ch => this.stopLoopSfx(ch, fadeMs));
  },

  // Обновление звука движения каждый тик: при движении играет, при остановке — сразу затухает!
  updateMovementSfx(isMoving, groundType, isBoat = false, isJumping = false) {
    if (!isMoving || isJumping || !this.sfxEnabled || !this.unlocked) {
      this.stopLoopSfx('move', 95);
      return;
    }
    let kind = 'step_grass';
    let vol = 0.58;
    if (isBoat) {
      kind = 'boat';
      vol = 0.65;
    } else if (typeof isMineScene === 'function' && isMineScene()) {
      kind = 'step_mine';
      vol = 0.60;
    } else if (groundType === 4 || groundType === 7) {
      kind = 'step_snow';
      vol = 0.60;
    } else if (groundType === 5) {
      kind = 'step_sand';
      vol = 0.60;
    }
    this.startLoopSfx('move', kind, vol);
  },

  // Короткие/обрезаемые по длительности действия SFX (рубка, удары, меч, лук, бронемашина, еда, посев, сбор)
  playSfx(kind, cooldownMs = 60, volMult = 0.85, maxDurationMs = 520, channel = null) {
    if (!this.sfxEnabled || this.sfxVolume <= 0.005 || document.hidden) return false;
    const now = performance.now();
    if (cooldownMs > 0 && now - (this.lastSfxAt[kind] || 0) < cooldownMs) return true;
    const pool = this.sfxPools[kind];
    if (!Array.isArray(pool) || pool.length === 0) return false;

    const chanKey = channel || kind;
    const prev = this.clippedChannels[chanKey];
    if (prev) {
      if (prev.stopTimer) clearTimeout(prev.stopTimer);
      try { prev.audio.pause(); prev.audio.currentTime = 0; } catch {}
      delete this.clippedChannels[chanKey];
    }

    const url = pool[Math.floor(Math.random() * pool.length)];
    this.lastSfxAt[kind] = now;
    try {
      const audio = new Audio(url);
      const targetVol = this.getTargetSfxVol(volMult);
      audio.volume = targetVol;
      const entry = { audio, stopTimer: null };
      this.clippedChannels[chanKey] = entry;
      audio.play().catch(() => {});

      if (maxDurationMs > 0) {
        entry.stopTimer = setTimeout(() => {
          if (this.clippedChannels[chanKey] === entry) delete this.clippedChannels[chanKey];
          this.fadeAudio(audio, audio.volume || targetVol, 0, 95, () => {
            try { audio.pause(); audio.currentTime = 0; } catch {}
          });
        }, maxDurationMs);
      }
      audio.onended = () => {
        if (entry.stopTimer) clearTimeout(entry.stopTimer);
        if (this.clippedChannels[chanKey] === entry) delete this.clippedChannels[chanKey];
      };
      return true;
    } catch {
      return false;
    }
  },

  // Совместимость со старым вызовом
  playFootstep(groundType, isBoat = false) {
    this.updateMovementSfx(true, groundType, isBoat, false);
  },

  // =========================================================================
  // WEB AUDIO API: ЛЁГКИЙ ЗВУК ПРЫЖКА (WHOOSH) И ТИХИЙ ТАП ПРИЗЕМЛЕНИЯ
  // =========================================================================
  playJumpWhoosh() {
    if (!this.sfxEnabled || this.sfxVolume <= 0.005 || typeof SoundEngine === 'undefined') return;
    SoundEngine.init();
    const ctx = SoundEngine.ctx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const g = ctx.createGain();
      const osc = ctx.createOscillator();
      const flt = ctx.createBiquadFilter();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(430, now + 0.11);
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(1400, now);
      const peak = Math.min(0.35, 0.24 * this.sfxVolume);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(flt); flt.connect(g); g.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.13);
    } catch {}
  },

  playLandTap() {
    if (!this.sfxEnabled || this.sfxVolume <= 0.005 || typeof SoundEngine === 'undefined') return;
    const ctx = SoundEngine.ctx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const g = ctx.createGain();
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(135, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.07);
      const peak = Math.min(0.28, 0.19 * this.sfxVolume);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.085);
    } catch {}
  },

  updateVolumeControlsUI() {
    const mSlider = document.getElementById('musicVolSlider');
    const sSlider = document.getElementById('sfxVolSlider');
    const mPct = document.getElementById('musicVolPct');
    const sPct = document.getElementById('sfxVolPct');
    const mBtn = document.getElementById('btnToggleMusic');
    const sBtn = document.getElementById('btnToggleSfx');
    if (mSlider) mSlider.value = String(Math.round(this.musicVolume * 100));
    if (sSlider) sSlider.value = String(Math.round(this.sfxVolume * 100));
    if (mPct) mPct.textContent = `${Math.round(this.musicVolume * 100)}%`;
    if (sPct) sPct.textContent = `${Math.round(this.sfxVolume * 100)}%`;
    if (mBtn) mBtn.textContent = this.musicEnabled ? '🎵 ON' : '🔇 OFF';
    if (sBtn) sBtn.textContent = this.sfxEnabled ? '🔊 ON' : '🔇 OFF';
    if (typeof updateSoundButtonsUI === 'function') updateSoundButtonsUI();
  },

  init() {
    this.loadPrefs();
    this.fetchManifest();

    const unlock = () => {
      if (!this.unlocked) {
        this.unlocked = true;
        if (typeof SoundEngine !== 'undefined') SoundEngine.init();
        this.syncToSoundEngine();
        this.syncSceneBgm();
      }
    };
    ['pointerdown', 'touchstart', 'mousedown', 'keydown'].forEach(ev => {
      window.addEventListener(ev, unlock, { passive: true, capture: true });
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.wasPlayingBeforeHide = Boolean(this.activeBgmAudio && !this.activeBgmAudio.paused);
        this.stopAllLoopSfx(40);
        if (this.activeBgmAudio) {
          try { this.activeBgmAudio.pause(); } catch {}
        }
        if (typeof SoundEngine !== 'undefined' && SoundEngine.ctx && SoundEngine.ctx.state === 'running') {
          SoundEngine.ctx.suspend().catch(() => {});
        }
      } else {
        if (typeof SoundEngine !== 'undefined' && SoundEngine.ctx && (this.musicEnabled || this.sfxEnabled)) {
          SoundEngine.ctx.resume().catch(() => {});
        }
        if (this.wasPlayingBeforeHide && this.musicEnabled && this.activeBgmAudio) {
          this.activeBgmAudio.volume = this.getTargetMusicVol();
          this.activeBgmAudio.play().catch(() => {});
        }
      }
    });

    // Точная привязка всех SFX с ограничением длительности под удар/действие
    if (typeof SoundEngine !== 'undefined') {
      const bindClip = (fnName, sfxKey, maxMs, cd = 70, ch = null) => {
        const orig = SoundEngine[fnName];
        if (typeof orig !== 'function') return;
        SoundEngine[fnName] = function (...args) {
          if (!SoundManager.sfxEnabled) return;
          if (SoundManager.playSfx(sfxKey, cd, 0.85, maxMs, ch)) return;
          return orig.apply(this, args);
        };
      };
      bindClip('playHitWood', 'hit_tree', 380, 75, 'gather');
      bindClip('playHitStone', 'hit_stone', 380, 75, 'gather');
      bindClip('playHitAnimal', 'hit_mob', 360, 80, 'combat');
      bindClip('playBowShot', 'bow', 420, 80, 'ranged');
      SoundEngine.playJump = function () {
        SoundManager.playJumpWhoosh();
      };
    }
  }
};

window.addEventListener('DOMContentLoaded', () => SoundManager.init());
