// =========================================================================
// SOUND_MANAGER.JS — ЦЕНТРАЛИЗОВАННЫЙ МЕНЕДЖЕР МУЗЫКИ И SFX (sounds/)
// Плейлисты локаций + shuffle без повторов + плавный crossfade + быстрый fade боя
// + все 19 новых SFX из папки sounds/ + автопауза при сворачивании Mini App
// =========================================================================

const SOUND_PREFS_KEY = 'valley_chronicles_sound_prefs_v3';

const SoundManager = {
  musicVolume: 0.45,
  sfxVolume: 0.70,
  musicEnabled: true,
  sfxEnabled: true,
  manifestLoaded: false,

  // Плейлисты фоновой музыки по локациям (подключают все новые треки из sounds/)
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

  // Все 19 SFX из sounds/ (поддерживаются массивы вариантов для разнообразия)
  sfxPools: {
    step_grass: ['sounds/sfx_walking_grass.mp3'],
    step_mine: ['sounds/sfx_walking_mine.mp3'],
    step_sand: ['sounds/sfx_walking_sand.mp3'],
    step_snow: ['sounds/sfx_walking_snow.mp3'],
    boat: ['sounds/sfx_swim_boat.mp3'],
    hit_tree: ['sounds/sfx_hit_tree.mp3'],
    hit_bush: ['sounds/sfx_hit_bush.mp3'],
    hit_stone: ['sounds/sfx_hit_stone_one.mp3', 'sounds/sfx_hit_stone_two.mp3'],
    hit_ore: ['sounds/sfx_hit_ore.mp3'],
    hit_mob: ['sounds/sfx_hit_mobe_one.mp3', 'sounds/sfx_hit_mobe_two.mp3'],
    sword: ['sounds/sfx_sword_fight.mp3'],
    bow: ['sounds/sfx_bow_shot.mp3'],
    armored_shot: ['sounds/sfx_armored_car_shot.mp3'],
    eat: ['sounds/sfx_eating.mp3'],
    furnace: ['sounds/sfx_furnace.mp3'],
    harvest: ['sounds/sfx_harvesting.mp3'],
    sow: ['sounds/sfx_sowing_seeds.mp3']
  },

  activeBgmKey: null,
  activeBgmUrl: null,
  activeBgmAudio: null,
  lastTrackByPlaylist: {},
  fadeTimers: new Set(),
  lastFootstepAt: 0,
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
      if (low.startsWith('bgm_battle') || low.includes('battle_music') || low.includes('boss_music') || low.includes('raid_music')) {
        this.addUnique(this.bgmPlaylists.battle, url);
      } else if (low.includes('bgm_mine_3') || low.includes('mine_deep')) {
        this.addUnique(this.bgmPlaylists.mine_deep, url);
      } else if (low.includes('bgm_mine')) {
        this.addUnique(this.bgmPlaylists.mine_shallow, url);
      } else if (low.startsWith('bgm_main') || low.startsWith('bgm_base') || low.startsWith('bgm_valley') || low.includes('ambient')) {
        this.addUnique(this.bgmPlaylists.base, url);
      } else if (low.includes('walking_grass')) {
        this.addUnique(this.sfxPools.step_grass, url);
      } else if (low.includes('walking_mine')) {
        this.addUnique(this.sfxPools.step_mine, url);
      } else if (low.includes('walking_sand')) {
        this.addUnique(this.sfxPools.step_sand, url);
      } else if (low.includes('walking_snow')) {
        this.addUnique(this.sfxPools.step_snow, url);
      } else if (low.includes('swim_boat')) {
        this.addUnique(this.sfxPools.boat, url);
      } else if (low.includes('hit_tree')) {
        this.addUnique(this.sfxPools.hit_tree, url);
      } else if (low.includes('hit_bush')) {
        this.addUnique(this.sfxPools.hit_bush, url);
      } else if (low.includes('hit_stone')) {
        this.addUnique(this.sfxPools.hit_stone, url);
      } else if (low.includes('hit_ore')) {
        this.addUnique(this.sfxPools.hit_ore, url);
      } else if (low.includes('hit_mobe') || low.includes('hit_mob')) {
        this.addUnique(this.sfxPools.hit_mob, url);
      } else if (low.includes('sword')) {
        this.addUnique(this.sfxPools.sword, url);
      } else if (low.includes('bow')) {
        this.addUnique(this.sfxPools.bow, url);
      } else if (low.includes('armored_car')) {
        this.addUnique(this.sfxPools.armored_shot, url);
      } else if (low.includes('eating')) {
        this.addUnique(this.sfxPools.eat, url);
      } else if (low.includes('furnace')) {
        this.addUnique(this.sfxPools.furnace, url);
      } else if (low.includes('harvest')) {
        this.addUnique(this.sfxPools.harvest, url);
      } else if (low.includes('sowing')) {
        this.addUnique(this.sfxPools.sow, url);
      }
    });
    if (this.unlocked) this.syncSceneBgm();
  },

  getTargetMusicVol() {
    return this.musicEnabled ? Math.max(0, Math.min(1, this.musicVolume * 0.62)) : 0;
  },

  syncToSoundEngine() {
    if (typeof SoundEngine !== 'undefined') {
      const anyOn = this.musicEnabled || this.sfxEnabled;
      SoundEngine.enabled = anyOn;
      if (SoundEngine.ctx) {
        const now = SoundEngine.ctx.currentTime;
        if (SoundEngine.ambientGain) {
          // Если играет MP3-музыка, синтетический эмбиент держим на 0, чтобы не смешивать
          const hasMp3Bgm = Boolean(this.activeBgmAudio && !this.activeBgmAudio.paused);
          const musGain = (this.musicEnabled && !hasMp3Bgm) ? (0.10 * this.musicVolume) : 0;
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
  },

  // Случайный трек из плейлиста без повтора одного и того же трека подряд!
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
    const steps = Math.max(4, Math.round(durationMs / 35));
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
    }, 35);
    this.fadeTimers.add(iv);
  },

  playBgm(kind = 'base', forceNextTrack = false) {
    const playlist = this.bgmPlaylists[kind] || this.bgmPlaylists.base;
    if (!playlist || playlist.length === 0) return;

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
    // Мгновенное затухание боевой музыки при окончании боя (250мс), иначе плавный crossfade (750мс)
    const fadeOutMs = wasBattle ? 240 : 750;
    const fadeInMs = wasBattle ? 480 : 750;

    if (prevAudio) {
      const startVol = prevAudio.volume || 0;
      prevAudio.onended = null;
      this.fadeAudio(prevAudio, startVol, 0, fadeOutMs, () => {
        try { prevAudio.pause(); prevAudio.currentTime = 0; } catch {}
      });
    }

    const audio = new Audio(nextUrl);
    audio.preload = 'auto';
    audio.loop = playlist.length <= 1;
    audio.muted = !this.musicEnabled;
    audio.volume = 0;

    // Когда трек заканчивается — плавно запускаем следующий случайный трек из этого же плейлиста!
    audio.onended = () => {
      if (this.activeBgmAudio === audio && this.activeBgmKey === kind) {
        this.playBgm(kind, true);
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
    const hasHostileCombat = Boolean(
      (state.activeRaidEnemies && state.activeRaidEnemies.length > 0) ||
      state.activePanel === 'boss' ||
      state.activePanel === 'citadel'
    );
    if (hasHostileCombat) {
      this.playBgm('battle');
    } else if (typeof isMineScene === 'function' && isMineScene()) {
      const fl = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getCurrentMineFloorNum() : 1;
      this.playBgm(fl >= 3 ? 'mine_deep' : 'mine_shallow');
    } else {
      this.playBgm('base');
    }
  },

  playSfx(kind, cooldownMs = 60, volMult = 0.78) {
    if (!this.sfxEnabled || this.sfxVolume <= 0.005) return false;
    const now = performance.now();
    if (cooldownMs > 0 && now - (this.lastSfxAt[kind] || 0) < cooldownMs) return true;
    const pool = this.sfxPools[kind];
    if (Array.isArray(pool) && pool.length > 0) {
      const url = pool[Math.floor(Math.random() * pool.length)];
      this.lastSfxAt[kind] = now;
      try {
        const a = new Audio(url);
        a.volume = Math.max(0, Math.min(1, this.sfxVolume * volMult));
        a.play().catch(() => {});
        return true;
      } catch {}
    }
    return false;
  },

  playFootstep(groundType, isBoat = false) {
    if (!this.sfxEnabled || !this.unlocked || this.sfxVolume <= 0.005) return;
    const now = performance.now();
    const interval = isBoat ? 680 : 390;
    if (now - this.lastFootstepAt < interval) return;
    this.lastFootstepAt = now;
    if (isBoat) {
      this.playSfx('boat', 500, 0.42);
    } else if (typeof isMineScene === 'function' && isMineScene()) {
      this.playSfx('step_mine', 320, 0.34);
    } else if (groundType === 4 || groundType === 7) {
      this.playSfx('step_snow', 320, 0.34);
    } else if (groundType === 5) {
      this.playSfx('step_sand', 320, 0.34);
    } else {
      this.playSfx('step_grass', 320, 0.30);
    }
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

    // Привязываем все реальные SFX из sounds/ к вызовам SoundEngine
    if (typeof SoundEngine !== 'undefined') {
      const bindProxy = (fnName, sfxKey, cd = 60) => {
        const orig = SoundEngine[fnName];
        if (typeof orig !== 'function') return;
        SoundEngine[fnName] = function (...args) {
          if (!SoundManager.sfxEnabled) return;
          if (SoundManager.playSfx(sfxKey, cd)) return;
          return orig.apply(this, args);
        };
      };
      bindProxy('playHitWood', 'hit_tree', 70);
      bindProxy('playHitStone', 'hit_stone', 70);
      bindProxy('playHitAnimal', 'hit_mob', 80);
      bindProxy('playBowShot', 'bow', 80);
    }
  }
};

window.addEventListener('DOMContentLoaded', () => SoundManager.init());
