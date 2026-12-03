// =========================================================================
// BOT/SERVER.JS — ПРОДАКШН ОНЛАЙН-СЕРВЕР «ХРОНИКИ ДОЛИНЫ»
// Express + Socket.io + SQLite + Telegram WebApp Auth + Stars (XTR) + Bot + Retention
// Готов к деплою на Railway (PORT, DB_PATH, BOT_TOKEN, BOT_USERNAME, WEBAPP_URL, ADMIN_ID)
// =========================================================================

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');

let Database;
try {
  Database = require('better-sqlite3');
} catch {
  const { DatabaseSync } = require('node:sqlite');
  Database = class NodeSqliteCompat extends DatabaseSync {
    pragma(stmt) { try { this.exec(`PRAGMA ${stmt}`); } catch {} }
  };
}

const { STARS_CATALOG, getStarsItem, normalizeLang } = require('./bot_i18n');
const { createTelegramBot } = require('./telegram');
const { registerV17Routes } = require('./v17_routes');
const { registerV18Routes, getAdminIdsList, PAID_SLOT_STARS_PRICES } = require('./v18_routes');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const DB_PATH = process.env.DB_PATH || './data/game.db';
const BOT_TOKEN = (process.env.BOT_TOKEN || '').trim();
const BOT_USERNAME = (process.env.BOT_USERNAME || 'ValleyChroniclesBot').replace(/^@/, '');
const WEBAPP_URL = (process.env.WEBAPP_URL || '').trim();
const CHANNEL_URL = (process.env.CHANNEL_URL || '').trim();
const ADMIN_IDS = getAdminIdsList();
const ADMIN_ID = ADMIN_IDS[0] || '';
const IS_PROD = process.env.NODE_ENV === 'production';
const ALLOW_DEV_AUTH = !IS_PROD && (!BOT_TOKEN || process.env.ALLOW_DEV_AUTH === '1');

const BOSS_MAX_HP = Number(process.env.BOSS_MAX_HP) || 250000;
const BOSS_INTERVAL_MS = (Number(process.env.BOSS_INTERVAL_HOURS) || 4) * 3600 * 1000;
const BOSS_ATTACK_COOLDOWN_MS = Number(process.env.BOSS_COOLDOWN_MS) || 8000;
const PEACE_SHIELD_MS = (Number(process.env.PEACE_SHIELD_HOURS) || 4) * 3600 * 1000;

const PROJECT_ROOT = path.resolve(__dirname, '..');
const DIST_ROOT = path.join(PROJECT_ROOT, 'dist');
const CLIENT_ROOT = fs.existsSync(path.join(DIST_ROOT, 'index.html')) ? DIST_ROOT : PROJECT_ROOT;

// =========================================================================
// 1. БАЗА ДАННЫХ SQLITE + БЕЗОПАСНЫЕ МИГРАЦИИ
// =========================================================================
const resolvedDbPath = path.resolve(DB_PATH);
fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true });
const db = new Database(resolvedDbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS players (
    user_id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT 'Герой',
    username TEXT NOT NULL DEFAULT '',
    lang TEXT NOT NULL DEFAULT 'ru',
    push_enabled INTEGER NOT NULL DEFAULT 1,
    furnace_lv INTEGER NOT NULL DEFAULT 1,
    xp INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 1,
    difficulty TEXT NOT NULL DEFAULT 'normal',
    resources_json TEXT NOT NULL DEFAULT '{}',
    buildings_json TEXT NOT NULL DEFAULT '[]',
    slots_json TEXT NOT NULL DEFAULT '[]',
    army_json TEXT NOT NULL DEFAULT '[]',
    defense_json TEXT NOT NULL DEFAULT '[]',
    unit_levels_json TEXT NOT NULL DEFAULT '{"infantry":1,"archer":1,"armored_car":1}',
    full_state_json TEXT NOT NULL DEFAULT '{}',
    clan_id INTEGER DEFAULT NULL,
    clan_role TEXT DEFAULT NULL,
    clan_points INTEGER NOT NULL DEFAULT 0,
    boss_damage_total INTEGER NOT NULL DEFAULT 0,
    war_stars INTEGER NOT NULL DEFAULT 0,
    shield_until INTEGER NOT NULL DEFAULT 0,
    pending_rewards_json TEXT NOT NULL DEFAULT '[]',
    referred_by TEXT DEFAULT NULL,
    referral_rewarded INTEGER NOT NULL DEFAULT 0,
    referrals_count INTEGER NOT NULL DEFAULT 0,
    daily_streak INTEGER NOT NULL DEFAULT 0,
    last_daily_claim TEXT NOT NULL DEFAULT '',
    pass_xp INTEGER NOT NULL DEFAULT 0,
    pass_premium_until INTEGER NOT NULL DEFAULT 0,
    pass_claimed_json TEXT NOT NULL DEFAULT '{"free":[],"premium":[]}',
    daily_quests_date TEXT NOT NULL DEFAULT '',
    daily_quests_json TEXT NOT NULL DEFAULT '{}',
    vip_until INTEGER NOT NULL DEFAULT 0,
    second_queue_until INTEGER NOT NULL DEFAULT 0,
    furnace_skin TEXT NOT NULL DEFAULT 'default',
    stars_owned_json TEXT NOT NULL DEFAULT '{}',
    last_fuel_push_at INTEGER NOT NULL DEFAULT 0,
    notified_builds_json TEXT NOT NULL DEFAULT '[]',
    support_mode TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL DEFAULT 0,
    last_seen INTEGER NOT NULL DEFAULT 0,
    last_visit_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS clans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    tag TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#f59e0b',
    emblem TEXT NOT NULL DEFAULT '🛡️',
    is_open INTEGER NOT NULL DEFAULT 1,
    min_rating INTEGER NOT NULL DEFAULT 0,
    leader_id TEXT NOT NULL,
    war_stars INTEGER NOT NULL DEFAULT 0,
    boss_damage INTEGER NOT NULL DEFAULT 0,
    clan_points INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS clan_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    clan_id INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_clan_msg_clan ON clan_messages(clan_id, id DESC);

  CREATE TABLE IF NOT EXISTS clan_help_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    clan_id INTEGER NOT NULL,
    requester_id TEXT NOT NULL,
    requester_name TEXT NOT NULL,
    building_uid TEXT NOT NULL,
    building_name TEXT NOT NULL,
    target_level INTEGER NOT NULL DEFAULT 1,
    finish_at INTEGER NOT NULL,
    helps_count INTEGER NOT NULL DEFAULT 0,
    max_helps INTEGER NOT NULL DEFAULT 5,
    helpers_json TEXT NOT NULL DEFAULT '[]',
    completed INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_clan_help_clan ON clan_help_requests(clan_id, completed);

  CREATE TABLE IF NOT EXISTS clan_gifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    clan_id INTEGER NOT NULL,
    sender_id TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    claimers_json TEXT NOT NULL DEFAULT '[]',
    max_claims INTEGER NOT NULL DEFAULT 30,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_clan_gifts_clan ON clan_gifts(clan_id, id DESC);

  CREATE TABLE IF NOT EXISTS world_boss_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    cycle_num INTEGER NOT NULL DEFAULT 1,
    name TEXT NOT NULL DEFAULT 'Бронированный Левиафан',
    hp INTEGER NOT NULL,
    max_hp INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    spawned_at INTEGER NOT NULL,
    next_spawn_at INTEGER NOT NULL,
    last_killed_at INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS world_boss_damage (
    cycle_num INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    clan_id INTEGER DEFAULT NULL,
    clan_tag TEXT NOT NULL DEFAULT '',
    damage INTEGER NOT NULL DEFAULT 0,
    attacks INTEGER NOT NULL DEFAULT 0,
    last_attack_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (cycle_num, user_id)
  );

  CREATE TABLE IF NOT EXISTS pvp_battles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attacker_id TEXT NOT NULL,
    attacker_name TEXT NOT NULL,
    defender_id TEXT NOT NULL,
    defender_name TEXT NOT NULL,
    attacker_clan_id INTEGER DEFAULT NULL,
    defender_clan_id INTEGER DEFAULT NULL,
    stars INTEGER NOT NULL DEFAULT 0,
    won INTEGER NOT NULL DEFAULT 0,
    loot_json TEXT NOT NULL DEFAULT '{}',
    summary_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS stars_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    charge_id TEXT UNIQUE NOT NULL,
    user_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    amount_xtr INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'paid',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS support_tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    tg_chat_id TEXT NOT NULL,
    username TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'general',
    status TEXT NOT NULL DEFAULT 'open',
    admin_msg_id TEXT DEFAULT NULL,
    message_text TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    answered_at INTEGER DEFAULT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_support_admin_msg ON support_tickets(admin_msg_id);

  CREATE TABLE IF NOT EXISTS daily_limits (
    user_id TEXT NOT NULL,
    limit_key TEXT NOT NULL,
    utc_date TEXT NOT NULL,
    used_count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, limit_key, utc_date)
  );

  CREATE TABLE IF NOT EXISTS citadel_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    season_num INTEGER NOT NULL DEFAULT 1,
    hp INTEGER NOT NULL DEFAULT 500000,
    max_hp INTEGER NOT NULL DEFAULT 500000,
    guardian_clan_id INTEGER DEFAULT NULL,
    guardian_clan_name TEXT NOT NULL DEFAULT '',
    guardian_clan_tag TEXT NOT NULL DEFAULT '',
    guardian_since INTEGER NOT NULL DEFAULT 0,
    dev_assault_open INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS citadel_contributions (
    season_num INTEGER NOT NULL,
    clan_id INTEGER NOT NULL,
    clan_name TEXT NOT NULL DEFAULT '',
    clan_tag TEXT NOT NULL DEFAULT '',
    influence INTEGER NOT NULL DEFAULT 0,
    assault_damage INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (season_num, clan_id)
  );

  CREATE TABLE IF NOT EXISTS valley_market_lots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bucket INTEGER NOT NULL,
    item_id TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 1,
    price_gold INTEGER NOT NULL DEFAULT 50,
    min_furnace_lv INTEGER NOT NULL DEFAULT 1,
    caravan_key TEXT NOT NULL DEFAULT 'valley',
    sold_by_json TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_market_lots_bucket ON valley_market_lots(bucket);

  CREATE TABLE IF NOT EXISTS friendships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    requester_id TEXT NOT NULL,
    addressee_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(requester_id, addressee_id)
  );
  CREATE INDEX IF NOT EXISTS idx_friendships_req ON friendships(requester_id, status);
  CREATE INDEX IF NOT EXISTS idx_friendships_addr ON friendships(addressee_id, status);

  CREATE TABLE IF NOT EXISTS private_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id TEXT NOT NULL,
    receiver_id TEXT NOT NULL,
    sender_name TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_pm_pair ON private_messages(sender_id, receiver_id, id DESC);
  CREATE INDEX IF NOT EXISTS idx_pm_unread ON private_messages(receiver_id, is_read);

  CREATE TABLE IF NOT EXISTS friend_gifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id TEXT NOT NULL,
    receiver_id TEXT NOT NULL,
    sender_name TEXT NOT NULL DEFAULT '',
    gift_kind TEXT NOT NULL DEFAULT 'daily_free',
    reward_json TEXT NOT NULL DEFAULT '{}',
    utc_date TEXT NOT NULL DEFAULT '',
    claimed INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_fgifts_recv ON friend_gifts(receiver_id, claimed);
  CREATE INDEX IF NOT EXISTS idx_fgifts_daily ON friend_gifts(sender_id, utc_date);
