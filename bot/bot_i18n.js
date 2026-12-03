// =========================================================================
// BOT/BOT_I18N.JS — 9-ЯЗЫЧНЫЙ СЛОВАРЬ TELEGRAM-БОТА, УВЕДОМЛЕНИЙ И КАТАЛОГА STARS
// Языки: ru, uk, en, es, pt, hi, id, fa (RTL), ar (RTL)
// =========================================================================

'use strict';

const SUPPORTED_LANGS = ['ru', 'uk', 'en', 'es', 'pt', 'hi', 'id', 'fa', 'ar'];

const LANG_META = {
  ru: { name: 'Русский', badge: 'RU', rtl: false },
  uk: { name: 'Українська', badge: 'UA', rtl: false },
  en: { name: 'English', badge: 'EN', rtl: false },
  es: { name: 'Español', badge: 'ES', rtl: false },
  pt: { name: 'Português (BR)', badge: 'PT', rtl: false },
  hi: { name: 'हिन्दी', badge: 'HI', rtl: false },
  id: { name: 'Bahasa Indonesia', badge: 'ID', rtl: false },
  fa: { name: 'فارسی', badge: 'FA', rtl: true },
  ar: { name: 'العربية', badge: 'AR', rtl: true }
};

function normalizeLang(raw) {
  if (!raw) return 'en';
  const s = String(raw).toLowerCase().trim().replace('_', '-');
  if (s === 'ua' || s.startsWith('uk')) return 'uk';
  if (s.startsWith('ru') || s.startsWith('be')) return 'ru';
  if (s.startsWith('es')) return 'es';
  if (s.startsWith('pt')) return 'pt';
  if (s.startsWith('hi')) return 'hi';
  if (s.startsWith('id') || s.startsWith('in')) return 'id';
  if (s.startsWith('fa') || s.startsWith('per')) return 'fa';
  if (s.startsWith('ar')) return 'ar';
  if (s.startsWith('en')) return 'en';
  return 'en';
}

