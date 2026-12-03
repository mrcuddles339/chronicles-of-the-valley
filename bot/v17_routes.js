// =========================================================================
// BOT/V17_ROUTES.JS — СЕРВЕРНЫЕ МОДУЛИ V17:
// 1. Защищённая скрытая Админ-панель (брутфорс-защита, HMAC-токен, ЛС в Telegram)
// 2. Раздел «Новости» с каруселью до 5 фото/видео (multer + диск /data/uploads/news + автоперевод на 9 языков)
// 3. Межигроцкая торговая площадка «Рынок Долины» (Hay Day: слоты 3..8, 50-200%, 8% налог, автовыкуп 24ч, NPC-лоты)
// 4. Асинхронные визиты на базы (полив, лайк, подарок), промокоды и лента событий
// 5. Планировщик умных пушей (1–2/сутки на языке игрока)
// =========================================================================

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { SUPPORTED_LANGS, normalizeLang, bt } = require('./bot_i18n');

let multerLib = null;
try { multerLib = require('multer'); } catch {}

const MARKET_BASE_PRICES = {
  wood: { base: 3, fLv: 1 },
  stone: { base: 4, fLv: 1 },
  coal: { base: 6, fLv: 1 },
  iron: { base: 10, fLv: 1 },
  wheat: { base: 4, fLv: 1 },
  carrot: { base: 5, fLv: 1 },
  pumpkin: { base: 7, fLv: 1 },
  strawberry: { base: 7, fLv: 1 },
  rawMeat: { base: 8, fLv: 1 },
  bread: { base: 14, fLv: 1 },
  res_berries: { base: 5, fLv: 1 },
  res_plant_fiber: { base: 5, fLv: 2 },
  res_hide: { base: 12, fLv: 2 },
  res_tree_resin: { base: 14, fLv: 2 },
  res_quartz_sand: { base: 12, fLv: 2 },
  res_cactus_juice: { base: 15, fLv: 3 },
  res_medicinal_herbs: { base: 16, fLv: 3 },
  res_frost_crystal: { base: 28, fLv: 4 },
  mat_rope: { base: 18, fLv: 2 },
  mat_glass: { base: 26, fLv: 3 },
  mat_tanned_leather: { base: 34, fLv: 3 },
  steel: { base: 24, fLv: 3 },
  parts: { base: 30, fLv: 3 },
  food_berry_pie: { base: 28, fLv: 2 },
  food_hearty_stew: { base: 44, fLv: 3 },
  item_repair_kit: { base: 48, fLv: 3 },
  ammo_fire_arrows: { base: 36, fLv: 4 },
  obsidian: { base: 24, fLv: 4 },
  diamond: { base: 42, fLv: 5 },
  ruby: { base: 48, fLv: 5 },
  mithril: { base: 55, fLv: 5 },
  potion_energy_brew: { base: 95, fLv: 6 },
  potion_healing_elixir: { base: 110, fLv: 6 },
  potion_frost_shield: { base: 120, fLv: 7 },
  potion_stone_skin: { base: 135, fLv: 7 }
};

const NPC_VILLAGES = [
  'Староста Дубровки', 'Купец Северного форта', 'Караванщик Оазиса',
  'Травница из Джунглей', 'Кузнец Каменной Долины', 'Алхимик Цитадели'
];

const ALLOWED_MEDIA_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.mp4', '.webm', '.mov']);