`);

// Мягкая миграция колонок для уже существующих БД (без потери прогресса)
const EXTRA_PLAYER_COLS = [
  "username TEXT NOT NULL DEFAULT ''",
  "lang TEXT NOT NULL DEFAULT 'ru'",
  "push_enabled INTEGER NOT NULL DEFAULT 1",
  "referred_by TEXT DEFAULT NULL",
  "referral_rewarded INTEGER NOT NULL DEFAULT 0",
  "referrals_count INTEGER NOT NULL DEFAULT 0",
  "daily_streak INTEGER NOT NULL DEFAULT 0",
  "last_daily_claim TEXT NOT NULL DEFAULT ''",
  "pass_xp INTEGER NOT NULL DEFAULT 0",
  "pass_premium_until INTEGER NOT NULL DEFAULT 0",
  "pass_claimed_json TEXT NOT NULL DEFAULT '{\"free\":[],\"premium\":[]}'",
  "daily_quests_date TEXT NOT NULL DEFAULT ''",
  "daily_quests_json TEXT NOT NULL DEFAULT '{}'",
  "vip_until INTEGER NOT NULL DEFAULT 0",
  "second_queue_until INTEGER NOT NULL DEFAULT 0",
  "furnace_skin TEXT NOT NULL DEFAULT 'default'",
  "stars_owned_json TEXT NOT NULL DEFAULT '{}'",
  "last_fuel_push_at INTEGER NOT NULL DEFAULT 0",
  "notified_builds_json TEXT NOT NULL DEFAULT '[]'",
  "support_mode TEXT NOT NULL DEFAULT ''",
  "created_at INTEGER NOT NULL DEFAULT 0",
  "last_seen INTEGER NOT NULL DEFAULT 0",
  "furnace_star INTEGER NOT NULL DEFAULT 0",
  "furnace_temper_stage INTEGER NOT NULL DEFAULT 0",
  "energy_crystals INTEGER NOT NULL DEFAULT 0",
  "valley_blueprints INTEGER NOT NULL DEFAULT 0",
  "speedups_json TEXT NOT NULL DEFAULT '{\"5m\":4,\"15m\":2,\"1h\":0,\"4h\":0}'",
  "drill_energy INTEGER NOT NULL DEFAULT 100",
  "drill_updated_at INTEGER NOT NULL DEFAULT 0",
  "max_mine_floor INTEGER NOT NULL DEFAULT 1",
  "auto_drill_claimed_at INTEGER NOT NULL DEFAULT 0",
  "tech_levels_json TEXT NOT NULL DEFAULT '{\"economy\":0,\"engineering\":0,\"military\":0}'",
  "tech_research_json TEXT NOT NULL DEFAULT '{}'",
  "return_stone_owned INTEGER NOT NULL DEFAULT 0",
  "telegram_id TEXT DEFAULT NULL",
  "public_id TEXT DEFAULT NULL"
];
for (const colDef of EXTRA_PLAYER_COLS) {
  try { db.exec(`ALTER TABLE players ADD COLUMN ${colDef}`); } catch {}
}

function initCitadelRow() {
  const existing = db.prepare('SELECT * FROM citadel_state WHERE id = 1').get();
  if (!existing) {
    db.prepare(`
      INSERT INTO citadel_state (id, season_num, hp, max_hp, guardian_clan_id, guardian_clan_name, guardian_clan_tag, guardian_since, dev_assault_open, updated_at)
      VALUES (1, 1, 500000, 500000, NULL, '', '', 0, 0, ?)
    `).run(Date.now());
  }
}
initCitadelRow();

function getDailyLimitUsed(userId, limitKey) {
  const today = todayUtcKey();
  const r = db.prepare('SELECT used_count FROM daily_limits WHERE user_id = ? AND limit_key = ? AND utc_date = ?')
    .get(userId, limitKey, today);
  return r ? Number(r.used_count || 0) : 0;
}

function incrementDailyLimit(userId, limitKey, delta = 1) {
  const today = todayUtcKey();
  db.prepare(`
    INSERT INTO daily_limits (user_id, limit_key, utc_date, used_count)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, limit_key, utc_date) DO UPDATE SET used_count = used_count + excluded.used_count
  `).run(userId, limitKey, today, delta);
  return getDailyLimitUsed(userId, limitKey);
}

const SPEEDUP_DURATIONS_SEC = { '5m': 300, '15m': 900, '1h': 3600, '4h': 14400 };
const DRILL_ENERGY_MAX = 100;
const DRILL_REGEN_MS = 10 * 60 * 1000;

function computeCurrentDrillEnergy(row) {
  const now = Date.now();
  const stored = Math.max(0, Math.min(DRILL_ENERGY_MAX, Number(row.drill_energy ?? DRILL_ENERGY_MAX)));
  const lastAt = Number(row.drill_updated_at || now);
  if (stored >= DRILL_ENERGY_MAX) return { energy: DRILL_ENERGY_MAX, updatedAt: now };
  // +10 ⚡ каждые 10 минут (600000 мс) включая оффлайн-прогресс!
  const ticks = Math.floor(Math.max(0, now - lastAt) / DRILL_REGEN_MS);
  if (ticks <= 0) return { energy: stored, updatedAt: lastAt };
  const nextVal = Math.min(DRILL_ENERGY_MAX, stored + ticks * 10);
  const nextUpdated = nextVal >= DRILL_ENERGY_MAX ? now : (lastAt + ticks * DRILL_REGEN_MS);
  return { energy: nextVal, updatedAt: nextUpdated };
}

function isCitadelAssaultWindowNow(citadel) {
  if (citadel && Number(citadel.dev_assault_open) === 1) return true;
  const d = new Date();
  return d.getUTCDay() === 6 && d.getUTCHours() >= 18 && d.getUTCHours() < 21;
}

function getGuardianClanId() {
  const c = db.prepare('SELECT guardian_clan_id FROM citadel_state WHERE id = 1').get();
  return c ? c.guardian_clan_id : null;
}

function safeJsonParse(raw, fallback) {
  try { return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
}

// =========================================================================
// 2. КОНФИГУРАЦИЯ ПРОПУСКА ДОЛИНЫ (SEASON PASS) И 7-ДНЕВНОЙ СЕРИИ
// =========================================================================
const DAILY_QUEST_DEFS = [
  { id: 'furnace_refuel', target: 1, xp: 40, reward: { coal: 25, gold: 25, energy_crystals: 2 } },
  { id: 'clan_help',      target: 1, xp: 45, reward: { gold: 35, speedup_5m: 2, energy_crystals: 2 } },
  { id: 'boss_attack',    target: 1, xp: 50, reward: { steel: 15, parts: 8, energy_crystals: 3, valley_blueprints: 2 } },
  { id: 'gather_res',     target: 5, xp: 35, reward: { wood: 30, stone: 25, speedup_5m: 1 } },
  { id: 'train_unit',     target: 1, xp: 45, reward: { provisions: 30, gold: 30, valley_blueprints: 2 } },
  { id: 'build_upgrade',  target: 1, xp: 45, reward: { coal: 30, speedup_15m: 1, energy_crystals: 2 } }
];

const SEASON_PASS_TIERS = [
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

const DAILY_STREAK_REWARDS = [
  { day: 1, reward: { coal: 45, gold: 60 } },
  { day: 2, reward: { wood: 50, iron: 25, speedups: 1 } },
  { day: 3, reward: { provisions: 45, steel: 18, gold: 90 } },
  { day: 4, reward: { coal: 80, parts: 16, speedups: 2 } },
  { day: 5, reward: { steel: 30, gold: 140, blueprints: 1 } },
  { day: 6, reward: { coal: 120, parts: 28, speedups: 3 } },
  { day: 7, reward: { blueprints: 3, speedups: 8, gold: 300, steel: 45 } }
];

function todayUtcKey() {
  return new Date().toISOString().slice(0, 10);
}

function getOrResetDailyQuests(row) {
  const today = todayUtcKey();
  let qObj = safeJsonParse(row.daily_quests_json, {});
  if (row.daily_quests_date !== today) {
    qObj = {};
    DAILY_QUEST_DEFS.forEach(q => { qObj[q.id] = { progress: 0, claimed: false }; });
    db.prepare('UPDATE players SET daily_quests_date = ?, daily_quests_json = ? WHERE user_id = ?')
      .run(today, JSON.stringify(qObj), row.user_id);
  } else {
    DAILY_QUEST_DEFS.forEach(q => {
      if (!qObj[q.id]) qObj[q.id] = { progress: 0, claimed: false };
    });
  }
  return qObj;
}

function bumpDailyQuest(userId, questId, delta = 1) {
  const def = DAILY_QUEST_DEFS.find(q => q.id === questId);
  if (!def) return null;
  const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(userId);
  if (!row) return null;
  const qObj = getOrResetDailyQuests(row);
  qObj[questId].progress = Math.min(def.target, (qObj[questId].progress || 0) + Math.max(1, Number(delta) || 1));
  db.prepare('UPDATE players SET daily_quests_json = ? WHERE user_id = ?').run(JSON.stringify(qObj), userId);
  return qObj;
}

function initWorldBossRow() {
  const existing = db.prepare('SELECT * FROM world_boss_state WHERE id = 1').get();
  if (!existing) {
    const now = Date.now();
    db.prepare(`
      INSERT INTO world_boss_state (id, cycle_num, name, hp, max_hp, status, spawned_at, next_spawn_at, last_killed_at)
      VALUES (1, 1, 'Бронированный Левиафан', ?, ?, 'active', ?, ?, 0)
    `).run(BOSS_MAX_HP, BOSS_MAX_HP, now, now + BOSS_INTERVAL_MS);
  }
}
initWorldBossRow();

function seedRivalBasesIfEmpty() {
  const botIds = ['npc_citadel_north', 'npc_citadel_iron'];
  const exists = db.prepare('SELECT COUNT(*) AS c FROM players WHERE user_id IN (?, ?)').get(botIds[0], botIds[1]);
  if (exists && exists.c >= 2) return;
  const now = Date.now();
  const ins = db.prepare(`
    INSERT OR IGNORE INTO players (
      user_id, name, furnace_lv, xp, level, difficulty,
      resources_json, buildings_json, army_json, defense_json, unit_levels_json,
      war_stars, shield_until, created_at, last_seen, last_visit_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'normal', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
  `);
  ins.run(
    'npc_citadel_north', 'Форт Северного Волка', 2, 420, 3,
    JSON.stringify({ gold: 240, coal: 120, iron: 90, steel: 48, provisions: 110, parts: 30 }),
    JSON.stringify([
      { uid: 'f1', type: 'central_furnace', level: 2 },
      { uid: 'm1', type: 'base_mine', level: 2 },
      { uid: 'w1', type: 'warehouse', level: 1 }
    ]),
    JSON.stringify([
      { uid: 'g1', unitClass: 'infantry', hp: 115, maxHp: 115, dmg: 0.9, armor: 0.25 },
      { uid: 'g2', unitClass: 'infantry', hp: 115, maxHp: 115, dmg: 0.9, armor: 0.25 }
    ]),
    JSON.stringify([{ uid: 't1', type: 'trap_spikes', level: 1 }]),
    JSON.stringify({ infantry: 1, archer: 1, armored_car: 1 }),
    4, now, now, now, now
  );
  ins.run(
    'npc_citadel_iron', 'Железный Бастион', 4, 1180, 6,
    JSON.stringify({ gold: 520, coal: 220, iron: 160, steel: 115, provisions: 180, parts: 80 }),
    JSON.stringify([
      { uid: 'f2', type: 'central_furnace', level: 4 },
      { uid: 'b2', type: 'barracks', level: 2 },
      { uid: 'h2', type: 'hangar', level: 1 }
    ]),
    JSON.stringify([
      { uid: 'g1', unitClass: 'infantry', hp: 140, maxHp: 140, dmg: 1.1, armor: 0.25 },
      { uid: 'g2', unitClass: 'archer', hp: 85, maxHp: 85, dmg: 1.6, armor: 0.05 },
      { uid: 'g3', unitClass: 'armored_car', hp: 260, maxHp: 260, dmg: 2.4, armor: 0.50 }
    ]),
    JSON.stringify([
      { uid: 't1', type: 'trap_spikes', level: 2 },
      { uid: 't2', type: 'trap_minefield', level: 1 },
      { uid: 't3', type: 'trap_turret', level: 2 }
    ]),
    JSON.stringify({ infantry: 2, archer: 2, armored_car: 1 }),
    11, now, now, now, now
  );
}
seedRivalBasesIfEmpty();

// =========================================================================
// 3. АВТОРИЗАЦИЯ TELEGRAM WEBAPP INITDATA + УНИКАЛЬНЫЕ GUEST-СЕССИИ (БЕЗ ОБЩЕГО ID!)
// =========================================================================
function verifyTelegramInitData(initDataRaw) {
  if (!initDataRaw || !BOT_TOKEN) return null;
  try {
    const params = new URLSearchParams(initDataRaw);
    const receivedHash = params.get('hash');
    if (!receivedHash) return null;

    const authDate = Number(params.get('auth_date') || 0);
    const nowSec = Math.floor(Date.now() / 1000);
    // Допускаем до 7 дней для свёрнутых Mini App, при этом строго проверяя HMAC-SHA256 подпись
    if (authDate > 0 && Math.abs(nowSec - authDate) > 7 * 86400) return null;

    const pairs = [];
    for (const [k, v] of params.entries()) {
      if (k !== 'hash') pairs.push(`${k}=${v}`);
    }
    pairs.sort();
    const dataCheckString = pairs.join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
    const expectedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    const a = Buffer.from(receivedHash, 'hex');
    const b = Buffer.from(expectedHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const userRaw = params.get('user');
    const userObj = userRaw ? JSON.parse(userRaw) : null;
    if (!userObj || !userObj.id) return null;

    const fullName = [userObj.first_name, userObj.last_name].filter(Boolean).join(' ').trim()
      || userObj.username || `Hero_${userObj.id}`;
    return {
      userId: `tg_${userObj.id}`,
      telegramId: String(userObj.id),
      name: fullName.slice(0, 22),
      username: userObj.username ? `@${userObj.username}` : '',
      lang: normalizeLang(userObj.language_code),
      isDev: false,
      authSource: 'telegram-hmac'
    };
  } catch {
    return null;
  }
}

function parseUnverifiedTelegramUser(initDataRaw, telegramId, telegramUser) {
  try {
    if (initDataRaw) {
      const params = new URLSearchParams(initDataRaw);
      const userRaw = params.get('user');
      const u = userRaw ? JSON.parse(userRaw) : null;
      if (u && u.id) {
        const fullName = [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || u.username || `Hero_${u.id}`;
        return {
          userId: `tg_${u.id}`,
          telegramId: String(u.id),
          name: fullName.slice(0, 22),
          username: u.username ? `@${u.username}` : '',
          lang: normalizeLang(u.language_code),
          isDev: !IS_PROD,
          authSource: 'telegram-unverified'
        };
      }
    }
    let uObj = telegramUser;
    if (typeof uObj === 'string' && uObj) {
      try { uObj = JSON.parse(decodeURIComponent(uObj)); } catch { uObj = safeJsonParse(uObj, null); }
    }
    const cleanTgId = String(uObj?.id || telegramId || '').replace(/[^0-9]/g, '').slice(0, 24);
    if (cleanTgId) {
      const fullName = [uObj?.first_name, uObj?.last_name].filter(Boolean).join(' ').trim()
        || uObj?.username || `Hero_${cleanTgId}`;
      return {
        userId: `tg_${cleanTgId}`,
        telegramId: cleanTgId,
        name: fullName.slice(0, 22),
        username: uObj?.username ? `@${uObj.username}` : '',
        lang: normalizeLang(uObj?.language_code),
        isDev: !IS_PROD,
        authSource: 'telegram-id'
      };
    }
  } catch {}
  return null;
}

function authenticateCredentials({ initData, telegramId, telegramUser, guestId, devUser, devName }) {
  // 1) Telegram Mini App initData с криптографической проверкой подписи BOT_TOKEN
  if (initData) {
    if (BOT_TOKEN) {
      const tgUser = verifyTelegramInitData(initData);
      if (tgUser) return tgUser;
      // В продакшене при наличии BOT_TOKEN невалидная подпись строго отклоняется (401)!
      if (IS_PROD) return null;
    } else {
      // Если BOT_TOKEN ещё не задан в env, всё равно выделяем уникального пользователя по его Telegram ID
      const parsed = parseUnverifiedTelegramUser(initData, telegramId, telegramUser);
      if (parsed) return parsed;
    }
  }

  // 2) Переданный telegramId без initData (разрешено только вне строгого продакшена с BOT_TOKEN)
  if ((telegramId || telegramUser) && !(IS_PROD && BOT_TOKEN)) {
    const parsed = parseUnverifiedTelegramUser('', telegramId, telegramUser);
    if (parsed) return parsed;
  }

  // 3) Обычный браузер вне Telegram: строго уникальный guest_<uuid> из localStorage клиента
  const cleanGuest = String(guestId || '').trim();
  if (/^guest_[a-zA-Z0-9_-]{8,64}$/.test(cleanGuest)) {
    return {
      userId: cleanGuest,
      telegramId: null,
      name: `Hero_${cleanGuest.slice(-4).toUpperCase()}`,
      username: '',
      lang: 'ru',
      isDev: !IS_PROD,
      authSource: 'guest-uuid'
    };
  }

  // 4) Явный локальный dev-режим (только когда передан явный devUser; НИКАКОГО общего дефолтного ID!)
  if (ALLOW_DEV_AUTH && devUser) {
    const rawId = String(devUser).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    if (rawId) {
      const cleanName = String(devName || rawId).trim().slice(0, 22) || 'Герой';
      return { userId: rawId, telegramId: null, name: cleanName, username: '', lang: 'ru', isDev: true, authSource: 'dev' };
    }
  }

  return null;
}

function generateUniquePublicId() {
  for (let i = 0; i < 40; i++) {
    const num = 10000 + Math.floor(Math.random() * 89999);
    const code = `#${num}`;
    const exists = db.prepare('SELECT user_id FROM players WHERE public_id = ?').get(code);
    if (!exists) return code;
  }
  return `#${Date.now().toString().slice(-6)}`;
}

function ensurePlayerRow(auth) {
  const now = Date.now();
  const tgIdVal = auth.telegramId || (String(auth.userId).startsWith('tg_') ? String(auth.userId).slice(3) : null);
  let row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(auth.userId);
  if (!row) {
    const pubId = generateUniquePublicId();
    const defRes = { gold: 90, wood: 36, stone: 28, coal: 48, iron: 24, steel: 0, provisions: 36, parts: 0, blueprints: 0, speedups: 3 };
    db.prepare(`
      INSERT INTO players (user_id, telegram_id, public_id, name, username, lang, furnace_lv, xp, level, resources_json, created_at, last_seen, last_visit_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 1, ?, ?, ?, ?, ?)
    `).run(auth.userId, tgIdVal, pubId, auth.name, auth.username || '', auth.lang || 'ru', JSON.stringify(defRes), now, now, now, now);
    row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(auth.userId);
  } else {
    let pubId = row.public_id;
    if (!pubId) {
      pubId = generateUniquePublicId();
      db.prepare('UPDATE players SET public_id = ? WHERE user_id = ?').run(pubId, auth.userId);
      row.public_id = pubId;
    }
    db.prepare("UPDATE players SET last_seen = ?, telegram_id = COALESCE(telegram_id, ?), username = COALESCE(NULLIF(?, ''), username) WHERE user_id = ?")
      .run(now, tgIdVal, auth.username || '', auth.userId);
  }
  return row;
}

function queuePlayerReward(userId, rewardObj, reason) {
  const row = db.prepare('SELECT pending_rewards_json FROM players WHERE user_id = ?').get(userId);
  if (!row) return;
  const list = safeJsonParse(row.pending_rewards_json, []);
  list.push({ id: `rew_${Date.now()}_${Math.floor(Math.random() * 9999)}`, reason, reward: rewardObj, createdAt: Date.now() });
  db.prepare('UPDATE players SET pending_rewards_json = ? WHERE user_id = ?').run(JSON.stringify(list.slice(-30)), userId);
}

// =========================================================================
// 4. EXPRESS, SOCKET.IO И УЧЁТ ОНЛАЙНА ПО USER_ID (ДЕДУПЛИКАЦИЯ ВКЛАДОК)
// =========================================================================
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingInterval: 10000,
  pingTimeout: 20000
});

// Map<userId, Set<socketId>> — несколько вкладок одного игрока = 1 онлайн!
const activeSocketsByUser = new Map();

function getTotalOnlineUsers() {
  return activeSocketsByUser.size;
}
function isUserOnline(userId) {
  const s = activeSocketsByUser.get(userId);
  return Boolean(s && s.size > 0);
}
function broadcastOnlineStats() {
  const totalOnline = getTotalOnlineUsers();
  const onlineUserIds = Array.from(activeSocketsByUser.keys());
  io.to('global').emit('online_stats', { totalOnline, onlineUserIds });
}

// =========================================================================
// 5. TELEGRAM STARS (XTR): ПРОВЕРКА ЛИМИТОВ, НАЧИСЛЕНИЕ, ВОЗВРАТ
// =========================================================================
function validateStarsPurchase(userId, itemId) {
  const item = getStarsItem(itemId);
  if (!item) return { ok: false, errKey: 'pay_err_limit' };
  const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(userId);
  if (!row) return { ok: false, errKey: 'pay_err_limit' };

  const owned = safeJsonParse(row.stars_owned_json, {});
  const now = Date.now();

  if (item.oneTime && owned[item.id]) return { ok: false, errKey: 'pay_err_limit' };
  if (item.dailyCap && getDailyLimitUsed(userId, `stars:${item.id}`) >= item.dailyCap) {
    return { ok: false, errKey: 'pay_err_limit' };
  }
  if (item.requiresClan && !row.clan_id) return { ok: false, errKey: 'pay_err_clan' };
  if (item.minFurnaceLv && (row.furnace_lv || 1) < item.minFurnaceLv) return { ok: false, errKey: 'pay_err_furnace' };
  if (item.cooldownDays) {
    const lastTs = Number(owned[`${item.id}_at`] || 0);
    if (lastTs > 0 && (now - lastTs) < item.cooldownDays * 86400 * 1000) {
      return { ok: false, errKey: 'pay_err_limit' };
    }
  }
  if (item.isPaidMarketSlot) {
    const curPaid = Math.max(0, Number(row.paid_market_slots || 0));
    if (curPaid >= 10) return { ok: false, errKey: 'pay_err_limit' };
    const dynamicPrice = PAID_SLOT_STARS_PRICES[curPaid] || 100;
    return { ok: true, item: { ...item, stars: dynamicPrice }, row };
  }
  return { ok: true, item, row };
}

function fulfillStarsPurchase(userId, itemId, amountXtr, chargeId) {
  const check = validateStarsPurchase(userId, itemId);
  if (!check.ok) return check;

  // Идемпотентность по chargeId
  const dup = db.prepare('SELECT id FROM stars_payments WHERE charge_id = ?').get(chargeId);
  if (dup) return { ok: true, duplicate: true };

  const now = Date.now();
  const { item, row } = check;
  const owned = safeJsonParse(row.stars_owned_json, {});
  const grant = {};
  let newShield = row.shield_until || 0;
  let newPassPrem = row.pass_premium_until || 0;
  let newVip = row.vip_until || 0;
  let newQueue2 = row.second_queue_until || 0;
  let newSkin = row.furnace_skin || 'default';
  let newReturnStone = Number(row.return_stone_owned || 0);
  let speedupsPack = safeJsonParse(row.speedups_json, { '5m': 4, '15m': 2, '1h': 0, '4h': 0 });
  let grantArmoredCar = false;
  let clanGiftCreated = null;

  if (item.id === 'fuel_boost_pack') {
    incrementDailyLimit(userId, 'stars:fuel_boost_pack', 1);
    grant.coal = 180;
    grant.speedup_15m = 4;
    grant.speedup_1h = 2;
    speedupsPack['15m'] = (speedupsPack['15m'] || 0) + 4;
    speedupsPack['1h'] = (speedupsPack['1h'] || 0) + 2;
  } else if (item.id === 'return_stone') {
    owned[item.id] = true;
    newReturnStone = 1;
  } else if (item.id === 'starter_survivor_pack') {
    owned[item.id] = true;
    newQueue2 = Math.max(now, newQueue2) + 72 * 3600 * 1000;
    newSkin = 'gold_survivor';
    grant.wood = 150; grant.stone = 120; grant.iron = 80; grant.coal = 100; grant.speedup_15m = 5;
    speedupsPack['15m'] = (speedupsPack['15m'] || 0) + 5;
  } else if (item.id === 'valley_shield_24h') {
    newShield = Math.max(now, newShield) + 24 * 3600 * 1000;
    grant.coal = 360;
  } else if (item.id === 'clan_supply_chest') {
    grant.gold = 150; grant.coal = 100; grant.steel = 25; grant.parts = 18;
    if (row.clan_id) {
      const gIns = db.prepare(`
        INSERT INTO clan_gifts (clan_id, sender_id, sender_name, claimers_json, max_claims, created_at)
        VALUES (?, ?, ?, '[]', 30, ?)
      `).run(row.clan_id, userId, row.name, now);
      clanGiftCreated = {
        id: Number(gIns.lastInsertRowid),
        clan_id: row.clan_id,
        sender_id: userId,
        sender_name: row.name,
        claimers: [],
        max_claims: 30,
        created_at: now
      };
    }
  } else if (item.id === 'armored_commander_pack') {
    owned[`${item.id}_at`] = now;
    grantArmoredCar = true;
    grant.blueprints = 3;
    grant.parts = 60;
    grant.steel = 35;
  } else if (item.id === 'valley_season_pass') {
    newPassPrem = Math.max(now, newPassPrem) + 30 * 86400 * 1000;
  } else if (item.id === 'vip_keeper_30d') {
    newVip = Math.max(now, newVip) + 30 * 86400 * 1000;
    newQueue2 = Math.max(now, newQueue2, newVip);
  } else if (item.valleyCoins > 0) {
    db.prepare('UPDATE players SET valley_coins = COALESCE(valley_coins, 100) + ? WHERE user_id = ?')
      .run(item.valleyCoins, userId);
    grant.valley_coins = item.valleyCoins;
  } else if (item.isPaidMarketSlot) {
    db.prepare('UPDATE players SET paid_market_slots = MIN(10, COALESCE(paid_market_slots, 0) + 1) WHERE user_id = ?')
      .run(userId);
  }

  db.prepare(`
    INSERT INTO stars_payments (charge_id, user_id, item_id, amount_xtr, status, created_at)
    VALUES (?, ?, ?, ?, 'paid', ?)
  `).run(chargeId, userId, item.id, Number(amountXtr || item.stars), now);

  db.prepare(`
    UPDATE players SET
      shield_until = ?, pass_premium_until = ?, vip_until = ?, second_queue_until = ?,
      furnace_skin = ?, stars_owned_json = ?, return_stone_owned = ?, speedups_json = ?, updated_at = ?
    WHERE user_id = ?
  `).run(newShield, newPassPrem, newVip, newQueue2, newSkin, JSON.stringify(owned), newReturnStone, JSON.stringify(speedupsPack), now, userId);

  if (Object.keys(grant).length > 0) {
    queuePlayerReward(userId, grant, `⭐ ${item.names[normalizeLang(row.lang)] || item.names.en}`);
  }

  const payload = {
    itemId: item.id,
    grant,
    grantArmoredCar,
    shieldUntil: newShield,
    passPremiumUntil: newPassPrem,
    vipUntil: newVip,
    secondQueueUntil: newQueue2,
    furnaceSkin: newSkin,
    returnStoneOwned: Boolean(newReturnStone),
    speedupsPack,
    fuelPackDailyUsed: getDailyLimitUsed(userId, 'stars:fuel_boost_pack'),
    starsOwned: owned
  };
  io.to(`user:${userId}`).emit('stars:purchased', payload);

  if (clanGiftCreated && row.clan_id) {
    io.to(`clan:${row.clan_id}`).emit('clan:gift:dropped', clanGiftCreated);
    io.to(`clan:${row.clan_id}`).emit('clan:updated', buildClanDetailPayload(row.clan_id));
  }

  return { ok: true, ...payload, clanGift: clanGiftCreated };
}

