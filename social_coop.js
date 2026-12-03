// =========================================================================
// SOCIAL_COOP.JS — КООПЕРАТИВ ДО 3 ДРУЗЕЙ, ДРУЗЬЯ ПО #ID, ЛИЧНЫЕ СМС И ПОДАРКИ
// =========================================================================

const SocialCoop = {
  // === CO-OP STATE ===
  roomCode: null,
  isHost: false,
  isGuest: false,
  hostUserId: null,
  hostName: '',
  members: [],
  remotePeers: {}, // userId -> { userId, name, x, y, tx, ty, facingLeft, anim, tool, scene, lastAt }
  savedOwnWorld: null,
  lastStateEmitAt: 0,
  mapSyncInterval: null,

  // === FRIENDS & DM STATE ===
  activeCoopTab: 'room', // 'room' | 'friends'
  friendsData: null,
  activeDmFriendId: null,
  activeDmFriendName: '',
  dmMessages: [],

  switchCoopTab(tab = 'room') {
    this.activeCoopTab = tab === 'friends' ? 'friends' : 'room';
    document.querySelectorAll('#coopPanel .coop-hub-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === this.activeCoopTab);
    });
    if (this.activeCoopTab === 'friends') {
      this.refreshFriends();
      this.renderFriendsPanel('coopPanelBody');
    } else {
      this.renderCoopPanel();
    }
  },

  bindSocketEvents(socket) {
    if (!socket || socket.__socialCoopBound) return;
    socket.__socialCoopBound = true;

    socket.on('coop:members', data => {
      if (!data) return;
      this.members = Array.isArray(data.members) ? data.members : [];
      if (data.hostUserId) this.hostUserId = data.hostUserId;
      if (data.hostName) this.hostName = data.hostName;
      const activeIds = new Set(this.members.map(m => m.userId));
      Object.keys(this.remotePeers).forEach(uid => {
        if (!activeIds.has(uid)) delete this.remotePeers[uid];
      });
      this.updateCoopCornerHud();
      if (state?.activePanel === 'coop') this.renderCoopPanel();
    });

    socket.on('coop:peerState', p => {
      if (!p || !p.userId || p.userId === OnlineClient?.auth?.userId) return;
      const cur = this.remotePeers[p.userId];
      if (!cur) {
        this.remotePeers[p.userId] = {
          ...p,
          tx: p.x, ty: p.y,
          lastAt: Date.now()
        };
      } else {
        cur.name = p.name || cur.name;
        cur.tx = p.x;
        cur.ty = p.y;
        cur.facingLeft = Boolean(p.facingLeft);
        cur.anim = p.anim || 'idle';
        cur.tool = p.tool || 'axe';
        cur.scene = p.scene || 'world';
        cur.equippedArmor = p.equippedArmor || 'none';
        cur.equippedHelmet = p.equippedHelmet || 'none';
        cur.equippedHorseArmor = p.equippedHorseArmor || 'none';
        cur.activeHorseSkin = p.activeHorseSkin || 'default';
        cur.isMounted = Boolean(p.isMounted);
        cur.activeMount = p.activeMount || null;
        cur.hasSaddle = Boolean(p.hasSaddle);
        cur.lastAt = Date.now();
      }
    });

    socket.on('coop:peerLeft', ev => {
      if (ev?.userId) delete this.remotePeers[ev.userId];
    });

    socket.on('coop:mapUpdated', data => {
      if (this.isGuest && data?.mapSnapshot) {
        this.applyGuestMapSnapshot(data.mapSnapshot, data.worldSeed || null);
      }
    });

    // Мгновенная синхронизация всех мутаций карты/Шахты между игроками в комнате!
    socket.on('coop:worldEvent', ev => {
      if (!ev || !ev.kind) return;
      const scKey = ev.scene || 'world';
      const sc = typeof scenes !== 'undefined' ? scenes[scKey] : null;

      if (ev.kind === 'res_hit' && sc && Array.isArray(sc.resources)) {
        const r = sc.resources.find(x => x.uid === ev.uid || (x.tx === ev.tx && x.ty === ev.ty));
        if (r && typeof ev.hp === 'number') r.hp = ev.hp;
      } else if (ev.kind === 'res_destroy' && sc && Array.isArray(sc.resources)) {
        const idx = sc.resources.findIndex(x => x.uid === ev.uid || (x.tx === ev.tx && x.ty === ev.ty));
        if (idx !== -1) sc.resources.splice(idx, 1);
      } else if (ev.kind === 'cave_in' && sc && Array.isArray(sc.resources) && ev.node) {
        if (!sc.resources.some(x => x.tx === ev.node.tx && x.ty === ev.node.ty)) {
          sc.resources.push({ ...ev.node });
        }
      } else if (ev.kind === 'chest_update' && ev.chestUid && typeof state !== 'undefined') {
        if (!state.chestStorage) state.chestStorage = {};
        state.chestStorage[ev.chestUid] = { ...(ev.contents || {}) };
        if (state.activeChestUid === ev.chestUid && typeof renderChestAndInventoryUI === 'function') {
          renderChestAndInventoryUI();
        }
      } else if (ev.kind === 'crop_update' && typeof state !== 'undefined' && Array.isArray(ev.crops)) {
        state.crops = ev.crops.map(c => ({ ...c }));
      }
    });

    socket.on('coop:closed', () => {
      if (this.isGuest) {
        this.restoreOwnWorldAfterCoop();
        addFloatingText(player.x, player.y - 54, t('coop.host_closed'), '#fbbf24');
      }
      this.resetCoopClientState();
    });

    socket.on('coop:hostAction', ev => {
      if (!this.isHost || !ev) return;
      if (ev.kind === 'help_build' && ev.targetUid) {
        const b = scenes.world.buildings.find(x => x.uid === ev.targetUid);
        if (b && b.buildFinishAt && b.buildFinishAt > Date.now()) {
          b.buildFinishAt = Math.max(Date.now(), b.buildFinishAt - (ev.reduceSec || 600) * 1000);
          addFloatingText(player.x, player.y - 54, t('coop.helped_build_toast', { name: ev.helperName }), '#4ade80');
          if (typeof completeFinishedConstructions === 'function') completeFinishedConstructions();
          if (typeof saveGameProgress === 'function') saveGameProgress(false);
          this.pushHostMapSnapshot();
        }
      } else if ((ev.kind === 'chop' || ev.kind === 'mine') && ev.rewardRes) {
        Object.entries(ev.rewardRes).forEach(([k, v]) => {
          if (typeof addCappedResource === 'function') addCappedResource(k, v);
          else state[k] = (state[k] || 0) + v;
        });
        if (ev.targetUid) {
          const idx = scenes.world.resources.findIndex(r => r.uid === ev.targetUid);
          if (idx !== -1) scenes.world.resources.splice(idx, 1);
        }
        addFloatingText(player.x, player.y - 48, `🤝 ${ev.helperName}`, '#6ee7b7');
        if (typeof updateHUD === 'function') updateHUD();
        this.pushHostMapSnapshot();
      } else if (ev.kind === 'hit_enemy' && ev.targetUid) {
        const rIdx = (state.activeRaidEnemies || []).findIndex(e => e.uid === ev.targetUid);
        if (rIdx !== -1 && typeof damageRaidEnemy === 'function') {
          damageRaidEnemy(rIdx, ev.dmg || 8, null, false);
        } else {
          const tIdx = (state.tribeUnits || []).findIndex(u => u.uid === ev.targetUid);
          if (tIdx !== -1) {
            state.tribeUnits[tIdx].hp -= (ev.dmg || 8);
            if (state.tribeUnits[tIdx].hp <= 0 && typeof handleTribeUnitDefeated === 'function') handleTribeUnitDefeated(tIdx);
          }
        }
        this.pushHostMapSnapshot();
      }
    });

    // Friends, DM & Gifts realtime notifications
    socket.on('friend:request', ev => {
      addFloatingText(player.x, player.y - 54, t('friends.req_toast', { name: ev?.fromName || '' }), '#93c5fd');
      this.refreshFriends();
    });

    socket.on('friend:updated', () => {
      this.refreshFriends();
    });

    socket.on('friend:gift', ev => {
      addFloatingText(player.x, player.y - 56, t('friends.gift_received_toast', { name: ev?.senderName || '' }), '#fde047');
      this.refreshFriends();
    });

    socket.on('dm:message', msg => {
      if (!msg) return;
      const myId = OnlineClient?.auth?.userId;
      const otherId = msg.sender_id === myId ? msg.receiver_id : msg.sender_id;
      const isFriendsOpen = state?.activePanel === 'friends' || (state?.activePanel === 'coop' && this.activeCoopTab === 'friends');
      if (isFriendsOpen && this.activeDmFriendId === otherId) {
        if (!this.dmMessages.some(m => m.id === msg.id)) {
          this.dmMessages.push(msg);
          this.renderFriendsPanel();
          const log = document.getElementById('dmChatLog');
          if (log) log.scrollTop = log.scrollHeight;
        }
      } else if (msg.sender_id !== myId) {
        addFloatingText(player.x, player.y - 54, `💬 ${msg.sender_name}: ${msg.text.slice(0, 28)}`, '#93c5fd');
        this.refreshFriends();
      }
    });
  },

  emitWorldEvent(kind, data = {}) {
    if (!this.roomCode || !OnlineClient?.socket) return;
    OnlineClient.socket.emit('coop:worldEvent', {
      kind,
      scene: data.scene || state?.scene || 'world',
      ...data
    });
  },

  buildHostMapSnapshot() {
    return {
      worldSeed: state.worldSeed || 133742,
      buildings: (scenes.world.buildings || []).slice(0, 140).map(b => ({ ...b })),
      crops: (state.crops || []).slice(0, 100).map(c => ({ ...c })),
      resources: (scenes.world.resources || []).filter(r => r.tx >= 170 && r.tx <= 250 && r.ty >= 115 && r.ty <= 190).slice(0, 200).map(r => ({ ...r })),
      raidEnemies: (state.activeRaidEnemies || []).map(e => ({ uid: e.uid, sprite: e.sprite, name: e.name, x: e.x, y: e.y, hp: e.hp, maxHp: e.maxHp, isBoss: e.isBoss })),
      hostName: state.playerName
    };
  },

  pushHostMapSnapshot() {
    if (!this.isHost || !OnlineClient?.socket) return;
    OnlineClient.socket.emit('coop:mapSync', { mapSnapshot: this.buildHostMapSnapshot() });
  },

  applyCoopWorldDeltas(removedList, extraList, chestUpdates) {
    if (Array.isArray(removedList)) {
      removedList.forEach(entry => {
        const [scKey, uid] = String(entry).split(':');
        const sc = scenes[scKey];
        if (sc && Array.isArray(sc.resources)) {
          const idx = sc.resources.findIndex(r => r.uid === uid);
          if (idx !== -1) sc.resources.splice(idx, 1);
        }
      });
    }
    if (Array.isArray(extraList)) {
      extraList.forEach(item => {
        const sc = scenes[item.scene || 'world'];
        if (sc && Array.isArray(sc.resources) && !sc.resources.some(r => r.tx === item.tx && r.ty === item.ty)) {
          sc.resources.push({ ...item });
        }
      });
    }
    if (chestUpdates && typeof chestUpdates === 'object') {
      Object.entries(chestUpdates).forEach(([cid, contents]) => {
        state.chestStorage[cid] = { ...contents };
      });
    }
  },

  applyGuestMapSnapshot(snap, explicitSeed = null) {
    if (!snap || typeof scenes === 'undefined' || !scenes.world) return;
    const hostSeed = explicitSeed || snap.worldSeed;
    let seedChanged = false;
    if (hostSeed && this.activeHostSeed !== hostSeed) {
      seedChanged = true;
      this.activeHostSeed = hostSeed;
      if (typeof generateWorldScene === 'function') generateWorldScene(hostSeed);
      if (typeof generateMineFloor === 'function') {
        generateMineFloor('mine1', 1, hostSeed);
        generateMineFloor('mine2', 2, hostSeed);
        generateMineFloor('mine3', 3, hostSeed);
        generateMineFloor('mine4', 4, hostSeed);
        generateMineFloor('mine5', 5, hostSeed);
      }
    }
    // Diff-merge по стабильным uid без полной пересоздачи массивов и БЕЗ перерисовки terrain-чанков на каждом тике (0 мерцания!)
    if (Array.isArray(snap.buildings)) {
      const curMap = new Map((scenes.world.buildings || []).map(b => [b.uid, b]));
      scenes.world.buildings = snap.buildings.map(b => {
        const existing = curMap.get(b.uid);
        return existing ? Object.assign(existing, b) : { ...b };
      });
    }
    if (Array.isArray(snap.crops)) {
      const cropMap = new Map((state.crops || []).map(c => [`${c.tx},${c.ty}`, c]));
      state.crops = snap.crops.map(c => {
        const existing = cropMap.get(`${c.tx},${c.ty}`);
        return existing ? Object.assign(existing, c) : { ...c };
      });
    }
    if (Array.isArray(snap.resources)) {
      const outer = (scenes.world.resources || []).filter(r => !(r.tx >= 170 && r.tx <= 250 && r.ty >= 115 && r.ty <= 190));
      const innerMap = new Map((scenes.world.resources || []).map(r => [r.uid || `${r.tx},${r.ty}`, r]));
      const mergedInner = snap.resources.map(r => {
        const existing = innerMap.get(r.uid || `${r.tx},${r.ty}`);
        return existing ? Object.assign(existing, r) : { ...r };
      });
      scenes.world.resources = [...outer, ...mergedInner];
    }
    if (Array.isArray(snap.raidEnemies)) {
      const eMap = new Map((state.activeRaidEnemies || []).map(e => [e.uid, e]));
      state.activeRaidEnemies = snap.raidEnemies.map(e => {
        const ex = eMap.get(e.uid);
        if (ex) {
          ex.hp = e.hp; ex.maxHp = e.maxHp;
          ex.x += (e.x - ex.x) * 0.45;
          ex.y += (e.y - ex.y) * 0.45;
          return ex;
        }
        return { ...e, isRaidEnemy: true, speed: 1.8, dmg: 0.6 };
      });
    }
    if (seedChanged && typeof invalidateTerrainChunks === 'function') invalidateTerrainChunks();
  },

  restoreOwnWorldAfterCoop() {
    if (!this.savedOwnWorld) return;
    const own = this.savedOwnWorld;
    this.activeHostSeed = null;
    if (own.worldSeed) state.worldSeed = own.worldSeed;
    if (own.mineFloors) {
      Object.entries(own.mineFloors).forEach(([k, v]) => { scenes[k] = v; });
    }
    scenes.world.buildings = own.buildings;
    scenes.world.resources = own.resources;
    state.crops = own.crops;
    state.activeRaidEnemies = own.raidEnemies;
    state.scene = 'world';
    player.x = own.px;
    player.y = own.py;
    this.savedOwnWorld = null;
    if (typeof syncSceneBodyClasses === 'function') syncSceneBodyClasses();
    if (typeof invalidateTerrainChunks === 'function') invalidateTerrainChunks();
    if (typeof snapCameraToScene === 'function') snapCameraToScene();
    if (typeof updateHUD === 'function') updateHUD();
  },

  resetCoopClientState() {
    this.roomCode = null;
    this.isHost = false;
    this.isGuest = false;
    this.hostUserId = null;
    this.hostName = '';
    this.members = [];
    this.remotePeers = {};
    if (this.mapSyncInterval) { clearInterval(this.mapSyncInterval); this.mapSyncInterval = null; }
    this.updateCoopCornerHud();
    if (state?.activePanel === 'coop') this.renderCoopPanel();
  },

  createCoopRoom() {
    if (!OnlineClient?.connected || !OnlineClient.socket) {
      addFloatingText(player.x, player.y - 44, t('online.need_server'), '#fbbf24');
      return;
    }
    this.bindSocketEvents(OnlineClient.socket);
    OnlineClient.socket.emit('coop:create', {
      x: player.x,
      y: player.y,
      worldSeed: state.worldSeed || 133742,
      mapSnapshot: this.buildHostMapSnapshot()
    }, res => {
      if (!res?.ok) {
        addFloatingText(player.x, player.y - 44, res?.error || 'Error', '#f87171');
        return;
      }
      this.roomCode = res.code;
      this.isHost = true;
      this.isGuest = false;
      this.hostUserId = res.hostUserId;
      this.hostName = res.hostName;
      this.members = res.members || [];
      if (this.mapSyncInterval) clearInterval(this.mapSyncInterval);
      this.mapSyncInterval = setInterval(() => this.pushHostMapSnapshot(), 2500);
      SoundEngine.playCraft();
      addFloatingText(player.x, player.y - 50, t('coop.created_toast', { code: res.code }), '#4ade80');
      this.updateCoopCornerHud();
      this.renderCoopPanel();
    });
  },

  joinCoopRoom(explicitCode = null) {
    if (!OnlineClient?.connected || !OnlineClient.socket) {
      addFloatingText(player.x, player.y - 44, t('online.need_server'), '#fbbf24');
      return;
    }
    const raw = explicitCode || document.getElementById('coopCodeInput')?.value || '';
    const code = raw.trim().toUpperCase();
    if (!code) {
      addFloatingText(player.x, player.y - 44, t('coop.enter_code'), '#fbbf24');
      return;
    }
    this.bindSocketEvents(OnlineClient.socket);
    if (typeof saveGameProgress === 'function') saveGameProgress(false);

    OnlineClient.socket.emit('coop:join', { code, x: 210.5 * TILE_W, y: 152.8 * TILE_H }, res => {
      if (!res?.ok) {
        addFloatingText(player.x, player.y - 44, res?.error || t('coop.not_found'), '#f87171');
        return;
      }
      if (!this.savedOwnWorld) {
        this.savedOwnWorld = {
          worldSeed: state.worldSeed || 133742,
          buildings: (scenes.world.buildings || []).map(b => ({ ...b })),
          resources: (scenes.world.resources || []).map(r => ({ ...r })),
          crops: (state.crops || []).map(c => ({ ...c })),
          raidEnemies: (state.activeRaidEnemies || []).map(e => ({ ...e })),
          mineFloors: {
            mine1: scenes.mine1,
            mine2: scenes.mine2,
            mine3: scenes.mine3,
            mine4: scenes.mine4,
            mine5: scenes.mine5
          },
          px: player.x,
          py: player.y
        };
      }
      this.roomCode = res.code;
      this.isHost = res.hostUserId === OnlineClient.auth?.userId;
      this.isGuest = !this.isHost;
      this.hostUserId = res.hostUserId;
      this.hostName = res.hostName || '';
      this.members = res.members || [];
      if (this.isGuest && res.mapSnapshot) {
        state.scene = 'world';
        this.applyGuestMapSnapshot(res.mapSnapshot, res.worldSeed || null);
        this.applyCoopWorldDeltas(res.removedResources, res.extraResources, res.chestUpdates);
        const sp = getSafeBaseSpawnPoint(2);
        player.x = sp.x;
        player.y = sp.y;
        if (typeof snapCameraToScene === 'function') snapCameraToScene();
      }
      SoundEngine.playJump();
      togglePanel(null);
      addFloatingText(player.x, player.y - 52, t('coop.joined_toast', { host: this.hostName, code: res.code }), '#6ee7b7');
      this.updateCoopCornerHud();
    });
  },

  leaveCoopRoom() {
    if (OnlineClient?.socket) {
      OnlineClient.socket.emit('coop:leave', {}, () => {});
    }
    if (this.isGuest) {
      this.restoreOwnWorldAfterCoop();
      addFloatingText(player.x, player.y - 50, t('coop.returned_toast'), '#93c5fd');
    }
    this.resetCoopClientState();
  },

  copyCoopCode() {
    if (!this.roomCode) return;
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(this.roomCode).catch(() => {});
    SoundEngine.playClick();
    addFloatingText(player.x, player.y - 44, t('coop.copied_toast', { code: this.roomCode }), '#4ade80');
  },

  inviteCoopTelegram() {
    if (!this.roomCode) return;
    const botUser = OnlineClient?.botUsername || 'ValleyChroniclesBot';
    const link = `https://t.me/${botUser}?startapp=coop_${this.roomCode}`;
    const text = t('coop.tg_share_text', { code: this.roomCode });
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
    const webApp = typeof getTelegramWebApp === 'function' ? getTelegramWebApp() : null;
    if (webApp && typeof webApp.openTelegramLink === 'function') webApp.openTelegramLink(shareUrl);
    else window.open(shareUrl, '_blank');
  },

  tickCoopSync() {
    if (!this.roomCode || !OnlineClient?.socket) return;
    const now = performance.now();
    if (now - this.lastStateEmitAt >= 55) { // ~18 Hz
      this.lastStateEmitAt = now;
      const moving = Math.hypot(player.vx || 0, player.vy || 0) > 0.15;
      const anim = player.swingTimer > 0 ? 'hit' : (player.z > 4 ? 'jump' : (moving ? 'run' : 'idle'));
      const tool = typeof getActiveHotbarTool === 'function' ? (getActiveHotbarTool().id || 'hand') : 'axe';
      OnlineClient.socket.emit('coop:state', {
        x: Math.round(player.x),
        y: Math.round(player.y),
        facingLeft: Boolean(player.facingLeft),
        anim,
        tool,
        scene: state.scene || 'world',
        equippedArmor: state.equippedArmor || 'none',
        equippedHelmet: state.equippedHelmet || 'none',
        equippedHorseArmor: state.equippedHorseArmor || 'none',
        activeHorseSkin: state.activeHorseSkin || 'default',
        isMounted: Boolean(state.isMounted),
        activeMount: state.activeMount || null,
        hasSaddle: Boolean(state.upgrades?.horse_saddle)
      });
    }
  },

  drawRemotePeers(ctx) {
    if (!this.roomCode) return;
    const peers = Object.values(this.remotePeers);
    for (const p of peers) {
      if ((p.scene || 'world') !== state.scene) continue;
      p.x += (p.tx - p.x) * 0.25;
      p.y += (p.ty - p.y) * 0.25;
      const bob = p.anim === 'run' ? -Math.abs(Math.sin(performance.now() * 0.012)) * 4 : (p.anim === 'jump' ? -14 : 0);
      let tagY = p.y - 52 + bob;
      if (typeof PaperDollRenderer !== 'undefined') {
        const res = PaperDollRenderer.drawLayeredEntity(ctx, {
          x: p.x,
          baseY: p.y + bob,
          z: 0,
          kScale: 1,
          flip: Boolean(p.facingLeft),
          isMounted: Boolean(p.isMounted),
          activeMount: p.activeMount || 'horse_fast',
          horseSkin: p.activeHorseSkin || 'default',
          hasSaddle: Boolean(p.hasSaddle),
          horseArmor: p.equippedHorseArmor || 'none',
          armor: p.equippedArmor || 'none',
          helmet: p.equippedHelmet || 'none',
          handToolId: p.tool || null,
          swingTimer: p.anim === 'hit' ? 6 : 0
        });
        if (typeof res === 'number') tagY = res;
        else if (res && typeof res.nameY === 'number') tagY = res.nameY;
      } else if (typeof drawSpriteAnchored === 'function') {
        drawSpriteAnchored('main_character', p.x, p.y + 6 + bob, 50, p.facingLeft);
      }
      if (p.anim === 'hit') {
        ctx.save();
        ctx.strokeStyle = 'rgba(103, 232, 249, 0.85)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(Math.round(p.x + (p.facingLeft ? -16 : 16)), Math.round(p.y - 18), 16, -0.7, 1.2);
        ctx.stroke();
        ctx.restore();
      }
      if (typeof drawNeatTag === 'function') {
        drawNeatTag(p.x, tagY, `🤝 ${p.name || 'Friend'}`, '', '#67e8f9');
      }
    }
  },

  notifyCoopGuestAction(kind, targetUid, dmg = 5, rewardRes = null) {
    if (!this.isGuest || !OnlineClient?.socket) return;
    OnlineClient.socket.emit('coop:action', { kind, targetUid, dmg, rewardRes }, res => {
      if (res?.helperReward) {
        const rw = res.helperReward;
        state.energy_crystals = (state.energy_crystals || 0) + (rw.energy_crystals || 0);
        state.gold = (state.gold || 0) + (rw.gold || 0);
        state.xp = (state.xp || 0) + (rw.xp || 0);
        if (typeof syncPlayerLevel === 'function') syncPlayerLevel();
        SoundEngine.playCraft();
        addFloatingText(player.x, player.y - 58, t('coop.helper_reward_toast'), '#67e8f9');
        if (typeof updateHUD === 'function') updateHUD();
      }
    });
  },

  helpHostBuilding(buildingUid) {
    if (!this.isGuest || !OnlineClient?.socket) return;
    OnlineClient.socket.emit('coop:action', { kind: 'help_build', targetUid: buildingUid }, res => {
      if (res?.ok) {
        SoundEngine.playCraft();
        addFloatingText(player.x, player.y - 52, t('coop.help_sent_10m'), '#4ade80');
      } else {
        addFloatingText(player.x, player.y - 44, res?.error || t('coop.help_already'), '#fbbf24');
      }
    });
  },

  updateCoopCornerHud() {
    const el = document.getElementById('coopCornerHud');
    if (!el) return;
    if (!this.roomCode) {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'flex';
    const names = this.members.map(m => `${m.isHost ? '👑' : '🤝'} ${escapeHtml(m.name)}`).join(' · ');
    el.innerHTML = `
      <span class="ltr-num" style="font-weight:900; color:#67e8f9;">🤝 ${escapeHtml(this.roomCode)} (${this.members.length}/3)</span>
      <span style="font-size:10px; color:#e7e5e4;">${names}</span>
      <button class="sap-btn danger" style="padding:2px 7px; font-size:10px;" onclick="SocialCoop.leaveCoopRoom()">${this.isGuest ? t('coop.return_base') : t('coop.close_room')}</button>
    `;
  },

  renderCoopPanel() {
    if (this.activeCoopTab === 'friends') {
      this.renderFriendsPanel('coopPanelBody');
      return;
    }
    const box = document.getElementById('coopPanelBody');
    if (!box) return;
    if (this.roomCode) {
      box.innerHTML = `
        <div class="referral-card" style="border-color:#22d3ee;">
          <div style="font-size:13px; font-weight:900; color:#67e8f9;">🤝 ${t('coop.room_active')} · <span class="ltr-num">${escapeHtml(this.roomCode)}</span></div>
          <div style="font-size:11px; color:#cbd5e1; margin:4px 0 8px;">${t('coop.members_count', { n: this.members.length, max: 3 })}</div>
          <div style="display:flex; flex-direction:column; gap:4px; margin-bottom:9px;">
            ${this.members.map(m => `
              <div class="lb-row">
                <span>${m.isHost ? '👑' : '🤝'} <b>${escapeHtml(m.name)}</b> <small class="ltr-num" style="color:#93c5fd;">${escapeHtml(m.publicId || '')}</small></span>
                <span style="font-size:10px; color:#6ee7b7;">${m.isHost ? t('coop.role_host') : t('coop.role_guest')}</span>
              </div>
            `).join('')}
          </div>
          <div class="dlg-btns">
            <button class="dlg-btn gold" onclick="SocialCoop.copyCoopCode()">📋 ${t('coop.copy_code')}</button>
            <button class="dlg-btn green" onclick="SocialCoop.inviteCoopTelegram()">✈️ ${t('coop.invite_tg')}</button>
            <button class="dlg-btn red" onclick="SocialCoop.leaveCoopRoom()">🚪 ${this.isGuest ? t('coop.return_base') : t('coop.close_room')}</button>
          </div>
        </div>
        <div class="tribes-hint">${t('coop.help_rules')}</div>
      `;
      return;
    }

    box.innerHTML = `
      <div class="coop-two-cards">
        <div class="citadel-action-box" style="border-color:rgba(34,211,238,0.5);">
          <div style="font-size:12.5px; font-weight:900; color:#67e8f9; margin-bottom:5px;">👑 ${t('coop.invite_title')}</div>
          <div style="font-size:10.5px; color:#cbd5e1; margin-bottom:8px;">${t('coop.invite_desc')}</div>
          <button class="dlg-btn gold" style="width:100%;" onclick="SocialCoop.createCoopRoom()">✨ ${t('coop.create_btn')}</button>
        </div>
        <div class="citadel-action-box" style="border-color:rgba(74,222,128,0.5);">
          <div style="font-size:12.5px; font-weight:900; color:#6ee7b7; margin-bottom:5px;">🚪 ${t('coop.join_title')}</div>
          <div style="font-size:10.5px; color:#cbd5e1; margin-bottom:6px;">${t('coop.join_desc')}</div>
          <input id="coopCodeInput" class="clan-input ltr-num" maxlength="8" placeholder="VAL-482" style="margin-bottom:7px; text-transform:uppercase;">
          <button class="dlg-btn green" style="width:100%;" onclick="SocialCoop.joinCoopRoom()">🗺️ ${t('coop.join_btn')}</button>
        </div>
      </div>
      <div class="tribes-hint" style="margin-top:8px;">${t('coop.help_rules')}</div>
    `;
  },

  // =========================================================================
  // ДРУЗЬЯ ПО #ID, ЛИЧНЫЕ СООБЩЕНИЯ (СМС) И ПОДАРКИ
  // =========================================================================
  async refreshFriends() {
    const isFriendsOpen = state?.activePanel === 'friends' || (state?.activePanel === 'coop' && this.activeCoopTab === 'friends');
    if (!OnlineClient?.connected) {
      if (isFriendsOpen) this.renderFriendsPanel();
      return;
    }
    const r = await OnlineClient.api('/api/friends');
    if (r?.ok && r.data?.data) {
      this.friendsData = r.data.data;
      this.updateUnreadBadges();
      if (isFriendsOpen) this.renderFriendsPanel();
    }
  },

  updateUnreadBadges() {
    const unread = (this.friendsData?.totalUnread || 0)
      + (this.friendsData?.incomingRequests?.length || 0)
      + (this.friendsData?.pendingGifts?.length || 0);
    ['menuFriendsBadge', 'coopFriendsBadge'].forEach(id => {
      const badge = document.getElementById(id);
      if (badge) {
        badge.style.display = unread > 0 ? 'inline-flex' : 'none';
        badge.textContent = String(unread);
      }
    });
    ['btnMenuUnreadDot', 'btnCoopUnreadDot'].forEach(id => {
      const dot = document.getElementById(id);
      if (dot) dot.style.display = unread > 0 ? 'inline-block' : 'none';
    });
  },

  copyMyPublicId() {
    const pid = this.friendsData?.myPublicId || OnlineClient?.profile?.publicId || '#10000';
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(pid).catch(() => {});
    SoundEngine.playClick();
    addFloatingText(player.x, player.y - 44, t('friends.id_copied', { id: pid }), '#4ade80');
  },

  async sendFriendRequest() {
    const q = (document.getElementById('friendSearchInput')?.value || '').trim();
    if (!q) return;
    const r = await OnlineClient.api('/api/friends/request', 'POST', { query: q });
    if (!r?.ok) {
      addFloatingText(player.x, player.y - 44, r?.data?.error || t('friends.not_found'), '#f87171');
      return;
    }
    this.friendsData = r.data.data;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 48, t('friends.req_sent'), '#4ade80');
    this.renderFriendsPanel();
  },

  async respondFriendRequest(requestId, accept) {
    const r = await OnlineClient.api('/api/friends/respond', 'POST', { requestId, accept });
    if (r?.ok && r.data?.data) {
      this.friendsData = r.data.data;
      SoundEngine.playClick();
      this.updateUnreadBadges();
      this.renderFriendsPanel();
    }
  },

  async openDm(friendUserId, friendName) {
    this.activeDmFriendId = friendUserId;
    this.activeDmFriendName = friendName;
    const r = await OnlineClient.api(`/api/dm/${encodeURIComponent(friendUserId)}`);
    this.dmMessages = r?.ok ? (r.data.messages || []) : [];
    await this.refreshFriends();
    this.renderFriendsPanel();
    const log = document.getElementById('dmChatLog');
    if (log) log.scrollTop = log.scrollHeight;
  },

  closeDm() {
    this.activeDmFriendId = null;
    this.dmMessages = [];
    this.renderFriendsPanel();
  },

  async sendDmMessage() {
    const inp = document.getElementById('dmMessageInput');
    const text = (inp?.value || '').trim();
    if (!text || !this.activeDmFriendId) return;
    inp.value = '';
    const r = await OnlineClient.api('/api/dm/send', 'POST', { toUserId: this.activeDmFriendId, text });
    if (r?.ok && r.data?.message) {
      if (!this.dmMessages.some(m => m.id === r.data.message.id)) this.dmMessages.push(r.data.message);
      this.renderFriendsPanel();
      const log = document.getElementById('dmChatLog');
      if (log) log.scrollTop = log.scrollHeight;
    }
  },

  async sendFriendGift(toUserId, giftKind = 'daily_free') {
    const costMap = { coins: { gold: 50 }, food: { bread: 2 }, steel: { steel: 8 }, crystal: { energy_crystals: 1 } };
    const cost = costMap[giftKind];
    if (cost && typeof EndgameSystem !== 'undefined' && !EndgameSystem.hasCost(cost)) {
      addFloatingText(player.x, player.y - 44, t('msg.not_enough_res'), '#f87171');
      return;
    }
    const r = await OnlineClient.api('/api/friends/gift', 'POST', { toUserId, giftKind });
    if (!r?.ok) {
      addFloatingText(player.x, player.y - 44, r?.data?.error || t('friends.gift_limit_err'), '#f87171');
      return;
    }
    if (cost && typeof EndgameSystem !== 'undefined') EndgameSystem.spendCost(cost);
    this.friendsData = r.data.data;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 48, t('friends.gift_sent_toast'), '#fde047');
    if (typeof updateHUD === 'function') updateHUD();
    this.renderFriendsPanel();
  },

  async claimFriendGift(giftId) {
    const r = await OnlineClient.api(`/api/friends/gift/${giftId}/claim`, 'POST', {});
    if (!r?.ok) return;
    Object.entries(r.data.reward || {}).forEach(([k, v]) => {
      if (k === 'energy_crystals') state.energy_crystals = (state.energy_crystals || 0) + v;
      else if (typeof addCappedResource === 'function') addCappedResource(k, v);
      else state[k] = (state[k] || 0) + v;
    });
    this.friendsData = r.data.data;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 52, `🎁 ${r.data.senderName}`, '#4ade80');
    this.updateUnreadBadges();
    if (typeof updateHUD === 'function') updateHUD();
    this.renderFriendsPanel();
  },

  renderFriendsPanel(targetId = null) {
    const useId = targetId || (state?.activePanel === 'coop' ? 'coopPanelBody' : 'friendsPanelBody');
    const box = document.getElementById(useId) || document.getElementById('coopPanelBody') || document.getElementById('friendsPanelBody');
    if (!box) return;
    if (!OnlineClient?.connected) {
      box.innerHTML = `<div class="tribes-hint">${t('online.need_server')}</div>`;
      return;
    }
    const d = this.friendsData || { myPublicId: OnlineClient.profile?.publicId || '#10000', friends: [], incomingRequests: [], pendingGifts: [], giftsSentToday: 0, maxGiftsPerDay: 5 };

    if (this.activeDmFriendId) {
      const myId = OnlineClient.auth?.userId;
      box.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
          <button class="tribe-btn" onclick="SocialCoop.closeDm()">← ${t('common.back')}</button>
          <span style="font-weight:900; color:#fde047;">💬 ${escapeHtml(this.activeDmFriendName)}</span>
        </div>
        <div class="clan-chat-log" id="dmChatLog" style="height:220px;">
          ${this.dmMessages.length === 0
            ? `<div style="font-size:11px; color:#94a3b8; text-align:center; padding:16px;">${t('friends.dm_empty')}</div>`
            : this.dmMessages.map(m => `
              <div class="chat-msg ${m.sender_id === myId ? 'mine' : ''}">
                <div class="chat-msg-head"><span class="chat-author">${escapeHtml(m.sender_name)}</span></div>
                <div class="chat-msg-text">${escapeHtml(m.text)}</div>
              </div>
            `).join('')}
        </div>
        <div style="display:flex; gap:6px; margin-top:7px;">
          <input id="dmMessageInput" class="clan-input" maxlength="280" placeholder="${t('friends.dm_ph')}" onkeydown="if(event.key==='Enter') SocialCoop.sendDmMessage()">
          <button class="dlg-btn green" onclick="SocialCoop.sendDmMessage()">➤</button>
        </div>
      `;
      return;
    }

    const giftsHtml = (d.pendingGifts || []).length > 0 ? `
      <div class="storage-col" style="margin-bottom:8px; border-color:#fbbf24;">
        <div class="storage-col-head" style="color:#fde047;">🎁 ${t('friends.pending_gifts')}</div>
        ${d.pendingGifts.map(g => {
          const rwTxt = Object.entries(g.reward || {}).map(([k, v]) => `+${v} ${getResName(k)}`).join(', ');
          return `
            <div class="clan-gift-card">
              <span><b>${escapeHtml(g.sender_name)}</b>: ${rwTxt}</span>
              <button class="transfer-btn" onclick="SocialCoop.claimFriendGift(${g.id})">${t('pass.claim_btn')}</button>
            </div>
          `;
        }).join('')}
      </div>
    ` : '';

    const reqHtml = (d.incomingRequests || []).length > 0 ? `
      <div class="storage-col" style="margin-bottom:8px; border-color:#60a5fa;">
        <div class="storage-col-head" style="color:#93c5fd;">📩 ${t('friends.incoming_head')}</div>
        ${d.incomingRequests.map(rq => `
          <div class="lb-row">
            <span><b>${escapeHtml(rq.name)}</b> <small class="ltr-num" style="color:#93c5fd;">${escapeHtml(rq.publicId)}</small></span>
            <div style="display:flex; gap:5px;">
              <button class="transfer-btn" onclick="SocialCoop.respondFriendRequest(${rq.requestId}, true)">✅</button>
              <button class="tribe-btn red" style="padding:3px 7px;" onclick="SocialCoop.respondFriendRequest(${rq.requestId}, false)">✕</button>
            </div>
          </div>
        `).join('')}
      </div>
    ` : '';

    box.innerHTML = `
      <div class="referral-card" style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
        <div>
          <div style="font-size:11px; color:#cbd5e1;">${t('friends.your_id')}</div>
          <div class="ltr-num" style="font-size:15px; font-weight:900; color:#fde047;">${escapeHtml(d.myPublicId)} · ${escapeHtml(state.playerName || d.myName)}</div>
        </div>
        <button class="dlg-btn gold" onclick="SocialCoop.copyMyPublicId()">📋 ${t('friends.copy_id')}</button>
      </div>

      <div style="display:flex; gap:6px; margin-bottom:8px;">
        <input id="friendSearchInput" class="clan-input ltr-num" placeholder="${t('friends.search_ph')}" onkeydown="if(event.key==='Enter') SocialCoop.sendFriendRequest()">
        <button class="dlg-btn green" onclick="SocialCoop.sendFriendRequest()">➕ ${t('friends.add_btn')}</button>
      </div>

      ${giftsHtml}
      ${reqHtml}

      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
        <span class="storage-col-head" style="color:#6ee7b7;">👥 ${t('friends.list_head', { n: (d.friends || []).length })}</span>
        <span class="ltr-num" style="font-size:10px; color:#fde68a;">🎁 ${d.giftsSentToday}/${d.maxGiftsPerDay} UTC</span>
      </div>
      ${(d.friends || []).length === 0
        ? `<div class="tribes-hint">${t('friends.empty_list')}</div>`
        : d.friends.map(fr => `
          <div class="lb-row" style="flex-wrap:wrap; gap:6px;">
            <div>
              <span class="member-status-dot ${fr.isOnline ? 'on' : 'off'}"></span>
              <b>${escapeHtml(fr.name)}</b> <small class="ltr-num" style="color:#93c5fd;">${escapeHtml(fr.publicId)}</small>
            </div>
            <div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">
              <button class="tribe-btn" onclick="LivingWorld.visitPlayerBase('${escapeHtml(fr.userId)}','${escapeHtml(fr.name)}')">🏡 ${t('visit.btn_visit')}</button>
              <button class="tribe-btn blue" onclick="SocialCoop.openDm('${escapeHtml(fr.userId)}','${escapeHtml(fr.name)}')">💬 ${t('friends.dm_btn')}${fr.unreadCount > 0 ? ` (${fr.unreadCount})` : ''}</button>
              ${fr.giftedToday
                ? `<span style="font-size:10px; color:#6ee7b7;">🎁 ✅</span>`
                : `<button class="tribe-btn green" onclick="SocialCoop.sendFriendGift('${escapeHtml(fr.userId)}','daily_free')">🎁 ${t('friends.gift_free')}</button>
                   <button class="tribe-btn" onclick="SocialCoop.sendFriendGift('${escapeHtml(fr.userId)}','steel')">🔩</button>`}
            </div>
          </div>
        `).join('')}
    `;
  },

  checkCoopDeepLink() {
    try {
      const webApp = typeof getTelegramWebApp === 'function' ? getTelegramWebApp() : null;
      const qs = new URLSearchParams(window.location.search);
      const startParam = webApp?.initDataUnsafe?.start_param || qs.get('startapp') || qs.get('coop') || '';
      if (startParam && startParam.startsWith('coop_')) {
        const code = startParam.slice(5).trim();
        if (code) setTimeout(() => this.joinCoopRoom(code), 900);
      }
    } catch {}
  }
};