// =========================================================================
// КАТАЛОГ TELEGRAM STARS (XTR) — 7 ПРЕДМЕТОВ С ЛОКАЛИЗАЦИЕЙ НА 9 ЯЗЫКОВ
// =========================================================================
const STARS_CATALOG = [
  {
    id: 'return_stone',
    stars: 35,
    oneTime: true,
    icon: 'return_stone',
    names: {
      ru: 'Камень Возвращения',
      uk: 'Камінь Повернення',
      en: 'Return Stone',
      es: 'Piedra de Retorno',
      pt: 'Pedra de Retorno',
      hi: 'वापसी का पत्थर',
      id: 'Batu Kembali',
      fa: 'سنگ بازگشت',
      ar: 'حجر العودة'
    },
    descs: {
      ru: 'Мгновенная телепортация на базу с любой точки карты или этажа Шахты (значок в верхней панели).',
      uk: 'Миттєва телепортація на базу з будь-якої точки карти чи поверху Шахти (іконка у верхній панелі).',
      en: 'Instant teleport back to base from anywhere on the map or inside any Mine floor (quick button in top HUD).',
      es: 'Teletransporte instantáneo a la base desde cualquier lugar del mapa o piso de la Mina.',
      pt: 'Teletransporte instantâneo para a base de qualquer ponto do mapa ou andar da Mina.',
      hi: 'नक्शे या खदान के किसी भी तल से तुरंत बेस पर टेलीपोर्ट (शीर्ष पैनल में आइकन)।',
      id: 'Teleportasi instan ke markas dari mana saja di peta atau lantai Tambang.',
      fa: 'انتقال فوری به پایگاه از هر نقطه نقشه یا هر طبقه معدن (آیکون در نوار بالا).',
      ar: 'انتقال فوري إلى القاعدة من أي مكان في الخريطة أو طابق في المنجم (أيقونة في الشريط العلوي).'
    }
  },
  {
    id: 'fuel_boost_pack',
    stars: 35,
    repeatable: true,
    dailyCap: 3,
    icon: 'coal_ore',
    names: {
      ru: 'Ускорение Печи и Топливо',
      uk: 'Прискорення Печі та Паливо',
      en: 'Furnace Fuel & Speed Pack',
      es: 'Paquete de Combustible y Velocidad',
      pt: 'Pacote de Combustível e Velocidade',
      hi: 'भट्टी ईंधन और स्पीड पैक',
      id: 'Paket Bahan Bakar & Percepatan',
      fa: 'بسته سوخت کوره و شتاب‌دهنده',
      ar: 'حزمة وقود الفرن والمسرّعات'
    },
    descs: {
      ru: '+6 ч топлива в Печь (+180 угля) + 4 ускорителя по 15 мин + 2 по 1 ч (до 3 раз в сутки).',
      uk: '+6 год палива в Піч (+180 вугілля) + 4 прискорювачі по 15 хв + 2 по 1 год (до 3 разів на добу).',
      en: '+6h Furnace fuel (+180 Coal) + 4× 15m & 2× 1h speedups (max 3/day UTC).',
      es: '+6 h de combustible (+180 Carbón) + 4× 15 min y 2× 1 h aceleradores (máx. 3/día).',
      pt: '+6 h de combustível (+180 Carvão) + 4× 15 min e 2× 1 h aceleradores (máx. 3/dia).',
      hi: '+6 घंटे भट्टी ईंधन (+180 कोयला) + 4× 15मि और 2× 1घं स्पीडअप (अधिकतम 3/दिन)।',
      id: '+6 jam bahan bakar (+180 Batu Bara) + 4× 15m & 2× 1j percepatan (maks 3/hari).',
      fa: '+۶ ساعت سوخت کوره (+۱۸۰ زغال) + ۴×۱۵دقیقه و ۲×۱ساعت شتاب‌دهنده (حداکثر ۳ بار در روز).',
      ar: '+6 ساعات وقود (+180 فحم) + 4× 15د و2× 1س مسرّعات (بحد أقصى 3 يومياً).'
    }
  },
  {
    id: 'starter_survivor_pack',
    stars: 45,
    oneTime: true,
    icon: 'explorers_kit_inventory',
    names: {
      ru: 'Набор Выжившего (Старт)',
      uk: 'Набір Вижилого (Старт)',
      en: 'Starter Survivor Pack',
      es: 'Paquete de Superviviente Inicial',
      pt: 'Pacote Inicial de Sobrevivente',
      hi: 'स्टार्टर सर्वाइवर पैक',
      id: 'Paket Awal Penyintas',
      fa: 'بسته شروع بازمانده',
      ar: 'حزمة البداية للناجي'
    },
    descs: {
      ru: '2-я очередь стройки на 72 ч, пакет ресурсов, 5 ускорителей по 15 мин, золотой скин Печи.',
      uk: '2-га черга будівництва на 72 год, пакет ресурсів, 5 прискорювачів по 15 хв, золотий скін Печі.',
      en: '2nd build queue for 72h, resource bundle, 5× 15m speedups, golden Furnace skin.',
      es: '2.ª cola de construcción por 72 h, paquete de recursos, 5 aceleradores de 15 min y aspecto dorado del Horno.',
      pt: '2ª fila de construção por 72 h, pacote de recursos, 5 aceleradores de 15 min e visual dourado da Fornalha.',
      hi: '72 घंटे के लिए दूसरी निर्माण कतार, संसाधन पैक, 5× 15 मिनट स्पीडअप और सुनहरी भट्टी स्किन।',
      id: 'Antrean bangun ke-2 selama 72 jam, paket sumber daya, 5× percepatan 15 mnt, skin Tungku emas.',
      fa: 'صف ساخت دوم برای ۷۲ ساعت، بسته منابع، ۵ شتاب‌دهنده ۱۵ دقیقه‌ای و پوسته طلایی کوره.',
      ar: 'صف بناء ثانٍ لمدة 72 ساعة، حزمة موارد، 5 مسرّعات 15 دقيقة، ومظهر ذهبي للفرن.'
    }
  },
  {
    id: 'valley_shield_24h',
    stars: 50,
    repeatable: true,
    icon: 'iron_armor_inventory',
    names: {
      ru: 'Щит Долины (24 часа)',
      uk: 'Щит Долини (24 години)',
      en: 'Valley Peace Shield (24h)',
      es: 'Escudo del Valle (24 h)',
      pt: 'Escudo do Vale (24 h)',
      hi: 'वैली शांति शील्ड (24 घंटे)',
      id: 'Perisai Perdamaian Lembah (24 Jam)',
      fa: 'سپر صلح دره (۲۴ ساعت)',
      ar: 'درع سلام الوادي (24 ساعة)'
    },
    descs: {
      ru: 'Активирует Щит мира на 24 ч + автопополнение Печи на 12 ч.',
      uk: 'Активує Щит миру на 24 год + автопоповнення Печі на 12 год.',
      en: 'Activates a 24h Peace Shield + 12h Furnace auto-refuel.',
      es: 'Activa Escudo de paz por 24 h + recarga automática del Horno por 12 h.',
      pt: 'Ativa Escudo de paz por 24 h + reabastecimento automático da Fornalha por 12 h.',
      hi: '24 घंटे की शांति शील्ड + 12 घंटे भट्टी ऑटो-ईंधन सक्रिय करता है।',
      id: 'Mengaktifkan Perisai Damai 24 jam + isi ulang Tungku otomatis 12 jam.',
      fa: 'سپر صلح ۲۴ ساعته + سوخت‌رسانی خودکار کوره به مدت ۱۲ ساعت.',
      ar: 'يفعّل درع السلام لمدة 24 ساعة + تزويد تلقائي للفرن لمدة 12 ساعة.'
    }
  },
  {
    id: 'clan_supply_chest',
    stars: 75,
    repeatable: true,
    requiresClan: true,
    icon: 'rare_chest',
    names: {
      ru: 'Клановый Сундук Снабжения',
      uk: 'Кланова Скриня Постачання',
      en: 'Clan Supply Chest',
      es: 'Cofre de Suministros del Clan',
      pt: 'Baú de Suprimentos do Clã',
      hi: 'क्लैन सप्लाई चेस्ट',
      id: 'Peti Suplai Klan',
      fa: 'صندوق تدارکات قبیله',
      ar: 'صندوق إمدادات القبيلة'
    },
    descs: {
      ru: 'Ресурсы покупателю + рассылка кнопки «Забрать подарок» в чат клана всем соклановцам!',
      uk: 'Ресурси покупцю + розсилка кнопки «Забрати подарунок» у чат клану всім сокланівцям!',
      en: 'Resources for buyer + broadcasts a "Claim Gift" button in Clan Chat for all clanmates!',
      es: 'Recursos para el comprador + envía un botón «Reclamar regalo» al chat del clan.',
      pt: 'Recursos para o comprador + envia um botão «Resgatar presente» no chat do clã.',
      hi: 'खरीदार के लिए संसाधन + सभी क्लैन सदस्यों के लिए चैट में "उपहार लें" बटन!',
      id: 'Sumber daya untuk pembeli + kirim tombol "Ambil Hadiah" di obrolan klan untuk semua anggota!',
      fa: 'منابع برای خریدار + ارسال دکمه «دریافت هدیه» در چت قبیله برای همه هم‌قبیله‌ای‌ها!',
      ar: 'موارد للمشتري + إرسال زر «استلام الهدية» في دردشة القبيلة لجميع الأعضاء!'
    }
  },
  {
    id: 'armored_commander_pack',
    stars: 120,
    cooldownDays: 30,
    minFurnaceLv: 3,
    icon: 'unit_armored_car',
    names: {
      ru: 'Набор Командира Бронетехники',
      uk: 'Набір Командира Бронетехніки',
      en: 'Armored Commander Pack',
      es: 'Paquete Comandante Blindado',
      pt: 'Pacote Comandante Blindado',
      hi: 'आर्मर्ड कमांडर पैक',
      id: 'Paket Komandan Lapis Baja',
      fa: 'بسته فرمانده زرهی',
      ar: 'حزمة القائد المدرّع'
    },
    descs: {
      ru: '1 Бронемашина + чертежи брони + запас деталей (с Печи ур. 3+, раз в 30 дней).',
      uk: '1 Бронемашина + креслення броні + запас деталей (з Печі р. 3+, раз на 30 днів).',
      en: '1 Armored Car + Armor Blueprints + Parts reserve (Furnace Lv.3+, 1×/30d).',
      es: '1 Vehículo blindado + planos de blindaje + reserva de piezas (Horno Nv.3+, 1 vez/30 d).',
      pt: '1 Veículo blindado + projetos de blindagem + peças (Fornalha Nv.3+, 1×/30 d).',
      hi: '1 बख्तरबंद वाहन + आर्मर ब्लूप्रिंट + पार्ट्स (भट्टी स्तर 3+, 30 दिन में 1 बार)।',
      id: '1 Mobil Lapis Baja + cetak biru zirah + suku cadang (Tungku Lv.3+, 1×/30 hari).',
      fa: '۱ خودرو زرهی + نقشه زره + ذخیره قطعات (کوره سطح ۳+، هر ۳۰ روز یک‌بار).',
      ar: 'مركبة مدرّعة واحدة + مخططات دروع + مخزون قطع (فرن مستوى 3+، مرة كل 30 يوماً).'
    }
  },
  {
    id: 'valley_season_pass',
    stars: 195,
    durationDays: 30,
    icon: 'rulers_treasury',
    names: {
      ru: 'Пропуск Долины (Премиум · 30 дн.)',
      uk: 'Перепустка Долини (Преміум · 30 дн.)',
      en: 'Valley Season Pass (Premium · 30d)',
      es: 'Pase del Valle (Premium · 30 d)',
      pt: 'Passe do Vale (Premium · 30 d)',
      hi: 'वैली सीज़न पास (प्रीमियम · 30 दिन)',
      id: 'Valley Season Pass (Premium · 30 Hari)',
      fa: 'گذرنامه فصل دره (ویژه · ۳۰ روز)',
      ar: 'تذكرة موسم الوادي (بريميوم · 30 يوماً)'
    },
    descs: {
      ru: 'Открывает премиум-ветку всех наград «Пропуска Долины» (включая уже пройденные уровни).',
      uk: 'Відкриває преміум-гілку всіх нагород «Перепустки Долини» (включно з пройденими рівнями).',
      en: 'Unlocks the Premium reward track of Valley Season Pass (including already reached levels).',
      es: 'Desbloquea la rama Premium de recompensas del Pase del Valle (incluidos niveles ya alcanzados).',
      pt: 'Desbloqueia a trilha Premium do Passe do Vale (incluindo níveis já alcançados).',
      hi: 'वैली सीज़न पास के सभी प्रीमियम इनाम अनलॉक करता है (पहले से प्राप्त स्तरों सहित)।',
      id: 'Membuka jalur hadiah Premium Valley Season Pass (termasuk level yang sudah dicapai).',
      fa: 'مسیر جوایز ویژه گذرنامه دره را باز می‌کند (شامل سطوحی که قبلاً رسیده‌اید).',
      ar: 'يفتح مسار المكافآت المميزة لتذكرة موسم الوادي (بما في ذلك المستويات المكتملة).'
    }
  },
  {
    id: 'vip_keeper_30d',
    stars: 295,
    durationDays: 30,
    icon: 'ancient_altar',
    names: {
      ru: 'Хранитель Долины VIP (30 дн.)',
      uk: 'Хранитель Долини VIP (30 дн.)',
      en: 'Valley Keeper VIP (30d)',
      es: 'Guardián del Valle VIP (30 d)',
      pt: 'Guardião do Vale VIP (30 d)',
      hi: 'वैली कीपर VIP (30 दिन)',
      id: 'Penjaga Lembah VIP (30 Hari)',
      fa: 'نگهبان دره VIP (۳۰ روز)',
      ar: 'حارس الوادي VIP (30 يوماً)'
    },
    descs: {
      ru: '2-я очередь стройки, +4 ч к офлайн-добыче, автосбор Шахты, золотой VIP-значок в чате и рейтинге.',
      uk: '2-га черга будівництва, +4 год до офлайн-видобутку, автозбір Шахти, золотий VIP-значок у чаті й рейтингу.',
      en: '2nd build queue, +4h offline cap, Mine auto-collect, gold VIP badge in Clan Chat & Leaderboards.',
      es: '2.ª cola de construcción, +4 h de producción offline, recolección automática de Mina e insignia VIP dorada.',
      pt: '2ª fila de construção, +4 h de coleta offline, coleta automática da Mina e selo VIP dourado.',
      hi: 'दूसरी निर्माण कतार, +4 घंटे ऑफलाइन सीमा, खदान ऑटो-कलेक्ट और चैट में गोल्ड VIP बैज।',
      id: 'Antrean bangun ke-2, +4 jam batas offline, auto-ambil Tambang, lencana VIP emas di obrolan & peringkat.',
      fa: 'صف ساخت دوم، +۴ ساعت ظرفیت آفلاین، جمع‌آوری خودکار معدن و نشان طلایی VIP در چت و رتبه‌بندی.',
      ar: 'صف بناء ثانٍ، +4 ساعات للحد غير المتصل، جمع تلقائي للمنجم، وشارة VIP ذهبية في الدردشة والتصنيف.'
    }
  },
  {
    id: 'coin_pouch_250',
    stars: 25,
    repeatable: true,
    valleyCoins: 250,
    icon: 'item_coin_pouch',
    names: {
      ru: 'Мешочек Монет Долины (250)', uk: 'Мішечок Монет Долини (250)', en: 'Valley Coins Pouch (250)',
      es: 'Bolsa de Monedas del Valle (250)', pt: 'Bolsa de Moedas do Vale (250)', hi: 'वैली कॉइन्स पाउच (250)',
      id: 'Kantong Koin Lembah (250)', fa: 'کیسه سکه دره (250)', ar: 'كيس عملات الوادي (250)'
    },
    descs: {
      ru: 'Мгновенно начисляет +250 Монет Долины (односторонний обмен без вывода).',
      uk: 'Миттєво нараховує +250 Монет Долини (односторонній обмін).',
      en: 'Instantly grants +250 Valley Coins (one-way purchase only).',
      es: 'Otorga +250 Monedas del Valle al instante (compra unidireccional).',
      pt: 'Concede +250 Moedas do Vale na hora (troca unilateral).',
      hi: 'तुरंत +250 वैली कॉइन्स प्राप्त करें (एकतरफा खरीद)।',
      id: 'Langsung memberikan +250 Koin Lembah (pembelian satu arah).',
      fa: 'فوراً +۲۵۰ سکه دره اضافه می‌کند (تبدیل یک‌طرفه).',
      ar: 'يمنح فوراً +250 عملة وادي (شراء أحادي الاتجاه).'
    }
  },
  {
    id: 'coin_pouch_750',
    stars: 65,
    repeatable: true,
    valleyCoins: 750,
    icon: 'item_coin_pouch',
    names: {
      ru: 'Мешочек Монет Долины (750)', uk: 'Мішечок Монет Долини (750)', en: 'Valley Coins Pouch (750)',
      es: 'Bolsa de Monedas del Valle (750)', pt: 'Bolsa de Moedas do Vale (750)', hi: 'वैली कॉइन्स पाउच (750)',
      id: 'Kantong Koin Lembah (750)', fa: 'کیسه سکه دره (750)', ar: 'كيس عملات الوادي (750)'
    },
    descs: {
      ru: 'Мгновенно начисляет +750 Монет Долины (выгодный пакет, односторонний обмен).',
      uk: 'Миттєво нараховує +750 Монет Долини (вигідний пакет).',
      en: 'Instantly grants +750 Valley Coins (value bundle, one-way).',
      es: 'Otorga +750 Monedas del Valle al instante (paquete ahorro).',
      pt: 'Concede +750 Moedas do Vale na hora (pacote econômico).',
      hi: 'तुरंत +750 वैली कॉइन्स प्राप्त करें।',
      id: 'Langsung memberikan +750 Koin Lembah (paket hemat).',
      fa: 'فوراً +۷۵۰ سکه دره اضافه می‌کند.',
      ar: 'يمنح فوراً +750 عملة وادي.'
    }
  },
  {
    id: 'coin_pouch_2000',
    stars: 150,
    repeatable: true,
    valleyCoins: 2000,
    icon: 'item_coin_pouch',
    names: {
      ru: 'Сундук Монет Долины (2 000)', uk: 'Скриня Монет Долини (2 000)', en: 'Valley Coins Chest (2,000)',
      es: 'Cofre de Monedas del Valle (2,000)', pt: 'Baú de Moedas do Vale (2.000)', hi: 'वैली कॉइन्स संदूक (2,000)',
      id: 'Peti Koin Lembah (2.000)', fa: 'صندوق سکه دره (2,000)', ar: 'صندوق عملات الوادي (2,000)'
    },
    descs: {
      ru: 'Мгновенно начисляет +2 000 Монет Долины для «Ларца коллекционера» и «Рынка Долины».',
      uk: 'Миттєво нараховує +2 000 Монет Долини для «Скриньки колекціонера» та Ринку.',
      en: 'Instantly grants +2,000 Valley Coins for Collector’s Chest & Valley Market.',
      es: 'Otorga +2,000 Monedas del Valle al instante.',
      pt: 'Concede +2.000 Moedas do Vale na hora.',
      hi: 'तुरंत +2,000 वैली कॉइन्स प्राप्त करें।',
      id: 'Langsung memberikan +2.000 Koin Lembah.',
      fa: 'فوراً +۲٬۰۰۰ سکه دره اضافه می‌کند.',
      ar: 'يمنح فوراً +2,000 عملة وادي.'
    }
  },
  {
    id: 'market_paid_slot',
    stars: 15,
    repeatable: true,
    isPaidMarketSlot: true,
    icon: 'base_shop_lv3',
    names: {
      ru: 'Дополнительный слот витрины Рынка', uk: 'Додатковий слот вітрини Ринку', en: 'Extra Market Stall Slot',
      es: 'Espacio extra del Mercado', pt: 'Espaço extra do Mercado', hi: 'अतिरिक्त बाज़ार स्टॉल स्लॉट',
      id: 'Slot Tambahan Kios Pasar', fa: 'جایگاه اضافی غرفه بازار', ar: 'خانة إضافية لمنصة السوق'
    },
    descs: {
      ru: 'Навсегда открывает +1 торговый слот на вашей витрине «Рынка Долины» (макс. 10 платных).',
      uk: 'Назавжди відкриває +1 торговий слот на вітрині «Ринку Долини» (макс. 10 платних).',
      en: 'Permanently unlocks +1 Valley Market stall slot (max 10 paid slots).',
      es: 'Desbloquea permanentemente +1 espacio en tu puesto del Mercado (máx. 10).',
      pt: 'Desbloqueia permanentemente +1 espaço na barraca do Mercado (máx. 10).',
      hi: 'बाज़ार स्टॉल में स्थायी रूप से +1 स्लॉट खोलता है (अधिकतम 10)।',
      id: 'Membuka +1 slot kios Pasar Lembah secara permanen (maks 10).',
      fa: 'به‌طور دائمی +۱ جایگاه غرفه در بازار دره باز می‌کند (حداکثر ۱۰).',
      ar: 'يفتح +1 خانة إضافية في منصة سوق الوادي للأبد (الحد الأقصى 10).'
    }
  }
];

