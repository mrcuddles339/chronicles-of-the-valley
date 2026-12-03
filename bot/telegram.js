// =========================================================================
// BOT/TELEGRAM.JS — ПОЛНОЦЕННЫЙ TELEGRAM-БОТ «ХРОНИКИ ДОЛИНЫ»
// setMyCommands + 9 языков + /start /rules /invite /top /language /help /paysupport /stats
// + Support Relay (чат с админом) + Telegram Stars (XTR) + Умные пуш-уведомления
// =========================================================================

'use strict';

const { SUPPORTED_LANGS, LANG_META, BOT_PROFILE_9, getStarsItem, normalizeLang, bt } = require('./bot_i18n');

function createTelegramBot({
  db,
  io,
  botToken,
  botUsername,
  webappUrl,
  channelUrl,
  adminId,
  adminIds,
  getOnlineCount,
  validateStarsPurchase,
  fulfillStarsPurchase,
  revokeStarsPurchase
}) {
  const token = (botToken || '').trim();
  const enabled = Boolean(token);
  const parsedAdminIds = Array.isArray(adminIds) && adminIds.length > 0
    ? adminIds.map(s => String(s).trim()).filter(Boolean)
    : String(adminId || '').split(',').map(s => s.trim()).filter(Boolean);
  const adminChatId = parsedAdminIds[0] || '';
  const isAdminTgId = (id) => Boolean(id && parsedAdminIds.includes(String(id).trim()));
  const cleanBotUser = (botUsername || process.env.BOT_USERNAME || 'ValleyChroniclesBot').replace(/^@/, '');
  const appUrl = (webappUrl || process.env.WEBAPP_URL || '').trim();
  const chanUrl = (channelUrl || process.env.CHANNEL_URL || `https://t.me/${cleanBotUser}`).trim();

  let pollingOffset = 0;
  let pollingActive = false;

  async function tgApi(method, payload = {}) {
    if (!enabled) return null;
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => null);
      return data && data.ok ? data.result : null;
    } catch {
      return null;
    }
  }

  function getUserLang(tgId, fallbackCode) {
    const row = db.prepare('SELECT lang FROM players WHERE user_id = ?').get(`tg_${tgId}`);
    if (row && row.lang && SUPPORTED_LANGS.includes(row.lang)) return row.lang;
    return normalizeLang(fallbackCode);
  }

  function ensureTelegramPlayer(from) {
    if (!from || !from.id) return null;
    const uid = `tg_${from.id}`;
    const now = Date.now();
    const lang = normalizeLang(from.language_code);
    const fullName = [from.first_name, from.last_name].filter(Boolean).join(' ').trim() || from.username || `Hero_${from.id}`;
    const uname = from.username ? `@${from.username}` : '';
    let row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(uid);
    if (!row) {
      const defRes = { gold: 90, wood: 36, stone: 28, coal: 48, iron: 24, steel: 0, provisions: 36, parts: 0, blueprints: 0, speedups: 3 };
      db.prepare(`
        INSERT INTO players (user_id, name, username, lang, furnace_lv, xp, level, resources_json, created_at, last_seen, last_visit_at, updated_at)
        VALUES (?, ?, ?, ?, 1, 0, 1, ?, ?, ?, ?, ?)
      `).run(uid, fullName.slice(0, 22), uname, lang, JSON.stringify(defRes), now, now, now, now);
      row = db.prepare('SELECT * FROM players WHERE user_id = ?').get(uid);
    } else {
      db.prepare('UPDATE players SET username = ?, last_seen = ? WHERE user_id = ?').run(uname || row.username || '', now, uid);
    }
    return row;
  }

  function buildPlayButton(lang, labelKey = 'btn_play') {
    const text = bt(lang, labelKey);
    if (appUrl && appUrl.startsWith('https://')) {
      return { text, web_app: { url: appUrl } };
    }
    return { text, url: `https://t.me/${cleanBotUser}` };
  }

  function buildLanguageKeyboard() {
    const rows = [];
    for (let i = 0; i < SUPPORTED_LANGS.length; i += 3) {
      rows.push(
        SUPPORTED_LANGS.slice(i, i + 3).map(code => ({
          text: `${LANG_META[code].badge} · ${LANG_META[code].name}`,
          callback_data: `lang:${code}`
        }))
      );
    }
    return { inline_keyboard: rows };
  }

  async function notifyAdmin(text) {
    if (!enabled || !adminChatId) return;
    await tgApi('sendMessage', { chat_id: adminChatId, text });
  }

  async function sendPushNotification(userId, key, vars = {}) {
    if (!enabled || !String(userId).startsWith('tg_')) return false;
    const row = db.prepare('SELECT lang, push_enabled FROM players WHERE user_id = ?').get(userId);
    if (!row || Number(row.push_enabled) === 0) return false;
    const chatId = String(userId).slice(3);
    const lang = normalizeLang(row.lang);
    const text = bt(lang, key, vars);
    const res = await tgApi('sendMessage', {
      chat_id: chatId,
      text,
      reply_markup: { inline_keyboard: [[buildPlayButton(lang, 'push_open_game')]] }
    });
    return Boolean(res);
  }

  async function createStarsInvoiceLink(userId, itemId, lang = 'en') {
    const item = getStarsItem(itemId);
    if (!item) return null;
    const l = normalizeLang(lang);
    const title = item.names[l] || item.names.en;
    const description = item.descs[l] || item.descs.en;
    const payload = JSON.stringify({ itemId: item.id, userId, ts: Date.now() });
    if (!enabled) {
      return { devMode: true, payload };
    }
    const url = await tgApi('createInvoiceLink', {
      title: title.slice(0, 32),
      description: description.slice(0, 255),
      payload,
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: title.slice(0, 32), amount: item.stars }]
    });
    return url ? { invoiceUrl: url, payload } : null;
  }

  // =========================================================================
  // КОМАНДЫ ПОЛЬЗОВАТЕЛЕЙ И АДМИНА (/stats)
  // =========================================================================
  let pendingBroadcast = null;

  async function tgApiRaw(method, payload = {}) {
    if (!enabled) return null;
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      return await res.json().catch(() => null);
    } catch {
      return null;
    }
  }

  async function runBroadcastQueue({ text, photoFileId = '', photoUrl = '' }) {
    if (!enabled) return { delivered: 0, blocked: 0 };
    const users = db.prepare("SELECT user_id, lang FROM players WHERE user_id LIKE 'tg_%' AND COALESCE(is_blocked, 0) = 0").all();
    let delivered = 0, blocked = 0;
    for (const u of users) {
      const targetChat = String(u.user_id).slice(3);
      const l = normalizeLang(u.lang);
      const markup = { inline_keyboard: [[buildPlayButton(l, 'btn_play')]] };
      let resp;
      if (photoFileId || photoUrl) {
        resp = await tgApiRaw('sendPhoto', { chat_id: targetChat, photo: photoFileId || photoUrl, caption: text.slice(0, 1020), reply_markup: markup });
      } else {
        resp = await tgApiRaw('sendMessage', { chat_id: targetChat, text: text.slice(0, 4000), reply_markup: markup });
      }
      if (resp && resp.ok) {
        delivered++;
      } else if (resp && resp.error_code === 429) {
        const waitSec = Number(resp.parameters?.retry_after || 2);
        await new Promise(r => setTimeout(r, (waitSec + 0.5) * 1000));
        const retry = photoFileId || photoUrl
          ? await tgApiRaw('sendPhoto', { chat_id: targetChat, photo: photoFileId || photoUrl, caption: text.slice(0, 1020), reply_markup: markup })
          : await tgApiRaw('sendMessage', { chat_id: targetChat, text: text.slice(0, 4000), reply_markup: markup });
        if (retry && retry.ok) delivered++;
      } else if (resp && resp.error_code === 403) {
        blocked++;
        try { db.prepare('UPDATE players SET is_blocked = 1 WHERE user_id = ?').run(u.user_id); } catch {}
      }
      await new Promise(r => setTimeout(r, 42)); // ~24 msg/sec rate limit
    }
    await notifyAdmin(`📣 Рассылка завершена!\n• Доставлено: ${delivered}\n• Заблокировали бота: ${blocked}`);
    return { delivered, blocked };
  }

  async function handleAdminStats(chatId) {
    const now = Date.now();
    const dayAgo = now - 24 * 3600 * 1000;
    const monthAgo = now - 30 * 24 * 3600 * 1000;
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();

    const ccu = typeof getOnlineCount === 'function' ? getOnlineCount() : 0;
    const dau = db.prepare("SELECT COUNT(*) AS c FROM players WHERE user_id NOT LIKE 'npc_%' AND last_seen >= ?").get(dayAgo).c;
    const mau = db.prepare("SELECT COUNT(*) AS c FROM players WHERE user_id NOT LIKE 'npc_%' AND last_seen >= ?").get(monthAgo).c;
    const newToday = db.prepare("SELECT COUNT(*) AS c FROM players WHERE user_id NOT LIKE 'npc_%' AND created_at >= ?").get(todayMs).c;
    const totalPlayers = db.prepare("SELECT COUNT(*) AS c FROM players WHERE user_id NOT LIKE 'npc_%'").get().c;
    const starsToday = db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount_xtr), 0) AS total FROM stars_payments WHERE status = 'paid' AND created_at >= ?").get(todayMs);
    const starsAll = db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount_xtr), 0) AS total FROM stars_payments WHERE status = 'paid'").get();
    const openTickets = db.prepare("SELECT COUNT(*) AS c FROM support_tickets WHERE status = 'open'").get().c;
    let utmLines = '';
    try {
      const utms = db.prepare("SELECT COALESCE(NULLIF(ref_source, ''), 'direct') AS src, COUNT(*) AS cnt FROM players WHERE user_id NOT LIKE 'npc_%' GROUP BY src ORDER BY cnt DESC LIMIT 6").all();
      utmLines = '\n📈 Источники (UTM):\n' + utms.map(r => `  • ${r.src}: ${r.cnt}`).join('\n');
    } catch {}

    const msg = [
      '📊 Статистика «Хроники Долины»',
      '',
      `🟢 Онлайн сейчас (CCU): ${ccu}`,
      `👥 DAU (24ч): ${dau} · MAU (30д): ${mau}`,
      `🆕 Новых сегодня: ${newToday} · Всего: ${totalPlayers}`,
      '',
      `⭐ Stars сегодня: ${starsToday.cnt} шт. (${starsToday.total} ★)`,
      `💎 Stars всего: ${starsAll.cnt} шт. (${starsAll.total} ★)`,
      `🎫 Открытых тикетов: ${openTickets}${utmLines}`
    ].join('\n');

    await tgApi('sendMessage', { chat_id: chatId, text: msg });
  }

  async function handleTopCommand(chatId, lang) {
    const topPlayers = db.prepare(`
      SELECT name, furnace_lv, war_stars, xp
      FROM players
      WHERE user_id NOT LIKE 'npc_%' AND COALESCE(is_admin, 0) = 0
      ORDER BY furnace_lv DESC, war_stars DESC, xp DESC
      LIMIT 10
    `).all();
    const topClans = db.prepare(`
      SELECT name, tag, war_stars, boss_damage
      FROM clans
      ORDER BY war_stars DESC, boss_damage DESC
      LIMIT 5
    `).all();

    const playersStr = topPlayers.length
      ? topPlayers.map((p, i) => `${i + 1}. ${p.name} — 🔥 Lv.${p.furnace_lv} · ⭐ ${p.war_stars}`).join('\n')
      : bt(lang, 'cmd_top_empty');
    const clansStr = topClans.length
      ? topClans.map((c, i) => `${i + 1}. [${c.tag}] ${c.name} — ⭐ ${c.war_stars} · 🐉 ${c.boss_damage}`).join('\n')
      : bt(lang, 'cmd_top_empty');

    await tgApi('sendMessage', {
      chat_id: chatId,
      text: bt(lang, 'cmd_top_head', { players: playersStr, clans: clansStr }),
      reply_markup: { inline_keyboard: [[buildPlayButton(lang)]] }
    });
  }

  async function handleSupportForward(msg, row, category) {
    const chatId = msg.chat.id;
    const lang = normalizeLang(row.lang);
    const bodyText = (msg.text || msg.caption || '[media]').slice(0, 1000);
    const starsInfo = db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount_xtr), 0) AS total FROM stars_payments WHERE user_id = ? AND status = 'paid'").get(row.user_id);

    const ins = db.prepare(`
      INSERT INTO support_tickets (user_id, tg_chat_id, username, category, status, message_text, created_at)
      VALUES (?, ?, ?, ?, 'open', ?, ?)
    `).run(row.user_id, String(chatId), row.username || '', category, bodyText, Date.now());
    const ticketId = Number(ins.lastInsertRowid);

    db.prepare("UPDATE players SET support_mode = '' WHERE user_id = ?").run(row.user_id);

    if (adminChatId) {
      const card = [
        `🎫 Тикет #${ticketId} [${category === 'payment' ? '⭐ PAYMENT' : '❓ SUPPORT'}]`,
        `👤 Игрок: ${row.name} (${row.username || 'без @username'})`,
        `🆔 Telegram ID: ${chatId} | Язык: ${lang.toUpperCase()}`,
        `🔥 Печь: Ур.${row.furnace_lv} | ⭐ Покупок: ${starsInfo.cnt} (${starsInfo.total} ★)`,
        `💬 Сообщение:\n${bodyText}`,
        '',
        '↩️ Ответьте (Reply) на это сообщение, чтобы отправить ответ игроку.'
      ].join('\n');

      let sentAdmin = null;
      if (Array.isArray(msg.photo) && msg.photo.length > 0) {
        const fileId = msg.photo[msg.photo.length - 1].file_id;
        sentAdmin = await tgApi('sendPhoto', { chat_id: adminChatId, photo: fileId, caption: card.slice(0, 1020) });
      } else {
        sentAdmin = await tgApi('sendMessage', { chat_id: adminChatId, text: card });
      }

      if (sentAdmin && sentAdmin.message_id) {
        db.prepare('UPDATE support_tickets SET admin_msg_id = ? WHERE id = ?').run(String(sentAdmin.message_id), ticketId);
      }
    }

    await tgApi('sendMessage', { chat_id: chatId, text: bt(lang, 'support_sent', { id: ticketId }) });
  }

  async function handleAdminReply(msg) {
    const replyTo = msg.reply_to_message;
    if (!replyTo || !replyTo.message_id) return false;
    const ticket = db.prepare('SELECT * FROM support_tickets WHERE admin_msg_id = ?').get(String(replyTo.message_id));
    if (!ticket) return false;

    const pRow = db.prepare('SELECT lang FROM players WHERE user_id = ?').get(ticket.user_id);
    const lang = normalizeLang(pRow?.lang);
    const text = (msg.text || msg.caption || '').trim();
    const formatted = bt(lang, 'admin_reply_header', { text: text || '📎' });

    if (Array.isArray(msg.photo) && msg.photo.length > 0) {
      const fileId = msg.photo[msg.photo.length - 1].file_id;
      await tgApi('sendPhoto', { chat_id: ticket.tg_chat_id, photo: fileId, caption: formatted.slice(0, 1020) });
    } else {
      await tgApi('sendMessage', { chat_id: ticket.tg_chat_id, text: formatted });
    }

    db.prepare("UPDATE support_tickets SET status = 'answered', answered_at = ? WHERE id = ?").run(Date.now(), ticket.id);
    await tgApi('sendMessage', { chat_id: msg.chat.id, text: `✅ Ответ по тикету #${ticket.id} доставлен игроку.` });
    return true;
  }

  // =========================================================================
  // ОБРАБОТКА ВХОДЯЩИХ UPDATE ОТ TELEGRAM
  // =========================================================================
  async function handleUpdate(upd) {
    if (!upd) return;

    // 1. Pre-Checkout Query (Telegram Stars XTR)
    if (upd.pre_checkout_query) {
      const pcq = upd.pre_checkout_query;
      let ok = true;
      let errMsg = '';
      try {
        const parsed = JSON.parse(pcq.invoice_payload || '{}');
        const userId = parsed.userId || `tg_${pcq.from.id}`;
        const lang = getUserLang(pcq.from.id, pcq.from.language_code);
        const check = validateStarsPurchase(userId, parsed.itemId);
        if (!check.ok) {
          ok = false;
          errMsg = bt(lang, check.errKey || 'pay_err_limit');
        }
      } catch {
        ok = false;
        errMsg = 'Invalid invoice payload';
      }
      await tgApi('answerPreCheckoutQuery', ok
        ? { pre_checkout_query_id: pcq.id, ok: true }
        : { pre_checkout_query_id: pcq.id, ok: false, error_message: errMsg });
      return;
    }

    // 2. Callback Queries (язык, поддержка)
    if (upd.callback_query) {
      const cq = upd.callback_query;
      const from = cq.from;
      const chatId = cq.message?.chat?.id || from.id;
      const row = ensureTelegramPlayer(from);
      const data = String(cq.data || '');

      if (data === 'broadcast:confirm' && isAdminTgId(from.id) && pendingBroadcast) {
        const job = pendingBroadcast;
        pendingBroadcast = null;
        await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Рассылка запущена!' });
        await tgApi('sendMessage', { chat_id: chatId, text: '🚀 Фоновая рассылка запущена (~25 сообщ./сек)...' });
        runBroadcastQueue(job).catch(() => {});
        return;
      }
      if (data === 'broadcast:cancel' && isAdminTgId(from.id)) {
        pendingBroadcast = null;
        await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Отменено' });
        return;
      }
      if (data.startsWith('adm_user:') && isAdminTgId(from.id)) {
        const [, act, targetUid] = data.split(':');
        if (act === 'comp') {
          const pRow = db.prepare('SELECT pending_rewards_json FROM players WHERE user_id = ?').get(targetUid);
          if (pRow) {
            const arr = JSON.parse(pRow.pending_rewards_json || '[]');
            arr.push({ reason: '🛡️ Компенсация от Администрации', gold: 250, coal: 100, speedups: 3 });
            db.prepare('UPDATE players SET pending_rewards_json = ? WHERE user_id = ?').run(JSON.stringify(arr), targetUid);
          }
          await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Компенсация выдана!' });
          await tgApi('sendMessage', { chat_id: chatId, text: `✅ Компенсация (+250 золота, +100 угля, +3 ускор.) выдана ${targetUid}` });
        } else if (act === 'ban') {
          const pRow = db.prepare('SELECT is_banned FROM players WHERE user_id = ?').get(targetUid);
          const nextBan = Number(pRow?.is_banned || 0) === 1 ? 0 : 1;
          db.prepare('UPDATE players SET is_banned = ? WHERE user_id = ?').run(nextBan, targetUid);
          await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: nextBan ? 'Заблокирован' : 'Разблокирован' });
          await tgApi('sendMessage', { chat_id: chatId, text: `${nextBan ? '🚫 Заблокирован' : '✅ Разблокирован'}: ${targetUid}` });
        } else if (act === 'reset') {
          db.prepare("UPDATE players SET furnace_lv=1, xp=0, level=1, resources_json='{}', buildings_json='[]', slots_json='[]', full_state_json='{}' WHERE user_id = ?").run(targetUid);
          await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Прогресс сброшен' });
          await tgApi('sendMessage', { chat_id: chatId, text: `🗑️ Прогресс игрока ${targetUid} сброшен.` });
        }
        return;
      }

      if (data.startsWith('lang:')) {
        const code = normalizeLang(data.slice(5));
        db.prepare('UPDATE players SET lang = ? WHERE user_id = ?').run(code, row.user_id);
        await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: LANG_META[code].name });
        await tgApi('sendMessage', { chat_id: chatId, text: bt(code, 'cmd_lang_saved', { lang: LANG_META[code].name }) });
        return;
      }

      if (data === 'support:general' || data === 'support:payment') {
        const cat = data === 'support:payment' ? 'payment' : 'general';
        const lang = normalizeLang(row.lang);
        db.prepare('UPDATE players SET support_mode = ? WHERE user_id = ?').run(cat, row.user_id);
        await tgApi('answerCallbackQuery', { callback_query_id: cq.id });
        await tgApi('sendMessage', {
          chat_id: chatId,
          text: bt(lang, 'support_prompt'),
          reply_markup: { inline_keyboard: [[{ text: bt(lang, 'btn_cancel'), callback_data: 'support:cancel' }]] }
        });
        return;
      }

      if (data === 'support:cancel') {
        const lang = normalizeLang(row.lang);
        db.prepare("UPDATE players SET support_mode = '' WHERE user_id = ?").run(row.user_id);
        await tgApi('answerCallbackQuery', { callback_query_id: cq.id });
        await tgApi('sendMessage', { chat_id: chatId, text: bt(lang, 'support_cancelled') });
        return;
      }
      return;
    }

    const msg = upd.message;
    if (!msg || !msg.from) return;
    const chatId = msg.chat.id;
    const from = msg.from;

    // 3. Successful Payment (Telegram Stars XTR)
    if (msg.successful_payment) {
      const sp = msg.successful_payment;
      try {
        const parsed = JSON.parse(sp.invoice_payload || '{}');
        const userId = parsed.userId || `tg_${from.id}`;
        const chargeId = sp.telegram_payment_charge_id || `chg_${Date.now()}`;
        const res = fulfillStarsPurchase(userId, parsed.itemId, sp.total_amount, chargeId);
        if (res.ok) {
          await notifyAdmin(`💰 Покупка Telegram Stars!\nИгрок: ${userId} (@${from.username || '—'})\nТовар: ${parsed.itemId}\nСумма: ${sp.total_amount} ★\nЧек: ${chargeId}`);
        }
      } catch {}
      return;
    }

    // 4. Refunded Payment (Telegram Stars XTR)
    if (msg.refunded_payment) {
      const rp = msg.refunded_payment;
      const chargeId = rp.telegram_payment_charge_id || '';
      if (chargeId) {
        revokeStarsPurchase(chargeId);
        await notifyAdmin(`↩️ Возврат Telegram Stars!\nИгрок: tg_${from.id}\nСумма: ${rp.total_amount} ★\nЧек: ${chargeId}`);
      }
      return;
    }

    // 5. Ответ администратора через Reply на тикет поддержки
    if (isAdminTgId(from.id) && msg.reply_to_message) {
      const handled = await handleAdminReply(msg);
      if (handled) return;
    }

    const row = ensureTelegramPlayer(from);
    const lang = normalizeLang(row.lang);
    const text = (msg.text || '').trim();
    const cmd = text.startsWith('/') ? text.split(/\s+/)[0].split('@')[0].toLowerCase() : '';

    // 6. Если игрок в режиме отправки обращения в поддержку и прислал не команду
    if (!cmd && row.support_mode) {
      await handleSupportForward(msg, row, row.support_mode);
      return;
    }

    if (cmd === '/start') {
      const refArg = text.split(/\s+/)[1] || '';
      if (refArg.startsWith('ref_') && !row.referred_by) {
        const refId = refArg.slice(4);
        if (refId && refId !== row.user_id && refId !== String(from.id)) {
          const normRef = refId.startsWith('tg_') || refId.startsWith('dev_') ? refId : `tg_${refId}`;
          db.prepare('UPDATE players SET referred_by = ? WHERE user_id = ? AND referred_by IS NULL').run(normRef, row.user_id);
        }
      } else if (refArg.startsWith('src_')) {
        const srcTag = refArg.slice(4).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
        if (srcTag) {
          try { db.prepare("UPDATE players SET ref_source = ? WHERE user_id = ? AND COALESCE(ref_source, '') = ''").run(srcTag, row.user_id); } catch {}
        }
      } else if (refArg.startsWith('gift_')) {
        const code = refArg.slice(5).trim().toUpperCase();
        try {
          const p = db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code);
          if (p) {
            const claimed = JSON.parse(p.claimed_by_json || '[]');
            if (!claimed.includes(row.user_id) && p.used_count < p.max_uses) {
              claimed.push(row.user_id);
              db.prepare('UPDATE promo_codes SET used_count = used_count + 1, claimed_by_json = ? WHERE code = ?').run(JSON.stringify(claimed), code);
              const rw = JSON.parse(p.reward_json || '{}');
              const pend = JSON.parse(row.pending_rewards_json || '[]');
              pend.push({ reason: `🎁 Промокод ${code}`, ...rw });
              db.prepare('UPDATE players SET pending_rewards_json = ? WHERE user_id = ?').run(JSON.stringify(pend), row.user_id);
              await tgApi('sendMessage', { chat_id: chatId, text: `🎁 Подарочный код ${code} активирован! Награды ждут в игре.` });
            }
          }
        } catch {}
      }
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: bt(lang, 'cmd_start'),
        reply_markup: {
          inline_keyboard: [
            [buildPlayButton(lang, 'btn_play')],
            [{ text: bt(lang, 'btn_channel'), url: chanUrl }]
          ]
        }
      });
      return;
    }

    if (cmd === '/rules') {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: bt(lang, 'cmd_rules'),
        reply_markup: { inline_keyboard: [[buildPlayButton(lang)]] }
      });
      return;
    }

    if (cmd === '/invite') {
      const refLink = `https://t.me/${cleanBotUser}?startapp=ref_${row.user_id}`;
      const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(refLink)}&text=${encodeURIComponent(bt(lang, 'cmd_start').split('\n')[0])}`;
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: bt(lang, 'cmd_invite', { link: refLink, count: row.referrals_count || 0 }),
        reply_markup: { inline_keyboard: [[{ text: bt(lang, 'btn_share'), url: shareUrl }]] }
      });
      return;
    }

    if (cmd === '/top') {
      await handleTopCommand(chatId, lang);
      return;
    }

    if (cmd === '/language') {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: bt(lang, 'cmd_lang'),
        reply_markup: buildLanguageKeyboard()
      });
      return;
    }

    if (cmd === '/help') {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: bt(lang, 'cmd_help'),
        reply_markup: {
          inline_keyboard: [[{ text: bt(lang, 'btn_write_admin'), callback_data: 'support:general' }]]
        }
      });
      return;
    }

    if (cmd === '/paysupport') {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: bt(lang, 'cmd_paysupport'),
        reply_markup: {
          inline_keyboard: [[{ text: bt(lang, 'btn_pay_admin'), callback_data: 'support:payment' }]]
        }
      });
      return;
    }

    if (cmd === '/promo') {
      const code = (text.split(/\s+/)[1] || '').trim().toUpperCase();
      if (!code) { await tgApi('sendMessage', { chat_id: chatId, text: 'Использование: /promo <КОД>' }); return; }
      try {
        const p = db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code);
        if (!p) { await tgApi('sendMessage', { chat_id: chatId, text: '❌ Промокод не найден.' }); return; }
        const claimed = JSON.parse(p.claimed_by_json || '[]');
        if (claimed.includes(row.user_id) || p.used_count >= p.max_uses) {
          await tgApi('sendMessage', { chat_id: chatId, text: '⚠️ Промокод уже использован или исчерпан.' }); return;
        }
        claimed.push(row.user_id);
        db.prepare('UPDATE promo_codes SET used_count = used_count + 1, claimed_by_json = ? WHERE code = ?').run(JSON.stringify(claimed), code);
        const rw = JSON.parse(p.reward_json || '{}');
        const pend = JSON.parse(row.pending_rewards_json || '[]');
        pend.push({ reason: `🎁 Промокод ${code}`, ...rw });
        db.prepare('UPDATE players SET pending_rewards_json = ? WHERE user_id = ?').run(JSON.stringify(pend), row.user_id);
        await tgApi('sendMessage', { chat_id: chatId, text: `✅ Промокод ${code} активирован! Зайдите в игру, чтобы забрать награду.` });
      } catch {}
      return;
    }

    const isAdminSender = isAdminTgId(from.id);

    if (cmd === '/stats' && isAdminSender) {
      await handleAdminStats(chatId);
      return;
    }

    if (cmd === '/broadcast' && isAdminSender) {
      const bodyText = (msg.caption || msg.text || '').replace(/^\/broadcast(@\S+)?\s*/i, '').trim();
      const photoFileId = Array.isArray(msg.photo) && msg.photo.length > 0 ? msg.photo[msg.photo.length - 1].file_id : '';
      if (!bodyText && !photoFileId) {
        await tgApi('sendMessage', { chat_id: chatId, text: 'Отправьте /broadcast <текст> (можно прикрепить фото с подписью /broadcast ...).' });
        return;
      }
      pendingBroadcast = { text: bodyText, photoFileId };
      const previewKb = {
        inline_keyboard: [[
          { text: '✅ Отправить всем', callback_data: 'broadcast:confirm' },
          { text: '❌ Отмена', callback_data: 'broadcast:cancel' }
        ]]
      };
      if (photoFileId) {
        await tgApi('sendPhoto', { chat_id: chatId, photo: photoFileId, caption: `📣 Предпросмотр рассылки:\n\n${bodyText.slice(0, 950)}`, reply_markup: previewKb });
      } else {
        await tgApi('sendMessage', { chat_id: chatId, text: `📣 Предпросмотр рассылки:\n\n${bodyText}`, reply_markup: previewKb });
      }
      return;
    }

    if (cmd === '/promo_create' && isAdminSender) {
      const parts = text.split(/\s+/);
      const code = (parts[1] || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const limit = Math.max(1, Number(parts[2] || 100));
      const rawJson = parts.slice(3).join(' ') || '{"gold":150,"coal":60}';
      try {
        const parsed = JSON.parse(rawJson);
        db.prepare("INSERT OR REPLACE INTO promo_codes (code, max_uses, used_count, reward_json, claimed_by_json, created_at) VALUES (?, ?, 0, ?, '[]', ?)")
          .run(code, limit, JSON.stringify(parsed), Date.now());
        await tgApi('sendMessage', { chat_id: chatId, text: `✅ Промокод ${code} создан (лимит: ${limit})\nСсылка: https://t.me/${cleanBotUser}?start=gift_${code}` });
      } catch {
        await tgApi('sendMessage', { chat_id: chatId, text: 'Формат: /promo_create CODE 100 {"gold":200,"coal":80}' });
      }
      return;
    }

    if (cmd === '/user' && isAdminSender) {
      const targetRaw = (text.split(/\s+/)[1] || '').trim();
      const targetUid = targetRaw.startsWith('tg_') ? targetRaw : `tg_${targetRaw}`;
      const pRow = db.prepare('SELECT * FROM players WHERE user_id = ? OR telegram_id = ?').get(targetUid, targetRaw);
      if (!pRow) { await tgApi('sendMessage', { chat_id: chatId, text: `❌ Игрок ${targetRaw} не найден.` }); return; }
      const st = db.prepare("SELECT COUNT(*) AS c, COALESCE(SUM(amount_xtr), 0) AS s FROM stars_payments WHERE user_id = ? AND status = 'paid'").get(pRow.user_id);
      const card = [
        `👤 Карточка игрока: ${pRow.name} (${pRow.public_id || '#10000'})`,
        `• ID: ${pRow.user_id}`,
        `• Уровень: ${pRow.level} · Печь: Lv.${pRow.furnace_lv}`,
        `• Донаты: ${st.c} шт. (${st.s} ★)`,
        `• Бан: ${Number(pRow.is_banned || 0) === 1 ? '🚫 ДА' : '✅ НЕТ'}`,
        `• Последний вход: ${pRow.last_seen ? new Date(pRow.last_seen).toISOString().slice(0, 16) : '—'}`
      ].join('\n');
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: card,
        reply_markup: {
          inline_keyboard: [
            [{ text: '🎁 Выдать компенсацию', callback_data: `adm_user:comp:${pRow.user_id}` }],
            [
              { text: Number(pRow.is_banned || 0) === 1 ? '✅ Разблокировать' : '🚫 Заблокировать', callback_data: `adm_user:ban:${pRow.user_id}` },
              { text: '🗑️ Сбросить прогресс', callback_data: `adm_user:reset:${pRow.user_id}` }
            ]
          ]
        }
      });
      return;
    }

    if (cmd === '/refund' && isAdminSender) {
      const [, tgIdArg, chargeId] = text.split(/\s+/);
      if (!tgIdArg || !chargeId) {
        await tgApi('sendMessage', { chat_id: chatId, text: 'Формат: /refund <TG_ID> <TELEGRAM_PAYMENT_CHARGE_ID>' });
        return;
      }
      const ok = await tgApi('refundStarPayment', { user_id: Number(tgIdArg), telegram_payment_charge_id: chargeId });
      if (ok) {
        revokeStarsPurchase(chargeId);
        await tgApi('sendMessage', { chat_id: chatId, text: `✅ Возврат Stars выполнен для ${tgIdArg} (чек ${chargeId}).` });
      } else {
        await tgApi('sendMessage', { chat_id: chatId, text: `❌ Ошибка возврата Stars (проверьте TG_ID и charge_id).` });
      }
      return;
    }
  }

  async function registerCommands() {
    if (!enabled) return;
    const localizedCmds = {
      '': [
        { command: 'start', description: 'Start & Play Chronicles of the Valley' },
        { command: 'rules', description: 'Game rules & survival guide' },
        { command: 'invite', description: 'Invite ally & get referral bonus' },
        { command: 'top', description: 'Top-10 Players & Top-5 Clans' },
        { command: 'language', description: 'Choose language (9 languages)' },
        { command: 'help', description: 'Help & Contact Administration' },
        { command: 'paysupport', description: 'Telegram Stars (XTR) payment support' }
      ],
      ru: [
        { command: 'start', description: 'Запустить игру «Хроники Долины»' },
        { command: 'rules', description: 'Правила игры и гайд по выживанию' },
        { command: 'invite', description: 'Пригласить друга и получить бонус' },
        { command: 'top', description: 'Топ-10 игроков и Топ-5 кланов' },
        { command: 'language', description: 'Выбрать язык (9 языков)' },
        { command: 'help', description: 'Помощь и связь с администрацией' },
        { command: 'paysupport', description: 'Поддержка покупок Telegram Stars' }
      ],
      uk: [
        { command: 'start', description: 'Запустити гру «Хроніки Долини»' },
        { command: 'rules', description: 'Правила гри та гід виживання' },
        { command: 'invite', description: 'Запросити друга й отримати бонус' },
        { command: 'top', description: 'Топ-10 гравців та Топ-5 кланів' },
        { command: 'language', description: 'Обрати мову (9 мов)' },
        { command: 'help', description: 'Допомога та зв’язок з адміністрацією' },
        { command: 'paysupport', description: 'Підтримка оплат Telegram Stars' }
      ]
    };
    const langsToRegister = ['', ...SUPPORTED_LANGS];
    for (const lc of langsToRegister) {
      const prof = BOT_PROFILE_9[lc] || BOT_PROFILE_9[''];
      const cmds = localizedCmds[lc] || localizedCmds[''];
      const langParam = lc ? { language_code: lc } : {};
      await tgApi('setMyName', { name: prof.name.slice(0, 64), ...langParam });
      await tgApi('setMyShortDescription', { short_description: prof.shortDesc.slice(0, 120), ...langParam });
      await tgApi('setMyDescription', { description: prof.desc.slice(0, 512), ...langParam });
      await tgApi('setMyCommands', { commands: cmds, ...langParam });
    }
  }

  async function pollLoop() {
    if (!enabled || pollingActive) return;
    pollingActive = true;
    while (pollingActive) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ offset: pollingOffset, timeout: 25 })
        });
        const data = await res.json().catch(() => null);
        if (data && data.ok && Array.isArray(data.result)) {
          for (const upd of data.result) {
            pollingOffset = Math.max(pollingOffset, upd.update_id + 1);
            await handleUpdate(upd);
          }
        }
      } catch {
        await new Promise(r => setTimeout(r, 3000));
      }
    }
  }

  function start() {
    if (!enabled) {
      console.log('[Telegram Bot] BOT_TOKEN not set — running in Dev Sandbox mode.');
      return;
    }
    registerCommands().catch(() => {});
    if (process.env.TELEGRAM_USE_WEBHOOK !== '1') {
      pollLoop().catch(() => {});
      console.log('[Telegram Bot] Long-polling active & commands registered.');
    } else {
      console.log('[Telegram Bot] Webhook mode active & commands registered.');
    }
  }

  function stop() {
    pollingActive = false;
  }

  return {
    enabled,
    botUsername: cleanBotUser,
    start,
    stop,
    handleUpdate,
    sendPushNotification,
    notifyAdmin,
    runBroadcastQueue,
    createStarsInvoiceLink
  };
}

module.exports = { createTelegramBot };