function revokeStarsPurchase(chargeId) {
  const pay = db.prepare('SELECT * FROM stars_payments WHERE charge_id = ?').get(chargeId);
  if (!pay || pay.status === 'refunded') return;
  db.prepare("UPDATE stars_payments SET status = 'refunded' WHERE charge_id = ?").run(chargeId);
  if (pay.item_id === 'valley_season_pass') {
    db.prepare('UPDATE players SET pass_premium_until = 0 WHERE user_id = ?').run(pay.user_id);
  } else if (pay.item_id === 'vip_keeper_30d') {
    db.prepare('UPDATE players SET vip_until = 0, second_queue_until = 0 WHERE user_id = ?').run(pay.user_id);
  }
}

// Инициализируем Telegram-бота (меню команд, 9 языков, Support Relay, Stars, Пуши)
const telegramBot = createTelegramBot({
  db,
  io,
  botToken: BOT_TOKEN,
  botUsername: BOT_USERNAME,
  webappUrl: WEBAPP_URL,
  channelUrl: CHANNEL_URL,
  adminId: ADMIN_ID,
  adminIds: ADMIN_IDS,
  getOnlineCount: getTotalOnlineUsers,
  validateStarsPurchase,
  fulfillStarsPurchase,
  revokeStarsPurchase
});

function serializePlayerPublic(row) {
  if (!row) return null;
  const clan = row.clan_id
    ? db.prepare('SELECT id, name, tag, color, emblem, war_stars, boss_damage, clan_points FROM clans WHERE id = ?').get(row.clan_id)
    : null;
  const dailyQuests = getOrResetDailyQuests(row);
  const drill = computeCurrentDrillEnergy(row);
  const guardianClanId = getGuardianClanId();
  return {
    userId: row.user_id,
    publicId: row.public_id || '#10000',
    telegramId: row.telegram_id || null,
    name: row.name,
    username: row.username || '',
    lang: normalizeLang(row.lang),
    pushEnabled: Number(row.push_enabled) !== 0,
    furnaceLv: row.furnace_lv,
    furnaceStar: Number(row.furnace_star || 0),
    furnaceTemperStage: Number(row.furnace_temper_stage || 0),
    energyCrystals: Number(row.energy_crystals || 0),
    valleyBlueprints: Number(row.valley_blueprints || 0),
    speedupsPack: safeJsonParse(row.speedups_json, { '5m': 4, '15m': 2, '1h': 0, '4h': 0 }),
    drillEnergy: drill.energy,
    drillUpdatedAt: drill.updatedAt,
    drillRefillUsedToday: getDailyLimitUsed(row.user_id, 'mine:drill_refill') >= 1,
    fuelPackDailyUsed: getDailyLimitUsed(row.user_id, 'stars:fuel_boost_pack'),
    maxMineFloor: Math.max(1, Number(row.max_mine_floor || 1)),
    autoDrillClaimedAt: Number(row.auto_drill_claimed_at || 0),
    techLevels: safeJsonParse(row.tech_levels_json, { economy: 0, engineering: 0, military: 0 }),
    techResearch: safeJsonParse(row.tech_research_json, {}),
    returnStoneOwned: Boolean(row.return_stone_owned),
    isAdmin: Boolean(Number(row.is_admin || 0) === 1 || (row.telegram_id && ADMIN_IDS.includes(String(row.telegram_id)))),
    isBanned: Boolean(Number(row.is_banned || 0) === 1),
    baseLikes: Number(row.base_likes || 0),
    valleyCoins: Number(row.valley_coins ?? 100),
    paidMarketSlots: Math.max(0, Math.min(10, Number(row.paid_market_slots || 0))),
    unlockedHorseSkins: safeJsonParse(row.unlocked_horse_skins, ['default']),
    activeHorseSkin: row.active_horse_skin || 'default',
    equippedArmor: row.equipped_armor || 'none',
    equippedHelmet: row.equipped_helmet || 'none',
    equippedHorseArmor: row.equipped_horse_armor || 'none',
    furnaceTempered: Boolean(Number(row.furnace_tempered || 0) === 1 || Number(row.furnace_star || 0) >= 1),
    damagedBuildings: safeJsonParse(row.damaged_buildings_json, []),
    warehouseBonusSlots: Number(row.warehouse_bonus_slots || 0),
    isGuardian: Boolean(guardianClanId && row.clan_id && Number(row.clan_id) === Number(guardianClanId)),
    xp: row.xp,
    level: row.level,
    difficulty: row.difficulty,
    resources: safeJsonParse(row.resources_json, {}),
    buildings: safeJsonParse(row.buildings_json, []),
    slots: safeJsonParse(row.slots_json, []),
    army: safeJsonParse(row.army_json, []),
    defense: safeJsonParse(row.defense_json, []),
    unitLevels: safeJsonParse(row.unit_levels_json, { infantry: 1, archer: 1, armored_car: 1 }),
    fullState: safeJsonParse(row.full_state_json, {}),
    clanId: row.clan_id,
    clanRole: row.clan_role,
    clan,
    clanPoints: row.clan_points,
    bossDamageTotal: row.boss_damage_total,
    warStars: row.war_stars,
    shieldUntil: row.shield_until,
    pendingRewards: safeJsonParse(row.pending_rewards_json, []),
    referredBy: row.referred_by || null,
    referralRewarded: Boolean(row.referral_rewarded),
    referralsCount: row.referrals_count || 0,
    dailyStreak: row.daily_streak || 0,
    lastDailyClaim: row.last_daily_claim || '',
    passXp: row.pass_xp || 0,
    passPremiumUntil: row.pass_premium_until || 0,
    passClaimed: safeJsonParse(row.pass_claimed_json, { free: [], premium: [] }),
    dailyQuests,
    vipUntil: row.vip_until || 0,
    secondQueueUntil: row.second_queue_until || 0,
    furnaceSkin: row.furnace_skin || 'default',
    starsOwned: safeJsonParse(row.stars_owned_json, {}),
    lastSeen: row.last_seen || row.updated_at || 0,
    lastVisitAt: row.last_visit_at,
    updatedAt: row.updated_at
  };
}

// =========================================================================
// 6. РАЗДАЧА КЛИЕНТА (dist/ ИЛИ КОРЕНЬ), /sounds, МЕДИА-МАНИФЕСТ И MIDDLEWARE
// =========================================================================
app.use(express.json({ limit: '25mb' }));

app.use('/assets', express.static(path.join(CLIENT_ROOT, 'assets'), { maxAge: '1h' }));
app.use('/assets', express.static(path.join(PROJECT_ROOT, 'assets'), { maxAge: '1h' }));
app.use('/sounds', express.static(path.join(CLIENT_ROOT, 'sounds'), { maxAge: '1h' }));
app.use('/sounds', express.static(path.join(PROJECT_ROOT, 'sounds'), { maxAge: '1h' }));

const PUBLIC_FILES = new Set([
  'index.html', 'style.css', 'i18n.js', 'i18n_extra.js',
  'config.js', 'sound_manager.js', 'world.js', 'endgame.js', 'social_coop.js', 'alchemy_market.js', 'living_world.js', 'admin_news.js', 'v18_features.js', 'game.js', 'online.js'
]);
app.get('/', (req, res) => res.sendFile(path.join(CLIENT_ROOT, 'index.html')));
app.get('/:file', (req, res, next) => {
  if (PUBLIC_FILES.has(req.params.file)) {
    const fp = path.join(CLIENT_ROOT, req.params.file);
    if (fs.existsSync(fp)) return res.sendFile(fp);
    const rootFp = path.join(PROJECT_ROOT, req.params.file);
    if (fs.existsSync(rootFp)) return res.sendFile(rootFp);
  }
  return next();
});

// Динамический манифест доступных ассетов и звуков (исключает 404 до загрузки будущих PNG/MP3)
app.get('/api/media-manifest', (req, res) => {
  const listFiles = (dir, rx) => {
    try {
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir).filter(f => rx.test(f));
    } catch { return []; }
  };
  const imgRx = /\.(png|webp|jpe?g)$/i;
  const audRx = /\.(mp3|ogg|wav)$/i;
  const assets = Array.from(new Set([
    ...listFiles(path.join(CLIENT_ROOT, 'assets'), imgRx),
    ...listFiles(path.join(PROJECT_ROOT, 'assets'), imgRx)
  ]));
  const sounds = Array.from(new Set([
    ...listFiles(path.join(CLIENT_ROOT, 'sounds'), audRx),
    ...listFiles(path.join(PROJECT_ROOT, 'sounds'), audRx)
  ]));
  res.json({ ok: true, assets, sounds });
});

// Опциональный Telegram Webhook
app.post('/api/telegram/webhook', (req, res) => {
  telegramBot.handleUpdate(req.body).catch(() => {});
  res.json({ ok: true });
});

function requireAuth(req, res, next) {
  const auth = authenticateCredentials({
    initData: req.header('X-Telegram-Init-Data') || '',
    telegramId: req.header('X-Telegram-User-Id') || '',
    telegramUser: req.header('X-Telegram-User') || '',
    guestId: req.header('X-Guest-Id') || '',
    devUser: req.header('X-Dev-User') || req.query.devUser || '',
    devName: req.header('X-Dev-Name') || req.query.devName || ''
  });
  if (!auth) return res.status(401).json({ error: 'Unauthorized: unique Telegram initData or guest session required' });
  req.auth = auth;
  req.playerRow = ensurePlayerRow(auth);
  next();
}

app.get('/api/health', (req, res) => {
  const boss = getOrRefreshWorldBoss();
  res.json({
    ok: true,
    mode: BOT_TOKEN ? 'telegram-live' : 'dev-sandbox',
    clientRoot: path.basename(CLIENT_ROOT),
    onlinePlayers: getTotalOnlineUsers(),
    botUsername: BOT_USERNAME,
    boss: { cycle: boss.cycle_num, hp: boss.hp, maxHp: boss.max_hp, status: boss.status },
    uptimeSec: Math.round(process.uptime())
  });
});

// =========================================================================
// 7. ПРОФИЛЬ, НАСТРОЙКИ, РЕФЕРАЛЫ, 7-DAY STREAK, SEASON PASS, STARS
// =========================================================================
app.get('/api/me', requireAuth, (req, res) => {
  res.json({
    ok: true,
    auth: req.auth,
    botUsername: BOT_USERNAME,
    onlineCount: getTotalOnlineUsers(),
    player: serializePlayerPublic(req.playerRow),
    boss: buildWorldBossPayload(req.auth.userId),
    passTiers: SEASON_PASS_TIERS,
    dailyQuestDefs: DAILY_QUEST_DEFS,
    dailyStreakRewards: DAILY_STREAK_REWARDS,
    starsCatalog: STARS_CATALOG
  });
});

app.post('/api/settings', requireAuth, (req, res) => {
  const updates = [];
  const params = [];
  if (req.body?.lang) {
    updates.push('lang = ?');
    params.push(normalizeLang(req.body.lang));
  }
  if (typeof req.body?.pushEnabled === 'boolean') {
    updates.push('push_enabled = ?');
    params.push(req.body.pushEnabled ? 1 : 0);
  }
  if (updates.length) {
    params.push(req.auth.userId);
    db.prepare(`UPDATE players SET ${updates.join(', ')} WHERE user_id = ?`).run(...params);
  }
  const updated = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
  res.json({ ok: true, player: serializePlayerPublic(updated) });
});

app.post('/api/referral/bind', requireAuth, (req, res) => {
  const row = req.playerRow;
  if (row.referred_by) return res.json({ ok: true, alreadyBound: true, referredBy: row.referred_by });
  const raw = String(req.body?.refCode || '').trim().replace(/^ref_/, '');
  if (!raw || raw === row.user_id || `tg_${raw}` === row.user_id) {
    return res.json({ ok: false, error: 'Self referral ignored' });
  }
  const refUserId = (raw.startsWith('tg_') || raw.startsWith('dev_')) ? raw : `tg_${raw}`;
  const inviter = db.prepare('SELECT user_id FROM players WHERE user_id = ?').get(refUserId)
    || db.prepare('SELECT user_id FROM players WHERE user_id = ?').get(raw);
  if (!inviter || inviter.user_id === row.user_id) {
    return res.json({ ok: false, error: 'Inviter not found' });
  }
  db.prepare('UPDATE players SET referred_by = ? WHERE user_id = ? AND referred_by IS NULL').run(inviter.user_id, row.user_id);
  res.json({ ok: true, referredBy: inviter.user_id });
});

function checkAndGrantReferralBonus(playerRow) {
  if (!playerRow || !playerRow.referred_by || playerRow.referral_rewarded || (playerRow.furnace_lv || 1) < 2) return;
  const inviter = db.prepare('SELECT * FROM players WHERE user_id = ?').get(playerRow.referred_by);
  if (!inviter) return;

  db.prepare('UPDATE players SET referral_rewarded = 1 WHERE user_id = ?').run(playerRow.user_id);
  db.prepare('UPDATE players SET referrals_count = referrals_count + 1 WHERE user_id = ?').run(inviter.user_id);

  const bonus = { coal: 120, speedups: 5, gold: 100 };
  queuePlayerReward(inviter.user_id, bonus, `🤝 Реферал: ${playerRow.name} (Печь Ур.2)`);
  queuePlayerReward(playerRow.user_id, bonus, '🤝 Бонус приглашённого союзника (Печь Ур.2)');

  io.to(`user:${inviter.user_id}`).emit('reward:received', { reason: 'referral', reward: bonus });
  io.to(`user:${playerRow.user_id}`).emit('reward:received', { reason: 'referral', reward: bonus });
  telegramBot.sendPushNotification(inviter.user_id, 'push_ref_reward', { name: playerRow.name }).catch(() => {});
}

app.post('/api/daily/claim', requireAuth, (req, res) => {
  const row = req.playerRow;
  const today = todayUtcKey();
  if (row.last_daily_claim === today) {
    return res.status(400).json({ error: 'Already claimed today' });
  }
  const idx = (row.daily_streak || 0) % 7;
  const entry = DAILY_STREAK_REWARDS[idx];
  const nextStreak = (row.daily_streak || 0) + 1;
  db.prepare('UPDATE players SET daily_streak = ?, last_daily_claim = ?, last_seen = ? WHERE user_id = ?')
    .run(nextStreak, today, Date.now(), row.user_id);
  res.json({ ok: true, day: entry.day, reward: entry.reward, dailyStreak: nextStreak, lastDailyClaim: today });
});

app.get('/api/pass', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
  const quests = getOrResetDailyQuests(row);
  res.json({
    ok: true,
    passXp: row.pass_xp || 0,
    passPremiumUntil: row.pass_premium_until || 0,
    passClaimed: safeJsonParse(row.pass_claimed_json, { free: [], premium: [] }),
    dailyQuests: quests,
    dailyQuestDefs: DAILY_QUEST_DEFS,
    passTiers: SEASON_PASS_TIERS
  });
});

app.post('/api/pass/progress', requireAuth, (req, res) => {
  const questId = String(req.body?.questId || '');
  const delta = Math.max(1, Math.min(10, Number(req.body?.delta || 1)));
  const quests = bumpDailyQuest(req.auth.userId, questId, delta);
  if (!quests) return res.status(400).json({ error: 'Unknown quest' });
  res.json({ ok: true, dailyQuests: quests });
});

app.post('/api/pass/claim', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
  const kind = String(req.body?.kind || 'quest'); // 'quest' | 'free' | 'premium'

  if (kind === 'quest') {
    const questId = String(req.body?.questId || '');
    const def = DAILY_QUEST_DEFS.find(q => q.id === questId);
    if (!def) return res.status(400).json({ error: 'Unknown quest' });
    const qObj = getOrResetDailyQuests(row);
    const st = qObj[questId];
    if (!st || st.claimed || (st.progress || 0) < def.target) {
      return res.status(400).json({ error: 'Quest not ready or already claimed' });
    }
    st.claimed = true;
    const newXp = (row.pass_xp || 0) + def.xp;
    db.prepare('UPDATE players SET daily_quests_json = ?, pass_xp = ?, last_seen = ? WHERE user_id = ?')
      .run(JSON.stringify(qObj), newXp, Date.now(), row.user_id);
    return res.json({ ok: true, reward: def.reward, passXp: newXp, dailyQuests: qObj });
  }

  const tierLv = Number(req.body?.tierLv || 0);
  const tier = SEASON_PASS_TIERS.find(t => t.lv === tierLv);
  if (!tier) return res.status(400).json({ error: 'Invalid tier' });
  if ((row.pass_xp || 0) < tier.xpReq) return res.status(400).json({ error: 'Not enough Pass XP' });
  if (kind === 'premium' && (row.pass_premium_until || 0) <= Date.now()) {
    return res.status(403).json({ error: 'Premium Pass required' });
  }
  const claimed = safeJsonParse(row.pass_claimed_json, { free: [], premium: [] });
  if (!Array.isArray(claimed[kind])) claimed[kind] = [];
  if (claimed[kind].includes(tierLv)) return res.status(400).json({ error: 'Already claimed' });

  claimed[kind].push(tierLv);
  db.prepare('UPDATE players SET pass_claimed_json = ?, last_seen = ? WHERE user_id = ?')
    .run(JSON.stringify(claimed), Date.now(), row.user_id);
  return res.json({ ok: true, reward: tier[kind], passClaimed: claimed });
});

app.get('/api/stars/catalog', requireAuth, (req, res) => {
  res.json({ ok: true, catalog: STARS_CATALOG });
});

