// =========================================================================
// SOUND_MANAGER.JS — ЦЕНТРАЛИЗОВАННЫЙ МЕНЕДЖЕР ЗВУКА И МУЗЫКИ (sounds/)
// Автопривязка .mp3/.ogg/.wav из /api/media-manifest + раздельные ползунки Музыки и SFX
// Разблокировка аудио по первому тапу + автопауза при сворачивании Mini App (visibilitychange)
// =========================================================================

const SOUND_PREFS_KEY = 'valley_chronicles_sound_prefs_v2';

const SoundManager = {
  musicVolume: 0.45,
  sfxVolume: 0.70,
  musicEnabled: true,
  sfxEnabled: true,
  manifestLoaded: false,
  bgmFiles: { base: null, mine: null, battle: null },
  sfxFiles: {},
  activeBgmKey: null,
  activeBgmAudio: null,
  bgmCache: {},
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

  bindSoundFiles(fileList) {
    if (!Array.isArray(fileList)) return;
    fileList.forEach(fname => {
      const low = fname.toLowerCase();
      const url = `sounds/${fname}`;
      if (low.includes('bgm_mine') || low.includes('mine_music') || low.includes('ambient_mine')) {
        this.bgmFiles.mine = url;
      } else if (low.includes('bgm_battle') || low.includes('battle_music') || low.includes('boss_music') || low.includes('raid_music')) {
        this.bgmFiles.battle = url;
      } else if (low.includes('bgm_base') || low.includes('bgm_valley') || low.includes('ambient') || low.includes('music')) {
        if (!this.bgmFiles.base) this.bgmFiles.base = url;
      } else if (low.includes('step') || low.includes('footstep') || low.includes('walk')) {
        this.sfxFiles.step = url;
      } else if (low.includes('pickaxe') || low.includes('mine') || low.includes('stone') || low.includes('drill')) {
        this.sfxFiles.pickaxe = url;
      } else if (low.includes('axe') || low.includes('wood') || low.includes('chop')) {
        this.sfxFiles.axe = url;
      } else if (low.includes('build') || low.includes('hammer') || low.includes('construct')) {
        this.sfxFiles.build = url;
      } else if (low.includes('furnace') || low.includes('fire') || low.includes('coal')) {
        this.sfxFiles.furnace = url;
      } else if (low.includes('attack') || low.includes('sword') || low.includes('hit') || low.includes('shoot') || low.includes('bow')) {
        this.sfxFiles.attack = url;
      } else if (low.includes('reward') || low.includes('chest') || low.includes('coin') || low.includes('level')) {
        this.sfxFiles.reward = url;
      } else if (low.includes('click') || low.includes('button') || low.includes('ui')) {
        this.sfxFiles.click = url;
      }
    });
    if (this.unlocked) this.syncSceneBgm();
  },

  syncToSoundEngine() {
    if (typeof SoundEngine === 'undefined') return;
    const anyOn = this.musicEnabled || this.sfxEnabled;
    SoundEngine.enabled = anyOn;
    if (SoundEngine.ctx) {
      const now = SoundEngine.ctx.currentTime;
      if (SoundEngine.ambientGain) {
        const musGain = this.musicEnabled ? (0.14 * this.musicVolume) : 0;
        SoundEngine.ambientGain.gain.setTargetAtTime(musGain, now, 0.04);
      }
      if (SoundEngine.sfxGain) {
        const sfxG = this.sfxEnabled ? (0.32 * this.sfxVolume) : 0;
        SoundEngine.sfxGain.gain.setTargetAtTime(sfxG, now, 0.03);
      }
      if (SoundEngine.alertGain) {
        const alG = this.sfxEnabled ? (0.22 * this.sfxVolume) : 0;
        SoundEngine.alertGain.gain.setTargetAtTime(alG, now, 0.03);
      }
    }
    if (this.activeBgmAudio) {
      this.activeBgmAudio.volume = Math.max(0, Math.min(1, this.musicVolume * 0.65));
      this.activeBgmAudio.muted = !this.musicEnabled;
      if (!this.musicEnabled && !this.activeBgmAudio.paused) {
        try { this.activeBgmAudio.pause(); } catch {}
      } else if (this.musicEnabled && this.unlocked && !document.hidden && this.activeBgmAudio.paused) {
        this.activeBgmAudio.play().catch(() => {});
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
    if (this.sfxEnabled) this.playSfx('click');
  },

  playBgm(kind = 'base') {
    const targetUrl = this.bgmFiles[kind] || this.bgmFiles.base;
    if (!targetUrl) return;
    if (this.activeBgmKey === kind && this.activeBgmAudio) {
      if (this.musicEnabled && this.unlocked && !document.hidden && this.activeBgmAudio.paused) {
        this.activeBgmAudio.play().catch(() => {});
      }
      return;
    }
    if (this.activeBgmAudio) {
      try { this.activeBgmAudio.pause(); } catch {}
    }
    if (!this.bgmCache[targetUrl]) {
      const a = new Audio(targetUrl);
      a.loop = true;
      a.preload = 'auto';
      this.bgmCache[targetUrl] = a;
    }
    this.activeBgmKey = kind;
    this.activeBgmAudio = this.bgmCache[targetUrl];
    this.activeBgmAudio.volume = Math.max(0, Math.min(1, this.musicVolume * 0.65));
    this.activeBgmAudio.muted = !this.musicEnabled;
    if (this.musicEnabled && this.unlocked && !document.hidden) {
      this.activeBgmAudio.play().catch(() => {});
    }
  },

  syncSceneBgm() {
    if (typeof state === 'undefined') return;
    const isBattle = Boolean((state.activeRaidEnemies && state.activeRaidEnemies.length > 0) || state.activePanel === 'boss' || state.activePanel === 'citadel');
    if (isBattle) this.playBgm('battle');
    else if (typeof isMineScene === 'function' && isMineScene()) this.playBgm('mine');
    else this.playBgm('base');
  },

  playSfx(kind) {
    if (!this.sfxEnabled || this.sfxVolume <= 0.005) return false;
    const url = this.sfxFiles[kind];
    if (url) {
      try {
        const a = new Audio(url);
        a.volume = Math.max(0, Math.min(1, this.sfxVolume * 0.8));
        a.play().catch(() => {});
        return true;
      } catch {}
    }
    return false;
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

    // Автопауза при сворачивании Telegram Mini App / переключении вкладки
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
          this.activeBgmAudio.play().catch(() => {});
        }
      }
    });

    // Патчим методы SoundEngine, чтобы внешние файлы из sounds/ имели приоритет над Web Audio синтезатором
    if (typeof SoundEngine !== 'undefined') {
      const bindProxy = (fnName, sfxKey) => {
        const orig = SoundEngine[fnName];
        if (typeof orig !== 'function') return;
        SoundEngine[fnName] = function (...args) {
          if (!SoundManager.sfxEnabled) return;
          if (SoundManager.playSfx(sfxKey)) return;
          return orig.apply(this, args);
        };
      };
      bindProxy('playClick', 'click');
      bindProxy('playMenuOpen', 'click');
      bindProxy('playBuild', 'build');
      bindProxy('playCraft', 'reward');
      bindProxy('playHitWood', 'axe');
      bindProxy('playHitStone', 'pickaxe');
      bindProxy('playHitAnimal', 'attack');
      bindProxy('playBowShot', 'attack');
    }
  }
};

window.addEventListener('DOMContentLoaded', () => SoundManager.init());
