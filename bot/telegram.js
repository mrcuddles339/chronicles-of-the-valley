// =========================================================================
// BOT/TELEGRAM.JS — ПОЛНОЦЕННЫЙ TELEGRAM-БОТ «ХРОНИКИ ДОЛИНЫ»
// setMyCommands + 9 языков + /start /rules /invite /top /language /help /paysupport /stats
// + Support Relay (чат с админом) + Telegram Stars (XTR) + Умные пуш-уведомления
// =========================================================================

'use strict';

const { SUPPORTED_LANGS, LANG_META, getStarsItem, normalizeLang, bt } = require('./bot_i18n');

function createTelegramBot({
  db,
  io,
  botToken,
  botUsername,
  webappUrl,
  channelUrl,
  adminId,
  getOnlineCount,
  validateStarsPurchase,
  fulfillStarsPurchase,
  revokeStarsPurchase
}) {
  const token = (botToken || '').trim();
  const enabled = Boolean(token);
  const adminChatId = (adminId || '').trim();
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
  async function handleAdminStats(chatId) {
    const now = Date.now();
    const dayAgo = now - 24 * 3600 * 1000;
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();

    const ccu = typeof getOnlineCount === 'function' ? getOnlineCount() : 0;
    const dau = db.prepare("SELECT COUNT(*) AS c FROM players WHERE user_id NOT LIKE 'npc_%' AND last_seen >= ?").get(dayAgo).c;
    const newToday = db.prepare("SELECT COUNT(*) AS c FROM players WHERE user_id NOT LIKE 'npc_%' AND created_at >= ?").get(todayMs).c;
    const totalPlayers = db.prepare("SELECT COUNT(*) AS c FROM players WHERE user_id NOT LIKE 'npc_%'").get().c;
    const starsToday = db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount_xtr), 0) AS total FROM stars_payments WHERE status = 'paid' AND created_at >= ?").get(todayMs);
    const starsAll = db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount_xtr), 0) AS total FROM stars_payments WHERE status = 'paid'").get();
    const openTickets = db.prepare("SELECT COUNT(*) AS c FROM support_tickets WHERE status = 'open'").get().c;

    const msg = [
      '📊 Статистика «Хроники Долины»',
      '',
      `🟢 Онлайн сейчас (CCU): ${ccu}`,
      `👥 Уникальных за 24ч (DAU): ${dau}`,
      `🆕 Новых игроков сегодня: ${newToday}`,
      `🌍 Всего игроков: ${totalPlayers}`,
      '',
      `⭐ Покупки Stars сегодня: ${starsToday.cnt} шт. (${starsToday.total} ★)`,
      `💎 Покупки Stars за всё время: ${starsAll.cnt} шт. (${starsAll.total} ★)`,
      `🎫 Открытых тикетов поддержки: ${openTickets}`
    ].join('\n');

    await tgApi('sendMessage', { chat_id: chatId, text: msg });
  }

  async function handleTopCommand(chatId, lang) {
    const topPlayers = db.prepare(`
      SELECT name, furnace_lv, war_stars, xp
      FROM players
      WHERE user_id NOT LIKE 'npc_%'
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
    if (adminChatId && String(from.id) === adminChatId && msg.reply_to_message) {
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

    if (cmd === '/stats') {
      if (adminChatId && String(from.id) === adminChatId) {
        await handleAdminStats(chatId);
      }
      return;
    }
  }

  async function registerCommands() {
    if (!enabled) return;
    await tgApi('setMyCommands', {
      commands: [
        { command: 'start', description: 'Start & Play Valley Chronicles' },
        { command: 'rules', description: 'Game rules & survival guide' },
        { command: 'invite', description: 'Invite ally & get referral bonus' },
        { command: 'top', description: 'Top-10 Players & Top-5 Clans' },
        { command: 'language', description: 'Choose language (9 languages)' },
        { command: 'help', description: 'Help & Contact Administration' },
        { command: 'paysupport', description: 'Telegram Stars (XTR) payment support' }
      ]
    });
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
    createStarsInvoiceLink
  };
}

module.exports = { createTelegramBot };