app.post('/api/create-stars-invoice', requireAuth, async (req, res) => {
  const itemId = String(req.body?.itemId || '');
  const check = validateStarsPurchase(req.auth.userId, itemId);
  if (!check.ok) {
    return res.status(400).json({ ok: false, error: check.errKey || 'Purchase not allowed' });
  }
  const lang = normalizeLang(req.playerRow.lang);
  const inv = await telegramBot.createStarsInvoiceLink(req.auth.userId, itemId, lang);
  if (!inv) {
    return res.status(500).json({ ok: false, error: 'Failed to create Telegram Stars invoice' });
  }
  if (inv.devMode) {
    const chargeId = `dev_xtr_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
    const result = fulfillStarsPurchase(req.auth.userId, itemId, check.item.stars, chargeId);
    return res.json({ ok: true, mode: 'dev', result });
  }
  return res.json({ ok: true, mode: 'live', invoiceUrl: inv.invoiceUrl });
});

app.post('/api/state/sync', requireAuth, (req, res) => {
  const body = req.body || {};
  const row = req.playerRow;
  const now = Date.now();

  const prevRes = safeJsonParse(row.resources_json, {});
  const inRes = body.resources && typeof body.resources === 'object' ? body.resources : {};
  const trackedKeys = [
    'gold', 'wood', 'stone', 'coal', 'iron', 'steel', 'provisions', 'parts', 'blueprints', 'speedups', 'depth_relics',
    'res_quartz_sand', 'mat_glass', 'res_cactus_juice', 'res_frost_crystal', 'res_medicinal_herbs',
    'res_tree_resin', 'res_plant_fiber', 'res_hide', 'res_berries', 'mat_rope', 'mat_tanned_leather',
    'food_hearty_stew', 'food_berry_pie', 'item_repair_kit', 'ammo_fire_arrows',
    'potion_energy_brew', 'potion_healing_elixir', 'potion_frost_shield', 'potion_stone_skin',
    'res_gold_ore', 'mat_gold_ingot', 'seed_golden_apple'
  ];
  const cleanRes = {};
  const maxDelta = req.auth.isDev ? 50000 : 8000;

  trackedKeys.forEach(k => {
    const prevVal = Math.max(0, Number(prevRes[k] || 0));
    const rawVal = Math.max(0, Math.floor(Number(inRes[k] ?? prevVal)));
    cleanRes[k] = Math.min(rawVal, prevVal + maxDelta);
  });

  const cleanName = String(body.name || row.name || req.auth.name).trim().slice(0, 22) || row.name;
  const furnaceLv = Math.max(1, Math.min(10, Number(body.furnaceLv || row.furnace_lv || 1)));
  const xp = Math.max(row.xp || 0, Math.min((row.xp || 0) + maxDelta, Math.floor(Number(body.xp || 0))));
  const level = Math.floor(xp / 200) + 1;
  const difficulty = ['easy', 'normal', 'hardcore'].includes(body.difficulty) ? body.difficulty : row.difficulty;
  const cleanLang = body.lang ? normalizeLang(body.lang) : normalizeLang(row.lang);
  const maxMineFloor = Math.max(Number(row.max_mine_floor || 1), Math.min(500, Math.floor(Number(body.maxMineFloor || 1))));
  const energyCrystals = req.auth.isDev && body.energyCrystals !== undefined
    ? Math.max(0, Math.floor(Number(body.energyCrystals)))
    : Math.max(Number(row.energy_crystals || 0), Math.min(Number(row.energy_crystals || 0) + 50, Math.floor(Number(body.energyCrystals ?? row.energy_crystals ?? 0))));
  const valleyBlueprints = req.auth.isDev && body.valleyBlueprints !== undefined
    ? Math.max(0, Math.floor(Number(body.valleyBlueprints)))
    : Math.max(Number(row.valley_blueprints || 0), Math.min(Number(row.valley_blueprints || 0) + 50, Math.floor(Number(body.valleyBlueprints ?? row.valley_blueprints ?? 0))));

  const buildings = Array.isArray(body.buildings) ? body.buildings.slice(0, 120) : safeJsonParse(row.buildings_json, []);
  const slots = Array.isArray(body.slots) ? body.slots.slice(0, 40) : safeJsonParse(row.slots_json, []);
  const army = Array.isArray(body.army) ? body.army.slice(0, 40).map(u => ({
    uid: String(u.uid || ''),
    unitClass: ['infantry', 'archer', 'armored_car'].includes(u.unitClass) ? u.unitClass : 'infantry',
    shortName: String(u.shortName || 'Страж').slice(0, 18),
    hp: Math.max(1, Math.min(2000, Math.round(Number(u.hp || 100)))),
    maxHp: Math.max(1, Math.min(2000, Math.round(Number(u.maxHp || 100)))),
    dmg: Math.max(0.2, Math.min(15, Number(u.dmg || 0.9))),
    armor: Math.max(0, Math.min(0.75, Number(u.armor || 0))),
    isElite: Boolean(u.isElite),
    selectedForRaid: u.selectedForRaid !== false
  })) : safeJsonParse(row.army_json, []);

  const defense = buildings
    .filter(b => ['trap_spikes', 'trap_minefield', 'trap_turret', 'hangar', 'tower'].includes(b.type) && !b.isConstructing)
    .map(b => ({ uid: b.uid, type: b.type, level: Math.max(1, Math.min(20, b.level || 1)), mineDepleted: Boolean(b.mineDepleted) }));

  const ulRaw = body.unitLevels && typeof body.unitLevels === 'object' ? body.unitLevels : safeJsonParse(row.unit_levels_json, {});
  const unitLevels = {
    infantry: Math.max(1, Math.min(5, Number(ulRaw.infantry || 1))),
    archer: Math.max(1, Math.min(5, Number(ulRaw.archer || 1))),
    armored_car: Math.max(1, Math.min(5, Number(ulRaw.armored_car || 1)))
  };

  const fullState = body.fullState && typeof body.fullState === 'object' ? { ...body.fullState } : safeJsonParse(row.full_state_json, {});
  if (Array.isArray(body.tilledTiles)) {
    fullState.tilledTiles = body.tilledTiles.slice(0, 600).filter(s => typeof s === 'string' && /^\d+,\d+$/.test(s));
  }

  db.prepare(`
    UPDATE players SET
      name = ?, lang = ?, furnace_lv = ?, xp = ?, level = ?, difficulty = ?,
      max_mine_floor = ?, energy_crystals = ?, valley_blueprints = ?,
      resources_json = ?, buildings_json = ?, slots_json = ?, army_json = ?,
      defense_json = ?, unit_levels_json = ?, full_state_json = ?,
      last_seen = ?, last_visit_at = ?, updated_at = ?
    WHERE user_id = ?
  `).run(
    cleanName, cleanLang, furnaceLv, xp, level, difficulty,
    maxMineFloor, energyCrystals, valleyBlueprints,
    JSON.stringify(cleanRes), JSON.stringify(buildings), JSON.stringify(slots), JSON.stringify(army),
    JSON.stringify(defense), JSON.stringify(unitLevels), JSON.stringify(fullState),
    now, now, now, req.auth.userId
  );

  const updated = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
  checkAndGrantReferralBonus(updated);

  res.json({ ok: true, player: serializePlayerPublic(updated) });
});

app.post('/api/state/reset', requireAuth, (req, res) => {
  const now = Date.now();
  db.prepare(`
    UPDATE players SET
      furnace_lv = 1, furnace_star = 0, furnace_temper_stage = 0,
      xp = 0, level = 1, max_mine_floor = 1,
      resources_json = '{}', buildings_json = '[]', slots_json = '[]',
      army_json = '[]', defense_json = '[]',
      unit_levels_json = '{"infantry":1,"archer":1,"armored_car":1}',
      tech_levels_json = '{"economy":0,"engineering":0,"military":0}',
      tech_research_json = '{}', full_state_json = '{}',
      drill_energy = 100, drill_updated_at = ?, updated_at = ?
    WHERE user_id = ?
  `).run(now, now, req.auth.userId);
  res.json({ ok: true });
});

app.post('/api/rewards/claim', requireAuth, (req, res) => {
  const pending = safeJsonParse(req.playerRow.pending_rewards_json, []);
  if (!pending.length) return res.json({ ok: true, claimed: [] });
  db.prepare('UPDATE players SET pending_rewards_json = ? WHERE user_id = ?').run('[]', req.auth.userId);
  res.json({ ok: true, claimed: pending });
});

// =========================================================================
// 7B. «РЫНОК ДОЛИНЫ» И «ДОСКА ОБЪЯВЛЕНИЙ» (NPC-ЛОТЫ КАРАВАНЩИКОВ В SQLITE)
// =========================================================================
const SERVER_MARKET_CATALOG = [
  { id: 'wood', basePrice: 3, minFurnaceLv: 1 },
  { id: 'stone', basePrice: 4, minFurnaceLv: 1 },
  { id: 'coal', basePrice: 6, minFurnaceLv: 1 },
  { id: 'iron', basePrice: 10, minFurnaceLv: 1 },
  { id: 'wheat', basePrice: 4, minFurnaceLv: 1 },
  { id: 'carrot', basePrice: 5, minFurnaceLv: 1 },
  { id: 'rawMeat', basePrice: 8, minFurnaceLv: 1 },
  { id: 'res_berries', basePrice: 5, minFurnaceLv: 1 },
  { id: 'res_plant_fiber', basePrice: 5, minFurnaceLv: 2 },
  { id: 'res_hide', basePrice: 12, minFurnaceLv: 2 },
  { id: 'res_tree_resin', basePrice: 14, minFurnaceLv: 2 },
  { id: 'res_quartz_sand', basePrice: 12, minFurnaceLv: 2 },
  { id: 'res_cactus_juice', basePrice: 15, minFurnaceLv: 3 },
  { id: 'res_medicinal_herbs', basePrice: 16, minFurnaceLv: 3 },
  { id: 'res_frost_crystal', basePrice: 28, minFurnaceLv: 4 },
  { id: 'mat_rope', basePrice: 18, minFurnaceLv: 2 },
  { id: 'mat_glass', basePrice: 26, minFurnaceLv: 3 },
  { id: 'mat_tanned_leather', basePrice: 34, minFurnaceLv: 3 },
  { id: 'steel', basePrice: 24, minFurnaceLv: 3 },
  { id: 'parts', basePrice: 30, minFurnaceLv: 3 },
  { id: 'food_berry_pie', basePrice: 28, minFurnaceLv: 2 },
  { id: 'food_hearty_stew', basePrice: 44, minFurnaceLv: 3 },
  { id: 'item_repair_kit', basePrice: 48, minFurnaceLv: 3 },
  { id: 'ammo_fire_arrows', basePrice: 36, minFurnaceLv: 4 },
  { id: 'potion_energy_brew', basePrice: 95, minFurnaceLv: 6 },
  { id: 'potion_healing_elixir', basePrice: 110, minFurnaceLv: 6 },
  { id: 'potion_frost_shield', basePrice: 120, minFurnaceLv: 7 },
  { id: 'potion_stone_skin', basePrice: 135, minFurnaceLv: 7 }
];

const CARAVAN_LOT_POOL = [
  { itemId: 'res_quartz_sand', qty: 6, price: 62, minFurnaceLv: 2, caravanKey: 'desert' },
  { itemId: 'res_cactus_juice', qty: 4, price: 54, minFurnaceLv: 3, caravanKey: 'desert' },
  { itemId: 'res_medicinal_herbs', qty: 5, price: 72, minFurnaceLv: 3, caravanKey: 'jungle' },
  { itemId: 'res_tree_resin', qty: 5, price: 64, minFurnaceLv: 2, caravanKey: 'jungle' },
  { itemId: 'res_frost_crystal', qty: 3, price: 78, minFurnaceLv: 4, caravanKey: 'winter' },
  { itemId: 'mat_glass', qty: 3, price: 74, minFurnaceLv: 3, caravanKey: 'desert' },
  { itemId: 'mat_tanned_leather', qty: 3, price: 96, minFurnaceLv: 3, caravanKey: 'winter' },
  { itemId: 'item_repair_kit', qty: 2, price: 88, minFurnaceLv: 3, caravanKey: 'valley' },
  { itemId: 'potion_energy_brew', qty: 1, price: 92, minFurnaceLv: 6, caravanKey: 'alchemist' },
  { itemId: 'potion_healing_elixir', qty: 1, price: 108, minFurnaceLv: 6, caravanKey: 'alchemist' },
  { itemId: 'potion_frost_shield', qty: 1, price: 118, minFurnaceLv: 7, caravanKey: 'winter' },
  { itemId: 'potion_stone_skin', qty: 1, price: 132, minFurnaceLv: 7, caravanKey: 'alchemist' }
];

function getOrSeedCaravanLots(bucket) {
  let rows = db.prepare('SELECT * FROM valley_market_lots WHERE bucket = ? ORDER BY id ASC').all(bucket);
  if (rows.length === 0) {
    db.prepare('DELETE FROM valley_market_lots WHERE bucket < ?').run(bucket - 2);
    const now = Date.now();
    const startIdx = bucket % CARAVAN_LOT_POOL.length;
    const ins = db.prepare('INSERT INTO valley_market_lots (bucket, item_id, qty, price_gold, min_furnace_lv, caravan_key, sold_by_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (let i = 0; i < 6; i++) {
      const spec = CARAVAN_LOT_POOL[(startIdx + i * 2) % CARAVAN_LOT_POOL.length];
      ins.run(bucket, spec.itemId, spec.qty, spec.price, spec.minFurnaceLv, spec.caravanKey, '[]', now);
    }
    rows = db.prepare('SELECT * FROM valley_market_lots WHERE bucket = ? ORDER BY id ASC').all(bucket);
  }
  return rows;
}

app.get('/api/market/state', requireAuth, (req, res) => {
  const bucket = Math.floor(Date.now() / (30 * 60 * 1000));
  const prices = {};
  SERVER_MARKET_CATALOG.forEach((item, idx) => {
    const seed = Math.abs(Math.sin((bucket + 1) * 12.9898 + (idx + 1) * 78.233) * 43758.5453);
    const frac = seed - Math.floor(seed);
    const mult = Number((0.50 + frac * 1.50).toFixed(2));
    prices[item.id] = {
      mult,
      buyPrice: Math.max(1, Math.round(item.basePrice * mult)),
      sellPrice: Math.max(1, Math.round(item.basePrice * mult * 0.70))
    };
  });
  const rows = getOrSeedCaravanLots(bucket);
  const lots = rows.map(r => {
    const buyers = safeJsonParse(r.sold_by_json, []);
    return {
      id: r.id,
      itemId: r.item_id,
      qty: r.qty,
      priceGold: r.price_gold,
      minFurnaceLv: r.min_furnace_lv,
      caravanKey: r.caravan_key,
      sold: buyers.includes(req.auth.userId)
    };
  });
  res.json({ ok: true, bucket, nextRefreshAt: (bucket + 1) * 30 * 60 * 1000, prices, lots });
});

app.post('/api/market/buy-lot', requireAuth, (req, res) => {
  const lotId = Number(req.body?.lotId || 0);
  const clientFLv = Number(req.body?.furnaceLv || req.playerRow.furnace_lv || 1);
  const lot = db.prepare('SELECT * FROM valley_market_lots WHERE id = ?').get(lotId);
  if (!lot) return res.status(404).json({ ok: false, error: 'Lot not found' });
  const isAdmin = Boolean(ADMIN_ID && String(req.playerRow.telegram_id || '') === String(ADMIN_ID));
  if (!isAdmin && Math.max(clientFLv, Number(req.playerRow.furnace_lv || 1)) < Number(lot.min_furnace_lv || 1)) {
    return res.status(400).json({ ok: false, error: 'Furnace level too low' });
  }
  const buyers = safeJsonParse(lot.sold_by_json, []);
  if (buyers.includes(req.auth.userId)) {
    return res.status(400).json({ ok: false, error: 'Already bought' });
  }
  buyers.push(req.auth.userId);
  db.prepare('UPDATE valley_market_lots SET sold_by_json = ? WHERE id = ?').run(JSON.stringify(buyers), lot.id);
  res.json({ ok: true, lotId: lot.id, itemId: lot.item_id, qty: lot.qty });
});

// =========================================================================
// 8. КЛАНЫ, ОНЛАЙН-СТАТУС УЧАСТНИКОВ, ЧАТ, ПОМОЩЬ И ПОДАРКИ КЛАНА
// =========================================================================
function buildClanDetailPayload(clanId) {
  if (!clanId) return null;
  const clan = db.prepare('SELECT * FROM clans WHERE id = ?').get(clanId);
  if (!clan) return null;
  const now = Date.now();
  const guardianClanId = getGuardianClanId();
  const isGuardianClan = Boolean(guardianClanId && Number(clanId) === Number(guardianClanId));
  const members = db.prepare(`
    SELECT user_id, name, furnace_lv, furnace_star, level, clan_role, clan_points, war_stars, boss_damage_total, last_seen, vip_until
    FROM players WHERE clan_id = ?
    ORDER BY CASE clan_role WHEN 'leader' THEN 0 WHEN 'officer' THEN 1 ELSE 2 END, clan_points DESC
  `).all(clanId).map(m => ({
    ...m,
    is_online: isUserOnline(m.user_id),
    is_vip: (m.vip_until || 0) > now,
    is_guardian: isGuardianClan
  }));
  const messages = db.prepare(`
    SELECT m.id, m.user_id, m.user_name, m.role, m.text, m.created_at, p.vip_until
    FROM clan_messages m
    LEFT JOIN players p ON p.user_id = m.user_id
    WHERE m.clan_id = ?
    ORDER BY m.id DESC LIMIT 50
  `).all(clanId).reverse().map(m => ({ ...m, is_vip: (m.vip_until || 0) > now, is_guardian: isGuardianClan }));
  const helps = db.prepare(`
    SELECT * FROM clan_help_requests
    WHERE clan_id = ? AND completed = 0 AND finish_at > ?
    ORDER BY id DESC LIMIT 20
  `).all(clanId, now).map(h => ({
    ...h,
    helpers: safeJsonParse(h.helpers_json, [])
  }));
  const gifts = db.prepare(`
    SELECT * FROM clan_gifts WHERE clan_id = ?
    ORDER BY id DESC LIMIT 10
  `).all(clanId).map(g => ({
    ...g,
    claimers: safeJsonParse(g.claimers_json, [])
  }));
  return { clan, members, messages, helps, gifts };
}

app.get('/api/clans', requireAuth, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const list = db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM players p WHERE p.clan_id = c.id) AS member_count
    FROM clans c
    WHERE c.is_open = 1
    ORDER BY c.war_stars DESC, c.clan_points DESC, c.id DESC
    LIMIT 30
  `).all().filter(c => !q || c.name.toLowerCase().includes(q) || c.tag.toLowerCase().includes(q));
  res.json({ ok: true, clans: list });
});

app.get('/api/clans/mine', requireAuth, (req, res) => {
  const detail = buildClanDetailPayload(req.playerRow.clan_id);
  res.json({ ok: true, detail });
});