function getStarsItem(id) {
  return STARS_CATALOG.find(i => i.id === id) || null;
}

// =========================================================================
// ТЕКСТЫ КОМАНД БОТА, УВЕДОМЛЕНИЙ И ПОДДЕРЖКИ НА ВСЕХ 9 ЯЗЫКАХ
// =========================================================================
const BOT_TEXTS = {
  ru: {
    btn_play: '🎮 Играть',
    btn_channel: '📢 Официальный канал',
    btn_share: '📤 Поделиться с другом',
    btn_write_admin: '✉️ Написать администратору',
    btn_pay_admin: '💳 Связаться по оплате',
    btn_cancel: '❌ Отмена',
    cmd_start: '🏰 Добро пожаловать в «Хроники Долины»!\n\nВыживайте, поддерживайте Центральную Печь, добывайте ресурсы в Шахте, собирайте бронетехнику, вступайте в кланы и сражайтесь с Мировым Боссом!\n\nНажмите «🎮 Играть», чтобы начать.',
    cmd_rules: '📜 Правила «Хроник Долины»:\n\n1️⃣ Печь и выживание: следите за углём — если Печь замёрзнет, добыча упадёт.\n2️⃣ Шахта и ресурсы: добывайте руду, сталь и чертежи на 3 этажах Шахты.\n3️⃣ Оборона и Щит мира: ставьте ловушки и гарнизон; после PvP-рейда включается Щит мира.\n4️⃣ Кланы и Мировой Босс: помогайте соклановцам (-10% таймера) и бейте Левиафана вместе.\n5️⃣ Честная игра: запрещены читы, взлом клиента и мультиаккаунты для накрутки.',
    cmd_invite: '🤝 Пригласите союзника в «Хроники Долины»!\n\nВаша личная ссылка:\n{link}\n\n🎁 Награда обоим: +120 Угля, +5 Ускорителей и +100 Золота, как только приглашённый друг улучшит Печь до 2-го уровня!\nПриглашено друзей: {count}',
    cmd_top_head: '🏆 Актуальный рейтинг Долины\n\n👑 Топ-10 Игроков:\n{players}\n\n🚩 Топ-5 Кланов:\n{clans}',
    cmd_top_empty: 'Пока нет данных',
    cmd_lang: '🌐 Выберите язык меню и уведомлений бота:',
    cmd_lang_saved: '✅ Язык установлен: {lang}',
    cmd_help: '❓ Помощь по «Хроникам Долины»:\n\n• Не хватает угля? Зайдите в Шахту или улучшите Шахту Базы.\n• Долгая стройка? Вступите в клан и запросите помощь (-10% к таймеру).\n• Уведомления можно включить/выключить в ⚙️ Меню игры.\n\nЕсли нужна помощь администрации, нажмите кнопку ниже:',
    cmd_paysupport: '⭐ Поддержка платежей Telegram Stars (XTR):\n\n• Все покупки начисляются автоматически сразу после оплаты и сохраняются в базе данных.\n• Если покупка не отобразилась, перезапустите Mini App.\n• При сбое списания или вопросах по возврату нажмите кнопку ниже и опишите проблему (можно приложить скриншот):',
    support_prompt: '📝 Напишите ваше сообщение или отправьте скриншот. Администратор получит его и ответит прямо сюда в бот.',
    support_sent: '✅ Ваше обращение (#{id}) отправлено администрации! Ожидайте ответа в этом чате.',
    support_cancelled: 'Отменено.',
    admin_reply_header: '🛡️ Ответ администрации:\n\n{text}',
    push_build_done: '🏗️ Строительство завершено! «{bld}» достиг(ло) Ур.{lv}. Заходите в Долину!',
    push_fuel_low: '❄️ Внимание! Уголь в Центральной Печи на критическом уровне — поселение замерзает!',
    push_boss_spawn: '🐉 Мировой Босс «Бронированный Левиафан» появился в Долине! Собирайте отряд в бой!',
    push_pvp_attack: '⚔️ Вашу базу атаковал {name} ({stars}⭐)! Активирован Щит мира на 4 часа.',
    push_ref_reward: '🎁 Реферальный бонус! Друг «{name}» улучшил Печь до Ур.2 — вам начислено +120 Угля, +5 Ускорителей и +100 Золота!',
    push_open_game: '🏰 Открыть игру',
    pay_err_limit: 'Этот товар уже куплен или временно недоступен.',
    pay_err_clan: 'Для покупки нужно состоять в клане.',
    pay_err_furnace: 'Требуется Центральная Печь Ур.3+.'
  },
  uk: {
    btn_play: '🎮 Грати',
    btn_channel: '📢 Офіційний канал',
    btn_share: '📤 Поділитися з другом',
    btn_write_admin: '✉️ Написати адміністратору',
    btn_pay_admin: '💳 Зв’язатися щодо оплати',
    btn_cancel: '❌ Скасувати',
    cmd_start: '🏰 Ласкаво просимо до «Хронік Долини»!\n\nВиживайте, підтримуйте Центральну Піч, добувайте ресурси в Шахті, збирайте бронетехніку, вступайте в клани та бийтеся зі Світовим Босом!\n\nНатисніть «🎮 Грати», щоб почати.',
    cmd_rules: '📜 Правила «Хронік Долини»:\n\n1️⃣ Піч і виживання: стежте за вугіллям — якщо Піч замерзне, видобуток впаде.\n2️⃣ Шахта й ресурси: добувайте руду, сталь і креслення на 3 поверхах Шахти.\n3️⃣ Оборона й Щит миру: ставте пастки й гарнізон; після PvP-рейду вмикається Щит миру.\n4️⃣ Клани й Світовий Бос: допомагайте сокланівцям (-10% таймера) та бийте Левіафана разом.\n5️⃣ Чесна гра: заборонені чіти, злам клієнта та мультиакаунти для накрутки.',
    cmd_invite: '🤝 Запросіть союзника до «Хронік Долини»!\n\nВаше особисте посилання:\n{link}\n\n🎁 Нагорода обом: +120 Вугілля, +5 Прискорювачів і +100 Золота, щойно запрошений друг покращить Піч до 2-го рівня!\nЗапрошено друзів: {count}',
    cmd_top_head: '🏆 Актуальний рейтинг Долини\n\n👑 Топ-10 Гравців:\n{players}\n\n🚩 Топ-5 Кланів:\n{clans}',
    cmd_top_empty: 'Поки немає даних',
    cmd_lang: '🌐 Оберіть мову меню та сповіщень бота:',
    cmd_lang_saved: '✅ Мову встановлено: {lang}',
    cmd_help: '❓ Допомога по «Хроніках Долини»:\n\n• Бракує вугілля? Спустіться в Шахту або покращте Шахту Бази.\n• Довге будівництво? Вступіть у клан і попросіть допомогу (-10% до таймера).\n• Сповіщення можна вмикати в ⚙️ Меню гри.\n\nПотрібна допомога адміністрації? Натисніть кнопку нижче:',
    cmd_paysupport: '⭐ Підтримка платежів Telegram Stars (XTR):\n\n• Усі покупки нараховуються автоматично одразу після оплати.\n• Якщо покупка не з’явилася, перезапустіть Mini App.\n• У разі збою оплати або питань щодо повернення натисніть кнопку нижче (можна додати скріншот):',
    support_prompt: '📝 Напишіть ваше повідомлення або надішліть скріншот. Адміністратор відповість прямо сюди в бот.',
    support_sent: '✅ Ваше звернення (#{id}) надіслано адміністрації! Очікуйте відповіді в цьому чаті.',
    support_cancelled: 'Скасовано.',
    admin_reply_header: '🛡️ Відповідь адміністрації:\n\n{text}',
    push_build_done: '🏗️ Будівництво завершено! «{bld}» досяг(ла) Рів.{lv}. Заходьте в Долину!',
    push_fuel_low: '❄️ Увага! Вугілля в Центральній Печі на критичному рівні — поселення замерзає!',
    push_boss_spawn: '🐉 Світовий Бос «Броньований Левіафан» з’явився в Долині! Збирайте загін у бій!',
    push_pvp_attack: '⚔️ Вашу базу атакував {name} ({stars}⭐)! Активовано Щит миру на 4 години.',
    push_ref_reward: '🎁 Реферальний бонус! Друг «{name}» покращив Піч до Рів.2 — вам нараховано +120 Вугілля, +5 Прискорювачів і +100 Золота!',
    push_open_game: '🏰 Відкрити гру',
    pay_err_limit: 'Цей товар уже куплено або тимчасово недоступний.',
    pay_err_clan: 'Для покупки потрібно бути в клані.',
    pay_err_furnace: 'Потрібна Центральна Піч Рів.3+.'
  },
  en: {
    btn_play: '🎮 Play Now',
    btn_channel: '📢 Official Channel',
    btn_share: '📤 Share with Friend',
    btn_write_admin: '✉️ Contact Admin',
    btn_pay_admin: '💳 Payment Support',
    btn_cancel: '❌ Cancel',
    cmd_start: '🏰 Welcome to Valley Chronicles!\n\nSurvive the frost, keep the Central Furnace burning, mine rare ores, build armored vehicles, join clans, and battle the Global World Boss!\n\nTap "🎮 Play Now" to begin.',
    cmd_rules: '📜 Valley Chronicles Rules:\n\n1️⃣ Furnace & Survival: keep Coal stocked — if the Furnace freezes, output drops.\n2️⃣ Mine & Loot: gather ore, steel, and blueprints across 3 Mine floors.\n3️⃣ Defense & Peace Shield: place traps and garrison; PvP raids trigger a Peace Shield.\n4️⃣ Clans & World Boss: assist clanmates (-10% build timer) and defeat Leviathan together.\n5️⃣ Fair Play: cheating, client exploits, and multi-account boosting are forbidden.',
    cmd_invite: '🤝 Invite an ally to Valley Chronicles!\n\nYour personal referral link:\n{link}\n\n🎁 Bonus for BOTH players: +120 Coal, +5 Speedups & +100 Gold once your friend upgrades their Furnace to Lv.2!\nFriends invited: {count}',
    cmd_top_head: '🏆 Live Valley Leaderboard\n\n👑 Top-10 Players:\n{players}\n\n🚩 Top-5 Clans:\n{clans}',
    cmd_top_empty: 'No data yet',
    cmd_lang: '🌐 Choose your bot & notification language:',
    cmd_lang_saved: '✅ Language set to: {lang}',
    cmd_help: '❓ Valley Chronicles Help:\n\n• Low on Coal? Enter the Mine or upgrade your Base Mine.\n• Long build timer? Join a Clan and request Build Help (-10%).\n• Toggle push alerts anytime inside ⚙️ Game Menu.\n\nNeed direct help from an admin? Tap below:',
    cmd_paysupport: '⭐ Telegram Stars (XTR) Payment Support:\n\n• Purchases are credited automatically right after payment and saved in SQLite.\n• If an item did not appear, reopen the Mini App.\n• For failed payments or refund inquiries, tap below and describe your issue (screenshots supported):',
    support_prompt: '📝 Send your message or screenshot now. An administrator will reply directly in this chat.',
    support_sent: '✅ Your ticket (#{id}) has been forwarded to the administration! Please wait for a reply here.',
    support_cancelled: 'Cancelled.',
    admin_reply_header: '🛡️ Administration Reply:\n\n{text}',
    push_build_done: '🏗️ Construction complete! "{bld}" reached Lv.{lv}. Return to the Valley!',
    push_fuel_low: '❄️ Alert! Central Furnace coal is critically low — your settlement is freezing!',
    push_boss_spawn: '🐉 World Boss "Armored Leviathan" has spawned in the Valley! Rally your squad!',
    push_pvp_attack: '⚔️ Your base was raided by {name} ({stars}⭐)! A 4h Peace Shield is now active.',
    push_ref_reward: '🎁 Referral Bonus! Your friend "{name}" reached Furnace Lv.2 — you received +120 Coal, +5 Speedups & +100 Gold!',
    push_open_game: '🏰 Open Game',
    pay_err_limit: 'This item is already owned or on cooldown.',
    pay_err_clan: 'You must be in a clan to purchase this item.',
    pay_err_furnace: 'Requires Central Furnace Lv.3+.'
  },
  es: {
    btn_play: '🎮 Jugar',
    btn_channel: '📢 Canal Oficial',
    btn_share: '📤 Compartir con un amigo',
    btn_write_admin: '✉️ Escribir al administrador',
    btn_pay_admin: '💳 Soporte de pagos',
    btn_cancel: '❌ Cancelar',
    cmd_start: '🏰 ¡Bienvenido a Crónicas del Valle!\n\nSobrevive al frío, mantén encendido el Horno Central, explora la Mina, construye blindados, únete a clanes y derrota al Jefe Mundial.\n\nPulsa «🎮 Jugar» para comenzar.',
    cmd_rules: '📜 Reglas de Crónicas del Valle:\n\n1️⃣ Horno y supervivencia: vigila el carbón; si el Horno se congela, la producción baja.\n2️⃣ Mina y recursos: extrae minerales, acero y planos en 3 niveles.\n3️⃣ Defensa y Escudo de paz: coloca trampas y guarnición; tras un ataque PvP se activa el Escudo.\n4️⃣ Clanes y Jefe Mundial: ayuda a tu clan (-10% tiempo) y lucha contra el Leviatán.\n5️⃣ Juego limpio: prohibidos los trucos y multicuentas.',
    cmd_invite: '🤝 ¡Invita a un aliado a Crónicas del Valle!\n\nTu enlace personal:\n{link}\n\n🎁 Recompensa para ambos: +120 Carbón, +5 Aceleradores y +100 Oro cuando tu amigo suba el Horno a Nv.2.\nAmigos invitados: {count}',
    cmd_top_head: '🏆 Clasificación del Valle\n\n👑 Top-10 Jugadores:\n{players}\n\n🚩 Top-5 Clanes:\n{clans}',
    cmd_top_empty: 'Sin datos aún',
    cmd_lang: '🌐 Elige el idioma del bot y las notificaciones:',
    cmd_lang_saved: '✅ Idioma configurado: {lang}',
    cmd_help: '❓ Ayuda de Crónicas del Valle:\n\n• ¿Falta carbón? Entra en la Mina o mejora tu Mina Base.\n• ¿Construcción larga? Únete a un clan y pide ayuda (-10%).\n• Activa o desactiva avisos en ⚙️ Menú.\n\n¿Necesitas ayuda directa? Pulsa abajo:',
    cmd_paysupport: '⭐ Soporte de pagos Telegram Stars (XTR):\n\n• Todas las compras se acreditan automáticamente al pagar.\n• Si no aparece tu compra, reinicia la Mini App.\n• Para incidencias o reembolsos, pulsa abajo y describe el problema (puedes enviar captura):',
    support_prompt: '📝 Escribe tu mensaje o envía una captura de pantalla. Un administrador te responderá aquí mismo.',
    support_sent: '✅ Tu ticket (#{id}) fue enviado a la administración. Espera la respuesta en este chat.',
    support_cancelled: 'Cancelado.',
    admin_reply_header: '🛡️ Respuesta de la administración:\n\n{text}',
    push_build_done: '🏗️ ¡Construcción completada! «{bld}» alcanzó Nv.{lv}. ¡Vuelve al Valle!',
    push_fuel_low: '❄️ ¡Alerta! El carbón del Horno Central está en nivel crítico.',
    push_boss_spawn: '🐉 ¡El Jefe Mundial «Leviatán Blindado» ha aparecido en el Valle!',
    push_pvp_attack: '⚔️ ¡{name} atacó tu base ({stars}⭐)! Se activó el Escudo de paz por 4 h.',
    push_ref_reward: '🎁 ¡Bono de referido! Tu amigo «{name}» subió el Horno a Nv.2: +120 Carbón, +5 Aceleradores y +100 Oro.',
    push_open_game: '🏰 Abrir juego',
    pay_err_limit: 'Este artículo ya fue adquirido o está en espera.',
    pay_err_clan: 'Debes pertenecer a un clan para comprar esto.',
    pay_err_furnace: 'Requiere Horno Central Nv.3+.'
  },
  pt: {
    btn_play: '🎮 Jogar',
    btn_channel: '📢 Canal Oficial',
    btn_share: '📤 Compartilhar com amigo',
    btn_write_admin: '✉️ Falar com administrador',
    btn_pay_admin: '💳 Suporte de pagamento',
    btn_cancel: '❌ Cancelar',
    cmd_start: '🏰 Bem-vindo a Crônicas do Vale!\n\nSobreviva ao frio, mantenha a Fornalha Central acesa, minere recursos, monte blindados, entre em clãs e enfrente o Chefe Mundial!\n\nToque em «🎮 Jogar» para começar.',
    cmd_rules: '📜 Regras de Crônicas do Vale:\n\n1️⃣ Fornalha e sobrevivência: cuide do carvão; se congelar, a produção cai.\n2️⃣ Mina e recursos: colete minérios, aço e projetos em 3 andares.\n3️⃣ Defesa e Escudo de paz: posicione armadilhas e guarnição; ataques PvP ativam o Escudo.\n4️⃣ Clãs e Chefe Mundial: ajude aliados (-10% no tempo) e derrote o Leviatã juntos.\n5️⃣ Jogo limpo: trapaças e multicontas são proibidas.',
    cmd_invite: '🤝 Convide um aliado para Crônicas do Vale!\n\nSeu link pessoal:\n{link}\n\n🎁 Bônus para ambos: +120 Carvão, +5 Aceleradores e +100 Ouro quando seu amigo elevar a Fornalha ao Nv.2!\nAmigos convidados: {count}',
    cmd_top_head: '🏆 Ranking do Vale\n\n👑 Top-10 Jogadores:\n{players}\n\n🚩 Top-5 Clãs:\n{clans}',
    cmd_top_empty: 'Sem dados ainda',
    cmd_lang: '🌐 Escolha o idioma do bot e das notificações:',
    cmd_lang_saved: '✅ Idioma definido: {lang}',
    cmd_help: '❓ Ajuda de Crônicas do Vale:\n\n• Sem carvão? Entre na Mina ou melhore a Mina da Base.\n• Construção demorada? Entre em um clã e peça ajuda (-10%).\n• Gerencie notificações em ⚙️ Menu.\n\nPrecisa falar com o suporte? Toque abaixo:',
    cmd_paysupport: '⭐ Suporte de pagamentos Telegram Stars (XTR):\n\n• As compras são entregues automaticamente após o pagamento.\n• Caso não apareça, reabra o Mini App.\n• Para falhas ou reembolso, toque abaixo e envie os detalhes (aceita captura de tela):',
    support_prompt: '📝 Envie sua mensagem ou captura de tela. A administração responderá diretamente aqui.',
    support_sent: '✅ Seu chamado (#{id}) foi enviado à administração! Aguarde a resposta neste chat.',
    support_cancelled: 'Cancelado.',
    admin_reply_header: '🛡️ Resposta da administração:\n\n{text}',
    push_build_done: '🏗️ Construção concluída! «{bld}» chegou ao Nv.{lv}. Volte ao Vale!',
    push_fuel_low: '❄️ Atenção! O carvão da Fornalha Central está em nível crítico!',
    push_boss_spawn: '🐉 O Chefe Mundial «Leviatã Blindado» apareceu no Vale!',
    push_pvp_attack: '⚔️ {name} atacou sua base ({stars}⭐)! Escudo de paz ativado por 4 h.',
    push_ref_reward: '🎁 Bônus de indicação! Seu amigo «{name}» chegou à Fornalha Nv.2: +120 Carvão, +5 Aceleradores e +100 Ouro!',
    push_open_game: '🏰 Abrir jogo',
    pay_err_limit: 'Este item já foi comprado ou está em recarga.',
    pay_err_clan: 'Você precisa estar em um clã para comprar este item.',
    pay_err_furnace: 'Requer Fornalha Central Nv.3+.'
  },
  hi: {
    btn_play: '🎮 खेलें',
    btn_channel: '📢 आधिकारिक चैनल',
    btn_share: '📤 मित्र के साथ साझा करें',
    btn_write_admin: '✉️ एडमिन को लिखें',
    btn_pay_admin: '💳 भुगतान सहायता',
    btn_cancel: '❌ रद्द करें',
    cmd_start: '🏰 वैली क्रॉनिकल्स में आपका स्वागत है!\n\nकेंद्रीय भट्टी जलाए रखें, खदान से संसाधन निकालें, बख्तरबंद वाहन बनाएं, क्लैन में शामिल हों और वर्ल्ड बॉस से लड़ें!\n\nशुरू करने के लिए «🎮 खेलें» दबाएं।',
    cmd_rules: '📜 वैली क्रॉनिकल्स के नियम:\n\n1️⃣ भट्टी और जीवन रक्षा: कोयला बनाए रखें, वरना उत्पादन कम हो जाएगा।\n2️⃣ खदान: 3 मंजिलों में अयस्क, स्टील और ब्लूप्रिंट खोजें।\n3️⃣ रक्षा और शांति शील्ड: जाल और सेना लगाएं; PvP हमले के बाद शील्ड सक्रिय होती है।\n4️⃣ क्लैन और वर्ल्ड बॉस: साथियों की मदद करें (-10% समय) और लेवियाथन को हराएं।\n5️⃣ निष्पक्ष खेल: चीट्स और मल्टी-अकाउंट सख्त मना हैं।',
    cmd_invite: '🤝 मित्र को वैली क्रॉनिकल्स में आमंत्रित करें!\n\nआपका रेफरल लिंक:\n{link}\n\n🎁 दोनों को इनाम: जैसे ही मित्र भट्टी को स्तर 2 पर लाएगा, +120 कोयला, +5 स्पीडअप और +100 सोना मिलेगा!\nआमंत्रित मित्र: {count}',
    cmd_top_head: '🏆 वैली लीडरबोर्ड\n\n👑 टॉप-10 खिलाड़ी:\n{players}\n\n🚩 टॉप-5 क्लैन:\n{clans}',
    cmd_top_empty: 'अभी डेटा नहीं है',
    cmd_lang: '🌐 बॉट और सूचनाओं की भाषा चुनें:',
    cmd_lang_saved: '✅ भाषा सेट हो गई: {lang}',
    cmd_help: '❓ सहायता:\n\n• कोयला कम है? खदान में जाएं या बेस खदान अपग्रेड करें।\n• निर्माण लंबा है? क्लैन से मदद मांगें (-10%)।\n• सूचनाएं ⚙️ मेन्यू से बंद/चालू करें।\n\nएडमिन से संपर्क करने के लिए नीचे दबाएं:',
    cmd_paysupport: '⭐ Telegram Stars (XTR) भुगतान सहायता:\n\n• सभी खरीदारी भुगतान के तुरंत बाद अपने-आप जुड़ जाती हैं।\n• यदि आइटम न दिखे तो मिनी ऐप दोबारा खोलें।\n• समस्या होने पर नीचे दबाएं (स्क्रीनशॉट भेज सकते हैं):',
    support_prompt: '📝 अपना संदेश या स्क्रीनशॉट भेजें। एडमिन यहीं चैट में उत्तर देंगे।',
    support_sent: '✅ आपका टिकट (#{id}) एडमिन को भेज दिया गया है! कृपया उत्तर की प्रतीक्षा करें।',
    support_cancelled: 'रद्द किया गया।',
    admin_reply_header: '🛡️ प्रशासन का उत्तर:\n\n{text}',
    push_build_done: '🏗️ निर्माण पूरा हुआ! «{bld}» स्तर {lv} पर पहुँच गया। गेम खोलें!',
    push_fuel_low: '❄️ चेतावनी! केंद्रीय भट्टी में कोयला बहुत कम है!',
    push_boss_spawn: '🐉 वर्ल्ड बॉस «आर्मर्ड लेवियाथन» वैली में आ गया है!',
    push_pvp_attack: '⚔️ {name} ने आपके बेस पर हमला किया ({stars}⭐)! 4 घंटे की शांति शील्ड सक्रिय है।',
    push_ref_reward: '🎁 रेफरल बोनस! मित्र «{name}» ने भट्टी स्तर 2 की — आपको +120 कोयला, +5 स्पीडअप व +100 सोना मिला!',
    push_open_game: '🏰 गेम खोलें',
    pay_err_limit: 'यह आइटम पहले से खरीदा गया है या कूलडाउन में है।',
    pay_err_clan: 'इसे खरीदने के लिए क्लैन में होना ज़रूरी है।',
    pay_err_furnace: 'केंद्रीय भट्टी स्तर 3+ आवश्यक है।'
  },
  id: {
    btn_play: '🎮 Main Sekarang',
    btn_channel: '📢 Saluran Resmi',
    btn_share: '📤 Bagikan ke Teman',
    btn_write_admin: '✉️ Hubungi Admin',
    btn_pay_admin: '💳 Bantuan Pembayaran',
    btn_cancel: '❌ Batal',
    cmd_start: '🏰 Selamat datang di Chronicles of the Valley!\n\nJaga Tungku Pusat tetap menyala, tambang bijih langka, bangun kendaraan lapis baja, gabung klan, dan lawan Bos Dunia!\n\nKetuk «🎮 Main Sekarang» untuk mulai.',
    cmd_rules: '📜 Aturan Chronicles of the Valley:\n\n1️⃣ Tungku & Bertahan Hidup: jaga stok batu bara agar produksi tidak turun.\n2️⃣ Tambang: kumpulkan bijih, baja, dan cetak biru di 3 lantai.\n3️⃣ Pertahanan & Perisai Damai: pasang jebakan dan pasukan; serangan PvP memicu Perisai Damai.\n4️⃣ Klan & Bos Dunia: bantu anggota klan (-10% waktu) dan kalahkan Leviathan bersama.\n5️⃣ Fair Play: cheat dan multi-akun dilarang.',
    cmd_invite: '🤝 Undang sekutu ke Chronicles of the Valley!\n\nTautan referral Anda:\n{link}\n\n🎁 Bonus untuk KEDUANYA: +120 Batu Bara, +5 Percepatan & +100 Emas saat teman meningkatkan Tungku ke Lv.2!\nTeman diundang: {count}',
    cmd_top_head: '🏆 Peringkat Lembah\n\n👑 Top-10 Pemain:\n{players}\n\n🚩 Top-5 Klan:\n{clans}',
    cmd_top_empty: 'Belum ada data',
    cmd_lang: '🌐 Pilih bahasa bot dan notifikasi:',
    cmd_lang_saved: '✅ Bahasa dipilih: {lang}',
    cmd_help: '❓ Bantuan Chronicles of the Valley:\n\n• Kekurangan batu bara? Masuk Tambang atau tingkatkan Tambang Markas.\n• Konstruksi lama? Minta bantuan klan (-10%).\n• Atur notifikasi di ⚙️ Menu game.\n\nButuh bantuan admin? Ketuk di bawah:',
    cmd_paysupport: '⭐ Bantuan Pembayaran Telegram Stars (XTR):\n\n• Semua pembelian masuk otomatis setelah dibayar.\n• Jika belum muncul, buka ulang Mini App.\n• Untuk kendala pembayaran atau refund, ketuk tombol di bawah (bisa kirim tangkapan layar):',
    support_prompt: '📝 Kirim pesan atau tangkapan layar Anda. Admin akan membalas langsung di chat ini.',
    support_sent: '✅ Tiket Anda (#{id}) telah dikirim ke admin! Silakan tunggu balasan di sini.',
    support_cancelled: 'Dibatalkan.',
    admin_reply_header: '🛡️ Balasan Admin:\n\n{text}',
    push_build_done: '🏗️ Konstruksi selesai! «{bld}» mencapai Lv.{lv}. Kembali ke Lembah!',
    push_fuel_low: '❄️ Peringatan! Batu bara Tungku Pusat sangat rendah!',
    push_boss_spawn: '🐉 Bos Dunia «Armored Leviathan» telah muncul di Lembah!',
    push_pvp_attack: '⚔️ Markas Anda diserang oleh {name} ({stars}⭐)! Perisai Damai 4 jam aktif.',
    push_ref_reward: '🎁 Bonus Referral! Teman «{name}» mencapai Tungku Lv.2 — Anda mendapat +120 Batu Bara, +5 Percepatan & +100 Emas!',
    push_open_game: '🏰 Buka Game',
    pay_err_limit: 'Item ini sudah dimiliki atau sedang cooldown.',
    pay_err_clan: 'Anda harus berada di klan untuk membeli item ini.',
    pay_err_furnace: 'Membutuhkan Tungku Pusat Lv.3+.'
  },
  fa: {
    btn_play: '🎮 شروع بازی',
    btn_channel: '📢 کانال رسمی',
    btn_share: '📤 اشتراک با دوست',
    btn_write_admin: '✉️ پیام به مدیر',
    btn_pay_admin: '💳 پشتیبانی پرداخت',
    btn_cancel: '❌ لغو',
    cmd_start: '🏰 به «افسانه‌های دره» خوش آمدید!\n\nزنده بمانید، کوره مرکزی را روشن نگه دارید، از معدن منابع استخراج کنید، خودرو زرهی بسازید، به قبیله بپیوندید و با باس جهانی بجنگید!\n\nبرای شروع روی «🎮 شروع بازی» بزنید.',
    cmd_rules: '📜 قوانین افسانه‌های دره:\n\n1️⃣ کوره و بقا: مراقب زغال‌سنگ باشید؛ اگر کوره یخ بزند تولید کاهش می‌یابد.\n2️⃣ معدن و منابع: در ۳ طبقه معدن سنگ، فولاد و نقشه پیدا کنید.\n3️⃣ دفاع و سپر صلح: تله و پادگان بسازید؛ پس از حمله PvP سپر صلح فعال می‌شود.\n4️⃣ قبیله و باس جهانی: به هم‌قبیله‌ای‌ها کمک کنید (-۱۰٪ زمان ساخت) و با هم لویاتان را شکست دهید.\n5️⃣ بازی منصفانه: تقلب و چندحسابی ممنوع است.',
    cmd_invite: '🤝 یک متحد به «افسانه‌های دره» دعوت کنید!\n\nلینک دعوت شما:\n{link}\n\n🎁 پاداش برای هر دو نفر: +۱۲۰ زغال، +۵ شتاب‌دهنده و +۱۰۰ طلا به محض ارتقای کوره دوست شما به سطح ۲!\nدوستان دعوت‌شده: {count}',
    cmd_top_head: '🏆 رتبه‌بندی برتر دره\n\n👑 ۱۰ بازیکن برتر:\n{players}\n\n🚩 ۵ قبیله برتر:\n{clans}',
    cmd_top_empty: 'هنوز داده‌ای نیست',
    cmd_lang: '🌐 زبان منو و اعلان‌های ربات را انتخاب کنید:',
    cmd_lang_saved: '✅ زبان تنظیم شد: {lang}',
    cmd_help: '❓ راهنمای افسانه‌های دره:\n\n• کمبود زغال؟ وارد معدن شوید یا معدن پایگاه را ارتقا دهید.\n• ساخت طولانی است؟ از قبیله کمک بخواهید (-۱۰٪).\n• اعلان‌ها در ⚙️ منوی بازی قابل تنظیم است.\n\nبرای تماس با مدیر دکمه زیر را بزنید:',
    cmd_paysupport: '⭐ پشتیبانی پرداخت Telegram Stars (XTR):\n\n• خریدها بلافاصله پس از پرداخت به‌صورت خودکار اضافه می‌شوند.\n• در صورت عدم نمایش، مینی‌اپ را دوباره باز کنید.\n• برای پیگیری خطا یا بازپرداخت روی دکمه زیر بزنید (ارسال اسکرین‌شات مجاز است):',
    support_prompt: '📝 پیام یا اسکرین‌شات خود را ارسال کنید. مدیر مستقیماً همین‌جا پاسخ خواهد داد.',
    support_sent: '✅ تیکت شما (#{id}) برای مدیریت ارسال شد! لطفاً منتظر پاسخ بمانید.',
    support_cancelled: 'لغو شد.',
    admin_reply_header: '🛡️ پاسخ مدیریت:\n\n{text}',
    push_build_done: '🏗️ ساخت تکمیل شد! «{bld}» به سطح {lv} رسید. به دره برگردید!',
    push_fuel_low: '❄️ هشدار! زغال‌سنگ کوره مرکزی به سطح بحرانی رسیده است!',
    push_boss_spawn: '🐉 باس جهانی «لویاتان زرهی» در دره ظاهر شد! لشکر خود را آماده کنید!',
    push_pvp_attack: '⚔️ {name} به پایگاه شما حمله کرد ({stars}⭐)! سپر صلح ۴ ساعته فعال شد.',
    push_ref_reward: '🎁 پاداش دعوت! دوست شما «{name}» کوره را به سطح ۲ رساند — +۱۲۰ زغال، +۵ شتاب‌دهنده و +۱۰۰ طلا دریافت کردید!',
    push_open_game: '🏰 باز کردن بازی',
    pay_err_limit: 'این بسته قبلاً خریداری شده یا در زمان انتظار است.',
    pay_err_clan: 'برای خرید این بسته باید عضو یک قبیله باشید.',
    pay_err_furnace: 'نیاز به کوره مرکزی سطح ۳ یا بالاتر دارد.'
  },
  ar: {
    btn_play: '🎮 العب الآن',
    btn_channel: '📢 القناة الرسمية',
    btn_share: '📤 مشاركة مع صديق',
    btn_write_admin: '✉️ مراسلة الإدارة',
    btn_pay_admin: '💳 دعم المدفوعات',
    btn_cancel: '❌ إلغاء',
    cmd_start: '🏰 مرحباً بك في «سجلات الوادي»!\n\nابْقَ على قيد الحياة، حافظ على اشتعال الفرن المركزي، استخرج الموارد من المنجم، ابنِ المدرّعات، انضم للقبائل وقاتل الزعيم العالمي!\n\nاضغط «🎮 العب الآن» للبدء.',
    cmd_rules: '📜 قوانين سجلات الوادي:\n\n1️⃣ الفرن والبقاء: راقب الفحم دائماً — إذا تجمد الفرن ينخفض الإنتاج.\n2️⃣ المنجم: استخرج الخامات والفولاذ والمخططات في 3 طوابق.\n3️⃣ الدفاع ودرع السلام: ضع الفخاخ والحامية؛ بعد غارة PvP يتفعّل درع السلام.\n4️⃣ القبائل والزعيم العالمي: ساعد أعضاء قبيلتك (-10% من الوقت) واهزموا الليفايثان معاً.\n5️⃣ اللعب النظيف: يُمنع الغش وتعدد الحسابات.',
    cmd_invite: '🤝 ادعُ حليفاً إلى «سجلات الوادي»!\n\nرابط الدعوة الخاص بك:\n{link}\n\n🎁 مكافأة للطرفين: +120 فحم، +5 مسرّعات و+100 ذهب فور ترقية صديقك للفرن إلى المستوى 2!\nالأصدقاء المدعوون: {count}',
    cmd_top_head: '🏆 تصنيف الوادي المباشر\n\n👑 أفضل 10 لاعبين:\n{players}\n\n🚩 أفضل 5 قبائل:\n{clans}',
    cmd_top_empty: 'لا توجد بيانات بعد',
    cmd_lang: '🌐 اختر لغة قائمة البوت والإشعارات:',
    cmd_lang_saved: '✅ تم تعيين اللغة: {lang}',
    cmd_help: '❓ مساعدة سجلات الوادي:\n\n• ينقصك الفحم؟ ادخل المنجم أو طوّر منجم القاعدة.\n• وقت البناء طويل؟ انضم لقبيلة واطلب المساعدة (-10%).\n• يمكنك تفعيل أو إيقاف الإشعارات من ⚙️ قائمة اللعبة.\n\nتحتاج لمساعدة الإدارة؟ اضغط أدناه:',
    cmd_paysupport: '⭐ دعم مدفوعات Telegram Stars (XTR):\n\n• تُضاف جميع المشتريات تلقائياً فور الدفع.\n• إذا لم يظهر العنصر، أعد فتح التطبيق المصغّر.\n• لمشاكل الدفع أو الاسترداد، اضغط الزر أدناه وأرسل التفاصيل (يدعم لقطات الشاشة):',
    support_prompt: '📝 أرسل رسالتك أو لقطة الشاشة الآن. سيرد عليك المشرف مباشرة في هذه المحادثة.',
    support_sent: '✅ تم إرسال تذكرتك (#{id}) إلى الإدارة! يُرجى انتظار الرد هنا.',
    support_cancelled: 'تم الإلغاء.',
    admin_reply_header: '🛡️ رد الإدارة:\n\n{text}',
    push_build_done: '🏗️ اكتمل البناء! وصل «{bld}» إلى المستوى {lv}. عُد إلى الوادي!',
    push_fuel_low: '❄️ تنبيه! الفحم في الفرن المركزي في مستوى حرج — المستوطنة تتجمد!',
    push_boss_spawn: '🐉 ظهر الزعيم العالمي «الليفايثان المدرّع» في الوادي! اجمع فرقتك للقتال!',
    push_pvp_attack: '⚔️ هاجم {name} قاعدتك ({stars}⭐)! تم تفعيل درع السلام لمدة 4 ساعات.',
    push_ref_reward: '🎁 مكافأة الدعوة! طوّر صديقك «{name}» الفرن إلى المستوى 2 — حصلت على +120 فحم، +5 مسرّعات و+100 ذهب!',
    push_open_game: '🏰 افتح اللعبة',
    pay_err_limit: 'تم شراء هذا العنصر بالفعل أو هو في فترة انتظار.',
    pay_err_clan: 'يجب أن تكون عضواً في قبيلة لشراء هذا العنصر.',
    pay_err_furnace: 'يتطلب الفرن المركزي المستوى 3+.'
  }
};