function registerV17Routes({ app, db, io, requireAuth, telegramBot, safeJsonParse, isUserOnline, computeCurrentDrillEnergy }) {
  const ADMIN_IDS = String(process.env.ADMIN_TG_ID || process.env.ADMIN_ID || '')
    .split(',')
    .map(id => id.trim())
    .filter(Boolean);
  const ADMIN_TG_ID = ADMIN_IDS[0] || '';
  const ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || 'Fttk8907bmx!').trim();
  const TOKEN_SECRET = crypto.createHash('sha256').update(`${ADMIN_PASSWORD}:${process.env.BOT_TOKEN || 'valley_dev_secret'}`).digest('hex');

  // Постоянное хранилище медиафайлов новостей (на Railway: /data/uploads/news)
  const UPLOADS_BASE = process.env.UPLOADS_DIR || (fs.existsSync('/data') ? '/data/uploads' : path.join(path.resolve(__dirname, '..'), 'data', 'uploads'));
  const NEWS_UPLOAD_DIR = path.join(UPLOADS_BASE, 'news');
  fs.mkdirSync(NEWS_UPLOAD_DIR, { recursive: true });
  app.use('/uploads/news', express.static(NEWS_UPLOAD_DIR, { maxAge: '7d' }));

  // =========================================================================
  // 1. ТАБЛИЦЫ SQLITE И МИГРАЦИИ V17
  // =========================================================================
  db.exec(`
    CREATE TABLE IF NOT EXISTS promo_codes (
      code TEXT PRIMARY KEY,
      max_uses INTEGER NOT NULL DEFAULT 100,
      used_count INTEGER NOT NULL DEFAULT 0,
      reward_json TEXT NOT NULL DEFAULT '{}',
      claimed_by_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS game_news (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_lang TEXT NOT NULL DEFAULT 'ru',
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      translations_json TEXT NOT NULL DEFAULT '{}',
      media_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS market_listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seller_id TEXT NOT NULL,
      seller_name TEXT NOT NULL DEFAULT '',
      is_npc INTEGER NOT NULL DEFAULT 0,
      item_id TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      price_per_unit INTEGER NOT NULL DEFAULT 10,
      total_price INTEGER NOT NULL DEFAULT 10,
      required_furnace_level INTEGER NOT NULL DEFAULT 1,
      is_promoted INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      buyer_id TEXT DEFAULT NULL,
      buyer_name TEXT NOT NULL DEFAULT '',
      proceeds_claimed INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_mlist_status ON market_listings(status, is_promoted DESC, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_mlist_seller ON market_listings(seller_id, status);

    CREATE TABLE IF NOT EXISTS base_visits_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visitor_id TEXT NOT NULL,
      visitor_name TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL,
      action TEXT NOT NULL DEFAULT 'like',
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_visits_target ON base_visits_log(target_id, created_at DESC);
  `);

  const V17_PLAYER_COLS = [
    'is_admin INTEGER NOT NULL DEFAULT 0',
    'is_banned INTEGER NOT NULL DEFAULT 0',
    'is_blocked INTEGER NOT NULL DEFAULT 0',
    "ref_source TEXT NOT NULL DEFAULT ''",
    'base_likes INTEGER NOT NULL DEFAULT 0',
    'market_slots INTEGER NOT NULL DEFAULT 3',
    'last_promote_at INTEGER NOT NULL DEFAULT 0',
    'daily_push_count INTEGER NOT NULL DEFAULT 0',
    "daily_push_date TEXT NOT NULL DEFAULT ''",
    'last_push_sent_at INTEGER NOT NULL DEFAULT 0',
    'last_energy_push_at INTEGER NOT NULL DEFAULT 0',
    'last_return_push_at INTEGER NOT NULL DEFAULT 0'
  ];
  for (const c of V17_PLAYER_COLS) {
    try { db.exec(`ALTER TABLE players ADD COLUMN ${c}`); } catch {}
  }

  // Помечаем ВСЕ аккаунты из ADMIN_IDS флагом is_admin = 1 автоматически
  for (const aid of ADMIN_IDS) {
    try {
      db.prepare('UPDATE players SET is_admin = 1 WHERE telegram_id = ? OR user_id = ?').run(aid, `tg_${aid}`);
    } catch {}
  }

  // =========================================================================
  // 2. СЕРВЕРНАЯ ЛЕНТА СОБЫТИЙ (LIVE SERVER TICKER)
  // =========================================================================
  const recentFeed = [];
  function broadcastServerFeed(text, icon = '📣') {
    const entry = { id: `sf_${Date.now()}_${Math.floor(Math.random() * 999)}`, text: String(text || '').slice(0, 140), icon, ts: Date.now() };
    recentFeed.unshift(entry);
    if (recentFeed.length > 20) recentFeed.pop();
    io.emit('server:feed', entry);
  }

  app.get('/api/feed', requireAuth, (req, res) => {
    res.json({ ok: true, items: recentFeed.slice(0, 12) });
  });

  app.post('/api/feed/announce', requireAuth, (req, res) => {
    const text = String(req.body?.text || '').trim().slice(0, 120);
    const icon = String(req.body?.icon || '🏆').slice(0, 4);
    if (text) broadcastServerFeed(text, icon);
    res.json({ ok: true });
  });

  // =========================================================================
  // 3. СКРЫТАЯ ЗАЩИЩЁННАЯ АДМИН-ПАНЕЛЬ (HMAC + АНТИ-БРУТФОРС + ЛС В TELEGRAM)
  // =========================================================================
  const adminAttempts = new Map(); // key -> { count, lockedUntil }

  function signAdminToken(adminLogin) {
    const payload = Buffer.from(JSON.stringify({ login: String(adminLogin), exp: Date.now() + 24 * 3600 * 1000 })).toString('base64url');
    const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  function verifyAdminToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const [payload, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
    if (sig !== expected) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!data || !data.exp || data.exp < Date.now()) return null;
      return data;
    } catch {
      return null;
    }
  }

  function requireAdminSession(req, res, next) {
    const hdr = String(req.headers['x-admin-token'] || req.query?.adminToken || '').trim();
    const verified = verifyAdminToken(hdr);
    if (!verified) {
      // Также разрешаем dev-режим при прямом совпадении ADMIN_TG_ID
      const isRowAdmin = Boolean(req.playerRow && Number(req.playerRow.is_admin) === 1);
      if (!isRowAdmin) return res.status(403).json({ ok: false, error: 'Admin authorization required' });
    }
    req.adminSession = verified || { login: ADMIN_TG_ID || 'admin' };
    next();
  }

  app.post('/api/admin/login', requireAuth, async (req, res) => {
    const now = Date.now();
    const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
    const lockKey = `${req.auth.userId}:${ip}`;
    const rec = adminAttempts.get(lockKey) || { count: 0, lockedUntil: 0 };
    if (rec.lockedUntil > now) {
      const remSec = Math.ceil((rec.lockedUntil - now) / 1000);
      return res.status(429).json({ ok: false, locked: true, remainingSec: remSec, error: `Locked for ${remSec}s` });
    }

    const loginInput = String(req.body?.login || '').trim();
    const passInput = String(req.body?.password || '').trim();
    const platform = String(req.body?.platform || 'web').slice(0, 40);
    const timeStr = new Date(now).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

    const cleanLogin = loginInput.replace(/^tg_/, '');
    const validLogin = ADMIN_IDS.length > 0
      ? ADMIN_IDS.includes(cleanLogin)
      : Boolean(cleanLogin);
    const validPass = passInput === ADMIN_PASSWORD;
    const isOk = Boolean(validLogin && validPass);

    // Мгновенное уведомление в личные сообщения главному владельцу (ADMIN_IDS[0]) при КАЖДОЙ попытке с указанием конкретного tgId!
    const statusLabel = isOk ? '✅ УСПЕШНЫЙ ВХОД' : '🚨 НЕУДАЧНАЯ ПОПЫТКА';
    const alertMsg = `${statusLabel} в Админ-панель «Хроники Долины»\n• Админ TG ID: ${cleanLogin || '—'}\n• Аккаунт: ${req.auth.userId}\n• Платформа: ${platform}\n• Время: ${timeStr}`;
    if (telegramBot && typeof telegramBot.notifyAdmin === 'function') {
      telegramBot.notifyAdmin(alertMsg).catch(() => {});
    }

    if (!isOk) {
      rec.count = (rec.count || 0) + 1;
      if (rec.count >= 3) {
        rec.lockedUntil = now + 10 * 60 * 1000;
        rec.count = 0;
      }
      adminAttempts.set(lockKey, rec);
      return res.status(401).json({
        ok: false,
        attemptsLeft: rec.lockedUntil > now ? 0 : Math.max(0, 3 - rec.count),
        locked: rec.lockedUntil > now,
        remainingSec: rec.lockedUntil > now ? 600 : 0,
        error: 'Invalid credentials'
      });
    }

    adminAttempts.delete(lockKey);
    db.prepare('UPDATE players SET is_admin = 1 WHERE user_id = ?').run(req.auth.userId);
    const token = signAdminToken(loginInput || req.auth.userId);
    res.json({ ok: true, adminToken: token, isAdmin: true });
  });

  app.get('/api/admin/stats', requireAuth, requireAdminSession, (req, res) => {
    const now = Date.now();
    const totalPlayers = db.prepare("SELECT COUNT(*) AS c FROM players WHERE user_id NOT LIKE 'npc_%'").get().c;
    const dau = db.prepare("SELECT COUNT(*) AS c FROM players WHERE user_id NOT LIKE 'npc_%' AND last_seen > ?").get(now - 86400000).c;
    const mau = db.prepare("SELECT COUNT(*) AS c FROM players WHERE user_id NOT LIKE 'npc_%' AND last_seen > ?").get(now - 30 * 86400000).c;
    const totalStars = db.prepare("SELECT COALESCE(SUM(amount_xtr), 0) AS s FROM stars_payments WHERE status = 'paid'").get().s;
    const utmRows = db.prepare("SELECT COALESCE(NULLIF(ref_source, ''), 'direct') AS src, COUNT(*) AS cnt FROM players WHERE user_id NOT LIKE 'npc_%' GROUP BY src ORDER BY cnt DESC LIMIT 10").all();
    const topPlayers = db.prepare("SELECT user_id, public_id, name, level, furnace_lv, xp, is_admin, is_banned FROM players WHERE user_id NOT LIKE 'npc_%' ORDER BY last_seen DESC LIMIT 15").all();
    res.json({ ok: true, totalPlayers, dau, mau, totalStars, utmRows, topPlayers });
  });

  app.post('/api/admin/promo', requireAuth, requireAdminSession, (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
    const maxUses = Math.max(1, Math.min(100000, Number(req.body?.maxUses || 100)));
    const reward = req.body?.reward && typeof req.body.reward === 'object' ? req.body.reward : { gold: 150, coal: 60 };
    if (!code) return res.status(400).json({ ok: false, error: 'Code required' });
    db.prepare(`
      INSERT OR REPLACE INTO promo_codes (code, max_uses, used_count, reward_json, claimed_by_json, created_at)
      VALUES (?, ?, 0, ?, '[]', ?)
    `).run(code, maxUses, JSON.stringify(reward), Date.now());
    res.json({ ok: true, code, maxUses, reward });
  });

  app.post('/api/admin/broadcast', requireAuth, requireAdminSession, async (req, res) => {
    const text = String(req.body?.text || '').trim().slice(0, 1500);
    const photoUrl = String(req.body?.photoUrl || '').trim();
    if (!text) return res.status(400).json({ ok: false, error: 'Text required' });
    if (telegramBot && typeof telegramBot.runBroadcastQueue === 'function') {
      telegramBot.runBroadcastQueue({ text, photoUrl }).catch(() => {});
    }
    broadcastServerFeed(`📢 ${text.slice(0, 90)}`, '📢');
    res.json({ ok: true, started: true });
  });

  // =========================================================================
  // 4. ПРОМОКОДЫ (АКТИВАЦИЯ ИГРОКАМИ)
  // =========================================================================
  app.post('/api/promo/redeem', requireAuth, (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ ok: false, error: 'Empty code' });
    const row = db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code);
    if (!row) return res.status(404).json({ ok: false, error: 'Promo code not found' });
    const claimedBy = safeJsonParse(row.claimed_by_json, []);
    if (claimedBy.includes(req.auth.userId)) return res.status(400).json({ ok: false, error: 'Already redeemed' });
    if (Number(row.used_count || 0) >= Number(row.max_uses || 1)) return res.status(400).json({ ok: false, error: 'Promo code limit reached' });

    claimedBy.push(req.auth.userId);
    db.prepare('UPDATE promo_codes SET used_count = used_count + 1, claimed_by_json = ? WHERE code = ?')
      .run(JSON.stringify(claimedBy), code);
    const reward = safeJsonParse(row.reward_json, {});
    res.json({ ok: true, code, reward });
  });

  // =========================================================================
  // 5. РАЗДЕЛ «НОВОСТИ» (КАРУСЕЛЬ ДО 5 ФОТО/ВИДЕО + АВТОПЕРЕВОД НА 9 ЯЗЫКОВ)
  // =========================================================================
  async function autoTranslateNewsTo9Langs(title, content, sourceLang = 'ru') {
    const src = normalizeLang(sourceLang || 'ru');
    const fallback = {};
    SUPPORTED_LANGS.forEach(l => { fallback[l] = { title, content }; });
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) return fallback;
    try {
      const prompt = `Translate this game news announcement for the RPG "Chronicles of the Valley" from "${src}" into all 9 languages: ru, uk, en, es, pt, hi, id, fa, ar. Preserve game terms (Central Furnace, Alchemy Lab, Valley Market, Citadel, Drill Energy). Return STRICT JSON only with keys ru,uk,en,es,pt,hi,id,fa,ar, each an object {"title":"...","content":"..."}.\nTitle: ${title}\nContent: ${content}`;
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      });
      const data = await resp.json().catch(() => null);
      const rawTxt = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = JSON.parse(rawTxt);
      SUPPORTED_LANGS.forEach(l => {
        if (parsed[l] && parsed[l].title && parsed[l].content) {
          fallback[l] = { title: String(parsed[l].title), content: String(parsed[l].content) };
        }
      });
    } catch {}
    return fallback;
  }

  function saveUploadedMediaBuffer(origName, buf) {
    const ext = path.extname(String(origName || '')).toLowerCase();
    const safeExt = ALLOWED_MEDIA_EXTS.has(ext) ? ext : '.png';
    const fname = `news_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${safeExt}`;
    const dest = path.join(NEWS_UPLOAD_DIR, fname);
    fs.writeFileSync(dest, buf);
    const isVideo = ['.mp4', '.webm', '.mov'].includes(safeExt);
    return { type: isVideo ? 'video' : 'image', url: `/uploads/news/${fname}` };
  }

  // Middleware загрузки до 5 медиафайлов (multer или встроенный бинарный multipart/base64 фоллбэк)
  let newsUploadMiddleware;
  if (multerLib) {
    const storage = multerLib.diskStorage({
      destination: (req, file, cb) => cb(null, NEWS_UPLOAD_DIR),
      filename: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const safeExt = ALLOWED_MEDIA_EXTS.has(ext) ? ext : '.png';
        cb(null, `news_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${safeExt}`);
      }
    });
    newsUploadMiddleware = multerLib({
      storage,
      limits: { files: 5, fileSize: 20 * 1024 * 1024 }
    }).array('media', 5);
  } else {
    newsUploadMiddleware = (req, res, next) => next();
  }

  app.get('/api/news', (req, res) => {
    const rows = db.prepare('SELECT * FROM game_news ORDER BY created_at DESC, id DESC LIMIT 40').all();
    const items = rows.map(r => ({
      id: r.id,
      sourceLang: r.source_lang || 'ru',
      title: r.title,
      content: r.content,
      translations: safeJsonParse(r.translations_json, {}),
      media: safeJsonParse(r.media_json, []),
      createdAt: r.created_at
    }));
    res.json({ ok: true, items });
  });

  app.post('/api/news', requireAuth, requireAdminSession, (req, res, next) => {
    const ct = String(req.headers['content-type'] || '');
    if (ct.includes('multipart/form-data') && multerLib) {
      return newsUploadMiddleware(req, res, next);
    }
    return next();
  }, async (req, res) => {
    const title = String(req.body?.title || '').trim().slice(0, 140);
    const content = String(req.body?.content || '').trim().slice(0, 4000);
    const sourceLang = normalizeLang(req.body?.sourceLang || 'ru');
    if (!title || !content) return res.status(400).json({ ok: false, error: 'Title and content required' });

    const media = [];
    // 1) Файлы через multer
    if (Array.isArray(req.files)) {
      req.files.slice(0, 5).forEach(f => {
        const ext = path.extname(f.filename || '').toLowerCase();
        media.push({ type: ['.mp4', '.webm', '.mov'].includes(ext) ? 'video' : 'image', url: `/uploads/news/${f.filename}` });
      });
    }
    // 2) Файлы через base64 JSON массив (mediaFiles: [{ name, dataUrl }]) — работает везде, включая Windows/mobile WebView!
    if (Array.isArray(req.body?.mediaFiles)) {
      for (const mf of req.body.mediaFiles.slice(0, 5 - media.length)) {
        if (!mf || typeof mf.dataUrl !== 'string') continue;
        const m = mf.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (!m) continue;
        const buf = Buffer.from(m[2], 'base64');
        if (buf.length > 20 * 1024 * 1024) continue;
        media.push(saveUploadedMediaBuffer(mf.name || 'media.png', buf));
      }
    }

    const translations = await autoTranslateNewsTo9Langs(title, content, sourceLang);
    const now = Date.now();
    const info = db.prepare(`
      INSERT INTO game_news (source_lang, title, content, translations_json, media_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(sourceLang, title, content, JSON.stringify(translations), JSON.stringify(media), now);

    const created = { id: Number(info.lastInsertRowid), sourceLang, title, content, translations, media, createdAt: now };
    io.emit('news:published', created);
    broadcastServerFeed(`📰 ${title}`, '📰');
    res.json({ ok: true, item: created });
  });

  app.delete('/api/news/:id', requireAuth, requireAdminSession, (req, res) => {
    const id = Number(req.params.id || 0);
    db.prepare('DELETE FROM game_news WHERE id = ?').run(id);
    res.json({ ok: true, id });
  });

  // =========================================================================
  // 6. МЕЖИГРОЦКАЯ ТОРГОВАЯ ПЛОЩАДКА «РЫНОК ДОЛИНЫ» (HAY DAY)
  // =========================================================================
  function maintainMarketListings() {
    try {
      const now = Date.now();
      // 1) Автовыкуп нераспроданных лотов старше 24ч «Бродячим караваном» по 50% базовой цены
      const expired = db.prepare("SELECT * FROM market_listings WHERE status = 'active' AND is_npc = 0 AND created_at < ?").all(now - 24 * 3600 * 1000);
      for (const lot of expired) {
        const spec = MARKET_BASE_PRICES[lot.item_id] || { base: 10 };
        const minTotal = Math.max(1, Math.round(spec.base * 0.50) * lot.quantity);
        db.prepare("UPDATE market_listings SET status = 'sold', total_price = ?, buyer_name = 'Бродячий караван' WHERE id = ?")
          .run(minTotal, lot.id);
      }
      // Удаляем старые NPC-лоты (> 2 часов)
      db.prepare("DELETE FROM market_listings WHERE is_npc = 1 AND created_at < ?").run(now - 2 * 3600 * 1000);

      // 2) Если активных лотов < 10 — добавляем 4–6 лотов от жителей соседних деревень!
      const activeCnt = db.prepare("SELECT COUNT(*) AS c FROM market_listings WHERE status = 'active'").get().c;
      if (activeCnt < 10) {
        const npcPool = [
          { itemId: 'wood', qty: 10 }, { itemId: 'stone', qty: 8 }, { itemId: 'coal', qty: 8 },
          { itemId: 'res_quartz_sand', qty: 6 }, { itemId: 'res_cactus_juice', qty: 4 },
          { itemId: 'res_medicinal_herbs', qty: 5 }, { itemId: 'res_frost_crystal', qty: 3 },
          { itemId: 'res_tree_resin', qty: 5 }, { itemId: 'mat_glass', qty: 3 },
          { itemId: 'mat_tanned_leather', qty: 3 }, { itemId: 'mat_rope', qty: 4 },
          { itemId: 'food_hearty_stew', qty: 2 }, { itemId: 'item_repair_kit', qty: 2 },
          { itemId: 'potion_energy_brew', qty: 1 }, { itemId: 'potion_healing_elixir', qty: 1 }
        ];
        const toAdd = Math.min(6, Math.max(4, 12 - activeCnt));
        const ins = db.prepare(`
          INSERT INTO market_listings (seller_id, seller_name, is_npc, item_id, quantity, price_per_unit, total_price, required_furnace_level, is_promoted, status, created_at)
          VALUES (?, ?, 1, ?, ?, ?, ?, ?, 0, 'active', ?)
        `);
        for (let i = 0; i < toAdd; i++) {
          const pick = npcPool[Math.floor(Math.random() * npcPool.length)];
          const spec = MARKET_BASE_PRICES[pick.itemId] || { base: 10, fLv: 1 };
          const mult = 0.75 + Math.random() * 0.60; // 75%..135%
          const ppu = Math.max(1, Math.round(spec.base * mult));
          const seller = NPC_VILLAGES[Math.floor(Math.random() * NPC_VILLAGES.length)];
          ins.run(`npc_market_${i}`, seller, pick.itemId, pick.qty, ppu, ppu * pick.qty, spec.fLv, now);
        }
      }
    } catch {}
  }
  maintainMarketListings();
  setInterval(maintainMarketListings, 10 * 60 * 1000);

  app.get('/api/market/listings', requireAuth, (req, res) => {
    maintainMarketListings();
    const myRow = db.prepare('SELECT furnace_lv, market_slots, paid_market_slots, valley_coins, last_promote_at, is_admin FROM players WHERE user_id = ?').get(req.auth.userId);
    const paidSlots = Math.max(0, Math.min(10, Number(myRow?.paid_market_slots || 0)));
    const totalSlots = Math.max(3, Math.min(13, 3 + paidSlots));
    const board = db.prepare(`
      SELECT * FROM market_listings
      WHERE status = 'active' AND seller_id != ?
      ORDER BY is_promoted DESC, created_at DESC
      LIMIT 40
    `).all(req.auth.userId);
    const myStall = db.prepare(`
      SELECT * FROM market_listings
      WHERE seller_id = ? AND (status = 'active' OR (status = 'sold' AND proceeds_claimed = 0))
      ORDER BY created_at DESC
    `).all(req.auth.userId);

    res.json({
      ok: true,
      board,
      myStall,
      marketSlots: totalSlots,
      paidMarketSlots: paidSlots,
      maxPaidMarketSlots: 10,
      valleyCoins: Number(myRow?.valley_coins ?? 100),
      lastPromoteAt: Number(myRow?.last_promote_at || 0),
      furnaceLv: Number(myRow?.furnace_lv || 1),
      taxRate: 0.08
    });
  });

  app.post('/api/market/list', requireAuth, (req, res) => {
    const itemId = String(req.body?.itemId || '').trim();
    const qty = Math.max(1, Math.min(50, Math.floor(Number(req.body?.quantity || 1))));
    const spec = MARKET_BASE_PRICES[itemId] || { base: 14, fLv: 1 };

    const myRow = db.prepare('SELECT name, paid_market_slots FROM players WHERE user_id = ?').get(req.auth.userId);
    const paidSlots = Math.max(0, Math.min(10, Number(myRow?.paid_market_slots || 0)));
    const maxSlots = 3 + paidSlots;
    const usedSlots = db.prepare("SELECT COUNT(*) AS c FROM market_listings WHERE seller_id = ? AND (status = 'active' OR (status = 'sold' AND proceeds_claimed = 0))").get(req.auth.userId).c;
    if (usedSlots >= maxSlots) return res.status(400).json({ ok: false, error: `Stall full (${usedSlots}/${maxSlots})` });

    // Строгий коридор цен 50% – 200% от базовой стоимости!
    const minP = Math.max(1, Math.floor(spec.base * 0.50));
    const maxP = Math.max(minP + 1, Math.ceil(spec.base * 2.00));
    const reqPrice = Math.floor(Number(req.body?.pricePerUnit || spec.base));
    const ppu = Math.max(minP, Math.min(maxP, reqPrice));
    const total = ppu * qty;

    const info = db.prepare(`
      INSERT INTO market_listings (seller_id, seller_name, is_npc, item_id, quantity, price_per_unit, total_price, required_furnace_level, is_promoted, status, created_at)
      VALUES (?, ?, 0, ?, ?, ?, ?, ?, 0, 'active', ?)
    `).run(req.auth.userId, myRow?.name || req.auth.name, itemId, qty, ppu, total, spec.fLv, Date.now());

    res.json({ ok: true, id: Number(info.lastInsertRowid), itemId, quantity: qty, pricePerUnit: ppu, totalPrice: total });
  });

  app.post('/api/market/buy', requireAuth, (req, res) => {
    const lotId = Number(req.body?.lotId || 0);
    const clientFLv = Number(req.body?.furnaceLv || req.playerRow?.furnace_lv || 1);
    const lot = db.prepare('SELECT * FROM market_listings WHERE id = ?').get(lotId);
    if (!lot || lot.status !== 'active') return res.status(404).json({ ok: false, error: 'Lot already sold or unavailable' });
    if (lot.seller_id === req.auth.userId) return res.status(400).json({ ok: false, error: 'Cannot buy own lot' });

    const isAdmin = Boolean(Number(req.playerRow?.is_admin || 0) === 1);
    const effFLv = Math.max(clientFLv, Number(req.playerRow?.furnace_lv || 1));
    if (!isAdmin && Number(lot.required_furnace_level || 1) > effFLv + 1) {
      return res.status(400).json({ ok: false, error: `Requires Furnace Lv.${Math.max(1, Number(lot.required_furnace_level) - 1)}` });
    }

    // Атомарная защита от двойной покупки двумя игроками одновременно!
    const upd = db.prepare(`
      UPDATE market_listings SET status = 'sold', buyer_id = ?, buyer_name = ?
      WHERE id = ? AND status = 'active'
    `).run(req.auth.userId, req.playerRow?.name || req.auth.name, lotId);
    if (!upd || upd.changes !== 1) {
      return res.status(409).json({ ok: false, error: 'Lot just sold to another player' });
    }

    if (!lot.is_npc) {
      io.to(`user:${lot.seller_id}`).emit('market:sold', {
        lotId: lot.id, itemId: lot.item_id, quantity: lot.quantity,
        totalPrice: lot.total_price, buyerName: req.playerRow?.name || req.auth.name
      });
    }
    res.json({ ok: true, lotId: lot.id, itemId: lot.item_id, quantity: lot.quantity, totalPrice: lot.total_price });
  });

  app.post('/api/market/cancel', requireAuth, (req, res) => {
    const lotId = Number(req.body?.lotId || 0);
    const lot = db.prepare("SELECT * FROM market_listings WHERE id = ? AND seller_id = ? AND status = 'active'").get(lotId, req.auth.userId);
    if (!lot) return res.status(404).json({ ok: false, error: 'Active lot not found' });
    db.prepare("UPDATE market_listings SET status = 'cancelled' WHERE id = ?").run(lotId);
    res.json({ ok: true, itemId: lot.item_id, quantity: lot.quantity });
  });

  app.post('/api/market/claim', requireAuth, (req, res) => {
    const lotId = Number(req.body?.lotId || 0);
    const lot = db.prepare("SELECT * FROM market_listings WHERE id = ? AND seller_id = ? AND status = 'sold' AND proceeds_claimed = 0").get(lotId, req.auth.userId);
    if (!lot) return res.status(404).json({ ok: false, error: 'Nothing to claim' });
    db.prepare('UPDATE market_listings SET proceeds_claimed = 1 WHERE id = ?').run(lotId);
    const gross = Number(lot.total_price || 0);
    const tax = Math.floor(gross * 0.08);
    const netGold = Math.max(1, gross - tax);
    res.json({ ok: true, gross, tax, netGold });
  });

  app.post('/api/market/promote', requireAuth, (req, res) => {
    const lotId = Number(req.body?.lotId || 0);
    const payGold = Boolean(req.body?.payGold);
    const lot = db.prepare("SELECT * FROM market_listings WHERE id = ? AND seller_id = ? AND status = 'active'").get(lotId, req.auth.userId);
    if (!lot) return res.status(404).json({ ok: false, error: 'Active lot not found' });
    const now = Date.now();
    const myRow = db.prepare('SELECT last_promote_at FROM players WHERE user_id = ?').get(req.auth.userId);
    const freeReady = (now - Number(myRow?.last_promote_at || 0)) >= 3 * 3600 * 1000;
    if (!freeReady && !payGold) return res.status(400).json({ ok: false, error: 'Free promote on cooldown (3h)' });
    db.prepare('UPDATE market_listings SET is_promoted = 1 WHERE id = ?').run(lotId);
    if (freeReady) db.prepare('UPDATE players SET last_promote_at = ? WHERE user_id = ?').run(now, req.auth.userId);
    res.json({ ok: true, freeUsed: freeReady, goldCost: freeReady ? 0 : 35 });
  });

  app.post('/api/market/unlock-slot', requireAuth, (req, res) => {
    const myRow = db.prepare('SELECT market_slots FROM players WHERE user_id = ?').get(req.auth.userId);
    const cur = Math.max(3, Math.min(8, Number(myRow?.market_slots || 3)));
    if (cur >= 8) return res.status(400).json({ ok: false, error: 'Max slots (8) unlocked' });
    const nextSlots = cur + 1;
    const goldCost = 120 * (cur - 2);
    db.prepare('UPDATE players SET market_slots = ? WHERE user_id = ?').run(nextSlots, req.auth.userId);
    res.json({ ok: true, marketSlots: nextSlots, goldCost });
  });

  // =========================================================================
  // 7. АСИНХРОННЫЕ ВИЗИТЫ НА БАЗЫ ИГРОКОВ (ОФЛАЙН-ВЗАИМОДЕЙСТВИЕ)
  // =========================================================================
  app.get('/api/visit/:targetUserId', requireAuth, (req, res) => {
    const tid = String(req.params.targetUserId || '').trim();
    const row = db.prepare('SELECT user_id, public_id, name, level, furnace_lv, buildings_json, full_state_json, base_likes FROM players WHERE user_id = ?').get(tid);
    if (!row) return res.status(404).json({ ok: false, error: 'Player not found' });
    const fsObj = safeJsonParse(row.full_state_json, {});
    res.json({
      ok: true,
      target: {
        userId: row.user_id,
        publicId: row.public_id || '#10000',
        name: row.name,
        level: row.level,
        furnaceLv: row.furnace_lv,
        baseLikes: Number(row.base_likes || 0),
        buildings: safeJsonParse(row.buildings_json, []),
        tilledTiles: Array.isArray(fsObj.tilledTiles) ? fsObj.tilledTiles : []
      }
    });
  });

  app.post('/api/visit/:targetUserId/action', requireAuth, (req, res) => {
    const tid = String(req.params.targetUserId || '').trim();
    const action = ['water', 'like', 'gift'].includes(req.body?.action) ? req.body.action : 'like';
    const row = db.prepare('SELECT user_id, name, base_likes, pending_rewards_json FROM players WHERE user_id = ?').get(tid);
    if (!row) return res.status(404).json({ ok: false, error: 'Player not found' });
    const now = Date.now();
    const recent = db.prepare('SELECT id FROM base_visits_log WHERE visitor_id = ? AND target_id = ? AND action = ? AND created_at > ?')
      .get(req.auth.userId, tid, action, now - 12 * 3600 * 1000);
    if (recent) return res.status(400).json({ ok: false, error: 'Already performed today' });

    db.prepare('INSERT INTO base_visits_log (visitor_id, visitor_name, target_id, action, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(req.auth.userId, req.playerRow?.name || req.auth.name, tid, action, now);

    let newLikes = Number(row.base_likes || 0);
    if (action === 'like') {
      newLikes += 1;
      db.prepare('UPDATE players SET base_likes = base_likes + 1 WHERE user_id = ?').run(tid);
    } else if (action === 'gift') {
      const pending = safeJsonParse(row.pending_rewards_json, []);
      pending.push({ reason: `🎁 Подарок от ${req.playerRow?.name || req.auth.name}`, gold: 35, coal: 15 });
      db.prepare('UPDATE players SET pending_rewards_json = ? WHERE user_id = ?').run(JSON.stringify(pending.slice(-15)), tid);
    }

    io.to(`user:${tid}`).emit('visit:notified', {
      visitorName: req.playerRow?.name || req.auth.name,
      action
    });
    res.json({ ok: true, action, baseLikes: newLikes, visitorReward: { gold: 15, xp: 20 } });
  });

  // =========================================================================
  // 8. ПЛАНИРОВЩИК УМНЫХ ПУШЕЙ (НЕ ЧАЩЕ 2 РАЗ В СУТКИ НА ЯЗЫКЕ ИГРОКА)
  // =========================================================================
  setInterval(() => {
    try {
      if (!telegramBot || !telegramBot.enabled) return;
      const now = Date.now();
      const today = new Date(now).toISOString().slice(0, 10);
      const rows = db.prepare("SELECT user_id, lang, drill_energy, drill_updated_at, last_seen, daily_push_count, daily_push_date, last_energy_push_at, last_return_push_at FROM players WHERE user_id LIKE 'tg_%' AND push_enabled = 1 AND is_blocked = 0").all();
      for (const p of rows) {
        if (isUserOnline(p.user_id)) continue;
        const usedToday = p.daily_push_date === today ? Number(p.daily_push_count || 0) : 0;
        if (usedToday >= 2) continue;

        // 1) Энергия Шахты восстановилась до 100/100
        const drill = computeCurrentDrillEnergy(p);
        if (Number(p.drill_energy || 100) < 100 && drill.energy >= 100 && (now - Number(p.last_energy_push_at || 0)) > 12 * 3600 * 1000) {
          db.prepare('UPDATE players SET drill_energy = 100, drill_updated_at = ?, last_energy_push_at = ?, daily_push_date = ?, daily_push_count = ?, last_push_sent_at = ? WHERE user_id = ?')
            .run(now, now, today, usedToday + 1, now, p.user_id);
          telegramBot.sendPushNotification(p.user_id, 'push_mine_full').catch(() => {});
          continue;
        }
        // 2) Сундук возвращения (> 3 дней оффлайн)
        if (p.last_seen && (now - Number(p.last_seen)) > 3 * 86400000 && (now - Number(p.last_return_push_at || 0)) > 72 * 3600 * 1000) {
          db.prepare('UPDATE players SET last_return_push_at = ?, daily_push_date = ?, daily_push_count = ?, last_push_sent_at = ? WHERE user_id = ?')
            .run(now, today, usedToday + 1, now, p.user_id);
          telegramBot.sendPushNotification(p.user_id, 'push_return_chest').catch(() => {});
        }
      }
    } catch {}
  }, 5 * 60 * 1000);

  return { broadcastServerFeed, maintainMarketListings, requireAdminSession };
}

module.exports = { registerV17Routes, MARKET_BASE_PRICES };