app.post('/api/clans/create', requireAuth, (req, res) => {
  if (req.playerRow.clan_id) return res.status(400).json({ error: 'Already in a clan' });
  const name = String(req.body?.name || '').trim().slice(0, 24);
  const tag = String(req.body?.tag || '').trim().toUpperCase().replace(/[^A-ZА-Я0-9]/gi, '').slice(0, 5) || 'VLY';
  const color = /^#[0-9a-fA-F]{6}$/.test(req.body?.color || '') ? req.body.color : '#f59e0b';
  const emblem = String(req.body?.emblem || '🛡️').slice(0, 4);
  const isOpen = req.body?.isOpen === false ? 0 : 1;
  if (name.length < 2) return res.status(400).json({ error: 'Clan name too short' });

  try {
    const info = db.prepare(`
      INSERT INTO clans (name, tag, color, emblem, is_open, leader_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(name, tag, color, emblem, isOpen, req.auth.userId, Date.now());
    const clanId = Number(info.lastInsertRowid);
    db.prepare(`UPDATE players SET clan_id = ?, clan_role = 'leader' WHERE user_id = ?`).run(clanId, req.auth.userId);
    res.json({ ok: true, detail: buildClanDetailPayload(clanId) });
  } catch {
    res.status(400).json({ error: 'Clan name already exists' });
  }
});

app.post('/api/clans/:id/join', requireAuth, (req, res) => {
  if (req.playerRow.clan_id) return res.status(400).json({ error: 'Leave current clan first' });
  const clanId = Number(req.params.id);
  const clan = db.prepare('SELECT * FROM clans WHERE id = ?').get(clanId);
  if (!clan || !clan.is_open) return res.status(404).json({ error: 'Clan not found or closed' });
  const cnt = db.prepare('SELECT COUNT(*) AS c FROM players WHERE clan_id = ?').get(clanId).c;
  if (cnt >= 30) return res.status(400).json({ error: 'Clan is full' });

  db.prepare(`UPDATE players SET clan_id = ?, clan_role = 'member' WHERE user_id = ?`).run(clanId, req.auth.userId);
  const detail = buildClanDetailPayload(clanId);
  io.to(`clan:${clanId}`).emit('clan:updated', detail);
  res.json({ ok: true, detail });
});

app.post('/api/clans/leave', requireAuth, (req, res) => {
  const clanId = req.playerRow.clan_id;
  if (!clanId) return res.json({ ok: true });
  const wasLeader = req.playerRow.clan_role === 'leader';
  db.prepare('UPDATE players SET clan_id = NULL, clan_role = NULL WHERE user_id = ?').run(req.auth.userId);

  const remaining = db.prepare(`
    SELECT user_id FROM players WHERE clan_id = ?
    ORDER BY CASE clan_role WHEN 'officer' THEN 0 ELSE 1 END, clan_points DESC
  `).all(clanId);
  if (remaining.length === 0) {
    db.prepare('DELETE FROM clan_messages WHERE clan_id = ?').run(clanId);
    db.prepare('DELETE FROM clan_help_requests WHERE clan_id = ?').run(clanId);
    db.prepare('DELETE FROM clan_gifts WHERE clan_id = ?').run(clanId);
    db.prepare('DELETE FROM clans WHERE id = ?').run(clanId);
  } else if (wasLeader) {
    db.prepare(`UPDATE players SET clan_role = 'leader' WHERE user_id = ?`).run(remaining[0].user_id);
    db.prepare('UPDATE clans SET leader_id = ? WHERE id = ?').run(remaining[0].user_id, clanId);
    io.to(`clan:${clanId}`).emit('clan:updated', buildClanDetailPayload(clanId));
  } else {
    io.to(`clan:${clanId}`).emit('clan:updated', buildClanDetailPayload(clanId));
  }
  res.json({ ok: true });
});

app.post('/api/clans/role', requireAuth, (req, res) => {
  const clanId = req.playerRow.clan_id;
  if (!clanId || req.playerRow.clan_role !== 'leader') return res.status(403).json({ error: 'Leader only' });
  const targetId = String(req.body?.targetUserId || '');
  const newRole = ['officer', 'member', 'leader'].includes(req.body?.role) ? req.body.role : 'member';
  const target = db.prepare('SELECT * FROM players WHERE user_id = ? AND clan_id = ?').get(targetId, clanId);
  if (!target) return res.status(404).json({ error: 'Member not found' });

  if (newRole === 'leader') {
    db.prepare(`UPDATE players SET clan_role = 'officer' WHERE user_id = ?`).run(req.auth.userId);
    db.prepare(`UPDATE players SET clan_role = 'leader' WHERE user_id = ?`).run(targetId);
    db.prepare('UPDATE clans SET leader_id = ? WHERE id = ?').run(targetId, clanId);
  } else {
    db.prepare('UPDATE players SET clan_role = ? WHERE user_id = ?').run(newRole, targetId);
  }
  const detail = buildClanDetailPayload(clanId);
  io.to(`clan:${clanId}`).emit('clan:updated', detail);
  res.json({ ok: true, detail });
});

app.post('/api/clans/gift/:id/claim', requireAuth, (req, res) => {
  const clanId = req.playerRow.clan_id;
  if (!clanId) return res.status(400).json({ error: 'Not in a clan' });
  const giftId = Number(req.params.id);
  const gift = db.prepare('SELECT * FROM clan_gifts WHERE id = ? AND clan_id = ?').get(giftId, clanId);
  if (!gift) return res.status(404).json({ error: 'Gift not found' });
  const claimers = safeJsonParse(gift.claimers_json, []);
  if (claimers.includes(req.auth.userId)) return res.status(400).json({ error: 'Already claimed' });
  if (claimers.length >= gift.max_claims) return res.status(400).json({ error: 'Gift depleted' });

  claimers.push(req.auth.userId);
  db.prepare('UPDATE clan_gifts SET claimers_json = ? WHERE id = ?').run(JSON.stringify(claimers), giftId);
  const reward = { coal: 40, gold: 45, steel: 10, speedups: 1 };
  const detail = buildClanDetailPayload(clanId);
  io.to(`clan:${clanId}`).emit('clan:updated', detail);
  res.json({ ok: true, reward, detail });
});

app.post('/api/clans/help/request', requireAuth, (req, res) => {
  const clanId = req.playerRow.clan_id;
  if (!clanId) return res.status(400).json({ error: 'Join a clan to request help' });
  const buildingUid = String(req.body?.buildingUid || '').slice(0, 64);
  const buildingName = String(req.body?.buildingName || 'Здание').slice(0, 48);
  const targetLevel = Math.max(1, Math.min(5, Number(req.body?.targetLevel || 1)));
  const finishAt = Number(req.body?.finishAt || 0);
  if (!buildingUid || finishAt <= Date.now()) return res.status(400).json({ error: 'Invalid active timer' });

  const existing = db.prepare(`
    SELECT id FROM clan_help_requests
    WHERE clan_id = ? AND requester_id = ? AND building_uid = ? AND completed = 0 AND finish_at > ?
  `).get(clanId, req.auth.userId, buildingUid, Date.now());
  if (existing) return res.json({ ok: true, alreadyRequested: true, detail: buildClanDetailPayload(clanId) });

  db.prepare(`
    INSERT INTO clan_help_requests (clan_id, requester_id, requester_name, building_uid, building_name, target_level, finish_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(clanId, req.auth.userId, req.playerRow.name, buildingUid, buildingName, targetLevel, finishAt, Date.now());

  const detail = buildClanDetailPayload(clanId);
  io.to(`clan:${clanId}`).emit('clan:help:updated', { helps: detail.helps, fromName: req.playerRow.name, buildingName });
  res.json({ ok: true, detail });
});

app.post('/api/clans/help/:id/assist', requireAuth, (req, res) => {
  const clanId = req.playerRow.clan_id;
  if (!clanId) return res.status(400).json({ error: 'Not in a clan' });
  const helpId = Number(req.params.id);
  const hr = db.prepare('SELECT * FROM clan_help_requests WHERE id = ? AND clan_id = ?').get(helpId, clanId);
  if (!hr || hr.completed) return res.status(404).json({ error: 'Help request not active' });
  if (hr.requester_id === req.auth.userId) return res.status(400).json({ error: 'Cannot help yourself' });

  const helpers = safeJsonParse(hr.helpers_json, []);
  if (helpers.includes(req.auth.userId)) return res.status(400).json({ error: 'Already helped' });

  const now = Date.now();
  const remMs = Math.max(0, hr.finish_at - now);
  const reduceMs = Math.max(5000, Math.round(remMs * 0.10));
  const newFinishAt = Math.max(now, hr.finish_at - reduceMs);
  helpers.push(req.auth.userId);
  const newCount = hr.helps_count + 1;
  const completed = (newCount >= hr.max_helps || newFinishAt <= now) ? 1 : 0;

  db.prepare(`
    UPDATE clan_help_requests SET finish_at = ?, helps_count = ?, helpers_json = ?, completed = ?
    WHERE id = ?
  `).run(newFinishAt, newCount, JSON.stringify(helpers), completed, helpId);

  const ally = db.prepare('SELECT buildings_json FROM players WHERE user_id = ?').get(hr.requester_id);
  if (ally) {
    const blds = safeJsonParse(ally.buildings_json, []);
    const targetB = blds.find(b => b.uid === hr.building_uid);
    if (targetB && targetB.buildFinishAt) {
      targetB.buildFinishAt = Math.min(targetB.buildFinishAt, newFinishAt);
      db.prepare('UPDATE players SET buildings_json = ? WHERE user_id = ?').run(JSON.stringify(blds), hr.requester_id);
    }
  }

  db.prepare('UPDATE players SET clan_points = clan_points + 15, last_seen = ? WHERE user_id = ?').run(now, req.auth.userId);
  db.prepare('UPDATE clans SET clan_points = clan_points + 15 WHERE id = ?').run(clanId);
  bumpDailyQuest(req.auth.userId, 'clan_help', 1);

  const detail = buildClanDetailPayload(clanId);
  io.to(`clan:${clanId}`).emit('clan:help:updated', { helps: detail.helps });
  io.to(`user:${hr.requester_id}`).emit('build:timer:reduced', {
    buildingUid: hr.building_uid,
    newFinishAt,
    reduceSec: Math.round(reduceMs / 1000),
    helperName: req.playerRow.name
  });

  res.json({
    ok: true,
    reduceSec: Math.round(reduceMs / 1000),
    reward: { clanPoints: 15, gold: 15 },
    detail
  });
});

// =========================================================================
// 9. МИРОВОЙ БОСС В РЕАЛЬНОМ ВРЕМЕНИ + ПУШ ПРИ ПОЯВЛЕНИИ
// =========================================================================
function getOrRefreshWorldBoss() {
  let boss = db.prepare('SELECT * FROM world_boss_state WHERE id = 1').get();
  const now = Date.now();
  if (boss.status === 'cooldown' && now >= boss.next_spawn_at) {
    const nextCycle = boss.cycle_num + 1;
    const scaledMaxHp = Math.round(BOSS_MAX_HP * (1 + Math.min(5, nextCycle - 1) * 0.15));
    db.prepare(`
      UPDATE world_boss_state
      SET cycle_num = ?, hp = ?, max_hp = ?, status = 'active', spawned_at = ?, next_spawn_at = ?
      WHERE id = 1
    `).run(nextCycle, scaledMaxHp, scaledMaxHp, now, now + BOSS_INTERVAL_MS);
    boss = db.prepare('SELECT * FROM world_boss_state WHERE id = 1').get();
    io.to('global').emit('boss:update', buildWorldBossPayload(null));
    // Умный пуш всем подписчикам о появлении Мирового Босса
    const subscribers = db.prepare("SELECT user_id FROM players WHERE user_id LIKE 'tg_%' AND push_enabled = 1").all();
    subscribers.forEach(s => telegramBot.sendPushNotification(s.user_id, 'push_boss_spawn').catch(() => {}));
  }
  return boss;
}

function buildWorldBossPayload(userId) {
  const boss = getOrRefreshWorldBoss();
  const topPlayers = db.prepare(`
    SELECT d.user_id, d.user_name, d.clan_tag, d.damage, d.attacks, p.vip_until
    FROM world_boss_damage d
    LEFT JOIN players p ON p.user_id = d.user_id
    WHERE d.cycle_num = ?
    ORDER BY d.damage DESC LIMIT 12
  `).all(boss.cycle_num).map(r => ({ ...r, is_vip: (r.vip_until || 0) > Date.now() }));
  const topClans = db.prepare(`
    SELECT c.id, c.name, c.tag, c.color, SUM(d.damage) AS damage
    FROM world_boss_damage d
    JOIN clans c ON c.id = d.clan_id
    WHERE d.cycle_num = ?
    GROUP BY c.id
    ORDER BY damage DESC LIMIT 8
  `).all(boss.cycle_num);
  const myRow = userId ? db.prepare(`
    SELECT damage, attacks, last_attack_at FROM world_boss_damage
    WHERE cycle_num = ? AND user_id = ?
  `).get(boss.cycle_num, userId) : null;

  return {
    cycleNum: boss.cycle_num,
    name: boss.name,
    hp: boss.hp,
    maxHp: boss.max_hp,
    status: boss.status,
    spawnedAt: boss.spawned_at,
    nextSpawnAt: boss.next_spawn_at,
    topPlayers,
    topClans,
    myDamage: myRow ? myRow.damage : 0,
    myAttacks: myRow ? myRow.attacks : 0,
    cooldownUntil: myRow ? (myRow.last_attack_at + BOSS_ATTACK_COOLDOWN_MS) : 0
  };
}

function computeArmyPower(army, unitLevels, furnaceLv = 1) {
  if (!Array.isArray(army) || army.length === 0) return 45 + furnaceLv * 15;
  let total = 30 + furnaceLv * 12;
  army.forEach(u => {
    const cls = u.unitClass || 'infantry';
    const lv = (unitLevels && unitLevels[cls]) || 1;
    const base = cls === 'armored_car' ? 165 : (cls === 'archer' ? 92 : 68);
    total += Math.round(base * (1 + (lv - 1) * 0.25));
  });
  return total;
}

app.get('/api/boss', requireAuth, (req, res) => {
  res.json({ ok: true, boss: buildWorldBossPayload(req.auth.userId) });
});

app.post('/api/boss/attack', requireAuth, (req, res) => {
  const boss = getOrRefreshWorldBoss();
  if (boss.status !== 'active' || boss.hp <= 0) {
    return res.status(400).json({ error: 'Boss is currently regenerating', boss: buildWorldBossPayload(req.auth.userId) });
  }
  const now = Date.now();
  const prev = db.prepare('SELECT * FROM world_boss_damage WHERE cycle_num = ? AND user_id = ?').get(boss.cycle_num, req.auth.userId);
  if (prev && (now - prev.last_attack_at) < BOSS_ATTACK_COOLDOWN_MS) {
    const waitSec = Math.ceil((BOSS_ATTACK_COOLDOWN_MS - (now - prev.last_attack_at)) / 1000);
    return res.status(429).json({ error: `Cooldown ${waitSec}s`, waitSec, boss: buildWorldBossPayload(req.auth.userId) });
  }

  const army = safeJsonParse(req.playerRow.army_json, []);
  const unitLevels = safeJsonParse(req.playerRow.unit_levels_json, { infantry: 1, archer: 1, armored_car: 1 });
  const squadPower = computeArmyPower(army, unitLevels, req.playerRow.furnace_lv);
  const armoredCnt = army.filter(u => u.unitClass === 'armored_car').length;
  const isCrit = Math.random() < (0.18 + armoredCnt * 0.06);
  const rawDmg = Math.round(squadPower * (9.5 + Math.random() * 3.5) * (isCrit ? 1.45 : 1.0));
  const dealt = Math.max(250, Math.min(boss.hp, rawDmg));
  const newHp = Math.max(0, boss.hp - dealt);

  const clan = req.playerRow.clan_id ? db.prepare('SELECT tag FROM clans WHERE id = ?').get(req.playerRow.clan_id) : null;
  db.prepare(`
    INSERT INTO world_boss_damage (cycle_num, user_id, user_name, clan_id, clan_tag, damage, attacks, last_attack_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    ON CONFLICT(cycle_num, user_id) DO UPDATE SET
      user_name = excluded.user_name,
      clan_id = excluded.clan_id,
      clan_tag = excluded.clan_tag,
      damage = damage + excluded.damage,
      attacks = attacks + 1,
      last_attack_at = excluded.last_attack_at
  `).run(boss.cycle_num, req.auth.userId, req.playerRow.name, req.playerRow.clan_id || null, clan?.tag || '', dealt, now);

  db.prepare('UPDATE players SET boss_damage_total = boss_damage_total + ?, last_seen = ? WHERE user_id = ?').run(dealt, now, req.auth.userId);
  if (req.playerRow.clan_id) {
    db.prepare('UPDATE clans SET boss_damage = boss_damage + ? WHERE id = ?').run(dealt, req.playerRow.clan_id);
  }
  bumpDailyQuest(req.auth.userId, 'boss_attack', 1);

  let defeated = false;
  if (newHp <= 0) {
    defeated = true;
    db.prepare(`
      UPDATE world_boss_state SET hp = 0, status = 'cooldown', last_killed_at = ?, next_spawn_at = ? WHERE id = 1
    `).run(now, now + BOSS_INTERVAL_MS);

    const contributors = db.prepare('SELECT * FROM world_boss_damage WHERE cycle_num = ? ORDER BY damage DESC').all(boss.cycle_num);
    const totalDmg = Math.max(1, contributors.reduce((s, r) => s + r.damage, 0));
    contributors.forEach((c, idx) => {
      const share = c.damage / totalDmg;
      const rankMult = idx === 0 ? 1.5 : (idx < 3 ? 1.25 : 1.0);
      const reward = {
        gold: Math.max(80, Math.round(600 * share * rankMult)),
        steel: Math.max(12, Math.round(110 * share * rankMult)),
        parts: Math.max(8, Math.round(80 * share * rankMult)),
        blueprints: Math.max(1, Math.round(6 * share * rankMult)),
        energy_crystals: Math.max(4, Math.round(28 * share * rankMult)),
        valley_blueprints: Math.max(3, Math.round(20 * share * rankMult)),
        speedup_15m: Math.max(1, Math.round(4 * share * rankMult))
      };
      queuePlayerReward(c.user_id, reward, `Мировой Босс #${boss.cycle_num} (Место #${idx + 1})`);
      io.to(`user:${c.user_id}`).emit('reward:received', { reason: `Мировой Босс #${boss.cycle_num}`, reward });
    });
  } else {
    db.prepare('UPDATE world_boss_state SET hp = ? WHERE id = 1').run(newHp);
  }

  const publicPayload = buildWorldBossPayload(null);
  io.to('global').emit('boss:update', {
    ...publicPayload,
    lastHit: { userName: req.playerRow.name, damage: dealt, isCrit, defeated }
  });

  res.json({ ok: true, dealt, isCrit, defeated, boss: buildWorldBossPayload(req.auth.userId) });
});

app.post('/api/boss/respawn', requireAuth, (req, res) => {
  if (!req.auth.isDev) return res.status(403).json({ error: 'Dev mode only' });
  const boss = db.prepare('SELECT * FROM world_boss_state WHERE id = 1').get();
  const now = Date.now();
  const nextCycle = boss.cycle_num + 1;
  db.prepare(`
    UPDATE world_boss_state SET cycle_num = ?, hp = ?, max_hp = ?, status = 'active', spawned_at = ?, next_spawn_at = ?
    WHERE id = 1
  `).run(nextCycle, BOSS_MAX_HP, BOSS_MAX_HP, now, now + BOSS_INTERVAL_MS);
  const payload = buildWorldBossPayload(null);
  io.to('global').emit('boss:update', payload);
  res.json({ ok: true, boss: buildWorldBossPayload(req.auth.userId) });
});

// =========================================================================
// 10. КЛАНОВЫЕ ВОЙНЫ И АСИНХРОННЫЕ PVP-РЕЙДЫ + ПУШ-УВЕДОМЛЕНИЯ
// =========================================================================
app.get('/api/pvp/targets', requireAuth, (req, res) => {
  const me = req.playerRow;
  const now = Date.now();
  const rows = db.prepare(`
    SELECT p.user_id, p.name, p.furnace_lv, p.level, p.war_stars, p.shield_until, p.vip_until,
           p.resources_json, p.army_json, p.defense_json, p.unit_levels_json,
           p.clan_id, c.name AS clan_name, c.tag AS clan_tag, c.color AS clan_color
    FROM players p
    LEFT JOIN clans c ON c.id = p.clan_id
    WHERE p.user_id != ?
      AND (p.clan_id IS NULL OR p.clan_id != ?)
    ORDER BY (CASE WHEN p.user_id LIKE 'npc_%' THEN 1 ELSE 0 END), ABS(p.furnace_lv - ?) ASC, p.updated_at DESC
    LIMIT 20
  `).all(me.user_id, me.clan_id || -1, me.furnace_lv);

  const targets = rows.map(r => {
    const resObj = safeJsonParse(r.resources_json, {});
    const army = safeJsonParse(r.army_json, []);
    const defense = safeJsonParse(r.defense_json, []);
    const ul = safeJsonParse(r.unit_levels_json, { infantry: 1, archer: 1, armored_car: 1 });
    return {
      userId: r.user_id,
      name: r.name,
      isVip: (r.vip_until || 0) > now,
      furnaceLv: r.furnace_lv,
      level: r.level,
      warStars: r.war_stars,
      clanId: r.clan_id,
      clanName: r.clan_name || '',
      clanTag: r.clan_tag || '',
      clanColor: r.clan_color || '#94a3b8',
      shielded: r.shield_until > now,
      shieldUntil: r.shield_until,
      armyCount: army.length,
      trapCount: defense.length,
      defensePower: computeArmyPower(army, ul, r.furnace_lv) + defense.reduce((s, d) => s + (d.level || 1) * 42, 0),
      estLoot: {
        gold: Math.min(220, Math.max(25, Math.round((resObj.gold || 60) * 0.22))),
        coal: Math.min(90, Math.max(10, Math.round((resObj.coal || 30) * 0.20))),
        steel: Math.min(60, Math.max(5, Math.round((resObj.steel || 15) * 0.20))),
        parts: Math.min(40, Math.max(3, Math.round((resObj.parts || 10) * 0.20)))
      }
    };
  });

  res.json({ ok: true, targets });
});

app.post('/api/pvp/attack', requireAuth, (req, res) => {
  const me = req.playerRow;
  const targetId = String(req.body?.targetUserId || '');
  if (!targetId || targetId === me.user_id) return res.status(400).json({ error: 'Invalid target' });

  const def = db.prepare('SELECT * FROM players WHERE user_id = ?').get(targetId);
  if (!def) return res.status(404).json({ error: 'Target base not found' });
  if (me.clan_id && def.clan_id && me.clan_id === def.clan_id) {
    return res.status(400).json({ error: 'Cannot raid your own clanmate' });
  }
  const now = Date.now();
  if (def.shield_until > now) {
    return res.status(400).json({ error: 'Target has an active Peace Shield', shieldUntil: def.shield_until });
  }

  const atkArmy = safeJsonParse(me.army_json, []);
  const atkLevels = safeJsonParse(me.unit_levels_json, { infantry: 1, archer: 1, armored_car: 1 });
  const defArmy = safeJsonParse(def.army_json, []);
  const defLevels = safeJsonParse(def.unit_levels_json, { infantry: 1, archer: 1, armored_car: 1 });
  const defTraps = safeJsonParse(def.defense_json, []);

  const atkPowerBase = computeArmyPower(atkArmy, atkLevels, me.furnace_lv);
  const armoredCount = atkArmy.filter(u => u.unitClass === 'armored_car').length;
  let trapPower = 0;
  const trapReport = [];
  defTraps.forEach(tr => {
    const lv = tr.level || 1;
    if (tr.type === 'trap_minefield' && !tr.mineDepleted) {
      const dmg = 55 + lv * 28; trapPower += dmg; trapReport.push({ type: tr.type, level: lv, dmg });
    } else if (tr.type === 'trap_turret') {
      const dmg = 45 + lv * 32; trapPower += dmg; trapReport.push({ type: tr.type, level: lv, dmg });
    } else if (tr.type === 'trap_spikes') {
      const dmg = 26 + lv * 18; trapPower += dmg; trapReport.push({ type: tr.type, level: lv, dmg });
    }
  });

  const trapEffective = Math.round(trapPower * Math.max(0.45, 1 - armoredCount * 0.22));
  const defArmyPower = computeArmyPower(defArmy, defLevels, def.furnace_lv);
  const totalDefPower = defArmyPower + trapEffective + def.furnace_lv * 25;
  const atkRoll = atkPowerBase * (0.94 + Math.random() * 0.16);
  const ratio = atkRoll / Math.max(1, totalDefPower);

  let stars = 0;
  if (ratio >= 1.35) stars = 3;
  else if (ratio >= 1.0) stars = 2;
  else if (ratio >= 0.72) stars = 1;
  const won = stars >= 1;

  const defRes = safeJsonParse(def.resources_json, {});
  const lootFactor = stars === 3 ? 0.28 : (stars === 2 ? 0.20 : (stars === 1 ? 0.12 : 0));
  const loot = won ? {
    gold: Math.min(260, Math.max(25, Math.round((defRes.gold || 60) * lootFactor))),
    coal: Math.min(100, Math.max(8, Math.round((defRes.coal || 30) * lootFactor))),
    steel: Math.min(70, Math.max(5, Math.round((defRes.steel || 15) * lootFactor))),
    parts: Math.min(45, Math.max(3, Math.round((defRes.parts || 10) * lootFactor))),
    provisions: Math.min(80, Math.max(6, Math.round((defRes.provisions || 20) * lootFactor)))
  } : {};

  const shieldUntil = now + PEACE_SHIELD_MS;
  if (won) {
    Object.entries(loot).forEach(([k, v]) => {
      defRes[k] = Math.max(0, Math.floor((defRes[k] || 0) - Math.round(v * 0.5)));
    });
  }
  db.prepare('UPDATE players SET shield_until = ?, resources_json = ? WHERE user_id = ?')
    .run(shieldUntil, JSON.stringify(defRes), def.user_id);

  if (won) {
    db.prepare('UPDATE players SET war_stars = war_stars + ?, xp = xp + ?, last_seen = ? WHERE user_id = ?')
      .run(stars, stars * 40, now, me.user_id);
    if (me.clan_id) {
      db.prepare('UPDATE clans SET war_stars = war_stars + ?, clan_points = clan_points + ? WHERE id = ?')
        .run(stars, stars * 25, me.clan_id);
    }
  }

  const summary = {
    attackerPower: Math.round(atkPowerBase),
    defenderFurnaceLv: def.furnace_lv,
    defenderArmyCount: defArmy.length,
    defenderPower: Math.round(totalDefPower),
    trapsTriggered: trapReport,
    shieldUntil
  };

  db.prepare(`
    INSERT INTO pvp_battles (attacker_id, attacker_name, defender_id, defender_name, attacker_clan_id, defender_clan_id, stars, won, loot_json, summary_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(me.user_id, me.name, def.user_id, def.name, me.clan_id || null, def.clan_id || null, stars, won ? 1 : 0, JSON.stringify(loot), JSON.stringify(summary), now);

  io.to(`user:${def.user_id}`).emit('pvp:attacked', { attackerName: me.name, stars, won, shieldUntil });
  telegramBot.sendPushNotification(def.user_id, 'push_pvp_attack', { name: me.name, stars }).catch(() => {});

  res.json({ ok: true, won, stars, loot, summary, defenderName: def.name });
});

app.get('/api/pvp/leaderboard', requireAuth, (req, res) => {
  const now = Date.now();
  const guardianClanId = getGuardianClanId();
  const clans = db.prepare(`
    SELECT c.id, c.name, c.tag, c.color, c.emblem, c.war_stars, c.boss_damage, c.clan_points,
           (SELECT COUNT(*) FROM players p WHERE p.clan_id = c.id) AS member_count
    FROM clans c
    ORDER BY c.war_stars DESC, c.boss_damage DESC, c.clan_points DESC
    LIMIT 20
  `).all().map(c => ({ ...c, is_guardian: Boolean(guardianClanId && Number(c.id) === Number(guardianClanId)) }));
  const players = db.prepare(`
    SELECT p.user_id, p.name, p.furnace_lv, p.furnace_star, p.level, p.war_stars, p.boss_damage_total, p.vip_until, p.clan_id, c.tag AS clan_tag
    FROM players p
    LEFT JOIN clans c ON c.id = p.clan_id
    WHERE p.user_id NOT LIKE 'npc_%' AND COALESCE(p.is_admin, 0) = 0
    ORDER BY p.war_stars DESC, p.boss_damage_total DESC, p.xp DESC
    LIMIT 20
  `).all().map(p => ({
    ...p,
    is_vip: (p.vip_until || 0) > now,
    is_guardian: Boolean(guardianClanId && p.clan_id && Number(p.clan_id) === Number(guardianClanId))
  }));
  const recentBattles = db.prepare(`
    SELECT id, attacker_name, defender_name, stars, won, loot_json, created_at
    FROM pvp_battles ORDER BY id DESC LIMIT 12
  `).all().map(b => ({ ...b, loot: safeJsonParse(b.loot_json, {}) }));

  res.json({ ok: true, clans, players, recentBattles });
});

// =========================================================================
// 10B. ЭНДГЕЙМ API: ФИКСИРОВАННЫЕ УСКОРИТЕЛИ, ЗАКАЛКА ЯДРА, ШАХТА, ТЕХНОЛОГИИ, ЦИТАДЕЛЬ
// =========================================================================
app.post('/api/speedup/use', requireAuth, (req, res) => {
  const buildingUid = String(req.body?.buildingUid || '').slice(0, 64);
  const kind = String(req.body?.kind || '5m');
  const sec = SPEEDUP_DURATIONS_SEC[kind];
  if (!buildingUid || !sec) return res.status(400).json({ error: 'Invalid speedup request' });

  const limitKey = `speedup:${buildingUid}`;
  const usedToday = getDailyLimitUsed(req.auth.userId, limitKey);
  if (usedToday >= 10) {
    return res.status(400).json({ error: 'Daily speedup cap reached (10/10 per building)', usedToday, maxPerDay: 10 });
  }

  const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
  const pack = safeJsonParse(row.speedups_json, { '5m': 4, '15m': 2, '1h': 0, '4h': 0 });
  if (Number(pack[kind] || 0) <= 0) {
    return res.status(400).json({ error: 'Not enough speedups of this kind', speedupsPack: pack });
  }

  pack[kind] = Math.max(0, Number(pack[kind] || 0) - 1);
  const blds = safeJsonParse(row.buildings_json, []);
  const now = Date.now();
  const target = blds.find(b => b.uid === buildingUid);
  let newFinishAt = null;
  if (target && target.buildFinishAt) {
    target.buildFinishAt = Math.max(now, Number(target.buildFinishAt) - sec * 1000);
    newFinishAt = target.buildFinishAt;
  }

  const nextUsed = incrementDailyLimit(req.auth.userId, limitKey, 1);
  db.prepare('UPDATE players SET speedups_json = ?, buildings_json = ?, updated_at = ? WHERE user_id = ?')
    .run(JSON.stringify(pack), JSON.stringify(blds), now, req.auth.userId);

  res.json({
    ok: true,
    kind,
    reducedSec: sec,
    newFinishAt,
    usedToday: nextUsed,
    maxPerDay: 10,
    speedupsPack: pack
  });
});

app.post('/api/furnace/temper', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
  if ((row.furnace_lv || 1) < 10) {
    return res.status(400).json({ error: 'Furnace Lv.10 required for Core Tempering' });
  }
  const curStar = Number(row.furnace_star || 0);
  const curStage = Number(row.furnace_temper_stage || 0);
  const targetStar = curStar + 1;
  const cost = Math.ceil(10 * Math.pow(1.25, targetStar - 1));
  const curCrystals = Number(row.energy_crystals || 0);
  const curBp = Number(row.valley_blueprints || 0);
  if (curCrystals < cost || curBp < cost) {
    return res.status(400).json({ error: 'Not enough Energy Crystals or Valley Blueprints', cost, curCrystals, curBp });
  }

  let nextStage = curStage + 1;
  let nextStar = curStar;
  let starUp = false;
  if (nextStage >= 5) {
    nextStage = 0;
    nextStar += 1;
    starUp = true;
    try { db.prepare('UPDATE players SET furnace_tempered = 1 WHERE user_id = ?').run(req.auth.userId); } catch {}
  }
  const newCrystals = curCrystals - cost;
  const newBp = curBp - cost;
  db.prepare(`
    UPDATE players SET
      furnace_star = ?, furnace_temper_stage = ?, energy_crystals = ?, valley_blueprints = ?, updated_at = ?
    WHERE user_id = ?
  `).run(nextStar, nextStage, newCrystals, newBp, Date.now(), req.auth.userId);

  res.json({
    ok: true,
    furnaceStar: nextStar,
    furnaceTemperStage: nextStage,
    starUp,
    cost,
    energyCrystals: newCrystals,
    valleyBlueprints: newBp
  });
});

app.post('/api/mine/drill-strike', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
  const drill = computeCurrentDrillEnergy(row);
  const cost = 5;
  if (drill.energy < cost) {
    return res.status(400).json({ error: 'Not enough Drill Energy', drillEnergy: drill.energy });
  }
  const nextEnergy = drill.energy - cost;
  const now = Date.now();
  const nextUpdated = drill.energy >= DRILL_ENERGY_MAX ? now : drill.updatedAt;
  const floorNum = Math.max(1, Math.min(500, Number(req.body?.floorNum || 1)));
  const isCrystal = Boolean(req.body?.isCrystal);
  const gainedCrystals = isCrystal ? Math.max(1, Math.floor(1 + floorNum / 4)) : 0;
  const gainedBp = (isCrystal && floorNum % 5 === 0) ? 1 : 0;

  db.prepare(`
    UPDATE players SET
      drill_energy = ?, drill_updated_at = ?,
      energy_crystals = energy_crystals + ?, valley_blueprints = valley_blueprints + ?,
      max_mine_floor = MAX(max_mine_floor, ?), updated_at = ?
    WHERE user_id = ?
  `).run(nextEnergy, nextUpdated, gainedCrystals, gainedBp, floorNum, now, req.auth.userId);

  const fresh = db.prepare('SELECT energy_crystals, valley_blueprints, max_mine_floor FROM players WHERE user_id = ?').get(req.auth.userId);
  res.json({
    ok: true,
    drillEnergy: nextEnergy,
    drillUpdatedAt: nextUpdated,
    gainedCrystals,
    gainedBp,
    energyCrystals: fresh.energy_crystals,
    valleyBlueprints: fresh.valley_blueprints,
    maxMineFloor: fresh.max_mine_floor
  });
});

app.post('/api/mine/drill-refill', requireAuth, (req, res) => {
  if (getDailyLimitUsed(req.auth.userId, 'mine:drill_refill') >= 1) {
    return res.status(400).json({ error: 'Daily Drill Energy refill already used today' });
  }
  const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
  const drill = computeCurrentDrillEnergy(row);
  const nextEnergy = Math.min(DRILL_ENERGY_MAX, drill.energy + 50);
  const now = Date.now();
  incrementDailyLimit(req.auth.userId, 'mine:drill_refill', 1);
  db.prepare('UPDATE players SET drill_energy = ?, drill_updated_at = ?, updated_at = ? WHERE user_id = ?')
    .run(nextEnergy, now, now, req.auth.userId);
  res.json({ ok: true, drillEnergy: nextEnergy, drillUpdatedAt: now, drillRefillUsedToday: true });
});

app.post('/api/mine/floor-reached', requireAuth, (req, res) => {
  const floorNum = Math.max(1, Math.min(500, Math.floor(Number(req.body?.floorNum || 1))));
  db.prepare('UPDATE players SET max_mine_floor = MAX(max_mine_floor, ?), updated_at = ? WHERE user_id = ?')
    .run(floorNum, Date.now(), req.auth.userId);
  const fresh = db.prepare('SELECT max_mine_floor FROM players WHERE user_id = ?').get(req.auth.userId);
  res.json({ ok: true, maxMineFloor: fresh.max_mine_floor });
});

app.post('/api/mine/auto-drill-claim', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
  const now = Date.now();
  const lastClaim = Number(row.auto_drill_claimed_at || (now - 30 * 60 * 1000));
  const elapsedMin = Math.min(480, Math.max(1, Math.floor((now - lastClaim) / 60000)));
  if (elapsedMin < 1) return res.status(400).json({ error: 'Auto-drill needs at least 1 minute' });

  const floor = Math.max(1, Number(row.max_mine_floor || 1));
  const tech = safeJsonParse(row.tech_levels_json, { economy: 0, engineering: 0, military: 0 });
  const engMult = 1 + (Number(tech.engineering || 0) * 0.04);
  const reward = {
    coal: Math.max(2, Math.round(elapsedMin * (0.6 + floor * 0.12) * engMult)),
    iron: Math.max(1, Math.round(elapsedMin * (0.4 + floor * 0.10) * engMult)),
    stone: Math.max(2, Math.round(elapsedMin * (0.5 + floor * 0.08) * engMult)),
    energy_crystals: floor >= 5 ? Math.floor((elapsedMin / 45) * (floor / 5)) : 0
  };
  db.prepare('UPDATE players SET auto_drill_claimed_at = ?, energy_crystals = energy_crystals + ?, updated_at = ? WHERE user_id = ?')
    .run(now, reward.energy_crystals || 0, now, req.auth.userId);
  res.json({ ok: true, elapsedMin, floor, reward });
});

const TECH_BRANCHES = ['economy', 'engineering', 'military'];
function getTechResearchCost(branch, targetLv) {
  return {
    gold: Math.round(60 * Math.pow(1.32, targetLv - 1)),
    coal: Math.round(25 * Math.pow(1.28, targetLv - 1)),
    steel: Math.round(12 * Math.pow(1.30, targetLv - 1)),
    parts: Math.round(8 * Math.pow(1.28, targetLv - 1)),
    durationSec: Math.min(86400, Math.round(30 * Math.pow(1.35, targetLv - 1)))
  };
}

app.get('/api/tech', requireAuth, (req, res) => {
  const row = db.prepare('SELECT tech_levels_json, tech_research_json FROM players WHERE user_id = ?').get(req.auth.userId);
  const levels = safeJsonParse(row.tech_levels_json, { economy: 0, engineering: 0, military: 0 });
  const research = safeJsonParse(row.tech_research_json, {});
  const now = Date.now();
  let changed = false;
  for (const br of TECH_BRANCHES) {
    if (research[br] && research[br].finishAt <= now) {
      levels[br] = Math.min(30, Number(research[br].targetLv || (levels[br] + 1)));
      delete research[br];
      changed = true;
    }
  }
  if (changed) {
    db.prepare('UPDATE players SET tech_levels_json = ?, tech_research_json = ? WHERE user_id = ?')
      .run(JSON.stringify(levels), JSON.stringify(research), req.auth.userId);
  }
  res.json({ ok: true, techLevels: levels, techResearch: research });
});

app.post('/api/tech/start', requireAuth, (req, res) => {
  const branch = String(req.body?.branch || '');
  if (!TECH_BRANCHES.includes(branch)) return res.status(400).json({ error: 'Unknown branch' });
  const row = db.prepare('SELECT tech_levels_json, tech_research_json FROM players WHERE user_id = ?').get(req.auth.userId);
  const levels = safeJsonParse(row.tech_levels_json, { economy: 0, engineering: 0, military: 0 });
  const research = safeJsonParse(row.tech_research_json, {});
  const curLv = Number(levels[branch] || 0);
  if (curLv >= 30) return res.status(400).json({ error: 'Branch maxed at Lv.30' });
  if (research[branch] && research[branch].finishAt > Date.now()) {
    return res.status(400).json({ error: 'Branch already researching' });
  }
  const targetLv = curLv + 1;
  const spec = getTechResearchCost(branch, targetLv);
  const now = Date.now();
  research[branch] = { targetLv, startedAt: now, finishAt: now + spec.durationSec * 1000 };
  db.prepare('UPDATE players SET tech_research_json = ?, updated_at = ? WHERE user_id = ?')
    .run(JSON.stringify(research), now, req.auth.userId);
  res.json({ ok: true, branch, targetLv, cost: spec, techLevels: levels, techResearch: research });
});

app.post('/api/tech/finish', requireAuth, (req, res) => {
  const branch = String(req.body?.branch || '');
  if (!TECH_BRANCHES.includes(branch)) return res.status(400).json({ error: 'Unknown branch' });
  const row = db.prepare('SELECT tech_levels_json, tech_research_json FROM players WHERE user_id = ?').get(req.auth.userId);
  const levels = safeJsonParse(row.tech_levels_json, { economy: 0, engineering: 0, military: 0 });
  const research = safeJsonParse(row.tech_research_json, {});
  const job = research[branch];
  if (!job) return res.json({ ok: true, techLevels: levels, techResearch: research });
  if (job.finishAt > Date.now() && !req.auth.isDev) {
    return res.status(400).json({ error: 'Research still in progress' });
  }
  levels[branch] = Math.min(30, Number(job.targetLv || (levels[branch] + 1)));
  delete research[branch];
  db.prepare('UPDATE players SET tech_levels_json = ?, tech_research_json = ?, updated_at = ? WHERE user_id = ?')
    .run(JSON.stringify(levels), JSON.stringify(research), Date.now(), req.auth.userId);
  res.json({ ok: true, techLevels: levels, techResearch: research });
});

function buildCitadelPayload(userId) {
  initCitadelRow();
  const c = db.prepare('SELECT * FROM citadel_state WHERE id = 1').get();
  const standings = db.prepare(`
    SELECT clan_id, clan_name, clan_tag, influence, assault_damage
    FROM citadel_contributions
    WHERE season_num = ?
    ORDER BY assault_damage DESC, influence DESC
    LIMIT 10
  `).all(c.season_num);
  const assaultOpen = isCitadelAssaultWindowNow(c);
  const phase = assaultOpen ? 'assault' : (new Date().getUTCDay() >= 1 && new Date().getUTCDay() <= 5 ? 'prep' : 'reign');
  const playerRow = userId ? db.prepare('SELECT clan_id FROM players WHERE user_id = ?').get(userId) : null;
  const isGuardian = Boolean(c.guardian_clan_id && playerRow?.clan_id && Number(playerRow.clan_id) === Number(c.guardian_clan_id));
  const guardianClaimedToday = userId ? getDailyLimitUsed(userId, 'citadel:guardian_chest') >= 1 : false;

  return {
    seasonNum: c.season_num,
    hp: c.hp,
    maxHp: c.max_hp,
    phase,
    assaultOpen,
    devAssaultOpen: Number(c.dev_assault_open) === 1,
    guardianClanId: c.guardian_clan_id,
    guardianClanName: c.guardian_clan_name || '',
    guardianClanTag: c.guardian_clan_tag || '',
    guardianSince: c.guardian_since || 0,
    standings,
    isGuardian,
    guardianClaimedToday
  };
}

app.get('/api/citadel', requireAuth, (req, res) => {
  res.json({ ok: true, citadel: buildCitadelPayload(req.auth.userId) });
});

app.post('/api/citadel/donate', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
  if (!row.clan_id) return res.status(400).json({ error: 'Join a clan to donate to Citadel Treasury' });
  const clan = db.prepare('SELECT id, name, tag FROM clans WHERE id = ?').get(row.clan_id);
  if (!clan) return res.status(404).json({ error: 'Clan not found' });

  const c = db.prepare('SELECT * FROM citadel_state WHERE id = 1').get();
  const kind = ['wood', 'stone', 'steel'].includes(req.body?.kind) ? req.body.kind : 'steel';
  const inflGain = kind === 'steel' ? 60 : (kind === 'stone' ? 30 : 25);

  db.prepare(`
    INSERT INTO citadel_contributions (season_num, clan_id, clan_name, clan_tag, influence, assault_damage)
    VALUES (?, ?, ?, ?, ?, 0)
    ON CONFLICT(season_num, clan_id) DO UPDATE SET
      clan_name = excluded.clan_name,
      clan_tag = excluded.clan_tag,
      influence = influence + excluded.influence
  `).run(c.season_num, clan.id, clan.name, clan.tag, inflGain);

  db.prepare('UPDATE players SET clan_points = clan_points + ?, energy_crystals = energy_crystals + 1, updated_at = ? WHERE user_id = ?')
    .run(inflGain, Date.now(), req.auth.userId);
  db.prepare('UPDATE clans SET clan_points = clan_points + ? WHERE id = ?').run(inflGain, clan.id);

  const payload = buildCitadelPayload(req.auth.userId);
  io.to('global').emit('citadel:update', buildCitadelPayload(null));
  res.json({ ok: true, inflGain, bonusCrystals: 1, citadel: payload });
});

app.post('/api/citadel/attack', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(req.auth.userId);
  if (!row.clan_id) return res.status(400).json({ error: 'Join a clan to assault the Citadel' });
  const clan = db.prepare('SELECT id, name, tag FROM clans WHERE id = ?').get(row.clan_id);
  if (!clan) return res.status(404).json({ error: 'Clan not found' });

  const c = db.prepare('SELECT * FROM citadel_state WHERE id = 1').get();
  if (!isCitadelAssaultWindowNow(c)) {
    return res.status(400).json({ error: 'Citadel Assault opens Saturday 18:00–21:00 UTC' });
  }

  const army = safeJsonParse(row.army_json, []);
  const unitLevels = safeJsonParse(row.unit_levels_json, { infantry: 1, archer: 1, armored_car: 1 });
  const tech = safeJsonParse(row.tech_levels_json, { economy: 0, engineering: 0, military: 0 });
  const basePower = computeArmyPower(army, unitLevels, row.furnace_lv);
  const milMult = 1 + (Number(tech.military || 0) * 0.03);
  const dealt = Math.max(400, Math.min(c.hp, Math.round(basePower * milMult * (12 + Math.random() * 5))));
  const newHp = Math.max(0, c.hp - dealt);
  const now = Date.now();

  db.prepare(`
    INSERT INTO citadel_contributions (season_num, clan_id, clan_name, clan_tag, influence, assault_damage)
    VALUES (?, ?, ?, ?, 0, ?)
    ON CONFLICT(season_num, clan_id) DO UPDATE SET
      clan_name = excluded.clan_name,
      clan_tag = excluded.clan_tag,
      assault_damage = assault_damage + excluded.assault_damage
  `).run(c.season_num, clan.id, clan.name, clan.tag, dealt);

  let captured = false;
  if (newHp <= 0) {
    captured = true;
    const winner = db.prepare(`
      SELECT clan_id, clan_name, clan_tag FROM citadel_contributions
      WHERE season_num = ? ORDER BY assault_damage DESC, influence DESC LIMIT 1
    `).get(c.season_num) || { clan_id: clan.id, clan_name: clan.name, clan_tag: clan.tag };
    const nextSeason = c.season_num + 1;
    db.prepare(`
      UPDATE citadel_state SET
        season_num = ?, hp = max_hp,
        guardian_clan_id = ?, guardian_clan_name = ?, guardian_clan_tag = ?,
        guardian_since = ?, dev_assault_open = 0, updated_at = ?
      WHERE id = 1
    `).run(nextSeason, winner.clan_id, winner.clan_name, winner.clan_tag, now, now);

    // Награда клану-победителю
    const members = db.prepare('SELECT user_id FROM players WHERE clan_id = ?').all(winner.clan_id);
    members.forEach(m => {
      queuePlayerReward(m.user_id, { energy_crystals: 15, valley_blueprints: 12, gold: 400 }, `👑 Хранители Долины (${winner.clan_name})`);
      io.to(`user:${m.user_id}`).emit('reward:received', { reason: 'Citadel Victory' });
    });
  } else {
    db.prepare('UPDATE citadel_state SET hp = ?, updated_at = ? WHERE id = 1').run(newHp, now);
  }

  db.prepare('UPDATE players SET energy_crystals = energy_crystals + 2, valley_blueprints = valley_blueprints + 1, updated_at = ? WHERE user_id = ?')
    .run(now, req.auth.userId);

  const pub = buildCitadelPayload(null);
  io.to('global').emit('citadel:update', { ...pub, lastHit: { userName: row.name, clanTag: clan.tag, dealt, captured } });
  res.json({ ok: true, dealt, captured, citadel: buildCitadelPayload(req.auth.userId) });
});

app.post('/api/citadel/claim-guardian', requireAuth, (req, res) => {
  const c = db.prepare('SELECT * FROM citadel_state WHERE id = 1').get();
  if (!c.guardian_clan_id || Number(req.playerRow.clan_id) !== Number(c.guardian_clan_id)) {
    return res.status(403).json({ error: 'Only Valley Guardians can claim this chest' });
  }
  if (getDailyLimitUsed(req.auth.userId, 'citadel:guardian_chest') >= 1) {
    return res.status(400).json({ error: 'Daily Guardian chest already claimed today' });
  }
  incrementDailyLimit(req.auth.userId, 'citadel:guardian_chest', 1);
  const reward = { energy_crystals: 8, valley_blueprints: 6, gold: 180 };
  db.prepare('UPDATE players SET energy_crystals = energy_crystals + ?, valley_blueprints = valley_blueprints + ?, updated_at = ? WHERE user_id = ?')
    .run(reward.energy_crystals, reward.valley_blueprints, Date.now(), req.auth.userId);
  res.json({ ok: true, reward, citadel: buildCitadelPayload(req.auth.userId) });
});

app.post('/api/citadel/dev-toggle', requireAuth, (req, res) => {
  if (!req.auth.isDev) return res.status(403).json({ error: 'Dev mode only' });
  const c = db.prepare('SELECT dev_assault_open FROM citadel_state WHERE id = 1').get();
  const nextVal = Number(c.dev_assault_open) === 1 ? 0 : 1;
  db.prepare('UPDATE citadel_state SET dev_assault_open = ?, updated_at = ? WHERE id = 1').run(nextVal, Date.now());
  io.to('global').emit('citadel:update', buildCitadelPayload(null));
  res.json({ ok: true, devAssaultOpen: nextVal === 1, citadel: buildCitadelPayload(req.auth.userId) });
});

// =========================================================================
// 10C. ДРУЗЬЯ ПО УНИКАЛЬНОМУ #ID, ЛИЧНЫЕ СООБЩЕНИЯ (СМС) И ПОДАРКИ
// =========================================================================
const FRIEND_GIFT_CATALOG = {
  daily_free: { label: 'Daily Pack', free: true,  reward: { gold: 45, bread: 2 } },
  coins:      { label: 'Coins',      free: false, cost: { gold: 50 },            reward: { gold: 60 } },
  food:       { label: 'Food',       free: false, cost: { bread: 2 },            reward: { bread: 3, cookedMeat: 1 } },
  steel:      { label: 'Steel',      free: false, cost: { steel: 8 },            reward: { steel: 10 } },
  crystal:    { label: 'Crystal',    free: false, cost: { energy_crystals: 1 },  reward: { energy_crystals: 1, gold: 40 } }
};

function areUsersFriends(u1, u2) {
  const row = db.prepare(`
    SELECT id FROM friendships
    WHERE status = 'accepted' AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))
  `).get(u1, u2, u2, u1);
  return Boolean(row);
}

function buildFriendsPayload(userId) {
  const me = db.prepare('SELECT user_id, public_id, name, username FROM players WHERE user_id = ?').get(userId);
  const today = todayUtcKey();
  const rels = db.prepare(`
    SELECT * FROM friendships
    WHERE requester_id = ? OR addressee_id = ?
    ORDER BY updated_at DESC
  `).all(userId, userId);

  const friends = [];
  const incomingRequests = [];
  const outgoingRequests = [];

  for (const r of rels) {
    const otherId = r.requester_id === userId ? r.addressee_id : r.requester_id;
    const other = db.prepare('SELECT user_id, public_id, name, username, furnace_lv, furnace_star, last_seen FROM players WHERE user_id = ?').get(otherId);
    if (!other) continue;
    if (r.status === 'accepted') {
      const unread = db.prepare('SELECT COUNT(*) AS c FROM private_messages WHERE sender_id = ? AND receiver_id = ? AND is_read = 0').get(otherId, userId).c;
      const giftedToday = db.prepare('SELECT id FROM friend_gifts WHERE sender_id = ? AND receiver_id = ? AND utc_date = ?').get(userId, otherId, today);
      friends.push({
        userId: other.user_id,
        publicId: other.public_id || '#10000',
        name: other.name,
        username: other.username || '',
        furnaceLv: other.furnace_lv,
        furnaceStar: Number(other.furnace_star || 0),
        isOnline: isUserOnline(other.user_id),
        lastSeen: other.last_seen || 0,
        unreadCount: Number(unread || 0),
        giftedToday: Boolean(giftedToday)
      });
    } else if (r.addressee_id === userId) {
      incomingRequests.push({
        requestId: r.id,
        userId: other.user_id,
        publicId: other.public_id || '#10000',
        name: other.name,
        username: other.username || ''
      });
    } else {
      outgoingRequests.push({
        requestId: r.id,
        userId: other.user_id,
        publicId: other.public_id || '#10000',
        name: other.name
      });
    }
  }

  const pendingGifts = db.prepare(`
    SELECT id, sender_id, sender_name, gift_kind, reward_json, created_at
    FROM friend_gifts WHERE receiver_id = ? AND claimed = 0
    ORDER BY id DESC LIMIT 20
  `).all(userId).map(g => ({ ...g, reward: safeJsonParse(g.reward_json, {}) }));

  const giftsSentToday = db.prepare('SELECT COUNT(*) AS c FROM friend_gifts WHERE sender_id = ? AND utc_date = ?').get(userId, today).c;
  const totalUnread = db.prepare('SELECT COUNT(*) AS c FROM private_messages WHERE receiver_id = ? AND is_read = 0').get(userId).c;

  return {
    myPublicId: me?.public_id || '#10000',
    myName: me?.name || 'Герой',
    friends,
    incomingRequests,
    outgoingRequests,
    pendingGifts,
    giftsSentToday: Number(giftsSentToday || 0),
    maxGiftsPerDay: 5,
    totalUnread: Number(totalUnread || 0)
  };
}

app.get('/api/friends', requireAuth, (req, res) => {
  res.json({ ok: true, data: buildFriendsPayload(req.auth.userId) });
});

app.post('/api/friends/request', requireAuth, (req, res) => {
  const rawQ = String(req.body?.query || '').trim();
  if (!rawQ) return res.status(400).json({ error: 'Enter player #ID' });
  const normalizedHash = rawQ.startsWith('#') ? rawQ : (/^\d{4,7}$/.test(rawQ) ? `#${rawQ}` : rawQ);
  const target = db.prepare(`
    SELECT user_id, public_id, name FROM players
    WHERE (public_id = ? OR user_id = ? OR LOWER(username) = LOWER(?))
      AND user_id NOT LIKE 'npc_%'
    LIMIT 1
  `).get(normalizedHash, rawQ, rawQ.startsWith('@') ? rawQ : `@${rawQ}`);

  if (!target) return res.status(404).json({ error: 'Player not found' });
  if (target.user_id === req.auth.userId) return res.status(400).json({ error: 'Cannot add yourself' });

  const existing = db.prepare(`
    SELECT * FROM friendships
    WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)
  `).get(req.auth.userId, target.user_id, target.user_id, req.auth.userId);

  const now = Date.now();
  if (existing) {
    if (existing.status === 'accepted') return res.status(400).json({ error: 'Already friends' });
    if (existing.addressee_id === req.auth.userId) {
      db.prepare("UPDATE friendships SET status = 'accepted', updated_at = ? WHERE id = ?").run(now, existing.id);
      io.to(`user:${target.user_id}`).emit('friend:updated', { by: req.playerRow.name });
      return res.json({ ok: true, autoAccepted: true, data: buildFriendsPayload(req.auth.userId) });
    }
    return res.status(400).json({ error: 'Request already sent' });
  }

  db.prepare(`
    INSERT INTO friendships (requester_id, addressee_id, status, created_at, updated_at)
    VALUES (?, ?, 'pending', ?, ?)
  `).run(req.auth.userId, target.user_id, now, now);

  io.to(`user:${target.user_id}`).emit('friend:request', {
    fromUserId: req.auth.userId,
    fromPublicId: req.playerRow.public_id,
    fromName: req.playerRow.name
  });
  res.json({ ok: true, targetName: target.name, data: buildFriendsPayload(req.auth.userId) });
});

app.post('/api/friends/respond', requireAuth, (req, res) => {
  const reqId = Number(req.body?.requestId || 0);
  const accept = Boolean(req.body?.accept);
  const row = db.prepare('SELECT * FROM friendships WHERE id = ? AND addressee_id = ?').get(reqId, req.auth.userId);
  if (!row) return res.status(404).json({ error: 'Request not found' });

  if (accept) {
    db.prepare("UPDATE friendships SET status = 'accepted', updated_at = ? WHERE id = ?").run(Date.now(), reqId);
    io.to(`user:${row.requester_id}`).emit('friend:updated', { acceptedBy: req.playerRow.name });
  } else {
    db.prepare('DELETE FROM friendships WHERE id = ?').run(reqId);
  }
  res.json({ ok: true, data: buildFriendsPayload(req.auth.userId) });
});

app.post('/api/friends/remove', requireAuth, (req, res) => {
  const targetId = String(req.body?.friendUserId || '');
  db.prepare(`
    DELETE FROM friendships
    WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)
  `).run(req.auth.userId, targetId, targetId, req.auth.userId);
  io.to(`user:${targetId}`).emit('friend:updated', {});
  res.json({ ok: true, data: buildFriendsPayload(req.auth.userId) });
});

app.get('/api/dm/:friendUserId', requireAuth, (req, res) => {
  const otherId = String(req.params.friendUserId || '');
  if (!areUsersFriends(req.auth.userId, otherId)) return res.status(403).json({ error: 'Not friends' });
  db.prepare('UPDATE private_messages SET is_read = 1 WHERE sender_id = ? AND receiver_id = ? AND is_read = 0')
    .run(otherId, req.auth.userId);
  const messages = db.prepare(`
    SELECT id, sender_id, receiver_id, sender_name, text, is_read, created_at
    FROM private_messages
    WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
    ORDER BY id DESC LIMIT 60
  `).all(req.auth.userId, otherId, otherId, req.auth.userId).reverse();
  res.json({ ok: true, messages });
});

app.post('/api/dm/send', requireAuth, (req, res) => {
  const toUserId = String(req.body?.toUserId || '');
  const text = String(req.body?.text || '').trim().slice(0, 300);
  if (!toUserId || !text) return res.status(400).json({ error: 'Invalid DM' });
  if (!areUsersFriends(req.auth.userId, toUserId)) return res.status(403).json({ error: 'Not friends' });

  const now = Date.now();
  const info = db.prepare(`
    INSERT INTO private_messages (sender_id, receiver_id, sender_name, text, is_read, created_at)
    VALUES (?, ?, ?, ?, 0, ?)
  `).run(req.auth.userId, toUserId, req.playerRow.name, text, now);

  const msg = {
    id: Number(info.lastInsertRowid),
    sender_id: req.auth.userId,
    receiver_id: toUserId,
    sender_name: req.playerRow.name,
    text,
    is_read: 0,
    created_at: now
  };
  io.to(`user:${toUserId}`).emit('dm:message', msg);
  io.to(`user:${req.auth.userId}`).emit('dm:message', msg);
  res.json({ ok: true, message: msg });
});

app.post('/api/friends/gift', requireAuth, (req, res) => {
  const toUserId = String(req.body?.toUserId || '');
  const giftKind = FRIEND_GIFT_CATALOG[req.body?.giftKind] ? req.body.giftKind : 'daily_free';
  if (!areUsersFriends(req.auth.userId, toUserId)) return res.status(403).json({ error: 'Not friends' });

  const today = todayUtcKey();
  const totalToday = db.prepare('SELECT COUNT(*) AS c FROM friend_gifts WHERE sender_id = ? AND utc_date = ?').get(req.auth.userId, today).c;
  if (totalToday >= 5) return res.status(400).json({ error: 'Daily gift limit reached (5/5)' });
  const toFriendToday = db.prepare('SELECT id FROM friend_gifts WHERE sender_id = ? AND receiver_id = ? AND utc_date = ?').get(req.auth.userId, toUserId, today);
  if (toFriendToday) return res.status(400).json({ error: 'Already sent a gift to this friend today' });

  const spec = FRIEND_GIFT_CATALOG[giftKind];
  const now = Date.now();
  const ins = db.prepare(`
    INSERT INTO friend_gifts (sender_id, receiver_id, sender_name, gift_kind, reward_json, utc_date, claimed, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `).run(req.auth.userId, toUserId, req.playerRow.name, giftKind, JSON.stringify(spec.reward), today, now);

  io.to(`user:${toUserId}`).emit('friend:gift', {
    id: Number(ins.lastInsertRowid),
    senderName: req.playerRow.name,
    giftKind,
    reward: spec.reward
  });
  res.json({ ok: true, giftKind, cost: spec.cost || {}, data: buildFriendsPayload(req.auth.userId) });
});

app.post('/api/friends/gift/:id/claim', requireAuth, (req, res) => {
  const giftId = Number(req.params.id || 0);
  const gift = db.prepare('SELECT * FROM friend_gifts WHERE id = ? AND receiver_id = ? AND claimed = 0').get(giftId, req.auth.userId);
  if (!gift) return res.status(404).json({ error: 'Gift not found or already claimed' });

  db.prepare('UPDATE friend_gifts SET claimed = 1 WHERE id = ?').run(giftId);
  const reward = safeJsonParse(gift.reward_json, {});
  if (reward.energy_crystals) {
    db.prepare('UPDATE players SET energy_crystals = energy_crystals + ? WHERE user_id = ?').run(Number(reward.energy_crystals), req.auth.userId);
  }
  res.json({ ok: true, reward, senderName: gift.sender_name, data: buildFriendsPayload(req.auth.userId) });
});

// =========================================================================
// 10D. КООПЕРАТИВНЫЕ КОМНАТЫ ДО 3 ИГРОКОВ (coopRooms = new Map())
// =========================================================================
const coopRooms = new Map(); // code -> { code, hostUserId, hostName, members: Map<userId, { userId, publicId, name, socketId, x, y, facingLeft, anim, tool, scene, actionsCount }>, mapSnapshot, buildHelped: Set<string>, createdAt }
const userToCoopCode = new Map(); // userId -> code

function generateCoopCode() {
  const digits = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (let t = 0; t < 30; t++) {
    let tail = '';
    for (let i = 0; i < 3; i++) tail += digits[Math.floor(Math.random() * digits.length)];
    const code = `VAL-${tail}`;
    if (!coopRooms.has(code)) return code;
  }
  return `VAL-${String(Date.now()).slice(-3)}`;
}

function serializeCoopMembers(room) {
  return Array.from(room.members.values()).map(m => ({
    userId: m.userId,
    publicId: m.publicId,
    name: m.name,
    isHost: m.userId === room.hostUserId,
    x: m.x,
    y: m.y,
    facingLeft: m.facingLeft,
    anim: m.anim,
    tool: m.tool,
    scene: m.scene
  }));
}

function removeUserFromCoop(userId, socket = null) {
  const code = userToCoopCode.get(userId);
  if (!code) return;
  userToCoopCode.delete(userId);
  const room = coopRooms.get(code);
  if (!room) return;

  if (socket) socket.leave(`coop:${code}`);

  if (room.hostUserId === userId) {
    // Хост вышел -> закрываем комнату и возвращаем гостей на их базы
    for (const [mUid] of room.members) {
      userToCoopCode.delete(mUid);
    }
    coopRooms.delete(code);
    io.to(`coop:${code}`).emit('coop:closed', { code, reason: 'host_left' });
  } else {
    room.members.delete(userId);
    io.to(`coop:${code}`).emit('coop:members', { code, hostUserId: room.hostUserId, members: serializeCoopMembers(room) });
    io.to(`coop:${code}`).emit('coop:peerLeft', { userId });
  }
}

// =========================================================================
// 11. SOCKET.IO (ОНЛАЙН-УЧЁТ, КОМНАТЫ КЛАНОВ, ЧАТ, ПОДАРКИ, БОСС)
// =========================================================================
io.use((socket, next) => {
  const a = socket.handshake.auth || {};
  const auth = authenticateCredentials({
    initData: a.initData || '',
    telegramId: a.telegramId || '',
    telegramUser: a.telegramUser || null,
    guestId: a.guestId || '',
    devUser: a.devUser || '',
    devName: a.devName || ''
  });
  if (!auth) return next(new Error('Unauthorized'));
  socket.authUser = auth;
  next();
});

io.on('connection', socket => {
  const auth = socket.authUser;
  const row = ensurePlayerRow(auth);
  socket.join('global');
  socket.join(`user:${auth.userId}`);
  if (row.clan_id) socket.join(`clan:${row.clan_id}`);

  // Учёт активных вкладок пользователя (без утечек памяти)
  let userSet = activeSocketsByUser.get(auth.userId);
  const wasOffline = !userSet || userSet.size === 0;
  if (!userSet) {
    userSet = new Set();
    activeSocketsByUser.set(auth.userId, userSet);
  }
  userSet.add(socket.id);

  socket.emit('boss:update', buildWorldBossPayload(auth.userId));
  broadcastOnlineStats();
  if (wasOffline && row.clan_id) {
    io.to(`clan:${row.clan_id}`).emit('clan:updated', buildClanDetailPayload(row.clan_id));
  }

  socket.on('clan:syncRoom', () => {
    const fresh = db.prepare('SELECT clan_id FROM players WHERE user_id = ?').get(auth.userId);
    for (const r of socket.rooms) {
      if (r.startsWith('clan:')) socket.leave(r);
    }
    if (fresh && fresh.clan_id) socket.join(`clan:${fresh.clan_id}`);
  });

  socket.on('clan:chat:send', payload => {
    const fresh = db.prepare('SELECT clan_id, name, clan_role, vip_until FROM players WHERE user_id = ?').get(auth.userId);
    if (!fresh || !fresh.clan_id) return;
    const text = String(payload?.text || '').trim().slice(0, 260);
    if (!text) return;
    const now = Date.now();
    db.prepare('UPDATE players SET last_seen = ? WHERE user_id = ?').run(now, auth.userId);
    const info = db.prepare(`
      INSERT INTO clan_messages (clan_id, user_id, user_name, role, text, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(fresh.clan_id, auth.userId, fresh.name, fresh.clan_role || 'member', text, now);

    db.prepare(`
      DELETE FROM clan_messages
      WHERE clan_id = ? AND id NOT IN (
        SELECT id FROM clan_messages WHERE clan_id = ? ORDER BY id DESC LIMIT 50
      )
    `).run(fresh.clan_id, fresh.clan_id);

    const guardianClanId = getGuardianClanId();
    const msg = {
      id: Number(info.lastInsertRowid),
      clan_id: fresh.clan_id,
      user_id: auth.userId,
      user_name: fresh.name,
      role: fresh.clan_role || 'member',
      is_vip: (fresh.vip_until || 0) > now,
      is_guardian: Boolean(guardianClanId && Number(fresh.clan_id) === Number(guardianClanId)),
      text,
      created_at: now
    };
    io.to(`clan:${fresh.clan_id}`).emit('clan:chat:message', msg);
  });

  // === SOCKET.IO: КООПЕРАТИВ ДО 3 ИГРОКОВ ===
  socket.on('coop:create', (payload, ack) => {
    removeUserFromCoop(auth.userId, socket);
    const fresh = db.prepare('SELECT user_id, public_id, name FROM players WHERE user_id = ?').get(auth.userId);
    const code = generateCoopCode();
    const room = {
      code,
      hostUserId: auth.userId,
      hostName: fresh?.name || auth.name,
      worldSeed: Number(payload?.worldSeed || 133742),
      members: new Map(),
      mapSnapshot: payload?.mapSnapshot || {},
      removedResources: new Set(),
      extraResources: [],
      chestUpdates: {},
      buildHelped: new Set(),
      createdAt: Date.now()
    };
    room.members.set(auth.userId, {
      userId: auth.userId,
      publicId: fresh?.public_id || '#10000',
      name: fresh?.name || auth.name,
      socketId: socket.id,
      x: Number(payload?.x || 0),
      y: Number(payload?.y || 0),
      facingLeft: false,
      anim: 'idle',
      tool: 'axe',
      scene: 'world',
      actionsCount: 0
    });
    coopRooms.set(code, room);
    userToCoopCode.set(auth.userId, code);
    socket.join(`coop:${code}`);
    const out = { ok: true, code, hostUserId: room.hostUserId, hostName: room.hostName, members: serializeCoopMembers(room) };
    if (typeof ack === 'function') ack(out);
    io.to(`coop:${code}`).emit('coop:members', out);
  });

  socket.on('coop:join', (payload, ack) => {
    const raw = String(payload?.code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const code = raw.startsWith('VAL-') ? raw : (raw.length === 3 ? `VAL-${raw}` : raw);
    const room = coopRooms.get(code);
    if (!room) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Room not found' });
      return;
    }
    if (room.hostUserId !== auth.userId && room.members.size >= 3 && !room.members.has(auth.userId)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Room is full (max 3 players)' });
      return;
    }
    removeUserFromCoop(auth.userId, socket);
    const fresh = db.prepare('SELECT user_id, public_id, name FROM players WHERE user_id = ?').get(auth.userId);
    room.members.set(auth.userId, {
      userId: auth.userId,
      publicId: fresh?.public_id || '#10000',
      name: fresh?.name || auth.name,
      socketId: socket.id,
      x: Number(payload?.x || 210.5 * 56),
      y: Number(payload?.y || 152.8 * 44),
      facingLeft: false,
      anim: 'idle',
      tool: 'axe',
      scene: 'world',
      actionsCount: 0
    });
    userToCoopCode.set(auth.userId, code);
    socket.join(`coop:${code}`);
    const members = serializeCoopMembers(room);
    if (typeof ack === 'function') {
      ack({
        ok: true,
        code,
        hostUserId: room.hostUserId,
        hostName: room.hostName,
        worldSeed: room.worldSeed,
        members,
        mapSnapshot: room.mapSnapshot,
        removedResources: Array.from(room.removedResources || []),
        extraResources: room.extraResources || [],
        chestUpdates: room.chestUpdates || {}
      });
    }
    io.to(`coop:${code}`).emit('coop:members', { code, hostUserId: room.hostUserId, hostName: room.hostName, members });
  });

  socket.on('coop:leave', (_, ack) => {
    removeUserFromCoop(auth.userId, socket);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('coop:mapSync', payload => {
    const code = userToCoopCode.get(auth.userId);
    const room = code ? coopRooms.get(code) : null;
    if (!room || room.hostUserId !== auth.userId || !payload?.mapSnapshot) return;
    room.mapSnapshot = payload.mapSnapshot;
    socket.to(`coop:${code}`).emit('coop:mapUpdated', { mapSnapshot: room.mapSnapshot, worldSeed: room.worldSeed });
  });

  // Мгновенная синхронизация любых изменений мира/Шахты между всеми игроками в комнате!
  socket.on('coop:worldEvent', payload => {
    const code = userToCoopCode.get(auth.userId);
    const room = code ? coopRooms.get(code) : null;
    if (!room || !payload || !payload.kind) return;
    const scene = String(payload.scene || 'world').slice(0, 16);
    const ev = { ...payload, scene, actorId: auth.userId };

    if (payload.kind === 'res_destroy' && payload.uid) {
      room.removedResources.add(`${scene}:${payload.uid}`);
      room.extraResources = (room.extraResources || []).filter(r => !(r.scene === scene && r.uid === payload.uid));
    } else if (payload.kind === 'cave_in' && payload.node) {
      room.extraResources = (room.extraResources || []).slice(-60);
      room.extraResources.push({ scene, ...payload.node });
    } else if (payload.kind === 'chest_update' && payload.chestUid) {
      room.chestUpdates[String(payload.chestUid)] = payload.contents || {};
    }
    socket.to(`coop:${code}`).emit('coop:worldEvent', ev);
  });

  socket.on('coop:state', payload => {
    const code = userToCoopCode.get(auth.userId);
    const room = code ? coopRooms.get(code) : null;
    if (!room) return;
    const m = room.members.get(auth.userId);
    if (!m) return;
    m.x = Number(payload?.x || m.x);
    m.y = Number(payload?.y || m.y);
    m.facingLeft = Boolean(payload?.facingLeft);
    m.anim = String(payload?.anim || 'idle').slice(0, 16);
    m.tool = String(payload?.tool || 'axe').slice(0, 24);
    m.scene = String(payload?.scene || 'world').slice(0, 16);
    m.equippedArmor = String(payload?.equippedArmor || 'none').slice(0, 20);
    m.equippedHelmet = String(payload?.equippedHelmet || 'none').slice(0, 20);
    m.equippedHorseArmor = String(payload?.equippedHorseArmor || 'none').slice(0, 20);
    m.activeHorseSkin = String(payload?.activeHorseSkin || 'default').slice(0, 20);
    m.isMounted = Boolean(payload?.isMounted);
    m.activeMount = payload?.activeMount ? String(payload.activeMount).slice(0, 24) : null;
    socket.to(`coop:${code}`).volatile.emit('coop:peerState', {
      userId: m.userId,
      name: m.name,
      x: m.x,
      y: m.y,
      facingLeft: m.facingLeft,
      anim: m.anim,
      tool: m.tool,
      scene: m.scene,
      equippedArmor: m.equippedArmor,
      equippedHelmet: m.equippedHelmet,
      equippedHorseArmor: m.equippedHorseArmor,
      activeHorseSkin: m.activeHorseSkin,
      isMounted: m.isMounted,
      activeMount: m.activeMount
    });
  });

  socket.on('coop:action', (payload, ack) => {
    const code = userToCoopCode.get(auth.userId);
    const room = code ? coopRooms.get(code) : null;
    if (!room) return;
    const m = room.members.get(auth.userId);
    if (!m) return;
    const kind = String(payload?.kind || '');

    // Помощь со стройкой хоста: -10 минут (1 раз на 1 здание от каждого друга)
    if (kind === 'help_build') {
      const bUid = String(payload?.targetUid || '');
      const hKey = `${bUid}:${auth.userId}`;
      if (!bUid || room.hostUserId === auth.userId || room.buildHelped.has(hKey)) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Already helped this building' });
        return;
      }
      room.buildHelped.add(hKey);
      io.to(`user:${room.hostUserId}`).emit('coop:hostAction', {
        kind: 'help_build',
        targetUid: bUid,
        reduceSec: 600,
        helperName: m.name
      });
      if (typeof ack === 'function') ack({ ok: true, reduceSec: 600 });
      return;
    }

    // Совместная добыча / бой: ресурсы идут хосту, гость получает награду за каждые 10 действий (с суточным лимитом 10/день)
    if (['chop', 'mine', 'hit_enemy'].includes(kind)) {
      io.to(`user:${room.hostUserId}`).emit('coop:hostAction', {
        kind,
        targetUid: String(payload?.targetUid || ''),
        dmg: Number(payload?.dmg || 5),
        rewardRes: payload?.rewardRes || null,
        helperName: m.name
      });
      let helperReward = null;
      if (auth.userId !== room.hostUserId) {
        m.actionsCount = (m.actionsCount || 0) + 1;
        if (m.actionsCount >= 10) {
          m.actionsCount = 0;
          const usedToday = getDailyLimitUsed(auth.userId, 'coop:helper_bonus');
          if (usedToday < 10) {
            incrementDailyLimit(auth.userId, 'coop:helper_bonus', 1);
            db.prepare('UPDATE players SET energy_crystals = energy_crystals + 1 WHERE user_id = ?').run(auth.userId);
            helperReward = { energy_crystals: 1, gold: 25, xp: 30, usedToday: usedToday + 1, maxPerDay: 10 };
          }
        }
      }
      if (typeof ack === 'function') ack({ ok: true, actionsCount: m.actionsCount || 0, helperReward });
    }
  });

  socket.on('disconnect', () => {
    removeUserFromCoop(auth.userId, socket);
    const set = activeSocketsByUser.get(auth.userId);
    if (set) {
      set.delete(socket.id);
      if (set.size === 0) {
        activeSocketsByUser.delete(auth.userId);
        const now = Date.now();
        db.prepare('UPDATE players SET last_seen = ? WHERE user_id = ?').run(now, auth.userId);
        const curRow = db.prepare('SELECT clan_id FROM players WHERE user_id = ?').get(auth.userId);
        if (curRow && curRow.clan_id) {
          io.to(`clan:${curRow.clan_id}`).emit('clan:updated', buildClanDetailPayload(curRow.clan_id));
        }
      }
    }
    broadcastOnlineStats();
  });
});

// =========================================================================
// 12. ПЛАНИРОВЩИК: РЕСПАУН БОССА И УМНЫЕ ПУШ-УВЕДОМЛЕНИЯ (РАЗ В 30 СЕК)
// =========================================================================
setInterval(() => {
  try {
    getOrRefreshWorldBoss();
    if (!telegramBot.enabled) return;

    const now = Date.now();
    const tgPlayers = db.prepare("SELECT user_id, lang, buildings_json, resources_json, notified_builds_json, last_fuel_push_at FROM players WHERE user_id LIKE 'tg_%' AND push_enabled = 1").all();
    for (const p of tgPlayers) {
      // 1) Проверка завершившегося долгого строительства / улучшения
      const blds = safeJsonParse(p.buildings_json, []);
      const notified = safeJsonParse(p.notified_builds_json, []);
      let notifChanged = false;
      for (const b of blds) {
        if (b.buildFinishAt && b.buildFinishAt <= now && !isUserOnline(p.user_id)) {
          const sig = `${b.uid}_${b.buildFinishAt}`;
          if (!notified.includes(sig)) {
            notified.push(sig);
            notifChanged = true;
            telegramBot.sendPushNotification(p.user_id, 'push_build_done', {
              bld: b.label || b.type,
              lv: b.buildTargetLevel || ((b.level || 1) + 1)
            }).catch(() => {});
          }
        }
      }
      if (notifChanged) {
        db.prepare('UPDATE players SET notified_builds_json = ? WHERE user_id = ?')
          .run(JSON.stringify(notified.slice(-25)), p.user_id);
      }

      // 2) Проверка критического уровня угля в Печи (не чаще 1 раза в 3 часа)
      const resObj = safeJsonParse(p.resources_json, {});
      if (Number(resObj.coal ?? 48) <= 5 && !isUserOnline(p.user_id) && (now - (p.last_fuel_push_at || 0)) > 3 * 3600 * 1000) {
        db.prepare('UPDATE players SET last_fuel_push_at = ? WHERE user_id = ?').run(now, p.user_id);
        telegramBot.sendPushNotification(p.user_id, 'push_fuel_low').catch(() => {});
      }
    }
  } catch {}
}, 30000);

const v17 = registerV17Routes({
  app,
  db,
  io,
  requireAuth,
  telegramBot,
  safeJsonParse,
  isUserOnline,
  computeCurrentDrillEnergy
});

const v18 = registerV18Routes({
  app,
  db,
  io,
  requireAuth,
  requireAdminSession: v17.requireAdminSession,
  telegramBot,
  safeJsonParse,
  broadcastServerFeed: v17.broadcastServerFeed
});

io.on('connection', sock => {
  try { sock.emit('world:weather', { weather: v18.getWorldWeather() }); } catch {}
});

telegramBot.start();

server.listen(PORT, HOST, () => {
  console.log(`[Valley Chronicles Online] Listening on http://${HOST}:${PORT}`);
  console.log(`[Valley Chronicles Online] Client: ${CLIENT_ROOT} | SQLite: ${DB_PATH} | Auth: ${BOT_TOKEN ? 'Telegram HMAC' : 'Dev Mode'}`);
});