const BOT_PROFILE_9 = {
  '': {
    name: 'Chronicles of the Valley',
    shortDesc: 'Online 2D Survival RPG: build your base, mine depths, brew potions, trade & fight bosses!',
    desc: 'Build & upgrade your settlement around the Central Furnace, explore 4 biomes, descend 5 mine floors, brew potions in the Alchemy Lab, trade on the Valley Market, and battle World Bosses in co-op & clans!'
  },
  ru: {
    name: 'Хроники Долины',
    shortDesc: 'Онлайн 2D RPG-выживание: строй базу, спускайся в Шахту, вари зелья, торгуй и побеждай боссов!',
    desc: 'Развивай поселение вокруг Центральной Печи, исследуй 4 биома, спускайся на 5 этажей Шахты, вари эликсиры в Алхимической лаборатории, торгуй на Рынке Долины и сражайся в кланах и кооперативе!'
  },
  uk: {
    name: 'Хроніки Долини',
    shortDesc: 'Онлайн 2D RPG-виживання: будуй базу, копай Шахту, вари зілля, торгуй та бий босів!',
    desc: 'Розвивай поселення навколо Центральної Печі, досліджуй 4 біоми, спускайся в Шахту, вари еліксири, торгуй на Ринку Долини та перемагай у кланах і кооперативі!'
  },
  en: {
    name: 'Chronicles of the Valley',
    shortDesc: 'Online 2D Survival RPG: build your base, mine depths, brew potions, trade & fight bosses!',
    desc: 'Build & upgrade your settlement around the Central Furnace, explore 4 biomes, descend 5 mine floors, brew potions in the Alchemy Lab, trade on the Valley Market, and battle World Bosses in co-op & clans!'
  },
  es: {
    name: 'Crónicas del Valle',
    shortDesc: 'RPG 2D de supervivencia online: construye tu base, explora la mina, haz pociones y comercia.',
    desc: 'Construye tu asentamiento alrededor del Horno Central, explora 4 biomas, baja a la Mina, prepara pociones en el Laboratorio de Alquimia y comercia en el Mercado del Valle.'
  },
  pt: {
    name: 'Crônicas do Vale',
    shortDesc: 'RPG 2D de sobrevivência online: construa sua base, explore minas, faça poções e negocie!',
    desc: 'Construa seu assentamento ao redor da Fornalha Central, explore 4 biomas, desça a Mina, prepare poções no Laboratório de Alquimia e negocie no Mercado do Vale.'
  },
  hi: {
    name: 'घाटी के इतिहास',
    shortDesc: 'ऑनलाइन 2D सर्वाइवल RPG: बेस बनाएं, खदान खोदें, औषधियां बनाएं और व्यापार करें!',
    desc: 'केंद्रीय भट्ठी के चारों ओर अपना गाँव बसाएं, 4 बायोम खोजें, खदान में उतरें, रसायन प्रयोगशाला में अमृत बनाएं और घाटी बाज़ार में व्यापार करें।'
  },
  id: {
    name: 'Kronik Lembah',
    shortDesc: 'RPG 2D bertahan hidup online: bangun markas, gali tambang, racik ramuan & berdagang!',
    desc: 'Bangun pemukiman di sekitar Tungku Pusat, jelajahi 4 bioma, turun ke Tambang, racik ramuan di Lab Alkimia, dan berdagang di Pasar Lembah.'
  },
  fa: {
    name: 'وقایع‌نگاری دره',
    shortDesc: 'بازی آنلاین بقا ۲بعدی: پایگاه بسازید، معدن بکاوید، معجون بسازید و تجارت کنید!',
    desc: 'شهرک خود را پیرامون کوره مرکزی بسازید، ۴ زیست‌بوم را کشف کنید، در آزمایشگاه کیمیاگری معجون بسازید و در بازار دره تجارت کنید.'
  },
  ar: {
    name: 'سجلات الوادي',
    shortDesc: 'لعبة بقاء RPG ثنائية الأبعاد أونلاين: ابنِ قاعدتك، استكشف المنجم، حضّر الجرعات وتاجر!',
    desc: 'طوّر مستوطنتك حول الفرن المركزي، استكشف 4 مناطق، انزل إلى المنجم، حضّر الإكسيرات في مختبر الخيمياء وتاجر في سوق الوادي.'
  }
};

