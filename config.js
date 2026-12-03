// =========================================================================
// CONFIG.JS — ТОЧНЫЕ ПУТИ ИЗ ASSETS, ЛЕНИВАЯ ЗАГРУЗКА, КАТАЛОГИ, ЗВУК, СОХРАНЕНИЯ
// =========================================================================

function getTelegramWebApp() {
  return (window.Telegram && window.Telegram.WebApp) ? window.Telegram.WebApp : null;
}
const tg = getTelegramWebApp();
try { window.Telegram?.WebApp?.ready(); } catch (e) {}

const GUEST_UID_STORAGE_KEY = 'valley_guest_uid_v1';

function generateGuestUuid() {
  try {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return `guest_${window.crypto.randomUUID().replace(/-/g, '')}`;
    }
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      const buf = new Uint8Array(16);
      window.crypto.getRandomValues(buf);
      return 'guest_' + Array.from(buf, b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (e) {}
  return `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function getOrCreateGuestUserId() {
  try {
    let saved = localStorage.getItem(GUEST_UID_STORAGE_KEY);
    if (!saved || !/^guest_[a-zA-Z0-9_-]{8,64}$/.test(saved)) {
      saved = generateGuestUuid();
      localStorage.setItem(GUEST_UID_STORAGE_KEY, saved);
    }
    return saved;
  } catch (e) {
    if (!window.__valleySessionGuestId) window.__valleySessionGuestId = generateGuestUuid();
    return window.__valleySessionGuestId;
  }
}

function getClientIdentity() {
  const webApp = getTelegramWebApp();
  const tgUser = webApp?.initDataUnsafe?.user;
  const initData = typeof webApp?.initData === 'string' ? webApp.initData : '';

  // 1) Приоритет №1: Telegram Mini App — всегда используем строго уникальный Telegram user.id!
  if (tgUser && tgUser.id) {
    const fullName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim()
      || tgUser.username || `Hero_${tgUser.id}`;
    return {
      mode: 'telegram',
      isTelegram: true,
      isGuest: false,
      userId: `tg_${tgUser.id}`,
      telegramId: String(tgUser.id),
      initData,
      tgUser: {
        id: tgUser.id,
        first_name: tgUser.first_name || '',
        last_name: tgUser.last_name || '',
        username: tgUser.username || '',
        language_code: tgUser.language_code || ''
      },
      name: fullName.slice(0, 22),
      username: tgUser.username ? `@${tgUser.username}` : '',
      lang: tgUser.language_code || ''
    };
  }

  // 2) Явный dev-параметр в URL (?devUser=...) для локального тестирования нескольких вкладок
  try {
    const qs = new URLSearchParams(window.location.search);
    const qUser = (qs.get('devUser') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    const qName = (qs.get('devName') || '').trim().slice(0, 22);
    if (qUser) {
      sessionStorage.setItem('valley_dev_user', qUser);
      if (qName) sessionStorage.setItem('valley_dev_name', qName);
      return {
        mode: 'dev',
        isTelegram: false,
        isGuest: false,
        userId: qUser,
        telegramId: '',
        initData: '',
        tgUser: null,
        name: qName || qUser,
        username: '',
        lang: ''
      };
    }
    const ssUser = (sessionStorage.getItem('valley_dev_user') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    const ssName = (sessionStorage.getItem('valley_dev_name') || '').trim().slice(0, 22);
    if (ssUser) {
      return {
        mode: 'dev',
        isTelegram: false,
        isGuest: false,
        userId: ssUser,
        telegramId: '',
        initData: '',
        tgUser: null,
        name: ssName || ssUser,
        username: '',
        lang: ''
      };
    }
  } catch (e) {}

  // 3) Обычный браузер вне Telegram: уникальный случайный guest_<uuid> в localStorage
  const guestId = getOrCreateGuestUserId();
  return {
    mode: 'guest',
    isTelegram: false,
    isGuest: true,
    userId: guestId,
    telegramId: '',
    initData: '',
    tgUser: null,
    name: 'Герой',
    username: '',
    lang: ''
  };
}
const TG_PLATFORM = String(getTelegramWebApp()?.platform || '').toLowerCase();
const IS_MOBILE_DEVICE = ['ios', 'android', 'android_x'].includes(TG_PLATFORM) ||
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') ||
  (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) <= 950);

if (IS_MOBILE_DEVICE) {
  document.body.classList.add('is-mobile');
} else {
  document.body.classList.add('is-desktop-pc');
}

function syncTelegramSafeAreas() {
  const webApp = getTelegramWebApp();
  const safe = webApp?.safeAreaInset || {};
  const contentSafe = webApp?.contentSafeAreaInset || {};
  const top = (safe.top || 0) + (contentSafe.top || 0);
  const bottom = (safe.bottom || 0) + (contentSafe.bottom || 0);
  const left = (safe.left || 0) + (contentSafe.left || 0);
  const right = (safe.right || 0) + (contentSafe.right || 0);

  const root = document.documentElement;
  root.style.setProperty('--tg-safe-top', `${top}px`);
  root.style.setProperty('--tg-safe-bottom', `${bottom}px`);
  root.style.setProperty('--tg-safe-left', `${left}px`);
  root.style.setProperty('--tg-safe-right', `${right}px`);
}

function initTelegramFullscreen() {
  const webApp = getTelegramWebApp();
  syncTelegramSafeAreas();
  if (!webApp) return;
  try {
    webApp.ready();
    webApp.expand();
    if (typeof webApp.requestFullscreen === 'function' && typeof webApp.isVersionAtLeast === 'function' && webApp.isVersionAtLeast('8.0')) {
      const p = webApp.requestFullscreen();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    if (typeof webApp.disableVerticalSwipes === 'function' && typeof webApp.isVersionAtLeast === 'function' && webApp.isVersionAtLeast('7.7')) {
      webApp.disableVerticalSwipes();
    }
    if (typeof webApp.onEvent === 'function') {
      webApp.onEvent('safeAreaChanged', syncTelegramSafeAreas);
      webApp.onEvent('contentSafeAreaChanged', syncTelegramSafeAreas);
      webApp.onEvent('viewportChanged', syncTelegramSafeAreas);
    }
  } catch (e) {}
}
initTelegramFullscreen();
window.addEventListener('load', () => {
  initTelegramFullscreen();
  syncTelegramSafeAreas();
});

// Автономный мост для работы как локально без сервера, так и с опциональным бэкендом/Telegram API
const BackendBridge = {
  getApiBase() {
    if (window.VALLEY_API_URL) return String(window.VALLEY_API_URL).replace(/\/+$/, '');
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('api');
      if (q) return q.replace(/\/+$/, '');
    } catch (e) {}
    return '';
  },
  isOnlineApiConfigured() {
    return Boolean(this.getApiBase());
  },
  async request(path, payload = null) {
    const base = this.getApiBase();
    if (!base) return null;
    try {
      const webApp = getTelegramWebApp();
      const headers = { 'Content-Type': 'application/json' };
      if (webApp?.initData) headers['X-Telegram-Init-Data'] = webApp.initData;
      const res = await fetch(`${base}${path}`, {
        method: payload ? 'POST' : 'GET',
        headers,
        body: payload ? JSON.stringify(payload) : undefined
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      return null;
    }
  },
  async purchaseStarsItem(itemId, starsCost) {
    const webApp = getTelegramWebApp();
    if (this.isOnlineApiConfigured() && webApp && typeof webApp.openInvoice === 'function') {
      const data = await this.request('/api/stars/invoice', { itemId, stars: starsCost });
      if (data && data.invoiceUrl) {
        return new Promise(resolve => {
          webApp.openInvoice(data.invoiceUrl, status => resolve({ mode: 'live', paid: status === 'paid' }));
        });
      }
    }
    return { mode: 'test', paid: true };
  },
  syncSave(payload) {
    if (!this.isOnlineApiConfigured()) return;
    this.request('/api/save', payload).catch(() => {});
  }
};

let manualOrientationMode = 'auto';
function syncDeviceOrientation() {
  if (!IS_MOBILE_DEVICE) {
    document.body.classList.remove('force-landscape');
    return;
  }
  const isPortrait = window.innerHeight > window.innerWidth;
  if (manualOrientationMode === 'landscape') document.body.classList.add('force-landscape');
  else if (manualOrientationMode === 'portrait') document.body.classList.remove('force-landscape');
  else document.body.classList.toggle('force-landscape', isPortrait);
}
function toggleOrientationMode() {
  if (!IS_MOBILE_DEVICE) return;
  manualOrientationMode = manualOrientationMode === 'landscape' ? 'portrait' : 'landscape';
  syncDeviceOrientation();
  if (typeof resizeCanvas === 'function') resizeCanvas();
}
syncDeviceOrientation();

const TILE_W = 56;
const TILE_H = 44;

// =========================================================================
// 1. ТОЧНАЯ КАРТА ФАЙЛОВ ИЗ ВАШЕЙ ПАПКИ assets/
// =========================================================================
const SPRITE_PATHS = {
  // Земля и ландшафт
  grass_one: 'assets/grass_one.png',
  grass_two: 'assets/grass_two.png',
  grass_three: 'assets/grass_three.png',
  cobblestones_one: 'assets/cobblestones_one.png',
  cobblestones_two: 'assets/cobblestones_two.png',
  water: 'assets/water.png',
  water_lily: 'assets/water_lily.png',
  ground_for_garden: 'assets/ground_for_garden.png',
  snow_one: 'assets/snow_one.png',
  snow_two: 'assets/snow_two.png',
  sand_one: 'assets/sand_one.png',
  sand_two: 'assets/sand_two.png',
  land_mine_one: 'assets/land_mine_one.png',
  land_mine_two: 'assets/land_mine_two.png',
  wooden_floor: 'assets/wooden_floor.png',
  rails: 'assets/rails.png',
  rails_turn: 'assets/rails_turn.png',

  // Овраги
  ravine_grass_one_vertical: 'assets/ravine_grass_one_vertical.png',
  ravine_grass_two_vertical: 'assets/ravine_grass_two_vertical.png',
  ravine_fork_left_grass_vertical: 'assets/ravine_fork_left_grass_vertical.png',
  end_ravine_grass_vertical_down: 'assets/end_ravine_grass_vertical_down.png',

  ravine_land_one_vertical: 'assets/ravine_land_one_vertical.png',
  ravine_land_two_vertical: 'assets/ravine_land_two_vertical.png',
  ravine_fork_left_land_vertical: 'assets/ravine_fork_left_land_vertical.png',
  end_ravine_land_vertical_down: 'assets/end_ravine_land_vertical_down.png',

  ravine_winter_one_vertical: 'assets/ravine_winter_one_vertical.png',
  ravine_winter_two_vertical: 'assets/ravine_winter_two_vertical.png',
  ravine_fork_right_snow_vertical: 'assets/ravine_fork_right_snow_vertical.png',
  end_ravine_snow_vertical_down: 'assets/end_ravine_snow_vertical_down.png',

  // Персонажи, NPC и гарнизон
  main_character: 'assets/main_character.png',
  dealer: 'assets/dealer.png',
  doctor: 'assets/doctor.png',
  blacksmith: 'assets/blacksmith.png',
  miner: 'assets/miner.png',
  forester: 'assets/forester.png',
  wandering_merchant: 'assets/wandering_merchant.png',
  merchant_boat: 'assets/merchant_boat.png',
  player_boat: 'assets/player_boat.png',
  warrior: 'assets/warrior.png',
  elite_guard: 'assets/elite_guard.png',
  elite_warrior: 'assets/elite_warrior.png',

  // Воины и вожди племён
  forest_warrior_one: 'assets/forest_warrior_one.png',
  forest_warrior_two: 'assets/forest_warrior_two.png',
  forest_warrior_boss: 'assets/forest_warrior_boss.png',
  snow_warrior_one: 'assets/snow_warrior_one.png',
  snow_warrior_two: 'assets/snow_warrior_two.png',
  snow_warrior_boss: 'assets/snow_warrior_boss.png',
  jungle_warrior_one: 'assets/jungle_warrior_one.png',
  jungle_warrior_two: 'assets/jungle_warrior_two.png',
  jungle_warrior_boss: 'assets/jungle_warrior_boss.png',
  desert_warrior_one: 'assets/desert_warrior_one.png',
  desert_warrior_two: 'assets/desert_warrior_two.png',
  desert_warrior_boss: 'assets/desert_warrior_boss.png',

  // Монстры, животные, питомцы и скакуны
  cave_spider: 'assets/cave_spider.png',
  stone_golem: 'assets/stone_golem.png',
  scorpion: 'assets/scorpion.png',
  cow: 'assets/cow.png',
  pig: 'assets/pig.png',
  deer: 'assets/deer.png',
  wild_boar: 'assets/wild_boar.png',
  polar_bear: 'assets/polar_bear.png',
  tiger: 'assets/tiger.png',
  camel: 'assets/camel.png',
  horse_fast: 'assets/horse_fast.png',
  horse_war: 'assets/horse_war.png',
  snow_elk_mount: 'assets/snow_elk_mount.png',
  fire_stallion_mount: 'assets/fire_stallion_mount.png',
  white_wolf_mount: 'assets/white_wolf_mount.png',
  wolf_pet: 'assets/wolf_pet.png',
  arctic_fox_pet: 'assets/arctic_fox_pet.png',
  firefly_pet: 'assets/firefly_pet.png',

  // Городские постройки и утварь
  characters_hut: 'assets/characters_hut.png',
  farmers_hut: 'assets/farmers_hut.png',
  foresters_hut: 'assets/foresters_hut.png',
  hunters_hut: 'assets/hunters_hut.png',
  shop: 'assets/shop.png',
  forge: 'assets/forge.png',
  hospital: 'assets/hospital.png',
  tavern: 'assets/tavern.png',
  tower: 'assets/tower.png',
  water_mill: 'assets/water_mill.png',
  stable: 'assets/stable.png',
  mine: 'assets/mine.png',
  ancient_altar: 'assets/ancient_altar.png',
  bulletin_board: 'assets/bulletin_board.png',
  loot_storage: 'assets/loot_storage.png',
  feeding_trough: 'assets/feeding_trough.png',
  wooden_bridge: 'assets/wooden_bridge.png',
  vertical_wooden_fence: 'assets/vertical_wooden_fence.png',
  vertical_stone_fence: 'assets/vertical_stone_fence.png',
  vertical_green_fence: 'assets/vertical_green_fence.png',
  horizontal_wooden_fence: 'assets/horizontal_wooden_fence.png',
  horizontal_stone_fence: 'assets/horizontal_stone_fence.png',
  horizontal_green_fence: 'assets/horizontal_green_fence.png',
  chest: 'assets/chest.png',
  rare_chest: 'assets/rare_chest.png',
  bed: 'assets/bed.png',
  elevator: 'assets/elevator.png',
  cargo_trolley: 'assets/cargo_trolley.png',
  trolley: 'assets/trolley.png',
  totem: 'assets/totem.png',
  treasure_spot: 'assets/treasure_spot.png',

  // Постройки племён и особые здания биомов
  forest_tribe_camp: 'assets/forest_tribe_camp.png',
  snow_tribe_camp: 'assets/snow_tribe_camp.png',
  jungle_tribe_camp: 'assets/jungle_tribe_camp.png',
  desert_tribe_camp: 'assets/desert_tribe_camp.png',
  shop_forest: 'assets/shop_forest.png',
  shop_winter: 'assets/shop_winter.png',
  shop_jungle: 'assets/shop_jungle.png',
  shop_desert: 'assets/shop_desert.png',
  hospital_forest: 'assets/hospital_forest.png',
  hospital_winter: 'assets/hospital_winter.png',
  hospital_jungle: 'assets/hospital_jungle.png',
  hospital_desert: 'assets/hospital_desert.png',
  tower_forest: 'assets/tower_forest.png',
  tower_winter: 'assets/tower_winter.png',
  tower_jungle: 'assets/tower_jungle.png',
  tower_desert: 'assets/tower_desert.png',
  mine_forest: 'assets/mine_forest.png',
  mine_winter: 'assets/mine_winter.png',
  mine_jungle: 'assets/mine_jungle.png',
  mine_desert: 'assets/mine_desert.png',
  loot_storage_forest: 'assets/loot_storage_forest.png',
  loot_storage_winter: 'assets/loot_storage_winter.png',
  loot_storage_jungle: 'assets/loot_storage_jungle.png',
  loot_storage_desert: 'assets/loot_storage_desert.png',
  great_pyramid: 'assets/great_pyramid.png',
  caravaneers_tent: 'assets/caravaneers_tent.png',
  ice_citadel: 'assets/ice_citadel.png',
  shamans_hut: 'assets/shamans_hut.png',
  ancient_jungle_temple: 'assets/ancient_jungle_temple.png',

  // Интерьеры (точные имена из assets)
  characters_hut_interior: 'assets/characters_hut_interior.png',
  farmers_hut_interior: 'assets/farmers_hut_interior.png',
  foresters_hut_interior: 'assets/foresters_hut_interior.png',
  hunters_hut_interior: 'assets/hunters_hut_interior.png',
  forge_interior: 'assets/forge_interior.png',
  hospital_interior: 'assets/hospital_interior.png',
  tavern_interior: 'assets/tavern_interior.png',
  tower_interior: 'assets/tower_interior.png',
  great_pyramid_interior: 'assets/great_pyramid_interior.png',
  caravaneers_tent_interior: 'assets/caravaneers_tent_interior.png',
  ice_citadel_interior: 'assets/ice_citadel_interior.png',
  shamans_hut_interior: 'assets/shamans_hut_interior.png',
  ancient_jungle_interior: 'assets/ancient_jungle_interior.png',

  // Деревья, руды и грядки
  oak_young: 'assets/oak_young.png',
  oak_old: 'assets/oak_old.png',
  pine_young: 'assets/pine_young.png',
  pine_old: 'assets/pine_old.png',
  winter_pine_young: 'assets/winter_pine_young.png',
  winter_pine_old: 'assets/winter_pine_old.png',
  palm_young: 'assets/palm_young.png',
  palm_old: 'assets/palm_old.png',
  cactus_young: 'assets/cactus_young.png',
  cactus_old: 'assets/cactus_old.png',
  berry_bush: 'assets/berry_bush.png',
  bush: 'assets/bush.png',
  stone: 'assets/stone.png',
  coal_ore: 'assets/coal_ore.png',
  iron_ore: 'assets/iron_ore.png',
  gold_ore: 'assets/gold_ore.png',
  obsidian_ore: 'assets/obsidian_ore.png',
  diamond_ore: 'assets/diamond_ore.png',
  ruby_ore: 'assets/ruby_ore.png',
  mithril_ore: 'assets/mithril_ore.png',

  wheat_sprout_initial_stage: 'assets/wheat_sprout_initial_stage.png',
  wheat_sprout_intermediate_stage: 'assets/wheat_sprout_intermediate_stage.png',
  wheat_sprout_final_stage: 'assets/wheat_sprout_final_stage.png',
  carrot_sprout_initial_stage: 'assets/carrot_sprout_initial_stage.png',
  carrot_sprout_intermediate_stage: 'assets/carrot_sprout_intermediate_stage.png',
  carrot_sprout_final_stage: 'assets/carrot_sprout_final_stage.png',
  pumpking_sprout_initial_stage: 'assets/pumpking_sprout_initial_stage.png',
  pumpkin_sprout_intermediate_stage: 'assets/pumpkin_sprout_intermediate_stage.png',
  pumpkin_sprout_final_stage: 'assets/pumpkin_sprout_final_stage.png',
  strawberry_sprout_initial_stage: 'assets/strawberry_sprout_initial_stage.png',
  strawberry_sprout_intermediate_stage: 'assets/strawberry_sprout_intermediate_stage.png',
  strawberry_sprout_final_stage: 'assets/strawberry_sprout_final_stage.png',
  potato_sprout_initial_stage: 'assets/potato_sprout_initial_stage.png',
  potato_sprout_intermediate_stage: 'assets/potato_sprout_intermediate_stage.png',
  potato_sprout_final_stage: 'assets/potato_sprout_final_stage.png',

  // Иконки инвентаря, инструментов, еды, брони и Лавки
  axe_inventory: 'assets/axe_inventory.png',
  pickaxe_inventory: 'assets/pickaxe_inventory.png',
  sword_inventory: 'assets/sword_inventory.png',
  shovel_inventory: 'assets/shovel_inventory.png',
  hoe_inventory: 'assets/hoe_inventory.png',
  bow_inventory: 'assets/bow_inventory.png',
  arrows_inventory: 'assets/arrows_inventory.png',
  fishing_rod_inventory: 'assets/fishing_rod_inventory.png',
  diamond_obsidian_pickaxe: 'assets/diamond_obsidian_pickaxe.png',
  chieftains_mithril_blade: 'assets/chieftains_mithril_blade.png',
  torch: 'assets/torch.png',
  torch_inventory: 'assets/torch_inventory.png',
  medkit_inventory: 'assets/medkit_inventory.png',
  fence_inventory: 'assets/fence_inventory.png',
  chest_inventory: 'assets/chest_inventory.png',
  treasure_map_inventory: 'assets/treasure_map_inventory.png',

  wheat_seeds_inventory: 'assets/wheat_seeds_inventory.png',
  carrot_seeds_inventory: 'assets/carrot_seeds_inventory.png',
  pumpkin_seeds_inventory: 'assets/pumpkin_seeds_inventory.png',
  strawberry_seeds_inventory: 'assets/strawberry_seeds_inventory.png',
  potato_seeds_inventory: 'assets/potato_seeds_inventory.png',
  berry_bush_seeds_inventory: 'assets/berry_bush_seeds_inventory.png',
  oak_sprout_inventory: 'assets/oak_sprout_inventory.png',
  pine_sprout_inventory: 'assets/pine_sprout_inventory.png',
  winter_pine_sprout_inventory: 'assets/winter_pine_sprout_inventory.png',
  palm_sprout_inventory: 'assets/palm_sprout_inventory.png',

  fresh_bread: 'assets/fresh_bread.png',
  fried_steak: 'assets/fried_steak.png',
  cheese_inventory: 'assets/cheese_inventory.png',
  meat_with_carrots_inventory: 'assets/meat_with_carrots_inventory.png',
  pumpkin_soup_inventory: 'assets/pumpkin_soup_inventory.png',
  strawberry_pie_inventory: 'assets/strawberry_pie_inventory.png',
  cooked_fish_inventory: 'assets/cooked_fish_inventory.png',
  raw_fish_inventory: 'assets/raw_fish_inventory.png',
  milk_inventory: 'assets/milk_inventory.png',
  truffle_inventory: 'assets/truffle_inventory.png',

  iron_armor_inventory: 'assets/iron_armor_inventory.png',
  obsidian_armor_inventory: 'assets/obsidian_armor_inventory.png',
  mithril_armor_inventory: 'assets/mithril_armor_inventory.png',

  explorers_kit_inventory: 'assets/explorers_kit_inventory.png',
  return_stone: 'assets/return_stone.png',
  double_loot_icon: 'assets/double_loot_icon.png',
  chest_of_mithril: 'assets/chest_of_mithril.png',
  rulers_treasury: 'assets/rulers_treasury.png',

  relic_ice: 'assets/relic_ice.png',
  relic_jungle: 'assets/relic_jungle.png',
  relic_desert: 'assets/relic_desert.png',
  relic_mine: 'assets/relic_mine.png',
  present_icon: 'assets/present_icon.png',
  resource_exchange_icon: 'assets/resource_exchange_icon.png',
  experience_exchange_icon: 'assets/experience_exchange_icon.png',
  declaration_war_icon: 'assets/declaration_war_icon.png',

  // UI-иконки и элементы управления (полная регистрация всех ассетов)
  download_icon: 'assets/download_icon.png',
  health_icon: 'assets/health_icon.png',
  hunger_icon: 'assets/hunger_icon.png',
  joystick_base: 'assets/joystick_base.png',
  joystick_knob: 'assets/joystick_knob.png',
  jump_button: 'assets/jump_button.png',
  minimap_border: 'assets/minimap_border.png',
  music_icon: 'assets/music_icon.png',
  reset_icon: 'assets/reset_icon.png',
  satiety_icon: 'assets/satiety_icon.png',
  save_icon: 'assets/save_icon.png',
  screen_rotation_icon: 'assets/screen_rotation_icon.png',
  settings_icon: 'assets/settings_icon.png',
  sound_icon: 'assets/sound_icon.png',
  turn_icon: 'assets/turn_icon.png',
  war_icon: 'assets/war_icon.png',
  weather_icon: 'assets/weather_icon.png',

  // Новые постройки базы выживания (Печь ур. 1–10, обледенение, ловушки и слоты)
  furnace_lv1: 'assets/furnace_lv1.png',
  furnace_lv2: 'assets/furnace_lv2.png',
  furnace_lv3: 'assets/furnace_lv3.png',
  furnace_lv4: 'assets/furnace_lv4.png',
  furnace_lv5: 'assets/furnace_lv5.png',
  furnace_lv6: 'assets/furnace_lv6.png',
  furnace_lv7: 'assets/furnace_lv7.png',
  furnace_lv8: 'assets/furnace_lv8.png',
  furnace_lv9: 'assets/furnace_lv9.png',
  furnace_lv10: 'assets/furnace_lv10.png',
  furnace_frozen: 'assets/furnace_lv1.png',
  base_mine_lv1: 'assets/base_mine_lv1.png',
  base_mine_lv2: 'assets/base_mine_lv2.png',
  base_mine_lv3: 'assets/base_mine_lv3.png',
  base_shop_lv1: 'assets/base_shop_lv1.png',
  base_shop_lv2: 'assets/base_shop_lv2.png',
  base_shop_lv3: 'assets/base_shop_lv3.png',
  warehouse_lv1: 'assets/warehouse_lv1.png',
  warehouse_lv2: 'assets/warehouse_lv2.png',
  warehouse_lv3: 'assets/warehouse_lv3.png',
  workshop_lv1: 'assets/workshop_lv1.png',
  workshop_lv2: 'assets/workshop_lv2.png',
  workshop_lv3: 'assets/workshop_lv3.png',
  barracks_lv1: 'assets/barracks_lv1.png',
  barracks_lv2: 'assets/barracks_lv2.png',
  barracks_lv3: 'assets/barracks_lv3.png',
  hangar_lv1: 'assets/hangar_lv1.png',
  hangar_lv2: 'assets/hangar_lv2.png',
  hangar_lv3: 'assets/hangar_lv3.png',
  trap_spikes: 'assets/trap_spikes.png',
  trap_minefield: 'assets/trap_minefield.png',
  trap_turret_lv1: 'assets/trap_turret_lv1.png',
  trap_turret_lv2: 'assets/trap_turret_lv2.png',
  trap_turret_lv3: 'assets/trap_turret_lv3.png',
  build_slot_empty: 'assets/build_slot_empty.png',
  build_slot_locked: 'assets/build_slot_locked.png',
  build_scaffold: 'assets/build_scaffold.png',

  // Военные юниты (3 класса + анимации движения/атаки/урона), мародёры, иконки и интерьеры
  unit_infantry: 'assets/unit_infantry.png',
  unit_infantry_atk: 'assets/unit_infantry_atk.png',
  unit_infantry_hurt: 'assets/unit_infantry_hurt.png',
  unit_archer: 'assets/unit_archer.png',
  unit_archer_atk: 'assets/unit_archer_atk.png',
  unit_archer_hurt: 'assets/unit_archer_hurt.png',
  unit_armored_car: 'assets/unit_armored_car.png',
  unit_armored_car_atk: 'assets/unit_armored_car_atk.png',
  unit_armored_car_hurt: 'assets/unit_armored_car_hurt.png',
  marauder_raider: 'assets/marauder_raider.png',
  marauder_boss: 'assets/marauder_boss.png',
  steel_ingot_icon: 'assets/steel_ingot_icon.png',
  parts_gear_icon: 'assets/parts_gear_icon.png',
  provisions_crate_icon: 'assets/provisions_crate_icon.png',
  speedup_clock_icon: 'assets/speedup_clock_icon.png',
  blueprint_icon: 'assets/blueprint_icon.png',
  barracks_interior: 'assets/barracks_interior.png',
  hangar_interior: 'assets/hangar_interior.png',
  warehouse_interior: 'assets/warehouse_interior.png',
  mine_seamless_floor: 'assets/mine_seamless_floor.png',
  world_boss_leviathan: 'assets/world_boss_leviathan.png',

  // === АКТУАЛЬНЫЕ АССЕТЫ ЭНДГЕЙМА И ПЕЧИ УР. 1–10 ===
  furnace_lvl_1: 'assets/furnace_lv1.png',
  furnace_lvl_2: 'assets/furnace_lv2.png',
  furnace_lvl_3: 'assets/furnace_lv3.png',
  furnace_lvl_4: 'assets/furnace_lv4.png',
  furnace_lvl_5: 'assets/furnace_lv5.png',
  furnace_lvl_6: 'assets/furnace_lv6.png',
  furnace_lvl_7: 'assets/furnace_lv7.png',
  furnace_lvl_8: 'assets/furnace_lv8.png',
  furnace_lvl_9: 'assets/furnace_lv9.png',
  furnace_lvl_10: 'assets/furnace_lv10.png',
  furnace_tempered_aura: 'assets/furnace_tempered_aura.png',
  energy_crystal_icon: 'assets/energy_crystal_icon.png',
  valley_blueprint_icon: 'assets/valley_blueprint_icon.png',
  speedup_5m_icon: 'assets/speedup_5m_icon.png',
  speedup_15m_icon: 'assets/speedup_15m_icon.png',
  speedup_1h_icon: 'assets/speedup_1h_icon.png',
  speedup_4h_icon: 'assets/speedup_4h_icon.png',
  mine_rock_pile: 'assets/mine_rock_pile.png',
  mine_crystal_vein: 'assets/mine_crystal_vein.png',
  mine_boss_marauder: 'assets/mine_boss_marauder.png',
  auto_drill_rig: 'assets/auto_drill_rig.png',
  drill_energy_icon: 'assets/drill_energy_icon.png',
  tech_archive_building: 'assets/tech_archive_building.png',
  tech_branch_economy: 'assets/tech_branch_economy.png',
  tech_branch_engineering: 'assets/tech_branch_engineering.png',
  tech_branch_military: 'assets/tech_branch_military.png',
  tier_rank_1: 'assets/tier_rank_1.png',
  tier_rank_2: 'assets/tier_rank_2.png',
  tier_rank_3: 'assets/tier_rank_3.png',
  tier_rank_4: 'assets/tier_rank_4.png',
  tier_rank_5: 'assets/tier_rank_5.png',
  citadel_fortress: 'assets/citadel_fortress.png',
  clan_castle: 'assets/clan_castle.png',
  guardian_crown_badge: 'assets/guardian_crown_badge.png',

  // === V16: ЭКОНОМИКА БИОМОВ, КРАФТ, КУЛИНАРИЯ, АЛХИМИЧЕСКАЯ ЛАБОРАТОРИЯ И ЗЕЛЬЯ ===
  building_alchemy_lab: 'assets/building_alchemy_lab.png',
  building_alchemy_lab_damaged: 'assets/building_alchemy_lab_damaged.png',
  alchemy_lab_interior: 'assets/alchemy_lab_interior.png',
  res_quartz_sand: 'assets/res_quartz_sand.png',
  res_cactus_juice: 'assets/res_cactus_juice.png',
  res_frost_crystal: 'assets/res_frost_crystal.png',
  res_medicinal_herbs: 'assets/res_medicinal_herbs.png',
  res_tree_resin: 'assets/res_tree_resin.png',
  res_plant_fiber: 'assets/res_plant_fiber.png',
  mat_glass: 'assets/mat_glass.png',
  mat_rope: 'assets/mat_rope.png',
  mat_tanned_leather: 'assets/mat_tanned_leather.png',
  craft_reinforced_backpack: 'assets/craft_reinforced_backpack.png',
  craft_horse_saddle: 'assets/craft_horse_saddle.png',
  craft_composite_bow: 'assets/craft_composite_bow.png',
  food_hearty_stew: 'assets/food_hearty_stew.png',
  food_berry_pie: 'assets/food_berry_pie.png',
  item_repair_kit: 'assets/item_repair_kit.png',
  ammo_fire_arrows: 'assets/ammo_fire_arrows.png',
  potion_energy_brew: 'assets/potion_energy_brew.png',
  potion_healing_elixir: 'assets/potion_healing_elixir.png',
  potion_frost_shield: 'assets/potion_frost_shield.png',
  potion_stone_skin: 'assets/potion_stone_skin.png',

  // === V17: ОЖИВЛЕНИЕ МИРА, СОБЫТИЯ, ЛЕЙКА, ВЛАЖНАЯ ПОЧВА, ЧАСТИЦЫ И СОЦИАЛ ===
  ambient_bird_fly_1: 'assets/ambient_bird_fly_1.png',
  ambient_bird_fly_2: 'assets/ambient_bird_fly_2.png',
  ambient_firefly: 'assets/ambient_firefly.png',
  smoke_puff: 'assets/smoke_puff.png',
  event_broken_wagon: 'assets/event_broken_wagon.png',
  event_wagon_chest: 'assets/event_wagon_chest.png',
  event_meteorite_crater: 'assets/event_meteorite_crater.png',
  event_meteorite_ore: 'assets/event_meteorite_ore.png',
  npc_wandering_merchant: 'assets/npc_wandering_merchant.png',
  event_wandering_tent: 'assets/event_wandering_tent.png',
  icon_base_like: 'assets/icon_base_like.png',
  icon_gift_box: 'assets/icon_gift_box.png',
  wood_chip_particle: 'assets/wood_chip_particle.png',
  stone_spark_particle: 'assets/stone_spark_particle.png',
  horse_dust_particle: 'assets/horse_dust_particle.png',
  tool_watering_can: 'assets/tool_watering_can.png',
  wet_soil_overlay: 'assets/wet_soil_overlay.png',

  // === V18: МОНЕТЫ ДОЛИНЫ, ЧЕКАНКА, ЛАРЕЦ, PAPER DOLL И ПОЛНАЯ КАРТА ПОВРЕЖДЁННЫХ ЗДАНИЙ ===
  mat_gold_ingot: 'assets/mat_gold_ingot.png',
  res_gold_ore: 'assets/gold_ore.png',
  building_coin_press: 'assets/building_coin_press.png',
  building_coin_press_damaged: 'assets/building_coin_press_damaged.png',
  currency_valley_coin: 'assets/currency_valley_coin.png',
  item_collectors_chest: 'assets/item_collectors_chest.png',
  item_coin_pouch: 'assets/item_coin_pouch.png',
  horse_skin_black: 'assets/horse_skin_black.png',
  horse_skin_white: 'assets/horse_skin_white.png',
  decor_fountain: 'assets/decor_fountain.png',
  decor_statue: 'assets/decor_statue.png',
  seed_golden_apple: 'assets/seed_golden_apple.png',
  equip_armor_leather: 'assets/equip_armor_leather.png',
  equip_armor_iron: 'assets/equip_armor_iron.png',
  equip_armor_mithril: 'assets/equip_armor_mithril.png',
  equip_helmet_leather: 'assets/equip_helmet_leather.png',
  equip_helmet_iron: 'assets/equip_helmet_iron.png',
  equip_helmet_mithril: 'assets/equip_helmet_mithril.png',
  equip_horse_saddle: 'assets/equip_horse_saddle.png',
  equip_horse_armor_iron: 'assets/equip_horse_armor_iron.png',
  equip_horse_armor_mithril: 'assets/equip_horse_armor_mithril.png',
  furnace_tempered_aura_damaged: 'assets/furnace_tempered_aura_damaged.png',

  // Все 50 текстур повреждённых зданий (*_damaged.png)
  auto_drill_rig_damaged: 'assets/auto_drill_rig_damaged.png',
  barracks_lv1_damaged: 'assets/barracks_lv1_damaged.png',
  barracks_lv2_damaged: 'assets/barracks_lv2_damaged.png',
  barracks_lv3_damaged: 'assets/barracks_lv3_damaged.png',
  base_mine_lv1_damaged: 'assets/base_mine_lv1_damaged.png',
  base_mine_lv2_damaged: 'assets/base_mine_lv2_damaged.png',
  base_mine_lv3_damaged: 'assets/base_mine_lv3_damaged.png',
  base_shop_lv1_damaged: 'assets/base_shop_lv1_damaged.png',
  base_shop_lv2_damaged: 'assets/base_shop_lv2_damaged.png',
  base_shop_lv3_damaged: 'assets/base_shop_lv3_damaged.png',
  bulletin_board_damaged: 'assets/bulletin_board_damaged.png',
  characters_hut_damaged: 'assets/characters_hut_damaged.png',
  clan_castle_damaged: 'assets/clan_castle_damaged.png',
  farmers_hut_damaged: 'assets/farmers_hut_damaged.png',
  foresters_hut_damaged: 'assets/foresters_hut_damaged.png',
  forge_damaged: 'assets/forge_damaged.png',
  furnace_lv1_damaged: 'assets/furnace_lv1_damaged.png',
  furnace_lv2_damaged: 'assets/furnace_lv2_damaged.png',
  furnace_lv3_damaged: 'assets/furnace_lv3_damaged.png',
  furnace_lv4_damaged: 'assets/furnace_lv4_damaged.png',
  furnace_lv5_damaged: 'assets/furnace_lv5_damaged.png',
  furnace_lv6_damaged: 'assets/furnace_lv6_damaged.png',
  furnace_lv7_damaged: 'assets/furnace_lv7_damaged.png',
  furnace_lv8_damaged: 'assets/furnace_lv8_damaged.png',
  furnace_lv9_damaged: 'assets/furnace_lv9_damaged.png',
  furnace_lv10_damaged: 'assets/furnace_lv10_damaged.png',
  furnace_lvl_1_damaged: 'assets/furnace_lv1_damaged.png',
  furnace_lvl_2_damaged: 'assets/furnace_lv2_damaged.png',
  furnace_lvl_3_damaged: 'assets/furnace_lv3_damaged.png',
  furnace_lvl_4_damaged: 'assets/furnace_lv4_damaged.png',
  furnace_lvl_5_damaged: 'assets/furnace_lv5_damaged.png',
  furnace_lvl_6_damaged: 'assets/furnace_lv6_damaged.png',
  furnace_lvl_7_damaged: 'assets/furnace_lv7_damaged.png',
  furnace_lvl_8_damaged: 'assets/furnace_lv8_damaged.png',
  furnace_lvl_9_damaged: 'assets/furnace_lv9_damaged.png',
  furnace_lvl_10_damaged: 'assets/furnace_lv10_damaged.png',
  hangar_lv1_damaged: 'assets/hangar_lv1_damaged.png',
  hangar_lv2_damaged: 'assets/hangar_lv2_damaged.png',
  hangar_lv3_damaged: 'assets/hangar_lv3_damaged.png',
  hospital_damaged: 'assets/hospital_damaged.png',
  loot_storage_damaged: 'assets/loot_storage_damaged.png',
  shop_damaged: 'assets/shop_damaged.png',
  stable_damaged: 'assets/stable_damaged.png',
  tech_archive_building_damaged: 'assets/tech_archive_building_damaged.png',
  tower_damaged: 'assets/tower_damaged.png',
  trap_minefield_damaged: 'assets/trap_minefield_damaged.png',
  trap_spikes_damaged: 'assets/trap_spikes_damaged.png',
  trap_turret_lv1_damaged: 'assets/trap_turret_lv1_damaged.png',
  trap_turret_lv2_damaged: 'assets/trap_turret_lv2_damaged.png',
  trap_turret_lv3_damaged: 'assets/trap_turret_lv3_damaged.png',
  warehouse_lv1_damaged: 'assets/warehouse_lv1_damaged.png',
  warehouse_lv2_damaged: 'assets/warehouse_lv2_damaged.png',
  warehouse_lv3_damaged: 'assets/warehouse_lv3_damaged.png',
  water_mill_damaged: 'assets/water_mill_damaged.png',
  workshop_lv1_damaged: 'assets/workshop_lv1_damaged.png',
  workshop_lv2_damaged: 'assets/workshop_lv2_damaged.png',
  workshop_lv3_damaged: 'assets/workshop_lv3_damaged.png'
};

// Все эндгейм-текстуры и Печь ур. 1–10 уже добавлены в assets/ (фолбэк пуст, грузим напрямую)
const FUTURE_SPRITE_FALLBACKS = {};
const ASSET_CACHE_VER = '18';

function resolveSpriteKey(rawName) {
  const aliased = ICON_ALIASES[rawName] || rawName;
  if (FUTURE_SPRITE_FALLBACKS[aliased]) {
    const fileName = (SPRITE_PATHS[aliased] || '').split('/').pop();
    const avail = typeof window !== 'undefined' ? window.AVAILABLE_SERVER_ASSETS : null;
    if (!avail || !fileName || !avail.has(fileName)) {
      return FUTURE_SPRITE_FALLBACKS[aliased];
    }
  }
  return aliased;
}

function refreshFutureSpriteBindings() {
  const avail = typeof window !== 'undefined' ? window.AVAILABLE_SERVER_ASSETS : null;
  if (!avail) return;
  Object.keys(FUTURE_SPRITE_FALLBACKS).forEach(k => {
    const fn = (SPRITE_PATHS[k] || '').split('/').pop();
    if (fn && avail.has(fn)) ensureSpriteLoaded(k, false);
  });
}

// Соответствие ключей ресурсов/предметов реальным файлам в assets
const ICON_ALIASES = {
  wood: 'oak_old',
  stone: 'stone',
  coal: 'coal_ore',
  iron: 'iron_ore',
  steel: 'steel_ingot_icon',
  parts: 'parts_gear_icon',
  provisions: 'provisions_crate_icon',
  speedups: 'speedup_clock_icon',
  blueprints: 'blueprint_icon',
  energy_crystals: 'energy_crystal_icon',
  valley_blueprints: 'valley_blueprint_icon',
  depth_relics: 'relic_mine',
  speedup_5m: 'speedup_5m_icon',
  speedup_15m: 'speedup_15m_icon',
  speedup_1h: 'speedup_1h_icon',
  speedup_4h: 'speedup_4h_icon',
  gold: 'gold_ore',
  obsidian: 'obsidian_ore',
  diamond: 'diamond_ore',
  ruby: 'ruby_ore',
  mithril: 'mithril_ore',
  dirt: 'ground_for_garden',
  sand: 'sand_one',
  seeds: 'wheat_seeds_inventory',
  seed_wheat: 'wheat_seeds_inventory',
  seed_carrot: 'carrot_seeds_inventory',
  seed_pumpkin: 'pumpkin_seeds_inventory',
  seed_strawberry: 'strawberry_seeds_inventory',
  seed_berry: 'berry_bush_seeds_inventory',
  seed_oak: 'oak_sprout_inventory',
  seed_pine: 'pine_sprout_inventory',
  seed_winter_pine: 'winter_pine_sprout_inventory',
  seed_palm: 'palm_sprout_inventory',
  boat_item: 'player_boat',
  wheat: 'wheat_sprout_final_stage',
  carrot: 'carrot_sprout_final_stage',
  pumpkin: 'pumpkin_sprout_final_stage',
  strawberry: 'strawberry_sprout_final_stage',
  milk: 'milk_inventory',
  truffle: 'truffle_inventory',
  rawMeat: 'fried_steak',
  rawFish: 'raw_fish_inventory',
  bread: 'fresh_bread',
  cookedMeat: 'fried_steak',
  cheese: 'cheese_inventory',
  meatCarrots: 'meat_with_carrots_inventory',
  pumpkinSoup: 'pumpkin_soup_inventory',
  strawberryPie: 'strawberry_pie_inventory',
  cookedFish: 'cooked_fish_inventory',
  torches: 'torch_inventory',
  medkits: 'medkit_inventory',
  arrows: 'arrows_inventory',
  hasBow: 'bow_inventory',
  hasFishingRod: 'fishing_rod_inventory',
  fenceItems: 'fence_inventory',
  chestItems: 'chest_inventory',
  treasureMaps: 'treasure_map_inventory',
  hasBoat: 'player_boat',
  fox_pet: 'arctic_fox_pet',
  // V16: ресурсы биомов, материалы, экипировка, кулинария, зелья
  res_quartz_sand: 'res_quartz_sand',
  res_cactus_juice: 'res_cactus_juice',
  res_frost_crystal: 'res_frost_crystal',
  res_medicinal_herbs: 'res_medicinal_herbs',
  res_tree_resin: 'res_tree_resin',
  res_plant_fiber: 'res_plant_fiber',
  res_hide: 'mat_tanned_leather',
  res_berries: 'berry_bush',
  mat_glass: 'mat_glass',
  mat_rope: 'mat_rope',
  mat_tanned_leather: 'mat_tanned_leather',
  craft_reinforced_backpack: 'craft_reinforced_backpack',
  craft_horse_saddle: 'craft_horse_saddle',
  craft_composite_bow: 'craft_composite_bow',
  food_hearty_stew: 'food_hearty_stew',
  food_berry_pie: 'food_berry_pie',
  item_repair_kit: 'item_repair_kit',
  ammo_fire_arrows: 'ammo_fire_arrows',
  potion_energy_brew: 'potion_energy_brew',
  potion_healing_elixir: 'potion_healing_elixir',
  potion_frost_shield: 'potion_frost_shield',
  potion_stone_skin: 'potion_stone_skin',
  alchemy_lab: 'building_alchemy_lab',
  // V18: Монеты Долины, золото, пресс, декор, Paper Doll
  valley_coins: 'currency_valley_coin',
  res_gold_ore: 'gold_ore',
  mat_gold_ingot: 'mat_gold_ingot',
  coin_press: 'building_coin_press',
  seed_golden_apple: 'seed_golden_apple',
  decor_fountain: 'decor_fountain',
  decor_statue: 'decor_statue'
};

const RESOURCE_NAMES = {
  valley_coins: 'Монеты Долины', res_gold_ore: 'Золотая руда', mat_gold_ingot: 'Золотой слиток', seed_golden_apple: 'Семена золотого яблока',
  wood: 'Дерево', stone: 'Камень', coal: 'Уголь', iron: 'Руда', steel: 'Сталь',
  parts: 'Детали', provisions: 'Провизия', speedups: 'Ускорители', blueprints: 'Чертежи', gold: 'Золото',
  energy_crystals: 'Кристаллы энергии', valley_blueprints: 'Чертежи Долины', depth_relics: 'Реликвии глубин',
  speedup_5m: 'Ускоритель -5м', speedup_15m: 'Ускоритель -15м', speedup_1h: 'Ускоритель -1ч', speedup_4h: 'Ускоритель -4ч',
  obsidian: 'Обсидиан', diamond: 'Алмаз', ruby: 'Рубин', mithril: 'Мифрил',
  dirt: 'Земля', sand: 'Песок', seeds: 'Семена пшеницы',
  seed_wheat: 'Семена пшеницы', seed_carrot: 'Семена моркови', seed_pumpkin: 'Семена тыквы',
  seed_strawberry: 'Семена клубники', seed_berry: 'Семена ягод', seed_oak: 'Жёлудь (Дуб)',
  seed_pine: 'Шишка (Сосна)', seed_winter_pine: 'Саженец ели', seed_palm: 'Саженец пальмы',
  boat_item: 'Лодка',
  wheat: 'Пшеница',
  carrot: 'Морковь', pumpkin: 'Тыква', strawberry: 'Клубника', milk: 'Молоко',
  truffle: 'Трюфель', rawMeat: 'Сырое мясо', rawFish: 'Сырая рыба',
  bread: 'Хлеб', cookedMeat: 'Стейк', cheese: 'Сыр', meatCarrots: 'Мясо с морковью',
  pumpkinSoup: 'Тыквенный суп', strawberryPie: 'Клубничный пирог', cookedFish: 'Царская уха',
  torches: 'Факелы', medkits: 'Аптечки', arrows: 'Стрелы', hasBow: 'Боевой Лук',
  hasFishingRod: 'Удочка', fenceItems: 'Забор', chestItems: 'Сундук',
  treasureMaps: 'Карта сокровищ', hasBoat: 'Лодка',
  res_quartz_sand: 'Кварцевый песок', res_cactus_juice: 'Кактусовый сок',
  res_frost_crystal: 'Морозный кристалл', res_medicinal_herbs: 'Целебные травы',
  res_tree_resin: 'Древесная смола', res_plant_fiber: 'Растительное волокно',
  res_hide: 'Шкура зверя', res_berries: 'Лесные ягоды',
  mat_glass: 'Стекло', mat_rope: 'Прочная верёвка', mat_tanned_leather: 'Выделанная кожа',
  food_hearty_stew: 'Сытное рагу', food_berry_pie: 'Ягодный пирог',
  item_repair_kit: 'Ремкомплект', ammo_fire_arrows: 'Огненные стрелы',
  potion_energy_brew: 'Энергетический эликсир', potion_healing_elixir: 'Большое зелье исцеления',
  potion_frost_shield: 'Зелье морозостойкости', potion_stone_skin: 'Зелье каменной кожи'
};

const TERRAIN_SPRITE_PREFIXES = [
  'grass_', 'cobblestones_', 'water', 'ground_for_garden', 'snow_', 'sand_',
  'land_mine_', 'mine_seamless_', 'wooden_floor', 'rails', 'ravine_', 'end_ravine_'
];

// =========================================================================
// НАСТРОЙКИ ГРАФИКИ И ОПТИМИЗАЦИИ ЗАГРУЗКИ (НИЗКАЯ / СРЕДНЯЯ / ХОРОШАЯ)
// =========================================================================
const GFX_STORAGE_KEY = 'valley_chronicles_gfx';
const GRAPHICS_PRESETS = {
  low:    { id: 'low',    maxDpr: 1.0, maxChunks: 24, chunksPerFrame: 2, concurrency: 3, edgeFeather: false, particlesMult: 0.35, smoothQuality: 'low',    bgPreload: false },
  medium: { id: 'medium', maxDpr: 1.5, maxChunks: 48, chunksPerFrame: 3, concurrency: 4, edgeFeather: true,  particlesMult: 0.70, smoothQuality: 'medium', bgPreload: true },
  high:   { id: 'high',   maxDpr: 2.0, maxChunks: 80, chunksPerFrame: 5, concurrency: 5, edgeFeather: true,  particlesMult: 1.00, smoothQuality: 'high',   bgPreload: true }
};

function detectDefaultGraphicsQuality() {
  try {
    const saved = localStorage.getItem(GFX_STORAGE_KEY);
    if (saved && GRAPHICS_PRESETS[saved]) return saved;
  } catch (e) {}
  const cores = Number(navigator.hardwareConcurrency || 4);
  const mem = Number(navigator.deviceMemory || 4);
  if (IS_MOBILE_DEVICE && (cores <= 4 || mem <= 3)) return 'low';
  if (IS_MOBILE_DEVICE || cores <= 4 || mem <= 4) return 'medium';
  return 'high';
}

let currentGraphicsQuality = detectDefaultGraphicsQuality();
function getGraphicsSettings() {
  return GRAPHICS_PRESETS[currentGraphicsQuality] || GRAPHICS_PRESETS.medium;
}
function setGraphicsQuality(level, silent = false) {
  if (!GRAPHICS_PRESETS[level]) return;
  currentGraphicsQuality = level;
  try { localStorage.setItem(GFX_STORAGE_KEY, level); } catch (e) {}
  if (!silent && typeof SoundEngine !== 'undefined') SoundEngine.playClick();
  if (typeof resizeCanvas === 'function') resizeCanvas();
  if (typeof invalidateTerrainChunks === 'function') invalidateTerrainChunks();
  if (typeof updateGraphicsButtonsUI === 'function') updateGraphicsButtonsUI();
  if (GRAPHICS_PRESETS[level].bgPreload) startBackgroundAssetWarmup();
}

const IMAGE_EXTENSIONS = ['.png', '.webp', '.jpg', '.jpeg'];
const SPRITES = {};
const SPRITE_LOADING = new Set();
const SPRITE_FAIL_COUNT = {};
const SPRITE_RETRY_AT = {};
const SPRITE_PRIORITY_QUEUE = [];
const SPRITE_BG_QUEUE = [];
let activeSpriteLoads = 0;
let pendingChunkRebuildTimer = null;

function buildImageCandidateUrls(rawPath) {
  if (!rawPath) return [];
  const cleanPath = rawPath.split('?')[0];
  const extMatch = cleanPath.match(/\.(png|webp|jpe?g)$/i);
  const base = extMatch ? cleanPath.slice(0, -extMatch[0].length) : cleanPath;
  const primary = extMatch ? cleanPath : `${base}.png`;
  const vSuffix = `?v=${ASSET_CACHE_VER}`;
  const list = [`${primary}${vSuffix}`];
  IMAGE_EXTENSIONS.forEach(ext => {
    const candidate = `${base}${ext}${vSuffix}`;
    if (!list.includes(candidate)) list.push(candidate);
  });
  return list;
}

function scheduleTerrainChunkRefresh() {
  if (pendingChunkRebuildTimer) return;
  pendingChunkRebuildTimer = setTimeout(() => {
    pendingChunkRebuildTimer = null;
    if (typeof invalidateTerrainChunks === 'function') invalidateTerrainChunks();
  }, 120);
}

function pumpSpriteQueue() {
  const maxConc = getGraphicsSettings().concurrency || 6;
  while (activeSpriteLoads < maxConc && (SPRITE_PRIORITY_QUEUE.length > 0 || SPRITE_BG_QUEUE.length > 0)) {
    const name = SPRITE_PRIORITY_QUEUE.length > 0 ? SPRITE_PRIORITY_QUEUE.shift() : SPRITE_BG_QUEUE.shift();
    const src = SPRITE_PATHS[name];
    if (!src || SPRITES[name]) {
      SPRITE_LOADING.delete(name);
      continue;
    }

    const candidates = buildImageCandidateUrls(src);
    if (!candidates.length) {
      SPRITE_LOADING.delete(name);
      continue;
    }

    activeSpriteLoads++;
    let idx = 0;
    let primaryRetries = 0;

    const finishOne = () => {
      activeSpriteLoads = Math.max(0, activeSpriteLoads - 1);
      SPRITE_LOADING.delete(name);
      pumpSpriteQueue();
    };

    const tryNext = () => {
      if (idx >= candidates.length) {
        const prevFails = (SPRITE_FAIL_COUNT[name] || 0) + 1;
        SPRITE_FAIL_COUNT[name] = prevFails;
        SPRITE_RETRY_AT[name] = Date.now() + Math.min(12000, 1800 * prevFails);
        finishOne();
        return;
      }
      const url = candidates[idx];
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        SPRITES[name] = img;
        SPRITE_PATHS[name] = url;
        delete SPRITE_FAIL_COUNT[name];
        delete SPRITE_RETRY_AT[name];
        if (TERRAIN_SPRITE_PREFIXES.some(p => name.startsWith(p))) {
          scheduleTerrainChunkRefresh();
        }
        finishOne();
      };
      img.onerror = () => {
        if (idx === 0 && primaryRetries < 2) {
          primaryRetries++;
          setTimeout(tryNext, 350 * primaryRetries);
          return;
        }
        idx++;
        tryNext();
      };
      img.src = url;
    };

    tryNext();
  }
}

function ensureSpriteLoaded(rawName, highPriority = false) {
  const name = resolveSpriteKey(rawName);
  if (!name || SPRITES[name] || !SPRITE_PATHS[name]) return;
  if (SPRITE_LOADING.has(name)) {
    if (highPriority) {
      const bgIdx = SPRITE_BG_QUEUE.indexOf(name);
      if (bgIdx !== -1) {
        SPRITE_BG_QUEUE.splice(bgIdx, 1);
        SPRITE_PRIORITY_QUEUE.unshift(name);
      }
    }
    return;
  }
  const failCnt = SPRITE_FAIL_COUNT[name] || 0;
  if (failCnt >= 5) return;
  if (SPRITE_RETRY_AT[name] && Date.now() < SPRITE_RETRY_AT[name]) return;

  SPRITE_LOADING.add(name);
  if (highPriority) SPRITE_PRIORITY_QUEUE.unshift(name);
  else SPRITE_BG_QUEUE.push(name);
  pumpSpriteQueue();
}

function isSpriteReady(rawName) {
  const name = resolveSpriteKey(rawName);
  const img = SPRITES[name];
  if (img && img.complete && img.naturalWidth > 0) return true;
  ensureSpriteLoaded(name, true);
  return false;
}

function handleIconImgError(imgEl) {
  if (!imgEl) return;
  const key = imgEl.dataset.spriteKey || '';
  const step = parseInt(imgEl.dataset.extStep || '0', 10);
  const retries = parseInt(imgEl.dataset.retries || '0', 10);
  const src = SPRITE_PATHS[key] || imgEl.getAttribute('src') || '';
  const candidates = buildImageCandidateUrls(src);

  if (step === 0 && retries < 2 && candidates[0]) {
    imgEl.dataset.retries = String(retries + 1);
    setTimeout(() => { imgEl.src = candidates[0] + (retries === 1 ? `?r=${Date.now() % 9999}` : ''); }, 300 * (retries + 1));
    return;
  }
  if (step + 1 < candidates.length) {
    imgEl.dataset.extStep = String(step + 1);
    imgEl.src = candidates[step + 1];
    return;
  }
  imgEl.onerror = null;
}

// Стартовый набор (грузится мгновенно первым приоритетом)
const CORE_PRELOAD_SPRITES = [
  'grass_one', 'grass_two', 'grass_three', 'cobblestones_one', 'cobblestones_two', 'water',
  'main_character', 'dealer', 'miner',
  'unit_infantry', 'unit_archer', 'unit_armored_car',
  'furnace_lv1', 'furnace_lv2', 'furnace_frozen',
  'base_mine_lv1', 'base_shop_lv1', 'warehouse_lv1', 'workshop_lv1',
  'build_slot_empty', 'build_slot_locked', 'build_scaffold',
  'steel_ingot_icon', 'parts_gear_icon', 'provisions_crate_icon', 'speedup_clock_icon', 'blueprint_icon',
  'wooden_bridge', 'oak_old', 'pine_old', 'stone', 'mine_seamless_floor', 'land_mine_one', 'land_mine_two',
  'mine_rock_pile', 'mine_crystal_vein', 'mine_boss_marauder', 'coal_ore', 'iron_ore', 'gold_ore',
  'diamond_ore', 'ruby_ore', 'mithril_ore', 'obsidian_ore', 'relic_mine', 'cave_spider', 'stone_golem', 'torch',
  'clan_castle', 'tech_archive_building', 'world_boss_leviathan',
  'rails', 'rails_turn', 'chest', 'rare_chest', 'elevator', 'trolley',
  'axe_inventory', 'pickaxe_inventory', 'sword_inventory', 'shovel_inventory', 'hoe_inventory'
];
CORE_PRELOAD_SPRITES.forEach(s => ensureSpriteLoaded(s, true));

function preloadMineSprites() {
  [
    'mine_seamless_floor', 'land_mine_one', 'land_mine_two',
    'mine_rock_pile', 'mine_crystal_vein', 'mine_boss_marauder',
    'stone', 'coal_ore', 'iron_ore', 'gold_ore', 'diamond_ore', 'ruby_ore', 'mithril_ore', 'obsidian_ore', 'relic_mine',
    'cave_spider', 'stone_golem', 'elevator', 'trolley', 'rails', 'rails_turn', 'torch', 'chest', 'rare_chest',
    'ravine_land_one_vertical'
  ].forEach(s => ensureSpriteLoaded(s, true));
}

const WARMUP_WORLD_SPRITES = [
  'oak_young', 'pine_young', 'winter_pine_old', 'winter_pine_young', 'palm_old', 'palm_young', 'cactus_old', 'berry_bush',
  'cow', 'pig', 'deer', 'wild_boar', 'polar_bear', 'tiger', 'scorpion', 'camel', 'horse_fast',
  'forest_tribe_camp', 'snow_tribe_camp', 'jungle_tribe_camp', 'desert_tribe_camp',
  'forest_warrior_one', 'forest_warrior_two', 'forest_warrior_boss',
  'snow_warrior_one', 'snow_warrior_two', 'snow_warrior_boss',
  'jungle_warrior_one', 'jungle_warrior_two', 'jungle_warrior_boss',
  'desert_warrior_one', 'desert_warrior_two', 'desert_warrior_boss',
  'marauder_raider', 'marauder_boss',
  'barracks_lv1', 'hangar_lv1', 'trap_spikes', 'trap_minefield', 'trap_turret_lv1',
  'unit_infantry_atk', 'unit_infantry_hurt', 'unit_archer_atk', 'unit_archer_hurt', 'unit_armored_car_atk', 'unit_armored_car_hurt',
  'snow_one', 'sand_one', 'tavern_interior', 'forge_interior', 'warehouse_interior', 'barracks_interior', 'hangar_interior', 'characters_hut_interior',
  'ice_citadel_interior', 'hunters_hut_interior', 'caravaneers_tent_interior', 'great_pyramid_interior', 'shamans_hut_interior', 'ancient_jungle_interior',
  'building_alchemy_lab', 'building_alchemy_lab_damaged', 'alchemy_lab_interior'
];

let bgWarmupStarted = false;
function startBackgroundAssetWarmup() {
  if (bgWarmupStarted) return;
  bgWarmupStarted = true;
  setTimeout(() => {
    WARMUP_WORLD_SPRITES.forEach(s => ensureSpriteLoaded(s, false));
  }, 600);
}
if (getGraphicsSettings().bgPreload) startBackgroundAssetWarmup();

function preloadBaseUiSprites() {
  [
    'furnace_lv1', 'furnace_lv2', 'furnace_lv3', 'furnace_frozen',
    'base_mine_lv1', 'base_mine_lv2', 'base_mine_lv3',
    'base_shop_lv1', 'base_shop_lv2', 'base_shop_lv3',
    'warehouse_lv1', 'warehouse_lv2', 'warehouse_lv3',
    'workshop_lv1', 'workshop_lv2', 'workshop_lv3',
    'barracks_lv1', 'barracks_lv2', 'barracks_lv3',
    'hangar_lv1', 'hangar_lv2', 'hangar_lv3',
    'trap_spikes', 'trap_minefield', 'trap_turret_lv1', 'trap_turret_lv2', 'trap_turret_lv3',
    'build_slot_empty', 'build_slot_locked', 'build_scaffold',
    'unit_infantry', 'unit_archer', 'unit_armored_car'
  ].forEach(s => ensureSpriteLoaded(s, true));
}

function texIcon(rawKey, size = 20) {
  const name = resolveSpriteKey(rawKey);
  const rawSrc = SPRITES[name]?.src || SPRITE_PATHS[name];
  if (!rawSrc) return `<span style="font-size:${Math.round(size * 0.72)}px;">📦</span>`;
  const src = rawSrc.includes('?') ? rawSrc : `${rawSrc}?v=${ASSET_CACHE_VER}`;
  return `<img src="${src}" data-sprite-key="${name}" data-ext-step="0" data-retries="0" decoding="async" style="width:${size}px;height:${size}px;object-fit:contain;vertical-align:middle;" onerror="handleIconImgError(this)">`;
}

// Интерьеры городских зданий базы игрока И 6 особых зданий в биомах!
const INTERIOR_BG_MAP = {
  house: 'characters_hut_interior',
  farmers_hut: 'farmers_hut_interior',
  forester_hut: 'foresters_hut_interior',
  blacksmith: 'forge_interior',
  hospital: 'hospital_interior',
  tavern: 'tavern_interior',
  tower: 'tower_interior',
  shop: 'tavern_interior',
  base_shop: 'tavern_interior',
  workshop: 'forge_interior',
  warehouse: 'warehouse_interior',
  barracks: 'barracks_interior',
  hangar: 'hangar_interior',
  tech_archive: 'forge_interior',
  alchemy_lab: 'alchemy_lab_interior',
  hiring_house: 'tavern_interior',
  // 6 зданий биомов с готовыми текстурами интерьера:
  ice_citadel: 'ice_citadel_interior',
  winter_hunter: 'hunters_hut_interior',
  caravan_tent: 'caravaneers_tent_interior',
  pyramid: 'great_pyramid_interior',
  shamans_hut: 'shamans_hut_interior',
  jungle_temple: 'ancient_jungle_interior'
};

const BIOME_INTERIOR_TYPES = new Set([
  'ice_citadel', 'winter_hunter', 'caravan_tent', 'pyramid', 'shamans_hut', 'jungle_temple'
]);

function isHomeTownBuilding(b) {
  if (!b || b.tribeId) return false;
  if (BIOME_INTERIOR_TYPES.has(b.type)) return false;
  if (b.type.includes('_forest') || b.type.includes('_winter') || b.type.includes('_jungle') || b.type.includes('_desert')) return false;
  if (b.isPlayerOwned) return true;
  return b.tx >= 176 && b.tx <= 246 && b.ty >= 120 && b.ty <= 182;
}

function canEnterBuildingInterior(b) {
  if (!b || b.tribeId) return false;
  if (BIOME_INTERIOR_TYPES.has(b.type)) return true;
  return isHomeTownBuilding(b);
}

// =========================================================================
// 2. ГОРЯЧИЕ КЛАВИШИ И ПОШАГОВЫЕ ПОДСКАЗКИ
// =========================================================================
const DEFAULT_KEYBINDS = {
  inventory: 'KeyI',
  craft: 'KeyC',
  build: 'KeyB',
  backpack: 'KeyE',
  war: 'KeyG',
  pets: 'KeyP',
  rotate: 'KeyQ'
};

const KEYBIND_LABELS = {
  inventory: '🎒 Инвентарь',
  craft: '⚒️ Крафт',
  build: '🏗️ Строить',
  backpack: '🎒 Рюкзак (Быстрые слоты)',
  war: '⚔️ Армия и Племена',
  pets: '🐾 Питомцы и Конюшня',
  rotate: '🔄 Поворот забора/моста'
};

function formatKeyCode(code) {
  if (!code) return '?';
  return code.replace('Key', '').replace('Digit', '');
}

const TUTORIAL_STEPS = [
  {
    title: 'Добро пожаловать в Долину!',
    text: 'Передвигайтесь клавишами WASD (или джойстиком на телефоне). Нажмите на имя героя в левом верхнем углу, чтобы назвать своего правителя.'
  },
  {
    title: 'Ваш Город и Развитие',
    text: 'В вашем Доме есть кровать и личный сундук. В Магазине торгует Маркус, в Больнице — Лекарь, а через «🏗️ Строить» (F) вы можете расширять базу, ставить мосты и прокладывать дороги.'
  },
  {
    title: 'Крафт и Экипировка',
    text: 'В меню «⚒️ Крафт» (C) куйте броню, Боевой Лук, Стрелы, Удочку, Лодку и готовьте еду с баффами. Каждый нужный материал подписан словом и иконкой.'
  },
  {
    title: 'Рюкзак и 7 ячеек быстрого доступа',
    text: 'Нажмите «🎒 Рюкзак» справа на нижней панели (или E), чтобы выложить в слоты 1–7 любые имеющиеся предметы — например, Морковь для приручения лошади или Лук.'
  },
  {
    title: 'Питомцы, Конюшня и Скакуны',
    text: 'Постройте Конюшню и приручайте скакунов Морковью/Пшеницей. Чтобы оставить питомца охранять город — нажмите прямо на него в мире или в меню «🐾 Питомцы».'
  },
  {
    title: 'Армия, Племена и Захват',
    text: 'В «⚔️ Армия и Племена» (G) заключайте союзы, стравливайте племена или отправляйте отряд в рейд. Для захвата поселения нужно выдержать 3 волны обороны и победить Вождя.'
  },
  {
    title: 'Древний Алтарь и Реликвии',
    text: 'Соберите 4 Древние Реликвии (в редких сундуках биомов, у Вождей и на 3-м этаже Шахты), чтобы активировать Алтарь и стать Правителем Долины!'
  },
  {
    title: 'Графика, Сложность и Оборона Базы',
    text: 'В «⚙️ Меню» можно выбрать качество графики (Низкая / Средняя / Хорошая) под мощность вашего устройства и сменить уровень сложности (Лёгкий / Нормальный / Хардкор).'
  }
];

// =========================================================================
// 3. ПРЕДМЕТЫ, ХОТБАР, БРОНЯ, СКАКУНЫ, ЗДАНИЯ, КРАФТ, НАВЫКИ, ЛАВКА
// =========================================================================
const BASE_TOOLS_CATALOG = [
  { id: 'axe', name: 'Топор', icon: 'axe_inventory', alwaysOwned: true },
  { id: 'pickaxe', name: 'Кирка', icon: 'pickaxe_inventory', alwaysOwned: true },
  { id: 'drill', name: 'Бур', icon: 'drill_energy_icon', alwaysOwned: true },
  { id: 'sword', name: 'Меч', icon: 'sword_inventory', alwaysOwned: true },
  { id: 'shovel', name: 'Лопата', icon: 'shovel_inventory', alwaysOwned: true },
  { id: 'hoe', name: 'Мотыга', icon: 'hoe_inventory', alwaysOwned: true },
  { id: 'watering_can', name: 'Лейка', icon: 'tool_watering_can', countKey: 'hasWateringCan' },
  { id: 'bow', name: 'Лук', icon: 'bow_inventory', countKey: 'hasBow', ammoKey: 'arrows' },
  { id: 'fishing_rod', name: 'Удочка', icon: 'fishing_rod_inventory', countKey: 'hasFishingRod' },
  { id: 'boat_item', name: 'Лодка', icon: 'player_boat', countKey: 'hasBoat' },
  { id: 'seed_wheat', name: 'Сем. пшеницы', icon: 'wheat_seeds_inventory', countKey: 'seed_wheat', seedCrop: 'wheat' },
  { id: 'seed_carrot', name: 'Сем. моркови', icon: 'carrot_seeds_inventory', countKey: 'seed_carrot', seedCrop: 'carrot' },
  { id: 'seed_pumpkin', name: 'Сем. тыквы', icon: 'pumpkin_seeds_inventory', countKey: 'seed_pumpkin', seedCrop: 'pumpkin' },
  { id: 'seed_strawberry', name: 'Сем. клубники', icon: 'strawberry_seeds_inventory', countKey: 'seed_strawberry', seedCrop: 'strawberry' },
  { id: 'seed_berry', name: 'Сем. ягод', icon: 'berry_bush_seeds_inventory', countKey: 'seed_berry', seedTree: 'berry' },
  { id: 'seed_oak', name: 'Жёлудь дуба', icon: 'oak_sprout_inventory', countKey: 'seed_oak', seedTree: 'oak' },
  { id: 'seed_pine', name: 'Саж. сосны', icon: 'pine_sprout_inventory', countKey: 'seed_pine', seedTree: 'pine' },
  { id: 'seed_winter_pine', name: 'Саж. ели', icon: 'winter_pine_sprout_inventory', countKey: 'seed_winter_pine', seedTree: 'winter_pine' },
  { id: 'seed_palm', name: 'Саж. пальмы', icon: 'palm_sprout_inventory', countKey: 'seed_palm', seedTree: 'palm' },
  { id: 'torch', name: 'Факел', icon: 'torch_inventory', countKey: 'torches' },
  { id: 'medkit', name: 'Аптечка', icon: 'medkit_inventory', countKey: 'medkits' },
  { id: 'place_fence', name: 'Забор', icon: 'fence_inventory', countKey: 'fenceItems' },
  { id: 'place_chest', name: 'Сундук', icon: 'chest_inventory', countKey: 'chestItems' }
];

const DEFAULT_HOTBAR_7 = ['axe', 'pickaxe', 'sword', 'shovel', 'hoe', 'seed_wheat', 'bread'];

const STORABLE_KEYS = [
  { key: 'gold', name: 'Золото', ico: 'gold' },
  { key: 'wood', name: 'Дерево', ico: 'wood' },
  { key: 'stone', name: 'Камень', ico: 'stone' },
  { key: 'dirt', name: 'Земля', ico: 'dirt' },
  { key: 'sand', name: 'Песок', ico: 'sand' },
  { key: 'coal', name: 'Уголь', ico: 'coal' },
  { key: 'iron', name: 'Руда', ico: 'iron' },
  { key: 'steel', name: 'Сталь', ico: 'steel' },
  { key: 'provisions', name: 'Провизия', ico: 'provisions' },
  { key: 'parts', name: 'Детали', ico: 'parts' },
  { key: 'blueprints', name: 'Чертежи', ico: 'blueprints' },
  { key: 'energy_crystals', name: 'Кристаллы энергии', ico: 'energy_crystals' },
  { key: 'valley_blueprints', name: 'Чертежи Долины', ico: 'valley_blueprints' },
  { key: 'depth_relics', name: 'Реликвии глубин', ico: 'depth_relics' },
  { key: 'speedups', name: 'Ускорители', ico: 'speedups' },
  { key: 'obsidian', name: 'Обсидиан', ico: 'obsidian' },
  { key: 'diamond', name: 'Алмаз', ico: 'diamond' },
  { key: 'ruby', name: 'Рубин', ico: 'ruby' },
  { key: 'mithril', name: 'Мифрил', ico: 'mithril' },
  { key: 'hasBow', name: 'Боевой Лук', ico: 'hasBow' },
  { key: 'arrows', name: 'Стрелы', ico: 'arrows' },
  { key: 'hasFishingRod', name: 'Удочка', ico: 'hasFishingRod' },
  { key: 'hasBoat', name: 'Деревянная Лодка', ico: 'hasBoat' },
  { key: 'hasWateringCan', name: 'Садовая Лейка', ico: 'tool_watering_can' },
  { key: 'seed_wheat', name: 'Семена пшеницы', ico: 'seed_wheat' },
  { key: 'seed_carrot', name: 'Семена моркови', ico: 'seed_carrot' },
  { key: 'seed_pumpkin', name: 'Семена тыквы', ico: 'seed_pumpkin' },
  { key: 'seed_strawberry', name: 'Семена клубники', ico: 'seed_strawberry' },
  { key: 'seed_berry', name: 'Семена ягод', ico: 'seed_berry' },
  { key: 'seed_oak', name: 'Жёлудь (Дуб)', ico: 'seed_oak' },
  { key: 'seed_pine', name: 'Саженец сосны', ico: 'seed_pine' },
  { key: 'seed_winter_pine', name: 'Саженец ели', ico: 'seed_winter_pine' },
  { key: 'seed_palm', name: 'Саженец пальмы', ico: 'seed_palm' },
  { key: 'wheat', name: 'Пшеница', ico: 'wheat' },
  { key: 'carrot', name: 'Морковь', ico: 'carrot' },
  { key: 'pumpkin', name: 'Тыква', ico: 'pumpkin' },
  { key: 'strawberry', name: 'Клубника', ico: 'strawberry' },
  { key: 'milk', name: 'Молоко', ico: 'milk' },
  { key: 'truffle', name: 'Редкий Трюфель', ico: 'truffle' },
  { key: 'rawMeat', name: 'Сырое мясо', ico: 'rawMeat' },
  { key: 'rawFish', name: 'Сырая рыба', ico: 'rawFish' },
  { key: 'bread', name: 'Хлеб', ico: 'bread', edible: true },
  { key: 'cookedMeat', name: 'Стейк', ico: 'cookedMeat', edible: true },
  { key: 'cheese', name: 'Фермерский сыр', ico: 'cheese', edible: true },
  { key: 'meatCarrots', name: 'Мясо с морковью', ico: 'meatCarrots', edible: true },
  { key: 'pumpkinSoup', name: 'Тыквенный суп', ico: 'pumpkinSoup', edible: true },
  { key: 'strawberryPie', name: 'Клубничный пирог', ico: 'strawberryPie', edible: true },
  { key: 'cookedFish', name: 'Царская уха', ico: 'cookedFish', edible: true },
  { key: 'torches', name: 'Факелы', ico: 'torches' },
  { key: 'medkits', name: 'Аптечки', ico: 'medkits' },
  { key: 'fenceItems', name: 'Секции забора', ico: 'fenceItems' },
  { key: 'chestItems', name: 'Сундуки', ico: 'chestItems' },
  { key: 'treasureMaps', name: 'Карты сокровищ', ico: 'treasureMaps' },
  // V16: Новые ресурсы биомов и материалы (СТРОГО только Инвентарь/Склад — запрещены в хотбаре!)
  { key: 'res_quartz_sand', name: 'Кварцевый песок', ico: 'res_quartz_sand', noHotbar: true },
  { key: 'mat_glass', name: 'Стекло', ico: 'mat_glass', noHotbar: true },
  { key: 'res_cactus_juice', name: 'Кактусовый сок', ico: 'res_cactus_juice', noHotbar: true },
  { key: 'res_frost_crystal', name: 'Морозный кристалл', ico: 'res_frost_crystal', noHotbar: true },
  { key: 'res_medicinal_herbs', name: 'Целебные травы', ico: 'res_medicinal_herbs', noHotbar: true },
  { key: 'res_tree_resin', name: 'Древесная смола', ico: 'res_tree_resin', noHotbar: true },
  { key: 'res_plant_fiber', name: 'Растительное волокно', ico: 'res_plant_fiber', noHotbar: true },
  { key: 'res_hide', name: 'Шкура зверя', ico: 'res_hide', noHotbar: true },
  { key: 'res_berries', name: 'Лесные ягоды', ico: 'res_berries', noHotbar: true },
  { key: 'mat_rope', name: 'Прочная верёвка', ico: 'mat_rope', noHotbar: true },
  { key: 'mat_tanned_leather', name: 'Выделанная кожа', ico: 'mat_tanned_leather', noHotbar: true },
  // V16: Кулинария, боевые расходники и алхимические зелья (РАЗРЕШЕНЫ в хотбаре 1–7!)
  { key: 'food_hearty_stew', name: 'Сытное рагу', ico: 'food_hearty_stew', edible: true },
  { key: 'food_berry_pie', name: 'Ягодный пирог', ico: 'food_berry_pie', edible: true },
  { key: 'item_repair_kit', name: 'Ремкомплект', ico: 'item_repair_kit', usable: true },
  { key: 'ammo_fire_arrows', name: 'Огненные стрелы', ico: 'ammo_fire_arrows', isAmmo: true },
  { key: 'potion_energy_brew', name: 'Энергетический эликсир', ico: 'potion_energy_brew', potion: true },
  { key: 'potion_healing_elixir', name: 'Большое зелье исцеления', ico: 'potion_healing_elixir', potion: true },
  { key: 'potion_frost_shield', name: 'Зелье морозостойкости', ico: 'potion_frost_shield', potion: true },
  { key: 'potion_stone_skin', name: 'Зелье каменной кожи', ico: 'potion_stone_skin', potion: true },
  // V18: Золотая руда, Золотой слиток, Семена золотого яблока, Монеты Долины
  { key: 'valley_coins', name: 'Монеты Долины', ico: 'currency_valley_coin', noHotbar: true },
  { key: 'res_gold_ore', name: 'Золотая руда', ico: 'res_gold_ore', noHotbar: true },
  { key: 'mat_gold_ingot', name: 'Золотой слиток', ico: 'mat_gold_ingot', noHotbar: true },
  { key: 'seed_golden_apple', name: 'Семена золотого яблока', ico: 'seed_golden_apple' }
];

const SAPLING_OPTIONS = [
  { id: 'wheat', name: 'Пшеница', icon: 'wheat_seeds_inventory', kind: 'crop' },
  { id: 'carrot', name: 'Морковь', icon: 'carrot_seeds_inventory', kind: 'crop' },
  { id: 'pumpkin', name: 'Тыква', icon: 'pumpkin_seeds_inventory', kind: 'crop' },
  { id: 'strawberry', name: 'Клубника', icon: 'strawberry_seeds_inventory', kind: 'crop' },
  { id: 'oak', name: 'Дуб', icon: 'oak_sprout_inventory', kind: 'tree' },
  { id: 'pine', name: 'Сосна', icon: 'pine_sprout_inventory', kind: 'tree' },
  { id: 'winter_pine', name: 'Зимн. ель', icon: 'winter_pine_sprout_inventory', kind: 'tree' },
  { id: 'palm', name: 'Пальма', icon: 'palm_sprout_inventory', kind: 'tree' },
  { id: 'berry', name: 'Ягоды', icon: 'berry_bush_seeds_inventory', kind: 'tree' }
];

const ARMOR_SPECS = {
  none: { name: 'Без брони', reduction: 0, icon: '' },
  leather: { name: 'Кожаная броня (-15% урона)', reduction: 0.15, icon: 'equip_armor_leather' },
  iron: { name: 'Железная броня (-25% урона)', reduction: 0.25, icon: 'iron_armor_inventory' },
  obsidian: { name: 'Обсидиановая броня (-45% урона)', reduction: 0.45, icon: 'obsidian_armor_inventory' },
  mithril: { name: 'Мифриловая броня (-65% урона)', reduction: 0.65, icon: 'mithril_armor_inventory' }
};

const MOUNTS_CATALOG = {
  horse_fast: { id: 'horse_fast', name: 'Быстрый Скакун', sprite: 'horse_fast', speedMult: 1.55, hungerMult: 0.6, ramDmg: 0, canShootMounted: false, desc: '+55% скорость, -40% расход сытости. Приручается в Предместьях.' },
  camel: { id: 'camel', name: 'Вьючный Верблюд', sprite: 'camel', speedMult: 1.35, hungerMult: 0.5, ramDmg: 0, canShootMounted: false, desc: 'Не тормозит на песке, +1 к каждой добыче. Приручается в Пустыне.' },
  horse_war: { id: 'horse_war', name: 'Боевой Конь', sprite: 'horse_war', speedMult: 1.48, hungerMult: 0.65, ramDmg: 14, canShootMounted: true, desc: 'Таранит врагов на скаку (-14 HP) и позволяет стрелять из Лука!' },
  snow_elk_mount: { id: 'snow_elk_mount', name: 'Северный Лось', sprite: 'snow_elk_mount', speedMult: 1.65, hungerMult: 0.5, ramDmg: 16, canShootMounted: true, isSkin: true, desc: 'Сверхбыстрый скакун снежных земель с мощным тараном.' },
  fire_stallion_mount: { id: 'fire_stallion_mount', name: 'Огненный Жеребец', sprite: 'fire_stallion_mount', speedMult: 1.72, hungerMult: 0.45, ramDmg: 18, canShootMounted: true, isSkin: true, desc: 'Легендарный скакун с тараном и стрельбой на скаку.' },
  white_wolf_mount: { id: 'white_wolf_mount', name: 'Белый Лютоволк', sprite: 'white_wolf_mount', speedMult: 1.68, hungerMult: 0.5, ramDmg: 17, canShootMounted: true, isSkin: true, desc: 'Свирепый ездовой волк для быстрых рейдов.' }
};

const BUILDINGS_CATALOG = {
  // === СТРАТЕГИЧЕСКИЕ ЗДАНИЯ БАЗЫ ВЫЖИВАНИЯ (привязаны к уровню Центральной Печи) ===
  central_furnace: {
    id: 'central_furnace', name: 'Центральная Печь', sprite: 'furnace_lvl_1',
    sprites: [
      'furnace_lvl_1', 'furnace_lvl_2', 'furnace_lvl_3', 'furnace_lvl_4', 'furnace_lvl_5',
      'furnace_lvl_6', 'furnace_lvl_7', 'furnace_lvl_8', 'furnace_lvl_9', 'furnace_lvl_10'
    ],
    frozenSprite: 'furnace_frozen',
    w: 3, h: 3, survivalBase: true, hiddenInBuild: true, maxLevel: 10, minFurnaceLv: 1,
    baseCost: { wood: 48, stone: 38, coal: 50, iron: 26 },
    costsByLevel: [
      {},
      { wood: 55, stone: 44, coal: 60, iron: 32 },
      { wood: 115, stone: 95, coal: 120, iron: 68, steel: 38, provisions: 48 },
      { wood: 240, stone: 205, coal: 240, steel: 85, parts: 45 }
    ],
    cost: {},
    desc: 'Сердце поселения (Ур. 1–10 + Закалка ядра 10★N): сжигает уголь, даёт тепло и открывает эндгейм.'
  },
  base_mine: {
    id: 'base_mine', name: 'Шахта Базы', sprite: 'base_mine_lv1',
    sprites: ['base_mine_lv1', 'base_mine_lv2', 'base_mine_lv3'],
    w: 3, h: 2, survivalBase: true, hiddenInBuild: true, uniqueLimit: 1, maxLevel: 3, minFurnaceLv: 1,
    slotKinds: ['economy', 'heavy'],
    buildTimesSec: [60, 900, 5400],
    costsByLevel: [
      { wood: 18, stone: 14 },
      { wood: 32, stone: 26, iron: 18 },
      { wood: 52, stone: 44, steel: 24, parts: 12 }
    ],
    productionPerMin: [
      { coal: 5.5, iron: 3.5 },
      { coal: 10.5, iron: 6.5 },
      { coal: 17.0, iron: 11.0 }
    ],
    cost: { wood: 18, stone: 14 },
    desc: 'Добывает уголь для Центральной Печи и железную руду. Также позволяет спуститься в подземелья.'
  },
  base_shop: {
    id: 'base_shop', name: 'Торговая Лавка', sprite: 'base_shop_lv1',
    sprites: ['base_shop_lv1', 'base_shop_lv2', 'base_shop_lv3'],
    w: 3, h: 3, survivalBase: true, hasInterior: true, hiddenInBuild: true, maxLevel: 3, minFurnaceLv: 1,
    slotKinds: ['economy', 'heavy'],
    buildTimesSec: [60, 900, 5400],
    costsByLevel: [
      { wood: 20, stone: 14 },
      { wood: 34, stone: 24, gold: 65 },
      { wood: 56, stone: 40, steel: 20, gold: 140 }
    ],
    productionPerMin: [
      { gold: 8.0, provisions: 4.5 },
      { gold: 15.0, provisions: 8.5 },
      { gold: 25.0, provisions: 14.0 }
    ],
    cost: { wood: 20, stone: 14 },
    desc: 'Торговый пост Маркуса: снабжает базу провизией и золотом, открывает обмен ресурсов.'
  },
  warehouse: {
    id: 'warehouse', name: 'Склад Ресурсов', sprite: 'warehouse_lv1',
    sprites: ['warehouse_lv1', 'warehouse_lv2', 'warehouse_lv3'],
    w: 3, h: 3, survivalBase: true, hasInterior: true, outpostBuildable: true, hiddenInBuild: true, maxLevel: 3, minFurnaceLv: 1,
    slotKinds: ['economy', 'heavy'],
    buildTimesSec: [90, 1200, 7200],
    costsByLevel: [
      { wood: 16, stone: 14 },
      { wood: 30, stone: 24, iron: 18 },
      { wood: 48, stone: 40, steel: 26, parts: 12 }
    ],
    storageBonus: { coal: 70, iron: 60, steel: 45, provisions: 60, parts: 40 },
    offlineHoursPerLv: 1.5,
    cost: { wood: 16, stone: 14 },
    desc: 'Расширяет максимальный лимит угля, руды, стали, провизии и деталей, а также время офлайн-добычи.'
  },
  workshop: {
    id: 'workshop', name: 'Мастерская', sprite: 'workshop_lv1',
    sprites: ['workshop_lv1', 'workshop_lv2', 'workshop_lv3'],
    w: 3, h: 3, survivalBase: true, hasInterior: true, outpostBuildable: true, hiddenInBuild: true, maxLevel: 3, minFurnaceLv: 2,
    slotKinds: ['economy', 'heavy'],
    buildTimesSec: [180, 1800, 10800],
    costsByLevel: [
      { wood: 24, stone: 20, iron: 16 },
      { wood: 40, stone: 34, iron: 28, coal: 24 },
      { wood: 64, stone: 52, steel: 34, parts: 20 }
    ],
    productionPerMin: [
      { steel: 3.5, parts: 2.0 },
      { steel: 6.5, parts: 4.0 },
      { steel: 11.0, parts: 7.0 }
    ],
    cost: { wood: 24, stone: 20, iron: 16 },
    desc: 'Плавильня и сборочный цех: перерабатывает сырьё в сталь и детали для армии и улучшений.'
  },
  barracks: {
    id: 'barracks', name: 'Военные Палатки', sprite: 'barracks_lv1',
    sprites: ['barracks_lv1', 'barracks_lv2', 'barracks_lv3'],
    w: 3, h: 3, survivalBase: true, hasInterior: true, outpostBuildable: true, hiddenInBuild: true, maxLevel: 3, minFurnaceLv: 3,
    slotKinds: ['economy', 'military', 'heavy'],
    buildTimesSec: [240, 2400, 14400],
    costsByLevel: [
      { wood: 28, stone: 20, steel: 16, provisions: 24 },
      { wood: 44, stone: 34, steel: 30, provisions: 40 },
      { wood: 68, stone: 52, steel: 48, parts: 24, provisions: 60 }
    ],
    garrisonBonusPerLv: 2,
    cost: { wood: 28, stone: 20, steel: 16, provisions: 24 },
    desc: 'Полевые казармы: увеличивают предел гарнизона и позволяют обучать новых бойцов за провизию и сталь.'
  },
  hangar: {
    id: 'hangar', name: 'Ангар Бронетехники', sprite: 'hangar_lv1',
    sprites: ['hangar_lv1', 'hangar_lv2', 'hangar_lv3'],
    w: 3, h: 3, survivalBase: true, hasInterior: true, outpostBuildable: true, hiddenInBuild: true, maxLevel: 3, minFurnaceLv: 4,
    slotKinds: ['military', 'heavy'],
    buildTimesSec: [420, 3600, 21600],
    costsByLevel: [
      { stone: 36, steel: 36, parts: 24, gold: 100 },
      { stone: 56, steel: 58, parts: 40, gold: 180 },
      { stone: 84, steel: 86, parts: 64, gold: 280 }
    ],
    combatAuraPerLv: 0.20,
    cost: { stone: 36, steel: 36, parts: 24, gold: 100 },
    desc: 'Тяжёлый ангар с бронетехникой: даёт мощную ауру урона (+20% за ур.) гарнизону и авто-залп по рейдерам.'
  },
  trap_spikes: {
    id: 'trap_spikes', name: 'Шипы Периметра', sprite: 'trap_spikes',
    sprites: ['trap_spikes', 'trap_spikes', 'trap_spikes'],
    w: 2, h: 2, survivalBase: true, isTrap: true, walkableTrap: true, hiddenInBuild: true, maxLevel: 3, minFurnaceLv: 3,
    slotKinds: ['defense'],
    buildTimesSec: [90, 600, 3600],
    costsByLevel: [
      { wood: 14, iron: 10 },
      { wood: 22, steel: 14, iron: 14 },
      { wood: 32, steel: 26, parts: 12 }
    ],
    cost: { wood: 14, iron: 10 },
    desc: 'Стальные заграждения на подступах: замедляют пехоту и наносят периодический урон (улучшаются до Ур. 3).'
  },
  trap_minefield: {
    id: 'trap_minefield', name: 'Минное Поле', sprite: 'trap_minefield',
    sprites: ['trap_minefield', 'trap_minefield', 'trap_minefield'],
    w: 2, h: 2, survivalBase: true, isTrap: true, walkableTrap: true, hiddenInBuild: true, maxLevel: 3, minFurnaceLv: 3,
    slotKinds: ['defense'],
    buildTimesSec: [120, 900, 5400],
    costsByLevel: [
      { coal: 14, iron: 12, parts: 6 },
      { coal: 24, steel: 18, parts: 12 },
      { coal: 38, steel: 30, parts: 22 }
    ],
    rearmCost: { coal: 6, iron: 4, parts: 2 },
    cost: { coal: 14, iron: 12, parts: 6 },
    desc: 'Одноразовый мощный фугас против бронетехники и толпы врагов. После боя перезаряжается за ресурсы.'
  },
  trap_turret: {
    id: 'trap_turret', name: 'Авто-Турель', sprite: 'trap_turret_lv1',
    sprites: ['trap_turret_lv1', 'trap_turret_lv2', 'trap_turret_lv3'],
    w: 2, h: 2, survivalBase: true, isTrap: true, hiddenInBuild: true, maxLevel: 3, minFurnaceLv: 3,
    slotKinds: ['defense'],
    buildTimesSec: [180, 1500, 7200],
    costsByLevel: [
      { stone: 18, steel: 16, parts: 10 },
      { stone: 30, steel: 28, parts: 18 },
      { stone: 44, steel: 44, parts: 32 }
    ],
    cost: { stone: 18, steel: 16, parts: 10 },
    desc: 'Огневая точка обороны: автоматически стреляет по врагам, но требует энергии от Центральной Печи!'
  },

  house: { id: 'house', name: 'Дом Героя', sprite: 'characters_hut', w: 3, h: 3, hasInterior: true, cost: { wood: 14, stone: 8 }, desc: 'Ваш личный дом с кроватью (отдых 100%) и сундуком.' },
  farmers_hut: { id: 'farmers_hut', name: 'Усадьба Фермера', sprite: 'farmers_hut', w: 3, h: 3, hasInterior: true, cost: { wood: 16, stone: 6 }, desc: 'Уютная усадьба рядом с грядками.' },
  shop: { id: 'shop', name: 'Торговый Дом', sprite: 'shop', w: 3, h: 3, hasInterior: true, cost: { wood: 18, stone: 12, gold: 30 }, desc: 'Внутри торгует купец Маркус.' },
  hospital: {
    id: 'hospital', name: 'Городская Больница', sprite: 'hospital',
    w: 3, h: 3, survivalBase: true, hasInterior: true, maxLevel: 10, minFurnaceLv: 1,
    cost: { wood: 18, stone: 14, iron: 4 },
    desc: 'Восстанавливает только HP героя (сытость — через еду) и лечит раненых бойцов. Улучшается до Ур.10.'
  },
  hiring_house: {
    id: 'hiring_house', name: 'Дом Найма', sprite: 'bulletin_board',
    w: 3, h: 2, hasInterior: false, minFurnaceLv: 1,
    cost: { wood: 26, stone: 18, gold: 40 },
    desc: 'Открывает доступ к Бирже Рабочих и контрактам автономной добычи. Взаимодействие только рядом со зданием.'
  },
  clan_hall: {
    id: 'clan_hall', name: 'Зал Клана', sprite: 'clan_castle',
    sprites: ['clan_castle', 'clan_castle', 'clan_castle'],
    w: 3, h: 3, survivalBase: true, hasInterior: false, hiddenInBuild: false, uniqueLimit: 1, maxLevel: 10, minFurnaceLv: 3,
    cost: { wood: 45, stone: 35, iron: 20, gold: 80 },
    desc: 'Штаб Клана (открывается с Печи Ур.3): управление кланом, PvP-рейды, Мировой Босс и Битва за Цитадель.'
  },
  tech_archive: {
    id: 'tech_archive', name: 'Архив Технологий', sprite: 'tech_archive_building',
    w: 3, h: 3, survivalBase: true, hasInterior: true, hiddenInBuild: false, uniqueLimit: 1, maxLevel: 10, minFurnaceLv: 6,
    slotKinds: ['economy', 'heavy'],
    cost: { wood: 65, stone: 55, steel: 28, parts: 18 },
    desc: 'Исследовательский центр (открывается с Печи Ур.6): 3 ветки технологий по 30 уровней с параллельной очередью.'
  },
  alchemy_lab: {
    id: 'alchemy_lab', name: 'Алхимическая лаборатория', sprite: 'building_alchemy_lab',
    sprites: ['building_alchemy_lab', 'building_alchemy_lab', 'building_alchemy_lab'],
    damagedSprite: 'building_alchemy_lab_damaged',
    w: 3, h: 3, survivalBase: true, hasInterior: true, hiddenInBuild: false, uniqueLimit: 1, maxLevel: 10, minFurnaceLv: 7,
    slotKinds: ['economy', 'heavy'],
    cost: { stone: 40, wood: 30, mat_glass: 10, iron: 8, res_frost_crystal: 5 },
    desc: 'Лаборатория зельеварения (открывается строго с Печи Ур.7): варка эликсиров энергии, исцеления, морозостойкости и каменной кожи.'
  },
  coin_press: {
    id: 'coin_press', name: 'Монетный пресс', sprite: 'building_coin_press',
    sprites: ['building_coin_press', 'building_coin_press', 'building_coin_press'],
    damagedSprite: 'building_coin_press_damaged',
    w: 3, h: 3, survivalBase: true, hasInterior: false, hiddenInBuild: false, uniqueLimit: 1, maxLevel: 10, minFurnaceLv: 4,
    slotKinds: ['economy', 'heavy'],
    cost: { stone: 35, iron: 20, steel: 10, coal: 25 },
    desc: 'Чеканка «Монет Долины» из золотых слитков и угля (открывается с Печи Ур.4, до 4 партий в день по 50 монет).'
  },
  decor_fountain: {
    id: 'decor_fountain', name: 'Каменный фонтан', sprite: 'decor_fountain',
    w: 2, h: 2, hiddenInBuild: false, uniqueLimit: 3, minFurnaceLv: 1, requiresUnlock: 'decor_fountain',
    cost: { stone: 12 },
    desc: 'Элитный декор из Ларца коллекционера: украшает площадь вашей Долины.'
  },
  decor_statue: {
    id: 'decor_statue', name: 'Статуя Первопроходца', sprite: 'decor_statue',
    w: 2, h: 2, hiddenInBuild: false, uniqueLimit: 3, minFurnaceLv: 1, requiresUnlock: 'decor_statue',
    cost: { stone: 15 },
    desc: 'Престижная статуя из Ларца коллекционера: символ могущества Правителя Долины.'
  },
  blacksmith: { id: 'blacksmith', name: 'Оружейная Кузница', sprite: 'forge', w: 3, h: 3, hasInterior: true, cost: { wood: 14, stone: 16, iron: 6 }, desc: 'Кузница мастера Брута для ковки снаряжения.' },
  tavern: { id: 'tavern', name: 'Гранд-Таверна', sprite: 'tavern', w: 3, h: 3, hasInterior: true, cost: { wood: 22, stone: 12, gold: 40 }, desc: 'Место отдыха путников и героев долины.' },
  forester_hut: { id: 'forester_hut', name: 'Дом Лесника', sprite: 'foresters_hut', w: 3, h: 3, hasInterior: true, cost: { wood: 16, stone: 6 }, desc: 'Избушка охотника и лесника.' },
  winter_hunter: { id: 'winter_hunter', name: 'Дом Зимнего Охотника', sprite: 'hunters_hut', w: 3, h: 3, hasInterior: true, cost: { wood: 18, stone: 10 }, desc: 'Тёплая северная хижина.' },
  stable: { id: 'stable', name: 'Конюшня', sprite: 'stable', w: 4, h: 3, cost: { wood: 22, stone: 10, wheat: 4 }, desc: 'Открывает приручение Диких Скакунов и Верблюдов!' },
  tower: { id: 'tower', name: 'Сторожевая Башня', sprite: 'tower', w: 2, h: 2, hasInterior: true, cost: { wood: 12, stone: 16, iron: 4 }, desc: 'Автоматически стреляет по врагам; можно залезть с Луком!' },
  mill: { id: 'mill', name: 'Водяная Мельница', sprite: 'water_mill', w: 3, h: 3, cost: { wood: 20, stone: 12 }, desc: 'Привлекает Бродячего Торговца на лодке к реке.' },
  feeding_trough: { id: 'feeding_trough', name: 'Кормушка (Загон)', sprite: 'feeding_trough', w: 2, h: 1, cost: { wood: 8, wheat: 2 }, desc: 'Позволяет приманить Корову (Молоко) и Свинью (Трюфели).' },
  wooden_bridge: { id: 'wooden_bridge', name: 'Деревянный Мост', sprite: 'wooden_bridge', w: 2, h: 2, isBridge: true, cost: { wood: 8 }, desc: 'Ставится на воду/овраги. Перекрывает кувшинки! Поворот: Q.' },
  cobble_road: { id: 'cobble_road', name: 'Тротуар (Брусчатка)', sprite: 'cobblestones_one', w: 1, h: 1, isFloor: true, cost: { stone: 2 }, desc: 'Ускоряет ходьбу в городе.' },
  rails_track: { id: 'rails_track', name: 'Железная Дорога', sprite: 'rails', w: 1, h: 1, isRail: true, cost: { wood: 1, iron: 2 }, desc: 'Соедините захваченные лагеря со Складом — пойдут вагонетки!' },
  fence: { id: 'fence', name: 'Деревянный Забор', sprite: 'vertical_wooden_fence', w: 1, h: 1, cost: { wood: 2 }, desc: 'Укрепление периметра города. Поворот: Q.' },
  stone_wall: { id: 'stone_wall', name: 'Каменная Стена', sprite: 'vertical_stone_fence', w: 1, h: 1, cost: { stone: 3 }, desc: 'Крепкая стена для защиты от набегов. Поворот: Q.' },
  green_fence: { id: 'green_fence', name: 'Живая Изгородь', sprite: 'vertical_green_fence', w: 1, h: 1, cost: { wood: 2, res_plant_fiber: 1 }, desc: 'Декоративная изгородь для сада. Поворот: Q.' },
  chest_box: { id: 'chest_box', name: 'Сундук', sprite: 'chest', w: 1, h: 1, cost: { wood: 6, iron: 1 }, desc: 'Личное хранилище для ресурсов.' },
  loot_storage: { id: 'loot_storage', name: 'Склад Добычи', sprite: 'loot_storage', w: 2, h: 2, cost: { wood: 12, stone: 8 }, desc: 'Сюда приносят добычу рабочие, вагонетки и дань племён.' },
  bulletin_board: { id: 'bulletin_board', name: 'Биржа Рабочих', sprite: 'bulletin_board', w: 2, h: 1, cost: { wood: 8 }, desc: 'Наём рабочих на автономную добычу (1м–8ч).' },

  // Мировые объекты и постройки племён (скрыты из каталога стройки)
  mine_entrance: { id: 'mine_entrance', name: 'Вход в Шахту', sprite: 'mine', w: 3, h: 2, hasInterior: true, hiddenInBuild: true, cost: {} },
  ancient_altar: { id: 'ancient_altar', name: 'Древний Алтарь', sprite: 'ancient_altar', w: 3, h: 3, hiddenInBuild: true, cost: {} },
  rare_chest: { id: 'rare_chest', name: 'Редкий Сундук', sprite: 'rare_chest', w: 1, h: 1, hiddenInBuild: true, cost: {} },
  bed_furniture: { id: 'bed_furniture', name: 'Кровать', sprite: 'bed', w: 2, h: 2, hiddenInBuild: true, cost: {} },
  elevator_pad: { id: 'elevator_pad', name: 'Шахтный Лифт', sprite: 'elevator', w: 2, h: 2, hiddenInBuild: true, cost: {} },
  mine_trolley: { id: 'mine_trolley', name: 'Вагонетка', sprite: 'trolley', w: 1, h: 1, hiddenInBuild: true, cost: {} },
  tribe_totem: { id: 'tribe_totem', name: 'Тотем Племени', sprite: 'totem', w: 1, h: 1, hiddenInBuild: true, cost: {} },

  tribe_camp_forest: { id: 'tribe_camp_forest', name: 'Лесной Лагерь', sprite: 'forest_tribe_camp', w: 4, h: 4, hiddenInBuild: true, cost: {} },
  tribe_camp_snow: { id: 'tribe_camp_snow', name: 'Снежный Лагерь', sprite: 'snow_tribe_camp', w: 4, h: 4, hiddenInBuild: true, cost: {} },
  tribe_camp_jungle: { id: 'tribe_camp_jungle', name: 'Лагерь Джунглей', sprite: 'jungle_tribe_camp', w: 4, h: 4, hiddenInBuild: true, cost: {} },
  tribe_camp_desert: { id: 'tribe_camp_desert', name: 'Лагерь Кочевников', sprite: 'desert_tribe_camp', w: 4, h: 4, hiddenInBuild: true, cost: {} },

  shop_forest: { id: 'shop_forest', name: 'Лавка Леса', sprite: 'shop_forest', w: 3, h: 3, hasInterior: true, hiddenInBuild: true, cost: {} },
  shop_winter: { id: 'shop_winter', name: 'Лавка Севера', sprite: 'shop_winter', w: 3, h: 3, hasInterior: true, hiddenInBuild: true, cost: {} },
  shop_jungle: { id: 'shop_jungle', name: 'Лавка Джунглей', sprite: 'shop_jungle', w: 3, h: 3, hasInterior: true, hiddenInBuild: true, cost: {} },
  shop_desert: { id: 'shop_desert', name: 'Лавка Песков', sprite: 'shop_desert', w: 3, h: 3, hasInterior: true, hiddenInBuild: true, cost: {} },

  hospital_forest: { id: 'hospital_forest', name: 'Лесной Лазарет', sprite: 'hospital_forest', w: 3, h: 3, hasInterior: true, hiddenInBuild: true, cost: {} },
  hospital_winter: { id: 'hospital_winter', name: 'Северный Лазарет', sprite: 'hospital_winter', w: 3, h: 3, hasInterior: true, hiddenInBuild: true, cost: {} },
  hospital_jungle: { id: 'hospital_jungle', name: 'Лазарет Джунглей', sprite: 'hospital_jungle', w: 3, h: 3, hasInterior: true, hiddenInBuild: true, cost: {} },
  hospital_desert: { id: 'hospital_desert', name: 'Лазарет Кочевников', sprite: 'hospital_desert', w: 3, h: 3, hasInterior: true, hiddenInBuild: true, cost: {} },

  tower_forest: { id: 'tower_forest', name: 'Башня Леса', sprite: 'tower_forest', w: 2, h: 2, hasInterior: true, hiddenInBuild: true, cost: {} },
  tower_winter: { id: 'tower_winter', name: 'Башня Севера', sprite: 'tower_winter', w: 2, h: 2, hasInterior: true, hiddenInBuild: true, cost: {} },
  tower_jungle: { id: 'tower_jungle', name: 'Башня Джунглей', sprite: 'tower_jungle', w: 2, h: 2, hasInterior: true, hiddenInBuild: true, cost: {} },
  tower_desert: { id: 'tower_desert', name: 'Башня Песков', sprite: 'tower_desert', w: 2, h: 2, hasInterior: true, hiddenInBuild: true, cost: {} },

  mine_forest: { id: 'mine_forest', name: 'Шахта Леса', sprite: 'mine_forest', w: 3, h: 2, hiddenInBuild: true, cost: {} },
  mine_winter: { id: 'mine_winter', name: 'Шахта Севера', sprite: 'mine_winter', w: 3, h: 2, hiddenInBuild: true, cost: {} },
  mine_jungle: { id: 'mine_jungle', name: 'Шахта Джунглей', sprite: 'mine_jungle', w: 3, h: 2, hiddenInBuild: true, cost: {} },
  mine_desert: { id: 'mine_desert', name: 'Шахта Песков', sprite: 'mine_desert', w: 3, h: 2, hiddenInBuild: true, cost: {} },

  loot_storage_forest: { id: 'loot_storage_forest', name: 'Склад Леса', sprite: 'loot_storage_forest', w: 2, h: 2, hiddenInBuild: true, cost: {} },
  loot_storage_winter: { id: 'loot_storage_winter', name: 'Склад Севера', sprite: 'loot_storage_winter', w: 2, h: 2, hiddenInBuild: true, cost: {} },
  loot_storage_jungle: { id: 'loot_storage_jungle', name: 'Склад Джунглей', sprite: 'loot_storage_jungle', w: 2, h: 2, hiddenInBuild: true, cost: {} },
  loot_storage_desert: { id: 'loot_storage_desert', name: 'Склад Песков', sprite: 'loot_storage_desert', w: 2, h: 2, hiddenInBuild: true, cost: {} },

  pyramid: { id: 'pyramid', name: 'Великая Пирамида', sprite: 'great_pyramid', w: 4, h: 4, hasInterior: true, hiddenInBuild: true, cost: {} },
  caravan_tent: { id: 'caravan_tent', name: 'Шатёр Караванщика', sprite: 'caravaneers_tent', w: 3, h: 3, hasInterior: true, hiddenInBuild: true, cost: {} },
  ice_citadel: { id: 'ice_citadel', name: 'Ледяная Цитадель', sprite: 'ice_citadel', w: 4, h: 4, hasInterior: true, hiddenInBuild: true, cost: {} },
  shamans_hut: { id: 'shamans_hut', name: 'Хижина Шамана', sprite: 'shamans_hut', w: 3, h: 3, hasInterior: true, hiddenInBuild: true, cost: {} },
  jungle_temple: { id: 'jungle_temple', name: 'Храм Джунглей', sprite: 'ancient_jungle_temple', w: 4, h: 4, hasInterior: true, hiddenInBuild: true, cost: {} }
};

// =========================================================================
// ВОЕННАЯ СИСТЕМА: 3 КЛАССА ВОЙСК, УРОВНИ СЛОЖНОСТИ И ЭКСПЕДИЦИИ
// =========================================================================
const UNIT_CLASSES = {
  infantry: {
    id: 'infantry', sprite: 'unit_infantry', atkSprite: 'unit_infantry_atk', hurtSprite: 'unit_infantry_hurt',
    minBarracksLv: 1, isRanged: false, isVehicle: false,
    baseHp: 115, armor: 0.25, baseDmg: 9, range: 42, speed: 2.35, attackCd: 34,
    cost: { provisions: 15, steel: 6, gold: 20 }
  },
  archer: {
    id: 'archer', sprite: 'unit_archer', atkSprite: 'unit_archer_atk', hurtSprite: 'unit_archer_hurt',
    minBarracksLv: 2, isRanged: true, isVehicle: false,
    baseHp: 68, armor: 0.05, baseDmg: 14, range: 295, speed: 2.55, attackCd: 46,
    cost: { provisions: 14, steel: 4, parts: 4, gold: 28 }
  },
  armored_car: {
    id: 'armored_car', sprite: 'unit_armored_car', atkSprite: 'unit_armored_car_atk', hurtSprite: 'unit_armored_car_hurt',
    minHangarLv: 1, isRanged: true, isVehicle: true, aoeRadius: 90, siegeMult: 1.6,
    baseHp: 260, armor: 0.50, baseDmg: 24, range: 265, speed: 2.15, attackCd: 54,
    cost: { steel: 22, parts: 16, gold: 60 }
  }
};

const DIFFICULTY_SPECS = {
  easy: {
    id: 'easy', hungerMult: 0.6, fuelMult: 0.6, enemyDmgMult: 0.65,
    hpRegenPerSec: 1.5, raidIntervalSec: 1200, raidSizeMult: 0.75, rewardMult: 0.9
  },
  normal: {
    id: 'normal', hungerMult: 1.0, fuelMult: 1.0, enemyDmgMult: 1.0,
    hpRegenPerSec: 0.35, raidIntervalSec: 900, raidSizeMult: 1.0, rewardMult: 1.0
  },
  hardcore: {
    id: 'hardcore', hungerMult: 1.5, fuelMult: 1.5, enemyDmgMult: 1.5,
    hpRegenPerSec: 0.0, raidIntervalSec: 600, raidSizeMult: 1.4, rewardMult: 1.5
  }
};

const EXPEDITION_MISSIONS = [
  { id: 'exp_outskirts', durationSec: 25, minPower: 80,  reward: { wood: 24, stone: 18, coal: 18, gold: 65, blueprints: 1 } },
  { id: 'exp_ruins',     durationSec: 55, minPower: 180, reward: { steel: 18, parts: 12, provisions: 20, gold: 130, blueprints: 2 } },
  { id: 'exp_citadel',   durationSec: 95, minPower: 320, reward: { steel: 32, parts: 24, coal: 35, gold: 240, blueprints: 4 } }
];

function getDifficultySpec() {
  return DIFFICULTY_SPECS[state?.difficulty] || DIFFICULTY_SPECS.normal;
}

function getUnitClassLevel(unitClass) {
  return Math.max(1, (state?.unitLevels && state.unitLevels[unitClass]) || 1);
}

function getUnitUpgradeCost(unitClass) {
  const lv = getUnitClassLevel(unitClass);
  return {
    steel: 10 * lv,
    parts: 6 * lv,
    gold: 35 * lv,
    blueprints: lv >= 2 ? (lv - 1) : 0
  };
}

function getMaxBarracksLevel() {
  if (typeof scenes === 'undefined' || !scenes.world) return 0;
  return scenes.world.buildings.reduce((mx, b) => (b.type === 'barracks' && !b.isConstructing) ? Math.max(mx, b.level || 1) : mx, 0);
}

function getMaxHangarLevel() {
  if (typeof scenes === 'undefined' || !scenes.world) return 0;
  return scenes.world.buildings.reduce((mx, b) => (b.type === 'hangar' && !b.isConstructing) ? Math.max(mx, b.level || 1) : mx, 0);
}

const BASE_CENTER_X = 210;
const BASE_CENTER_Y = 150;

function getSafeBaseSpawnPoint(slotIdx = 0) {
  // Гарантированно свободная площадь к югу от Центральной Печи (209..211, 148..150)
  const spots = [
    { tx: 210.5, ty: 152.8 },
    { tx: 208.2, ty: 152.8 },
    { tx: 212.8, ty: 152.8 },
    { tx: 207.2, ty: 151.4 },
    { tx: 213.8, ty: 151.4 },
    { tx: 209.2, ty: 153.6 },
    { tx: 211.8, ty: 153.6 },
    { tx: 206.5, ty: 152.5 },
    { tx: 214.5, ty: 152.5 }
  ];
  const pick = spots[Math.abs(slotIdx) % spots.length];
  const jitterX = slotIdx >= spots.length ? ((slotIdx % 5) - 2) * 14 : 0;
  const jitterY = slotIdx >= spots.length ? (Math.floor(slotIdx / 5) % 3) * 12 : 0;
  return { x: pick.tx * TILE_W + jitterX, y: pick.ty * TILE_H + jitterY };
}

const CRAFT_RECIPES = [
  { id: 'c_bow', cat: 'tools', name: 'Боевой Лук', icon: 'bow_inventory', desc: 'Дальний бой (стреляет с земли, башни и боевого коня)', cost: { wood: 10, iron: 2 }, give: { hasBow: 1, arrows: 15 } },
  { id: 'c_arrows', cat: 'tools', name: 'Колчан Стрел (×20)', icon: 'arrows_inventory', desc: '20 стрел для Боевого Лука', cost: { wood: 4, stone: 2 }, give: { arrows: 20 } },
  { id: 'c_rod', cat: 'tools', name: 'Удочка Рыбака', icon: 'fishing_rod_inventory', desc: 'Ловите рыбу и Карты Сокровищ у реки или Океана', cost: { wood: 6, iron: 1 }, give: { hasFishingRod: 1 } },
  { id: 'c_boat', cat: 'tools', name: 'Деревянная Лодка', icon: 'player_boat', desc: 'Плавание по рекам и Большому Океану', cost: { wood: 18, iron: 3 }, give: { hasBoat: 1 } },
  { id: 'c_watering_can', cat: 'tools', name: 'Садовая Лейка', icon: 'tool_watering_can', desc: 'Набирается у воды (10 зарядов), поливает грядки и саженцы (ускоряет рост в 2.5×)', cost: { wood: 4, iron: 2 }, give: { hasWateringCan: 1, wateringCanWater: 10 } },
  { id: 'c_iron_tools', cat: 'tools', name: 'Железный Инструмент (Ур.2)', icon: 'axe_inventory', desc: 'Усиливает Топор, Кирку и Меч до уровня 2', cost: { wood: 8, iron: 10 }, upgrade: { key: 'allTools', val: 2 } },
  { id: 'c_obs_tools', cat: 'tools', name: 'Обсидиановый Набор (Ур.3)', icon: 'diamond_obsidian_pickaxe', desc: 'Усиливает Топор, Кирку и Меч до уровня 3', cost: { iron: 8, obsidian: 10 }, upgrade: { key: 'allTools', val: 3 } },
  { id: 'c_mith_tools', cat: 'tools', name: 'Мифриловый Набор (Ур.4)', icon: 'chieftains_mithril_blade', desc: 'Максимальная мощь Топора, Кирки и Меча (Ур.4)', cost: { diamond: 6, mithril: 10 }, upgrade: { key: 'allTools', val: 4 } },
  { id: 'c_armor_leather', cat: 'tools', name: 'Кожаная Броня', icon: 'equip_armor_leather', desc: 'Лёгкая броня (-15% урона), отображается на персонаже', cost: { mat_tanned_leather: 4, mat_rope: 2 }, armorUnlock: 'leather' },
  { id: 'c_armor_iron', cat: 'tools', name: 'Железная Броня', icon: 'iron_armor_inventory', desc: 'Снижает входящий урон на 25%', cost: { iron: 14, coal: 6 }, armorUnlock: 'iron' },
  { id: 'c_armor_obs', cat: 'tools', name: 'Обсидиановая Броня', icon: 'obsidian_armor_inventory', desc: 'Снижает входящий урон на 45%', cost: { obsidian: 12, iron: 8 }, armorUnlock: 'obsidian' },
  { id: 'c_armor_mith', cat: 'tools', name: 'Мифриловая Броня', icon: 'mithril_armor_inventory', desc: 'Снижает входящий урон на 65%', cost: { mithril: 12, ruby: 6 }, armorUnlock: 'mithril' },
  { id: 'c_helmet_leather', cat: 'tools', name: 'Кожаный Шлем', icon: 'equip_helmet_leather', desc: 'Лёгкий шлем для защиты головы (отображается на персонаже)', cost: { mat_tanned_leather: 3, mat_rope: 1 }, helmetUnlock: 'leather' },
  { id: 'c_helmet_iron', cat: 'tools', name: 'Железный Шлем', icon: 'equip_helmet_iron', desc: 'Прочный шлем рыцаря (+10% защиты, виден на герое)', cost: { iron: 10, coal: 4 }, helmetUnlock: 'iron' },
  { id: 'c_helmet_mithril', cat: 'tools', name: 'Мифриловый Шлем', icon: 'equip_helmet_mithril', desc: 'Королевский шлем (+20% защиты, виден на герое)', cost: { mithril: 8, ruby: 3 }, helmetUnlock: 'mithril' },
  { id: 'c_horse_armor_iron', cat: 'tools', name: 'Железная Броня Коня', icon: 'equip_horse_armor_iron', desc: 'Визуальная броня скакуна + защита всадника на коне', cost: { iron: 14, mat_tanned_leather: 3 }, horseArmorUnlock: 'iron' },
  { id: 'c_horse_armor_mithril', cat: 'tools', name: 'Мифриловая Броня Коня', icon: 'equip_horse_armor_mithril', desc: 'Легендарная броня коня + усиленный таран', cost: { mithril: 10, steel: 8 }, horseArmorUnlock: 'mithril' },
  { id: 'c_war_horse', cat: 'tools', name: 'Броня Боевого Коня', icon: 'horse_war', desc: 'Открывает Боевого Коня (таран + стрельба на скаку)', cost: { iron: 16, wheat: 6, gold: 60 }, mountUnlock: 'horse_war' },

  { id: 'c_torch', cat: 'blocks', name: 'Факелы (×4)', icon: 'torch_inventory', desc: 'Освещают тьму в шахте и ночью', cost: { wood: 3, coal: 2 }, give: { torches: 4 } },
  { id: 'c_fence', cat: 'blocks', name: 'Секции Забора (×4)', icon: 'fence_inventory', desc: 'Быстрая установка укреплений из хотбара', cost: { wood: 6 }, give: { fenceItems: 4 } },
  { id: 'c_chest', cat: 'blocks', name: 'Сундук (×1)', icon: 'chest_inventory', desc: 'Дополнительное хранилище для добычи', cost: { wood: 8, iron: 2 }, give: { chestItems: 1 } },

  { id: 'c_medkit', cat: 'surv', name: 'Аптечка (×2)', icon: 'medkit_inventory', desc: 'Мгновенно восстанавливает +75 HP', cost: { wheat: 3, strawberry: 2, gold: 10 }, give: { medkits: 2 } },
  { id: 'c_bread', cat: 'surv', name: 'Свежий Хлеб (×2)', icon: 'fresh_bread', desc: '+35 Сытости, +15 HP', cost: { wheat: 3 }, give: { bread: 2 } },
  { id: 'c_steak', cat: 'surv', name: 'Жареный Стейк (×2)', icon: 'fried_steak', desc: '+45 Сытости, +20 HP', cost: { rawMeat: 2, coal: 1 }, give: { cookedMeat: 2 } },
  { id: 'c_cheese', cat: 'surv', name: 'Фермерский Сыр (×2)', icon: 'cheese_inventory', desc: '+50 Сытости, +15 HP', cost: { milk: 2 }, give: { cheese: 2 } },
  { id: 'c_meat_car', cat: 'surv', name: 'Мясо с Морковью', icon: 'meat_with_carrots_inventory', desc: 'Бафф ×2 добыча в шахте на 5 мин + 25 HP', cost: { rawMeat: 2, carrot: 2 }, give: { meatCarrots: 1 } },
  { id: 'c_soup', cat: 'surv', name: 'Тыквенный Суп', icon: 'pumpkin_soup_inventory', desc: 'Щит -35% урона на 5 мин + 45 Сытости', cost: { pumpkin: 2, milk: 1 }, give: { pumpkinSoup: 1 } },
  { id: 'c_pie', cat: 'surv', name: 'Клубничный Пирог', icon: 'strawberry_pie_inventory', desc: '+30% скорость бега на 5 мин + 40 Сытости', cost: { strawberry: 2, wheat: 2 }, give: { strawberryPie: 1 } },
  { id: 'c_fish', cat: 'surv', name: 'Царская Уха', icon: 'cooked_fish_inventory', desc: '+55 Сытости, +35 HP и +30% скорость на 5 мин', cost: { rawFish: 2, carrot: 1 }, give: { cookedFish: 1 } },

  // === V16: ПРОМЕЖУТОЧНЫЕ МАТЕРИАЛЫ, ЭКИПИРОВКА, КУЛИНАРИЯ И БОЕВЫЕ РАСХОДНИКИ ===
  { id: 'mat_rope', cat: 'blocks', name: 'Прочная верёвка', icon: 'mat_rope', desc: 'Материал ремесла для рюкзака, сбруи и композитного лука', cost: { res_plant_fiber: 3 }, give: { mat_rope: 1 } },
  { id: 'mat_tanned_leather', cat: 'blocks', name: 'Выделанная кожа', icon: 'mat_tanned_leather', desc: 'Прочная кожа для снаряжения и сбруи', cost: { res_hide: 2, res_tree_resin: 1 }, give: { mat_tanned_leather: 1 } },
  { id: 'mat_glass', cat: 'blocks', name: 'Стекло (выплавка)', icon: 'mat_glass', desc: 'Переплавляется из кварцевого песка для колб и Алхимической лаборатории', cost: { res_quartz_sand: 2, coal: 1 }, give: { mat_glass: 1 } },
  { id: 'mat_gold_ingot', cat: 'blocks', name: 'Золотой слиток (Печь Ур.4+)', icon: 'mat_gold_ingot', desc: 'Выплавляется из 2× Золотой руды + 1× Угля для чеканки Монет Долины', cost: { res_gold_ore: 2, coal: 1 }, give: { mat_gold_ingot: 1 } },

  { id: 'craft_reinforced_backpack', cat: 'tools', name: 'Укреплённый рюкзак', icon: 'craft_reinforced_backpack', desc: 'Навсегда увеличивает вместимость личного инвентаря на +10 слотов', cost: { mat_tanned_leather: 4, mat_rope: 2, iron: 2 }, oneTimeUpgrade: 'reinforced_backpack' },
  { id: 'craft_horse_saddle', cat: 'tools', name: 'Конская сбруя', icon: 'craft_horse_saddle', desc: 'Навсегда +15% скорости на коне и -50% расхода выносливости в прыжке', cost: { mat_tanned_leather: 5, mat_rope: 3, iron: 2 }, oneTimeUpgrade: 'horse_saddle' },
  { id: 'craft_composite_bow', cat: 'tools', name: 'Усиленный композитный лук', icon: 'craft_composite_bow', desc: 'Навсегда +45% урона и +35% дальности стрел (перезарядка 1.5с)', cost: { wood: 4, mat_rope: 2, mat_tanned_leather: 2, res_tree_resin: 1 }, oneTimeUpgrade: 'composite_bow', give: { hasBow: 1 } },
  { id: 'ammo_fire_arrows', cat: 'tools', name: 'Огненные стрелы (×10)', icon: 'ammo_fire_arrows', desc: 'Повышенный урон по врагам и боссам + поджог цели на 3 сек', cost: { wood: 2, coal: 1, res_tree_resin: 1 }, give: { ammo_fire_arrows: 10 } },
  { id: 'item_repair_kit', cat: 'blocks', name: 'Ремкомплект', icon: 'item_repair_kit', desc: 'Мгновенно чинит любое повреждённое здание базы в 1 клик', cost: { wood: 3, iron: 1, res_tree_resin: 1 }, give: { item_repair_kit: 1 } },

  { id: 'food_hearty_stew', cat: 'surv', name: 'Сытное рагу', icon: 'food_hearty_stew', desc: '+80% Сытости, +30 HP и бафф «Сытость путника» (+15% скорости на 10 мин)', cost: { rawMeat: 2, carrot: 2 }, give: { food_hearty_stew: 1 } },
  { id: 'food_berry_pie', cat: 'surv', name: 'Ягодный пирог', icon: 'food_berry_pie', desc: '+50% Сытости и мгновенно +15⚡ выносливости/энергии бура', cost: { res_berries: 3, wheat: 2 }, give: { food_berry_pie: 1 } }
];

// === V16: РЕЦЕПТЫ ЗЕЛЬЕВАРЕНИЯ В АЛХИМИЧЕСКОЙ ЛАБОРАТОРИИ (ПЕЧЬ УР. 7+) ===
const ALCHEMY_RECIPES = [
  {
    id: 'potion_energy_brew',
    icon: 'potion_energy_brew',
    minFurnaceLv: 7,
    cost: { res_cactus_juice: 2, res_medicinal_herbs: 2, mat_glass: 1 },
    give: { potion_energy_brew: 1 }
  },
  {
    id: 'potion_healing_elixir',
    icon: 'potion_healing_elixir',
    minFurnaceLv: 7,
    cost: { res_medicinal_herbs: 3, res_cactus_juice: 1, mat_glass: 1 },
    give: { potion_healing_elixir: 1 }
  },
  {
    id: 'potion_frost_shield',
    icon: 'potion_frost_shield',
    minFurnaceLv: 7,
    cost: { res_frost_crystal: 2, res_tree_resin: 2, mat_glass: 1 },
    give: { potion_frost_shield: 1 }
  },
  {
    id: 'potion_stone_skin',
    icon: 'potion_stone_skin',
    minFurnaceLv: 7,
    cost: { res_frost_crystal: 2, iron: 2, res_medicinal_herbs: 1, mat_glass: 1 },
    give: { potion_stone_skin: 1 }
  }
];

// === V16: СПРАВОЧНИК ТОВАРОВ «РЫНКА ДОЛИНЫ» (КОРИДОР ЦЕН 50%–200%, ПРИВЯЗКА К ПЕЧИ) ===
const VALLEY_MARKET_CATALOG = [
  // Базовые ресурсы (Печь Ур. 1+)
  { id: 'wood', basePrice: 3, minFurnaceLv: 1, cat: 'res', pack: 5 },
  { id: 'stone', basePrice: 4, minFurnaceLv: 1, cat: 'res', pack: 5 },
  { id: 'coal', basePrice: 6, minFurnaceLv: 1, cat: 'res', pack: 5 },
  { id: 'iron', basePrice: 10, minFurnaceLv: 1, cat: 'res', pack: 3 },
  { id: 'wheat', basePrice: 4, minFurnaceLv: 1, cat: 'food', pack: 5 },
  { id: 'carrot', basePrice: 5, minFurnaceLv: 1, cat: 'food', pack: 5 },
  { id: 'rawMeat', basePrice: 8, minFurnaceLv: 1, cat: 'food', pack: 3 },
  { id: 'res_berries', basePrice: 5, minFurnaceLv: 1, cat: 'food', pack: 5 },
  // Ресурсы биомов (Печь Ур. 2–5)
  { id: 'res_plant_fiber', basePrice: 5, minFurnaceLv: 2, cat: 'res', pack: 5 },
  { id: 'res_hide', basePrice: 12, minFurnaceLv: 2, cat: 'res', pack: 3 },
  { id: 'res_tree_resin', basePrice: 14, minFurnaceLv: 2, cat: 'res', pack: 3 },
  { id: 'res_quartz_sand', basePrice: 12, minFurnaceLv: 2, cat: 'res', pack: 4 },
  { id: 'res_cactus_juice', basePrice: 15, minFurnaceLv: 3, cat: 'res', pack: 3 },
  { id: 'res_medicinal_herbs', basePrice: 16, minFurnaceLv: 3, cat: 'res', pack: 3 },
  { id: 'res_frost_crystal', basePrice: 28, minFurnaceLv: 4, cat: 'res', pack: 2 },
  // Материалы ремесла (Печь Ур. 2–4)
  { id: 'mat_rope', basePrice: 18, minFurnaceLv: 2, cat: 'mat', pack: 2 },
  { id: 'mat_glass', basePrice: 26, minFurnaceLv: 3, cat: 'mat', pack: 2 },
  { id: 'mat_tanned_leather', basePrice: 34, minFurnaceLv: 3, cat: 'mat', pack: 2 },
  { id: 'steel', basePrice: 24, minFurnaceLv: 3, cat: 'mat', pack: 2 },
  { id: 'parts', basePrice: 30, minFurnaceLv: 3, cat: 'mat', pack: 2 },
  { id: 'res_gold_ore', basePrice: 22, minFurnaceLv: 4, cat: 'res', pack: 2 },
  { id: 'mat_gold_ingot', basePrice: 52, minFurnaceLv: 4, cat: 'mat', pack: 1 },
  // Кулинария и расходники (Печь Ур. 2–4)
  { id: 'food_berry_pie', basePrice: 28, minFurnaceLv: 2, cat: 'food', pack: 1 },
  { id: 'food_hearty_stew', basePrice: 44, minFurnaceLv: 3, cat: 'food', pack: 1 },
  { id: 'item_repair_kit', basePrice: 48, minFurnaceLv: 3, cat: 'consumable', pack: 1 },
  { id: 'ammo_fire_arrows', basePrice: 36, minFurnaceLv: 4, cat: 'consumable', pack: 10 },
  // Алхимические зелья (Печь Ур. 6–7)
  { id: 'potion_energy_brew', basePrice: 95, minFurnaceLv: 6, cat: 'potion', pack: 1 },
  { id: 'potion_healing_elixir', basePrice: 110, minFurnaceLv: 6, cat: 'potion', pack: 1 },
  { id: 'potion_frost_shield', basePrice: 120, minFurnaceLv: 7, cat: 'potion', pack: 1 },
  { id: 'potion_stone_skin', basePrice: 135, minFurnaceLv: 7, cat: 'potion', pack: 1 }
];

const SKILL_TREE_DEF = {
  warrior: {
    title: '⚔️ Ветка Воина',
    skills: [
      { id: 'w_crit', name: 'Критический удар', max: 3, desc: '+15% шанс двойного урона мечом и луком за уровень' },
      { id: 'w_hp', name: 'Крепкое тело', max: 3, desc: '+25 к максимальному здоровью за уровень' },
      { id: 'w_bow', name: 'Меткий стрелок', max: 3, desc: '+20% урона и дальности Боевого Лука за уровень' }
    ]
  },
  gatherer: {
    title: '⛏️ Ветка Добытчика',
    skills: [
      { id: 'g_double', name: 'Двойная жила', max: 3, desc: '+15% шанс получить ×2 ресурсов с дерева или руды' },
      { id: 'g_hunger', name: 'Выносливость', max: 3, desc: '-20% расхода сытости при беге, бое и рубке' },
      { id: 'g_crops', name: 'Зелёный палец', max: 3, desc: '+35% скорость роста грядок и саженцев' }
    ]
  },
  ruler: {
    title: '👑 Ветка Правителя',
    skills: [
      { id: 'r_contracts', name: 'Логистика', max: 3, desc: '-15% длительности контрактов нанятых рабочих' },
      { id: 'r_diplomacy', name: 'Дипломат', max: 3, desc: '-15% цены даров и интриг с племенами' },
      { id: 'r_hospital', name: 'Полевая медицина', max: 2, desc: '-1 мин лечения раненых стражей в Больнице' }
    ]
  }
};

const WORKER_CONTRACTS = [
  { id: 'w_wood_fast', worker: 'Лесоруб (Быстрый)', icon: 'forester', desc: '+14 Дерева, +6 Семян на Склад', costGold: 15, durationSec: 60, reward: { wood: 14, seed_wheat: 6, res_tree_resin: 2 } },
  { id: 'w_stone_fast', worker: 'Каменотёс (Быстрый)', icon: 'miner', desc: '+14 Камня, +6 Угля на Склад', costGold: 18, durationSec: 90, reward: { stone: 14, coal: 6 } },
  { id: 'w_iron_mid', worker: 'Рудокоп (Средний)', icon: 'miner', desc: '+16 Железа, +10 Угля, +4 Обсидиана', costGold: 45, durationSec: 600, reward: { iron: 16, coal: 10, obsidian: 4 } },
  { id: 'w_farm_mid', worker: 'Фермер (Средний)', icon: 'dealer', desc: '+12 Пшеницы, +8 Моркови, +6 Тыкв', costGold: 35, durationSec: 480, reward: { wheat: 12, carrot: 8, pumpkin: 6 } },
  { id: 'w_deep_long', worker: 'Глубинная Экспедиция (2ч)', icon: 'miner', desc: '+14 Алмазов, +10 Мифрила, +10 Рубинов', costGold: 140, durationSec: 7200, reward: { diamond: 14, mithril: 10, ruby: 10 } },
  { id: 'w_mega_8h', worker: 'Караван Долины (8ч)', icon: 'wandering_merchant', desc: '+80 Дерева, +80 Камня, +40 Железа, +25 Мифрила', costGold: 260, durationSec: 28800, reward: { wood: 80, stone: 80, iron: 40, mithril: 25, gold: 200 } }
];

const RELICS_INFO = [
  { id: 'relic_ice', name: 'Реликвия Льда', icon: 'relic_ice', source: 'Вождь Снежного племени / Ледяная Цитадель' },
  { id: 'relic_jungle', name: 'Реликвия Джунглей', icon: 'relic_jungle', source: 'Вождь Племени Джунглей / Храм Джунглей' },
  { id: 'relic_desert', name: 'Реликвия Песков', icon: 'relic_desert', source: 'Вождь Кочевников / Великая Пирамида' },
  { id: 'relic_mine', name: 'Реликвия Глубин', icon: 'relic_mine', source: 'Редкий сундук на 3-м этаже Шахты' }
];

const DAILY_REWARDS_7 = [
  { title: 'День 1', icon: 'coal_ore', desc: '+45 Угля, +60 Золота', reward: { coal: 45, gold: 60 } },
  { title: 'День 2', icon: 'speedup_clock_icon', desc: '+50 Дерева, +25 Руды, +1 Ускоритель', reward: { wood: 50, iron: 25, speedups: 1 } },
  { title: 'День 3', icon: 'steel_ingot_icon', desc: '+45 Провизии, +18 Стали, +90 Золота', reward: { provisions: 45, steel: 18, gold: 90 } },
  { title: 'День 4', icon: 'parts_gear_icon', desc: '+80 Угля, +16 Деталей, +2 Ускорителя', reward: { coal: 80, parts: 16, speedups: 2 } },
  { title: 'День 5', icon: 'blueprint_icon', desc: '+30 Стали, +140 Золота, +1 Чертёж', reward: { steel: 30, gold: 140, blueprints: 1 } },
  { title: 'День 6', icon: 'speedup_clock_icon', desc: '+120 Угля, +28 Деталей, +3 Ускорителя', reward: { coal: 120, parts: 28, speedups: 3 } },
  { title: 'День 7', icon: 'unit_armored_car', desc: 'Редкий чертёж бронемашины (×3) + 8 Ускорителей + 300 Золота!', reward: { blueprints: 3, speedups: 8, gold: 300, steel: 45 } }
];

const STARS_SHOP_ITEMS = [
  { id: 'coin_pouch_250', stars: 25, oneTime: false, icon: 'item_coin_pouch' },
  { id: 'coin_pouch_750', stars: 65, oneTime: false, icon: 'item_coin_pouch' },
  { id: 'coin_pouch_2000', stars: 150, oneTime: false, icon: 'item_coin_pouch' },
  { id: 'return_stone', stars: 35, oneTime: true, icon: 'return_stone' },
  { id: 'fuel_boost_pack', stars: 35, oneTime: false, dailyCap: 3, icon: 'coal_ore' },
  { id: 'starter_survivor_pack', stars: 45, oneTime: true, icon: 'explorers_kit_inventory' },
  { id: 'valley_shield_24h', stars: 50, oneTime: false, icon: 'iron_armor_inventory' },
  { id: 'clan_supply_chest', stars: 75, oneTime: false, requiresClan: true, icon: 'rare_chest' },
  { id: 'armored_commander_pack', stars: 120, oneTime: false, cooldownDays: 30, minFurnaceLv: 3, icon: 'unit_armored_car' },
  { id: 'valley_season_pass', stars: 195, oneTime: false, durationDays: 30, icon: 'rulers_treasury' },
  { id: 'vip_keeper_30d', stars: 295, oneTime: false, durationDays: 30, icon: 'ancient_altar' }
];

// =========================================================================
// 4. ЗВУКОВОЙ ДВИЖОК (КОМФОРТНЫЙ БАЛАНС, РАЗБЛОКИРОВКА iOS/Android, АВТОПОДГРУЗКА)
// =========================================================================
const SOUND_STORAGE_KEY = 'valley_chronicles_sound';
const AUDIO_EXTENSIONS = ['.mp3', '.ogg', '.wav'];
const AUDIO_MIME = { '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
// Опциональная карта внешних аудиодорожек (если появятся файлы mp3/wav/ogg, загрузятся автоматически)
const AUDIO_TRACKS = {};

const SoundEngine = {
  ctx: null,
  masterGain: null,
  compressor: null,
  ambientGain: null,
  sfxGain: null,
  alertGain: null,
  unlocked: false,
  enabled: (() => {
    try { return localStorage.getItem(SOUND_STORAGE_KEY) !== '0'; } catch (e) { return true; }
  })(),

  // Точные уровни громкости
  VOL_AMBIENT: 0.10,   // 0.08–0.12 (мягкий фоновый эмбиент долины)
  VOL_SFX: 0.25,       // 0.22–0.28 (клики, меню, стройка, сбор ресурсов)
  VOL_ALERT: 0.17,     // 0.15–0.20 (тревога, урон, события)

  // Состояние фонового эмбиента и защита от наложения звуков
  ambientTimer: null,
  ambientBreezeNode: null,
  ambientFilter: null,
  ambientStep: 0,
  weatherMode: 'sunny',
  externalAudios: {},
  lastPlayedAt: {},
  activeAlertNodes: [],

  init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-16, this.ctx.currentTime);
        this.compressor.knee.setValueAtTime(18, this.ctx.currentTime);
        this.compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
        this.compressor.attack.setValueAtTime(0.005, this.ctx.currentTime);
        this.compressor.release.setValueAtTime(0.15, this.ctx.currentTime);

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(this.enabled ? 1.0 : 0.0, this.ctx.currentTime);

        this.ambientGain = this.ctx.createGain();
        this.ambientGain.gain.setValueAtTime(this.VOL_AMBIENT, this.ctx.currentTime);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.setValueAtTime(this.VOL_SFX, this.ctx.currentTime);

        this.alertGain = this.ctx.createGain();
        this.alertGain.gain.setValueAtTime(this.VOL_ALERT, this.ctx.currentTime);

        this.ambientGain.connect(this.compressor);
        this.sfxGain.connect(this.compressor);
        this.alertGain.connect(this.compressor);
        this.compressor.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
      } catch (e) {
        return;
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.unlocked && this.ctx) {
      try {
        // Принудительная разблокировка iOS Safari / Android WebView тихим буфером
        const silentBuf = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(this.ctx.destination);
        src.start(0);
        this.unlocked = true;
      } catch (e) {}
    }

    this.syncMasterMute();
    if (this.enabled) {
      this.startAmbientLoop();
    }
  },

  syncMasterMute() {
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.enabled ? 1.0 : 0.0, now, 0.025);
    }
    Object.values(this.externalAudios).forEach(el => {
      try {
        el.muted = !this.enabled;
        if (!this.enabled && !el.paused) el.pause();
        else if (this.enabled && el.dataset?.loopAmbient === '1' && el.paused) el.play().catch(() => {});
      } catch (e) {}
    });
    if (!this.enabled) {
      this.stopAmbientLoop();
    } else if (this.unlocked) {
      this.startAmbientLoop();
    }
  },

  // Автоподгрузка внешнего аудиофайла с подбором расширения (.mp3 / .ogg / .wav)
  loadExternalAudio(key, basePath, { loop = false, volume = this.VOL_SFX } = {}) {
    if (!basePath || this.externalAudios[key]) return this.externalAudios[key] || null;
    const probe = document.createElement('audio');
    const orderedExts = [...AUDIO_EXTENSIONS].sort((a, b) => {
      const ca = probe.canPlayType(AUDIO_MIME[a] || '') ? 1 : 0;
      const cb = probe.canPlayType(AUDIO_MIME[b] || '') ? 1 : 0;
      return cb - ca;
    });
    const stripped = basePath.replace(/\.(mp3|wav|ogg)$/i, '');
    const candidates = basePath.match(/\.(mp3|wav|ogg)$/i)
      ? [basePath, ...orderedExts.map(e => stripped + e).filter(u => u !== basePath)]
      : orderedExts.map(e => stripped + e);

    let idx = 0;
    const audio = new Audio();
    audio.loop = loop;
    audio.volume = volume;
    audio.muted = !this.enabled;
    audio.preload = 'none';
    if (loop) audio.dataset.loopAmbient = '1';

    audio.onerror = () => {
      idx++;
      if (idx < candidates.length) {
        audio.src = candidates[idx];
      } else {
        audio.onerror = null;
        delete this.externalAudios[key];
      }
    };
    audio.src = candidates[0];
    this.externalAudios[key] = audio;
    return audio;
  },

  startAmbientLoop() {
    if (!this.enabled || !this.ctx || this.ambientTimer) return;

    // Если подключена внешняя фоновая музыка в AUDIO_TRACKS.ambient — играем её на громкости 0.10
    if (AUDIO_TRACKS.ambient) {
      const ext = this.loadExternalAudio('ambient', AUDIO_TRACKS.ambient, { loop: true, volume: this.VOL_AMBIENT });
      if (ext) ext.play().catch(() => {});
    }

    // Мягкий непрерывный ветерок долины (розовый/отфильтрованный шум с плавным зацикливанием)
    try {
      if (!this.ambientBreezeNode) {
        const sr = this.ctx.sampleRate;
        const len = sr * 3;
        const buf = this.ctx.createBuffer(1, len, sr);
        const data = buf.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < len; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.950 * b2 + white * 0.048;
          // Плавная кроссфейд-огибающая на краях буфера для бесшовного цикла
          const edge = Math.min(1, i / (sr * 0.15), (len - i) / (sr * 0.15));
          data[i] = (b0 + b1 + b2) * 0.22 * edge;
        }
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(this.weatherMode === 'rain' || this.weatherMode === 'storm' ? 680 : 340, this.ctx.currentTime);

        const breezeGain = this.ctx.createGain();
        breezeGain.gain.setValueAtTime(0.32, this.ctx.currentTime);

        src.connect(filter);
        filter.connect(breezeGain);
        breezeGain.connect(this.ambientGain);
        src.start();

        this.ambientBreezeNode = src;
        this.ambientFilter = filter;
      }
    } catch (e) {}

    // Спокойная мелодичная пентатоника долины (мягкий фон)
    const chords = [
      [261.63, 329.63, 392.00], // C major
      [220.00, 261.63, 329.63], // A minor
      [174.61, 220.00, 261.63], // F major
      [196.00, 246.94, 293.66]  // G major
    ];
    const playSoftPadNote = () => {
      if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const chord = chords[this.ambientStep % chords.length];
      this.ambientStep++;
      const freq = chord[this.ambientStep % chord.length];
      try {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const flt = this.ctx.createBiquadFilter();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(750, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.28, now + 0.45);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 2.8);
        osc.connect(flt);
        flt.connect(g);
        g.connect(this.ambientGain);
        osc.start(now);
        osc.stop(now + 2.9);
      } catch (e) {}
    };

    playSoftPadNote();
    this.ambientTimer = setInterval(playSoftPadNote, 3200);
  },

  stopAmbientLoop() {
    if (this.ambientTimer) {
      clearInterval(this.ambientTimer);
      this.ambientTimer = null;
    }
    if (this.ambientBreezeNode) {
      try { this.ambientBreezeNode.stop(); } catch (e) {}
      this.ambientBreezeNode = null;
      this.ambientFilter = null;
    }
  },

  canPlayTag(tag, minGapMs) {
    const now = performance.now();
    const prev = this.lastPlayedAt[tag] || 0;
    if (now - prev < minGapMs) return false;
    this.lastPlayedAt[tag] = now;
    return true;
  },

  tone({ freq, endFreq = null, dur = 0.09, type = 'triangle', gain = 0.7, channel = 'sfx', tag = 'sfx', cooldownMs = 35, filterHz = 2200 }) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    if (cooldownMs > 0 && !this.canPlayTag(tag, cooldownMs)) return;

    try {
      const now = this.ctx.currentTime;
      const dest = channel === 'alert' ? this.alertGain : (channel === 'ambient' ? this.ambientGain : this.sfxGain);

      // Защита от наложения тревожных звуков: максимум 1–2 активных алерта
      if (channel === 'alert') {
        while (this.activeAlertNodes.length >= 2) {
          const old = this.activeAlertNodes.shift();
          try { old.stop(); } catch (e) {}
        }
      }

      const o = this.ctx.createOscillator();
      const flt = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, now);
      if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);

      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(filterHz, now);

      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(Math.min(1.0, gain), now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);

      o.connect(flt);
      flt.connect(g);
      g.connect(dest);
      o.start(now);
      o.stop(now + dur + 0.01);

      if (channel === 'alert') {
        this.activeAlertNodes.push(o);
        o.onended = () => {
          const idx = this.activeAlertNodes.indexOf(o);
          if (idx !== -1) this.activeAlertNodes.splice(idx, 1);
        };
      }
    } catch (e) {}
  },

  // UI, меню, строительство и сбор ресурсов (комфортная средняя громкость 0.22–0.28 через sfxGain=0.25)
  playClick() { this.tone({ freq: 520, endFreq: 390, dur: 0.055, type: 'sine', gain: 0.85, tag: 'ui_click', cooldownMs: 45, filterHz: 1800 }); },
  playMenuOpen() { this.tone({ freq: 360, endFreq: 540, dur: 0.085, type: 'triangle', gain: 0.82, tag: 'ui_menu', cooldownMs: 80, filterHz: 1800 }); },
  playBuild() { this.tone({ freq: 210, endFreq: 320, dur: 0.11, type: 'triangle', gain: 0.95, tag: 'build', cooldownMs: 60, filterHz: 1500 }); },
  playCraft() {
    this.tone({ freq: 420, endFreq: 620, dur: 0.09, type: 'triangle', gain: 0.9, tag: 'craft', cooldownMs: 80, filterHz: 2000 });
  },
  playHitWood() { this.tone({ freq: 185, endFreq: 95, dur: 0.08, type: 'triangle', gain: 0.92, tag: 'wood', cooldownMs: 55, filterHz: 1200 }); },
  playHitStone() { this.tone({ freq: 410, endFreq: 210, dur: 0.075, type: 'triangle', gain: 0.88, tag: 'stone', cooldownMs: 55, filterHz: 2000 }); },
  playHitAnimal() { this.tone({ freq: 245, endFreq: 120, dur: 0.095, type: 'triangle', gain: 0.9, tag: 'hit', cooldownMs: 70, filterHz: 1400 }); },
  playDig() { this.tone({ freq: 145, endFreq: 78, dur: 0.09, type: 'triangle', gain: 0.92, tag: 'dig', cooldownMs: 60, filterHz: 1100 }); },
  playJump() { this.tone({ freq: 310, endFreq: 510, dur: 0.12, type: 'sine', gain: 0.88, tag: 'jump', cooldownMs: 85, filterHz: 1900 }); },
  playBowShot() { this.tone({ freq: 620, endFreq: 240, dur: 0.09, type: 'triangle', gain: 0.85, tag: 'bow', cooldownMs: 65, filterHz: 2200 }); },

  // Тревожные события и уведомления (не выше 0.15–0.20 через alertGain=0.17 + защита от наложения)
  playAlert() { this.tone({ freq: 330, endFreq: 250, dur: 0.22, type: 'triangle', gain: 0.9, channel: 'alert', tag: 'alert', cooldownMs: 420, filterHz: 1200 }); },
  playPlayerHurt() { this.tone({ freq: 165, endFreq: 85, dur: 0.15, type: 'sawtooth', gain: 0.82, channel: 'alert', tag: 'hurt', cooldownMs: 320, filterHz: 850 }); },
  playThunder() { this.tone({ freq: 72, endFreq: 36, dur: 0.48, type: 'sawtooth', gain: 0.78, channel: 'alert', tag: 'thunder', cooldownMs: 1200, filterHz: 420 }); },

  updateWeatherAmbience(wType) {
    this.weatherMode = wType || 'sunny';
    if (this.ctx && this.ambientFilter) {
      const targetHz = (wType === 'rain' || wType === 'storm') ? 680 : (wType === 'night' ? 240 : 340);
      this.ambientFilter.frequency.setTargetAtTime(targetHz, this.ctx.currentTime, 0.4);
    }
  },
  updateWaterProximity() {}
};

// Глобальная принудительная разблокировка звука при первом касании/клике (iOS & Android)
(function bindAudioUnlock() {
  const unlockHandler = () => {
    SoundEngine.init();
  };
  ['pointerdown', 'touchstart', 'mousedown', 'keydown'].forEach(ev => {
    window.addEventListener(ev, unlockHandler, { passive: true, capture: true });
  });
})();

function updateSoundButtonsUI() {
  const menuBtn = document.getElementById('btnSoundToggle');
  if (menuBtn) {
    menuBtn.textContent = SoundEngine.enabled
      ? (typeof t === 'function' ? t('panel.menu.sound_on') : '🔊 Звуки и атмосфера: ВКЛ')
      : (typeof t === 'function' ? t('panel.menu.sound_off') : '🔇 Звуки и атмосфера: ВЫКЛ');
  }
  const hudBtn = document.getElementById('btnHudSound');
  if (hudBtn) {
    hudBtn.textContent = SoundEngine.enabled ? '🔊' : '🔇';
    hudBtn.classList.toggle('muted', !SoundEngine.enabled);
  }
}

function toggleGameSound() {
  SoundEngine.enabled = !SoundEngine.enabled;
  try { localStorage.setItem(SOUND_STORAGE_KEY, SoundEngine.enabled ? '1' : '0'); } catch (e) {}
  if (SoundEngine.enabled) {
    SoundEngine.init();
    SoundEngine.syncMasterMute();
    SoundEngine.playClick();
  } else {
    SoundEngine.syncMasterMute();
  }
  updateSoundButtonsUI();
}

// =========================================================================
// 5. ГЛОБАЛЬНОЕ СОСТОЯНИЕ, ЭКОНОМИКА БАЗЫ ВЫЖИВАНИЯ И СОХРАНЕНИЯ (v9)
// =========================================================================
const BASE_STORAGE_DEFAULTS = {
  coal: 100,
  iron: 90,
  steel: 60,
  provisions: 90,
  parts: 50
};

const FURNACE_MODES = {
  eco: { id: 'eco', coalPerMinBase: 1.4, targetTemp: 12, prodMult: 0.85, heatRadiusTiles: 9.5, color: '#fbbf24' },
  normal: { id: 'normal', coalPerMinBase: 3.0, targetTemp: 22, prodMult: 1.0, heatRadiusTiles: 13.0, color: '#f97316' },
  overdrive: { id: 'overdrive', coalPerMinBase: 6.2, targetTemp: 34, prodMult: 1.45, heatRadiusTiles: 16.5, color: '#ef4444' }
};

function getNextRaidDelayMs() {
  // Регулярные набеги каждые 15–20 минут (900–1200 секунд)
  const sec = 900 + Math.floor(Math.random() * 301);
  return sec * 1000;
}

function createDefaultState() {
  const tgName = tg?.initDataUnsafe?.user?.first_name || '';
  return {
    playerName: tgName ? tgName.slice(0, 18) : 'Герой',
    scene: 'world',
    interiorType: 'house',
    interiorBuildingUid: null,
    interiorDrawerOpen: true,
    returnPos: { x: 210.5 * TILE_W, y: 152.8 * TILE_H },
    hp: 100, food: 100, xp: 0, level: 1,
    difficulty: 'normal',
    skillPoints: 0, spentSkillPoints: 0,
    skills: { w_crit: 0, w_hp: 0, w_bow: 0, g_double: 0, g_hunger: 0, g_crops: 0, r_contracts: 0, r_diplomacy: 0, r_hospital: 0 },
    rulerTitle: 'Поселенец', reputation: 0, questStep: 0,

    gold: 90, valley_coins: 100, res_gold_ore: 0, mat_gold_ingot: 0, seed_golden_apple: 0,
    wood: 36, stone: 28, dirt: 0, sand: 0,
    coal: 48, iron: 24, steel: 0, provisions: 36, parts: 0, blueprints: 0, speedups: 6,
    energy_crystals: 0, valley_blueprints: 0,
    speedupsPack: { '5m': 4, '15m': 2, '1h': 0, '4h': 0 },
    localSpeedupDaily: { date: '', byBuilding: {} },
    furnaceStar: 0,
    furnaceTemperStage: 0,
    furnaceTempered: false,
    drillEnergy: 100,
    drillUpdatedAt: Date.now(),
    drillRefillDate: '',
    maxMineFloor: 1,
    autoDrillClaimedAt: Date.now() - 1800000,
    techLevels: { economy: 0, engineering: 0, military: 0 },
    techResearch: {},
    mineRespawnQueue: [],
    autoWalkTarget: null,
    interiorTab: 'functions',
    unitLevels: { infantry: 1, archer: 1, armored_car: 1 },
    nextRaidAt: Date.now() + getNextRaidDelayMs(),
    raidWaveNum: 0,
    activeRaidEnemies: [],
    activeExpedition: null,
    obsidian: 0, diamond: 0, ruby: 0, mithril: 0, depth_relics: 0,
    seeds: 0,
    seed_wheat: 6, seed_carrot: 3, seed_pumpkin: 0, seed_strawberry: 0,
    seed_berry: 2, seed_oak: 2, seed_pine: 0, seed_winter_pine: 0, seed_palm: 0,
    wheat: 3, carrot: 0, pumpkin: 0, strawberry: 0,
    milk: 0, truffle: 0, rawMeat: 0, rawFish: 0,
    bread: 3, cookedMeat: 0, cheese: 0, meatCarrots: 0, pumpkinSoup: 0, strawberryPie: 0, cookedFish: 0,
    res_quartz_sand: 0, mat_glass: 0, res_cactus_juice: 0, res_frost_crystal: 0,
    res_medicinal_herbs: 0, res_tree_resin: 0, res_plant_fiber: 0, res_hide: 0, res_berries: 0,
    mat_rope: 0, mat_tanned_leather: 0,
    food_hearty_stew: 0, food_berry_pie: 0, item_repair_kit: 0, ammo_fire_arrows: 0,
    potion_energy_brew: 0, potion_healing_elixir: 0, potion_frost_shield: 0, potion_stone_skin: 0,
    upgrades: { reinforced_backpack: false, horse_saddle: false, composite_bow: false },
    statusEffects: { poisonUntil: 0, burnUntil: 0 },
    lastBowShotAt: 0,
    torches: 4, medkits: 1, arrows: 0, hasBow: 0, hasFishingRod: 0, hasBoat: 0,
    hasWateringCan: 0, wateringCanWater: 0, savedAt: 0, dayTimeOffsetMs: 0,
    fenceItems: 0, chestItems: 0, treasureMaps: 0,

    // Механика Центральной Печи, слотов базы и офлайн-добычи
    furnaceMode: 'normal',
    temperature: 22,
    furnaceFrozen: false,
    lastVisitAt: Date.now(),
    baseSlots: [],
    baseProdAcc: { coal: 0, iron: 0, steel: 0, provisions: 0, parts: 0, gold: 0, coalBurn: 0 },
    pendingOfflineReward: null,
    selectedBaseBuildingUid: null,
    selectedBaseSlotId: null,

    axeTier: 1, pickTier: 1, swordTier: 1,
    equippedArmor: 'none',
    equippedHelmet: 'none',
    equippedHorseArmor: 'none',
    activeHorseSkin: 'default',
    unlockedHorseSkins: ['default'],
    ownedArmors: { leather: false, iron: false, obsidian: false, mithril: false },
    ownedHelmets: { leather: false, iron: false, mithril: false },
    ownedHorseArmors: { iron: false, mithril: false },
    unlockedDecors: {},
    ownedMounts: { horse_fast: false, horse_war: false, camel: false, snow_elk_mount: false, fire_stallion_mount: false, white_wolf_mount: false },
    activeMount: null, isMounted: false, isOnBoat: false, onTowerUid: null,

    activeSlot: 0,
    hotbarConfig: [...DEFAULT_HOTBAR_7],
    cfgSlotSelected: 0,
    selectedSapling: 'wheat',
    fenceDir: 'v',
    activePanel: null,
    activeWarTab: 'tribes',
    craftCategory: 'all',
    buildModeActive: false,
    buildSubMode: 'build',
    selectedBlueprint: 'house',
    movingBuilding: null,
    hoverTile: { tx: 150, ty: 113 },
    activeChestUid: null,
    chestStorage: { b_loot_storage: {}, house_main_chest: {} },

    weather: 'sunny', weatherTimer: 0, thunderTimer: 0, raidTimer: 0,
    dayTimeSec: 180,
    tilledTiles: [],
    worldRespawnQueue: [],
    activeBuffs: { speedUntil: 0, travelerSpeedUntil: 0, shieldUntil: 0, stoneSkinUntil: 0, frostShieldUntil: 0, miningUntil: 0 },
    activeJobs: [], activeTreasures: [], cargoTrains: [],
    placedTorches: { world: [], mine1: [], mine2: [], mine3: [], mine4: [], mine5: [], interior: [] },
    crops: [], lilyPads: [], birds: [], animals: [],
    tribes: [], tribeUnits: [], cityGuards: [],
    mineMonsters: { mine1: [], mine2: [], mine3: [], mine4: [], mine5: [] },
    projectiles: [], floatingTexts: [], exploredFog: {},

    relics: { relic_ice: false, relic_jungle: false, relic_desert: false, relic_mine: false },
    altarActivated: false, endgameWaveCount: 0,
    dailyStreak: 0, lastDailyClaimDate: '', referralsCount: 0,
    clan: null, merchantForceSpawn: false,
    starsPurchases: {
      starter_pack: false, return_stone: false, wolf_pet: false, fox_pet: false,
      firefly_pet: false, double_loot: false, elite_guards_count: 0
    },
    petStates: {},
    keybinds: { ...DEFAULT_KEYBINDS },
    listeningKeybind: null,
    tutorialStep: 0,
    tutorialDismissed: false
  };
}

let state = createDefaultState();

const player = {
  x: 210.5 * TILE_W, y: 152.8 * TILE_H, z: 0, vz: 0, vx: 0, vy: 0,
  radius: 13, facingLeft: false, swingTimer: 0, hitFlash: 0, ramCooldown: 0
};

const camera = {
  x: 0, y: 0,
  zoom: IS_MOBILE_DEVICE ? 0.92 : 1.05,
  targetZoom: IS_MOBILE_DEVICE ? 0.92 : 1.05
};

function getSkillLevel(id) { return (state.skills && state.skills[id]) ? state.skills[id] : 0; }
function getPlayerMaxHp() { return 100 + getSkillLevel('w_hp') * 25; }
function syncPlayerLevel() {
  const newLevel = Math.floor((state.xp || 0) / 200) + 1;
  if (newLevel > state.level) {
    const gained = newLevel - state.level;
    state.level = newLevel;
    state.skillPoints = (state.skillPoints || 0) + gained;
    if (typeof addFloatingText === 'function') {
      addFloatingText(player.x, player.y - 52, t('msg.level_up', { level: state.level, gained }), '#fde047');
    }
  }
}
function isMineScene() { return Boolean(state && state.scene && state.scene.startsWith('mine')); }
function hasBuiltStable() { return Boolean(typeof scenes !== 'undefined' && scenes.world && scenes.world.buildings.some(b => b.type === 'stable')); }
function isWanderingMerchantActive() {
  if (state.merchantForceSpawn) return true;
  const hasMill = Boolean(typeof scenes !== 'undefined' && scenes.world && scenes.world.buildings.some(b => b.type === 'mill'));
  if (!hasMill) return false;
  const day = new Date().getDay();
  return day === 0 || day === 6;
}
function getReputationInfo() {
  const r = state.reputation || 0;
  if (r >= 30) return { label: t('rep.peacemaker', { r }), desc: t('rep.peacemaker_desc'), tradeMult: 0.85, tributeMult: 1.0 };
  if (r <= -30) return { label: t('rep.conqueror', { r }), desc: t('rep.conqueror_desc'), tradeMult: 1.15, tributeMult: 1.25 };
  return { label: t('rep.neutral', { r }), desc: t('rep.neutral_desc'), tradeMult: 1.0, tributeMult: 1.0 };
}

// Строгий белый список предметов, разрешённых для панели быстрого доступа (слоты 1–7):
// ТОЛЬКО инструменты/оружие (вкл. лук, обычные и огненные стрелы), семена/саженцы, еда, зелья, ремкомплекты, аптечки и факелы!
// Новые ресурсы биомов (кварцевый песок, смола, кристаллы, травы, волокно, сок, шкуры, ягоды) и материалы (стекло, верёвка, кожа) — СТРОГО запрещены в хотбаре!
const HOTBAR_ALLOWED_IDS = new Set([
  'axe', 'pickaxe', 'drill', 'sword', 'shovel', 'hoe', 'watering_can', 'bow', 'arrows', 'ammo_fire_arrows', 'fishing_rod', 'boat_item',
  'seed_wheat', 'seed_carrot', 'seed_pumpkin', 'seed_strawberry', 'seed_golden_apple',
  'seed_berry', 'seed_oak', 'seed_pine', 'seed_winter_pine', 'seed_palm',
  'bread', 'cookedMeat', 'cheese', 'meatCarrots', 'pumpkinSoup', 'strawberryPie', 'cookedFish',
  'food_hearty_stew', 'food_berry_pie',
  'item_repair_kit', 'medkit', 'torch',
  'potion_energy_brew', 'potion_healing_elixir', 'potion_frost_shield', 'potion_stone_skin'
]);

function normalizeHotbarItemId(rawId) {
  if (!rawId) return null;
  const raw = String(rawId);
  if (raw === 'item_repair_kit') return 'item_repair_kit';
  if (raw === 'tool_watering_can' || raw === 'hasWateringCan') return 'watering_can';
  const id = raw.startsWith('item_') ? raw.slice(5) : raw;
  if (id === 'seeds') return 'seed_wheat';
  if (id === 'torches') return 'torch';
  if (id === 'medkits') return 'medkit';
  if (id === 'hasBow') return 'bow';
  if (id === 'hasFishingRod') return 'fishing_rod';
  if (id === 'hasBoat') return 'boat_item';
  return id;
}

function getInventorySlotLimit() {
  return 24 + (state?.upgrades?.reinforced_backpack ? 10 : 0);
}

function isAllowedInHotbar(rawId) {
  const id = normalizeHotbarItemId(rawId);
  return Boolean(id && HOTBAR_ALLOWED_IDS.has(id));
}

function sanitizeHotbarConfig() {
  if (!Array.isArray(state.hotbarConfig)) state.hotbarConfig = [...DEFAULT_HOTBAR_7];
  while (state.hotbarConfig.length < 7) state.hotbarConfig.push(null);
  state.hotbarConfig = state.hotbarConfig.slice(0, 7).map(raw => {
    const id = normalizeHotbarItemId(raw);
    return isAllowedInHotbar(id) ? id : null;
  });
}

function isHotbarItemOwned(itemId) {
  const id = normalizeHotbarItemId(itemId);
  if (!id || !isAllowedInHotbar(id)) return false;
  const baseTool = BASE_TOOLS_CATALOG.find(t => t.id === id);
  if (baseTool) {
    if (baseTool.alwaysOwned) return true;
    return (state[baseTool.countKey] || 0) > 0;
  }
  return (state[id] || 0) > 0;
}

function getHotbarItemSpec(itemId) {
  const id = normalizeHotbarItemId(itemId);
  if (!id || !isAllowedInHotbar(id)) return { id: null, name: t('common.empty'), icon: '', isEmpty: true };
  const baseTool = BASE_TOOLS_CATALOG.find(item => item.id === id);
  if (baseTool) return { ...baseTool, name: t(`tool.${baseTool.id}`) };
  const stItem = STORABLE_KEYS.find(s => s.key === id);
  if (stItem) {
    return { id, name: getResName(stItem.key), icon: stItem.ico, countKey: stItem.key, isResourceItem: true, edible: Boolean(stItem.edible) };
  }
  return { id: null, name: t('common.empty'), icon: '', isEmpty: true };
}

function getActiveHotbarTool() {
  const cfg = state.hotbarConfig || DEFAULT_HOTBAR_7;
  const id = normalizeHotbarItemId(cfg[state.activeSlot]);
  if (!id || !isHotbarItemOwned(id)) return { id: null, name: t('common.hand'), icon: '', isEmpty: true };
  return getHotbarItemSpec(id);
}

// =========================================================================
// ХЕЛПЕРЫ БАЗЫ ВЫЖИВАНИЯ: ПЕЧЬ, ЛИМИТЫ СКЛАДОВ, ПРОИЗВОДСТВО, ТАЙМЕРЫ
// =========================================================================
function getFurnaceBuilding() {
  if (typeof scenes === 'undefined' || !scenes.world) return null;
  return scenes.world.buildings.find(b => b.type === 'central_furnace') || null;
}

function getFurnaceLevel() {
  const f = getFurnaceBuilding();
  return f ? Math.max(1, f.level || 1) : 1;
}

function isBuildingUnderConstruction(b) {
  return Boolean(b && b.buildFinishAt && b.buildFinishAt > Date.now());
}

function getBaseBuildingSprite(b) {
  if (!b) return 'build_scaffold';
  if (isBuildingUnderConstruction(b)) return 'build_scaffold';
  const def = BUILDINGS_CATALOG[b.type];
  if (!def) return 'characters_hut';
  let baseKey = def.sprite;
  if (b.type === 'central_furnace') {
    if (typeof getEffectiveFurnaceSprite === 'function') {
      baseKey = getEffectiveFurnaceSprite(b);
    } else if (state.furnaceFrozen && def.frozenSprite) {
      baseKey = def.frozenSprite;
    } else if (Array.isArray(def.sprites) && def.sprites.length > 0) {
      const lv = Math.max(1, b.level || 1);
      baseKey = def.sprites[Math.min(def.sprites.length - 1, lv - 1)];
    }
  } else if (Array.isArray(def.sprites) && def.sprites.length > 0) {
    const lv = Math.max(1, b.level || 1);
    baseKey = def.sprites[Math.min(def.sprites.length - 1, lv - 1)];
  }
  if (b.isDamaged) {
    if (typeof resolveDamagedSpriteKey === 'function') {
      const dmgKey = resolveDamagedSpriteKey(baseKey);
      if (dmgKey) return dmgKey;
    }
    if (def.damagedSprite) return def.damagedSprite;
  }
  return baseKey;
}

// Экспоненциальная формула стоимости и эскалирующего времени строительства (Ур. 1 -> 10+)
const BUILD_TIMES_LV1_10 = [0, 20, 120, 600, 2100, 7200, 21600, 57600, 129600, 259200];

// Повышаем базовый maxLevel всех улучшаемых построек до 10 (+ звёзды Закалки Печи)
['base_mine', 'base_shop', 'warehouse', 'workshop', 'barracks', 'hangar', 'hospital', 'tech_archive', 'alchemy_lab', 'coin_press', 'tower', 'trap_spikes', 'trap_minefield', 'trap_turret'].forEach(k => {
  if (BUILDINGS_CATALOG[k]) {
    BUILDINGS_CATALOG[k].maxLevel = 10;
    if (k === 'tower') BUILDINGS_CATALOG[k].survivalBase = true;
  }
});

function getBaseBuildCost(type, targetLevel = 1) {
  const def = BUILDINGS_CATALOG[type];
  if (!def) return {};
  const lv = Math.max(1, Math.floor(Number(targetLevel) || 1));
  // Особые усиленные цены на ранние уровни Печи (Ур. 1–4)
  if (type === 'central_furnace' && Array.isArray(def.costsByLevel) && def.costsByLevel[lv - 1] && Object.keys(def.costsByLevel[lv - 1]).length > 0) {
    return def.costsByLevel[lv - 1];
  }
  const base = def.baseCost || (Array.isArray(def.costsByLevel) && def.costsByLevel[0] && Object.keys(def.costsByLevel[0]).length > 0 ? def.costsByLevel[0] : def.cost) || { wood: 24, stone: 18 };
  const mult = Math.pow(2.35, lv - 1);
  const res = {};
  for (const [k, v] of Object.entries(base)) {
    res[k] = Math.max(1, Math.round(v * mult));
  }
  if (lv >= 4 && !res.steel) res.steel = Math.round(12 * Math.pow(1.65, lv - 4));
  if (lv >= 5 && !res.parts) res.parts = Math.round(8 * Math.pow(1.65, lv - 5));
  return res;
}

function getBaseBuildTimeSec(type, targetLevel = 1) {
  const lv = Math.max(1, Math.floor(Number(targetLevel) || 1));
  const raw = lv <= BUILD_TIMES_LV1_10.length
    ? BUILD_TIMES_LV1_10[lv - 1]
    : Math.round(BUILD_TIMES_LV1_10[BUILD_TIMES_LV1_10.length - 1] * Math.pow(1.35, lv - BUILD_TIMES_LV1_10.length));
  const engBonus = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getTechBonus('engineering') : 0;
  return Math.max(lv === 1 ? 15 : 20, Math.round(raw / (1 + engBonus)));
}

function getStorageCaps() {
  const caps = { ...BASE_STORAGE_DEFAULTS };
  if (typeof scenes !== 'undefined' && scenes.world) {
    const bonus = BUILDINGS_CATALOG.warehouse.storageBonus;
    scenes.world.buildings.forEach(b => {
      if (b.type !== 'warehouse' || b.isConstructing) return;
      const lv = Math.max(1, b.level || 1);
      for (const k in bonus) caps[k] += bonus[k] * lv;
    });
  }
  return caps;
}

function getMaxOfflineHours() {
  let hrs = 4;
  if (typeof scenes !== 'undefined' && scenes.world) {
    const perLv = BUILDINGS_CATALOG.warehouse.offlineHoursPerLv || 1.5;
    scenes.world.buildings.forEach(b => {
      if (b.type === 'warehouse' && !b.isConstructing) {
        hrs += Math.max(1, b.level || 1) * perLv;
      }
    });
  }
  if (typeof OnlineClient !== 'undefined' && (OnlineClient.profile?.vipUntil || 0) > Date.now()) {
    hrs += 4;
  }
  return Number(hrs.toFixed(1));
}

function addCappedResource(key, amount) {
  const amt = Number(amount) || 0;
  if (amt <= 0) return 0;
  const caps = getStorageCaps();
  if (caps[key] !== undefined) {
    const cur = state[key] || 0;
    const room = Math.max(0, caps[key] - cur);
    const added = Math.min(room, amt);
    state[key] = cur + added;
    return added;
  }
  state[key] = (state[key] || 0) + amt;
  return amt;
}

function getFurnaceStats() {
  const modeKey = FURNACE_MODES[state.furnaceMode] ? state.furnaceMode : 'normal';
  const spec = FURNACE_MODES[modeKey];
  const diff = getDifficultySpec();
  const fLv = getFurnaceLevel();
  const frozen = Boolean(state.furnaceFrozen);
  const isTemperedAura = fLv >= 10 && Boolean(state.furnaceTempered || (state.furnaceStar || 0) >= 1);
  const coalPerMin = frozen ? 0 : Number((spec.coalPerMinBase * (1 + (fLv - 1) * 0.25) * diff.fuelMult).toFixed(2));
  const heatRadiusTiles = frozen ? 4.5 : (isTemperedAura ? 36.0 : (spec.heatRadiusTiles + (fLv - 1) * 1.4));
  const targetTemp = frozen ? -32 : (spec.targetTemp + (fLv - 1) * 2 + (isTemperedAura ? 10 : 0));
  const prodMult = frozen ? 0.50 : (spec.prodMult * (isTemperedAura ? 1.15 : 1.0));
  return { modeKey, spec, fLv, frozen, isTemperedAura, coalPerMin, heatRadiusTiles, targetTemp, prodMult };
}

function getBaseProductionRates() {
  const rates = { coal: 0, iron: 0, steel: 0, provisions: 0, parts: 0, gold: 0 };
  if (typeof scenes === 'undefined' || !scenes.world) return rates;
  const { prodMult } = getFurnaceStats();
  const starMult = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getFurnaceStarProdMult() : 1;
  const econTechMult = 1 + (typeof EndgameSystem !== 'undefined' ? EndgameSystem.getTechBonus('economy') : 0);
  const guardianMult = (typeof OnlineClient !== 'undefined' && OnlineClient.profile?.isGuardian) ? 1.15 : 1.0;
  const totalMult = prodMult * starMult * econTechMult * guardianMult;
  scenes.world.buildings.forEach(b => {
    if (b.isConstructing || b.isDamaged) return;
    const def = BUILDINGS_CATALOG[b.type];
    if (!def || !Array.isArray(def.productionPerMin)) return;
    const lv = Math.max(1, b.level || 1);
    const lvIdx = Math.min(def.productionPerMin.length - 1, lv - 1);
    const extraScale = lv > def.productionPerMin.length ? Math.pow(1.22, lv - def.productionPerMin.length) : 1;
    const p = def.productionPerMin[lvIdx] || {};
    for (const [k, v] of Object.entries(p)) {
      rates[k] = (rates[k] || 0) + v * extraScale * totalMult;
    }
  });
  return rates;
}

function getBaseGarrisonCap() {
  let cap = 2;
  if (typeof scenes !== 'undefined' && scenes.world) {
    scenes.world.buildings.forEach(b => {
      if (b.type === 'barracks' && !b.isConstructing) {
        cap += Math.max(1, b.level || 1) * (BUILDINGS_CATALOG.barracks.garrisonBonusPerLv || 2);
      }
    });
  }
  const starBonus = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getFurnaceStarGarrisonBonus() : 0;
  return cap + starBonus + (state.starsPurchases?.elite_guards_count || 0);
}

function getHangarCombatBonus() {
  let bonus = 0;
  if (typeof scenes !== 'undefined' && scenes.world) {
    scenes.world.buildings.forEach(b => {
      if (b.type === 'hangar' && !b.isConstructing) {
        bonus += Math.max(1, b.level || 1) * (BUILDINGS_CATALOG.hangar.combatAuraPerLv || 0.2);
      }
    });
  }
  return bonus;
}

const SAVE_KEY = 'valley_chronicles_save_v10';
let isResettingSave = false;

function getScopedSaveKey() {
  try {
    const ident = getClientIdentity();
    if (ident && ident.userId) {
      return `${SAVE_KEY}_${ident.userId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    }
  } catch (e) {}
  return SAVE_KEY;
}