const EXTRA_PUSH_9 = {
  ru: { push_mine_full: '⚡ Энергия Бура в Шахте восстановлена до 100/100! Пора за редкими рудами и кристаллами!', push_return_chest: '🎁 В Долине тебя ждёт Сундук Возвращения! Зайди в игру и забери бонусы!' },
  uk: { push_mine_full: '⚡ Енергія Бура в Шахті відновлена до 100/100! Час за рідкісними рудами!', push_return_chest: '🎁 У Долині на тебе чекає Скриня Повернення! Заходь у гру за бонусами!' },
  en: { push_mine_full: '⚡ Your Mine Drill Energy is back to 100/100! Time to mine rare ores & crystals!', push_return_chest: '🎁 A Return Chest awaits you in the Valley! Log in now to claim your comeback rewards!' },
  es: { push_mine_full: '⚡ ¡Energía del taladro al 100/100! ¡Vuelve a la Mina por minerales raros!', push_return_chest: '🎁 ¡Un Cofre de Regreso te espera en el Valle! Entra para reclamar tus premios!' },
  pt: { push_mine_full: '⚡ Energia da broca restaurada para 100/100! Hora de minerar cristais!', push_return_chest: '🎁 Um Baú de Retorno aguarda você no Vale! Entre agora para resgatar!' },
  hi: { push_mine_full: '⚡ खदान ड्रिल ऊर्जा 100/100 हो गई है! दुर्लभ अयस्क और क्रिस्टल खोदें!', push_return_chest: '🎁 घाटी में आपका वापसी संदूक इंतज़ार कर रहा है! अभी लॉगिन करें!' },
  id: { push_mine_full: '⚡ Energi Bor Tambang kembali 100/100! Saatnya menambang kristal langka!', push_return_chest: '🎁 Peti Kembalinya Pahlawan menantimu di Lembah! Masuk sekarang!' },
  fa: { push_mine_full: '⚡ انرژی مته معدن به ۱۰۰/۱۰۰ رسید! وقت استخراج کریستال‌های کمیاب است!', push_return_chest: '🎁 صندوق بازگشت در دره منتظر توست! وارد بازی شو و جایزه‌ات را بگیر!' },
  ar: { push_mine_full: '⚡ امتلأت طاقة الحفار في المنجم إلى 100/100! حان وقت استخراج البلورات!', push_return_chest: '🎁 صندوق العودة بانتظارك في الوادي! ادخل اللعبة واستلم مكافأتك!' }
};
SUPPORTED_LANGS.forEach(l => {
  if (BOT_TEXTS[l] && EXTRA_PUSH_9[l]) Object.assign(BOT_TEXTS[l], EXTRA_PUSH_9[l]);
});

function bt(lang, key, vars = {}) {
  const code = normalizeLang(lang);
  const dict = BOT_TEXTS[code] || BOT_TEXTS.en;
  let str = dict[key] || BOT_TEXTS.en[key] || key;
  for (const [k, v] of Object.entries(vars)) {
    str = str.replaceAll(`{${k}}`, String(v));
  }
  return str;
}

module.exports = {
  SUPPORTED_LANGS,
  LANG_META,
  STARS_CATALOG,
  BOT_PROFILE_9,
  getStarsItem,
  normalizeLang,
  bt
};