function saveGameProgress(showToast = false) {
  if (isResettingSave) return;
  try {
    const nowTs = Date.now();
    state.lastVisitAt = nowTs;
    state.savedAt = nowTs;
    const payload = {
      savedAt: nowTs,
      state: {
        ...state,
        floatingTexts: [],
        projectiles: [],
        activePanel: null,
        buildModeActive: false,
        movingBuilding: null,
        listeningKeybind: null,
        pendingOfflineReward: null
      },
      player: { x: player.x, y: player.y },
      worldBuildings: (typeof scenes !== 'undefined' && scenes.world) ? scenes.world.buildings : [],
      worldRails: (typeof scenes !== 'undefined' && scenes.world) ? scenes.world.rails : {}
    };
    localStorage.setItem(getScopedSaveKey(), JSON.stringify(payload));
    BackendBridge.syncSave(payload);
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) OnlineClient.scheduleSync(false);
    if (showToast && typeof addFloatingText === 'function') {
      SoundEngine.playClick();
      addFloatingText(player.x, player.y - 44, t('msg.saved'), '#4ade80');
    }
  } catch (e) {}
}

function loadGameProgress(showToast = false) {
  try {
    const raw = localStorage.getItem(getScopedSaveKey());
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (!data || !data.state) return false;

    const fresh = createDefaultState();
    state = { ...fresh, ...data.state };
    state.keybinds = { ...DEFAULT_KEYBINDS, ...(data.state.keybinds || {}) };
    state.skills = { ...fresh.skills, ...(data.state.skills || {}) };
    state.relics = { ...fresh.relics, ...(data.state.relics || {}) };
    state.ownedArmors = { ...fresh.ownedArmors, ...(data.state.ownedArmors || {}) };
    state.ownedHelmets = { ...fresh.ownedHelmets, ...(data.state.ownedHelmets || {}) };
    state.ownedHorseArmors = { ...fresh.ownedHorseArmors, ...(data.state.ownedHorseArmors || {}) };
    state.unlockedDecors = { ...fresh.unlockedDecors, ...(data.state.unlockedDecors || {}) };
    if (!Array.isArray(state.unlockedHorseSkins) || !state.unlockedHorseSkins.length) state.unlockedHorseSkins = ['default'];
    state.ownedMounts = { ...fresh.ownedMounts, ...(data.state.ownedMounts || {}) };
    state.starsPurchases = { ...fresh.starsPurchases, ...(data.state.starsPurchases || {}) };
    state.baseProdAcc = { ...fresh.baseProdAcc, ...(data.state.baseProdAcc || {}) };
    // Миграция старых универсальных семян в раздельные семена пшеницы
    if ((state.seeds || 0) > 0) {
      state.seed_wheat = (state.seed_wheat || 0) + state.seeds;
      state.seeds = 0;
    }
    if (Array.isArray(state.hotbarConfig)) {
      state.hotbarConfig = state.hotbarConfig.map(s => s === 'seeds' ? 'seed_wheat' : s);
    }
    sanitizeHotbarConfig();
    if (!state.placedTorches || typeof state.placedTorches !== 'object') {
      state.placedTorches = { world: [], mine1: [], mine2: [], mine3: [], mine4: [], mine5: [], interior: [] };
    }
    ['world', 'mine1', 'mine2', 'mine3', 'mine4', 'mine5', 'interior'].forEach(k => {
      if (!Array.isArray(state.placedTorches[k])) state.placedTorches[k] = [];
    });
    if (!Array.isArray(state.baseSlots) || state.baseSlots.length === 0) {
      if (typeof createInitialBaseSlots === 'function') state.baseSlots = createInitialBaseSlots();
    }

    if (data.player) { player.x = data.player.x; player.y = data.player.y; }
    if (typeof scenes !== 'undefined' && scenes.world) {
      if (Array.isArray(data.worldBuildings) && data.worldBuildings.length > 0) scenes.world.buildings = data.worldBuildings;
      if (data.worldRails) scenes.world.rails = data.worldRails;
      // Гарантируем наличие Дома Героя (Зал Клана с Печи ур.3 и Архив с Печи ур.6 строятся игроком через «Строить»!)
      if (!scenes.world.buildings.some(b => b.type === 'house')) {
        scenes.world.buildings.push({ uid: 'b_hero_house', type: 'house', level: 1, isPlayerOwned: true, tx: 198, ty: 152, w: 3, h: 3, label: 'Дом Героя' });
      }
      // Восстанавливаем вспаханные грядки (tilledTiles) и гарантируем пашню под всеми культурами!
      if (!Array.isArray(state.tilledTiles)) state.tilledTiles = [];
      const tilledSet = new Set(state.tilledTiles);
      (state.crops || []).forEach(c => { tilledSet.add(`${c.tx},${c.ty}`); });
      state.tilledTiles = Array.from(tilledSet);
      state.tilledTiles.forEach(k => {
        const [gx, gy] = String(k).split(',').map(Number);
        if (scenes.world.ground[gy] && scenes.world.ground[gy][gx] !== undefined) {
          scenes.world.ground[gy][gx] = 3;
        }
      });
    }
    if (showToast && typeof addFloatingText === 'function') {
      SoundEngine.playClick();
      addFloatingText(player.x, player.y - 44, t('msg.loaded'), '#93c5fd');
      if (typeof invalidateTerrainChunks === 'function') invalidateTerrainChunks();
      if (typeof updateHUD === 'function') updateHUD();
    }
    return true;
  } catch (e) { return false; }
}

async function resetGameProgress() {
  if (!confirm(t('panel.menu.reset_confirm'))) return;
  isResettingSave = true;
  try {
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      await OnlineClient.api('/api/state/reset', 'POST', {});
    }
  } catch (e) {}
  try {
    localStorage.removeItem(getScopedSaveKey());
    localStorage.removeItem(SAVE_KEY);
    Object.keys(localStorage).forEach(k => {
      if (k.startsWith('valley_chronicles_save_')) localStorage.removeItem(k);
    });
  } catch (e) {}
  location.reload();
}

setInterval(() => saveGameProgress(false), 30000);
window.addEventListener('beforeunload', () => saveGameProgress(false));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveGameProgress(false);
});