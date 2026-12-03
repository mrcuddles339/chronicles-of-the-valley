// =========================================================================
// GAME.JS (ЧАСТЬ 1 ИЗ 2) — ОПТИМИЗАЦИЯ ЧАНКОВ, ОВРАГИ, ИНТЕРЬЕРЫ НА ВЕСЬ ЭКРАН, РЕНДЕР
// =========================================================================

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d', { alpha: false });

const lightCanvas = document.createElement('canvas');
const lightCtx = lightCanvas.getContext('2d');

const minimapCanvas = document.getElementById('minimapCanvas');
const minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;

// Буфер статики мини-карты (земля + туман рисуются только при изменениях, не каждый кадр!)
const minimapBufferCanvas = document.createElement('canvas');
minimapBufferCanvas.width = 144;
minimapBufferCanvas.height = 106;
const minimapBufferCtx = minimapBufferCanvas.getContext('2d');
let minimapBufferDirty = true;

let animTick = 0;
let minimapFrameTick = 0;
let viewCssW = window.innerWidth;
let viewCssH = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 2);

const mobileRotateRow = document.getElementById('mobileRotateRow');
if (mobileRotateRow && !IS_MOBILE_DEVICE) {
  mobileRotateRow.style.display = 'none';
}

function syncSceneBodyClasses() {
  document.body.classList.toggle('in-interior', state.scene === 'interior');
  document.body.classList.toggle('in-mine', typeof isMineScene === 'function' && isMineScene());
}

function markMinimapDirty() {
  minimapBufferDirty = true;
}

function getViewportSize() {
  const forced = IS_MOBILE_DEVICE && document.body.classList.contains('force-landscape');
  return {
    w: forced ? window.innerHeight : window.innerWidth,
    h: forced ? window.innerWidth : window.innerHeight
  };
}

let lastAutoZoomVpKey = '';
function resizeCanvas() {
  const webApp = typeof getTelegramWebApp === 'function' ? getTelegramWebApp() : (typeof tg !== 'undefined' ? tg : null);
  if (webApp && typeof webApp.expand === 'function') {
    try { webApp.expand(); } catch {}
  }
  const vp = getViewportSize();
  const gfx = getGraphicsSettings();
  viewCssW = Math.max(320, vp.w);
  viewCssH = Math.max(240, vp.h);
  dpr = Math.min(window.devicePixelRatio || 1, gfx.maxDpr || 1.5);

  canvas.width = Math.round(viewCssW * dpr);
  canvas.height = Math.round(viewCssH * dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = gfx.smoothQuality || 'medium';

  lightCanvas.width = Math.max(160, Math.round(viewCssW * (gfx.id === 'low' ? 0.30 : 0.45)));
  lightCanvas.height = Math.max(120, Math.round(viewCssH * (gfx.id === 'low' ? 0.30 : 0.45)));

  // Автоматическое масштабирование камеры под текущее окно (ПК / планшет / смартфон)
  const vpKey = `${Math.round(viewCssW / 40)}x${Math.round(viewCssH / 40)}`;
  if (vpKey !== lastAutoZoomVpKey && typeof camera !== 'undefined') {
    lastAutoZoomVpKey = vpKey;
    camera.targetZoom = viewCssH < 460 ? 0.84 : (viewCssW < 920 ? 0.94 : 1.02);
  }

  const root = document.documentElement;
  root.style.setProperty('--vp-w', `${viewCssW}px`);
  root.style.setProperty('--vp-h', `${viewCssH}px`);
  if (typeof syncTelegramSafeAreas === 'function') syncTelegramSafeAreas();
  requestAnimationFrame(syncHudLayoutVars);
}

function syncHudLayoutVars() {
  const hudBottom = document.getElementById('hudBottom');
  if (hudBottom) {
    const rect = hudBottom.getBoundingClientRect();
    const h = document.body.classList.contains('force-landscape') ? rect.width : rect.height;
    if (h > 20) {
      document.documentElement.style.setProperty('--hud-bottom-h', `${Math.ceil(h + 14)}px`);
    }
  }
}

window.addEventListener('resize', () => {
  if (typeof syncDeviceOrientation === 'function') syncDeviceOrientation();
  resizeCanvas();
});
if (tg && typeof tg.onEvent === 'function') {
  tg.onEvent('viewportChanged', () => setTimeout(() => {
    if (typeof syncDeviceOrientation === 'function') syncDeviceOrientation();
    resizeCanvas();
  }, 50));
}
resizeCanvas();

function clientToCanvasCoords(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  if (IS_MOBILE_DEVICE && document.body.classList.contains('force-landscape')) {
    const rw = Math.max(1, rect.width);
    const rh = Math.max(1, rect.height);
    return {
      x: ((clientY - rect.top) / rh) * viewCssW,
      y: ((rect.right - clientX) / rw) * viewCssH
    };
  }
  const rw = Math.max(1, rect.width || viewCssW);
  const rh = Math.max(1, rect.height || viewCssH);
  return {
    x: ((clientX - rect.left) / rw) * viewCssW,
    y: ((clientY - rect.top) / rh) * viewCssH
  };
}

// Расчёт растягивания комнаты интерьера 16x12 на 100% экрана (п. 18)
function getInteriorMetrics() {
  const cur = scenes.interior;
  const worldPxW = cur.w * TILE_W;
  const worldPxH = cur.h * TILE_H;
  const scaleX = viewCssW / worldPxW;
  const scaleY = viewCssH / worldPxH;
  const spriteScale = Math.min(scaleX, scaleY);
  return { worldPxW, worldPxH, scaleX, scaleY, spriteScale };
}

// =========================================================================
// 1. КЭШ-ЧАНКИ ЗЕМЛИ (ПОСТЕПЕННАЯ ПРОГРУЗКА КАК В MINECRAFT, ОВРАГИ БЕЗ ШВОВ)
// =========================================================================
const CHUNK_TILES = 12;
const MAX_CACHED_CHUNKS = IS_MOBILE_DEVICE ? 36 : 72;
const MAX_CHUNKS_PER_FRAME = IS_MOBILE_DEVICE ? 2 : 4;
const terrainChunkCache = new Map();

function invalidateTerrainChunks() {
  terrainChunkCache.clear();
  minimapBufferDirty = true;
}

function invalidateTileChunk(tx, ty) {
  const cx = Math.floor(tx / CHUNK_TILES);
  const cy = Math.floor(ty / CHUNK_TILES);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      terrainChunkCache.delete(`${state.scene}_${cx + dx}_${cy + dy}`);
    }
  }
  minimapBufferDirty = true;
}

const TERRAIN_BASE_COLORS = {
  0: '#4a7630', 1: '#8b959e', 2: '#1582b5', 3: '#5a3a22',
  4: '#e2ebf2', 5: '#d9b974', 6: '#285a2d', 7: '#8cc9e8',
  8: '#2c2927', 10: '#70492b', 11: '#442c1c', 12: '#231b16',
  13: '#2c2927', 14: '#0b4f78'
};

const TERRAIN_FEATHER_COLORS = {
  0: 'rgba(74, 118, 48, 0.55)', 1: 'rgba(139, 149, 158, 0.45)',
  2: 'rgba(21, 130, 181, 0.58)', 3: 'rgba(90, 58, 34, 0.55)',
  4: 'rgba(226, 235, 242, 0.70)', 5: 'rgba(217, 185, 116, 0.65)',
  6: 'rgba(40, 90, 45, 0.60)', 7: 'rgba(140, 201, 232, 0.60)',
  8: 'rgba(44, 41, 39, 0.55)', 10: 'rgba(112, 73, 43, 0.40)',
  11: 'rgba(68, 44, 28, 0.55)', 13: 'rgba(44, 41, 39, 0.40)',
  14: 'rgba(11, 79, 120, 0.65)'
};

function getTileSpriteName(g, x, y) {
  const hash = Math.abs((x * 73856093) ^ (y * 19349663));
  switch (g) {
    case 0: return ['grass_one', 'grass_two', 'grass_three'][hash % 3];
    case 1: return ['cobblestones_one', 'cobblestones_two'][hash % 2];
    case 2: return 'water';
    case 3: return 'ground_for_garden';
    case 4: return ['snow_one', 'snow_two'][hash % 2];
    case 5: return ['sand_one', 'sand_two'][hash % 2];
    case 6: return 'grass_three';
    case 7: return 'snow_two';
    case 8: return ['land_mine_one', 'land_mine_two'][hash % 2];
    case 10: return 'wooden_floor';
    case 11: return 'land_mine_two';
    case 13: return ['land_mine_one', 'land_mine_two'][hash % 2];
    case 14: return 'water';
    default: return 'grass_one';
  }
}

// Пункт 3 + V14: ОДНА цельная текстура разлома растягивается сразу на 3 клетки в ширину (3 * TILE_W)!
function drawRavineBiomeBackground(octx, cur, x, y, gx, gy) {
  const info = (cur.ravines && cur.ravines[`${x},${y}`]) || { dir: 'v', part: 'mid', biome: 'grass' };
  const bgSprite = info.biome === 'snow' ? 'snow_one' : (info.biome === 'land' ? 'land_mine_one' : 'grass_one');
  if (isSpriteReady(bgSprite)) {
    const bgImg = SPRITES[bgSprite];
    const bcx = Math.max(2, Math.floor(bgImg.naturalWidth * 0.05));
    const bcy = Math.max(2, Math.floor(bgImg.naturalHeight * 0.05));
    octx.drawImage(
      bgImg, bcx, bcy, bgImg.naturalWidth - bcx * 2, bgImg.naturalHeight - bcy * 2,
      gx - 1, gy - 1, TILE_W + 2, TILE_H + 2
    );
  }
}

function drawUnifiedWideRavine(octx, cur, x, y, gx, gy) {
  const info = (cur.ravines && cur.ravines[`${x},${y}`]) || null;
  if (!info || (info.lane && info.lane !== 'center')) return;
  const varIdx = info.variant !== undefined ? (info.variant ? 1 : 0) : 0;

  const isEnd = info.part === 'end_up' || info.part === 'end_down' || info.part === 'end_left' || info.part === 'end_right';
  let sprName = 'ravine_grass_one_vertical';
  if (info.biome === 'snow') {
    if (isEnd) sprName = 'end_ravine_snow_vertical_down';
    else sprName = varIdx === 0 ? 'ravine_winter_one_vertical' : 'ravine_winter_two_vertical';
  } else if (info.biome === 'land') {
    if (isEnd) sprName = 'end_ravine_land_vertical_down';
    else sprName = varIdx === 0 ? 'ravine_land_one_vertical' : 'ravine_land_two_vertical';
  } else {
    if (isEnd) sprName = 'end_ravine_grass_vertical_down';
    else sprName = varIdx === 0 ? 'ravine_grass_one_vertical' : 'ravine_grass_two_vertical';
  }

  if (!isSpriteReady(sprName)) return;
  const img = SPRITES[sprName];

  const cropX = Math.max(2, Math.floor(img.naturalWidth * 0.04));
  const cropTop = Math.max(2, Math.floor(img.naturalHeight * 0.06));
  const cropBottom = isEnd ? Math.max(1, Math.floor(img.naturalHeight * 0.02)) : cropTop;
  const srcW = Math.max(8, img.naturalWidth - cropX * 2);
  const srcH = Math.max(8, img.naturalHeight - cropTop - cropBottom);

  let angle = 0;
  let isHorizDraw = false;
  if (info.part === 'end_down') {
    angle = 0;
  } else if (info.part === 'end_up') {
    angle = Math.PI;
  } else if (info.part === 'end_left') {
    angle = Math.PI / 2;
    isHorizDraw = true;
  } else if (info.part === 'end_right') {
    angle = -Math.PI / 2;
    isHorizDraw = true;
  } else if (info.dir === 'h') {
    angle = Math.PI / 2;
    isHorizDraw = true;
  }

  // Растягиваем ОДНУ цельную текстуру разлома сразу на 3 клетки в ширину (3 * TILE_W / 3 * TILE_H)!
  octx.save();
  octx.translate(gx + TILE_W / 2, gy + TILE_H / 2);
  if (angle !== 0) octx.rotate(angle);
  if (isHorizDraw) {
    const dw = TILE_H * 3 + 4;
    const dh = TILE_W + 6;
    octx.drawImage(img, cropX, cropTop, srcW, srcH, -dw / 2, -dh / 2, dw, dh);
  } else {
    const dw = TILE_W * 3 + 4;
    const dh = TILE_H + 6;
    octx.drawImage(img, cropX, cropTop, srcW, srcH, -dw / 2, -dh / 2, dw, dh);
  }
  octx.restore();
}

// Единый отрисовщик рельсов с точной ориентацией спрайтов:
// assets/rails.png — горизонтальные рельсы (Запад-Восток); assets/rails_turn.png — поворот Юг-Восток
function drawOrientedRailAt(octx, gx, gy, hasN, hasS, hasW, hasE, defaultVertical = false) {
  const horiz = hasW || hasE;
  const vert = hasN || hasS;

  octx.save();
  octx.translate(gx + TILE_W / 2, gy + TILE_H / 2);

  if (horiz && vert && (hasN !== hasS || hasW !== hasE) && isSpriteReady('rails_turn')) {
    // Поворот (L-образный угол)
    let rot = 0;
    if (hasE && hasS) rot = 0;
    else if (hasS && hasW) rot = Math.PI / 2;
    else if (hasW && hasN) rot = Math.PI;
    else if (hasN && hasE) rot = -Math.PI / 2;
    octx.rotate(rot);
    octx.drawImage(SPRITES['rails_turn'], -TILE_W / 2, -TILE_H / 2, TILE_W, TILE_H);
  } else if (horiz && vert && isSpriteReady('rails')) {
    // Перекрёсток (+) — рисуем обе прямые ветки поверх друг друга
    octx.drawImage(SPRITES['rails'], -TILE_W / 2, -TILE_H / 2, TILE_W, TILE_H);
    octx.rotate(Math.PI / 2);
    octx.drawImage(SPRITES['rails'], -TILE_H / 2, -TILE_W / 2, TILE_H, TILE_W);
  } else if (isSpriteReady('rails')) {
    const drawVert = vert ? !horiz : (horiz ? false : defaultVertical);
    if (drawVert) {
      // Вертикальная колея (Север-Юг): поворачиваем горизонтальный спрайт на 90°
      octx.rotate(Math.PI / 2);
      octx.drawImage(SPRITES['rails'], -TILE_H / 2 - 1, -TILE_W / 2, TILE_H + 2, TILE_W);
    } else {
      // Горизонтальная колея (Запад-Восток): рисуем без поворота
      octx.drawImage(SPRITES['rails'], -TILE_W / 2 - 1, -TILE_H / 2, TILE_W + 2, TILE_H);
    }
  }
  octx.restore();
}

// Авто-стыковка надземной железной дороги
function drawWorldRailTile(octx, cur, x, y, gx, gy) {
  if (!cur.rails || !cur.rails[`${x},${y}`]) return;
  drawOrientedRailAt(
    octx, gx, gy,
    Boolean(cur.rails[`${x},${y - 1}`]),
    Boolean(cur.rails[`${x},${y + 1}`]),
    Boolean(cur.rails[`${x - 1},${y}`]),
    Boolean(cur.rails[`${x + 1},${y}`]),
    false
  );
}

function buildTerrainChunk(cur, cx, cy) {
  const key = `${state.scene}_${cx}_${cy}`;
  const startX = cx * CHUNK_TILES;
  const startY = cy * CHUNK_TILES;
  const tilesX = Math.min(CHUNK_TILES, cur.w - startX);
  const tilesY = Math.min(CHUNK_TILES, cur.h - startY);

  const off = document.createElement('canvas');
  off.width = tilesX * TILE_W;
  off.height = tilesY * TILE_H;
  const octx = off.getContext('2d');
  octx.imageSmoothingEnabled = true;

  for (let ly = 0; ly < tilesY; ly++) {
    const y = startY + ly;
    for (let lx = 0; lx < tilesX; lx++) {
      const x = startX + lx;
      const g = cur.ground[y][x];
      const gx = lx * TILE_W;
      const gy = ly * TILE_H;

      octx.fillStyle = TERRAIN_BASE_COLORS[g] || '#4a7630';
      octx.fillRect(gx, gy, TILE_W + 1, TILE_H + 1);

      if (g === 12) {
        drawRavineBiomeBackground(octx, cur, x, y, gx, gy);
        continue;
      }

      // Подземный разлом / трещина в Шахте (tile = 15): чередуем 2 варианта текстуры разлома земли
      if (g === 15) {
        const cMeta = cur.chasmMeta && cur.chasmMeta[`${x},${y}`];
        const rKey = (cMeta && cMeta.variant === 1 && isSpriteReady('ravine_land_two_vertical'))
          ? 'ravine_land_two_vertical'
          : 'ravine_land_one_vertical';
        if (isSpriteReady(rKey)) {
          const rImg = SPRITES[rKey];
          const cxR = Math.max(2, Math.floor(rImg.naturalWidth * 0.05));
          const cyR = Math.max(2, Math.floor(rImg.naturalHeight * 0.05));
          const horizChasm = cMeta ? (cMeta.dir === 'h') : Boolean((cur.ground[y]?.[x - 1] === 15 || cur.ground[y]?.[x + 1] === 15) && !(cur.ground[y - 1]?.[x] === 15 || cur.ground[y + 1]?.[x] === 15));
          octx.save();
          octx.translate(gx + TILE_W / 2, gy + TILE_H / 2);
          if (horizChasm) {
            octx.rotate(Math.PI / 2);
            octx.drawImage(rImg, cxR, cyR, rImg.naturalWidth - cxR * 2, rImg.naturalHeight - cyR * 2, -TILE_H / 2 - 2, -TILE_W / 2 - 2, TILE_H + 4, TILE_W + 4);
          } else {
            octx.drawImage(rImg, cxR, cyR, rImg.naturalWidth - cxR * 2, rImg.naturalHeight - cyR * 2, -TILE_W / 2 - 2, -TILE_H / 2 - 2, TILE_W + 4, TILE_H + 4);
          }
          octx.restore();
        } else {
          octx.fillStyle = '#120d0b';
          octx.fillRect(gx, gy, TILE_W + 1, TILE_H + 1);
          octx.strokeStyle = '#78350f';
          octx.lineWidth = 2;
          octx.strokeRect(gx + 3, gy + 3, TILE_W - 6, TILE_H - 6);
        }
        continue;
      }

      if ((g === 8 || g === 13) && isSpriteReady('mine_seamless_floor')) {
        // Огромная бесшовная детализированная текстура пола шахты (макро-блок 4×4 тайла без единого стыка!)
        const mImg = SPRITES['mine_seamless_floor'];
        const block = 4;
        const sw = mImg.naturalWidth / block;
        const sh = mImg.naturalHeight / block;
        const sx = (((x % block) + block) % block) * sw;
        const sy = (((y % block) + block) % block) * sh;
        octx.drawImage(mImg, sx, sy, sw, sh, gx - 0.5, gy - 0.5, TILE_W + 1, TILE_H + 1);
      } else {
        const sprName = getTileSpriteName(g, x, y);
        if (isSpriteReady(sprName)) {
          const img = SPRITES[sprName];
          const cropX = Math.max(2, Math.floor(img.naturalWidth * 0.045));
          const cropY = Math.max(2, Math.floor(img.naturalHeight * 0.045));
          octx.drawImage(
            img, cropX, cropY,
            img.naturalWidth - cropX * 2, img.naturalHeight - cropY * 2,
            gx - 0.5, gy - 0.5, TILE_W + 1, TILE_H + 1
          );

          if (g === 0) {
            octx.fillStyle = 'rgba(24, 38, 16, 0.14)';
            octx.fillRect(gx, gy, TILE_W + 1, TILE_H + 1);
          } else if (g === 6) {
            octx.fillStyle = 'rgba(12, 46, 18, 0.34)';
            octx.fillRect(gx, gy, TILE_W + 1, TILE_H + 1);
          } else if (g === 7) {
            // Замёрзшая вода / лёд в зимнем биоме: глянцевый ледяной блеск + трещинки, проходимо пешком!
            octx.fillStyle = 'rgba(125, 211, 252, 0.36)';
            octx.fillRect(gx, gy, TILE_W + 1, TILE_H + 1);
            octx.fillStyle = 'rgba(224, 242, 254, 0.28)';
            octx.fillRect(gx + 5, gy + 5, TILE_W * 0.44, 4);
            if (((x * 13 + y * 29) & 3) === 0) {
              octx.strokeStyle = 'rgba(240, 249, 255, 0.52)';
              octx.lineWidth = 1.2;
              octx.beginPath();
              octx.moveTo(gx + 6, gy + 12);
              octx.lineTo(gx + TILE_W * 0.55, gy + TILE_H * 0.46);
              octx.lineTo(gx + TILE_W - 7, gy + TILE_H - 10);
              octx.stroke();
            }
          } else if (g === 14) {
            octx.fillStyle = 'rgba(6, 36, 72, 0.48)';
            octx.fillRect(gx, gy, TILE_W + 1, TILE_H + 1);
          }
        }
      }

      if (g === 13) {
        const isRail = (rx, ry) => Boolean(cur.ground[ry] && cur.ground[ry][rx] === 13);
        drawOrientedRailAt(
          octx, gx, gy,
          isRail(x, y - 1),
          isRail(x, y + 1),
          isRail(x - 1, y),
          isRail(x + 1, y),
          true
        );
      }

      // Плавные стыки разных биомов (отключаются на низкой графике для скорости)
      if (getGraphicsSettings().edgeFeather) {
        const feather = 14;
        const drawEdgeBlend = (nx, ny, x1, y1, x2, y2, rx, ry, rw, rh) => {
          if (!cur.ground[ny] || cur.ground[ny][nx] === undefined) return;
          const ng = cur.ground[ny][nx];
          if (ng === g || ng === 12 || (g === 13 && ng === 8) || (g === 8 && ng === 13)) return;
          const col = TERRAIN_FEATHER_COLORS[ng];
          if (!col) return;
          const grad = octx.createLinearGradient(x1, y1, x2, y2);
          grad.addColorStop(0, col);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          octx.fillStyle = grad;
          octx.fillRect(rx, ry, rw, rh);
        };

        drawEdgeBlend(x - 1, y, gx, gy, gx + feather, gy, gx, gy, feather, TILE_H + 1);
        drawEdgeBlend(x + 1, y, gx + TILE_W, gy, gx + TILE_W - feather, gy, gx + TILE_W - feather, gy, feather + 1, TILE_H + 1);
        drawEdgeBlend(x, y - 1, gx, gy, gx, gy + feather, gx, gy, TILE_W + 1, feather);
        drawEdgeBlend(x, y + 1, gx, gy + TILE_H, gx, gy + TILE_H - feather, gx, gy + TILE_H - feather, TILE_W + 1, feather + 1);
      }

      if (state.scene === 'world') drawWorldRailTile(octx, cur, x, y, gx, gy);
    }
  }

  // Второй проход: ОДНА цельная текстура разлома растягивается сразу на 3 клетки в ширину (без обрезки по краям чанка!)
  if (cur.ravines && Object.keys(cur.ravines).length > 0) {
    for (let ly = -1; ly <= tilesY; ly++) {
      const y = startY + ly;
      if (y < 0 || y >= cur.h) continue;
      for (let lx = -1; lx <= tilesX; lx++) {
        const x = startX + lx;
        if (x < 0 || x >= cur.w) continue;
        if (cur.ground[y][x] === 12) {
          drawUnifiedWideRavine(octx, cur, x, y, lx * TILE_W, ly * TILE_H);
        }
      }
    }
  }

  // Освобождаем самые старые чанки по бюджету выбранного пресета графики
  const maxCache = getGraphicsSettings().maxChunks || MAX_CACHED_CHUNKS;
  while (terrainChunkCache.size >= maxCache) {
    const oldestKey = terrainChunkCache.keys().next().value;
    if (oldestKey) terrainChunkCache.delete(oldestKey);
    else break;
  }
  terrainChunkCache.set(key, off);
  return off;
}

// =========================================================================
// 2. ДЕТАЛИЗИРОВАННАЯ МИНИ-КАРТА И ПОЛНОЭКРАННАЯ ИНТЕРАКТИВНАЯ КАРТА (ZOOM/DRAG)
// =========================================================================
const FullscreenMap = {
  open: false,
  zoom: 1.0,
  panX: 0,
  panY: 0,
  dragging: false,
  dragStartX: 0,
  dragStartY: 0,
  _bound: false,

  openModal() {
    if (state.scene === 'interior') return;
    const modal = document.getElementById('fullscreenMapModal');
    const backdrop = document.getElementById('panelBackdrop');
    if (!modal) return;
    this.open = true;
    this.zoom = 1.15;
    this.panX = 0;
    this.panY = 0;
    modal.classList.add('open');
    if (backdrop) backdrop.classList.add('show');
    this.bindControls();
    this.render();
  },

  closeModal() {
    this.open = false;
    document.getElementById('fullscreenMapModal')?.classList.remove('open');
    document.getElementById('panelBackdrop')?.classList.remove('show');
  },

  adjustZoom(delta) {
    this.zoom = Math.max(0.8, Math.min(3.5, this.zoom + delta));
    this.render();
  },

  bindControls() {
    if (this._bound) return;
    const cv = document.getElementById('fullscreenMapCanvas');
    if (!cv) return;
    this._bound = true;
    cv.addEventListener('pointerdown', e => {
      this.dragging = true;
      this.dragStartX = e.clientX - this.panX;
      this.dragStartY = e.clientY - this.panY;
      try { cv.setPointerCapture(e.pointerId); } catch {}
    });
    cv.addEventListener('pointermove', e => {
      if (!this.dragging) return;
      this.panX = Math.max(-420, Math.min(420, e.clientX - this.dragStartX));
      this.panY = Math.max(-320, Math.min(320, e.clientY - this.dragStartY));
      this.render();
    });
    const endDrag = () => { this.dragging = false; };
    cv.addEventListener('pointerup', endDrag);
    cv.addEventListener('pointercancel', endDrag);
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      this.adjustZoom(e.deltaY < 0 ? 0.25 : -0.25);
    }, { passive: false });
  },

  render() {
    if (!this.open) return;
    const cv = document.getElementById('fullscreenMapCanvas');
    if (!cv) return;
    const mctx = cv.getContext('2d');
    const cw = cv.width, ch = cv.height;
    mctx.clearRect(0, 0, cw, ch);
    mctx.fillStyle = '#0c1624';
    mctx.fillRect(0, 0, cw, ch);

    if (minimapBufferDirty) rebuildMinimapBuffer();
    mctx.save();
    mctx.translate(cw / 2 + this.panX, ch / 2 + this.panY);
    mctx.scale(this.zoom, this.zoom);
    mctx.translate(-cw / 2, -ch / 2);

    mctx.drawImage(minimapBufferCanvas, 0, 0, cw, ch);
    drawMapEntitiesOnContext(mctx, cw, ch, true);
    mctx.restore();
  }
};

function toggleMinimapExpand() {
  FullscreenMap.openModal();
}

function drawMapEntitiesOnContext(mctx, mw, mh, detailed = false) {
  const w = scenes.world;
  if (!w) return;
  const sx = mw / w.w;
  const sy = mh / w.h;

  // Все здания базы, руины и ориентиры
  (w.buildings || []).forEach(b => {
    if (b.type === 'fence' || b.type === 'stone_wall' || b.type === 'green_fence' || b.type === 'rails_track') return;
    const bx = (b.tx + (b.w || 2) * 0.5) * sx;
    const by = (b.ty + (b.h || 2) * 0.5) * sy;
    if (b.type === 'central_furnace') {
      mctx.fillStyle = '#fb923c';
      mctx.fillRect(bx - (detailed ? 5 : 3), by - (detailed ? 5 : 3), detailed ? 10 : 6, detailed ? 10 : 6);
    } else if (b.type === 'pyramid' || b.type === 'ice_citadel' || b.type === 'jungle_temple' || b.type === 'ancient_altar') {
      mctx.fillStyle = '#c084fc';
      mctx.beginPath(); mctx.arc(bx, by, detailed ? 5.5 : 2.6, 0, Math.PI * 2); mctx.fill();
    } else if (b.isPlayerOwned || BUILDINGS_CATALOG[b.type]?.survivalBase) {
      mctx.fillStyle = b.isDamaged ? '#ef4444' : '#fde047';
      mctx.fillRect(bx - (detailed ? 2.8 : 1.4), by - (detailed ? 2.8 : 1.4), detailed ? 5.6 : 2.8, detailed ? 5.6 : 2.8);
    }
  });

  // Лагеря племён
  (state.tribes || []).forEach(tr => {
    const explored = isTileExplored(tr.campTx + 2, tr.campTy + 2);
    mctx.fillStyle = tr.captured ? '#3b82f6' : (tr.status === 'ally' ? '#10b981' : '#ef4444');
    mctx.globalAlpha = explored ? 1.0 : 0.45;
    mctx.beginPath();
    mctx.arc((tr.campTx + 2) * sx, (tr.campTy + 2) * sy, detailed ? 6.5 : 3.2, 0, Math.PI * 2);
    mctx.fill();
    mctx.globalAlpha = 1.0;
  });

  // Активное случайное мировое событие (повозка / метеорит / бродячий торговец)
  if (typeof LivingWorld !== 'undefined' && LivingWorld.activeEvent) {
    const ev = LivingWorld.activeEvent;
    const ex = ev.tx * sx, ey = ev.ty * sy;
    mctx.fillStyle = '#22d3ee';
    mctx.strokeStyle = '#ffffff';
    mctx.lineWidth = detailed ? 2 : 1.2;
    mctx.beginPath();
    mctx.arc(ex, ey, detailed ? 7 : 3.6, 0, Math.PI * 2);
    mctx.fill();
    mctx.stroke();
  }

  // Набеги врагов
  (state.activeRaidEnemies || []).forEach(re => {
    mctx.fillStyle = '#ff2244';
    mctx.beginPath();
    mctx.arc((re.x / TILE_W) * sx, (re.y / TILE_H) * sy, detailed ? 4.2 : 2.1, 0, Math.PI * 2);
    mctx.fill();
  });

  // Друзья в Кооперативе
  if (typeof SocialCoop !== 'undefined' && SocialCoop.remotePeers) {
    Object.values(SocialCoop.remotePeers).forEach(rp => {
      if (rp.scene && rp.scene !== 'world') return;
      mctx.fillStyle = '#38bdf8';
      mctx.beginPath();
      mctx.arc((rp.x / TILE_W) * sx, (rp.y / TILE_H) * sy, detailed ? 5 : 2.6, 0, Math.PI * 2);
      mctx.fill();
    });
  }

  // Клады (красный крест X)
  (state.activeTreasures || []).forEach(tr => {
    const tx = tr.tx * sx, ty = tr.ty * sy;
    const sz = detailed ? 5.5 : 3.2;
    mctx.strokeStyle = '#ef4444';
    mctx.lineWidth = detailed ? 2.5 : 1.8;
    mctx.beginPath();
    mctx.moveTo(tx - sz, ty - sz); mctx.lineTo(tx + sz, ty + sz);
    mctx.moveTo(tx + sz, ty - sz); mctx.lineTo(tx - sz, ty + sz);
    mctx.stroke();
  });

  // Игрок
  const px = (player.x / TILE_W) * sx;
  const py = (player.y / TILE_H) * sy;
  mctx.fillStyle = '#ffffff';
  mctx.strokeStyle = '#000000';
  mctx.lineWidth = detailed ? 2 : 1.4;
  mctx.beginPath();
  mctx.arc(px, py, detailed ? 6 : 3.2, 0, Math.PI * 2);
  mctx.fill();
  mctx.stroke();
}

function rebuildMinimapBuffer() {
  const w = scenes.world;
  const mw = minimapBufferCanvas.width;
  const mh = minimapBufferCanvas.height;
  const sx = mw / w.w;
  const sy = mh / w.h;

  minimapBufferCtx.clearRect(0, 0, mw, mh);
  for (let y = 0; y < w.h; y += 2) {
    for (let x = 0; x < w.w; x += 2) {
      const g = w.ground[y][x];
      minimapBufferCtx.fillStyle = g === 1 ? '#b8a992' : (g === 12 ? '#291f1a' : (g === 7 ? '#a5f3fc' : (TERRAIN_BASE_COLORS[g] || '#4a7630')));
      minimapBufferCtx.fillRect(x * sx, y * sy, sx * 2.2, sy * 2.2);
      if (!isTileExplored(x, y)) {
        minimapBufferCtx.fillStyle = 'rgba(10, 15, 28, 0.56)';
        minimapBufferCtx.fillRect(x * sx, y * sy, sx * 2.2, sy * 2.2);
      }
    }
  }
  minimapBufferDirty = false;
}

function renderMinimap() {
  if (!minimapCtx || state.scene === 'interior') return;
  const mw = minimapCanvas.width;
  const mh = minimapCanvas.height;

  if (state.scene !== 'world') {
    minimapCtx.fillStyle = '#1c1917';
    minimapCtx.fillRect(0, 0, mw, mh);
    minimapCtx.fillStyle = '#fde68a';
    minimapCtx.font = 'bold 10px sans-serif';
    minimapCtx.textAlign = 'center';
    minimapCtx.fillText(t('minimap.mine'), mw / 2, mh / 2);
    return;
  }

  if (minimapBufferDirty) rebuildMinimapBuffer();
  minimapCtx.drawImage(minimapBufferCanvas, 0, 0, mw, mh);
  drawMapEntitiesOnContext(minimapCtx, mw, mh, false);
  if (FullscreenMap.open) FullscreenMap.render();
}

// =========================================================================
// 3. ОТРИСОВКА СПРАЙТОВ, ОБЪЕКТОВ, ПИТОМЦЕВ, СКАКУНОВ, ИНТЕРЬЕРОВ НА ВЕСЬ ЭКРАН
// =========================================================================
function drawSpriteAnchored(name, anchorX, anchorY, targetWidth, flipX = false) {
  const resolved = typeof resolveSpriteKey === 'function' ? resolveSpriteKey(name) : (ICON_ALIASES[name] || name);
  if (!isSpriteReady(resolved)) {
    drawContactShadow(anchorX, anchorY - 4, Math.max(12, targetWidth * 0.28), Math.max(5, targetWidth * 0.11), 0.18);
    return false;
  }
  const img = SPRITES[resolved];
  if (!img) return false;
  const ratio = img.naturalHeight / img.naturalWidth;
  const drawW = targetWidth;
  const drawH = targetWidth * ratio;

  ctx.save();
  ctx.translate(Math.round(anchorX), Math.round(anchorY));
  if (flipX) ctx.scale(-1, 1);
  ctx.drawImage(img, -drawW / 2, -drawH, drawW, drawH);
  ctx.restore();
  return true;
}

function drawContactShadow(cx, cy, rx, ry, alpha = 0.24) {
  // Тени полностью отключены для всех объектов и персонажей (v15)
  return;
}

// =========================================================================
// 3A. 3 ВРЕМЕНИ СУТОК (УТРО/ДЕНЬ 10м · ВЕЧЕР 4м · НОЧЬ 6м) И ДИНАМИЧЕСКИЕ ТЕНИ
// =========================================================================
const DAY_CYCLE_SEC = 1200; // 20 минут полный цикл

function getDayPhaseInfo() {
  const sec = (((state?.dayTimeSec ?? 180) % DAY_CYCLE_SEC) + DAY_CYCLE_SEC) % DAY_CYCLE_SEC;
  if (sec < 600) {
    // Утро и День (0..600 сек): яркий свет, солнце движется с востока на запад
    const p = sec / 600;
    const sunX = (p - 0.5) * 2; // -1 (утро) -> 0 (полдень) -> +1 (после обеда)
    const lenFactor = 0.55 + Math.abs(sunX) * 0.85;
    return {
      phase: 'day',
      progress: p,
      shadowDx: sunX * 1.15,
      shadowDy: 0.34 + (1 - Math.abs(sunX)) * 0.18,
      shadowLen: lenFactor,
      shadowAlpha: 0.22,
      duskAlpha: 0,
      nightAlpha: 0
    };
  }
  if (sec < 840) {
    // Вечер (600..840 сек): тёплый сумеречный фильтр, вытянутые тени
    const p = (sec - 600) / 240;
    return {
      phase: 'evening',
      progress: p,
      shadowDx: 1.15 + p * 0.85,
      shadowDy: 0.42 + p * 0.16,
      shadowLen: 1.35 + p * 0.45,
      shadowAlpha: Math.max(0.05, 0.22 * (1 - p * 0.65)),
      duskAlpha: 0.16 + Math.sin(p * Math.PI) * 0.22,
      nightAlpha: p * 0.46
    };
  }
  // Ночь (840..1200 сек): очень тёмная (почти как 3-й уровень Шахты), нужен факел!
  const p = (sec - 840) / 360;
  let nightAlpha = 0.92;
  if (p < 0.12) nightAlpha = 0.46 + (p / 0.12) * 0.46;
  else if (p > 0.86) nightAlpha = 0.92 * (1 - (p - 0.86) / 0.14);
  const dawnWarm = p > 0.84 ? ((p - 0.84) / 0.16) * 0.18 : 0;
  return {
    phase: 'night',
    progress: p,
    shadowDx: -1.2,
    shadowDy: 0.36,
    shadowLen: 1.2,
    shadowAlpha: 0,
    duskAlpha: dawnWarm,
    nightAlpha: Math.max(0, Math.min(0.94, nightAlpha))
  };
}

function drawDynamicShadow(anchorX, anchorY, baseRx, heightPx) {
  // Динамические тени от зданий, деревьев, камней, кустов и персонажей отключены (v15)
  return;
}

function drawNeatTag(cx, cy, mainText, subText = '', accentColor = '#fde68a') {
  if (!mainText) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '700 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
  const w1 = ctx.measureText(mainText).width;
  let w2 = 0;
  if (subText) {
    ctx.font = '600 9px -apple-system, BlinkMacSystemFont, sans-serif';
    w2 = ctx.measureText(subText).width;
  }
  const boxW = Math.max(w1, w2) + 14;
  const boxH = subText ? 26 : 16;
  const bx = Math.round(cx - boxW / 2);
  const by = Math.round(cy - boxH);

  ctx.fillStyle = 'rgba(18, 14, 10, 0.80)';
  ctx.strokeStyle = 'rgba(180, 130, 80, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, boxW, boxH, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accentColor;
  ctx.font = '700 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(mainText, Math.round(cx), by + 11.5);

  if (subText) {
    ctx.fillStyle = '#e7e5e4';
    ctx.font = '600 9px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(subText, Math.round(cx), by + 22);
  }
  ctx.restore();
}

function getThickFenceSprite(type) {
  if (type === 'stone_wall') return 'vertical_stone_fence';
  if (type === 'green_fence') return 'vertical_green_fence';
  return 'vertical_wooden_fence';
}

function drawBridgeSprite(b) {
  const x = b.tx * TILE_W, y = b.ty * TILE_H;
  const w = b.w * TILE_W, h = b.h * TILE_H;
  const cx = x + w / 2, cy = y + h / 2;
  if (isSpriteReady('wooden_bridge')) {
    ctx.save();
    ctx.translate(Math.round(cx), Math.round(cy));
    if (b.dir === 'v') {
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(SPRITES['wooden_bridge'], -h / 2 - 4, -w / 2 - 4, h + 8, w + 8);
    } else {
      ctx.drawImage(SPRITES['wooden_bridge'], -w / 2 - 4, -h / 2 - 4, w + 8, h + 8);
    }
    ctx.restore();
  } else {
    ctx.fillStyle = '#7c4a21';
    ctx.fillRect(x, y, w, h);
  }
}

function drawBuildingSprite(b, isGhost, interiorScale = null) {
  if (b.type === 'wooden_bridge' && !isGhost) { drawBridgeSprite(b); return; }
  if (b.type === 'rails_track') return;
  if (b.hiddenSprite) {
    if (interiorScale && b.label) {
      const hx = (b.tx + b.w / 2) * TILE_W * interiorScale.scaleX;
      const hy = (b.ty + 0.15) * TILE_H * interiorScale.scaleY;
      drawNeatTag(hx, hy, b.label, t('alchemy.tap_station_sub'), '#6ee7b7');
    }
    return;
  }

  const info = BUILDINGS_CATALOG[b.type] || BUILDINGS_CATALOG.house;
  let x = b.tx * TILE_W, y = b.ty * TILE_H;
  let w = b.w * TILE_W, h = b.h * TILE_H;
  let cx = x + w / 2, cy = y + h / 2, bottomY = y + h;
  let kScale = 1;

  if (interiorScale) {
    cx = cx * interiorScale.scaleX;
    bottomY = bottomY * interiorScale.scaleY;
    y = y * interiorScale.scaleY;
    kScale = interiorScale.spriteScale;
  }

  ctx.save();
  if (isGhost) ctx.globalAlpha = 0.7;

  if (b.type === 'wooden_bridge') {
    drawBridgeSprite(b);
    ctx.restore();
    return;
  }

  if (b.type === 'fence' || b.type === 'stone_wall' || b.type === 'green_fence') {
    const sprKey = getThickFenceSprite(b.type);
    const dir = b.dir || 'v';
    if (isSpriteReady(sprKey)) {
      const img = SPRITES[sprKey];
      const ratio = img.naturalHeight / img.naturalWidth;
      const drawW = TILE_W * 0.74;
      const drawH = Math.max(TILE_H * 1.24, drawW * ratio);
      ctx.save();
      ctx.translate(Math.round(cx), Math.round(cy));
      if (dir === 'h') {
        ctx.rotate(Math.PI / 2);
        const horizLen = Math.max(drawH, TILE_W * 1.16);
        ctx.drawImage(img, -drawW / 2, -horizLen / 2, drawW, horizLen);
      } else {
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      }
      ctx.restore();
    } else {
      ctx.fillStyle = '#78350f';
      ctx.fillRect(x + 4, y + 6, w - 8, h - 8);
    }
    ctx.restore();
    return;
  }

  let drawWidth = w * 1.24 * kScale;
  let yOffset = 6 * kScale;
  if (b.type === 'chest_box' || b.type === 'rare_chest' || b.type === 'mine_trolley' || b.type === 'tribe_totem') {
    drawWidth = TILE_W * 1.15 * kScale;
  } else if (b.type === 'feeding_trough') {
    drawWidth = w * 1.05 * kScale;
  } else if (b.type === 'bulletin_board' || b.type === 'loot_storage') {
    drawWidth = w * 1.28 * kScale; yOffset = 8 * kScale;
  } else if (b.type === 'ancient_altar' || b.type === 'stable') {
    drawWidth = w * 1.16 * kScale; yOffset = 10 * kScale;
  } else if (b.type === 'elevator_pad' || b.type === 'bed_furniture') {
    drawWidth = w * 1.08 * kScale;
  } else if (info.survivalBase) {
    const isTemperedFurnace = b.type === 'central_furnace' && (b.level || 1) >= 10 && Boolean(state.furnaceTempered || (state.furnaceStar || 0) >= 1);
    drawWidth = info.isTrap ? w * 1.14 * kScale : (isTemperedFurnace ? w * 1.54 * kScale : w * 1.22 * kScale);
    yOffset = info.isTrap ? 4 * kScale : (isTemperedFurnace ? 14 * kScale : 10 * kScale);
    if (isTemperedFurnace && !isGhost && !isBuildingUnderConstruction(b)) {
      const pulse = 0.22 + Math.sin(animTick * 2.6) * 0.08;
      const rg = ctx.createRadialGradient(cx, bottomY - h * 0.3, 12, cx, bottomY - h * 0.3, drawWidth * 0.62);
      rg.addColorStop(0, `rgba(251, 191, 36, ${pulse + 0.16})`);
      rg.addColorStop(0.65, `rgba(245, 158, 11, ${pulse * 0.6})`);
      rg.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(cx, bottomY - h * 0.3, drawWidth * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  let spriteToDraw = info.survivalBase ? getBaseBuildingSprite(b) : info.sprite;
  let usedDamagedFallback = false;
  if (b.isDamaged && !isBuildingUnderConstruction(b)) {
    if (!info.survivalBase && typeof resolveDamagedSpriteKey === 'function') {
      const dk = resolveDamagedSpriteKey(spriteToDraw);
      if (dk) spriteToDraw = dk;
      else usedDamagedFallback = true;
    } else if (!String(spriteToDraw).endsWith('_damaged')) {
      usedDamagedFallback = true;
    }
  }
  if (usedDamagedFallback) {
    ctx.filter = 'brightness(0.68) contrast(1.12) saturate(0.65)';
  }
  // Тени под зданиями и постройками полностью отключены (V14)
  if (!drawSpriteAnchored(spriteToDraw, cx, bottomY + yOffset, drawWidth)) {
    ctx.fillStyle = '#78350f';
    ctx.fillRect(cx - drawWidth / 2, bottomY - drawWidth * 0.7, drawWidth, drawWidth * 0.7);
  }
  if (usedDamagedFallback) {
    ctx.filter = 'none';
    const smY = bottomY - h * 0.75 - ((animTick * 14) % 22);
    ctx.fillStyle = 'rgba(100,116,139,0.42)';
    ctx.beginPath();
    ctx.arc(cx + Math.sin(animTick * 2) * 8, smY, 10, 0, Math.PI * 2);
    ctx.fill();
  }

  // Анимация огня/дыма (или инея) на Центральной Печи
  if (!isGhost && b.type === 'central_furnace' && !isBuildingUnderConstruction(b)) {
    drawFurnaceParticles(cx, bottomY + yOffset, drawWidth);
  }

  // Живой прогресс-бар и таймер стройки/улучшения прямо над строительными лесами
  if (!isGhost && isBuildingUnderConstruction(b)) {
    const nowMs = Date.now();
    const totalMs = Math.max(1000, (b.buildFinishAt || nowMs) - (b.buildStartAt || (nowMs - 1000)));
    const remMs = Math.max(0, b.buildFinishAt - nowMs);
    const pct = Math.max(0.04, Math.min(1, 1 - remMs / totalMs));
    const remSec = Math.ceil(remMs / 1000);
    const barW = 76;
    const barX = Math.round(cx - barW / 2);
    const barY = Math.round(y - 18);

    ctx.fillStyle = 'rgba(15, 12, 10, 0.85)';
    ctx.beginPath(); ctx.roundRect(barX - 2, barY - 2, barW + 4, 10, 5); ctx.fill();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.roundRect(barX, barY, Math.round(barW * pct), 6, 3); ctx.fill();
    drawNeatTag(
      cx, barY - 5,
      `${getBuildingName(b)} ➔ ${t('panel.base.lv_badge', { lv: b.buildTargetLevel || 1 })}`,
      t('canvas.building_timer', { time: formatDuration(remSec) }),
      '#fde047'
    );
    ctx.restore();
    return;
  }

  if (!isGhost && (b.label || info.survivalBase)) {
    let sub = '';
    let accent = '#fde68a';
    let mainTitle = getBuildingName(b);

    if (info.survivalBase) {
      const lv = Math.max(1, b.level || 1);
      const rankDisp = (b.type === 'central_furnace' && typeof EndgameSystem !== 'undefined') ? EndgameSystem.getFurnaceDisplayRank() : lv;
      mainTitle = `${getBuildingName(b)} · ${t('panel.base.lv_badge', { lv: rankDisp })}`;
      if (b.type === 'base_mine' && !b.isConstructing && Number(state.maxMineFloor || 1) >= 2) {
        drawSpriteAnchored('auto_drill_rig', cx + w * 0.34, bottomY - h * 0.52, TILE_W * 1.15);
      }
      if (b.type === 'central_furnace') {
        const fs = getFurnaceStats();
        const tempStr = `${state.temperature >= 0 ? '+' : ''}${Math.round(state.temperature)}°C`;
        if (fs.frozen) {
          sub = t('canvas.furnace_frozen_sub', { temp: tempStr });
          accent = '#7dd3fc';
        } else {
          sub = `${tempStr} • ${t(`furnace.mode.${fs.modeKey}`)}`;
          accent = fs.modeKey === 'overdrive' ? '#fb923c' : '#fde047';
        }
      } else if (b.type === 'warehouse') {
        const bonus = (BUILDINGS_CATALOG.warehouse.storageBonus.coal || 70) * lv;
        sub = `+${bonus} ${t('panel.base.storage_bonus')}`;
        accent = '#a7f3d0';
      } else if (b.type === 'trap_minefield' && b.mineDepleted) {
        sub = t('trap.mine_depleted');
        accent = '#f87171';
      } else if (b.type === 'trap_turret' && state.furnaceFrozen) {
        sub = t('trap.no_power');
        accent = '#7dd3fc';
      } else if (info.isTrap) {
        accent = '#fca5a5';
      }
      if (b.isDamaged) {
        sub = `💥 ${t('bld.damaged')}`;
        accent = '#ef4444';
      }
    } else if (b.type === 'hospital') {
      const injuredCnt = state.cityGuards.filter(g => (g.recoveringUntil || 0) > Date.now()).length;
      if (injuredCnt > 0) {
        sub = t('canvas.hosp_healing', { count: injuredCnt });
        accent = '#93c5fd';
      }
    } else if (b.tribeId && b.type.startsWith('tribe_camp_')) {
      const tr = state.tribes.find(t => t.id === b.tribeId);
      if (tr) {
        if (tr.captured) { sub = t('canvas.camp_captured'); accent = '#93c5fd'; }
        else if (tr.status === 'ally') { sub = t('canvas.camp_ally'); accent = '#6ee7b7'; }
        else if (tr.status === 'war') { sub = t('canvas.camp_war', { wave: tr.captureWave || 1 }); accent = '#fca5a5'; }
        else { sub = t('canvas.camp_neutral', { rel: tr.relation }); accent = '#fde68a'; }
      }
    } else if (b.type === 'ancient_altar') {
      const got = Object.values(state.relics || {}).filter(Boolean).length;
      sub = state.altarActivated ? t('canvas.altar_done') : t('canvas.altar_prog', { got });
      accent = '#38bdf8';
    } else if (b.type === 'stable') {
      const cnt = Object.values(state.ownedMounts || {}).filter(Boolean).length;
      sub = t('canvas.stable_sub', { cnt });
      accent = '#c4b5fd';
    } else if (b.type === 'tower') {
      sub = state.onTowerUid === b.uid ? t('canvas.tower_on') : t('canvas.tower_off');
      accent = '#fde047';
    } else if (b.type === 'loot_storage') {
      const bag = state.chestStorage[b.uid] || state.chestStorage['b_loot_storage'] || {};
      const total = Object.values(bag).reduce((a, v) => a + (v || 0), 0);
      sub = total > 0 ? t('canvas.storage_total', { total }) : t('common.empty');
      accent = '#a7f3d0';
    } else if (b.type === 'bulletin_board') {
      sub = t('canvas.board_sub'); accent = '#fcd34d';
    } else if (b.type === 'elevator_pad') {
      sub = t('canvas.elev_sub'); accent = '#93c5fd';
    }

    const labelY = y - (b.h >= 3 ? 28 : 16) * kScale;
    if (b.isDamaged || (typeof b.hp === 'number' && typeof b.maxHp === 'number' && b.hp < b.maxHp)) {
      const maxBhp = b.maxHp || getBuildingMaxHp(b);
      const ratio = Math.max(0, Math.min(1, (b.hp || 0) / Math.max(1, maxBhp)));
      const bw = Math.round(52 * kScale);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.fillRect(Math.round(cx - bw / 2), Math.round(labelY + 12 * kScale), bw, 6);
      ctx.fillStyle = b.isDamaged ? '#ef4444' : '#f97316';
      ctx.fillRect(Math.round(cx - bw / 2 + 1), Math.round(labelY + 12 * kScale + 1), Math.round((bw - 2) * ratio), 4);
    }
    drawNeatTag(cx, labelY, mainTitle, sub, accent);
  }

  ctx.restore();
}

// =========================================================================
// 3B. ЭФФЕКТЫ ЦЕНТРАЛЬНОЙ ПЕЧИ (ТЕПЛОВОЙ РАДИУС, ОГОНЬ, ДЫМ) И СЛОТЫ ЗАСТРОЙКИ
// =========================================================================
const furnaceParticles = [];

function drawFurnaceHeatRadius() {
  if (state.scene !== 'world') return;
  const f = getFurnaceBuilding();
  if (!f) return;
  const fs = getFurnaceStats();
  const cx = (f.tx + f.w / 2) * TILE_W;
  const cy = (f.ty + f.h / 2) * TILE_H;
  // Статичный круг теплового радиуса Печи (без пульсации)
  const rx = fs.heatRadiusTiles * TILE_W;
  const ry = fs.heatRadiusTiles * TILE_H;

  ctx.save();
  ctx.translate(Math.round(cx), Math.round(cy));
  ctx.scale(1, ry / rx);
  const grad = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
  if (fs.frozen) {
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.14)');
    grad.addColorStop(0.75, 'rgba(14, 165, 233, 0.06)');
    grad.addColorStop(1, 'rgba(14, 165, 233, 0)');
  } else if (fs.modeKey === 'overdrive') {
    grad.addColorStop(0, 'rgba(249, 115, 22, 0.22)');
    grad.addColorStop(0.7, 'rgba(251, 146, 60, 0.08)');
    grad.addColorStop(1, 'rgba(251, 146, 60, 0)');
  } else {
    grad.addColorStop(0, 'rgba(251, 191, 36, 0.14)');
    grad.addColorStop(0.75, 'rgba(245, 158, 11, 0.05)');
    grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
  }
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = fs.frozen ? 'rgba(125, 211, 252, 0.34)' : (fs.modeKey === 'overdrive' ? 'rgba(251, 146, 60, 0.42)' : 'rgba(253, 224, 71, 0.28)');
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.arc(0, 0, rx * 0.96, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawFurnaceParticles(cx, bottomY, drawWidth) {
  const fs = getFurnaceStats();
  const chimneyX = cx;
  const chimneyY = bottomY - drawWidth * 0.88;
  const hearthY = bottomY - drawWidth * 0.28;

  // Спавним частицы дыма и искр (масштабируются под пресет графики)
  const gfxMult = getGraphicsSettings().particlesMult || 0.7;
  const spawnRate = (fs.frozen ? 0.18 : (fs.modeKey === 'overdrive' ? 0.65 : (fs.modeKey === 'eco' ? 0.28 : 0.45))) * gfxMult;
  if (Math.random() < spawnRate && furnaceParticles.length < Math.round(48 * gfxMult)) {
    if (fs.frozen) {
      furnaceParticles.push({
        kind: 'frost',
        x: cx + (Math.random() - 0.5) * drawWidth * 0.52,
        y: bottomY - drawWidth * (0.25 + Math.random() * 0.55),
        vx: (Math.random() - 0.5) * 0.25,
        vy: 0.25 + Math.random() * 0.35,
        r: 2 + Math.random() * 2.5,
        life: 48, maxLife: 48
      });
    } else {
      furnaceParticles.push({
        kind: 'smoke',
        x: chimneyX + (Math.random() - 0.5) * 14,
        y: chimneyY,
        vx: 0.18 + Math.random() * 0.25,
        vy: -(0.55 + Math.random() * 0.45),
        r: 7 + Math.random() * 6,
        life: 72, maxLife: 72
      });
      if (Math.random() < (fs.modeKey === 'overdrive' ? 0.85 : 0.5)) {
        furnaceParticles.push({
          kind: 'ember',
          x: cx + (Math.random() - 0.5) * 26,
          y: hearthY + (Math.random() - 0.5) * 10,
          vx: (Math.random() - 0.5) * 0.5,
          vy: -(0.85 + Math.random() * 0.9),
          r: 2.2 + Math.random() * 2.2,
          life: 36, maxLife: 36
        });
      }
    }
  }

  // Тёплое мерцание топки + Кристаллическая аура Закалки Ядра (Ур. 10 / 10★N)
  if (!fs.frozen) {
    const isTempered = (fs.fLv >= 10 || (state.furnaceStar || 0) >= 1);
    const glowR = (fs.modeKey === 'overdrive' ? 34 : 24) + (isTempered ? 16 : 0) + Math.sin(animTick * 5.2) * 4;
    const g = ctx.createRadialGradient(cx, hearthY, 3, cx, hearthY, glowR);
    if (isTempered) {
      g.addColorStop(0, 'rgba(165, 243, 252, 0.72)');
      g.addColorStop(0.5, 'rgba(34, 211, 238, 0.34)');
      g.addColorStop(1, 'rgba(14, 165, 233, 0)');
    } else {
      g.addColorStop(0, 'rgba(255, 210, 90, 0.55)');
      g.addColorStop(0.55, 'rgba(249, 115, 22, 0.26)');
      g.addColorStop(1, 'rgba(249, 115, 22, 0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, hearthY, glowR, 0, Math.PI * 2); ctx.fill();
  }

  for (let i = furnaceParticles.length - 1; i >= 0; i--) {
    const p = furnaceParticles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.life--;
    const tNorm = Math.max(0, p.life / p.maxLife);
    if (p.kind === 'smoke') {
      p.r += 0.14;
      ctx.fillStyle = `rgba(214, 211, 209, ${(tNorm * 0.34).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    } else if (p.kind === 'ember') {
      ctx.fillStyle = tNorm > 0.5 ? `rgba(254, 240, 138, ${tNorm.toFixed(2)})` : `rgba(249, 115, 22, ${tNorm.toFixed(2)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * tNorm, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = `rgba(186, 230, 253, ${(tNorm * 0.8).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    if (p.life <= 0) furnaceParticles.splice(i, 1);
  }
}

function drawBaseSlots(startX, endX, startY, endY) {
  if (state.scene !== 'world' || !Array.isArray(state.baseSlots)) return;
  const fLv = getFurnaceLevel();
  state.baseSlots.forEach(sl => {
    if (sl.buildingUid) return;
    if (sl.tx + sl.w < startX - 2 || sl.tx > endX + 2 || sl.ty + sl.h < startY - 2 || sl.ty > endY + 3) return;
    const cx = (sl.tx + sl.w / 2) * TILE_W;
    const bottomY = (sl.ty + sl.h) * TILE_H + 4;
    const drawW = sl.w * TILE_W * 1.1;
    const furnaceOk = fLv >= (sl.minFurnaceLv || 1);
    const isCleared = Boolean(sl.unlocked && furnaceOk);
    const spr = isCleared ? 'build_slot_empty' : 'build_slot_locked';
    drawSpriteAnchored(spr, cx, bottomY, drawW);

    let mainLbl = '';
    let accent = '#fde68a';
    if (isCleared) {
      mainLbl = t('canvas.slot_build');
      accent = '#4ade80';
    } else if (furnaceOk) {
      mainLbl = t('canvas.slot_clear');
      accent = '#fcd34d';
    } else {
      mainLbl = t('canvas.slot_furnace_req', { lv: sl.minFurnaceLv });
      accent = '#94a3b8';
    }
    drawNeatTag(cx, sl.ty * TILE_H + 8, mainLbl, t(`panel.base.slot_kind.${sl.slotKind || 'economy'}`), accent);
  });
}

function drawResourceSprite(r) {
  const cx = (r.tx + 0.5) * TILE_W;
  const bottomY = (r.ty + 0.88) * TILE_H;
  let spriteName = 'stone', width = TILE_W * 1.18;

  if (r.type === 'oak') { spriteName = r.isYoung ? 'oak_young' : 'oak_old'; width = r.isYoung ? TILE_W * 1.15 : TILE_W * 2.05; }
  else if (r.type === 'pine') { spriteName = r.isYoung ? 'pine_young' : 'pine_old'; width = r.isYoung ? TILE_W * 1.05 : TILE_W * 1.72; }
  else if (r.type === 'snow_pine') { spriteName = r.isYoung ? 'winter_pine_young' : 'winter_pine_old'; width = r.isYoung ? TILE_W * 1.05 : TILE_W * 1.72; }
  else if (r.type === 'jungle_tree') { spriteName = r.isYoung ? 'palm_young' : 'palm_old'; width = r.isYoung ? TILE_W * 1.12 : TILE_W * 1.82; }
  else if (r.type === 'cactus') { spriteName = r.isYoung ? 'cactus_young' : 'cactus_old'; width = r.isYoung ? TILE_W * 0.88 : TILE_W * 1.18; }
  else if (r.type === 'berry_bush') { spriteName = 'berry_bush'; width = TILE_W * 1.08; }
  else if (r.type === 'bush') { spriteName = 'bush'; width = TILE_W * 1.08; }
  else if (r.type === 'herb_patch') { spriteName = 'res_medicinal_herbs'; width = TILE_W * 1.02; }
  else if (r.type === 'frost_crystal_node') { spriteName = 'res_frost_crystal'; width = TILE_W * 1.15; }
  else if (r.type === 'coal_rock') spriteName = 'coal_ore';
  else if (r.type === 'iron_rock') spriteName = 'iron_ore';
  else if (r.type === 'gold_rock') spriteName = 'gold_ore';
  else if (r.type === 'obsidian_rock') spriteName = 'obsidian_ore';
  else if (r.type === 'diamond_rock') spriteName = 'diamond_ore';
  else if (r.type === 'ruby_rock') spriteName = 'ruby_ore';
  else if (r.type === 'mithril_rock') spriteName = 'mithril_ore';
  else if (r.type === 'mine_rock_pile') { spriteName = 'mine_rock_pile'; width = TILE_W * 1.25; }
  else if (r.type === 'mine_crystal_vein') { spriteName = 'mine_crystal_vein'; width = TILE_W * 1.25; }
  else if (r.type === 'depth_relic_node') { spriteName = 'relic_mine'; width = TILE_W * 1.12; }

  if (state.scene === 'world') {
    const isTree = ['oak', 'pine', 'snow_pine', 'jungle_tree'].includes(r.type);
    drawDynamicShadow(cx, bottomY - 2, width * (isTree ? 0.34 : 0.38), isTree ? (r.isYoung ? 36 : 74) : 26);
  }
  if (r.type === 'depth_relic_node') {
    ctx.save();
    const gr = 22 + Math.sin(animTick * 4) * 4;
    const g = ctx.createRadialGradient(cx, bottomY - 16, 2, cx, bottomY - 16, gr);
    g.addColorStop(0, 'rgba(34, 211, 238, 0.72)');
    g.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, bottomY - 16, gr, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  if (r.isYoung && (r.wateredUntil || 0) > Date.now() && isSpriteReady('wet_soil_overlay')) {
    drawSpriteAnchored('wet_soil_overlay', cx, bottomY + 4, TILE_W * 1.02);
  }
  drawSpriteAnchored(spriteName, cx, bottomY, width);
}

function drawCropSprite(c) {
  const cx = (c.tx + 0.5) * TILE_W;
  const bottomY = (c.ty + 0.88) * TILE_H;
  if ((c.wateredUntil || 0) > Date.now() && isSpriteReady('wet_soil_overlay')) {
    drawSpriteAnchored('wet_soil_overlay', cx, bottomY + 5, TILE_W * 1.04);
  }
  const stageSuffix = c.stage === 0 ? 'initial_stage' : (c.stage === 1 ? 'intermediate_stage' : 'final_stage');
  const prefix = (c.cropType === 'pumpkin' && c.stage === 0) ? 'pumpking_sprout' : `${c.cropType}_sprout`;
  drawSpriteAnchored(`${prefix}_${stageSuffix}`, cx, bottomY, TILE_W * 0.94);
}

function drawTreasureSpot(tr) {
  const cx = (tr.tx + 0.5) * TILE_W;
  const by = (tr.ty + 0.85) * TILE_H;
  drawSpriteAnchored('treasure_spot', cx, by, TILE_W * 1.15);
  drawNeatTag(cx, by - 46, t('canvas.treasure_title'), t('canvas.treasure_sub'), '#fde047');
}

function drawTorchObject(t) {
  drawSpriteAnchored('torch', (t.tx + 0.5) * TILE_W, (t.ty + 0.82) * TILE_H, 34);
}

function drawAnimalSprite(an) {
  const wSize = (an.kind === 'wild_horse' || an.kind === 'camel') ? 68 : 58;
  drawSpriteAnchored(an.sprite, an.x, an.y + 5, wSize, an.facingLeft);
  if (an.tamed && an.farmable) {
    drawNeatTag(an.x, an.y - 52, an.kind === 'cow' ? t('canvas.cow_farm') : t('canvas.pig_farm'), '', '#a7f3d0');
  } else if (an.kind === 'wild_horse') {
    drawNeatTag(an.x, an.y - 54, t('canvas.wild_horse'), t('canvas.wild_horse_sub'), '#fde68a');
  }
  if (an.hp < an.maxHp) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(Math.round(an.x - 18), Math.round(an.y - 52), 36, 5);
    ctx.fillStyle = an.hostile ? '#ef4444' : '#22c55e';
    ctx.fillRect(Math.round(an.x - 17), Math.round(an.y - 51), Math.round(34 * Math.max(0, an.hp / an.maxHp)), 3);
  }
}

function drawUnitSprite(u, isBoss = false, tagColor = '#fde68a') {
  const x = u.x;
  const isMoving = Math.hypot(u.vx || 0, u.vy || 0) > 0.12;
  const bobY = isMoving ? -Math.abs(Math.sin(u.walkPhase || animTick * 2.4)) * (u.isVehicle ? 2.2 : 4.2) : 0;
  const y = u.y + bobY;
  const size = u.isVehicle ? 82 : (isBoss ? 66 : (u.isElite ? 56 : 50));

  let spr = u.sprite;
  if ((u.hurtAnimTimer || 0) > 0 && u.hurtSprite) spr = u.hurtSprite;
  else if ((u.attackAnimTimer || 0) > 0 && u.atkSprite) spr = u.atkSprite;

  ctx.save();
  if ((u.hurtAnimTimer || 0) > 0 && !u.hurtSprite) {
    ctx.filter = 'brightness(1.4) sepia(1) hue-rotate(-50deg) saturate(3)';
  }
  drawSpriteAnchored(spr, x, y + 6, size, u.facingLeft);
  ctx.restore();

  if (u.hp < u.maxHp || isBoss || u.isRaidEnemy || u.isVehicle) {
    const bw = u.isVehicle ? 54 : (isBoss ? 48 : 38);
    const barY = Math.round(y - (u.isVehicle ? 58 : size) - 6);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fillRect(Math.round(x - bw / 2), barY, bw, 6);
    ctx.fillStyle = tagColor === '#6ee7b7' ? '#22c55e' : '#ef4444';
    ctx.fillRect(Math.round(x - bw / 2 + 1), barY + 1, Math.round((bw - 2) * Math.max(0, u.hp / u.maxHp)), 4);
  }

  if (isBoss) {
    drawNeatTag(x, y - size - 12, getUnitCanvasName(u), t('tribe.boss_sub'), '#fca5a5');
  } else if (u.isRaidEnemy) {
    drawNeatTag(x, y - size - 10, u.name || t('raid.marauder_name'), '', '#fca5a5');
  } else if (u.isVehicle) {
    drawNeatTag(x, y - 64, t('unit.armored_car.name'), t('panel.base.lv_badge', { lv: getUnitClassLevel('armored_car') }), '#fbbf24');
  } else if (u.unitClass === 'archer') {
    drawNeatTag(x, y - size - 10, `🏹 ${getGuardShortName(u)}`, t('unit.archer.short'), '#86efac');
  } else if (u.isVeteran) {
    drawNeatTag(x, y - size - 10, `⭐ ${getGuardShortName(u)}`, t('guard.veteran'), '#fde047');
  } else if (u.isElite && u.shortName) {
    drawNeatTag(x, y - size - 10, `🛡️ ${getGuardShortName(u)}`, getGuardTraitLabel(u) || t('guard.elite'), '#93c5fd');
  }
}

// Боевые визуальные эффекты (взрывы мин, вспышки турелей, искры шипов, снаряды бронемашины)
const combatEffects = [];
function spawnCombatEffect(kind, x, y, radius = 64) {
  const maxFx = getGraphicsSettings().id === 'low' ? 12 : 36;
  if (combatEffects.length >= maxFx) combatEffects.shift();
  combatEffects.push({ kind, x, y, radius, life: kind === 'explosion' ? 26 : 14, maxLife: kind === 'explosion' ? 26 : 14 });
}

function drawCombatEffects() {
  for (let i = combatEffects.length - 1; i >= 0; i--) {
    const fx = combatEffects[i];
    fx.life--;
    const p = 1 - fx.life / fx.maxLife;
    const alpha = Math.max(0, fx.life / fx.maxLife);
    ctx.save();
    if (fx.kind === 'explosion') {
      const r = fx.radius * (0.25 + p * 0.95);
      const g = ctx.createRadialGradient(fx.x, fx.y, 4, fx.x, fx.y, r);
      g.addColorStop(0, `rgba(254, 249, 195, ${(alpha * 0.9).toFixed(2)})`);
      g.addColorStop(0.5, `rgba(249, 115, 22, ${(alpha * 0.72).toFixed(2)})`);
      g.addColorStop(1, 'rgba(220, 38, 38, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(253, 224, 71, ${(alpha * 0.85).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(fx.x, fx.y, r * 0.92, 0, Math.PI * 2); ctx.stroke();
    } else if (fx.kind === 'muzzle') {
      ctx.fillStyle = `rgba(254, 240, 138, ${alpha.toFixed(2)})`;
      ctx.beginPath(); ctx.arc(fx.x, fx.y, 12 * (1 - p * 0.4), 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.strokeStyle = `rgba(251, 191, 36, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 2.5;
      for (let k = 0; k < 5; k++) {
        const a = k * 1.25 + p;
        ctx.beginPath();
        ctx.moveTo(fx.x, fx.y);
        ctx.lineTo(fx.x + Math.cos(a) * 18 * p, fx.y + Math.sin(a) * 18 * p);
        ctx.stroke();
      }
    }
    ctx.restore();
    if (fx.life <= 0) combatEffects.splice(i, 1);
  }
}

function drawCharacterSprite(ch, isPlayer, interiorScale = null) {
  let x = ch.x;
  let baseY = ch.y;
  let kScale = 1;
  if (interiorScale) {
    x = ch.x * interiorScale.scaleX;
    baseY = ch.y * interiorScale.scaleY;
    kScale = interiorScale.spriteScale;
  }

  const towerLift = (isPlayer && state.onTowerUid) ? 54 : 0;
  const mountLift = (isPlayer && state.isMounted && state.activeMount) ? 16 : 0;
  const boatBob = (isPlayer && state.isOnBoat) ? Math.sin(animTick * 2.5) * 2.5 : 0;
  const zOff = isPlayer ? ((ch.z + towerLift + mountLift) * kScale) : 0;
  const y = baseY - zOff + boatBob;

  if (!interiorScale && !(isPlayer && state.isOnBoat)) {
    drawDynamicShadow(x, baseY + 3 * kScale, 15 * kScale, 42 * kScale);
  }
  if (isPlayer && ch.z > 2 && !state.onTowerUid && !state.isOnBoat) {
    drawContactShadow(x, baseY + 3 * kScale, 14 * kScale, 5 * kScale, 0.25);
  }

  const flip = isPlayer ? player.facingLeft : false;

  if (isPlayer && state.isOnBoat) {
    drawSpriteAnchored('player_boat', x, baseY + 12 + boatBob, 72 * kScale, flip);
  }

  const isMountedNow = Boolean(isPlayer && state.isMounted && state.activeMount);
  let liftedNameY = y - 50 * kScale;

  if (isPlayer && typeof PaperDollRenderer !== 'undefined') {
    const activeTool = getActiveHotbarTool();
    const swingProg = ch.swingTimer > 0 ? Math.max(0, Math.min(1, 1 - (ch.swingTimer / 10))) : 0;
    const isBowCharging = Boolean(activeTool?.id === 'bow' || activeTool?.id === 'ammo_fire_arrows') && (Date.now() - (state.lastBowShotAt || 0) < 320);
    ctx.save();
    if (player.hitFlash > 0) {
      ctx.filter = 'brightness(1.5) sepia(1) hue-rotate(-45deg) saturate(3)';
      player.hitFlash--;
    }
    const pdRes = PaperDollRenderer.drawLayeredEntity(ctx, {
      x,
      baseY: baseY - (towerLift * kScale) + boatBob,
      z: ch.z,
      kScale,
      flip,
      isMounted: isMountedNow,
      activeMount: state.activeMount || 'horse_fast',
      horseSkin: state.activeHorseSkin || 'default',
      hasSaddle: Boolean(state.upgrades?.horse_saddle),
      horseArmor: state.equippedHorseArmor || 'none',
      armor: state.equippedArmor || 'none',
      helmet: state.equippedHelmet || 'none',
      handToolId: activeTool && !activeTool.isEmpty ? activeTool.id : null,
      hasCompositeBow: Boolean(state.upgrades?.composite_bow),
      hasFireArrows: Boolean((state.ammo_fire_arrows || 0) > 0 && (activeTool?.id === 'ammo_fire_arrows' || (state.arrows || 0) <= 0)),
      swingTimer: ch.swingTimer || 0,
      bowChargePct: isBowCharging ? 1 : 0,
      hitFlash: false,
      isNightOrMine: isMineScene() || (typeof getDayPhaseInfo === 'function' && getDayPhaseInfo().phase === 'night')
    });
    ctx.restore();
    if (typeof pdRes === 'number') liftedNameY = pdRes;
    else if (pdRes && typeof pdRes.nameY === 'number') liftedNameY = pdRes.nameY;

    if (ch.swingTimer > 0) {
      ch.swingTimer--;
      ctx.save();
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.78)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(Math.round(x + (flip ? -16 : 16) * kScale), Math.round(y - 18 * kScale), 17 * kScale, -0.7, 1.2);
      ctx.stroke();
      ctx.restore();
    }
    drawNeatTag(x, liftedNameY, getHeroDisplayName(), '', '#fde047');
    return;
  }

  if (isMountedNow) {
    const mSpec = MOUNTS_CATALOG[state.activeMount];
    if (mSpec) {
      drawSpriteAnchored(mSpec.sprite, x, baseY + 8 - ch.z, 76 * kScale, flip);
    }
  }

  const spriteName = isPlayer ? 'main_character' : (ch.sprite || 'dealer');
  ctx.save();
  if (isPlayer && player.hitFlash > 0) {
    ctx.filter = 'brightness(1.5) sepia(1) hue-rotate(-45deg) saturate(3)';
    player.hitFlash--;
  }
  if (isMountedNow) {
    const riderSeatY = baseY - (ch.z + 18) * kScale;
    ctx.beginPath();
    ctx.rect(x - 36 * kScale, riderSeatY - 68 * kScale, 72 * kScale, 50 * kScale);
    ctx.clip();
    drawSpriteAnchored(spriteName, x + (flip ? 3 : -3) * kScale, riderSeatY, 46 * kScale, flip);
    liftedNameY = riderSeatY - 64 * kScale;
  } else {
    drawSpriteAnchored(spriteName, x, y + 6 * kScale, 50 * kScale, flip);
  }
  ctx.restore();

  if (isPlayer) {
    drawNeatTag(x, liftedNameY, getHeroDisplayName(), '', '#fde047');
  } else if (!isPlayer && ch.name) {
    drawNeatTag(x, y - 48 * kScale, getNpcDisplayName(ch), getNpcRole(ch), '#fef08a');
  }
}

function getWanderingMerchantPos() {
  const mill = scenes.world.buildings.find(b => b.type === 'mill');
  const baseTx = mill ? mill.tx + 1 : 262;
  const baseTy = mill ? mill.ty + 4 : 152;
  let waterTx = baseTx, waterTy = baseTy;

  outer: for (let dy = -2; dy <= 6; dy++) {
    for (let dx = -3; dx <= 4; dx++) {
      const cy = baseTy + dy, cx = baseTx + dx;
      if (scenes.world.ground[cy] && scenes.world.ground[cy][cx] === 2) {
        waterTx = cx; waterTy = cy;
        break outer;
      }
    }
  }
  return {
    boatX: (waterTx + 0.8) * TILE_W,
    boatY: (waterTy + 0.7) * TILE_H,
    npcX: (waterTx + 0.7) * TILE_W,
    npcY: (waterTy + 0.35) * TILE_H
  };
}

function drawWanderingMerchant() {
  if (state.scene !== 'world' || !isWanderingMerchantActive()) return;
  const pos = getWanderingMerchantPos();
  const bob = Math.sin(animTick * 2.0) * 2.5;
  drawSpriteAnchored('merchant_boat', pos.boatX, pos.boatY + bob, 118);
  drawSpriteAnchored('wandering_merchant', pos.npcX, pos.npcY + bob, 48);
  drawNeatTag(pos.npcX, pos.npcY - 52, t('canvas.merchant_title'), t('canvas.merchant_sub'), '#38bdf8');
}

function drawSinglePetEntity(petKey, interiorScale = null) {
  if (!state.starsPurchases?.[petKey]) return;
  const p = state.petStates?.[petKey];
  if (!p) return;

  const px = interiorScale ? p.x * interiorScale.scaleX : p.x;
  const py = interiorScale ? p.y * interiorScale.scaleY : p.y;
  const ks = interiorScale ? interiorScale.spriteScale : 1;

  if (petKey === 'firefly_pet') {
    const hoverY = Math.sin(animTick * 1.1) * 4 * ks;
    if (!drawSpriteAnchored('firefly_pet', px, py + hoverY, 26 * ks)) {
      ctx.fillStyle = '#fde047';
      ctx.beginPath(); ctx.arc(px, py + hoverY, 4 * ks, 0, Math.PI * 2); ctx.fill();
    }
  } else if (petKey === 'wolf_pet') {
    drawSpriteAnchored('wolf_pet', px, py + 4 * ks, 42 * ks, p.facingLeft);
  } else if (petKey === 'fox_pet') {
    drawSpriteAnchored('arctic_fox_pet', px, py + 4 * ks, 38 * ks, p.facingLeft);
  }

  if (p.mode === 'home' && !interiorScale) {
    drawNeatTag(px, py - 34, t('canvas.pet_waiting'), t('canvas.pet_call'), '#93c5fd');
  }
}

function drawCargoTrain(ct) {
  drawSpriteAnchored('cargo_trolley', ct.x, ct.y + 6, 44);
  if (ct.underAttack) {
    drawNeatTag(ct.x, ct.y - 38, t('canvas.train_ambush'), `HP: ${Math.round(ct.hp)}`, '#ef4444');
  }
}

// =========================================================================
// 4. ОСВЕЩЕНИЕ: 3 ВРЕМЕНИ СУТОК, 5-УРОВНЕВАЯ ШАХТА, ФАКЕЛЫ, ПЕЧЬ И ПИТОМЦЫ
// =========================================================================
function drawDarknessAndTorches(camX, camY) {
  if (state.scene === 'interior') return;
  const dayInfo = getDayPhaseInfo();
  const mineFloor = isMineScene() ? Math.max(1, parseInt(String(state.scene).replace('mine', ''), 10) || 1) : 0;

  // Тёплый закатный/рассветный фильтр Вечера на поверхности
  if (state.scene === 'world' && dayInfo.duskAlpha > 0.01) {
    ctx.save();
    ctx.fillStyle = `rgba(125, 52, 14, ${dayInfo.duskAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, viewCssW, viewCssH);
    ctx.restore();
  }

  // Точная темнота по 5 уровням Шахты и 3 фазам суток:
  // Шахта Ур.1: светло (0.08), Ур.2: чуть темнее (0.38), Ур.3: темнее (0.68), Ур.4: очень темно (0.85), Ур.5+: кромешная тьма (0.995)!
  // Поверхность Ночью: 0.92 (почти как 3-й уровень Шахты — нужен факел!)
  let darknessAlpha = 0;
  if (mineFloor === 1) darknessAlpha = 0.08;
  else if (mineFloor === 2) darknessAlpha = 0.38;
  else if (mineFloor === 3) darknessAlpha = 0.68;
  else if (mineFloor === 4) darknessAlpha = 0.85;
  else if (mineFloor >= 5) darknessAlpha = 0.995;
  else if (state.scene === 'world') {
    darknessAlpha = Math.max(dayInfo.nightAlpha, state.weather === 'storm' ? 0.22 : 0);
  }

  if (darknessAlpha <= 0.01) return;

  const lw = lightCanvas.width, lh = lightCanvas.height;
  const scaleX = lw / viewCssW, scaleY = lh / viewCssH;

  lightCtx.globalCompositeOperation = 'source-over';
  lightCtx.clearRect(0, 0, lw, lh);
  lightCtx.fillStyle = state.scene === 'world'
    ? `rgba(6, 10, 24, ${darknessAlpha})`
    : `rgba(3, 2, 5, ${darknessAlpha})`;
  lightCtx.fillRect(0, 0, lw, lh);

  const flicker = Math.sin(animTick * 4.2) * (mineFloor >= 5 ? 2.5 : 6);
  const lights = [];

  const holdingTorch = getActiveHotbarTool().id === 'torch' && state.torches > 0;

  if (mineFloor >= 5) {
    // 5-й уровень Шахты: БЕЗ факела — абсолютная тьма; с факелом в руке — свет СТРОГО на 1 блок!
    if (holdingTorch) {
      lights.push({
        wx: player.x,
        wy: player.y - 14,
        radius: TILE_W * 1.35 + flicker,
        warm: true
      });
    }
  } else if (isMineScene()) {
    // В Шахте (Ур. 1–4): освещение вокруг героя только с факелом в руке (или установленными на земле факелами)
    if (holdingTorch) {
      lights.push({
        wx: player.x,
        wy: player.y - 16,
        radius: TILE_W * 4.8 + flicker,
        warm: true
      });
    }
  } else if (state.scene === 'world' && darknessAlpha >= 0.14) {
    // Ночью на поверхности: БЕЗ постоянной ауры вокруг игрока — свет ТОЛЬКО если факел выбран в руке!
    if (holdingTorch) {
      lights.push({
        wx: player.x,
        wy: player.y - 16,
        radius: TILE_W * 5.0 + flicker,
        warm: true
      });
    }
  }

  // Тёплый свет Центральной Печи ночью на базе
  if (state.scene === 'world' && darknessAlpha >= 0.15) {
    const f = getFurnaceBuilding();
    const fs = getFurnaceStats();
    if (f && !fs.frozen) {
      lights.push({
        wx: (f.tx + f.w / 2) * TILE_W,
        wy: (f.ty + f.h / 2) * TILE_H,
        radius: Math.max(TILE_W * 5.5, fs.heatRadiusTiles * TILE_W * 0.58) + flicker * 0.8,
        warm: true
      });
    }
  }

  const placedRad = mineFloor >= 5 ? (TILE_W * 1.45 + flicker * 0.5) : (TILE_W * 5.0 + flicker * 0.7);
  (state.placedTorches[state.scene] || []).forEach(t => {
    lights.push({ wx: (t.tx + 0.5) * TILE_W, wy: (t.ty + 0.5) * TILE_H, radius: placedRad, warm: true });
  });

  lightCtx.globalCompositeOperation = 'destination-out';
  lights.forEach(l => {
    const sx = (l.wx - camX) * camera.zoom * scaleX;
    const sy = (l.wy - camY) * camera.zoom * scaleY;
    const sr = l.radius * camera.zoom * scaleX;
    if (sx + sr < 0 || sx - sr > lw || sy + sr < 0 || sy - sr > lh) return;
    const grad = lightCtx.createRadialGradient(sx, sy, sr * 0.12, sx, sy, sr);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.65, 'rgba(0,0,0,0.82)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    lightCtx.fillStyle = grad;
    lightCtx.beginPath(); lightCtx.arc(sx, sy, sr, 0, Math.PI * 2); lightCtx.fill();
  });

  ctx.save();
  ctx.drawImage(lightCanvas, 0, 0, viewCssW, viewCssH);
  ctx.globalCompositeOperation = 'screen';
  lights.forEach(l => {
    if (!l.warm) return;
    const sx = (l.wx - camX) * camera.zoom, sy = (l.wy - camY) * camera.zoom;
    const sr = l.radius * 0.65 * camera.zoom;
    const g = ctx.createRadialGradient(sx, sy, 4, sx, sy, sr);
    g.addColorStop(0, 'rgba(255, 180, 70, 0.24)');
    g.addColorStop(1, 'rgba(255, 140, 30, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
  });
  ctx.restore();
}

// =========================================================================
// 5. ГЛАВНЫЙ ЦИКЛ ОТРИСОВКИ (ПОЛНОЭКРАННЫЙ ИНТЕРЬЕР И ПОСТЕПЕННЫЕ ЧАНКИ)
// =========================================================================
function computeTargetCamera(cur) {
  const viewW = viewCssW / camera.zoom;
  const viewH = viewCssH / camera.zoom;
  const worldPxW = cur.w * TILE_W, worldPxH = cur.h * TILE_H;
  const tx = worldPxW <= viewW ? (worldPxW - viewW) / 2 : Math.max(0, Math.min(worldPxW - viewW, player.x - viewW / 2));
  const ty = worldPxH <= viewH ? (worldPxH - viewH) / 2 : Math.max(0, Math.min(worldPxH - viewH, player.y - viewH / 2));
  return { x: tx, y: ty, viewW, viewH };
}

function snapCameraToScene() {
  syncSceneBodyClasses();
  const t = computeTargetCamera(curSceneData());
  camera.x = t.x; camera.y = t.y;
}

// Пункт 18: растягивание фона <здание>_interior.png на весь экран!
function renderInteriorFullscreen() {
  const cur = scenes.interior;
  const m = getInteriorMetrics();

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#140f0b';
  ctx.fillRect(0, 0, viewCssW, viewCssH);

  const bgKey = INTERIOR_BG_MAP[state.interiorType] || 'characters_hut_interior';
  if (isSpriteReady(bgKey)) {
    ctx.drawImage(SPRITES[bgKey], 0, 0, viewCssW, viewCssH);
  } else {
    ctx.fillStyle = '#291d14';
    ctx.fillRect(0, 0, viewCssW, viewCssH);
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(t('canvas.loading_interior'), viewCssW / 2, viewCssH / 2);
  }

  // Зона выхода внизу по центру
  drawExitZone(8 * TILE_W * m.scaleX, 10.7 * TILE_H * m.scaleY, t('canvas.exit_outside'), m.spriteScale);

  const queue = [];
  cur.buildings.forEach(b => {
    queue.push({ sortY: (b.ty + b.h) * TILE_H, draw: () => drawBuildingSprite(b, false, m) });
  });
  cur.npcs.forEach(npc => {
    queue.push({ sortY: npc.y, draw: () => drawCharacterSprite(npc, false, m) });
  });
  ['wolf_pet', 'fox_pet', 'firefly_pet'].forEach(pk => {
    if (!state.starsPurchases?.[pk]) return;
    const ps = state.petStates?.[pk];
    if (!ps || ps.mode !== 'follow') return;
    queue.push({ sortY: ps.y, draw: () => drawSinglePetEntity(pk, m) });
  });
  queue.push({ sortY: player.y, draw: () => drawCharacterSprite(player, true, m) });

  queue.sort((a, b) => a.sortY - b.sortY);
  queue.forEach(item => item.draw());

  // Всплывающие тексты внутри интерьера
  drawFloatingTexts(m);
}

function renderGame() {
  animTick += 0.045;

  if (state.scene === 'interior') {
    renderInteriorFullscreen();
    updateActionButtonUI();
    requestAnimationFrame(renderGame);
    return;
  }

  camera.zoom += (camera.targetZoom - camera.zoom) * 0.18;

  const cur = curSceneData();
  const camTarget = computeTargetCamera(cur);
  const viewW = camTarget.viewW, viewH = camTarget.viewH;
  camera.x += (camTarget.x - camera.x) * 0.18;
  camera.y += (camTarget.y - camera.y) * 0.18;

  const snapCamX = Math.round(camera.x * camera.zoom) / camera.zoom;
  const snapCamY = Math.round(camera.y * camera.zoom) / camera.zoom;
  const lwShake = typeof LivingWorld !== 'undefined' ? LivingWorld.getCameraShakeOffset() : { x: 0, y: 0 };
  const effZoom = camera.zoom * (typeof LivingWorld !== 'undefined' ? (LivingWorld.cameraZoom || 1) : 1);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = isMineScene() ? '#171514' : '#0b4f78';
  ctx.fillRect(0, 0, viewCssW, viewCssH);

  ctx.save();
  if (effZoom !== camera.zoom) {
    ctx.translate(viewCssW / 2, viewCssH / 2);
    ctx.scale(effZoom / camera.zoom, effZoom / camera.zoom);
    ctx.translate(-viewCssW / 2, -viewCssH / 2);
  }
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-snapCamX + lwShake.x, -snapCamY + lwShake.y);

  // 1) Постепенная прогрузка чанков (бюджет MAX_CHUNKS_PER_FRAME — без фризов!)
  const startCX = Math.max(0, Math.floor(snapCamX / (CHUNK_TILES * TILE_W)));
  const endCX = Math.min(Math.ceil(cur.w / CHUNK_TILES) - 1, Math.floor((snapCamX + viewW) / (CHUNK_TILES * TILE_W)));
  const startCY = Math.max(0, Math.floor(snapCamY / (CHUNK_TILES * TILE_H)));
  const endCY = Math.min(Math.ceil(cur.h / CHUNK_TILES) - 1, Math.floor((snapCamY + viewH) / (CHUNK_TILES * TILE_H)));

  let builtThisFrame = 0;
  const maxChunksPerFrame = getGraphicsSettings().chunksPerFrame || MAX_CHUNKS_PER_FRAME;
  for (let cy = startCY; cy <= endCY; cy++) {
    for (let cx = startCX; cx <= endCX; cx++) {
      const key = `${state.scene}_${cx}_${cy}`;
      const wx = cx * CHUNK_TILES * TILE_W;
      const wy = cy * CHUNK_TILES * TILE_H;
      if (terrainChunkCache.has(key)) {
        ctx.drawImage(terrainChunkCache.get(key), wx, wy);
      } else if (builtThisFrame < maxChunksPerFrame) {
        const chunkCanvas = buildTerrainChunk(cur, cx, cy);
        builtThisFrame++;
        ctx.drawImage(chunkCanvas, wx, wy);
      } else {
        // Лёгкая заглушка на 1 кадр, пока чанк строится в фоне (как в Minecraft)
        const sampleY = Math.min(cur.h - 1, cy * CHUNK_TILES);
        const sampleX = Math.min(cur.w - 1, cx * CHUNK_TILES);
        const g = cur.ground[sampleY][sampleX];
        ctx.fillStyle = TERRAIN_BASE_COLORS[g] || '#4a7630';
        ctx.fillRect(wx, wy, CHUNK_TILES * TILE_W, CHUNK_TILES * TILE_H);
      }
    }
  }

  const startX = Math.max(0, Math.floor(snapCamX / TILE_W) - 2);
  const endX = Math.min(cur.w, Math.ceil((snapCamX + viewW) / TILE_W) + 3);
  const startY = Math.max(0, Math.floor(snapCamY / TILE_H) - 2);
  const endY = Math.min(cur.h, Math.ceil((snapCamY + viewH) / TILE_H) + 4);

  // Кувшинки рисуются ПОД мостами, а мосты ПОВЕРХ воды и кувшинок (п. 10)
  if (state.scene === 'world') {
    state.lilyPads.forEach(lp => {
      if (lp.x < snapCamX - 40 || lp.x > snapCamX + viewW + 40 || lp.y < snapCamY - 40 || lp.y > snapCamY + viewH + 40) return;
      drawSpriteAnchored('water_lily', lp.x, lp.y + 8, 28);
    });
  }

  cur.buildings.forEach(b => {
    if (b.type !== 'wooden_bridge') return;
    if (b.tx + b.w < startX - 2 || b.tx > endX + 2 || b.ty + b.h < startY - 2 || b.ty > endY + 4) return;
    drawBridgeSprite(b);
  });

  if (state.scene === 'world') {
    drawFurnaceHeatRadius();
    drawBaseSlots(startX, endX, startY, endY);
    (state.activeTreasures || []).forEach(tr => {
      if (tr.tx < startX - 1 || tr.tx > endX + 1 || tr.ty < startY - 1 || tr.ty > endY + 1) return;
      drawTreasureSpot(tr);
    });
  }

  // 2) Y-сортировка видимых объектов
  const queue = [];
  const nowMs = Date.now();

  if (state.scene === 'world') {
    state.crops.forEach(c => {
      if (c.tx < startX || c.tx > endX || c.ty < startY || c.ty > endY) return;
      queue.push({ sortY: (c.ty + 0.85) * TILE_H, draw: () => drawCropSprite(c) });
    });
  }

  (state.placedTorches[state.scene] || []).forEach(t => {
    if (t.tx < startX || t.tx > endX || t.ty < startY || t.ty > endY) return;
    queue.push({ sortY: (t.ty + 0.85) * TILE_H, draw: () => drawTorchObject(t) });
  });

  cur.buildings.forEach(b => {
    if (b.type === 'wooden_bridge' || b.type === 'rails_track') return;
    if (b.tx + b.w < startX - 2 || b.tx > endX + 2 || b.ty + b.h < startY - 2 || b.ty > endY + 4) return;
    queue.push({ sortY: (b.ty + b.h) * TILE_H, draw: () => drawBuildingSprite(b, false) });
  });

  cur.resources.forEach(r => {
    if (r.tx < startX - 2 || r.tx > endX + 2 || r.ty < startY - 2 || r.ty > endY + 4) return;
    queue.push({ sortY: (r.ty + 0.85) * TILE_H, draw: () => drawResourceSprite(r) });
  });

  if (state.scene === 'world') {
    if (isWanderingMerchantActive()) {
      const mPos = getWanderingMerchantPos();
      queue.push({ sortY: mPos.boatY, draw: () => drawWanderingMerchant() });
    }

    (state.cargoTrains || []).forEach(ct => {
      if (ct.x < snapCamX - 80 || ct.x > snapCamX + viewW + 80 || ct.y < snapCamY - 80 || ct.y > snapCamY + viewH + 80) return;
      queue.push({ sortY: ct.y, draw: () => drawCargoTrain(ct) });
    });

    state.animals.forEach(an => {
      if (an.x < snapCamX - 80 || an.x > snapCamX + viewW + 80 || an.y < snapCamY - 80 || an.y > snapCamY + viewH + 80) return;
      queue.push({ sortY: an.y, draw: () => drawAnimalSprite(an) });
    });

    state.tribeUnits.forEach(u => {
      if (u.x < snapCamX - 80 || u.x > snapCamX + viewW + 80 || u.y < snapCamY - 80 || u.y > snapCamY + viewH + 80) return;
      const tr = state.tribes.find(t => t.id === u.tribeId);
      const col = tr?.status === 'ally' ? '#6ee7b7' : (tr?.status === 'war' ? '#fca5a5' : '#fde68a');
      queue.push({ sortY: u.y, draw: () => drawUnitSprite(u, u.isBoss, col) });
    });

    state.cityGuards.forEach(g => {
      if ((g.recoveringUntil || 0) > nowMs) return;
      if (g.x < snapCamX - 80 || g.x > snapCamX + viewW + 80 || g.y < snapCamY - 80 || g.y > snapCamY + viewH + 80) return;
      queue.push({ sortY: g.y, draw: () => drawUnitSprite(g, false, '#6ee7b7') });
    });

    (state.activeRaidEnemies || []).forEach(re => {
      if (re.x < snapCamX - 90 || re.x > snapCamX + viewW + 90 || re.y < snapCamY - 90 || re.y > snapCamY + viewH + 90) return;
      queue.push({ sortY: re.y, draw: () => drawUnitSprite(re, Boolean(re.isBoss), '#fca5a5') });
    });
  } else if (isMineScene()) {
    (state.mineMonsters[state.scene] || []).forEach(mon => {
      if (mon.x < snapCamX - 80 || mon.x > snapCamX + viewW + 80 || mon.y < snapCamY - 80 || mon.y > snapCamY + viewH + 80) return;
      queue.push({ sortY: mon.y, draw: () => drawUnitSprite(mon, mon.kind === 'stone_golem', '#fca5a5') });
    });
  }

  cur.npcs.forEach(npc => {
    if (npc.x < snapCamX - 80 || npc.x > snapCamX + viewW + 80 || npc.y < snapCamY - 80 || npc.y > snapCamY + viewH + 80) return;
    queue.push({ sortY: npc.y, draw: () => drawCharacterSprite(npc, false) });
  });

  ['wolf_pet', 'fox_pet', 'firefly_pet'].forEach(pk => {
    if (!state.starsPurchases?.[pk]) return;
    const ps = state.petStates?.[pk];
    if (!ps) return;
    if (state.scene !== 'world' && ps.mode !== 'follow') return;
    queue.push({ sortY: ps.y, draw: () => drawSinglePetEntity(pk) });
  });

  const playerSortY = state.onTowerUid ? (player.y + 40) : player.y;
  queue.push({ sortY: playerSortY, draw: () => drawCharacterSprite(player, true) });

  queue.sort((a, b) => a.sortY - b.sortY);
  queue.forEach(item => item.draw());

  if (typeof SocialCoop !== 'undefined') SocialCoop.drawRemotePeers(ctx);
  if (typeof LivingWorld !== 'undefined') {
    LivingWorld.renderWorldEvent(ctx, 0, 0);
    LivingWorld.renderOverlayEffects(ctx, 0, 0);
  }
  if (typeof drawMineCaveIns === 'function') drawMineCaveIns();
  drawProjectiles();
  drawCombatEffects();
  if (state.buildModeActive) drawBuildPreview25D();
  if (state.scene === 'world') drawFlyingBirds();
  drawFloatingTexts(null);
  ctx.restore();

  drawDarknessAndTorches(snapCamX, snapCamY);
  if (state.scene === 'world') drawRainEffect();

  minimapFrameTick++;
  if (minimapFrameTick >= 12) {
    minimapFrameTick = 0;
    renderMinimap();
  }

  updateActionButtonUI();
  requestAnimationFrame(renderGame);
}

function drawExitZone(x, y, label, ks = 1) {
  ctx.save();
  ctx.fillStyle = 'rgba(16, 185, 129, 0.32)';
  ctx.beginPath(); ctx.ellipse(x, y, 36 * ks, 17 * ks, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#10b981'; ctx.lineWidth = 2; ctx.stroke();
  drawNeatTag(x, y - 18 * ks, label, '', '#a7f3d0');
  ctx.restore();
}

function drawProjectiles() {
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i];
    ctx.save();
    ctx.strokeStyle = p.fromEnemy ? '#ef4444' : (p.fromPlayer ? '#38bdf8' : '#fde047');
    ctx.lineWidth = p.fromPlayer ? 3 : 2.3;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - p.vx * 2.4, p.y - p.vy * 2.4);
    ctx.stroke();
    ctx.restore();
  }
}

function drawFlyingBirds() {
  state.birds.forEach(b => {
    b.x += b.vx; b.y += b.vy; b.wingPhase += 0.2;
    if (b.x > scenes.world.w * TILE_W) b.x = 0;
    const wingY = Math.sin(b.wingPhase) * 5;
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.72)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(b.x - 7, b.y - wingY);
    ctx.quadraticCurveTo(b.x, b.y - 3, b.x + 7, b.y - wingY);
    ctx.stroke();
  });
}

function drawRainEffect() {
  const w = state.weather || 'sunny';
  if (w === 'rain' || w === 'storm') {
    ctx.save();
    const isStorm = w === 'storm';
    ctx.strokeStyle = isStorm ? 'rgba(186, 230, 253, 0.62)' : 'rgba(186, 230, 253, 0.42)';
    ctx.lineWidth = isStorm ? 1.6 : 1.2;
    const count = isStorm ? 85 : 46;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const rx = (i * 97 + animTick * (isStorm ? 260 : 190)) % viewCssW;
      const ry = (i * 53 + animTick * (isStorm ? 460 : 350)) % viewCssH;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - (isStorm ? 7 : 4), ry + (isStorm ? 19 : 14));
    }
    ctx.stroke();
    if (isStorm) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
      ctx.fillRect(0, 0, viewCssW, viewCssH);
    }
    ctx.restore();
  } else if (w === 'snow') {
    ctx.save();
    ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
    for (let i = 0; i < 64; i++) {
      const sx = ((i * 83 + animTick * 38 + Math.sin(animTick * 1.4 + i) * 26) % viewCssW + viewCssW) % viewCssW;
      const sy = (i * 67 + animTick * 88) % viewCssH;
      const r = 1.6 + (i % 3) * 0.9;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(224, 242, 254, 0.08)';
    ctx.fillRect(0, 0, viewCssW, viewCssH);
    ctx.restore();
  } else if (w === 'fog') {
    ctx.save();
    const g = ctx.createLinearGradient(0, 0, 0, viewCssH);
    g.addColorStop(0, 'rgba(203, 213, 225, 0.28)');
    g.addColorStop(0.5, 'rgba(226, 232, 240, 0.20)');
    g.addColorStop(1, 'rgba(148, 163, 184, 0.30)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, viewCssW, viewCssH);
    ctx.restore();
  }
}

function isDamageFloatingText(text) {
  const s = String(text || '').trim();
  return /^([⚔️💥🐺🦊⚙️🤝\s]*-\d+|-\d+\s*HP)/i.test(s);
}

function addFloatingText(x, y, text, color, opts = null) {
  const now = performance.now();
  const isDmg = Boolean(opts?.isDamage) || isDamageFloatingText(text);
  if (isDmg) {
    // Ограничиваем одновременные цифры урона до 7, чтобы не сливались при частых ударах
    const dmgIndices = [];
    for (let i = 0; i < state.floatingTexts.length; i++) {
      if (state.floatingTexts[i].isDamage) dmgIndices.push(i);
    }
    while (dmgIndices.length >= 7) {
      const oldestIdx = dmgIndices.shift();
      state.floatingTexts.splice(oldestIdx, 1);
      for (let k = 0; k < dmgIndices.length; k++) dmgIndices[k]--;
    }
    state.floatingTexts.push({
      x: x + (Math.random() - 0.5) * 28,
      y: y + (Math.random() - 0.5) * 6,
      text: String(text),
      color: color || '#fca5a5',
      isDamage: true,
      createdAt: now,
      durationMs: 500
    });
    return;
  }

  // Обычные уведомления тоже ограничиваем (до 8 шт.), чтобы не загромождали экран
  let nonDmgCount = state.floatingTexts.filter(f => !f.isDamage).length;
  while (nonDmgCount >= 8) {
    const idx = state.floatingTexts.findIndex(f => !f.isDamage);
    if (idx === -1) break;
    state.floatingTexts.splice(idx, 1);
    nonDmgCount--;
  }
  state.floatingTexts.push({
    x, y, text: String(text), color: color || '#fef3c7',
    isDamage: false, createdAt: now, durationMs: 2200
  });
}

function drawFloatingTexts(interiorScale = null) {
  const now = performance.now();
  for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
    const f = state.floatingTexts[i];
    const dur = f.durationMs || (f.isDamage ? 500 : 2200);
    const elapsed = Math.max(0, now - (f.createdAt || now));
    const progress = elapsed / dur;
    if (progress >= 1) {
      state.floatingTexts.splice(i, 1);
      continue;
    }

    const driftY = f.isDamage ? (progress * 34) : (progress * 42);
    const alpha = f.isDamage
      ? Math.max(0, 1 - Math.pow(progress, 1.35))
      : (progress > 0.72 ? Math.max(0, (1 - progress) / 0.28) : 1);

    const fx = interiorScale ? f.x * interiorScale.scaleX : f.x;
    const fy = (interiorScale ? f.y * interiorScale.scaleY : f.y) - driftY;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';

    if (f.isDamage) {
      // Полностью прозрачный фон (без чёрных квадратов!), чёткие цифры с тонкой тёмной обводкой
      ctx.font = '900 13.5px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.lineWidth = 3.2;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.88)';
      ctx.strokeText(f.text, Math.round(fx), Math.round(fy));
      ctx.fillStyle = f.color || '#fca5a5';
      ctx.fillText(f.text, Math.round(fx), Math.round(fy));
    } else {
      ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, sans-serif';
      const tw = ctx.measureText(f.text).width;
      const bx = Math.round(fx - tw / 2 - 7);
      const by = Math.round(fy - 13);
      ctx.fillStyle = 'rgba(15, 12, 10, 0.62)';
      ctx.beginPath();
      ctx.roundRect(bx, by, tw + 14, 19, 6);
      ctx.fill();
      ctx.fillStyle = f.color || '#fef3c7';
      ctx.fillText(f.text, Math.round(fx), Math.round(fy));
    }
    ctx.restore();
  }
}

// === КОНЕЦ ЧАСТИ 1 GAME.JS (ПРОДОЛЖЕНИЕ В СЛЕДУЮЩЕМ СООБЩЕНИИ) ===

// =========================================================================
// GAME.JS (ЧАСТЬ 2 ИЗ 2) — ИГРОВАЯ ЛОГИКА, A*-НАВИГАЦИЯ, РЮКЗАК, КРАФТ, ПОДСКАЗКИ
// =========================================================================

// =========================================================================
// 6. ИМЯ ГЕРОЯ, ПОДСКАЗКИ ДЛЯ НОВИЧКОВ И ГОРЯЧИЕ КЛАВИШИ ПК (п. 5, 13, 20)
// =========================================================================
function updatePlayerNameUI() {
  const el = document.getElementById('playerNameBadge');
  if (el) el.textContent = '👤 ' + getHeroDisplayName();
  const pid = (typeof SocialCoop !== 'undefined' && SocialCoop.friendsData?.myPublicId)
    || (typeof OnlineClient !== 'undefined' && OnlineClient.profile?.publicId) || '';
  const pidEl = document.getElementById('menuPublicIdText');
  if (pidEl && pid) pidEl.textContent = `${pid} · ${getHeroDisplayName()}`;
}

function openNameModal() {
  resetMovementInputs();
  SoundEngine.playMenuOpen();
  const inp = document.getElementById('heroNameInput');
  if (inp) {
    inp.value = (state.playerName && state.playerName !== 'Герой' && state.playerName !== 'Hero') ? state.playerName : '';
    setTimeout(() => inp.focus(), 50);
  }
  const m = document.getElementById('nameModal');
  if (m) m.classList.add('open');
}

function closeNameModal() {
  SoundEngine.playClick();
  const m = document.getElementById('nameModal');
  if (m) m.classList.remove('open');
}

function saveHeroName() {
  const inp = document.getElementById('heroNameInput');
  const val = (inp ? inp.value : '').trim().slice(0, 20);
  state.playerName = val || t('common.hero_default');
  updatePlayerNameUI();
  closeNameModal();
  addFloatingText(player.x, player.y - 46, t('msg.hero_name', { name: getHeroDisplayName() }), '#fde047');
  saveGameProgress(false);
}

// Интерактивные пошаговые подсказки («Дальше» / «Закрыть»)
function renderTutorialBox() {
  const box = document.getElementById('tutorialBox');
  if (!box) return;
  if (state.tutorialDismissed || state.tutorialStep >= TUTORIAL_STEPS.length) {
    box.style.display = 'none';
    return;
  }
  const idx = state.tutorialStep;
  document.getElementById('tutStep').textContent = t('tut.step', { cur: idx + 1, total: TUTORIAL_STEPS.length });
  document.getElementById('tutTitle').textContent = t(`tut.${idx}.title`);
  document.getElementById('tutText').textContent = t(`tut.${idx}.text`);
  const nextBtn = document.getElementById('tutNextBtn');
  if (nextBtn) nextBtn.textContent = idx + 1 >= TUTORIAL_STEPS.length ? t('tut.finish') : t('tut.next');
  box.style.display = 'block';
}

function nextTutorialStep() {
  SoundEngine.playClick();
  state.tutorialStep = (state.tutorialStep || 0) + 1;
  if (state.tutorialStep >= TUTORIAL_STEPS.length) {
    state.tutorialDismissed = true;
  }
  renderTutorialBox();
  saveGameProgress(false);
}

function closeAllTutorials() {
  SoundEngine.playClick();
  state.tutorialDismissed = true;
  renderTutorialBox();
  saveGameProgress(false);
}

function startTutorialFromBeginning() {
  SoundEngine.playMenuOpen();
  state.tutorialStep = 0;
  state.tutorialDismissed = false;
  renderTutorialBox();
}

// Полупрозрачная подсказка клавиш для ПК и настройка кнопок в Меню
function renderPcHotkeyHint() {
  const box = document.getElementById('pcHotkeyHint');
  if (!box || IS_MOBILE_DEVICE) return;
  const kb = state.keybinds || DEFAULT_KEYBINDS;
  box.innerHTML =
    `<span><b>${formatKeyCode(kb.inventory)}</b> ${t('hotkey.inv')}</span>` +
    `<span><b>${formatKeyCode(kb.craft)}</b> ${t('hotkey.craft')}</span>` +
    `<span><b>${formatKeyCode(kb.build)}</b> ${t('hotkey.build')}</span>` +
    `<span><b>${formatKeyCode(kb.backpack)}</b> ${t('hotkey.backpack')}</span>` +
    `<span><b>${formatKeyCode(kb.war)}</b> ${t('hotkey.war')}</span>` +
    `<span><b>${formatKeyCode(kb.pets)}</b> ${t('hotkey.pets')}</span>` +
    `<span><b>1–7</b> ${t('hotkey.slots')}</span>`;
}

function renderKeybindsMenu() {
  const box = document.getElementById('keybindsList');
  if (!box) return;
  const kb = state.keybinds || DEFAULT_KEYBINDS;
  box.innerHTML = Object.keys(KEYBIND_LABELS).map(action => {
    const waiting = state.listeningKeybind === action;
    return `
      <div class="keybind-row">
        <span>${t(`kb.${action}`)}</span>
        <button class="keybind-btn" onclick="startListeningKeybind('${action}')">
          ${waiting ? t('kb.press_key') : formatKeyCode(kb[action])}
        </button>
      </div>
    `;
  }).join('');
}

function startListeningKeybind(action) {
  state.listeningKeybind = action;
  renderKeybindsMenu();
}

// =========================================================================
// 7. ГОЛОД, БАШНИ, ЛУК, СКАКУНЫ, ЛОДКА, РЫБАЛКА И ГЛАВНОЕ ДЕЙСТВИЕ
// =========================================================================
function getHungerFactor() {
  if (state.food >= 50) return 1.0;
  return Math.max(0.55, 0.55 + (state.food / 50) * 0.45);
}

function spendHunger(amount) {
  const skillRed = 1 - getSkillLevel('g_hunger') * 0.20;
  const mountMult = (state.isMounted && state.activeMount && MOUNTS_CATALOG[state.activeMount])
    ? MOUNTS_CATALOG[state.activeMount].hungerMult : 1.0;
  const diffMult = getDifficultySpec().hungerMult || 1.0;
  state.food = Math.max(0, state.food - amount * skillRed * mountMult * diffMult);
}

function toggleClimbTower(towerObj = null) {
  if (state.onTowerUid) {
    const b = scenes.world.buildings.find(x => x.uid === state.onTowerUid);
    state.onTowerUid = null;
    if (b) {
      player.x = (b.tx + b.w / 2) * TILE_W;
      player.y = (b.ty + b.h + 0.65) * TILE_H;
    }
    const btn = document.getElementById('btnExitTower');
    if (btn) btn.style.display = 'none';
    addFloatingText(player.x, player.y - 36, t('msg.tower_down'), '#cbd5e1');
    return;
  }
  if (!towerObj) return;
  if (state.isMounted) state.isMounted = false;
  if (state.isOnBoat) state.isOnBoat = false;
  state.onTowerUid = towerObj.uid;
  player.x = (towerObj.tx + towerObj.w / 2) * TILE_W;
  player.y = (towerObj.ty + towerObj.h * 0.6) * TILE_H;
  const btn = document.getElementById('btnExitTower');
  if (btn) btn.style.display = 'inline-flex';
  addFloatingText(player.x, player.y - 74, t('msg.tower_up'), '#fde047');
}

function toggleMountRide() {
  if (state.scene !== 'world') {
    addFloatingText(player.x, player.y - 40, t('msg.mount_surface_only'), '#f87171');
    return;
  }
  if (state.isOnBoat) {
    addFloatingText(player.x, player.y - 40, t('msg.mount_leave_boat'), '#fbbf24');
    return;
  }
  if (!state.activeMount || !state.ownedMounts?.[state.activeMount]) {
    togglePanel('pets');
    return;
  }
  if (state.onTowerUid) toggleClimbTower();
  state.isMounted = !state.isMounted;
  SoundEngine.playJump();
  addFloatingText(player.x, player.y - 46, state.isMounted ? t('msg.mounted', { name: t(`mount.${state.activeMount}.name`) }) : t('msg.dismounted'), '#c4b5fd');
  updateHUD();
}

function findNearestTileOfType(cur, cx, cy, targetTypes, maxRad = 3) {
  for (let r = 1; r <= maxRad; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (cur.ground[ny] && targetTypes.includes(cur.ground[ny][nx])) {
          return { tx: nx, ty: ny };
        }
      }
    }
  }
  return null;
}

function toggleBoatRide() {
  if (state.scene !== 'world' || !state.hasBoat) return;
  const cur = scenes.world;
  const ptx = Math.floor(player.x / TILE_W), pty = Math.floor(player.y / TILE_H);

  if (state.isOnBoat) {
    const land = findNearestTileOfType(cur, ptx, pty, [0, 1, 3, 4, 5, 6, 11], 3);
    if (!land) {
      addFloatingText(player.x, player.y - 42, t('msg.boat_near_shore'), '#fbbf24');
      return;
    }
    state.isOnBoat = false;
    player.x = (land.tx + 0.5) * TILE_W;
    player.y = (land.ty + 0.5) * TILE_H;
    SoundEngine.playJump();
    addFloatingText(player.x, player.y - 40, t('msg.boat_ashore'), '#7dd3fc');
  } else {
    const water = findNearestTileOfType(cur, ptx, pty, [2, 14], 3);
    if (!water) {
      addFloatingText(player.x, player.y - 42, t('msg.boat_near_water'), '#fbbf24');
      return;
    }
    if (state.onTowerUid) toggleClimbTower();
    state.isMounted = false;
    state.isOnBoat = true;
    player.x = (water.tx + 0.5) * TILE_W;
    player.y = (water.ty + 0.5) * TILE_H;
    SoundEngine.playJump();
    addFloatingText(player.x, player.y - 42, t('msg.boat_launched'), '#38bdf8');
  }
  updateHUD();
}

function shootPlayerArrow(targetX = null, targetY = null, preferFireArrows = false) {
  if (state.hasBow <= 0 && !state.upgrades?.composite_bow) {
    addFloatingText(player.x, player.y - 40, t('msg.need_bow'), '#f87171');
    return;
  }
  if (state.isMounted && state.activeMount && !MOUNTS_CATALOG[state.activeMount]?.canShootMounted) {
    addFloatingText(player.x, player.y - 42, t('msg.mount_no_bow'), '#fbbf24');
    return;
  }
  const nowShot = Date.now();
  if (nowShot - (state.lastBowShotAt || 0) < 1500) {
    return;
  }
  const useFire = Boolean((preferFireArrows && (state.ammo_fire_arrows || 0) > 0) || ((state.arrows || 0) <= 0 && (state.ammo_fire_arrows || 0) > 0));
  if (!useFire && (state.arrows || 0) <= 0) {
    addFloatingText(player.x, player.y - 40, t('msg.no_arrows'), '#f87171');
    return;
  }

  state.lastBowShotAt = nowShot;
  const hasComposite = Boolean(state.upgrades?.composite_bow);
  let aimX = targetX, aimY = targetY;
  const bowSkill = getSkillLevel('w_bow');
  if (aimX === null || aimY === null) {
    const range = ((state.onTowerUid ? 520 : 370) + bowSkill * 45) * (hasComposite ? 1.35 : 1.0);
    let best = null, bestD = range;
    const pool = isMineScene()
      ? (state.mineMonsters[state.scene] || [])
      : [
          ...(state.activeRaidEnemies || []),
          ...state.tribeUnits,
          ...state.animals.filter(a => !a.tamed)
        ];
    pool.forEach(en => {
      const d = Math.hypot(en.x - player.x, en.y - player.y);
      if (d < bestD) { bestD = d; best = en; }
    });
    if (best) { aimX = best.x; aimY = best.y; }
    else { aimX = player.x + (player.facingLeft ? -240 : 240); aimY = player.y; }
  }

  if (useFire) state.ammo_fire_arrows--;
  else state.arrows--;
  spendHunger(0.28);
  SoundEngine.playBowShot();

  const startY = state.onTowerUid ? player.y - 54 : player.y - 18;
  const ang = Math.atan2(aimY - startY, aimX - player.x);
  const isCrit = Math.random() < getSkillLevel('w_crit') * 0.15;
  let dmg = Math.max(5, Math.round((10 + state.swordTier * 2.5) * (1 + bowSkill * 0.20) * (hasComposite ? 1.45 : 1.0) * (useFire ? 1.50 : 1.0) * getHungerFactor()));
  if (isCrit) dmg *= 2;
  const spdMult = hasComposite ? 1.18 : 1.0;

  state.projectiles.push({
    x: player.x, y: startY,
    vx: Math.cos(ang) * 10.2 * spdMult, vy: Math.sin(ang) * 10.2 * spdMult,
    life: Math.round(((state.onTowerUid ? 68 : 50) + bowSkill * 8) * (hasComposite ? 1.35 : 1.0)),
    fromPlayer: true, isCrit, isFire: useFire, dmg
  });
  updateHUD();
}

// Рыбалка и Карты Сокровищ
let fishingInterval = null, fishPos = 10, fishDir = 1;

function startFishingMiniGame() {
  if (state.hasFishingRod <= 0) {
    addFloatingText(player.x, player.y - 42, t('msg.need_rod'), '#f87171');
    return;
  }
  const cur = scenes.world;
  const ptx = Math.floor(player.x / TILE_W), pty = Math.floor(player.y / TILE_H);
  const nearWater = state.isOnBoat || Boolean(findNearestTileOfType(cur, ptx, pty, [2, 14], 3));
  if (state.scene !== 'world' || !nearWater) {
    addFloatingText(player.x, player.y - 42, t('msg.fish_near_water'), '#38bdf8');
    return;
  }
  togglePanel('fishing');
  fishPos = 5; fishDir = 1;
  if (fishingInterval) clearInterval(fishingInterval);
  fishingInterval = setInterval(() => {
    fishPos += fishDir * 2.4;
    if (fishPos >= 94) { fishPos = 94; fishDir = -1; }
    if (fishPos <= 2) { fishPos = 2; fishDir = 1; }
    const curEl = document.getElementById('fishCursor');
    if (curEl) curEl.style.left = `${fishPos}%`;
  }, 16);
}

function stopFishingMiniGame() {
  if (fishingInterval) { clearInterval(fishingInterval); fishingInterval = null; }
  if (state.activePanel === 'fishing') togglePanel(null);
}

function catchFishAttempt() {
  const hit = fishPos >= 37 && fishPos <= 62;
  stopFishingMiniGame();
  spendHunger(0.35);
  if (hit) {
    SoundEngine.playJump();
    state.rawFish = (state.rawFish || 0) + 1;
    state.xp += 18;
    syncPlayerLevel();
    if (Math.random() < 0.34) {
      state.treasureMaps = (state.treasureMaps || 0) + 1;
      addFloatingText(player.x, player.y - 48, t('msg.fish_map'), '#fde047');
    } else {
      addFloatingText(player.x, player.y - 46, t('msg.fish_ok'), '#4ade80');
    }
    updateHUD();
  } else {
    addFloatingText(player.x, player.y - 42, t('msg.fish_fail'), '#f87171');
  }
}

function openTreasureMapItem() {
  if ((state.treasureMaps || 0) <= 0) return;
  const w = scenes.world;
  let found = null;
  for (let i = 0; i < 200; i++) {
    const tx = 32 + Math.floor(Math.random() * (w.w - 64));
    const ty = 14 + Math.floor(Math.random() * (w.h - 42));
    const g = w.ground[ty] && w.ground[ty][tx];
    if (g === 0 || g === 4 || g === 5 || g === 6) {
      if (tx >= 182 && tx <= 238 && ty >= 124 && ty <= 176) continue;
      found = { uid: 'tr_' + Date.now(), tx, ty, biome: getBiomeAtTile(tx, ty) };
      break;
    }
  }
  if (!found) return;
  state.treasureMaps--;
  if (!state.activeTreasures) state.activeTreasures = [];
  state.activeTreasures.push(found);
  revealFogAtTile(found.tx, found.ty, 6);
  markMinimapDirty();
  SoundEngine.playJump();
  closeChestModal();
  addFloatingText(player.x, player.y - 50, t('msg.map_marked', { biome: getBiomeAtTile(found.tx, found.ty) }), '#fde047');
  updateHUD();
}

function grantRelicIfNew(relicKey) {
  if (!relicKey || state.relics[relicKey]) return;
  state.relics[relicKey] = true;
  state.xp += 180;
  syncPlayerLevel();
  SoundEngine.playJump();
  addFloatingText(player.x, player.y - 56, t('msg.relic_got', { name: t(`relic.${relicKey}.name`) }), '#38bdf8');
  updateHUD();
}

function performPrimaryAction(clickTx = null, clickTy = null, clickWx = null, clickWy = null) {
  SoundEngine.init();
  player.swingTimer = 10;
  const cur = curSceneData();
  const tx = clickTx !== null ? clickTx : Math.floor(player.x / TILE_W);
  const ty = clickTy !== null ? clickTy : Math.floor(player.y / TILE_H);
  const activeObj = getActiveHotbarTool();
  const slot = activeObj.id;

  if (state.onTowerUid) {
    if (slot === 'bow') shootPlayerArrow(clickWx, clickWy);
    else toggleClimbTower();
    return;
  }

  // Пункт 9: прямой клик по своему питомцу в мире оставляет его в городе или зовёт обратно!
  if (clickWx !== null && clickWy !== null && state.scene === 'world') {
    for (const pk of ['wolf_pet', 'fox_pet', 'firefly_pet']) {
      if (!state.starsPurchases?.[pk]) continue;
      const ps = state.petStates?.[pk];
      if (!ps) continue;
      if (Math.hypot(clickWx - ps.x, clickWy - ps.y) < 34) {
        togglePetMode(pk, true);
        return;
      }
    }
  }

  if (slot === 'bow') { shootPlayerArrow(clickWx, clickWy, false); return; }
  if (slot === 'ammo_fire_arrows') { shootPlayerArrow(clickWx, clickWy, true); return; }
  if (slot === 'fishing_rod') { startFishingMiniGame(); return; }
  if (slot === 'boat_item' || slot === 'hasBoat') { toggleBoatRide(); return; }
  if (['food_hearty_stew', 'food_berry_pie', 'item_repair_kit', 'potion_energy_brew', 'potion_healing_elixir', 'potion_frost_shield', 'potion_stone_skin'].includes(slot)) {
    if (typeof usePotionOrConsumable === 'function') usePotionOrConsumable(slot);
    return;
  }

  // Если в руке Карта Сокровищ — сразу открываем её!
  if (slot === 'treasureMaps' && state.treasureMaps > 0) {
    openTreasureMapItem();
    return;
  }

  // 1) Выход из интерьера (внизу по центру — прямо к двери того здания, в которое вошли!)
  if (state.scene === 'interior') {
    const tappedExit = clickWx !== null && clickWy !== null && Math.hypot(clickWx - 8 * TILE_W, clickWy - 10.6 * TILE_H) < (IS_MOBILE_DEVICE ? 84 : 70);
    if (tappedExit || Math.hypot(player.x - 8 * TILE_W, player.y - 10.6 * TILE_H) < 95) {
      exitInteriorToWorld();
      return;
    }
  }

  // 2) Бродячий Торговец на воде
  if (state.scene === 'world' && isWanderingMerchantActive()) {
    const mPos = getWanderingMerchantPos();
    if (Math.hypot(player.x - mPos.npcX, player.y - mPos.npcY) < 135) {
      openWanderingMerchantModal();
      return;
    }
  }

  // 2Б) Взаимодействие со ВСЕМИ зданиями и слотами — СТРОГО по прямому клику/тапу по самому зданию!
  // Расширенная область касания с учётом крыши 2.5D-спрайта и пальца на смартфоне.
  const isDirectTileTap = clickTx !== null && clickTy !== null;
  const isTapInsideBuilding = (b) => {
    if (!isDirectTileTap || !b) return false;
    if (clickWx !== null && clickWy !== null) {
      const pad = IS_MOBILE_DEVICE ? 24 : 12;
      const roofPad = (b.h || 1) >= 2 ? (IS_MOBILE_DEVICE ? 46 : 34) : (IS_MOBILE_DEVICE ? 24 : 14);
      const left = b.tx * TILE_W - pad;
      const right = (b.tx + (b.w || 1)) * TILE_W + pad;
      const top = b.ty * TILE_H - roofPad;
      const bottom = (b.ty + (b.h || 1)) * TILE_H + pad;
      return clickWx >= left && clickWx <= right && clickWy >= top && clickWy <= bottom;
    }
    return tx >= b.tx && tx < b.tx + (b.w || 1) && ty >= b.ty && ty < b.ty + (b.h || 1);
  };
  const APPROACH_RADIUS = 115;
  const startAutoWalk = (targetX, targetY, onArrive) => {
    state.autoWalkTarget = { x: targetX, y: targetY, onArrive, startedAt: Date.now() };
    addFloatingText(player.x, player.y - 46, t('msg.approach_closer'), '#fde047');
  };

  if (state.scene === 'world' && !state.isOnBoat && isDirectTileTap) {
    const clickedBaseBld = cur.buildings.find(b => {
      const cat = BUILDINGS_CATALOG[b.type];
      if (!cat || !cat.survivalBase) return false;
      return isTapInsideBuilding(b);
    });
    if (clickedBaseBld) {
      const doorX = (clickedBaseBld.tx + clickedBaseBld.w / 2) * TILE_W;
      const doorY = (clickedBaseBld.ty + clickedBaseBld.h + 0.45) * TILE_H;
      const distToDoor = Math.hypot(player.x - doorX, player.y - doorY);
      const distToCenter = Math.hypot(player.x - (clickedBaseBld.tx + clickedBaseBld.w / 2) * TILE_W, player.y - (clickedBaseBld.ty + clickedBaseBld.h / 2) * TILE_H);
      const triggerBld = () => {
        if (typeof SocialCoop !== 'undefined' && SocialCoop.isGuest && isBuildingUnderConstruction(clickedBaseBld)) {
          SocialCoop.helpHostBuilding(clickedBaseBld.uid);
          return;
        }
        const bMaxHp = clickedBaseBld.maxHp || getBuildingMaxHp(clickedBaseBld);
        if (clickedBaseBld.isDamaged || (typeof clickedBaseBld.hp === 'number' && clickedBaseBld.hp < bMaxHp && clickedBaseBld.type !== 'central_furnace')) {
          openBaseBuildingModal(clickedBaseBld.uid);
          return;
        }
        if (clickedBaseBld.type === 'clan_hall' && !clickedBaseBld.isConstructing) {
          openClanHub('clan');
          return;
        }
        if (clickedBaseBld.type === 'tech_archive' && !clickedBaseBld.isConstructing) {
          togglePanel('tech');
          return;
        }
        if (!clickedBaseBld.isConstructing && INTERIOR_BG_MAP[clickedBaseBld.type] && canEnterBuildingInterior(clickedBaseBld)) {
          enterHomeBuildingInterior(clickedBaseBld.uid);
          return;
        }
        openBaseBuildingModal(clickedBaseBld.uid);
      };
      if (Math.min(distToDoor, distToCenter) > APPROACH_RADIUS) {
        startAutoWalk(doorX, doorY, triggerBld);
        return;
      }
      triggerBld();
      return;
    }

    const clickedSlot = (state.baseSlots || []).find(sl => {
      if (sl.buildingUid) return false;
      return isTapInsideBuilding(sl);
    });
    if (clickedSlot) {
      const sx = (clickedSlot.tx + clickedSlot.w / 2) * TILE_W;
      const sy = (clickedSlot.ty + clickedSlot.h + 0.35) * TILE_H;
      if (Math.hypot(player.x - sx, player.y - sy) > APPROACH_RADIUS + 20) {
        startAutoWalk(sx, sy, () => openBaseSlotModal(clickedSlot.id));
        return;
      }
      openBaseSlotModal(clickedSlot.id);
      return;
    }
  }

  // 3) Конюшня -> меню скакунов и питомцев (СТРОГО по прямому клику/тапу)
  const stableObj = isDirectTileTap ? cur.buildings.find(b => b.type === 'stable' && isTapInsideBuilding(b)) : null;
  if (stableObj) {
    const sx = (stableObj.tx + stableObj.w / 2) * TILE_W, sy = (stableObj.ty + stableObj.h + 0.4) * TILE_H;
    if (Math.hypot(player.x - sx, player.y - sy) > APPROACH_RADIUS + 15) {
      startAutoWalk(sx, sy, () => togglePanel('pets'));
      return;
    }
    togglePanel('pets'); return;
  }

  // 4) Древний Алтарь (СТРОГО по прямому клику/тапу)
  const altar = isDirectTileTap ? cur.buildings.find(b => b.type === 'ancient_altar' && isTapInsideBuilding(b)) : null;
  if (altar) {
    const ax = (altar.tx + 1.5) * TILE_W, ay = (altar.ty + 3.2) * TILE_H;
    if (Math.hypot(player.x - ax, player.y - ay) > APPROACH_RADIUS + 15) {
      startAutoWalk(ax, ay, () => togglePanel('altar'));
      return;
    }
    togglePanel('altar'); return;
  }

  // 5) Шахтный лифт / Дом Найма / Кровать — СТРОГО по прямому клику/тапу!
  if (isMineScene() && isDirectTileTap) {
    const elev = cur.buildings.find(b => b.type === 'elevator_pad' && isTapInsideBuilding(b));
    if (elev) {
      const ex = (elev.tx + 1) * TILE_W, ey = (elev.ty + 1) * TILE_H;
      if (Math.hypot(player.x - ex, player.y - ey) > APPROACH_RADIUS) {
        startAutoWalk(ex, ey, () => openElevatorModal());
        return;
      }
      openElevatorModal();
      return;
    }
  }

  // Биржа Рабочих открывается ТОЛЬКО после постройки «Дома найма» и по прямому клику!
  const hiringBld = isDirectTileTap ? cur.buildings.find(b => b.type === 'hiring_house' && isTapInsideBuilding(b)) : null;
  if (hiringBld) {
    const hx = (hiringBld.tx + hiringBld.w / 2) * TILE_W, hy = (hiringBld.ty + hiringBld.h + 0.4) * TILE_H;
    if (Math.hypot(player.x - hx, player.y - hy) > APPROACH_RADIUS) {
      startAutoWalk(hx, hy, () => togglePanel('workers'));
      return;
    }
    togglePanel('workers');
    return;
  }
  const oldBoard = isDirectTileTap ? cur.buildings.find(b => b.type === 'bulletin_board' && isTapInsideBuilding(b)) : null;
  if (oldBoard) {
    const hasHiringHouse = scenes.world.buildings.some(x => x.type === 'hiring_house' && !x.isConstructing);
    if (!hasHiringHouse) {
      addFloatingText(player.x, player.y - 46, t('msg.need_hiring_house'), '#fbbf24');
      return;
    }
    togglePanel('workers');
    return;
  }

  const bed = isDirectTileTap ? cur.buildings.find(b => b.type === 'bed_furniture' && isTapInsideBuilding(b)) : null;
  if (bed) {
    state.hp = getPlayerMaxHp(); state.food = 100;
    addFloatingText(player.x, player.y - 44, t('msg.rested'), '#4ade80');
    updateHUD(); return;
  }

  // 5Б) Станции Алхимической лаборатории (Котёл / Алхимический стол — открывают окно зельеварения!)
  const alchemySt = isDirectTileTap && state.scene === 'interior'
    ? cur.buildings.find(b => b.type === 'alchemy_station' && isTapInsideBuilding(b))
    : null;
  if (alchemySt) {
    const sx = (alchemySt.tx + alchemySt.w / 2) * TILE_W;
    const sy = (alchemySt.ty + alchemySt.h + 0.3) * TILE_H;
    if (Math.hypot(player.x - sx, player.y - sy) > 175) {
      startAutoWalk(sx, sy, () => openAlchemyPanel());
      return;
    }
    openAlchemyPanel();
    return;
  }

  // 6) Сундуки, Редкие сундуки, Склад добычи — СТРОГО по прямому клику по самому сундуку!
  const storageObj = isDirectTileTap ? cur.buildings.find(b => {
    if (b.type !== 'chest_box' && b.type !== 'rare_chest' && b.type !== 'loot_storage') return false;
    const cxB = (b.tx + (b.w || 1) / 2) * TILE_W, cyB = (b.ty + (b.h || 1) / 2) * TILE_H;
    const maxDist = state.scene === 'interior' ? 190 : 135;
    return isTapInsideBuilding(b) && Math.hypot(player.x - cxB, player.y - cyB) < maxDist;
  }) : null;
  if (storageObj) {
    if (storageObj.uid === 'rare_chest_mine_3') grantRelicIfNew('relic_mine');
    if (storageObj.relicGrant) grantRelicIfNew(storageObj.relicGrant);
    const bagId = storageObj.type === 'loot_storage' ? 'b_loot_storage' : storageObj.uid;
    openChestModal(bagId, storageObj);
    return;
  }

  // 7) Сторожевая Башня (СТРОГО по прямому клику/тапу)
  if (state.scene === 'world' && !state.isOnBoat && isDirectTileTap) {
    const tower = cur.buildings.find(b => b.type === 'tower' && isTapInsideBuilding(b));
    if (tower && slot === 'bow') { toggleClimbTower(tower); return; }
  }

  // 8) Вход во ВСЕ здания (вкл. Дом Героя, Шахту и 6 зданий в биомах!) + Починка любого повреждённого здания
  if (state.scene === 'world' && !state.isOnBoat && isDirectTileTap) {
    const clickedEnterBld = cur.buildings.find(b => isTapInsideBuilding(b));
    if (clickedEnterBld) {
      const cat = BUILDINGS_CATALOG[clickedEnterBld.type];
      if (cat && !cat.survivalBase) {
        const doorX = (clickedEnterBld.tx + clickedEnterBld.w / 2) * TILE_W;
        const doorY = (clickedEnterBld.ty + clickedEnterBld.h + 0.4) * TILE_H;
        const distDoor = Math.hypot(player.x - doorX, player.y - doorY);
        const distCenter = Math.hypot(player.x - (clickedEnterBld.tx + clickedEnterBld.w / 2) * TILE_W, player.y - (clickedEnterBld.ty + clickedEnterBld.h / 2) * TILE_H);
        const enterFn = () => {
          const bMaxHp = clickedEnterBld.maxHp || getBuildingMaxHp(clickedEnterBld);
          if (clickedEnterBld.isDamaged || (typeof clickedEnterBld.hp === 'number' && clickedEnterBld.hp < bMaxHp)) {
            openBaseBuildingModal(clickedEnterBld.uid);
            return;
          }
          if (clickedEnterBld.type === 'mine_entrance') {
            state.returnPos = { x: player.x, y: player.y + 24 };
            state.isMounted = false;
            goToMineLevel('mine1');
            return;
          }
          if (cat.hasInterior || INTERIOR_BG_MAP[clickedEnterBld.type]) {
            if (!canEnterBuildingInterior(clickedEnterBld)) {
              addFloatingText(player.x, player.y - 44, t('msg.interior_town_only'), '#fbbf24');
              return;
            }
            enterHomeBuildingInterior(clickedEnterBld.uid);
          }
        };
        const isDamagedNonBase = Boolean(clickedEnterBld.isDamaged || (typeof clickedEnterBld.hp === 'number' && clickedEnterBld.hp < (clickedEnterBld.maxHp || getBuildingMaxHp(clickedEnterBld))));
        if (isDamagedNonBase || clickedEnterBld.type === 'mine_entrance' || cat.hasInterior || INTERIOR_BG_MAP[clickedEnterBld.type]) {
          if (Math.min(distDoor, distCenter) > APPROACH_RADIUS) {
            startAutoWalk(doorX, doorY, enterFn);
            return;
          }
          enterFn();
          return;
        }
      }
    }
  }

  // 9) Разговор с NPC — СТРОГО по прямому клику/тапу по самому жителю (кнопка удара/действия НЕ открывает диалоги!)
  if (clickWx !== null && clickWy !== null) {
    const npcTapRadius = IS_MOBILE_DEVICE ? 54 : 42;
    const npcNearRadius = state.scene === 'interior' ? 195 : 135;
    for (const npc of cur.npcs) {
      const tappedNpc = Math.hypot(clickWx - npc.x, clickWy - (npc.y - 16)) < npcTapRadius;
      const nearNpc = Math.hypot(player.x - npc.x, player.y - npc.y) < npcNearRadius;
      if (tappedNpc && nearNpc) {
        if (npc.id === 'marcus') openShopModal();
        else if (npc.id === 'doctor') openHospitalModal();
        else if (npc.id === 'brutus') togglePanel('craft');
        else if (npc.id === 'commander' || npc.id === 'mechanic') openArmyPanelTab('army');
        else openGenericNpcModal(npc);
        return;
      }
    }
  }

  // 9B) Взаимодействие со случайным мировым событием (Повозка / Метеорит / Бродячий торговец)
  if (state.scene === 'world' && typeof LivingWorld !== 'undefined' && LivingWorld.interactActiveEvent()) {
    return;
  }

  // 10) Раскопка Клада Лопатой
  if (state.scene === 'world' && slot === 'shovel' && state.activeTreasures?.length > 0) {
    const tIdx = state.activeTreasures.findIndex(tr => Math.hypot(player.x - (tr.tx + 0.5) * TILE_W, player.y - (tr.ty + 0.5) * TILE_H) < 92);
    if (tIdx !== -1) {
      state.activeTreasures.splice(tIdx, 1);
      const goldFound = 140 + Math.floor(Math.random() * 110);
      state.gold += goldFound; state.mithril += 3; state.diamond += 3; state.arrows += 20; state.xp += 60;
      syncPlayerLevel();
      SoundEngine.playJump();
      addFloatingText(player.x, player.y - 52, t('msg.treasure_dug', { gold: goldFound }), '#fde047');
      updateHUD(); return;
    }
  }

  // 11) Приручение Дикой Лошади, Верблюда или Скота (можно держать Морковь/Пшеницу прямо в руке — п. 6!)
  if (state.scene === 'world' && slot !== 'sword') {
    for (let i = state.animals.length - 1; i >= 0; i--) {
      const an = state.animals[i];
      if (Math.hypot(player.x - an.x, player.y - an.y) > 98) continue;

      if (an.kind === 'wild_horse') {
        if (!hasBuiltStable()) {
          addFloatingText(an.x, an.y - 44, t('msg.need_stable_horse'), '#fbbf24');
          return;
        }
        if ((slot === 'carrot' && state.carrot >= 2) || (slot === 'wheat' && state.wheat >= 3) || state.carrot >= 2 || state.wheat >= 3) {
          if (slot === 'wheat' && state.wheat >= 3) state.wheat -= 3;
          else if (state.carrot >= 2) state.carrot -= 2;
          else state.wheat -= 3;
          state.animals.splice(i, 1);
          state.ownedMounts.horse_fast = true;
          if (!state.activeMount) state.activeMount = 'horse_fast';
          state.xp += 60; syncPlayerLevel();
          SoundEngine.playJump();
          addFloatingText(player.x, player.y - 50, t('msg.horse_tamed'), '#4ade80');
          updateHUD(); return;
        } else {
          addFloatingText(an.x, an.y - 44, t('msg.horse_need_food'), '#fde68a');
          return;
        }
      }

      if (an.rideableCamel && !state.ownedMounts.camel) {
        if (!hasBuiltStable()) {
          addFloatingText(an.x, an.y - 44, t('msg.need_stable_camel'), '#fbbf24');
          return;
        }
        if (state.wheat >= 3) {
          state.wheat -= 3;
          state.animals.splice(i, 1);
          state.ownedMounts.camel = true;
          if (!state.activeMount) state.activeMount = 'camel';
          SoundEngine.playJump();
          addFloatingText(player.x, player.y - 50, t('msg.camel_tamed'), '#4ade80');
          updateHUD(); return;
        }
      }

      if (an.farmable && !an.tamed) {
        const trough = scenes.world.buildings.find(b => b.type === 'feeding_trough');
        if (!trough) {
          addFloatingText(an.x, an.y - 42, t('msg.need_trough'), '#fde68a');
          return;
        }
        if (state.wheat >= 1 || state.carrot >= 1) {
          if (state.wheat >= 1) state.wheat -= 1; else state.carrot -= 1;
          an.tamed = true;
          an.penX = (trough.tx + 1) * TILE_W;
          an.penY = (trough.ty + 1.5) * TILE_H;
          SoundEngine.playJump();
          addFloatingText(an.x, an.y - 46, an.kind === 'cow' ? t('msg.cow_tamed') : t('msg.pig_tamed'), '#4ade80');
          updateHUD(); return;
        }
      }
    }
  }

  // 12) Съедобный предмет или Аптечка в активном слоте
  if (slot === 'medkit') {
    if (state.medkits > 0 && state.hp < getPlayerMaxHp()) {
      state.medkits--;
      state.hp = Math.min(getPlayerMaxHp(), state.hp + 75);
      SoundEngine.playJump();
      addFloatingText(player.x, player.y - 44, t('msg.medkit_used'), '#4ade80');
      updateHUD();
    }
    return;
  }

  if (activeObj.edible && (state[slot] || 0) > 0) {
    eatFoodItem(slot);
    return;
  }

  // 13) Факел (установка на землю и на поверхности, и внутри ЛЮБОГО этажа Шахты!)
  if (slot === 'torch') {
    if (state.scene === 'interior') return;
    if (state.torches <= 0) { addFloatingText(player.x, player.y - 40, t('msg.need_torches'), '#f87171'); return; }
    if (!state.placedTorches || typeof state.placedTorches !== 'object') state.placedTorches = {};
    if (!Array.isArray(state.placedTorches[state.scene])) state.placedTorches[state.scene] = [];
    const tList = state.placedTorches[state.scene];
    const ptx = Math.floor(player.x / TILE_W), pty = Math.floor(player.y / TILE_H);
    const useClickPos = isDirectTileTap && Math.hypot((tx + 0.5) * TILE_W - player.x, (ty + 0.5) * TILE_H - player.y) < 150;
    const placeTx = useClickPos ? tx : ptx;
    const placeTy = useClickPos ? ty : pty;
    const gAt = cur.ground[placeTy]?.[placeTx];
    if (gAt === undefined || gAt === 2 || gAt === 12 || gAt === 14 || gAt === 15 || (isMineScene() && gAt === 11)) {
      return;
    }
    if (!tList.some(t => t.tx === placeTx && t.ty === placeTy)) {
      state.torches--;
      tList.push({ tx: placeTx, ty: placeTy });
      SoundEngine.playBuild();
      addFloatingText((placeTx + 0.5) * TILE_W, placeTy * TILE_H - 18, t('msg.torch_placed'), '#fbbf24');
      updateHUD();
      saveGameProgress(false);
    }
    return;
  }

  if (slot === 'place_fence' || slot === 'place_chest') {
    const isChest = slot === 'place_chest';
    const countKey = isChest ? 'chestItems' : 'fenceItems';
    if (state[countKey] <= 0) { addFloatingText(player.x, player.y - 38, t('msg.craft_needed'), '#f87171'); return; }
    const check = canPlaceBuildingStrict(tx, ty, 1, 1);
    if (!check.ok) { addFloatingText(player.x, player.y - 38, check.reason, '#f87171'); return; }
    state[countKey]--;
    const newUid = (isChest ? 'chest_user_' : 'fn_') + Date.now();
    if (isChest) state.chestStorage[newUid] = {};
    cur.buildings.push({
      uid: newUid, type: isChest ? 'chest_box' : 'fence',
      dir: isChest ? undefined : state.fenceDir,
      tx, ty, w: 1, h: 1, label: isChest ? t('bld.chest_user') : ''
    });
    SoundEngine.playBuild(); updateHUD(); return;
  }

  const hungerMult = getHungerFactor();
  const isMeleeWeapon = (slot === 'sword' || slot === 'axe');
  const meleeTier = slot === 'axe' ? Math.max(1, (state.axeTier || 1) * 0.85) : (state.swordTier || 1);

  // 14) Ближний бой в Шахте (Меч ИЛИ Топор!)
  if (isMineScene()) {
    const monsters = state.mineMonsters[state.scene] || [];
    for (let i = monsters.length - 1; i >= 0; i--) {
      const m = monsters[i];
      if (Math.hypot(player.x - m.x, player.y - m.y) < 90) {
        if (!isMeleeWeapon) { addFloatingText(m.x, m.y - 34, t('msg.need_weapon'), '#fbbf24'); return; }
        spendHunger(0.35);
        if (typeof SoundManager !== 'undefined') SoundManager.playSfx('sword', 90, 0.85, 340, 'combat');
        SoundEngine.playHitAnimal();
        const isCrit = Math.random() < getSkillLevel('w_crit') * 0.15;
        let dmg = Math.max(3, Math.round(5.5 * meleeTier * hungerMult));
        if (isCrit) dmg *= 2;
        m.hp -= dmg;
        if (m.kind === 'mine_boss_marauder' || m.isBoss) {
          const bMsg = t('v18.boss_hit_msg', { dmg: Math.round(dmg) });
          addFloatingText(m.x, m.y - 46, bMsg, '#fde047');
          if (typeof showGameToast === 'function') showGameToast(bMsg, 'gold', '💥');
        }
        if (m.hp <= 0) {
          monsters.splice(i, 1);
          if (m.kind === 'mine_boss_marauder') {
            state.depth_relics = (state.depth_relics || 0) + 1;
            state.ruby += 3; state.mithril += 3; state.gold += 110; state.xp += 85;
            addFloatingText(m.x, m.y - 38, `+1 ${getResName('depth_relics')}, +3 ${getResName('ruby')}, +110 💰`, '#22d3ee');
          } else if (m.kind === 'stone_golem') {
            state.mithril += 2; state.ruby += 2; state.gold += 40; state.xp += 35;
            addFloatingText(m.x, m.y - 34, t('msg.golem_loot'), '#38bdf8');
          } else {
            state.iron += 2; state.gold += 20; state.xp += 18;
            addFloatingText(m.x, m.y - 34, t('msg.monster_loot'), '#4ade80');
          }
          syncPlayerLevel(); updateHUD();
        } else {
          addFloatingText(m.x, m.y - 28, isCrit ? t('msg.crit_hit', { dmg }) : `-${dmg} HP`, isCrit ? '#fde047' : '#f87171');
        }
        return;
      }
    }
  }

  // 15) Ближний бой с воинами племён, рейдерами, зданиями в PvP-рейде и охота (Меч ИЛИ Топор!)
  if (state.scene === 'world') {
    if (typeof CoCBaseRaid !== 'undefined' && CoCBaseRaid.active) {
      const siegeDmg = Math.max(25, Math.round(35 * meleeTier * hungerMult));
      if (CoCBaseRaid.tryAttackDefenderBuilding(siegeDmg)) {
        SoundEngine.playHitStone();
        return;
      }
    }
    for (let i = (state.activeRaidEnemies || []).length - 1; i >= 0; i--) {
      const re = state.activeRaidEnemies[i];
      if (Math.hypot(player.x - re.x, player.y - re.y) < 90) {
        if (!isMeleeWeapon) { addFloatingText(re.x, re.y - 34, t('msg.need_weapon'), '#fbbf24'); return; }
        spendHunger(0.32);
        if (typeof SoundManager !== 'undefined') SoundManager.playSfx('sword', 90, 0.85, 340, 'combat');
        SoundEngine.playHitAnimal();
        const isCrit = Math.random() < getSkillLevel('w_crit') * 0.15;
        let dmg = Math.max(4, Math.round(6 * meleeTier * hungerMult));
        if (isCrit) dmg *= 2;
        if (typeof SocialCoop !== 'undefined' && SocialCoop.isGuest) {
          SocialCoop.notifyCoopGuestAction('hit_enemy', re.uid, dmg);
          addFloatingText(re.x, re.y - 30, `🤝 -${dmg}`, '#67e8f9');
        } else {
          damageRaidEnemy(i, dmg, null, isCrit);
        }
        return;
      }
    }

    for (let i = state.tribeUnits.length - 1; i >= 0; i--) {
      const u = state.tribeUnits[i];
      if (Math.hypot(player.x - u.x, player.y - u.y) < 88) {
        const tr = state.tribes.find(t => t.id === u.tribeId);
        if (!isMeleeWeapon) { addFloatingText(u.x, u.y - 34, t('msg.need_weapon'), '#fbbf24'); return; }
        // Атака по ЛЮБОМУ нейтральному или союзному племени мгновенно переводит его в войну и вызывает контратаку!
        if (tr && tr.status !== 'war') {
          const wasAlly = tr.status === 'ally';
          tr.status = 'war'; tr.relation = -75;
          state.reputation = Math.max(-100, (state.reputation || 0) - (wasAlly ? 22 : 10));
          SoundEngine.playAlert();
          addFloatingText(u.x, u.y - 54, t(wasAlly ? 'msg.tribe_betrayed_war' : 'msg.tribe_war_declared', { name: getTribeName(tr) }), '#ef4444');
          spawnTribeRaidParty(tr.id, 3);
          triggerTribeCoalitionCheck(tr.id);
        }
        spendHunger(0.35);
        if (typeof SoundManager !== 'undefined') SoundManager.playSfx('sword', 90, 0.85, 340, 'combat');
        SoundEngine.playHitAnimal();
        const isCrit = Math.random() < getSkillLevel('w_crit') * 0.15;
        let dmg = Math.max(3, Math.round(5.5 * meleeTier * hungerMult));
        if (isCrit) dmg *= 2;
        if (typeof SocialCoop !== 'undefined' && SocialCoop.isGuest) {
          SocialCoop.notifyCoopGuestAction('hit_enemy', u.uid, dmg);
          addFloatingText(u.x, u.y - 28, `🤝 -${dmg}`, '#67e8f9');
        } else {
          u.hp -= dmg;
          if (u.isBoss) {
            const bMsg = t('v18.boss_hit_msg', { dmg: Math.round(dmg) });
            addFloatingText(u.x, u.y - 46, bMsg, '#fde047');
            if (typeof showGameToast === 'function') showGameToast(bMsg, 'gold', '💥');
          }
          if (u.hp <= 0) handleTribeUnitDefeated(i);
          else addFloatingText(u.x, u.y - 28, isCrit ? t('msg.crit_hit', { dmg }) : `-${dmg} HP`, isCrit ? '#fde047' : '#f87171');
        }
        return;
      }
    }

    for (let i = state.animals.length - 1; i >= 0; i--) {
      const an = state.animals[i];
      if (an.tamed) continue;
      if (Math.hypot(player.x - an.x, player.y - an.y) < 86) {
        // Животных можно убивать ЛЮБЫМ инструментом или оружием (меч, топор, кирка, лопата, мотыга) с гарантированным дропом!
        spendHunger(0.3);
        SoundEngine.playHitAnimal();
        const toolBonus = isMeleeWeapon ? meleeTier : Math.max(1, (state.pickTier || 1) * 0.75);
        const dmg = Math.max(4, Math.round(5 * toolBonus * hungerMult));
        an.hp -= dmg; an.aggroTimer = 280;
        if (typeof LivingWorld !== 'undefined') LivingWorld.triggerScreenShake(2.5, 110);
        if (an.hp <= 0) {
          state.animals.splice(i, 1);
          const hideDrop = (an.kind === 'polar_bear' || an.kind === 'tiger' || an.kind === 'deer') ? 2 : 1;
          state.rawMeat += 2; state.res_hide = (state.res_hide || 0) + hideDrop; state.gold += 14; state.xp += 12;
          syncPlayerLevel();
          addFloatingText(an.x, an.y - 30, `${t('msg.animal_loot')} +${hideDrop} ${getResName('res_hide')}`, '#4ade80');
          updateHUD();
        } else {
          addFloatingText(an.x, an.y - 28, `-${dmg} HP`, '#f87171');
        }
        return;
      }
    }
  }

  // 16) Рубка деревьев и добыча руд (с жёсткой проверкой энергии бура и обвалами в Шахте!)
  const miningBuffMult = (state.activeBuffs?.miningUntil > Date.now()) ? 2 : 1;
  for (let i = cur.resources.length - 1; i >= 0; i--) {
    const r = cur.resources[i];
    const rx = (r.tx + 0.5) * TILE_W, ry = (r.ty + 0.65) * TILE_H;
    if (Math.hypot(player.x - rx, player.y - ry) < 88 || (r.tx === tx && r.ty === ty && Math.hypot(player.x - rx, player.y - ry) < 140)) {
      if (r.tool === 'axe' && slot !== 'axe') { addFloatingText(rx, ry - 32, t('msg.need_axe'), '#f87171'); return; }
      const isPickOrDrill = slot === 'pickaxe' || slot === 'drill';
      if (r.tool === 'pickaxe' && !isPickOrDrill) { addFloatingText(rx, ry - 32, t('msg.need_pickaxe'), '#f87171'); return; }

      // СТРОГАЯ БЛОКИРОВКА ЛЮБОЙ ДОБЫЧИ В ШАХТЕ ПРИ 0 ЭНЕРГИИ БУРА!
      if (isMineScene() && typeof EndgameSystem !== 'undefined') {
        const floorNum = EndgameSystem.getCurrentMineFloorNum();
        EndgameSystem.syncDrillEnergy();
        const isDenseNode = ['mine_rock_pile', 'mine_crystal_vein', 'obsidian_rock', 'diamond_rock', 'ruby_rock', 'mithril_rock', 'depth_relic_node'].includes(r.type);
        const energyNeeded = isDenseNode ? 5 : 2;
        if ((state.drillEnergy || 0) <= 0 || (state.drillEnergy || 0) < energyNeeded) {
          addFloatingText(rx, ry - 34, t('mine.no_drill_energy'), '#f87171');
          return;
        }
        EndgameSystem.consumeDrillEnergyForMineHit(r, floorNum, energyNeeded);
        // Шанс динамического обвала породы (выше на 2–5 этажах)
        const caveInChance = floorNum === 1 ? 0.06 : (floorNum === 2 ? 0.14 : Math.min(0.32, 0.22 + (floorNum - 3) * 0.03));
        if (Math.random() < caveInChance && typeof spawnMineCaveIn === 'function') {
          spawnMineCaveIn(r.tx, r.ty, floorNum);
        }
      }

      spendHunger(0.28);
      if (r.tool === 'axe') {
        if ((r.type === 'berry_bush' || r.type === 'bush') && typeof SoundManager !== 'undefined') SoundManager.playSfx('hit_bush', 70, 0.85, 340, 'gather');
        else SoundEngine.playHitWood();
        if (typeof LivingWorld !== 'undefined') {
          LivingWorld.spawnActionParticles('wood', rx, ry - 14, 6);
          if (!r._birdsFlew && ['oak', 'pine', 'snow_pine', 'jungle_tree'].includes(r.type) && !r.isYoung) {
            r._birdsFlew = true;
            LivingWorld.spawnTreeBirds(rx, ry - 20, 2);
          }
        }
      } else {
        const isOreNode = r.type.includes('_rock') || r.type === 'mine_crystal_vein' || r.type === 'depth_relic_node';
        if (isOreNode && typeof SoundManager !== 'undefined') SoundManager.playSfx('hit_ore', 70, 0.85, 360, 'gather');
        else SoundEngine.playHitStone();
        if (typeof LivingWorld !== 'undefined') {
          LivingWorld.spawnActionParticles('stone', rx, ry - 12, 6);
          LivingWorld.triggerScreenShake(2.5, 100);
        }
      }

      const drillMult = (slot === 'drill' && isMineScene()) ? 1.75 : 1.0;
      const basePower = r.tool === 'axe' ? state.axeTier * 2 : state.pickTier * 2 * drillMult;
      const power = Math.max(1, Math.round(basePower * hungerMult * miningBuffMult));
      r.hp -= power;
      if (r.hp > 0 && typeof SocialCoop !== 'undefined' && SocialCoop.roomCode) {
        SocialCoop.emitWorldEvent('res_hit', { uid: r.uid, tx: r.tx, ty: r.ty, hp: r.hp });
      }
      if (r.hp <= 0) {
        const snap = { ...r };
        cur.resources.splice(i, 1);
        if (typeof SocialCoop !== 'undefined' && SocialCoop.roomCode) {
          SocialCoop.emitWorldEvent('res_destroy', { uid: snap.uid, tx: snap.tx, ty: snap.ty });
        }
        if (isMineScene() && typeof EndgameSystem !== 'undefined') {
          EndgameSystem.scheduleMineNodeRespawn(state.scene, snap);
        } else if (state.scene === 'world') {
          if (!Array.isArray(state.worldRespawnQueue)) state.worldRespawnQueue = [];
          state.worldRespawnQueue.push({
            ...snap,
            hp: snap.maxHp || 4,
            respawnAt: Date.now() + 200000 + Math.floor(Math.random() * 60000)
          });
          if (state.worldRespawnQueue.length > 350) state.worldRespawnQueue.shift();
        }
        state.xp += 6; syncPlayerLevel();
        const dbl = (Math.random() < getSkillLevel('g_double') * 0.15) ? 2 : 1;
        const camelBonus = (state.isMounted && state.activeMount === 'camel') ? 1 : 0;
        const amt = (base) => base * dbl + camelBonus;
        const oreRoll = () => (Math.random() < 0.55 ? 1 : 2);

        const isCoopGuest = typeof SocialCoop !== 'undefined' && SocialCoop.isGuest;
        const guestLoot = {};
        const giveRes = (key, val) => {
          if (isCoopGuest) guestLoot[key] = (guestLoot[key] || 0) + val;
          else state[key] = (state[key] || 0) + val;
        };

        if (r.type === 'depth_relic_node') {
          const v = 1; giveRes('depth_relics', v); giveRes('ruby', 1);
          addFloatingText(rx, ry - 36, `+${v} ${getResName('depth_relics')} ✨`, '#22d3ee');
        }
        else if (r.type === 'frost_crystal_node') {
          const v = amt(oreRoll()); giveRes('res_frost_crystal', v);
          addFloatingText(rx, ry - 34, `+${v} ${getResName('res_frost_crystal')} ❄️`, '#7dd3fc');
        }
        else if (r.type === 'mine_crystal_vein') {
          const v = amt(1); giveRes('diamond', v);
          if (isMineScene() && typeof EndgameSystem !== 'undefined' && EndgameSystem.getCurrentMineFloorNum() >= 3) {
            giveRes('res_frost_crystal', 1);
            addFloatingText(rx, ry - 34, `+${v} 💎 +1 ${getResName('res_frost_crystal')} ❄️`, '#67e8f9');
          } else {
            addFloatingText(rx, ry - 34, `+${v} ${getResName('diamond')} +💎`, '#67e8f9');
          }
        }
        else if (r.type === 'mine_rock_pile') {
          const v = amt(oreRoll()); giveRes('coal', v); giveRes('stone', 1);
          addFloatingText(rx, ry - 34, t('msg.gain_res', { v, name: getResName('coal') }), '#cbd5e1');
        }
        else if (r.type === 'mithril_rock') { const v = amt(oreRoll()); giveRes('mithril', v); addFloatingText(rx, ry - 34, t('msg.gain_res', { v, name: getResName('mithril') }), '#c084fc'); }
        else if (r.type === 'ruby_rock') { const v = amt(oreRoll()); giveRes('ruby', v); addFloatingText(rx, ry - 34, t('msg.gain_res', { v, name: getResName('ruby') }), '#fb7185'); }
        else if (r.type === 'diamond_rock') { const v = amt(oreRoll()); giveRes('diamond', v); addFloatingText(rx, ry - 34, t('msg.gain_res', { v, name: getResName('diamond') }), '#38bdf8'); }
        else if (r.type === 'obsidian_rock') { const v = amt(oreRoll()); giveRes('obsidian', v); addFloatingText(rx, ry - 34, t('msg.gain_res', { v, name: getResName('obsidian') }), '#a78bfa'); }
        else if (r.type === 'gold_rock') {
          const v = 22 * dbl;
          const oreV = amt(2);
          giveRes('gold', v); giveRes('res_gold_ore', oreV); giveRes('stone', 1);
          addFloatingText(rx, ry - 34, `+${v} ${getResName('gold')}, +${oreV} ${getResName('res_gold_ore')}`, '#facc15');
        }
        else if (r.type === 'iron_rock') { const v = amt(oreRoll()); giveRes('iron', v); addFloatingText(rx, ry - 34, t('msg.gain_res', { v, name: getResName('iron') }), '#e2e8f0'); }
        else if (r.type === 'coal_rock') { const v = amt(oreRoll()); giveRes('coal', v); addFloatingText(rx, ry - 34, t('msg.gain_res', { v, name: getResName('coal') }), '#cbd5e1'); }
        else if (r.type.includes('rock')) { const v = amt(oreRoll()); giveRes('stone', v); addFloatingText(rx, ry - 34, t('msg.gain_res', { v, name: getResName('stone') }), '#cbd5e1'); }
        else if (r.type === 'herb_patch') {
          const hAmt = amt(1); const fAmt = 1;
          giveRes('res_medicinal_herbs', hAmt); giveRes('res_plant_fiber', fAmt);
          addFloatingText(rx, ry - 34, `+${hAmt} ${getResName('res_medicinal_herbs')}, +${fAmt} ${getResName('res_plant_fiber')}`, '#4ade80');
        }
        else if (r.type === 'bush') {
          const fAmt = amt(2); giveRes('res_plant_fiber', fAmt);
          addFloatingText(rx, ry - 34, `+${fAmt} ${getResName('res_plant_fiber')}`, '#a3e635');
        }
        else if (r.type === 'berry_bush') {
          if (!isCoopGuest) state.food = Math.min(100, state.food + 15);
          giveRes('res_berries', 2);
          giveRes('res_plant_fiber', 1);
          giveRes('seed_berry', 1);
          addFloatingText(rx, ry - 34, `+2 ${getResName('res_berries')}, +1 ${getResName('res_plant_fiber')}`, '#4ade80');
        }
        else if (r.type === 'cactus') {
          // Кактусы в Пустыне: дают дерево + Кактусовый сок, СТРОГО без желудей!
          const wAmt = 1; const jAmt = amt(Math.random() < 0.55 ? 2 : 1);
          giveRes('wood', wAmt);
          giveRes('res_cactus_juice', jAmt);
          addFloatingText(rx, ry - 34, `+${wAmt} ${getResName('wood')}, +${jAmt} ${getResName('res_cactus_juice')}`, '#4ade80');
        }
        else {
          const woodAmt = amt(r.isYoung ? 1 : 3);
          giveRes('wood', woodAmt);
          const treeSeedMap = {
            oak: 'seed_oak',
            pine: 'seed_pine',
            snow_pine: 'seed_winter_pine',
            jungle_tree: 'seed_palm'
          };
          const sKey = treeSeedMap[r.type] || 'seed_oak';
          giveRes(sKey, 2);
          // Древесная смола с шансом выпадает с деревьев леса и Джунглей!
          let resinTxt = '';
          if ((r.type === 'oak' || r.type === 'pine' || r.type === 'jungle_tree') && Math.random() < 0.45) {
            const resAmt = Math.random() < 0.35 ? 2 : 1;
            giveRes('res_tree_resin', resAmt);
            resinTxt = `, +${resAmt} ${getResName('res_tree_resin')}`;
          }
          addFloatingText(rx, ry - 34, `+${woodAmt} ${getResName('wood')}, +2 ${getResName(sKey)}${resinTxt}`, '#4ade80');
        }
        if (isCoopGuest) {
          SocialCoop.notifyCoopGuestAction(r.tool === 'axe' ? 'chop' : 'mine', snap.uid || `${snap.tx},${snap.ty}`, 0, guestLoot);
        }
        if (typeof OnlineClient !== 'undefined') OnlineClient.reportQuestProgress('gather_res', 1);
        updateHUD();
      } else {
        addFloatingText(rx, ry - 24, `${r.hp}/${r.maxHp}`, '#fef08a');
      }
      return;
    }
  }

  // 17) Лопата, сбор урожая, Мотыга, посадка
  const ptx = Math.floor(player.x / TILE_W), pty = Math.floor(player.y / TILE_H);
  if (slot === 'shovel' && state.scene === 'world' && cur.ground[pty]) {
    const g = cur.ground[pty][ptx];
    if (g === 5 || g === 0 || g === 4 || g === 6) {
      cur.ground[pty][ptx] = 11; invalidateTileChunk(ptx, pty); spendHunger(0.22);
      if (g === 5) {
        state.sand += 2;
        state.res_quartz_sand = (state.res_quartz_sand || 0) + 1;
        addFloatingText(player.x, player.y - 36, `+2 ${getResName('sand')}, +1 ${getResName('res_quartz_sand')}`, '#fde047');
      }
      else {
        state.dirt += 2;
        if (g === 0 || g === 6) state.res_plant_fiber = (state.res_plant_fiber || 0) + 1;
        addFloatingText(player.x, player.y - 36, t('msg.gain_res', { v: 2, name: getResName('dirt') }), '#a3e635');
      }
      SoundEngine.playDig(); updateHUD(); return;
    }
  }

  const readyCrop = state.crops.findIndex(c => Math.abs(c.tx - ptx) <= 1 && Math.abs(c.ty - pty) <= 1 && c.stage >= 2);
  if (readyCrop !== -1) {
    const crop = state.crops.splice(readyCrop, 1)[0];
    const cKey = crop.cropType || 'wheat';
    const seedKey = `seed_${cKey}`;
    const seedBonus = 2 + Math.floor(Math.random() * 2);
    state[cKey] = (state[cKey] || 0) + 2;
    state[seedKey] = (state[seedKey] || 0) + seedBonus;
    state.food = Math.min(100, state.food + 12);
    state.xp += 8; syncPlayerLevel();
    if (typeof SoundManager !== 'undefined' && SoundManager.playSfx('harvest', 80)) {} else SoundEngine.playDig();
    addFloatingText(player.x, player.y - 38, `+2 ${getResName(cKey)}, +${seedBonus} ${getResName(seedKey)}`, '#facc15');
    if (typeof SocialCoop !== 'undefined' && SocialCoop.roomCode) SocialCoop.emitWorldEvent('crop_update', { crops: state.crops });
    updateHUD(); return;
  }

  if (slot === 'watering_can' && state.scene === 'world') {
    const nearWater = Boolean(findNearestTileOfType(cur, ptx, pty, [2, 14], 2));
    if (nearWater && (state.wateringCanWater || 0) < 10) {
      state.wateringCanWater = 10;
      if (typeof LivingWorld !== 'undefined') LivingWorld.spawnActionParticles('water', player.x, player.y, 10);
      SoundEngine.playJump();
      addFloatingText(player.x, player.y - 42, t('watering.refilled'), '#38bdf8');
      updateHUD();
      saveGameProgress(false);
      return;
    }
    if ((state.wateringCanWater || 0) <= 0) {
      addFloatingText(player.x, player.y - 42, t('watering.empty_hint'), '#fbbf24');
      return;
    }
    const useTx = (clickTx !== null && Math.hypot((tx + 0.5) * TILE_W - player.x, (ty + 0.5) * TILE_H - player.y) <= 175) ? tx : ptx;
    const useTy = (clickTy !== null && Math.hypot((tx + 0.5) * TILE_W - player.x, (ty + 0.5) * TILE_H - player.y) <= 175) ? ty : pty;
    const cropTarget = state.crops.find(c => Math.abs(c.tx - useTx) <= 1 && Math.abs(c.ty - useTy) <= 1 && c.stage < 2);
    const saplingTarget = cur.resources.find(r => r.isYoung && Math.abs(r.tx - useTx) <= 1 && Math.abs(r.ty - useTy) <= 1);
    const targetObj = cropTarget || saplingTarget;
    if (targetObj) {
      state.wateringCanWater = Math.max(0, (state.wateringCanWater || 0) - 1);
      targetObj.wateredUntil = Date.now() + 5 * 60 * 1000; // Влажная почва 5 мин -> рост 2.5×!
      const wxT = (targetObj.tx + 0.5) * TILE_W, wyT = (targetObj.ty + 0.5) * TILE_H;
      if (typeof LivingWorld !== 'undefined') LivingWorld.spawnActionParticles('water', wxT, wyT, 12);
      SoundEngine.playJump();
      addFloatingText(wxT, wyT - 26, `💧 ${t('watering.watered_boost')} (${state.wateringCanWater}/10)`, '#38bdf8');
      if (typeof SocialCoop !== 'undefined' && SocialCoop.roomCode) SocialCoop.emitWorldEvent('crop_update', { crops: state.crops });
      updateHUD();
      saveGameProgress(false);
    } else {
      addFloatingText(player.x, player.y - 42, t('watering.no_target'), '#93c5fd');
    }
    return;
  }

  if (slot === 'hoe' && state.scene === 'world') {
    const useTx = (clickTx !== null && Math.hypot((tx + 0.5) * TILE_W - player.x, (ty + 0.5) * TILE_H - player.y) <= 175) ? tx : ptx;
    const useTy = (clickTy !== null && Math.hypot((tx + 0.5) * TILE_W - player.x, (ty + 0.5) * TILE_H - player.y) <= 175) ? ty : pty;
    if (cur.ground[useTy] && (cur.ground[useTy][useTx] === 0 || cur.ground[useTy][useTx] === 11)) {
      cur.ground[useTy][useTx] = 3; invalidateTileChunk(useTx, useTy); spendHunger(0.2);
      if (!Array.isArray(state.tilledTiles)) state.tilledTiles = [];
      const tKey = `${useTx},${useTy}`;
      if (!state.tilledTiles.includes(tKey)) state.tilledTiles.push(tKey);
      saveGameProgress(false);
      SoundEngine.playDig(); addFloatingText((useTx + 0.5) * TILE_W, useTy * TILE_H - 12, t('msg.tilled'), '#fbbf24'); return;
    }
  }

  // Раздельная посадка конкретных семян/саженцев ПО КЛИКУ/ТАПУ НА КОНКРЕТНУЮ КЛЕТКУ в радиусе досягаемости!
  if (state.scene === 'world' && (activeObj.seedCrop || activeObj.seedTree)) {
    if ((state[slot] || 0) <= 0) { addFloatingText(player.x, player.y - 34, t('msg.no_seeds'), '#f87171'); return; }
    const optName = getResName(slot);
    const hasTapInReach = clickTx !== null && clickTy !== null && Math.hypot((tx + 0.5) * TILE_W - player.x, (ty + 0.5) * TILE_H - player.y) <= 185;
    if (activeObj.seedCrop) {
      const targetTx = hasTapInReach ? tx : ptx;
      const targetTy = hasTapInReach ? ty : pty;
      if (cur.ground[targetTy] && cur.ground[targetTy][targetTx] === 3 && !state.crops.some(c => c.tx === targetTx && c.ty === targetTy)) {
        state[slot]--;
        state.crops.push({ tx: targetTx, ty: targetTy, stage: 0, timer: 0, cropType: activeObj.seedCrop });
        if (typeof SoundManager !== 'undefined' && SoundManager.playSfx('sow', 80)) {} else SoundEngine.playDig();
        addFloatingText((targetTx + 0.5) * TILE_W, targetTy * TILE_H - 14, t('msg.planted', { name: optName }), '#4ade80');
        if (typeof SocialCoop !== 'undefined' && SocialCoop.roomCode) SocialCoop.emitWorldEvent('crop_update', { crops: state.crops });
        updateHUD();
      } else {
        addFloatingText(player.x, player.y - 34, t('msg.need_till'), '#fbbf24');
      }
    } else if (activeObj.seedTree) {
      const sapMap = {
        berry: { type: 'berry_bush', hp: 2, isYoung: false },
        oak: { type: 'oak', hp: 2, isYoung: true },
        pine: { type: 'pine', hp: 2, isYoung: true },
        winter_pine: { type: 'snow_pine', hp: 2, isYoung: true },
        palm: { type: 'jungle_tree', hp: 2, isYoung: true }
      };
      const spec = sapMap[activeObj.seedTree] || sapMap.oak;
      const targetTx = hasTapInReach ? tx : (ptx + (player.facingLeft ? -1 : 1));
      const targetTy = hasTapInReach ? ty : pty;
      const g = cur.ground[targetTy] && cur.ground[targetTy][targetTx];
      const occupiedRes = cur.resources.some(r => r.tx === targetTx && r.ty === targetTy);
      const occupiedBld = cur.buildings.some(b => targetTx >= b.tx && targetTx < b.tx + b.w && targetTy >= b.ty && targetTy < b.ty + b.h);
      if (!cur.ground[targetTy] || g === 2 || g === 12 || g === 14 || g === 1 || occupiedRes || occupiedBld) {
        addFloatingText(player.x, player.y - 36, t('msg.cant_plant_tree'), '#f87171'); return;
      }
      state[slot]--;
      const newRes = { uid: `planted_${Date.now()}`, type: spec.type, tool: 'axe', tx: targetTx, ty: targetTy, hp: spec.hp, maxHp: spec.hp, isYoung: spec.isYoung, growTimer: 0 };
      cur.resources.push(newRes);
      if (typeof SoundManager !== 'undefined' && SoundManager.playSfx('sow', 80)) {} else SoundEngine.playDig();
      addFloatingText((targetTx + 0.5) * TILE_W, targetTy * TILE_H - 16, t('msg.sapling_planted', { name: optName }), '#4ade80');
      updateHUD();
    }
  }
}

// =========================================================================
// 8. ПЛЕМЕНА, 3 ВОЛНЫ ЗАХВАТА, ВОЗРОЖДЕНИЕ У БАЗЫ, КОАЛИЦИИ И ИНТРИГИ (п. 1)
// =========================================================================
function triggerTribeCoalitionCheck(attackedTribeId) {
  const rep = state.reputation || 0;
  const chance = rep <= -25 ? 0.85 : 0.40;
  if (Math.random() > chance) return;

  const helper = state.tribes.find(t => t.id !== attackedTribeId && !t.captured && t.status !== 'ally' && t.warWithTribeId !== attackedTribeId);
  if (!helper) return;
  helper.status = 'war';
  helper.relation = Math.min(helper.relation, -45);
  const sent = spawnTribeRaidParty(helper.id, 5);
  if (sent > 0) {
    SoundEngine.playAlert();
    addFloatingText(player.x, player.y - 56, t('msg.coalition', { name: getTribeName(helper), sent }), '#ef4444');
  }
}

function handleTribeUnitDefeated(idx, killerGuard = null) {
  const u = state.tribeUnits[idx];
  if (!u) return;
  const wasBoss = u.isBoss;
  const tribeId = u.tribeId;
  const tr = state.tribes.find(t => t.id === tribeId);
  state.tribeUnits.splice(idx, 1);

  const luckyMult = (killerGuard && killerGuard.traitId === 'lucky') ? 1.3 : 1.0;
  const goldWin = Math.round((wasBoss ? 140 : 22) * luckyMult);
  state.gold += goldWin;
  state.xp += wasBoss ? 110 : 20;
  syncPlayerLevel();

  if (killerGuard) {
    killerGuard.battlesWon = (killerGuard.battlesWon || 0) + 1;
    if (!killerGuard.isVeteran && killerGuard.battlesWon >= 5) {
      killerGuard.isVeteran = true;
      killerGuard.maxHp = Math.round(killerGuard.maxHp * 1.25);
      killerGuard.hp = killerGuard.maxHp;
      killerGuard.dmg = Number((killerGuard.dmg * 1.25).toFixed(2));
      addFloatingText(killerGuard.x, killerGuard.y - 46, t('msg.guard_veteran', { name: getGuardShortName(killerGuard) }), '#fde047');
    }
  }

  addFloatingText(u.x, u.y - 34, wasBoss ? t('msg.boss_defeated', { gold: goldWin }) : t('msg.warrior_defeated', { gold: goldWin }), '#fde047');
  if (wasBoss && tr && tr.relicReward) grantRelicIfNew(tr.relicReward);
  checkTribeCapture(tribeId);
  updateHUD();
}

function checkTribeCapture(tribeId) {
  const tr = state.tribes.find(t => t.id === tribeId);
  if (!tr || tr.captured) return;
  const unitsLeft = state.tribeUnits.filter(u => u.tribeId === tribeId).length;
  const bossAlive = state.tribeUnits.some(u => u.tribeId === tribeId && u.isBoss);

  if (unitsLeft <= 1 && !bossAlive) {
    if ((tr.captureWave || 1) < 3) {
      tr.captureWave = (tr.captureWave || 1) + 1;
      spawnTribeReinforcementWave(tribeId, tr.captureWave);
      SoundEngine.playAlert();
      addFloatingText(
        (tr.campTx + 2.5) * TILE_W, (tr.campTy + 1) * TILE_H,
        tr.captureWave === 3 ? t('msg.wave_boss', { name: getTribeName(tr) }) : t('msg.wave_next', { name: getTribeName(tr), wave: tr.captureWave }),
        '#ef4444'
      );
      if (tr.captureWave === 2) triggerTribeCoalitionCheck(tribeId);
      return;
    }

    if (unitsLeft === 0) {
      tr.captured = true;
      tr.status = 'captured';
      tr.warWithTribeId = null;
      tr.nextTributeAt = Date.now();
      state.xp += 220;
      state.reputation = Math.max(-100, (state.reputation || 0) - 18);
      syncPlayerLevel();
      if (tr.relicReward) grantRelicIfNew(tr.relicReward);
      SoundEngine.playJump();
      addFloatingText(player.x, player.y - 54, t('msg.camp_captured', { name: getTribeName(tr) }), '#38bdf8');
    }
  }
}

function startTribeIntrigue(victimId, framedId) {
  const victim = state.tribes.find(t => t.id === victimId);
  const framed = state.tribes.find(t => t.id === framedId);
  if (!victim || !framed) return;
  const disc = 1 - getSkillLevel('r_diplomacy') * 0.15;
  const cost = Math.round(60 * disc);
  if (state.gold < cost) {
    addFloatingText(player.x, player.y - 40, t('msg.need_gold_intrigue', { cost }), '#f87171');
    return;
  }
  state.gold -= cost;
  state.reputation = Math.max(-100, (state.reputation || 0) - 15);
  victim.warWithTribeId = framedId;
  framed.warWithTribeId = victimId;

  let c1 = 0, c2 = 0;
  state.tribeUnits.forEach(u => {
    if (u.tribeId === victimId && !u.isBoss && c1 < 6) { u.roleMode = 'assault'; u.targetTribeId = framedId; u.navPath = null; c1++; }
    if (u.tribeId === framedId && !u.isBoss && c2 < 6) { u.roleMode = 'assault'; u.targetTribeId = victimId; u.navPath = null; c2++; }
  });
  togglePanel(null);
  SoundEngine.playAlert();
  addFloatingText(player.x, player.y - 54, t('msg.intrigue_started', { v: getTribeName(victim), f: getTribeName(framed) }), '#c084fc');
  updateHUD();
}

// =========================================================================
// 9. ПАНЕЛИ: АРМИЯ И ПЛЕМЕНА, РЮКЗАК (1 ПРЕДМЕТ = 1 СЛОТ), КРАФТ, ПИТОМЦЫ
// =========================================================================
function formatDuration(secTotal) {
  if (secTotal >= 3600) {
    const h = Math.floor(secTotal / 3600), m = Math.floor((secTotal % 3600) / 60);
    return t('common.dur_h', { h, m });
  }
  const m = Math.floor(secTotal / 60), s = secTotal % 60;
  return m > 0 ? t('common.dur_m', { m, s }) : t('common.dur_s', { s });
}

// Объединённая вкладка «⚔️ Армия, Разведка и Племена»
function switchWarTab(tab) {
  state.activeWarTab = (tab === 'army' || tab === 'expedition') ? tab : 'tribes';
  SoundEngine.playClick();
  const tabs = [
    ['tribes', 'warTab-tribes', 'warContentTribes'],
    ['army', 'warTab-army', 'warContentArmy'],
    ['expedition', 'warTab-expedition', 'warContentExpedition']
  ];
  tabs.forEach(([key, btnId, boxId]) => {
    const btn = document.getElementById(btnId);
    const box = document.getElementById(boxId);
    if (btn) btn.classList.toggle('active', state.activeWarTab === key);
    if (box) box.style.display = state.activeWarTab === key ? 'block' : 'none';
  });
  if (state.activeWarTab === 'tribes') renderTribesPanel();
  else if (state.activeWarTab === 'expedition') renderExpeditionPanel();
  else renderArmyPanel();
}

function openArmyPanelTab(tab = 'army') {
  state.activeWarTab = tab;
  if (state.activePanel !== 'war') togglePanel('war');
  else switchWarTab(tab);
}

function renderSkillsPanel() {
  syncPlayerLevel();
  const nextXp = state.level * 200;
  document.getElementById('skillsHeaderInfo').innerHTML =
    t('panel.skills.header', { level: state.level, xp: state.xp, nextXp, points: state.skillPoints });

  const grid = document.getElementById('skillsGrid');
  grid.innerHTML = Object.entries(SKILL_TREE_DEF).map(([branchKey, branch]) => `
    <div class="skill-branch">
      <div class="skill-branch-title">${t(`skill.branch.${branchKey}`)}</div>
      ${branch.skills.map(sk => {
        const curLvl = getSkillLevel(sk.id);
        const maxed = curLvl >= sk.max;
        return `
          <div class="skill-node ${maxed ? 'maxed' : ''}" onclick="upgradeSkill('${sk.id}')">
            <div style="display:flex; justify-content:space-between; font-size:11px; font-weight:900;">
              <span>${t(`skill.${sk.id}.name`)}</span>
              <span style="color:${maxed ? '#6ee7b7' : '#fde047'};">${curLvl}/${sk.max}</span>
            </div>
            <div style="font-size:9.5px; color:#cbd5e1;">${t(`skill.${sk.id}.desc`)}</div>
          </div>
        `;
      }).join('')}
    </div>
  `).join('');
}

function upgradeSkill(skillId) {
  const all = [...SKILL_TREE_DEF.warrior.skills, ...SKILL_TREE_DEF.gatherer.skills, ...SKILL_TREE_DEF.ruler.skills];
  const def = all.find(s => s.id === skillId);
  if (!def) return;
  if ((state.skillPoints || 0) <= 0) {
    addFloatingText(player.x, player.y - 42, t('msg.no_skill_points'), '#f87171');
    return;
  }
  const cur = getSkillLevel(skillId);
  if (cur >= def.max) return;
  state.skills[skillId] = cur + 1;
  state.skillPoints--;
  state.spentSkillPoints = (state.spentSkillPoints || 0) + 1;
  if (skillId === 'w_hp') state.hp = getPlayerMaxHp();
  SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 46, t('msg.skill_learned', { name: t(`skill.${skillId}.name`), cur: cur + 1, max: def.max }), '#4ade80');
  updateHUD(); renderSkillsPanel(); saveGameProgress(false);
}

function getSquadCombatPower() {
  const now = Date.now();
  return state.cityGuards
    .filter(g => g.selectedForRaid && (g.recoveringUntil || 0) <= now)
    .reduce((sum, g) => sum + Math.round((g.hp || 50) * 0.5 + (g.dmg || 0.8) * 55 + (g.isVehicle ? 95 : 0)), 0);
}

function renderArmyPanel() {
  preloadBaseUiSprites();
  const now = Date.now();
  const selCnt = state.cityGuards.filter(g => g.selectedForRaid && (g.recoveringUntil || 0) <= now).length;
  const woundedCnt = state.cityGuards.filter(g => g.hp < g.maxHp || (g.recoveringUntil || 0) > now).length;
  const cap = getBaseGarrisonCap();
  const power = getSquadCombatPower();
  const summaryEl = document.getElementById('armySummaryHint');
  if (summaryEl) {
    summaryEl.innerHTML = t('army.summary_full', {
      total: state.cityGuards.length, cap, sel: selCnt, wounded: woundedCnt, power,
      diff: t(`diff.${state.difficulty || 'normal'}.name`)
    });
  }

  // 1) Карточки найма 3 классов войск
  const bLv = getMaxBarracksLevel();
  const hLv = getMaxHangarLevel();
  const recGrid = document.getElementById('armyRecruitGrid');
  if (recGrid) {
    recGrid.innerHTML = ['infantry', 'archer', 'armored_car'].map(clsId => {
      const spec = UNIT_CLASSES[clsId];
      const unlocked = clsId === 'armored_car' ? (hLv >= spec.minHangarLv) : (bLv >= spec.minBarracksLv);
      const reqText = clsId === 'armored_car'
        ? t('army.req_hangar', { lv: spec.minHangarLv })
        : t('army.req_barracks', { lv: spec.minBarracksLv });
      const techLv = getUnitClassLevel(clsId);
      const hpVal = Math.round(spec.baseHp * (1 + (techLv - 1) * 0.22));
      const dmgVal = Math.round(spec.baseDmg * (1 + (techLv - 1) * 0.20));
      return `
        <div class="item-card ${unlocked ? '' : 'locked-card'}" onclick="${unlocked ? `recruitMilitaryUnit('${clsId}')` : ''}">
          <div class="craft-big-icon">${texIcon(spec.sprite, 46)}</div>
          <div style="flex:1;">
            <div class="ic-title">${t(`unit.${clsId}.name`)} <small style="color:#fde047;">(${t('panel.base.lv_badge', { lv: techLv })})</small></div>
            <div class="ic-meta">${t(`unit.${clsId}.desc`)}</div>
            <div class="ic-costs" style="margin-bottom:4px;">
              <span class="cost-chip">❤️ ${hpVal}</span>
              <span class="cost-chip">⚔️ ${dmgVal}</span>
              <span class="cost-chip">🛡️ ${Math.round(spec.armor * 100)}%</span>
            </div>
            <div class="ic-costs">${formatCosts(spec.cost)}</div>
            <div style="margin-top:5px;">
              ${unlocked
                ? `<span class="unlock-badge">🪖 ${t(clsId === 'armored_car' ? 'army.assemble_btn' : 'army.recruit_unit_btn')}</span>`
                : `<span class="unlock-badge locked">🔒 ${reqText}</span>`}
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  // 2) Апгрейд классов войск в Мастерской
  const hasWorkshop = scenes.world.buildings.some(b => b.type === 'workshop' && !b.isConstructing);
  const upgGrid = document.getElementById('armyUpgradeGrid');
  if (upgGrid) {
    upgGrid.innerHTML = ['infantry', 'archer', 'armored_car'].map(clsId => {
      const spec = UNIT_CLASSES[clsId];
      const lv = getUnitClassLevel(clsId);
      const maxed = lv >= 5;
      const cost = getUnitUpgradeCost(clsId);
      return `
        <div class="item-card ${hasWorkshop && !maxed ? '' : 'locked-card'}" onclick="${hasWorkshop && !maxed ? `upgradeUnitClassTech('${clsId}')` : ''}">
          <div class="craft-big-icon">${texIcon(spec.atkSprite, 44)}</div>
          <div style="flex:1;">
            <div class="ic-title">${t(`unit.${clsId}.name`)} · ${t('panel.base.lv_badge', { lv })}</div>
            <div class="ic-meta">${maxed ? t('panel.base.max_level') : t('army.upgrade_bonus')}</div>
            ${!maxed ? `<div class="ic-costs">${formatCosts(cost)}</div>` : ''}
            <div style="margin-top:4px;">
              ${!hasWorkshop
                ? `<span class="unlock-badge locked">🔒 ${t('army.req_workshop')}</span>`
                : (maxed ? `<span class="unlock-badge">✅ MAX</span>` : `<span class="unlock-badge">⬆️ ${t('army.upgrade_to', { lv: lv + 1 })}</span>`)}
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  // 3) Состав отряда и лечение раненых
  document.getElementById('armyRosterGrid').innerHTML = state.cityGuards.map(g => {
    const inHosp = (g.recoveringUntil || 0) > now;
    const isWounded = g.hp < g.maxHp || inHosp;
    const pct = Math.max(0, Math.min(100, Math.round((g.hp / Math.max(1, g.maxHp)) * 100)));
    const clsKey = g.unitClass || 'infantry';
    return `
      <div class="item-card ${g.selectedForRaid ? 'selected' : ''}" onclick="toggleGuardRaidSelect('${g.uid}')">
        <div class="craft-big-icon">${texIcon(g.sprite, 44)}</div>
        <div style="flex:1;">
          <div class="ic-title">${g.isVeteran ? '⭐ ' : ''}${getGuardDisplayName(g)} <small style="color:#93c5fd;">(${t(`unit.${clsKey}.short`)})</small> ${typeof EndgameSystem !== 'undefined' ? EndgameSystem.renderUnitTierBadge(getUnitClassLevel(clsKey)) : ''}</div>
          <div class="ic-meta">${getGuardTraitDesc(g)} • ${t('guard.wins', { wins: g.battlesWon || 0 })}</div>
          <div class="unit-hp-mini-track"><div class="unit-hp-mini-fill ${pct < 50 ? 'low' : ''}" style="width:${pct}%"></div></div>
          <div class="ic-costs">
            <span class="cost-chip">❤️ ${Math.round(g.hp)}/${g.maxHp}</span>
            <span class="cost-chip">⚔️ ${(g.dmg * 10).toFixed(0)}</span>
            <span class="cost-chip" style="color:${inHosp ? '#93c5fd' : (g.selectedForRaid ? '#4ade80' : '#a8a29e')};">
              ${inHosp ? t('guard.in_hospital', { time: formatDuration(Math.ceil((g.recoveringUntil - now) / 1000)) }) : (g.selectedForRaid ? t('guard.in_raid') : t('guard.on_defense'))}
            </span>
            ${isWounded ? `<button class="transfer-btn" style="background:#0284c7;" onclick="event.stopPropagation(); healUnitByUid('${g.uid}')">${t('army.heal_one')}</button>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function recruitMilitaryUnit(unitClass) {
  const spec = UNIT_CLASSES[unitClass];
  if (!spec) return;
  const bLv = getMaxBarracksLevel();
  const hLv = getMaxHangarLevel();
  if (unitClass === 'armored_car' && hLv < spec.minHangarLv) {
    addFloatingText(player.x, player.y - 44, t('army.req_hangar', { lv: spec.minHangarLv }), '#f87171');
    return;
  }
  if (unitClass !== 'armored_car' && bLv < spec.minBarracksLv) {
    addFloatingText(player.x, player.y - 44, t('army.req_barracks', { lv: spec.minBarracksLv }), '#f87171');
    return;
  }
  const cap = getBaseGarrisonCap();
  if (state.cityGuards.length >= cap) {
    addFloatingText(player.x, player.y - 44, t('msg.garrison_full', { cap }), '#fbbf24');
    return;
  }
  for (const [k, v] of Object.entries(spec.cost)) {
    if ((state[k] || 0) < v) {
      addFloatingText(player.x, player.y - 44, t('msg.missing_res', { name: getResName(k) }), '#f87171');
      return;
    }
  }
  for (const [k, v] of Object.entries(spec.cost)) state[k] -= v;

  const sp = getSafeBaseSpawnPoint(state.cityGuards.length + 1);
  const unit = createNamedGuard({
    uid: `unit_${unitClass}_${Date.now()}`,
    unitClass,
    isElite: false,
    gx: sp.x,
    gy: sp.y,
    index: state.cityGuards.length
  });
  state.cityGuards.push(unit);
  SoundEngine.playCraft();
  addFloatingText(sp.x, sp.y - 40, t('msg.unit_recruited', { name: t(`unit.${unitClass}.name`) }), '#4ade80');
  if (typeof OnlineClient !== 'undefined') OnlineClient.reportQuestProgress('train_unit', 1);
  updateHUD();
  if (state.activePanel === 'war') renderArmyPanel();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

function upgradeUnitClassTech(unitClass) {
  const hasWorkshop = scenes.world.buildings.some(b => b.type === 'workshop' && !b.isConstructing);
  if (!hasWorkshop) {
    addFloatingText(player.x, player.y - 44, t('army.req_workshop'), '#f87171');
    return;
  }
  if (!state.unitLevels) state.unitLevels = { infantry: 1, archer: 1, armored_car: 1 };
  const lv = getUnitClassLevel(unitClass);
  if (lv >= 5) return;
  const cost = getUnitUpgradeCost(unitClass);
  for (const [k, v] of Object.entries(cost)) {
    if (v > 0 && (state[k] || 0) < v) {
      addFloatingText(player.x, player.y - 44, t('msg.missing_res', { name: getResName(k) }), '#f87171');
      return;
    }
  }
  for (const [k, v] of Object.entries(cost)) if (v > 0) state[k] -= v;

  const newLv = lv + 1;
  state.unitLevels[unitClass] = newLv;
  // Усиливаем уже существующих юнитов этого класса
  state.cityGuards.forEach(g => {
    if ((g.unitClass || 'infantry') === unitClass) {
      g.maxHp = Math.round(g.maxHp * 1.22);
      g.hp = g.maxHp;
      g.dmg = Number((g.dmg * 1.20).toFixed(2));
    }
  });
  SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 48, t('msg.unit_upgraded', { name: t(`unit.${unitClass}.name`), lv: newLv }), '#fde047');
  updateHUD();
  if (state.activePanel === 'war') renderArmyPanel();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

function healUnitByUid(uid) {
  const g = state.cityGuards.find(x => x.uid === uid);
  if (!g) return;
  const costProv = 4, costGold = 5;
  if ((state.provisions || 0) < costProv && (state.gold || 0) < costGold * 2) {
    addFloatingText(player.x, player.y - 42, t('msg.missing_res', { name: getResName('provisions') }), '#f87171');
    return;
  }
  if ((state.provisions || 0) >= costProv) state.provisions -= costProv;
  else state.gold = Math.max(0, state.gold - costGold * 2);
  g.hp = g.maxHp;
  g.recoveringUntil = 0;
  const sp = getSafeBaseSpawnPoint(state.cityGuards.indexOf(g) + 1);
  g.x = sp.x; g.y = sp.y; g.homeX = sp.x; g.homeY = sp.y;
  SoundEngine.playJump();
  addFloatingText(g.x, g.y - 36, t('msg.unit_healed', { name: getGuardShortName(g) }), '#4ade80');
  updateHUD();
  if (state.activePanel === 'war') renderArmyPanel();
}

function healAllWoundedUnits() {
  const now = Date.now();
  const wounded = state.cityGuards.filter(g => g.hp < g.maxHp || (g.recoveringUntil || 0) > now);
  if (wounded.length === 0) {
    addFloatingText(player.x, player.y - 40, t('msg.all_healthy'), '#6ee7b7');
    return;
  }
  let healed = 0;
  wounded.forEach(g => {
    if ((state.provisions || 0) >= 4) {
      state.provisions -= 4;
    } else if ((state.gold || 0) >= 10) {
      state.gold -= 10;
    } else return;
    g.hp = g.maxHp;
    g.recoveringUntil = 0;
    healed++;
  });
  if (healed > 0) {
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 44, t('msg.healed_count', { count: healed }), '#4ade80');
  } else {
    addFloatingText(player.x, player.y - 42, t('msg.missing_res', { name: getResName('provisions') }), '#f87171');
  }
  updateHUD();
  if (state.activePanel === 'war') renderArmyPanel();
  saveGameProgress(false);
}

function toggleGuardRaidSelect(uid) {
  const g = state.cityGuards.find(x => x.uid === uid);
  if (!g) return;
  g.selectedForRaid = !g.selectedForRaid;
  SoundEngine.playClick();
  renderArmyPanel();
}

function selectAllRaidGuards(flag) {
  state.cityGuards.forEach(g => { g.selectedForRaid = flag; });
  SoundEngine.playClick();
  renderArmyPanel();
}

function renderPetsAndMountsPanel() {
  const petKeys = ['wolf_pet', 'fox_pet', 'firefly_pet'];

  document.getElementById('petsManageGrid').innerHTML = petKeys.map(pk => {
    const owned = Boolean(state.starsPurchases?.[pk]);
    const mode = state.petStates?.[pk]?.mode || 'follow';
    return `
      <div class="item-card ${owned && mode === 'follow' ? 'selected' : ''}" onclick="${owned ? `togglePetMode('${pk}', false)` : `togglePanel('stars')`}">
        <div class="craft-big-icon">${texIcon(pk, 44)}</div>
        <div style="flex:1;">
          <div class="ic-title">${t(`pet.${pk}.name`)}</div>
          <div class="ic-meta">${t(`pet.${pk}.desc`)}</div>
          <div class="ic-costs">
            ${!owned
              ? `<span class="cost-chip" style="color:#fde047;">${t('pet.unlock_stars')}</span>`
              : `<span class="cost-chip" style="color:${mode === 'follow' ? '#4ade80' : '#93c5fd'};">${mode === 'follow' ? t('pet.mode_follow') : t('pet.mode_home')}</span>`}
          </div>
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('mountsManageGrid').innerHTML = Object.values(MOUNTS_CATALOG).map(m => {
    const owned = Boolean(state.ownedMounts?.[m.id]);
    const isAct = state.activeMount === m.id;
    return `
      <div class="item-card ${isAct ? 'selected' : ''}" onclick="${owned ? `selectActiveMount('${m.id}')` : ''}">
        <div class="craft-big-icon">${texIcon(m.sprite, 44)}</div>
        <div style="flex:1;">
          <div class="ic-title">${t(`mount.${m.id}.name`)}</div>
          <div class="ic-meta">${t(`mount.${m.id}.desc`)}</div>
          <div class="ic-costs">
            ${owned
              ? `<span class="cost-chip" style="color:${isAct ? '#4ade80' : '#fde047'};">${isAct ? t('mount.selected') : t('mount.select')}</span>`
              : `<span class="cost-chip" style="color:#a8a29e;">${m.isSkin ? t('mount.src_stars') : (m.id === 'horse_war' ? t('mount.src_craft') : t('mount.src_tame'))}</span>`}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function togglePetMode(petKey, stayAtCurrentSpot = false) {
  if (!state.petStates[petKey]) state.petStates[petKey] = { mode: 'follow', x: player.x, y: player.y };
  const ps = state.petStates[petKey];
  ps.mode = ps.mode === 'follow' ? 'home' : 'follow';
  SoundEngine.playClick();
  if (ps.mode === 'home') {
    if (stayAtCurrentSpot && state.scene === 'world') {
      ps.stayX = ps.x;
      ps.stayY = ps.y;
      addFloatingText(ps.x, ps.y - 36, t('msg.pet_stay_here'), '#93c5fd');
    } else {
      const heroHouse = scenes.world.buildings.find(b => b.type === 'house');
      ps.stayX = heroHouse ? (heroHouse.tx + 1.5) * TILE_W : 210 * TILE_W;
      ps.stayY = heroHouse ? (heroHouse.ty + 3.4) * TILE_H : 152 * TILE_H;
      ps.x = ps.stayX + (Math.random() - 0.5) * 32;
      ps.y = ps.stayY + (Math.random() - 0.5) * 24;
      addFloatingText(player.x, player.y - 42, t('msg.pet_sent_home'), '#93c5fd');
    }
  } else {
    ps.x = player.x + 28; ps.y = player.y + 14;
    addFloatingText(player.x, player.y - 42, t('msg.pet_follow'), '#4ade80');
  }
  if (state.activePanel === 'pets') renderPetsAndMountsPanel();
  if (state.scene === 'interior' && typeof renderInteriorUi === 'function') renderInteriorUi();
}

function selectActiveMount(mountId) {
  if (!state.ownedMounts?.[mountId]) return;
  state.activeMount = mountId;
  SoundEngine.playJump();
  addFloatingText(player.x, player.y - 44, t('msg.mount_active', { name: t(`mount.${mountId}.name`) }), '#c4b5fd');
  updateHUD(); renderPetsAndMountsPanel();
}

// Кланы
const CLAN_CANDIDATES = [
  { id: 'c1', score: 2140 },
  { id: 'c2', score: 3180 },
  { id: 'c3', score: 1320 },
  { id: 'c4', score: 4250 },
  { id: 'c5', score: 890 }
];

function getClanMemberDisplayName(m) {
  if (!m) return '';
  if (m.id === 'me') return `${getHeroDisplayName()} 👑`;
  if (m.id && I18N[currentLang]?.[`rival.${m.id}.name`]) return t(`rival.${m.id}.name`);
  return m.name || '';
}

function renderClanPanel() {
  if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
    OnlineClient.renderOnlineClanPanel();
    return;
  }
  const box = document.getElementById('clanContentBox');
  if (!state.clan) {
    box.innerHTML = `
      <div class="tribes-hint">${t('panel.clan.create_hint')}</div>
      <div class="storage-col" style="gap:8px;">
        <label style="font-size:11px; font-weight:800;">${t('panel.clan.name_lbl')}</label>
        <input id="clanNameInp" class="clan-input" type="text" placeholder="${t('panel.clan.name_ph')}" maxlength="24">
        <label style="font-size:11px; font-weight:800;">${t('panel.clan.color_lbl')}</label>
        <div style="display:flex; gap:8px; align-items:center;">
          <input id="clanColorInp" type="color" value="#f59e0b" style="width:46px;height:32px;border:none;background:none;cursor:pointer;">
          <span style="font-size:10.5px; color:#cbd5e1;">${t('panel.clan.color_hint')}</span>
        </div>
        <label style="font-size:11px; font-weight:800;">${t('panel.clan.rating_lbl')}</label>
        <input id="clanMinRatingInp" class="clan-input" type="number" value="1000" min="0" step="100">
        <button class="dlg-btn gold" onclick="createNewClan()">${t('panel.clan.create_btn')}</button>
      </div>
    `;
  } else {
    const c = state.clan;
    const eligible = CLAN_CANDIDATES.filter(p => p.score >= c.minRating && !c.members.some(m => m.id === p.id));
    box.innerHTML = `
      <div class="referral-card" style="border-color:${c.color};">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="width:28px;height:36px;border-radius:4px;background:${c.color};border:2px solid #fff;flex-shrink:0;"></div>
            <div>
              <div style="font-size:14px; font-weight:900; color:#fff;">🚩 ${c.name}</div>
              <div style="font-size:10px; color:#cbd5e1;">${t('panel.clan.meta', { rating: c.minRating })}</div>
            </div>
          </div>
          <button class="tribe-btn red" onclick="SoundEngine.playClick(); state.clan=null; renderClanPanel(); saveGameProgress(false);">${t('panel.clan.disband')}</button>
        </div>
      </div>
      <div class="storage-col-head" style="color:#6ee7b7;">${t('panel.clan.members', { n: c.members.length })}</div>
      ${c.members.map(m => `<div class="lb-row"><span>${getClanMemberDisplayName(m)}</span><span style="color:#fde047;">⭐ ${m.score}</span></div>`).join('')}
      <div class="storage-col-head" style="color:#93c5fd; margin-top:6px;">${t('panel.clan.candidates', { rating: c.minRating })}</div>
      ${eligible.length === 0
        ? `<div style="font-size:11px; color:#a8a29e;">${t('panel.clan.no_candidates', { rating: c.minRating })}</div>`
        : eligible.map(p => `
          <div class="lb-row">
            <span>${t(`rival.${p.id}.name`)} <small style="color:#93c5fd;">(⭐ ${p.score})</small></span>
            <button class="transfer-btn" onclick="acceptClanMember('${p.id}')">${t('panel.clan.accept')}</button>
          </div>
        `).join('')}
    `;
  }
}

function createNewClan() {
  const name = (document.getElementById('clanNameInp')?.value || '').trim();
  const color = document.getElementById('clanColorInp')?.value || '#f59e0b';
  const minRating = Math.max(0, parseInt(document.getElementById('clanMinRatingInp')?.value, 10) || 0);
  if (!name) { addFloatingText(player.x, player.y - 40, t('msg.clan_need_name'), '#f87171'); return; }
  if (state.gold < 100) { addFloatingText(player.x, player.y - 40, t('msg.need_gold', { cost: 100 }), '#f87171'); return; }
  state.gold -= 100;
  state.clan = { name, color, minRating, members: [{ id: 'me', name: `${getHeroDisplayName()} 👑`, score: state.xp + 500 }] };
  SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 46, t('msg.clan_created', { name }), '#fde047');
  updateHUD(); renderClanPanel(); saveGameProgress(false);
}

function acceptClanMember(candId) {
  if (!state.clan) return;
  const p = CLAN_CANDIDATES.find(x => x.id === candId);
  if (!p) return;
  state.clan.members.push({ id: p.id, name: t(`rival.${p.id}.name`), score: p.score });
  SoundEngine.playJump();
  addFloatingText(player.x, player.y - 44, t('msg.clan_joined', { name: t(`rival.${p.id}.name`) }), '#4ade80');
  renderClanPanel(); saveGameProgress(false);
}

// =========================================================================
// 10. РЮКЗАК: ТОЛЬКО ИМЕЮЩИЕСЯ ПРЕДМЕТЫ, 1 ПРЕДМЕТ = 1 СЛОТ, МОРКОВЬ В РУКУ (п. 6)
// =========================================================================
function openBackpackPanel() {
  togglePanel('backpack');
}

function getAvailableBackpackItems() {
  const list = [];
  const addedKeys = new Set();

  // Строгий фильтр: в слоты быстрого доступа (1–7) разрешены ТОЛЬКО используемые в руках предметы!
  // (инструменты, оружие, лук и стрелы, все семена/саженцы, еда, аптечки и факелы)
  BASE_TOOLS_CATALOG.forEach(item => {
    if (!isAllowedInHotbar(item.id)) return;
    if (isHotbarItemOwned(item.id)) {
      list.push({ id: item.id, name: t(`tool.${item.id}`), icon: item.icon, count: item.countKey ? (state[item.countKey] || 0) : null });
      addedKeys.add(item.id);
      if (item.countKey) addedKeys.add(item.countKey);
    }
  });

  // Стрелы и вся готовая еда (разрешённые в HOTBAR_ALLOWED_IDS)
  STORABLE_KEYS.forEach(it => {
    const normId = normalizeHotbarItemId(it.key);
    if (!isAllowedInHotbar(normId) || addedKeys.has(normId) || addedKeys.has(it.key)) return;
    const val = state[it.key] || 0;
    if (val > 0) {
      list.push({ id: normId, name: getResName(it.key, true), icon: it.ico, count: val });
      addedKeys.add(normId);
      addedKeys.add(it.key);
    }
  });

  return list;
}

function renderBackpackPanel() {
  const slotsEl = document.getElementById('backpackSlots');
  const poolEl = document.getElementById('backpackPool');
  if (!slotsEl || !poolEl) return;

  slotsEl.innerHTML = state.hotbarConfig.map((tid, idx) => {
    const owned = tid && isHotbarItemOwned(tid);
    const sp = owned ? getHotbarItemSpec(tid) : { name: t('common.empty'), icon: '' };
    return `
      <div class="hot-slot ${state.cfgSlotSelected === idx ? 'active' : ''}" onclick="SoundEngine.playClick(); state.cfgSlotSelected=${idx}; renderBackpackPanel();">
        <span class="hot-key">${idx + 1}</span>
        ${sp.icon ? texIcon(sp.icon, 26) : '<span style="font-size:13px;opacity:0.4;">—</span>'}
        <span class="hot-name">${sp.name}</span>
      </div>
    `;
  }).join('') + `<button class="tribe-btn red" onclick="clearHotbarSlot()">${t('panel.backpack.clear', { n: state.cfgSlotSelected + 1 })}</button>`;

  const ownedList = getAvailableBackpackItems();
  poolEl.innerHTML = ownedList.map(item => {
    const inSlotIdx = state.hotbarConfig.indexOf(item.id);
    const badge = inSlotIdx !== -1
      ? `<span class="cost-chip" style="color:#4ade80;">${t('panel.backpack.in_slot', { n: inSlotIdx + 1 })}</span>`
      : `<span class="cost-chip">${t('panel.backpack.put_slot', { n: state.cfgSlotSelected + 1 })}</span>`;
    return `
      <div class="item-card ${inSlotIdx !== -1 ? 'selected' : ''}" onclick="assignHotbarSlot('${item.id}')">
        <div class="craft-big-icon">${texIcon(item.icon, 42)}</div>
        <div style="flex:1;">
          <div class="ic-title">${item.name}${item.count !== null ? ` (${item.count})` : ''}</div>
          <div class="ic-costs">${badge}</div>
        </div>
      </div>
    `;
  }).join('');
}

function clearHotbarSlot() {
  SoundEngine.playClick();
  state.hotbarConfig[state.cfgSlotSelected] = null;
  renderBackpackPanel();
  renderHotbarUI();
  saveGameProgress(false);
}

// 1 предмет = 1 слот: если предмет уже есть в другом слоте, меняем их местами (строго по фильтру!)
function assignHotbarSlot(itemId) {
  const normId = normalizeHotbarItemId(itemId);
  if (!isAllowedInHotbar(normId) || !isHotbarItemOwned(normId)) return;
  const targetIdx = state.cfgSlotSelected;
  const existingIdx = state.hotbarConfig.indexOf(normId);
  if (existingIdx !== -1 && existingIdx !== targetIdx) {
    const prevInTarget = state.hotbarConfig[targetIdx];
    state.hotbarConfig[existingIdx] = prevInTarget;
  }
  state.hotbarConfig[targetIdx] = normId;
  SoundEngine.playClick();
  renderBackpackPanel();
  renderHotbarUI();
  saveGameProgress(false);
}

// =========================================================================
// 11. ДИПЛОМАТИЯ ПЛЕМЁН, СТРОИТЕЛЬСТВО, КРАФТ (КРУПНЫЕ ИКОНКИ + НАЗВАНИЯ)
// =========================================================================
function renderTribesPanel() {
  const repInfo = getReputationInfo();
  const repBar = document.getElementById('reputationSummaryBar');
  if (repBar) repBar.innerHTML = t('rep.header', { label: repInfo.label, desc: repInfo.desc });

  const grid = document.getElementById('tribesListGrid');
  const now = Date.now();
  const disc = 1 - getSkillLevel('r_diplomacy') * 0.15;
  const giftCost = Math.round(35 * disc);
  const intrigueCost = Math.round(60 * disc);
  const enemyTargets = state.tribes.filter(tr => !tr.captured && tr.status !== 'ally');

  grid.innerHTML = state.tribes.map(tr => {
    const alive = state.tribeUnits.filter(u => u.tribeId === tr.id).length;
    const statusMap = {
      war: [t('tribe.status.war'), 'st-war'], neutral: [t('tribe.status.neutral'), 'st-neutral'],
      ally: [t('tribe.status.ally'), 'st-ally'], captured: [t('tribe.status.captured'), 'st-captured']
    };
    const [stText, stCls] = statusMap[tr.status] || statusMap.neutral;

    let actionsHtml = '';
    if (tr.captured) {
      const remSec = Math.max(0, Math.ceil(((tr.nextTributeAt || 0) - now) / 1000));
      actionsHtml = remSec === 0
        ? `<button class="tribe-btn green" onclick="collectTribeTribute('${tr.id}')">${t('tribe.tribute_btn')}</button>`
        : `<div style="font-size:10.5px; color:#93c5fd;">${t('tribe.tribute_wait', { time: formatDuration(remSec) })}</div>`;
    } else {
      actionsHtml += `<button class="tribe-btn green" onclick="tribeDiplomacyGift('${tr.id}')">${texIcon('present_icon', 14)} ${t('tribe.gift_btn', { cost: giftCost })}</button>`;
      if (tr.status !== 'war') {
        actionsHtml += `<button class="tribe-btn" onclick="tribeTrade('${tr.id}')">${texIcon('resource_exchange_icon', 14)} ${getTribeTradeLabel(tr)}</button>`;
        actionsHtml += `<button class="tribe-btn" onclick="tribeShareXp('${tr.id}')">${texIcon('experience_exchange_icon', 14)} ${t('tribe.xp_btn')}</button>`;
      }
      if (tr.status === 'ally' && enemyTargets.length > 0) {
        enemyTargets.forEach(et => {
          actionsHtml += `<button class="tribe-btn blue" onclick="launchJointAssault('${tr.id}', '${et.id}')">${t('tribe.joint_btn', { name: getTribeName(et) })}</button>`;
        });
      }
      const otherTribe = state.tribes.find(o => o.id !== tr.id && !o.captured);
      if (otherTribe) {
        actionsHtml += `<button class="tribe-btn purple" onclick="startTribeIntrigue('${tr.id}', '${otherTribe.id}')">${t('tribe.intrigue_btn', { name: getTribeName(otherTribe), cost: intrigueCost })}</button>`;
      }
      if (tr.status !== 'war') {
        actionsHtml += `<button class="tribe-btn red" onclick="declareTribeWar('${tr.id}')">${texIcon('declaration_war_icon', 14)} ${t('tribe.war_btn')}</button>`;
      } else {
        actionsHtml += `<button class="tribe-btn blue" onclick="sendGuardsAssault('${tr.id}')">${t('tribe.raid_btn')}</button>`;
      }
    }

    return `
      <div class="tribe-card">
        <div class="tribe-card-head">
          <div class="craft-big-icon">${texIcon(tr.campSprite, 44)}</div>
          <div style="flex:1;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
              <span class="ic-title">${getTribeName(tr)}</span>
              <span class="tribe-status-badge ${stCls}">${stText}</span>
            </div>
            <div class="ic-meta">${t('tribe.meta', { biome: getTribeBiome(tr), alive, wave: tr.captureWave || 1, rel: tr.relation })}</div>
          </div>
        </div>
        <div class="tribe-actions">${actionsHtml}</div>
      </div>
    `;
  }).join('');
}

function tribeDiplomacyGift(tribeId) {
  const tr = state.tribes.find(x => x.id === tribeId);
  const cost = Math.round(35 * (1 - getSkillLevel('r_diplomacy') * 0.15));
  if (!tr || state.gold < cost) { addFloatingText(player.x, player.y - 38, t('msg.need_gold', { cost }), '#f87171'); return; }
  state.gold -= cost;
  tr.relation = Math.min(100, tr.relation + 10);
  state.reputation = Math.min(100, (state.reputation || 0) + 5);
  if (tr.relation >= 60) tr.status = 'ally';
  else if (tr.relation >= -5) tr.status = 'neutral';
  SoundEngine.playClick();
  addFloatingText(player.x, player.y - 42, t('msg.tribe_rel', { name: getTribeName(tr), rel: tr.relation }), '#4ade80');
  updateHUD(); renderTribesPanel();
}

function tribeTrade(tribeId) {
  const tr = state.tribes.find(x => x.id === tribeId);
  if (!tr) return;
  const repMult = getReputationInfo().tradeMult;
  const wantAmt = Math.max(1, Math.round(tr.tradeOffer.wantAmt * repMult));
  if ((state[tr.tradeOffer.wantKey] || 0) < wantAmt) { addFloatingText(player.x, player.y - 38, t('msg.not_enough_res'), '#f87171'); return; }
  state[tr.tradeOffer.wantKey] -= wantAmt;
  state[tr.tradeOffer.giveKey] = (state[tr.tradeOffer.giveKey] || 0) + tr.tradeOffer.giveAmt;
  state.xp += 18; state.reputation = Math.min(100, (state.reputation || 0) + 3);
  syncPlayerLevel();
  tr.relation = Math.min(100, tr.relation + 5);
  if (tr.relation >= 60) tr.status = 'ally';
  SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 42, t('msg.trade_ok'), '#4ade80');
  updateHUD(); renderTribesPanel();
}

function tribeShareXp(tribeId) {
  const tr = state.tribes.find(x => x.id === tribeId);
  if (!tr || state.wood < 12) { addFloatingText(player.x, player.y - 38, t('msg.need_wood_12'), '#f87171'); return; }
  state.wood -= 12; state.xp += 25; syncPlayerLevel();
  tr.relation = Math.min(100, tr.relation + 6);
  if (tr.relation >= 60) tr.status = 'ally';
  SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 42, t('msg.xp_shared'), '#93c5fd');
  updateHUD(); renderTribesPanel();
}

function declareTribeWar(tribeId) {
  const tr = state.tribes.find(x => x.id === tribeId);
  if (!tr) return;
  tr.status = 'war'; tr.relation = -65;
  state.reputation = Math.max(-100, (state.reputation || 0) - 10);
  SoundEngine.playAlert();
  addFloatingText(player.x, player.y - 42, t('msg.war_started', { name: getTribeName(tr) }), '#ef4444');
  triggerTribeCoalitionCheck(tribeId);
  renderTribesPanel();
}

function launchJointAssault(allyId, targetId) {
  const ally = state.tribes.find(x => x.id === allyId);
  const target = state.tribes.find(x => x.id === targetId);
  if (!ally || !target) return;
  target.status = 'war'; target.relation = -75;
  let sent = 0;
  state.tribeUnits.forEach(u => {
    if (u.tribeId === allyId && !u.isBoss && sent < 8) { u.roleMode = 'assault'; u.targetTribeId = targetId; u.navPath = null; sent++; }
  });
  sendGuardsAssault(targetId);
  SoundEngine.playAlert();
  addFloatingText(player.x, player.y - 48, t('msg.joint_attack', { ally: getTribeName(ally), target: getTribeName(target) }), '#38bdf8');
}

function sendGuardsAssault(targetId) {
  const target = state.tribes.find(x => x.id === targetId);
  if (!target) return;
  const now = Date.now();
  let sent = 0;
  state.cityGuards.forEach(g => {
    if ((g.recoveringUntil || 0) <= now && g.selectedForRaid !== false) {
      g.assaultTargetTribeId = targetId;
      g.navPath = null;
      g.navPathTimer = 0;
      sent++;
    }
  });
  togglePanel(null);
  if (sent > 0) SoundEngine.playAlert();
  addFloatingText(player.x, player.y - 46, sent > 0 ? t('msg.raid_sent', { sent }) : t('msg.raid_none'), sent > 0 ? '#6ee7b7' : '#f87171');
}

function collectTribeTribute(tribeId) {
  const tr = state.tribes.find(x => x.id === tribeId);
  if (!tr || !tr.captured || Date.now() < (tr.nextTributeAt || 0)) return;
  if (!state.chestStorage['b_loot_storage']) state.chestStorage['b_loot_storage'] = {};
  const bag = state.chestStorage['b_loot_storage'];
  const tMult = getReputationInfo().tributeMult;
  Object.entries(tr.tribute).forEach(([k, v]) => { bag[k] = (bag[k] || 0) + Math.round(v * tMult); });
  tr.nextTributeAt = Date.now() + 12 * 3600 * 1000;
  SoundEngine.playJump();
  addFloatingText(player.x, player.y - 46, t('msg.tribute_got', { name: getTribeName(tr) }), '#93c5fd');
  renderTribesPanel(); saveGameProgress(false);
}

// Строительство (мост автоматически удаляет кувшинки под собой — п. 10; в Шахте строительство СТРОГО запрещено!)
function openBuildCatalog() {
  if (typeof isMineScene === 'function' && isMineScene()) {
    if (typeof showGameToast === 'function') showGameToast(t('mine.build_blocked'), 'warn', '⛏️');
    else addFloatingText(player.x, player.y - 44, t('mine.build_blocked'), '#f87171');
    return;
  }
  resetMovementInputs();
  state.buildModeActive = true;
  state.buildSubMode = 'build';
  togglePanel('build');
  updateBuildFloatBar();
}

function selectBlueprintForBuild(bpId) {
  const bp = BUILDINGS_CATALOG[bpId];
  if (!bp) return;
  const fLv = getFurnaceLevel();
  if (bp.minFurnaceLv && fLv < bp.minFurnaceLv) {
    addFloatingText(player.x, player.y - 44, t('msg.need_furnace_lv', { lv: bp.minFurnaceLv }), '#f87171');
    return;
  }
  if (bp.uniqueLimit && scenes.world.buildings.filter(b => b.type === bpId).length >= bp.uniqueLimit) {
    addFloatingText(player.x, player.y - 44, t('panel.stars.owned'), '#fbbf24');
    return;
  }
  state.selectedBlueprint = bpId;
  state.buildSubMode = 'build';
  state.buildModeActive = true;
  state.activePanel = null;
  document.getElementById('buildPanel').classList.remove('open');
  syncPanelBackdrop();
  SoundEngine.playClick();
  updateBuildFloatBar();
}

function activateBuildActionMode(mode) {
  state.buildSubMode = mode;
  state.movingBuilding = null;
  state.buildModeActive = true;
  state.activePanel = null;
  document.getElementById('buildPanel').classList.remove('open');
  syncPanelBackdrop();
  SoundEngine.playClick();
  updateBuildFloatBar();
}

function exitBuildMode() {
  SoundEngine.playClick();
  state.buildModeActive = false;
  state.movingBuilding = null;
  if (state.activePanel === 'build') togglePanel(null);
  syncPanelBackdrop();
  updateBuildFloatBar();
}

function updateBuildFloatBar() {
  const bar = document.getElementById('buildFloatBar');
  const lbl = document.getElementById('buildFloatLabel');
  if (!bar) return;
  const show = state.buildModeActive && state.activePanel !== 'build';
  bar.classList.toggle('show', show);
  if (show && lbl) {
    if (state.buildSubMode === 'move') lbl.textContent = state.movingBuilding ? t('buildbar.move_place') : t('buildbar.move_pick');
    else if (state.buildSubMode === 'demolish') lbl.textContent = t('buildbar.demolish');
    else lbl.textContent = t('buildbar.placing', { name: getBuildingName(state.selectedBlueprint) });
  }
}

function renderBuildGrid() {
  const g = document.getElementById('buildCatalogGrid');
  const fLv = getFurnaceLevel();
  const buildable = Object.values(BUILDINGS_CATALOG).filter(b => {
    if (b.requiresUnlock && !state.unlockedDecors?.[b.requiresUnlock]) return false;
    return !b.hiddenInBuild || (b.outpostBuildable && fLv >= (b.minFurnaceLv || 1));
  });
  g.innerHTML = buildable.map(b => {
    const lockedLv = Boolean(b.minFurnaceLv && fLv < b.minFurnaceLv);
    const alreadyBuilt = Boolean(b.uniqueLimit && scenes.world.buildings.filter(x => x.type === b.id).length >= b.uniqueLimit);
    const badgeHtml = alreadyBuilt
      ? `<span class="star-owned-badge" style="margin-top:4px; display:inline-block;">✅ ${t('panel.stars.owned')}</span>`
      : (lockedLv ? `<span class="unlock-badge locked" style="margin-top:4px; display:inline-block;">🔒 ${t('panel.base.need_furnace_lv', { lv: b.minFurnaceLv })}</span>` : '');
    return `
      <div class="item-card ${state.selectedBlueprint === b.id ? 'selected' : ''} ${(lockedLv || alreadyBuilt) ? 'locked-card' : ''}" onclick="selectBlueprintForBuild('${b.id}')">
        <div class="craft-big-icon">${texIcon(b.sprite, 46)}</div>
        <div style="flex:1;">
          <div class="ic-title">${getBuildingName(b.id)}</div>
          <div class="ic-meta">${getBuildingDesc(b.id)}</div>
          <div class="ic-costs">${formatCosts(b.cost)}</div>
          ${badgeHtml}
        </div>
      </div>
    `;
  }).join('');
}

function setBuildSubMode(mode) {
  SoundEngine.playClick();
  state.buildSubMode = mode; state.movingBuilding = null;
  ['build', 'move', 'demolish'].forEach(m => {
    const el = document.getElementById(`bTab-${m}`);
    if (el) el.classList.toggle('active', m === mode);
  });
}

function drawBuildPreview25D() {
  const { tx, ty } = state.hoverTile;
  ctx.save();
  if (state.buildSubMode === 'build') {
    const bp = BUILDINGS_CATALOG[state.selectedBlueprint];
    const check = canPlaceBuildingStrict(tx, ty, bp.w, bp.h, null, Boolean(bp.isBridge), Boolean(bp.isRail));
    ctx.fillStyle = check.ok ? 'rgba(16, 185, 129, 0.36)' : 'rgba(239, 68, 68, 0.45)';
    ctx.fillRect(tx * TILE_W, ty * TILE_H, bp.w * TILE_W, bp.h * TILE_H);
    if (!bp.isFloor && !bp.isRail) drawBuildingSprite({ type: bp.id, dir: state.fenceDir, tx, ty, w: bp.w, h: bp.h }, true);
  } else if (state.buildSubMode === 'move' && state.movingBuilding) {
    const b = state.movingBuilding;
    const bp = BUILDINGS_CATALOG[b.type];
    const check = canPlaceBuildingStrict(tx, ty, b.w, b.h, b.uid, Boolean(bp?.isBridge));
    ctx.fillStyle = check.ok ? 'rgba(59, 130, 246, 0.36)' : 'rgba(239, 68, 68, 0.45)';
    ctx.fillRect(tx * TILE_W, ty * TILE_H, b.w * TILE_W, b.h * TILE_H);
    drawBuildingSprite({ ...b, tx, ty }, true);
  }
  ctx.restore();
}

function pushPlayerOutOfBuilding(b) {
  if (!b || state.scene !== 'world') return;
  const x1 = b.tx * TILE_W - 8;
  const y1 = b.ty * TILE_H - 8;
  const x2 = (b.tx + (b.w || 1)) * TILE_W + 8;
  const y2 = (b.ty + (b.h || 1)) * TILE_H + 8;
  if (player.x >= x1 && player.x <= x2 && player.y >= y1 && player.y <= y2) {
    // Выталкиваем игрока к ближайшей свободной границе (предпочтительно к двери снизу)
    const candidates = [
      { x: (b.tx + (b.w || 1) / 2) * TILE_W, y: (b.ty + (b.h || 1) + 0.75) * TILE_H },
      { x: (b.tx - 0.75) * TILE_W, y: (b.ty + (b.h || 1) / 2) * TILE_H },
      { x: (b.tx + (b.w || 1) + 0.75) * TILE_W, y: (b.ty + (b.h || 1) / 2) * TILE_H },
      { x: (b.tx + (b.w || 1) / 2) * TILE_W, y: (b.ty - 0.75) * TILE_H }
    ];
    for (const c of candidates) {
      if (typeof isPointBlocked !== 'function' || !isPointBlocked(c.x, c.y, player.radius, false, false)) {
        player.x = c.x;
        player.y = c.y;
        return;
      }
    }
    player.x = candidates[0].x;
    player.y = candidates[0].y;
  }
}

function handleBuildMapTap(tx, ty) {
  if (typeof isMineScene === 'function' && isMineScene()) {
    exitBuildMode();
    if (typeof showGameToast === 'function') showGameToast(t('mine.build_blocked'), 'warn', '⛏️');
    return;
  }
  const cur = curSceneData();
  if (state.buildSubMode === 'move') {
    if (!state.movingBuilding) {
      const found = cur.buildings.find(b => !b.tribeId && b.type !== 'ancient_altar' && tx >= b.tx && tx < b.tx + b.w && ty >= b.ty && ty < b.ty + b.h);
      if (found) { state.movingBuilding = found; updateBuildFloatBar(); }
    } else {
      const b = state.movingBuilding;
      const bp = BUILDINGS_CATALOG[b.type];
      const check = canPlaceBuildingStrict(tx, ty, b.w, b.h, b.uid, Boolean(bp?.isBridge));
      if (!check.ok) { addFloatingText(tx * TILE_W, ty * TILE_H, check.reason, '#f87171'); return; }
      b.tx = tx; b.ty = ty;
      if (bp?.isBridge) clearLilyPadsInRect(tx, ty, b.w, b.h);
      pushPlayerOutOfBuilding(b);
      state.movingBuilding = null; updateBuildFloatBar();
      SoundEngine.playBuild(); addFloatingText(tx * TILE_W, ty * TILE_H, t('msg.moved'), '#60a5fa');
    }
    return;
  }

  if (state.buildSubMode === 'demolish') {
    if (cur.rails && cur.rails[`${tx},${ty}`]) {
      delete cur.rails[`${tx},${ty}`]; invalidateTileChunk(tx, ty);
      state.iron += 1; SoundEngine.playBuild(); updateHUD(); return;
    }
    const idx = cur.buildings.findIndex(b => !b.tribeId && !BUILDINGS_CATALOG[b.type]?.survivalBase && b.type !== 'elevator_pad' && b.type !== 'ancient_altar' && b.type !== 'mine_entrance' && tx >= b.tx && tx < b.tx + b.w && ty >= b.ty && ty < b.ty + b.h);
    if (idx !== -1) {
      cur.buildings.splice(idx, 1); state.wood += 2;
      SoundEngine.playBuild(); updateHUD();
    }
    return;
  }

  const bp = BUILDINGS_CATALOG[state.selectedBlueprint];
  const fLv = getFurnaceLevel();
  if (bp.minFurnaceLv && fLv < bp.minFurnaceLv) {
    addFloatingText(tx * TILE_W, ty * TILE_H, t('msg.need_furnace_lv', { lv: bp.minFurnaceLv }), '#f87171');
    return;
  }
  if (bp.uniqueLimit && cur.buildings.filter(b => b.type === bp.id).length >= bp.uniqueLimit) {
    addFloatingText(tx * TILE_W, ty * TILE_H, t('panel.stars.owned'), '#fbbf24');
    return;
  }
  if (!bp.isFloor) {
    const check = canPlaceBuildingStrict(tx, ty, bp.w, bp.h, null, Boolean(bp.isBridge), Boolean(bp.isRail));
    if (!check.ok) { addFloatingText(tx * TILE_W, ty * TILE_H, check.reason, '#f87171'); return; }
  }
  const missBuild = typeof getFirstMissingResourceSmart === 'function' ? getFirstMissingResourceSmart(bp.cost) : null;
  if (missBuild) { addFloatingText(tx * TILE_W, ty * TILE_H, t('msg.missing_res', { name: getResName(missBuild) }), '#f87171'); return; }
  if (typeof consumeResourcesSmart === 'function') consumeResourcesSmart(bp.cost);
  else for (const [k, v] of Object.entries(bp.cost)) state[k] -= v;

  if (bp.isFloor) {
    if (cur.ground[ty]) { cur.ground[ty][tx] = 1; invalidateTileChunk(tx, ty); }
  } else if (bp.isRail) {
    if (!cur.rails) cur.rails = {};
    cur.rails[`${tx},${ty}`] = true;
    invalidateTileChunk(tx, ty);
    addFloatingText(tx * TILE_W, ty * TILE_H - 12, t('msg.rails_placed'), '#fde047');
  } else {
    const newUid = bp.id === 'loot_storage' ? 'b_loot_storage' : ('b_' + Date.now());
    if (bp.id === 'chest_box' || bp.id === 'loot_storage') {
      if (!state.chestStorage[newUid]) state.chestStorage[newUid] = {};
    }
    if (bp.isBridge) clearLilyPadsInRect(tx, ty, bp.w, bp.h);
    const isFence = bp.id === 'fence' || bp.id === 'stone_wall' || bp.id === 'green_fence';
    const createdBld = {
      uid: newUid, type: bp.id, level: 1, isPlayerOwned: true,
      dir: (isFence || bp.isBridge) ? state.fenceDir : undefined,
      tx, ty, w: bp.w, h: bp.h, label: (isFence || bp.isBridge) ? '' : getBuildingName(bp.id)
    };
    cur.buildings.push(createdBld);
    if (!bp.isBridge && !bp.isFloor && !bp.isRail) pushPlayerOutOfBuilding(createdBld);
  }
  SoundEngine.playBuild(); updateHUD(); saveGameProgress(false);
}

// =========================================================================
// ЕДИНЫЕ ХАБЫ: ЗДАНИЕ «КЛАН» (Клан / PvP / Босс / Цитадель) И «НАГРАДЫ И ПРОПУСК»
// =========================================================================
function openClanHub(tab = 'clan') {
  state.clanHubTab = ['clan', 'pvp', 'boss', 'citadel'].includes(tab) ? tab : 'clan';
  if (state.activePanel !== 'clanHub') {
    togglePanel('clanHub');
  } else {
    switchClanHubTab(state.clanHubTab);
  }
}

function switchClanHubTab(tab = 'clan') {
  state.clanHubTab = ['clan', 'pvp', 'boss', 'citadel'].includes(tab) ? tab : 'clan';
  SoundEngine.playClick();
  document.querySelectorAll('#clanHubPanel .clanhub-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === state.clanHubTab);
  });
  ['clan', 'pvp', 'boss', 'citadel'].forEach(k => {
    const pane = document.getElementById(`clanHubPane-${k}`);
    if (pane) pane.style.display = state.clanHubTab === k ? 'block' : 'none';
  });
  if (state.clanHubTab === 'clan') {
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) OnlineClient.refreshMyClan();
    renderClanPanel();
  } else if (state.clanHubTab === 'pvp' && typeof OnlineClient !== 'undefined') {
    OnlineClient.refreshPvpData(); OnlineClient.renderPvpWarsPanel();
  } else if (state.clanHubTab === 'boss' && typeof OnlineClient !== 'undefined') {
    OnlineClient.refreshBoss(); OnlineClient.renderWorldBossPanel();
  } else if (state.clanHubTab === 'citadel' && typeof EndgameSystem !== 'undefined') {
    EndgameSystem.refreshCitadel();
  }
}

function openRewardsHub(tab = 'daily') {
  state.rewardsHubTab = tab === 'pass' ? 'pass' : 'daily';
  if (state.activePanel !== 'rewards') {
    togglePanel('rewards');
  } else {
    switchRewardsHubTab(state.rewardsHubTab);
  }
}

function switchRewardsHubTab(tab = 'daily') {
  state.rewardsHubTab = tab === 'pass' ? 'pass' : 'daily';
  SoundEngine.playClick();
  document.querySelectorAll('#rewardsPanel .rewards-hub-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === state.rewardsHubTab);
  });
  const dailyPane = document.getElementById('rewardsPane-daily');
  const passPane = document.getElementById('rewardsPane-pass');
  if (dailyPane) dailyPane.style.display = state.rewardsHubTab === 'daily' ? 'block' : 'none';
  if (passPane) passPane.style.display = state.rewardsHubTab === 'pass' ? 'block' : 'none';
  if (state.rewardsHubTab === 'daily') {
    renderDailyPanel();
  } else if (typeof OnlineClient !== 'undefined') {
    OnlineClient.refreshPass(); OnlineClient.renderPassPanel();
  }
}

function togglePanel(name) {
  // Прозрачное перенаправление объединённых окон
  if (name === 'clan' || name === 'pvp' || name === 'boss' || name === 'citadel') {
    state.clanHubTab = name;
    name = 'clanHub';
  } else if (name === 'daily' || name === 'pass') {
    state.rewardsHubTab = name;
    name = 'rewards';
  } else if (name === 'friends') {
    if (typeof SocialCoop !== 'undefined') SocialCoop.activeCoopTab = 'friends';
    name = 'coop';
  }

  if (name !== null && name !== 'fishing') {
    resetMovementInputs();
    document.getElementById('chestModal')?.classList.remove('open');
  }
  if (name !== 'build') state.buildModeActive = false;
  state.listeningKeybind = null;
  const nextPanel = state.activePanel === name ? null : name;
  state.activePanel = nextPanel;
  if (nextPanel) SoundEngine.playMenuOpen();
  else SoundEngine.playClick();

  if (state.activePanel !== 'base' && typeof SoundManager !== 'undefined') {
    SoundManager.stopLoopSfx('furnace', 110);
  }

  const panels = ['base', 'tech', 'alchemy', 'market', 'collector', 'news', 'admin', 'clanHub', 'rewards', 'coop', 'rules', 'craft', 'build', 'war', 'workers', 'elevator', 'menu', 'stars', 'altar', 'social', 'skills', 'pets', 'backpack', 'fishing'];
  panels.forEach(p => {
    const el = document.getElementById(`${p}Panel`);
    if (el) el.classList.toggle('open', state.activePanel === p);
  });
  ['Base', 'Tech', 'ClanHub', 'Rewards', 'Coop', 'Rules', 'Craft', 'Build', 'War', 'Menu', 'Stars', 'Social', 'Pets'].forEach(btn => {
    const el = document.getElementById(`btn${btn}`);
    if (el) el.classList.toggle('active', state.activePanel === btn.charAt(0).toLowerCase() + btn.slice(1));
  });
  updateBuildFloatBar();
  if (typeof syncPanelBackdrop === 'function') syncPanelBackdrop();

  if (state.activePanel === 'base') { preloadBaseUiSprites(); renderBasePanel(); }
  if (state.activePanel === 'coop' && typeof SocialCoop !== 'undefined') SocialCoop.switchCoopTab(SocialCoop.activeCoopTab || 'room');
  if (state.activePanel === 'clanHub') switchClanHubTab(state.clanHubTab || 'clan');
  if (state.activePanel === 'rewards') switchRewardsHubTab(state.rewardsHubTab || 'daily');
  if (state.activePanel === 'rules' && typeof renderRulesPanel === 'function') renderRulesPanel();
  if (state.activePanel === 'tech' && typeof EndgameSystem !== 'undefined') EndgameSystem.refreshTechPanel();
  if (state.activePanel === 'alchemy' && typeof renderAlchemyPanel === 'function') renderAlchemyPanel();
  if (state.activePanel === 'market' && typeof ValleyMarket !== 'undefined') ValleyMarket.render();
  if (state.activePanel === 'collector' && typeof ValleyCoinsEconomy !== 'undefined') ValleyCoinsEconomy.renderCollectorPanel();
  if (typeof SoundManager !== 'undefined') SoundManager.syncSceneBgm();
  if (state.activePanel === 'build') renderBuildGrid();
  if (state.activePanel === 'craft') renderCraftGrid();
  if (state.activePanel === 'war') { preloadBaseUiSprites(); switchWarTab(state.activeWarTab || 'army'); }
  if (state.activePanel === 'workers') renderWorkersPanel();
  if (state.activePanel === 'stars') renderStarsPanel();
  if (state.activePanel === 'altar') renderAltarPanel();
  if (state.activePanel === 'social') renderSocialPanel();
  if (state.activePanel === 'skills') renderSkillsPanel();
  if (state.activePanel === 'pets') renderPetsAndMountsPanel();
  if (state.activePanel === 'backpack') renderBackpackPanel();
  if (state.activePanel === 'menu') {
    updateSoundButtonsUI();
    updateDifficultyButtonsUI();
    updateGraphicsButtonsUI();
    applyStaticDomTranslations();
    renderKeybindsMenu();
    if (typeof OnlineClient !== 'undefined') {
      OnlineClient.updatePushToggleUI();
      OnlineClient.renderDevAccountBox();
    }
  }
  if (state.activePanel === 'elevator') renderElevatorList();
}

// Пункт 4: крупная иконка + СЛОВАМИ название каждого материала для крафта и стройки!
function formatCosts(costObj) {
  const entries = Object.entries(costObj).filter(([, v]) => v > 0);
  if (!entries.length) return `<span class="cost-chip">${t('common.free')}</span>`;
  return entries.map(([k, v]) => {
    const avail = typeof getAvailableResourceCount === 'function' ? getAvailableResourceCount(k) : (state[k] || 0);
    const has = avail >= v;
    const label = getResName(k);
    const col = has ? '#a7f3d0' : '#fca5a5';
    const srcHint = typeof getResourceSourceHint === 'function' ? getResourceSourceHint(k) : '';
    return `<span class="cost-chip" style="color:${col};" title="${srcHint}">${texIcon(k, 18)} ${label}: <b>${v}</b></span>`;
  }).join('');
}

function filterCraftCat(cat) {
  SoundEngine.playClick();
  state.craftCategory = cat;
  ['all', 'tools', 'blocks', 'surv'].forEach(c => {
    const el = document.getElementById(`cTab-${c}`);
    if (el) el.classList.toggle('active', c === cat);
  });
  renderCraftGrid();
}

function renderCraftGrid() {
  const g = document.getElementById('craftCatalogGrid');
  const list = CRAFT_RECIPES.filter(r => state.craftCategory === 'all' || r.cat === state.craftCategory);
  g.innerHTML = list.map(r => {
    const alreadyOwned = Boolean(r.oneTimeUpgrade && state.upgrades?.[r.oneTimeUpgrade]);
    return `
      <div class="item-card ${alreadyOwned ? 'locked-card' : ''}" onclick="${alreadyOwned ? '' : `craftItem('${r.id}')`}">
        <div class="craft-big-icon">${texIcon(r.icon, 46)}</div>
        <div style="flex:1;">
          <div class="ic-title">${t(`craft.${r.id}.name`)} ${alreadyOwned ? `<span style="color:#4ade80; font-size:11px;">✅ ${t('panel.stars.owned')}</span>` : ''}</div>
          <div class="ic-meta">${t(`craft.${r.id}.desc`)}</div>
          <div class="ic-costs">${alreadyOwned ? `<span class="cost-chip" style="color:#4ade80;">✅ ${t('panel.stars.owned')}</span>` : formatCosts(r.cost)}</div>
        </div>
      </div>
    `;
  }).join('');
}

function craftItem(id) {
  const rec = CRAFT_RECIPES.find(r => r.id === id);
  if (!rec) return;
  if (rec.oneTimeUpgrade && state.upgrades?.[rec.oneTimeUpgrade]) {
    addFloatingText(player.x, player.y - 40, t('panel.stars.owned'), '#fbbf24');
    return;
  }
  const miss = typeof getFirstMissingResourceSmart === 'function' ? getFirstMissingResourceSmart(rec.cost) : null;
  if (miss) {
    addFloatingText(player.x, player.y - 40, t('msg.missing_res', { name: getResName(miss) }), '#f87171');
    return;
  }
  if (typeof consumeResourcesSmart === 'function') consumeResourcesSmart(rec.cost);
  else for (const [k, v] of Object.entries(rec.cost)) state[k] -= v;

  if (rec.oneTimeUpgrade) {
    if (!state.upgrades) state.upgrades = {};
    state.upgrades[rec.oneTimeUpgrade] = true;
  }
  if (rec.give) for (const [k, v] of Object.entries(rec.give)) state[k] = (state[k] || 0) + v;
  if (rec.upgrade) {
    if (rec.upgrade.key === 'allTools') {
      state.axeTier = Math.max(state.axeTier, rec.upgrade.val);
      state.pickTier = Math.max(state.pickTier, rec.upgrade.val);
      state.swordTier = Math.max(state.swordTier, rec.upgrade.val);
    } else {
      state[rec.upgrade.key] = rec.upgrade.val;
    }
  }
  if (rec.armorUnlock) {
    if (!state.ownedArmors) state.ownedArmors = {};
    state.ownedArmors[rec.armorUnlock] = true;
    state.equippedArmor = rec.armorUnlock;
    if (typeof PaperDollRenderer !== 'undefined') PaperDollRenderer.equipSlot('armor', rec.armorUnlock);
  }
  if (rec.helmetUnlock) {
    if (!state.ownedHelmets) state.ownedHelmets = {};
    state.ownedHelmets[rec.helmetUnlock] = true;
    state.equippedHelmet = rec.helmetUnlock;
    if (typeof PaperDollRenderer !== 'undefined') PaperDollRenderer.equipSlot('helmet', rec.helmetUnlock);
  }
  if (rec.horseArmorUnlock) {
    if (!state.ownedHorseArmors) state.ownedHorseArmors = {};
    state.ownedHorseArmors[rec.horseArmorUnlock] = true;
    state.equippedHorseArmor = rec.horseArmorUnlock;
    if (typeof PaperDollRenderer !== 'undefined') PaperDollRenderer.equipSlot('horseArmor', rec.horseArmorUnlock);
  }
  if (rec.mountUnlock) { state.ownedMounts[rec.mountUnlock] = true; state.activeMount = rec.mountUnlock; }
  SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 46, t('msg.crafted', { name: t(`craft.${rec.id}.name`) }), '#4ade80');
  updateHUD();
  if (state.activePanel === 'craft') renderCraftGrid();
  saveGameProgress(false);
}

// Инвентарь (только имеющиеся предметы! Лук и Стрелы разделены — п. 6)
function equipArmor(tier) {
  if (tier !== 'none' && !state.ownedArmors?.[tier]) return;
  state.equippedArmor = tier; SoundEngine.playHitStone();
  addFloatingText(player.x, player.y - 42, t('msg.armor_equipped', { name: t(`armor.${tier}`) }), '#38bdf8');
  updateHUD(); renderChestAndInventoryUI();
}

function eatFoodItem(key) {
  if (key === 'food_hearty_stew' || key === 'food_berry_pie') {
    if (typeof usePotionOrConsumable === 'function') usePotionOrConsumable(key);
    return;
  }
  if ((state[key] || 0) <= 0) return;
  state[key]--;
  const now = Date.now(), fiveMin = 5 * 60 * 1000, maxHp = getPlayerMaxHp();
  if (key === 'cookedFish') { state.food = Math.min(100, state.food + 55); state.hp = Math.min(maxHp, state.hp + 35); state.activeBuffs.speedUntil = now + fiveMin; addFloatingText(player.x, player.y - 46, t('msg.eat_fish'), '#4ade80'); }
  else if (key === 'strawberryPie') { state.food = Math.min(100, state.food + 40); state.activeBuffs.speedUntil = now + fiveMin; addFloatingText(player.x, player.y - 46, t('msg.eat_pie'), '#4ade80'); }
  else if (key === 'pumpkinSoup') { state.food = Math.min(100, state.food + 45); state.activeBuffs.shieldUntil = now + fiveMin; addFloatingText(player.x, player.y - 46, t('msg.eat_soup'), '#38bdf8'); }
  else if (key === 'meatCarrots') { state.food = Math.min(100, state.food + 50); state.hp = Math.min(maxHp, state.hp + 25); state.activeBuffs.miningUntil = now + fiveMin; addFloatingText(player.x, player.y - 46, t('msg.eat_meat_car'), '#fde047'); }
  else if (key === 'cheese') { state.food = Math.min(100, state.food + 50); state.hp = Math.min(maxHp, state.hp + 15); addFloatingText(player.x, player.y - 44, t('msg.eat_cheese'), '#fde047'); }
  else if (key === 'cookedMeat') { state.food = Math.min(100, state.food + 45); state.hp = Math.min(maxHp, state.hp + 20); addFloatingText(player.x, player.y - 44, t('msg.eat_steak'), '#4ade80'); }
  else if (key === 'bread') { state.food = Math.min(100, state.food + 35); state.hp = Math.min(maxHp, state.hp + 15); addFloatingText(player.x, player.y - 44, t('msg.eat_bread'), '#4ade80'); }
  if (typeof SoundManager !== 'undefined' && SoundManager.playSfx('eat', 90)) {} else SoundEngine.playJump();
  updateHUD(); renderChestAndInventoryUI();
}

let activeChestMeta = null;

function refreshChestModalLocalization() {
  if (!state.activeChestUid) {
    document.getElementById('chestModalTitle').textContent = t('panel.chest.inv_title');
    document.getElementById('chestColTitle').textContent = t('panel.chest.storage_hint_head');
  } else {
    const title = activeChestMeta ? getBuildingName(activeChestMeta) : t('bld.chest_box.name');
    document.getElementById('chestModalTitle').textContent = `📦 ${title}`;
    document.getElementById('chestColTitle').textContent = t('panel.chest.contents', { title });
  }
  renderChestAndInventoryUI();
}

function syncPanelBackdrop() {
  const bd = document.getElementById('panelBackdrop');
  if (!bd) return;
  const chestOpen = Boolean(document.getElementById('chestModal')?.classList.contains('open'));
  const anyOpen = chestOpen || Boolean(state.activePanel && state.activePanel !== 'fishing');
  bd.classList.toggle('open', anyOpen);
}

function closeActiveOverlayOnBackdrop() {
  const chestEl = document.getElementById('chestModal');
  if (chestEl && chestEl.classList.contains('open')) {
    closeChestModal();
  }
  if (state.activePanel) {
    togglePanel(null);
  }
  syncPanelBackdrop();
}

function openInventoryModal() {
  if (state.activePanel) togglePanel(null);
  resetMovementInputs(); SoundEngine.playMenuOpen();
  state.activeChestUid = null; activeChestMeta = null;
  document.getElementById('btnTakeAllChest').style.display = 'none';
  refreshChestModalLocalization();
  document.getElementById('chestModal').classList.add('open');
  syncPanelBackdrop();
}

function openChestModal(chestUid, storageObjOrTitle = null) {
  if (state.activePanel) togglePanel(null);
  resetMovementInputs(); SoundEngine.playMenuOpen();
  state.activeChestUid = chestUid;
  activeChestMeta = (storageObjOrTitle && typeof storageObjOrTitle === 'object') ? storageObjOrTitle : null;
  if (!state.chestStorage[chestUid]) state.chestStorage[chestUid] = {};
  document.getElementById('btnTakeAllChest').style.display = 'inline-flex';
  refreshChestModalLocalization();
  document.getElementById('chestModal').classList.add('open');
  syncPanelBackdrop();
}

function closeChestModal() {
  SoundEngine.playClick();
  document.getElementById('chestModal').classList.remove('open');
  syncPanelBackdrop();
}

function renderChestAndInventoryUI() {
  document.getElementById('xpValText').textContent = state.xp;
  const rtEl = document.getElementById('rulerTitleText');
  if (rtEl) rtEl.textContent = getRulerTitleText();

  const strip = document.getElementById('armorEquipStrip');
  if (strip) {
    const ownedArmors = ['none', 'leather', 'iron', 'obsidian', 'mithril'].filter(tier => tier === 'none' || Boolean(state.ownedArmors?.[tier]));
    const ownedHelmets = ['none', 'leather', 'iron', 'mithril'].filter(tier => tier === 'none' || Boolean(state.ownedHelmets?.[tier]));
    const ownedHorseArmors = ['none', 'iron', 'mithril'].filter(tier => tier === 'none' || Boolean(state.ownedHorseArmors?.[tier]));
    const horseSkins = Array.isArray(state.unlockedHorseSkins) && state.unlockedHorseSkins.length ? state.unlockedHorseSkins : ['default'];

    strip.innerHTML = `
      <div class="paper-doll-preview-box">
        <canvas id="paperDollPreviewCanvas" width="280" height="128"></canvas>
        <div class="paper-doll-controls">
          <div class="pd-row">
            <span class="pd-lbl">${t('panel.chest.armor_lbl')}</span>
            ${ownedArmors.map(tier => {
              const active = (state.equippedArmor || 'none') === tier;
              const spec = ARMOR_SPECS[tier] || ARMOR_SPECS.none;
              return `<button class="sub-tab ${active ? 'active' : ''}" onclick="PaperDollRenderer.equipSlot('armor','${tier}')">${tier !== 'none' ? texIcon(spec.icon, 15) : ''} ${t(`armor.${tier}_short`)}</button>`;
            }).join('')}
          </div>
          <div class="pd-row">
            <span class="pd-lbl">🪖 ${t('v18.helmet_lbl')}</span>
            ${ownedHelmets.map(tier => {
              const active = (state.equippedHelmet || 'none') === tier;
              const ico = tier === 'none' ? '' : texIcon(`equip_helmet_${tier}`, 15);
              return `<button class="sub-tab ${active ? 'active' : ''}" onclick="PaperDollRenderer.equipSlot('helmet','${tier}')">${ico} ${t(`armor.${tier}_short`)}</button>`;
            }).join('')}
          </div>
          <div class="pd-row">
            <span class="pd-lbl">🐎 ${t('v18.horse_skin_lbl')}</span>
            ${horseSkins.map(sk => {
              const normSk = sk === 'horse_skin_black' ? 'black' : (sk === 'horse_skin_white' ? 'white' : sk);
              const curSk = state.activeHorseSkin === 'horse_skin_black' ? 'black' : (state.activeHorseSkin === 'horse_skin_white' ? 'white' : (state.activeHorseSkin || 'default'));
              const active = curSk === normSk;
              const ico = normSk === 'default' ? '🐴' : texIcon(normSk === 'black' ? 'horse_skin_black' : 'horse_skin_white', 15);
              const lbl = normSk === 'black' ? t('v18.skin_black') : (normSk === 'white' ? t('v18.skin_white') : t('v18.skin_default'));
              return `<button class="sub-tab ${active ? 'active' : ''}" onclick="PaperDollRenderer.equipSlot('horse_skin','${normSk}')">${ico} ${lbl}</button>`;
            }).join('')}
          </div>
          <div class="pd-row">
            <span class="pd-lbl">🛡️ ${t('v18.horse_armor_lbl')}</span>
            ${ownedHorseArmors.map(tier => {
              const active = (state.equippedHorseArmor || 'none') === tier;
              const ico = tier === 'none' ? '' : texIcon(`equip_horse_armor_${tier}`, 15);
              return `<button class="sub-tab ${active ? 'active' : ''}" onclick="PaperDollRenderer.equipSlot('horseArmor','${tier}')">${ico} ${t(`armor.${tier}_short`)}</button>`;
            }).join('')}
          </div>
        </div>
      </div>
    `;
    if (typeof PaperDollRenderer !== 'undefined') {
      setTimeout(() => PaperDollRenderer.renderInventoryPreview('paperDollPreviewCanvas'), 25);
    }
  }

  const invEl = document.getElementById('invItemsList');
  const chestEl = document.getElementById('chestItemsList');
  const cId = state.activeChestUid;
  const bag = cId ? (state.chestStorage[cId] || {}) : null;

  // Пункт 6 + V16: показываем ТОЛЬКО имеющиеся предметы (> 0), лимит слотов (+10 от Укреплённого рюкзака) и подсказки «Где добыть»!
  const ownedItems = STORABLE_KEYS.filter(item => (state[item.key] || 0) > 0);
  const slotLimit = typeof getInventorySlotLimit === 'function' ? getInventorySlotLimit() : 24;
  const capBanner = `<div style="font-size:11px; color:#93c5fd; margin-bottom:6px; font-weight:800;">🎒 ${t('inv.slots_cap', { used: ownedItems.length, max: slotLimit })}${state.upgrades?.reinforced_backpack ? ' (+10)' : ''}</div>`;
  if (ownedItems.length === 0) {
    invEl.innerHTML = `${capBanner}<div style="font-size:11px; color:#a8a29e; padding:8px;">${t('panel.chest.inv_empty')}</div>`;
  } else {
    invEl.innerHTML = capBanner + ownedItems.map(item => {
      const val = state[item.key] || 0;
      const srcHint = typeof getResourceSourceHint === 'function' ? getResourceSourceHint(item.key) : '';
      return `
        <div class="storage-slot-row" title="${srcHint}">
          <div style="display:flex; align-items:center; gap:7px; min-width:0;">
            ${texIcon(item.ico, 24)}
            <div style="min-width:0;">
              <div>${getResName(item.key, true)}: <b>${val}</b></div>
              ${srcHint ? `<div style="font-size:9.5px; color:#94a3b8; line-height:1.15;">${srcHint}</div>` : ''}
            </div>
          </div>
          <div style="display:flex; gap:4px; flex-wrap:wrap; justify-content:flex-end;">
            ${item.key === 'treasureMaps' ? `<button class="transfer-btn" style="background:#7c3aed;" onclick="openTreasureMapItem()">${t('panel.chest.open_map')}</button>` : ''}
            ${item.edible ? `<button class="transfer-btn" style="background:#d97706;" onclick="eatFoodItem('${item.key}')">${t('panel.chest.eat')}</button>` : ''}
            ${item.potion ? `<button class="transfer-btn" style="background:#10b981;" onclick="usePotionOrConsumable('${item.key}')">🥤 ${t('alchemy.drink_btn')}</button>` : ''}
            ${item.usable ? `<button class="transfer-btn" style="background:#0284c7;" onclick="usePotionOrConsumable('${item.key}')">🧰 ${t('common.use_btn')}</button>` : ''}
            ${cId ? `<button class="transfer-btn" onclick="transferToChest('${item.key}')">${t('panel.chest.to_chest')}</button>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  if (!bag) {
    chestEl.innerHTML = `<div style="font-size:11px; color:#a8a29e; padding:8px;">${t('panel.chest.approach_hint')}</div>`;
  } else {
    const entries = STORABLE_KEYS.filter(it => (bag[it.key] || 0) > 0);
    chestEl.innerHTML = entries.length === 0
      ? `<div style="font-size:11px; color:#a8a29e; padding:8px;">${t('panel.chest.empty_storage')}</div>`
      : entries.map(it => `
        <div class="storage-slot-row">
          <div style="display:flex; align-items:center; gap:7px;">${texIcon(it.ico, 24)} <span>${getResName(it.key, true)}: <b>${bag[it.key]}</b></span></div>
          <button class="transfer-btn" style="background:#d97706;" onclick="takeFromChest('${it.key}')">${t('panel.chest.take')}</button>
        </div>
      `).join('');
  }
}

function transferToChest(key) {
  if (!state.activeChestUid || (state[key] || 0) <= 0) return;
  const bag = state.chestStorage[state.activeChestUid];
  const amt = Math.min(state[key], 5);
  state[key] -= amt; bag[key] = (bag[key] || 0) + amt;
  if (typeof SocialCoop !== 'undefined' && SocialCoop.roomCode) SocialCoop.emitWorldEvent('chest_update', { chestUid: state.activeChestUid, contents: bag });
  SoundEngine.playClick(); updateHUD(); renderChestAndInventoryUI();
}
function takeFromChest(key) {
  if (!state.activeChestUid) return;
  const bag = state.chestStorage[state.activeChestUid];
  if (!bag || (bag[key] || 0) <= 0) return;
  state[key] = (state[key] || 0) + bag[key]; bag[key] = 0;
  if (typeof SocialCoop !== 'undefined' && SocialCoop.roomCode) SocialCoop.emitWorldEvent('chest_update', { chestUid: state.activeChestUid, contents: bag });
  SoundEngine.playClick(); updateHUD(); renderChestAndInventoryUI();
}
function takeAllFromChest() {
  if (!state.activeChestUid) return;
  const bag = state.chestStorage[state.activeChestUid];
  if (!bag) return;
  Object.keys(bag).forEach(k => { if (bag[k] > 0) { state[k] = (state[k] || 0) + bag[k]; bag[k] = 0; } });
  if (typeof SocialCoop !== 'undefined' && SocialCoop.roomCode) SocialCoop.emitWorldEvent('chest_update', { chestUid: state.activeChestUid, contents: bag });
  SoundEngine.playBuild(); updateHUD(); renderChestAndInventoryUI();
}

// Рабочие, Лифт, Алтарь, Награды, Рейтинг, Stars
function renderWorkersPanel() {
  const activeBar = document.getElementById('activeJobsBar');
  const now = Date.now();
  if (state.activeJobs.length === 0) {
    activeBar.innerHTML = `<span style="font-size:10.5px; color:#a8a29e;">${t('panel.workers.none')}</span>`;
  } else {
    activeBar.innerHTML = state.activeJobs.map(function(j) {
      const left = formatDuration(Math.max(0, Math.ceil((j.finishAt - now) / 1000)));
      return '<div class="job-chip">⏳ ' + getWorkerContractName(j.contractId, j.worker) + ' (' + left + ')</div>';
    }).join('');
  }

  const speedMult = 1 - getSkillLevel('r_contracts') * 0.15;
  document.getElementById('workersCatalogGrid').innerHTML = WORKER_CONTRACTS.map(function(c) {
    const dur = formatDuration(Math.round(c.durationSec * speedMult));
    return (
      '<div class="item-card" onclick="hireWorkerContract(\'' + c.id + '\')">' +
        '<div class="craft-big-icon">' + texIcon(c.icon, 42) + '</div>' +
        '<div style="flex:1;">' +
          '<div class="ic-title">' + t('worker.' + c.id + '.name') + '</div>' +
          '<div class="ic-meta">' + t('worker.' + c.id + '.desc') + '</div>' +
          '<div class="ic-costs">' +
            '<span class="cost-chip">' + texIcon('gold', 16) + ' ' + getResName('gold') + ': ' + c.costGold + '</span>' +
            '<span class="cost-chip">⏱️ ' + dur + '</span>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }).join('');
}

function hireWorkerContract(contractId) {
  const c = WORKER_CONTRACTS.find(function(item) { return item.id === contractId; });
  if (!c) return;
  if (state.gold < c.costGold) {
    addFloatingText(player.x, player.y - 40, t('msg.need_gold', { cost: c.costGold }), '#f87171');
    return;
  }
  state.gold -= c.costGold;
  const durMs = Math.round(c.durationSec * (1 - getSkillLevel('r_contracts') * 0.15)) * 1000;
  state.activeJobs.push({
    id: 'job_' + Date.now(), contractId: c.id, worker: c.worker, reward: c.reward, finishAt: Date.now() + durMs
  });
  SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 44, t('msg.job_started', { name: t(`worker.${c.id}.name`) }), '#4ade80');
  updateHUD(); renderWorkersPanel(); saveGameProgress(false);
}

function goToMineLevel(targetScene) {
  togglePanel(null);
  state.autoWalkTarget = null;
  if (state.onTowerUid) toggleClimbTower();
  state.isMounted = false; state.isOnBoat = false;
  if (targetScene === 'world') {
    state.scene = 'world';
    player.x = state.returnPos.x;
    player.y = state.returnPos.y;
  } else {
    const floorNum = Math.max(1, parseInt(String(targetScene).replace('mine', ''), 10) || 1);
    const unlockedMax = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getUnlockedMaxMineFloor() : 3;
    if (floorNum > unlockedMax) {
      addFloatingText(player.x, player.y - 44, t('mine.deep_locked_toast', { lv: 3 }), '#fbbf24');
      return;
    }
    const key = `mine${floorNum}`;
    if (typeof EndgameSystem !== 'undefined') EndgameSystem.getOrGenerateMineFloor(floorNum);
    else if (!scenes[key] && typeof generateMineScene === 'function') generateMineScene(floorNum);
    state.scene = key;
    state.maxMineFloor = Math.max(Number(state.maxMineFloor || 1), floorNum);
    if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
      OnlineClient.api('/api/mine/floor-reached', 'POST', { floorNum }).catch(() => {});
    }
    const m = scenes[key];
    const cx = Math.floor(m.w / 2);
    player.x = cx * TILE_W;
    player.y = (m.h - 6.2) * TILE_H;
    if (typeof preloadMineSprites === 'function') preloadMineSprites();
  }
  // Гарантированное восстановление миникарты при выходе из Шахты!
  syncSceneBodyClasses();
  if (typeof EndgameSystem !== 'undefined') EndgameSystem.updateMineDrillBarUI();
  if (typeof SoundManager !== 'undefined') SoundManager.syncSceneBgm();
  invalidateTerrainChunks();
  markMinimapDirty();
  snapCameraToScene();
  updateHUD();
  if (state.scene === 'world' && typeof renderMinimap === 'function') renderMinimap();
}

function renderElevatorList() {
  const unlockedMax = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getUnlockedMaxMineFloor() : 5;
  const curFl = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getCurrentMineFloorNum() : 1;
  const maxFl = Math.min(unlockedMax, Math.max(5, Number(state.maxMineFloor || 1)));
  const floors = [
    { id: 'world', title: t('elev.world.title'), desc: t('elev.world.desc'), locked: false }
  ];
  const limit = Math.min(unlockedMax, Math.max(5, Math.min(maxFl + 1, curFl + 2)));
  for (let n = 1; n <= limit; n++) {
    const isBossFl = n >= 4 && (n === 4 || n % 5 === 0);
    const key = `mine${n}`;
    let title = n <= 5 ? t(`elev.mine${n}.title`) : t('elev.mine_deep.title', { n });
    let desc = n <= 5 ? t(`elev.mine${n}.desc`) : (isBossFl ? t('elev.mine_boss.desc', { n }) : t('elev.mine_deep.desc', { n }));
    floors.push({ id: key, title, desc, locked: false });
  }
  if (unlockedMax <= 5) {
    floors.push({
      id: 'locked_deep',
      title: `🔒 ${t('elev.mine_deep_locked_title')}`,
      desc: t('elev.mine_deep_locked_desc'),
      locked: true
    });
  }
  document.getElementById('elevatorList').innerHTML = floors.map(f => `
    <button class="elevator-btn ${state.scene === f.id ? 'current' : ''} ${f.locked ? 'locked' : ''}" ${f.locked ? 'disabled style="opacity:0.55;cursor:not-allowed;"' : `onclick="goToMineLevel('${f.id}')"`}>
      <div><div style="font-size:12.5px; font-weight:900;">${f.title}</div><div style="font-size:10px; color:#cbd5e1;">${f.desc}</div></div>
      <span style="font-size:11px; font-weight:900; color:${f.locked ? '#94a3b8' : '#fde047'};">${f.locked ? '🔒' : (state.scene === f.id ? t('panel.elevator.here') : t('panel.elevator.go'))}</span>
    </button>
  `).join('');
}

function openElevatorModal() {
  resetMovementInputs();
  renderElevatorList();
  togglePanel('elevator');
}

function renderAltarPanel() {
  const gotCount = RELICS_INFO.filter(r => state.relics?.[r.id]).length;
  document.getElementById('relicsGrid').innerHTML = RELICS_INFO.map(r => {
    const has = Boolean(state.relics?.[r.id]);
    return `
      <div class="relic-slot-card ${has ? 'collected' : ''}">
        <div class="craft-big-icon">${texIcon(r.icon, 44)}</div>
        <div style="flex:1;"><div class="ic-title">${t(`relic.${r.id}.name`)}</div><div class="ic-meta">${t(`relic.${r.id}.source`)}</div>
        <div style="font-size:10px; font-weight:900; color:${has ? '#6ee7b7' : '#fca5a5'};">${has ? t('panel.altar.collected') : t('panel.altar.missing')}</div></div>
      </div>
    `;
  }).join('');
  const stEl = document.getElementById('altarStatusText'), actBox = document.getElementById('altarActionBox');
  if (state.altarActivated) {
    stEl.innerHTML = t('panel.altar.status_done', { waves: state.endgameWaveCount });
    actBox.innerHTML = `<button class="dlg-btn red" onclick="spawnEndgameWave()">${t('panel.altar.wave_btn')}</button>`;
  } else if (gotCount === 4) {
    stEl.innerHTML = t('panel.altar.status_ready');
    actBox.innerHTML = `<button class="dlg-btn gold" onclick="activateAncientAltar()">${t('panel.altar.activate_btn')}</button>`;
  } else {
    stEl.innerHTML = t('panel.altar.status_prog', { got: gotCount }); actBox.innerHTML = '';
  }
}

function activateAncientAltar() {
  state.altarActivated = true; state.rulerTitle = 'Правитель Долины';
  state.gold += 500; state.xp += 500; state.mithril += 8; syncPlayerLevel();
  SoundEngine.playCraft(); addFloatingText(player.x, player.y - 54, t('msg.became_ruler'), '#fde047');
  renderAltarPanel(); updateHUD();
}

function spawnEndgameWave() {
  togglePanel(null); state.endgameWaveCount++;
  const cx = 210 * TILE_W, cy = 122 * TILE_H;
  ['snow_warrior_boss', 'jungle_warrior_boss', 'desert_warrior_boss'].forEach((spr, i) => {
    state.tribeUnits.push({
      uid: `wave_${state.endgameWaveCount}_${i}_${Date.now()}`, tribeId: 'snow', isBoss: true, isRanged: i === 2,
      sprite: spr, seasonalWaveNum: state.endgameWaveCount, name: t('tribe.seasonal_boss', { n: state.endgameWaveCount }),
      homeX: 210 * TILE_W, homeY: 150 * TILE_H, x: cx + (i - 1) * 90, y: cy,
      vx: 0, vy: 0, facingLeft: false, hp: 160 + state.endgameWaveCount * 35, maxHp: 160 + state.endgameWaveCount * 35,
      speed: 2.1, dmg: 0.85, shootCooldown: 40, roleMode: 'raid', targetTribeId: null, moveTimer: 20, navPath: null, navPathTimer: 0
    });
  });
  const snowTr = state.tribes.find(x => x.id === 'snow'); if (snowTr) snowTr.status = 'war';
  SoundEngine.playAlert();
  addFloatingText(player.x, player.y - 54, t('msg.endgame_wave', { n: state.endgameWaveCount }), '#ef4444');
}

function renderDailyPanel() {
  const today = new Date().toISOString().slice(0, 10);
  const canClaim = state.lastDailyClaimDate !== today, curIdx = state.dailyStreak % 7;
  document.getElementById('dailyRewardsGrid').innerHTML = DAILY_REWARDS_7.map((d, idx) => {
    const claimed = idx < curIdx || (!canClaim && idx === curIdx);
    const ready = canClaim && idx === curIdx;
    return `
      <div class="daily-card ${ready ? 'ready' : (claimed ? 'claimed' : '')}" onclick="${ready ? 'claimDailyReward()' : ''}">
        <div style="font-size:11px; font-weight:900; color:#fde68a;">${t(`daily.${idx}.title`)}</div>
        ${texIcon(d.icon, 42)}
        <div style="font-size:9.5px; color:#e7e5e4;">${t(`daily.${idx}.desc`)}</div>
        <div style="font-size:10px; font-weight:900; color:${ready ? '#fbbf24' : (claimed ? '#6ee7b7' : '#a8a29e')};">${ready ? t('panel.daily.claim') : (claimed ? t('panel.daily.claimed') : t('panel.daily.soon'))}</div>
      </div>
    `;
  }).join('');
}

async function claimDailyReward() {
  const today = new Date().toISOString().slice(0, 10);
  if (state.lastDailyClaimDate === today) return;
  const idx = state.dailyStreak % 7;
  const d = DAILY_REWARDS_7[idx];

  if (typeof OnlineClient !== 'undefined' && OnlineClient.connected) {
    const r = await OnlineClient.api('/api/daily/claim', 'POST', {});
    if (!r?.ok) return;
    Object.entries(r.data.reward || d.reward).forEach(([k, v]) => addCappedResource(k, v));
    state.dailyStreak = r.data.dailyStreak || (state.dailyStreak + 1);
    state.lastDailyClaimDate = r.data.lastDailyClaim || today;
  } else {
    Object.entries(d.reward).forEach(([k, v]) => addCappedResource(k, v));
    state.lastDailyClaimDate = today;
    state.dailyStreak++;
  }
  SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 48, t('msg.daily_got', { title: t(`daily.${idx}.title`) }), '#fde047');
  updateHUD(); renderDailyPanel(); saveGameProgress(false);
}

function getPersonalReferralLink() {
  const botUser = (typeof OnlineClient !== 'undefined' && OnlineClient.botUsername) ? OnlineClient.botUsername : 'ValleyChroniclesBot';
  const webApp = getTelegramWebApp();
  const uid = (typeof OnlineClient !== 'undefined' && OnlineClient.auth?.userId)
    || (webApp?.initDataUnsafe?.user?.id ? `tg_${webApp.initDataUnsafe.user.id}` : 'player');
  return `https://t.me/${botUser}?startapp=ref_${uid}`;
}

function renderSocialPanel() {
  const refDesc = document.getElementById('refDescText');
  if (refDesc) refDesc.innerHTML = t('ref.desc_new', { count: state.referralsCount || 0 });
  const linkBox = document.getElementById('refLinkBox');
  if (linkBox) linkBox.textContent = getPersonalReferralLink();
  const capturedCnt = state.tribes.filter(tr => tr.captured).length;
  const myScore = Math.round(state.xp + capturedCnt * 600 + state.gold * 0.5 + (state.altarActivated ? 1500 : 0));
  const rivals = [
    { name: t('rival.c4.name'), title: t('rival.c4.title'), camps: 4, score: 4250 },
    { name: t('rival.c2.name'), title: t('rival.c2.title'), camps: 3, score: 3180 },
    { name: t('rival.c1.name'), title: t('rival.c1.title'), camps: 2, score: 2140 },
    { name: t('rival.c3.name'), title: t('rival.c3.title'), camps: 1, score: 1320 },
    { name: `${getHeroDisplayName()} (${t('common.you')})`, title: getRulerTitleText(), camps: capturedCnt, score: myScore, isMe: true }
  ].sort((a, b) => b.score - a.score);

  document.getElementById('leaderboardList').innerHTML = rivals.map((r, i) => `
    <div class="lb-row ${r.isMe ? 'me' : ''}">
      <div><span style="color:#fbbf24;">#${i + 1}</span> ${r.name} <small style="color:#a8a29e;">(${r.title})</small></div>
      <div class="ltr-num" style="color:#93c5fd;">🚩 ${r.camps}/4 • ⭐ ${r.score}</div>
    </div>
  `).join('');
}

function shareReferralTelegram() {
  SoundEngine.playClick();
  const webApp = getTelegramWebApp();
  const personalLink = getPersonalReferralLink();
  const refUrl = `https://t.me/share/url?url=${encodeURIComponent(personalLink)}&text=${encodeURIComponent(t('panel.social.ref_share_text'))}`;
  if (webApp && typeof webApp.openTelegramLink === 'function') webApp.openTelegramLink(refUrl);
  else window.open(refUrl, '_blank');
}

function copyReferralLink() {
  SoundEngine.playClick();
  const link = getPersonalReferralLink();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link).catch(() => {});
  }
  addFloatingText(player.x, player.y - 46, t('ref.copied_toast'), '#4ade80');
}

function renderStarsPanel() {
  const grid = document.getElementById('starsCatalogGrid');
  if (!grid) return;
  const fLv = getFurnaceLevel();
  const srvOwned = (typeof OnlineClient !== 'undefined' && OnlineClient.profile?.starsOwned) || {};
  const inClan = Boolean(typeof OnlineClient !== 'undefined' && OnlineClient.clanDetail?.clan);
  const premActive = Boolean(typeof OnlineClient !== 'undefined' && (OnlineClient.profile?.passPremiumUntil || 0) > Date.now());
  const vipActive = Boolean(typeof OnlineClient !== 'undefined' && (OnlineClient.profile?.vipUntil || 0) > Date.now());

  grid.innerHTML = STARS_SHOP_ITEMS.map(item => {
    const isOwned = (item.oneTime && Boolean(srvOwned[item.id] || state.starsPurchases?.[item.id]))
      || (item.id === 'valley_season_pass' && premActive)
      || (item.id === 'vip_keeper_30d' && vipActive);
    const lockedFurnace = Boolean(item.minFurnaceLv && fLv < item.minFurnaceLv);
    const lockedClan = Boolean(item.requiresClan && OnlineClient?.connected && !inClan);
    const dailyUsed = item.id === 'fuel_boost_pack' ? Number(OnlineClient?.profile?.fuelPackDailyUsed || 0) : 0;
    const dailyCapped = Boolean(item.dailyCap && dailyUsed >= item.dailyCap);
    let badge = `<span class="star-price-pill ltr-num">${t('star.price_xtr', { stars: item.stars })}${item.dailyCap ? ` · ${dailyUsed}/${item.dailyCap}` : ''}</span>`;
    if (isOwned) badge = `<span class="star-owned-badge">${t('panel.stars.owned')}</span>`;
    else if (dailyCapped) badge = `<span class="unlock-badge locked">🔒 ${dailyUsed}/${item.dailyCap} UTC</span>`;
    else if (lockedFurnace) badge = `<span class="unlock-badge locked">🔒 ${t('panel.base.need_furnace_lv', { lv: item.minFurnaceLv })}</span>`;
    else if (lockedClan) badge = `<span class="unlock-badge locked">🔒 ${t('star.err_clan')}</span>`;

    return `
      <div class="star-card ${isOwned ? 'owned' : ''} ${(lockedFurnace || lockedClan) ? 'locked-card' : ''}" onclick="claimTestStarItem('${item.id}')">
        <div class="craft-big-icon">${texIcon(item.icon, 44)}</div>
        <div style="flex:1; min-width:0;">
          <div class="ic-title">${t(`star.${item.id}.name`)}</div>
          <div class="ic-meta">${t(`star.${item.id}.desc`)}</div>
          ${badge}
        </div>
      </div>
    `;
  }).join('');
}

async function claimTestStarItem(itemId) {
  SoundEngine.init();
  if (typeof OnlineClient !== 'undefined') {
    await OnlineClient.purchaseStarsItem(itemId);
  }
}

function summonMerchantTest() {
  state.merchantForceSpawn = !state.merchantForceSpawn;
  togglePanel(null);
  addFloatingText(player.x, player.y - 48, state.merchantForceSpawn ? t('msg.merchant_arrived') : t('msg.merchant_left'), '#38bdf8');
}

function updateStarsUIState() {
  const tpBtn = document.getElementById('btnTeleportHome');
  if (tpBtn) tpBtn.style.display = state.starsPurchases?.return_stone ? 'inline-flex' : 'none';
  const mBtn = document.getElementById('btnMountToggle');
  if (mBtn) {
    const hasMount = Object.values(state.ownedMounts || {}).some(Boolean);
    mBtn.style.display = hasMount ? 'inline-flex' : 'none';
    mBtn.textContent = state.isMounted ? t('hud.btn_dismount') : t('hud.btn_mount');
  }
  const bBtn = document.getElementById('btnBoatToggle');
  if (bBtn) bBtn.style.display = 'none';
}

function useReturnStone() {
  if (!state.starsPurchases?.return_stone) return;
  if (state.onTowerUid) toggleClimbTower();
  state.isOnBoat = false;
  state.autoWalkTarget = null;
  SoundEngine.init(); SoundEngine.playJump(); togglePanel(null);
  const sp = getSafeBaseSpawnPoint(0);
  state.scene = 'world'; player.x = sp.x; player.y = sp.y; player.z = 0;
  syncSceneBodyClasses();
  if (typeof EndgameSystem !== 'undefined') EndgameSystem.updateMineDrillBarUI();
  if (typeof SoundManager !== 'undefined') SoundManager.syncSceneBgm();
  invalidateTerrainChunks(); markMinimapDirty(); snapCameraToScene();
  addFloatingText(player.x, player.y - 44, t('msg.teleported'), '#93c5fd');
  updateHUD();
  if (typeof renderMinimap === 'function') renderMinimap();
}

function syncPurchasedGuards(preferredSprite = 'elite_guard') {
  const needed = state.starsPurchases?.elite_guards_count || 0;
  const existing = state.cityGuards.filter(g => g.isElite).length;
  for (let i = existing; i < needed; i++) {
    const sp = getSafeBaseSpawnPoint(state.cityGuards.length + i + 1);
    const spr = (i === 0 && preferredSprite === 'elite_warrior') ? 'elite_warrior' : preferredSprite;
    state.cityGuards.push(createNamedGuard({
      uid: `elite_${i}_${Date.now()}`,
      isElite: true,
      unitClass: 'infantry',
      sprite: spr,
      gx: sp.x, gy: sp.y,
      index: state.cityGuards.length + i
    }));
  }
}

// =========================================================================
// 12. УМНАЯ A*-НАВИГАЦИЯ ЧЕРЕЗ МОСТЫ И ЛЕСА (п. 16), ПИТОМЦЫ (п. 9), Ж/Д
// =========================================================================
let pathsComputedThisTick = 0;

function moveEntitySmart(ent, vx, vy, radius = 11) {
  if (Math.abs(vx) < 0.01 && Math.abs(vy) < 0.01) return false;
  if (!isPointBlocked(ent.x + vx, ent.y + vy, radius, false)) {
    ent.x += vx; ent.y += vy; return true;
  }
  let moved = false;
  if (!isPointBlocked(ent.x + vx, ent.y, radius, false)) { ent.x += vx; moved = true; }
  if (!isPointBlocked(ent.x, ent.y + vy, radius, false)) { ent.y += vy; moved = true; }
  if (moved) return true;

  const spd = Math.hypot(vx, vy);
  const baseAng = Math.atan2(vy, vx);
  const side = (ent.avoidDir || 1);
  for (const off of [0.85 * side, -0.85 * side, 1.45 * side, -1.45 * side]) {
    const nx = Math.cos(baseAng + off) * spd;
    const ny = Math.sin(baseAng + off) * spd;
    if (!isPointBlocked(ent.x + nx, ent.y + ny, radius, false)) {
      ent.x += nx; ent.y += ny;
      ent.avoidDir = off > 0 ? 1 : -1;
      return true;
    }
  }
  return false;
}

// Движение юнитов с поиском пути A* (находят мосты через реки, обходят деревья и заборы!)
function moveUnitTowardsGoal(ent, goalX, goalY, speed, dt, radius = 11) {
  const distToGoal = Math.hypot(goalX - ent.x, goalY - ent.y);
  if (distToGoal < 12) return;

  ent.navPathTimer = (ent.navPathTimer || 0) - dt;
  const needPath = distToGoal > 110 && (!ent.navPath || ent.navPath.length === 0 || ent.navPathTimer <= 0);

  if (needPath && pathsComputedThisTick < 3) {
    pathsComputedThisTick++;
    ent.navPath = computeSmartUnitPath(ent.x, ent.y, goalX, goalY, 240);
    ent.navPathTimer = 55 + Math.floor(Math.random() * 25);
  }

  let steerX = goalX, steerY = goalY;
  if (ent.navPath && ent.navPath.length > 0) {
    const wp = ent.navPath[0];
    if (Math.hypot(wp.x - ent.x, wp.y - ent.y) < 26) {
      ent.navPath.shift();
    }
    if (ent.navPath.length > 0) {
      steerX = ent.navPath[0].x;
      steerY = ent.navPath[0].y;
    }
  }

  const ang = Math.atan2(steerY - ent.y, steerX - ent.x);
  ent.vx = Math.cos(ang) * speed * dt;
  ent.vy = Math.sin(ang) * speed * dt;
  if (ent.vx < -0.05) ent.facingLeft = true;
  else if (ent.vx > 0.05) ent.facingLeft = false;

  const ok = moveEntitySmart(ent, ent.vx, ent.vy, radius);
  if (!ok) {
    ent.navPath = null;
    ent.navPathTimer = 0;
  }
}

// Пункт 9: Сбалансированные редкие находки питомцев по текущему месту (БЕЗ золотого спама!)
let petFindTimer = 0;
function updatePetsAI(dt) {
  const sp = state.starsPurchases || {};
  const heroHouse = scenes.world.buildings.find(b => b.type === 'house');
  const defaultHomeX = heroHouse ? (heroHouse.tx + 1.5) * TILE_W : 210 * TILE_W;
  const defaultHomeY = heroHouse ? (heroHouse.ty + 3.4) * TILE_H : 152 * TILE_H;

  const hasAnyActivePet = ['wolf_pet', 'fox_pet', 'firefly_pet'].some(k => sp[k] && state.petStates?.[k]?.mode === 'follow');
  if (hasAnyActivePet && state.scene !== 'interior') {
    petFindTimer += dt;
    if (petFindTimer > 3600) { // Примерно раз в 60 секунд (редко и честно!)
      petFindTimer = 0;
      if (state.scene === 'mine1') {
        if (Math.random() < 0.5) { state.coal += 1; addFloatingText(player.x, player.y - 48, t('msg.pet_coal'), '#cbd5e1'); }
        else { state.stone += 2; addFloatingText(player.x, player.y - 48, t('msg.pet_stone'), '#cbd5e1'); }
      } else if (state.scene === 'mine2') {
        state.iron += 1; addFloatingText(player.x, player.y - 48, t('msg.pet_iron'), '#e2e8f0');
      } else if (state.scene === 'mine3') {
        if (Math.random() < 0.35) { state.diamond += 1; addFloatingText(player.x, player.y - 48, t('msg.pet_diamond'), '#38bdf8'); }
        else { state.obsidian += 1; addFloatingText(player.x, player.y - 48, t('msg.pet_obsidian'), '#a78bfa'); }
      } else {
        const ptx = Math.floor(player.x / TILE_W), pty = Math.floor(player.y / TILE_H);
        const g = scenes.world.ground[pty] && scenes.world.ground[pty][ptx];
        if (g === 5) { state.sand += 2; addFloatingText(player.x, player.y - 48, t('msg.pet_sand'), '#fde047'); }
        else if (g === 4) { state.stone += 2; addFloatingText(player.x, player.y - 48, t('msg.pet_snow_stone'), '#cbd5e1'); }
        else { state.wood += 2; addFloatingText(player.x, player.y - 48, t('msg.pet_wood'), '#4ade80'); }
      }
      updateHUD();
    }
  }

  if (sp.firefly_pet) {
    const ps = state.petStates.firefly_pet || (state.petStates.firefly_pet = { mode: 'follow', x: player.x, y: player.y - 30, angle: 0 });
    ps.angle = (ps.angle || 0) + 0.015 * dt;
    const anchorX = ps.mode === 'home' ? (ps.stayX || defaultHomeX) : player.x;
    const anchorY = ps.mode === 'home' ? (ps.stayY || defaultHomeY) - 24 : player.y - 32;
    const tx = anchorX + Math.cos(ps.angle) * 34;
    const ty = anchorY + Math.sin(ps.angle) * 14;
    ps.x += (tx - ps.x) * Math.min(1, 0.045 * dt);
    ps.y += (ty - ps.y) * Math.min(1, 0.045 * dt);
  }

  ['wolf_pet', 'fox_pet'].forEach((pk, idx) => {
    if (!sp[pk]) return;
    const ps = state.petStates[pk] || (state.petStates[pk] = { mode: 'follow', x: player.x + 40, y: player.y + 20, vx: 0, vy: 0, facingLeft: false, attackCd: 0 });
    if (ps.attackCd > 0) ps.attackCd -= dt;

    const anchorX = ps.mode === 'home' ? ((ps.stayX || defaultHomeX) + (idx === 0 ? -28 : 28)) : player.x;
    const anchorY = ps.mode === 'home' ? (ps.stayY || defaultHomeY) : player.y;

    if (ps.mode === 'follow' && Math.hypot(ps.x - player.x, ps.y - player.y) > 460) {
      ps.x = player.x + (idx === 0 ? -42 : 42);
      ps.y = player.y + 24;
    }

    let enemy = null, bestD = 240;
    if (isMineScene() && ps.mode === 'follow') {
      (state.mineMonsters[state.scene] || []).forEach(m => {
        const d = Math.hypot(m.x - anchorX, m.y - anchorY);
        if (d < bestD) { bestD = d; enemy = { obj: m, type: 'mine' }; }
      });
    } else if (state.scene === 'world') {
      state.tribeUnits.forEach(u => {
        if (state.tribes.find(t => t.id === u.tribeId)?.status !== 'war') return;
        const d = Math.hypot(u.x - anchorX, u.y - anchorY);
        if (d < bestD) { bestD = d; enemy = { obj: u, type: 'tribe' }; }
      });
      state.animals.forEach(an => {
        if (!an.hostile && an.aggroTimer <= 0) return;
        const d = Math.hypot(an.x - anchorX, an.y - anchorY);
        if (d < bestD) { bestD = d; enemy = { obj: an, type: 'animal' }; }
      });
    }

    if (enemy) {
      const d = Math.hypot(enemy.obj.x - ps.x, enemy.obj.y - ps.y);
      if (d > 26) {
        moveUnitTowardsGoal(ps, enemy.obj.x, enemy.obj.y, 3.1, dt, 10);
      } else if (ps.attackCd <= 0) {
        const dmg = pk === 'wolf_pet' ? 8 : 6;
        enemy.obj.hp -= dmg;
        ps.attackCd = 42;
        addFloatingText(enemy.obj.x, enemy.obj.y - 30, pk === 'wolf_pet' ? `🐺 -${dmg}` : `🦊 -${dmg}`, '#fde047');
        if (enemy.obj.hp <= 0) {
          if (enemy.type === 'tribe') {
            const i = state.tribeUnits.indexOf(enemy.obj);
            if (i !== -1) handleTribeUnitDefeated(i);
          } else if (enemy.type === 'mine') {
            const i = state.mineMonsters[state.scene].indexOf(enemy.obj);
            if (i !== -1) { state.mineMonsters[state.scene].splice(i, 1); state.gold += 18; }
          } else if (enemy.type === 'animal') {
            const i = state.animals.indexOf(enemy.obj);
            if (i !== -1) { state.animals.splice(i, 1); state.rawMeat += 2; state.gold += 12; }
          }
          updateHUD();
        }
      }
    } else {
      const tx = anchorX + (idx === 0 ? -46 : 46);
      const ty = anchorY + 20;
      const dist = Math.hypot(tx - ps.x, ty - ps.y);
      if (dist > 28) {
        const spd = Math.min(3.3, dist * 0.065);
        moveUnitTowardsGoal(ps, tx, ty, spd, dt, 10);
      }
    }
  });
}

// Надземная железная дорога и вагонетки
let trainSpawnTimer = 0;
function updateCargoTrains(dt) {
  trainSpawnTimer += dt;
  const railKeys = Object.keys(scenes.world.rails || {});
  if (trainSpawnTimer > 1500 && railKeys.length >= 6 && state.cargoTrains.length < 2) {
    trainSpawnTimer = 0;
    const captured = state.tribes.filter(t => t.captured);
    const startTribe = captured.length > 0 ? captured[Math.floor(Math.random() * captured.length)] : null;
    const lootBld = scenes.world.buildings.find(b => b.type === 'loot_storage');
    const stX = lootBld ? lootBld.tx + 1 : 150;
    const stY = lootBld ? lootBld.ty + 1 : 112;

    const storageKey = railKeys.reduce((best, k) => {
      const [x, y] = k.split(',').map(Number);
      const d = Math.hypot(x - stX, y - stY);
      return (!best || d < best.d) ? { k, d } : best;
    }, null);
    const farKey = railKeys.reduce((best, k) => {
      const [x, y] = k.split(',').map(Number);
      const refX = startTribe ? startTribe.campTx + 2 : stX;
      const refY = startTribe ? startTribe.campTy + 2 : stY;
      const d = Math.hypot(x - refX, y - refY);
      if (startTribe) return (!best || d < best.d) ? { k, d } : best;
      return (!best || d > best.d) ? { k, d } : best;
    }, null);

    if (storageKey && farKey && storageKey.k !== farKey.k) {
      const path = findRailPath(farKey.k, storageKey.k);
      if (path && path.length >= 4) {
        const [sx, sy] = path[0].split(',').map(Number);
        state.cargoTrains.push({
          uid: 'tr_' + Date.now(), path, idx: 0,
          x: (sx + 0.5) * TILE_W, y: (sy + 0.5) * TILE_H,
          hp: 65, underAttack: false, cargo: { gold: 70, iron: 10, coal: 10 }
        });
      }
    }
  }

  for (let i = state.cargoTrains.length - 1; i >= 0; i--) {
    const ct = state.cargoTrains[i];
    const nextKey = ct.path[ct.idx + 1];
    if (!nextKey) {
      if (!state.chestStorage['b_loot_storage']) state.chestStorage['b_loot_storage'] = {};
      const bag = state.chestStorage['b_loot_storage'];
      Object.entries(ct.cargo).forEach(([k, v]) => { bag[k] = (bag[k] || 0) + v; });
      addFloatingText(ct.x, ct.y - 36, t('msg.train_delivered'), '#fde047');
      state.cargoTrains.splice(i, 1);
      continue;
    }

    const ambusher = state.tribeUnits.find(u =>
      state.tribes.find(tr => tr.id === u.tribeId)?.status === 'war' &&
      Math.hypot(u.x - ct.x, u.y - ct.y) < 52
    );
    ct.underAttack = Boolean(ambusher);
    if (ambusher) {
      ct.hp -= 0.25 * dt;
      if (ct.hp <= 0) {
        SoundEngine.playAlert();
        addFloatingText(ct.x, ct.y - 42, t('msg.train_raided'), '#ef4444');
        state.cargoTrains.splice(i, 1);
        continue;
      }
    } else {
      const [nx, ny] = nextKey.split(',').map(Number);
      const tx = (nx + 0.5) * TILE_W, ty = (ny + 0.5) * TILE_H;
      const d = Math.hypot(tx - ct.x, ty - ct.y);
      if (d < 5) ct.idx++;
      else { ct.x += ((tx - ct.x) / d) * 1.9 * dt; ct.y += ((ty - ct.y) / d) * 1.9 * dt; }
    }
  }
}

function findRailPath(startKey, endKey) {
  const rails = scenes.world.rails || {};
  const q = [[startKey]];
  const vis = new Set([startKey]);
  while (q.length > 0) {
    const path = q.shift();
    const cur = path[path.length - 1];
    if (cur === endKey) return path;
    if (path.length > 180) continue;
    const [x, y] = cur.split(',').map(Number);
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nk = `${x + dx},${y + dy}`;
      if (rails[nk] && !vis.has(nk)) {
        vis.add(nk);
        q.push([...path, nk]);
      }
    }
  }
  return null;
}

function sendGuardToHospital(guard) {
  const mins = Math.max(2, 4 - getSkillLevel('r_hospital'));
  const sp = getSafeBaseSpawnPoint(state.cityGuards.indexOf(guard) + 1);
  guard.recoveringUntil = Date.now() + mins * 60 * 1000;
  guard.hp = 1;
  guard.assaultTargetTribeId = null;
  guard.navPath = null;
  guard.x = sp.x;
  guard.y = sp.y;
  guard.homeX = sp.x;
  guard.homeY = sp.y;
  SoundEngine.playAlert();
  addFloatingText(player.x, player.y - 48, t('msg.guard_hospital', { name: getGuardShortName(guard), mins }), '#93c5fd');
}

function updateAllProjectiles(dt) {
  const now = Date.now();
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;

    if (p.fromEnemy) {
      if (Math.hypot(p.x - player.x, p.y - (state.onTowerUid ? player.y - 54 : player.y - 16)) < 26) {
        damagePlayer(p.dmg || 8, true);
        state.projectiles.splice(i, 1); continue;
      }
      const hitGuard = state.cityGuards.find(g => (g.recoveringUntil || 0) <= now && Math.hypot(p.x - g.x, p.y - g.y) < 24);
      if (hitGuard) {
        const diffDmg = getDifficultySpec().enemyDmgMult || 1.0;
        const dmgTaken = Math.max(1, (p.dmg || 7) * diffDmg * (1 - (hitGuard.armor || 0)));
        hitGuard.hp -= dmgTaken;
        hitGuard.hurtAnimTimer = 14;
        if (hitGuard.hp <= 0) sendGuardToHospital(hitGuard);
        state.projectiles.splice(i, 1); continue;
      }
    } else if (p.fromPlayer) {
      let hit = false;
      if (isMineScene()) {
        const mons = state.mineMonsters[state.scene] || [];
        for (let mIdx = mons.length - 1; mIdx >= 0; mIdx--) {
          const m = mons[mIdx];
          if (Math.hypot(p.x - m.x, p.y - m.y) < 28) {
            m.hp -= p.dmg; hit = true;
            if (p.isFire) { m.burnUntil = now + 3000; m.burnDmg = Math.max(3, Math.round(p.dmg * 0.25)); m.nextBurnAt = now + 500; }
            if (m.kind === 'mine_boss_marauder' || m.isBoss) {
              const bMsg = t('v18.boss_hit_msg', { dmg: Math.round(p.dmg) });
              addFloatingText(m.x, m.y - 44, bMsg, '#fde047');
              if (typeof showGameToast === 'function') showGameToast(bMsg, 'gold', '💥');
            } else {
              addFloatingText(m.x, m.y - 28, p.isFire ? `🔥🏹 -${p.dmg}` : (p.isCrit ? `💥🏹 -${p.dmg}!` : `🏹 -${p.dmg}`), p.isFire ? '#fb923c' : (p.isCrit ? '#fde047' : '#38bdf8'));
            }
            if (m.hp <= 0) {
              mons.splice(mIdx, 1); state.gold += 25; state.xp += 22; syncPlayerLevel();
              if (m.kind === 'stone_golem') { state.mithril += 2; state.ruby += 2; }
              updateHUD();
            }
            break;
          }
        }
      } else if (state.scene === 'world') {
        for (let uIdx = state.tribeUnits.length - 1; uIdx >= 0; uIdx--) {
          const u = state.tribeUnits[uIdx];
          const tr = state.tribes.find(t => t.id === u.tribeId);
          if (Math.hypot(p.x - u.x, p.y - u.y) < 28) {
            if (tr && tr.status !== 'war') {
              const wasAlly = tr.status === 'ally';
              tr.status = 'war'; tr.relation = -75;
              state.reputation = Math.max(-100, (state.reputation || 0) - (wasAlly ? 22 : 10));
              SoundEngine.playAlert();
              addFloatingText(u.x, u.y - 54, t(wasAlly ? 'msg.tribe_betrayed_war' : 'msg.tribe_war_declared', { name: getTribeName(tr) }), '#ef4444');
              spawnTribeRaidParty(tr.id, 3);
              triggerTribeCoalitionCheck(tr.id);
            }
            u.hp -= p.dmg; hit = true;
            if (p.isFire) { u.burnUntil = now + 3000; u.burnDmg = Math.max(3, Math.round(p.dmg * 0.25)); u.nextBurnAt = now + 500; }
            if (u.isBoss) {
              const bMsg = t('v18.boss_hit_msg', { dmg: Math.round(p.dmg) });
              addFloatingText(u.x, u.y - 44, bMsg, '#fde047');
              if (typeof showGameToast === 'function') showGameToast(bMsg, 'gold', '💥');
            } else {
              addFloatingText(u.x, u.y - 28, p.isFire ? `🔥🏹 -${p.dmg}` : (p.isCrit ? `💥🏹 -${p.dmg}!` : `🏹 -${p.dmg}`), p.isFire ? '#fb923c' : (p.isCrit ? '#fde047' : '#38bdf8'));
            }
            if (u.hp <= 0) handleTribeUnitDefeated(uIdx);
            break;
          }
        }
        if (!hit && (state.activeRaidEnemies || []).length > 0) {
          for (let rIdx = state.activeRaidEnemies.length - 1; rIdx >= 0; rIdx--) {
            const re = state.activeRaidEnemies[rIdx];
            if (Math.hypot(p.x - re.x, p.y - re.y) < 28) {
              if (p.isFire) { re.burnUntil = now + 3000; re.burnDmg = Math.max(3, Math.round(p.dmg * 0.25)); re.nextBurnAt = now + 500; }
              damageRaidEnemy(rIdx, p.dmg, null, Boolean(p.isCrit));
              hit = true;
              break;
            }
          }
        }
        if (!hit) {
          for (let aIdx = state.animals.length - 1; aIdx >= 0; aIdx--) {
            const an = state.animals[aIdx];
            if (an.tamed) continue;
            if (Math.hypot(p.x - an.x, p.y - an.y) < 28) {
              an.hp -= p.dmg; an.aggroTimer = 280; hit = true;
              if (p.isFire) { an.burnUntil = now + 3000; an.burnDmg = Math.max(3, Math.round(p.dmg * 0.25)); an.nextBurnAt = now + 500; }
              addFloatingText(an.x, an.y - 28, p.isFire ? `🔥🏹 -${p.dmg}` : `🏹 -${p.dmg}`, p.isFire ? '#fb923c' : '#38bdf8');
              if (an.hp <= 0) {
                const hideDrop = (an.kind === 'polar_bear' || an.kind === 'tiger' || an.kind === 'deer') ? 2 : 1;
                state.animals.splice(aIdx, 1); state.rawMeat += 2; state.res_hide = (state.res_hide || 0) + hideDrop; state.gold += 14; state.xp += 12; syncPlayerLevel(); updateHUD();
              }
              break;
            }
          }
        }
      }
      if (hit) { state.projectiles.splice(i, 1); continue; }
    } else if (p.target) {
      if (Math.hypot(p.x - p.target.x, p.y - p.target.y) < (p.aoeRadius ? 32 : 25)) {
        if (p.aoeRadius) {
          spawnCombatEffect('explosion', p.x, p.y, p.aoeRadius);
          SoundEngine.playHitStone();
          // Урон по области (Бронемашина!) по всем врагам в радиусе
          for (let k = (state.activeRaidEnemies || []).length - 1; k >= 0; k--) {
            const re = state.activeRaidEnemies[k];
            if (Math.hypot(re.x - p.x, re.y - p.y) <= p.aoeRadius) {
              damageRaidEnemy(k, p.dmg || 20, p.killerGuard || null, false);
            }
          }
          for (let k = state.tribeUnits.length - 1; k >= 0; k--) {
            const tu = state.tribeUnits[k];
            if (Math.hypot(tu.x - p.x, tu.y - p.y) <= p.aoeRadius) {
              tu.hp -= (p.dmg || 20);
              addFloatingText(tu.x, tu.y - 26, `💥 -${Math.round(p.dmg || 20)}`, '#fb923c');
              if (tu.hp <= 0) handleTribeUnitDefeated(k, p.killerGuard || null);
            }
          }
        } else {
          if (p.target.isRaidEnemy) {
            const rIdx = (state.activeRaidEnemies || []).indexOf(p.target);
            if (rIdx !== -1) damageRaidEnemy(rIdx, p.dmg || 10, p.killerGuard || null, false);
          } else {
            p.target.hp -= (p.dmg || 8);
            addFloatingText(p.target.x, p.target.y - 26, `-${Math.round(p.dmg || 8)}`, '#fde047');
            if (p.target.hp <= 0) {
              const idx = state.tribeUnits.indexOf(p.target);
              if (idx !== -1) handleTribeUnitDefeated(idx, p.killerGuard || null);
            }
          }
        }
        state.projectiles.splice(i, 1); continue;
      }
    }

    if (p.life <= 0) state.projectiles.splice(i, 1);
  }
}

// Пункт 1 и 16: Воины племён реально доходят в набег через мосты (A*) + возрождаются при подходе к пустому незахваченному лагерю!
function updateTribeUnitsAI(dt) {
  const cityCenterX = 210 * TILE_W, cityCenterY = 151 * TILE_H;
  const now = Date.now();

  // Если игрок подошёл вплотную к незахваченному лагерю, а воинов там 0 — возрождаем текущую волну защитников!
  state.tribes.forEach(tr => {
    if (tr.captured) return;
    const campCx = (tr.campTx + 2) * TILE_W;
    const campCy = (tr.campTy + 2) * TILE_H;
    if (Math.hypot(player.x - campCx, player.y - campCy) < 280) {
      const alive = state.tribeUnits.filter(u => u.tribeId === tr.id).length;
      if (alive === 0) {
        spawnTribeReinforcementWave(tr.id, tr.captureWave || 1);
        SoundEngine.playAlert();
        addFloatingText(campCx, campCy - 44, t('msg.tribe_defenders', { name: getTribeName(tr), wave: tr.captureWave || 1 }), '#ef4444');
      }
    }
  });

  for (let i = state.tribeUnits.length - 1; i >= 0; i--) {
    const u = state.tribeUnits[i];
    const tr = state.tribes.find(t => t.id === u.tribeId);
    if (!tr) continue;
    if (u.shootCooldown > 0) u.shootCooldown -= dt;

    let goalX = null, goalY = null;

    const rivalId = u.targetTribeId || tr.warWithTribeId;
    if (rivalId && (u.roleMode === 'assault' || tr.warWithTribeId)) {
      const targetEnemy = state.tribeUnits.find(e => e.tribeId === rivalId);
      if (targetEnemy) {
        goalX = targetEnemy.x; goalY = targetEnemy.y;
        if (Math.hypot(targetEnemy.x - u.x, targetEnemy.y - u.y) < 38) {
          targetEnemy.hp -= u.dmg * dt;
          if (targetEnemy.hp <= 0) {
            const idxE = state.tribeUnits.indexOf(targetEnemy);
            if (idxE !== -1) handleTribeUnitDefeated(idxE);
          }
        }
      } else {
        u.roleMode = 'patrol'; u.targetTribeId = null; tr.warWithTribeId = null;
      }
    } else if (tr.status === 'war') {
      const distPlayer = Math.hypot(player.x - u.x, player.y - u.y);
      let nearGuard = null, bestGD = 380;
      state.cityGuards.forEach(g => {
        if ((g.recoveringUntil || 0) > now) return;
        const d = Math.hypot(g.x - u.x, g.y - u.y);
        if (d < bestGD) { bestGD = d; nearGuard = g; }
      });

      let targetObj = null, targetIsPlayer = false;
      if (nearGuard && (!state.onTowerUid || u.isRanged || bestGD <= distPlayer)) targetObj = nearGuard;
      else if (distPlayer < 350) { targetObj = player; targetIsPlayer = true; }

      if (targetObj) {
        const d = Math.hypot(targetObj.x - u.x, targetObj.y - u.y);
        if (u.isRanged && d < 280) {
          if (d > 175) { goalX = targetObj.x; goalY = targetObj.y; }
          if (u.shootCooldown <= 0) {
            u.shootCooldown = 80;
            const aimY = (targetIsPlayer && state.onTowerUid) ? targetObj.y - 54 : targetObj.y - 14;
            const ang = Math.atan2(aimY - u.y, targetObj.x - u.x);
            state.projectiles.push({ x: u.x, y: u.y - 16, vx: Math.cos(ang) * 7.5, vy: Math.sin(ang) * 7.5, life: 54, fromEnemy: true, dmg: 9 });
          }
        } else {
          goalX = targetObj.x; goalY = targetObj.y;
          if (d < 36) {
            if (targetIsPlayer) damagePlayer(u.dmg * dt, false);
            else {
              targetObj.hp -= u.dmg * 1.15 * dt;
              if (targetObj.hp <= 0) sendGuardToHospital(targetObj);
            }
          }
        }
      } else if (u.roleMode === 'raid') {
        const raiderGoal = raiderAttackOrLootBase(u, dt);
        goalX = raiderGoal ? raiderGoal.x : cityCenterX;
        goalY = raiderGoal ? raiderGoal.y : cityCenterY;
      }
    }

    if (goalX !== null && goalY !== null) {
      moveUnitTowardsGoal(u, goalX, goalY, u.speed, dt, 11);
    } else if (!(u.isRanged && tr.status === 'war' && Math.hypot(player.x - u.x, player.y - u.y) < 280)) {
      u.moveTimer -= dt;
      if (u.moveTimer <= 0) {
        u.moveTimer = 90 + Math.random() * 120;
        const ang = Math.random() * Math.PI * 2;
        u.vx = Math.cos(ang) * 0.55; u.vy = Math.sin(ang) * 0.55;
      }
      if (Math.hypot(u.x - u.homeX, u.y - u.homeY) > 175) {
        moveUnitTowardsGoal(u, u.homeX, u.homeY, 1.2, dt, 11);
      } else {
        if (u.vx < -0.05) u.facingLeft = true; else if (u.vx > 0.05) u.facingLeft = false;
        moveEntitySmart(u, u.vx * dt, u.vy * dt, 11);
      }
    }
    // Мягкое расталкивание воинов (separation steering, dist < 34px), чтобы не слипались 1-в-1!
    for (let j = i - 1; j >= 0; j--) {
      const o = state.tribeUnits[j];
      const dxS = u.x - o.x, dyS = u.y - o.y;
      const dS = Math.hypot(dxS, dyS);
      if (dS > 0.5 && dS < 34) {
        const push = (34 - dS) * 0.14;
        const nx = (dxS / dS) * push, ny = (dyS / dS) * push;
        moveEntitySmart(u, nx, ny, 10);
        moveEntitySmart(o, -nx, -ny, 10);
      }
    }
  }
}

// Гарнизон (3 класса: Пехота / Лучники / Бронемашины), Ловушки периметра и Энерго-Турели
function updateCityGuardsAndTowers(dt) {
  const now = Date.now();
  const raidEnemies = state.activeRaidEnemies || [];
  const hostileTribes = state.tribeUnits.filter(u => state.tribes.find(t => t.id === u.tribeId)?.status === 'war');
  const allHostiles = [...raidEnemies, ...hostileTribes];
  const cityIntruders = allHostiles.filter(u => {
    const ux = u.x / TILE_W, uy = u.y / TILE_H;
    return ux >= 118 && ux <= 182 && uy >= 82 && uy <= 138;
  });

  state.cityGuards.forEach(g => {
    if (g.shootCooldown > 0) g.shootCooldown -= dt;
    if (g.attackAnimTimer > 0) g.attackAnimTimer -= dt;
    if (g.hurtAnimTimer > 0) g.hurtAnimTimer -= dt;
    if (Math.hypot(g.vx || 0, g.vy || 0) > 0.1) g.walkPhase = (g.walkPhase || 0) + 0.16 * dt;

    if (g.recoveringUntil && g.recoveringUntil > now) { g.vx = 0; g.vy = 0; return; }
    if (g.recoveringUntil && g.recoveringUntil <= now) {
      g.recoveringUntil = 0; g.hp = g.maxHp;
      const sp = getSafeBaseSpawnPoint(state.cityGuards.indexOf(g) + 1);
      g.x = sp.x; g.y = sp.y; g.homeX = sp.x; g.homeY = sp.y;
      addFloatingText(g.x, g.y - 38, t('msg.guard_back', { name: getGuardShortName(g) }), '#4ade80');
    }

    let target = null;
    let fallbackCampX = null, fallbackCampY = null;

    if (g.assaultTargetTribeId) {
      const tTribe = state.tribes.find(t => t.id === g.assaultTargetTribeId);
      if (!tTribe || tTribe.captured) {
        g.assaultTargetTribeId = null;
      } else {
        target = state.tribeUnits.find(u => u.tribeId === g.assaultTargetTribeId);
        fallbackCampX = (tTribe.campTx + 2) * TILE_W;
        fallbackCampY = (tTribe.campTy + 4) * TILE_H;
      }
    }
    if (!target && cityIntruders.length > 0) {
      let bestD = Infinity;
      cityIntruders.forEach(u => {
        const d = Math.hypot(u.x - g.x, u.y - g.y);
        if (d < bestD) { bestD = d; target = u; }
      });
    }
    if (!target && !g.assaultTargetTribeId) {
      let bestD = 520;
      allHostiles.forEach(u => {
        const d = Math.hypot(u.x - g.x, u.y - g.y);
        if (d < bestD) { bestD = d; target = u; }
      });
    }

    if (target) {
      const dist = Math.hypot(target.x - g.x, target.y - g.y);
      const isRangedUnit = Boolean(g.isRanged || g.traitId === 'hawkeye');
      const fireRange = g.attackRange || (isRangedUnit ? 295 : 40);

      if (isRangedUnit && dist < fireRange) {
        // Лучники держат дистанцию позади пехоты!
        if (!g.isVehicle && dist < 110) {
          const away = Math.atan2(g.y - target.y, g.x - target.x);
          moveEntitySmart(g, Math.cos(away) * g.speed * 0.7 * dt, Math.sin(away) * g.speed * 0.7 * dt, 11);
        } else {
          g.vx = 0; g.vy = 0;
        }
        g.facingLeft = target.x < g.x;
        if (g.shootCooldown <= 0) {
          g.shootCooldown = g.attackCdMax || 46;
          g.attackAnimTimer = 16;
          const ang = Math.atan2(target.y - g.y, target.x - g.x);
          const shotDmg = Math.round((g.dmg * 11) * (1 + getHangarCombatBonus()));
          if (g.isVehicle) {
            if (typeof SoundManager !== 'undefined') SoundManager.playSfx('armored_shot', 160, 0.85, 450, 'vehicle');
            else SoundEngine.playHitStone();
            spawnCombatEffect('muzzle', g.x + Math.cos(ang) * 28, g.y - 22, 22);
          } else {
            SoundEngine.playBowShot();
          }
          state.projectiles.push({
            x: g.x, y: g.y - 18,
            vx: Math.cos(ang) * (g.isVehicle ? 9.6 : 8.6),
            vy: Math.sin(ang) * (g.isVehicle ? 9.6 : 8.6),
            life: 52, target, dmg: shotDmg,
            aoeRadius: g.aoeRadius || 0,
            killerGuard: g
          });
        }
      } else {
        moveUnitTowardsGoal(g, target.x, target.y, g.speed, dt, 11);
        if (dist < 40 && g.shootCooldown <= 0) {
          g.shootCooldown = g.attackCdMax || 32;
          g.attackAnimTimer = 14;
          let curDmg = Math.round((g.dmg * 10) * (1 + getHangarCombatBonus()));
          if (g.traitId === 'berserk' && g.hp < g.maxHp * 0.5) curDmg *= 2;
          SoundEngine.playHitAnimal();
          if (target.isRaidEnemy) {
            const rIdx = raidEnemies.indexOf(target);
            if (rIdx !== -1) damageRaidEnemy(rIdx, curDmg, g, false);
          } else {
            target.hp -= curDmg;
            addFloatingText(target.x, target.y - 26, `⚔️ -${curDmg}`, '#fde047');
            if (target.hp <= 0) {
              const idx = state.tribeUnits.indexOf(target);
              if (idx !== -1) handleTribeUnitDefeated(idx, g);
            }
          }
        }
      }
    } else if (fallbackCampX !== null) {
      moveUnitTowardsGoal(g, fallbackCampX, fallbackCampY, g.speed, dt, 11);
    } else if (Math.hypot(g.homeX - g.x, g.homeY - g.y) > 28) {
      moveUnitTowardsGoal(g, g.homeX, g.homeY, 1.85, dt, 11);
    } else {
      g.vx = 0; g.vy = 0;
    }
  });

  // Оборонительные ловушки периметра (Шипы Ур.1-3, Одноразовые Мины Ур.1-3, Энерго-Турели Ур.1-3)
  if (allHostiles.length > 0) {
    scenes.world.buildings.forEach(b => {
      if (b.isConstructing) return;
      const lv = Math.max(1, b.level || 1);
      const bx = (b.tx + b.w / 2) * TILE_W, by = (b.ty + b.h / 2) * TILE_H;
      if (b.type === 'trap_spikes') {
        b.spikeTick = (b.spikeTick || 0) - dt;
        const hits = allHostiles.filter(u => Math.hypot(u.x - bx, u.y - by) < 62);
        hits.forEach(u => {
          u.x -= (u.vx || 0) * 0.52;
          u.y -= (u.vy || 0) * 0.52;
        });
        if (hits.length > 0 && b.spikeTick <= 0) {
          b.spikeTick = 32;
          const spDmg = 5 + lv * 4;
          spawnCombatEffect('sparks', bx, by, 26);
          SoundEngine.playHitStone();
          hits.forEach(u => {
            if (u.isRaidEnemy) {
              const rIdx = (state.activeRaidEnemies || []).indexOf(u);
              if (rIdx !== -1) damageRaidEnemy(rIdx, spDmg, null, false);
            } else {
              u.hp -= spDmg;
              addFloatingText(u.x, u.y - 24, `⚙️ -${spDmg}`, '#fca5a5');
              if (u.hp <= 0) {
                const idx = state.tribeUnits.indexOf(u);
                if (idx !== -1) handleTribeUnitDefeated(idx);
              }
            }
          });
        }
      } else if (b.type === 'trap_minefield' && !b.mineDepleted) {
        const triggerUnit = allHostiles.find(u => Math.hypot(u.x - bx, u.y - by) < 62);
        if (triggerUnit) {
          b.mineDepleted = true;
          const blastDmg = 55 + (lv - 1) * 32;
          const blastRad = 96 + lv * 14;
          spawnCombatEffect('explosion', bx, by, blastRad);
          SoundEngine.playAlert();
          addFloatingText(bx, by - 32, t('msg.trap_mine_boom'), '#fb923c');
          for (let k = (state.activeRaidEnemies || []).length - 1; k >= 0; k--) {
            const re = state.activeRaidEnemies[k];
            if (Math.hypot(re.x - bx, re.y - by) < blastRad) {
              const mult = re.isBoss ? 1.4 : 1.0;
              damageRaidEnemy(k, Math.round(blastDmg * mult), null, true);
            }
          }
          for (let k = state.tribeUnits.length - 1; k >= 0; k--) {
            const u = state.tribeUnits[k];
            if (Math.hypot(u.x - bx, u.y - by) < blastRad) {
              u.hp -= blastDmg;
              if (u.hp <= 0) handleTribeUnitDefeated(k);
            }
          }
        }
      } else if (b.type === 'trap_turret') {
        // Огневые точки требуют энергии от Центральной Печи!
        if (state.furnaceFrozen) return;
        b.shotCd = (b.shotCd || 0) - dt;
        if (b.shotCd <= 0) {
          const range = 365 + lv * 50;
          const target = allHostiles.find(u => Math.hypot(u.x - bx, u.y - by) < range);
          if (target) {
            const ang = Math.atan2(target.y - by, target.x - bx);
            spawnCombatEffect('muzzle', bx + Math.cos(ang) * 18, by - 16, 18);
            SoundEngine.playBowShot();
            state.projectiles.push({ x: bx, y: by - 14, vx: Math.cos(ang) * 10.2, vy: Math.sin(ang) * 10.2, life: 52, target, dmg: 10 + lv * 6 });
            b.shotCd = Math.max(16, 36 - lv * 6);
          }
        }
      } else if (b.type === 'hangar') {
        b.shotCd = (b.shotCd || 0) - dt;
        if (b.shotCd <= 0) {
          const target = allHostiles.find(u => Math.hypot(u.x - bx, u.y - by) < 460);
          if (target) {
            const ang = Math.atan2(target.y - by, target.x - bx);
            spawnCombatEffect('muzzle', bx, by - 18, 22);
            state.projectiles.push({ x: bx, y: by - 16, vx: Math.cos(ang) * 9.2, vy: Math.sin(ang) * 9.2, life: 60, target, dmg: 18 + lv * 8, aoeRadius: 72 });
            b.shotCd = Math.max(42, 76 - lv * 10);
          }
        }
      }
    });
  }

  if (towerShotCooldown <= 0 && allHostiles.length > 0) {
    scenes.world.buildings.forEach(b => {
      if (b.type !== 'tower') return;
      const bx = (b.tx + 1) * TILE_W, by = (b.ty + 0.5) * TILE_H;
      const target = allHostiles.find(u => Math.hypot(u.x - bx, u.y - by) < 390);
      if (target) {
        const ang = Math.atan2(target.y - by, target.x - bx);
        state.projectiles.push({ x: bx, y: by, vx: Math.cos(ang) * 8.0, vy: Math.sin(ang) * 8.0, life: 54, target, dmg: 9 });
        towerShotCooldown = 42;
      }
    });
  }
}

// =========================================================================
// 13. HUD, ХОТБАР С КНОПКОЙ «РЮКЗАК», КВЕСТЫ И DELTA-TIME ЦИКЛ (БЕЗ ТОРМОЗОВ)
// =========================================================================
function updateWeatherAndDayBadge() {
  const el = document.getElementById('weatherBadge');
  if (!el) return;
  const info = getDayPhaseInfo();
  const phaseKey = info.phase === 'day' ? 'day.morning' : (info.phase === 'evening' ? 'day.evening' : 'day.night');
  const wStr = t(`weather.${state.weather === 'night' ? 'sunny' : (state.weather || 'sunny')}`) || t('weather.sunny');
  el.textContent = `${t(phaseKey)} · ${wStr}`;
}

function setWeather(wType, silent = false) {
  state.weather = wType === 'night' ? 'sunny' : wType;
  updateWeatherAndDayBadge();
  SoundEngine.updateWeatherAmbience(state.weather);
  if (!silent && state.weather === 'storm') SoundEngine.playThunder();
}

function tickWorldResourceRespawns() {
  if (!Array.isArray(state.worldRespawnQueue) || state.worldRespawnQueue.length === 0) return;
  const now = Date.now();
  const w = scenes.world;
  if (!w || !Array.isArray(w.resources)) return;
  for (let i = state.worldRespawnQueue.length - 1; i >= 0; i--) {
    const item = state.worldRespawnQueue[i];
    if (now < (item.respawnAt || 0)) continue;
    const occupiedRes = w.resources.some(r => r.tx === item.tx && r.ty === item.ty);
    const occupiedBld = w.buildings.some(b => item.tx >= b.tx && item.tx < b.tx + b.w && item.ty >= b.ty && item.ty < b.ty + b.h);
    const nearPlayer = Math.hypot((item.tx + 0.5) * TILE_W - player.x, (item.ty + 0.5) * TILE_H - player.y) < 120;
    if (nearPlayer) continue;
    state.worldRespawnQueue.splice(i, 1);
    if (!occupiedRes && !occupiedBld) {
      w.resources.push({
        uid: `wresp_${now}_${i}`,
        type: item.type,
        tool: item.tool,
        tx: item.tx,
        ty: item.ty,
        hp: item.maxHp || 4,
        maxHp: item.maxHp || 4,
        isYoung: Boolean(item.isYoung)
      });
    }
  }
}

function renderSaplingBar() {
  document.getElementById('saplingBar').innerHTML = SAPLING_OPTIONS.map(o => `
    <button class="sap-btn ${state.selectedSapling === o.id ? 'active' : ''}" onclick="selectSaplingType('${o.id}')">
      ${texIcon(o.icon, 18)} <span>${t(`sap.${o.id}`)}</span>
    </button>
  `).join('');
}
function selectSaplingType(sType) { SoundEngine.playClick(); state.selectedSapling = sType; renderSaplingBar(); }

function setFenceDir(dir) {
  state.fenceDir = dir === 'h' ? 'h' : 'v';
  const vBtn = document.getElementById('fDir-v'), hBtn = document.getElementById('fDir-h');
  if (vBtn) vBtn.classList.toggle('active', state.fenceDir === 'v');
  if (hBtn) hBtn.classList.toggle('active', state.fenceDir === 'h');
  const bBtn = document.getElementById('btnFenceDirBuild');
  if (bBtn) bBtn.textContent = state.fenceDir === 'v' ? t('buildbar.rotate_v') : t('buildbar.rotate_h');
}
function toggleFenceDir() { SoundEngine.playClick(); setFenceDir(state.fenceDir === 'v' ? 'h' : 'v'); }

// Пункт 5 и 6 + V14: 7 слотов (строгий фильтр используемых в руках предметов!) + кнопка «🎒 Рюкзак»
function renderHotbarUI() {
  if (typeof sanitizeHotbarConfig === 'function') sanitizeHotbarConfig();
  const hb = document.getElementById('hotbarContainer');
  const cfg = state.hotbarConfig || DEFAULT_HOTBAR_7;

  hb.innerHTML = cfg.map((toolId, idx) => {
    const owned = toolId && isHotbarItemOwned(toolId);
    const s = owned ? getHotbarItemSpec(toolId) : { id: null, name: t('common.empty'), icon: '' };
    const cnt = owned ? (s.ammoKey ? (state[s.ammoKey] || 0) : (s.countKey ? (state[s.countKey] || 0) : '')) : '';
    return `
      <div class="hot-slot ${state.activeSlot === idx ? 'active' : ''}" onpointerdown="event.stopPropagation(); selectHotbarSlot(${idx})">
        <span class="hot-key">${idx + 1}</span>
        ${cnt !== '' ? `<span class="hot-count">${cnt}</span>` : ''}
        ${s.icon ? texIcon(s.icon, 26) : '<span style="font-size:12px;opacity:0.35;">—</span>'}
        <span class="hot-name">${s.name}</span>
      </div>
    `;
  }).join('') +
    `<div class="hot-slot backpack-btn" title="${t('hud.backpack_title', { key: formatKeyCode((state.keybinds || DEFAULT_KEYBINDS).backpack) })}" onpointerdown="event.stopPropagation(); openBackpackPanel()">
      <span style="font-size:18px;">🎒</span>
      <span class="hot-name">${t('hud.backpack')}</span>
    </div>`;

  const curSlotId = getActiveHotbarTool().id;
  const sapEl = document.getElementById('saplingBar');
  if (sapEl) sapEl.classList.remove('show');
  const fenceBar = document.getElementById('fenceDirBar');
  if (fenceBar) fenceBar.classList.toggle('show', curSlotId === 'place_fence');
}

function toggleQuestCollapse() {
  const qb = document.getElementById('questBox');
  if (!qb) return;
  qb.classList.toggle('collapsed');
  SoundEngine.playClick();
}

function selectHotbarSlot(idx) {
  if (idx < 0 || idx >= 7) return;
  SoundEngine.playClick();
  state.activeSlot = idx;
  renderHotbarUI();
  const s = getActiveHotbarTool();
  if (s.id === 'medkit' && state.medkits > 0 && state.hp < getPlayerMaxHp()) {
    state.medkits--;
    state.hp = Math.min(getPlayerMaxHp(), state.hp + 75);
    addFloatingText(player.x, player.y - 44, t('msg.medkit_used'), '#4ade80');
    updateHUD();
  }
}

function updateHUD() {
  updatePlayerNameUI();
  const maxHp = getPlayerMaxHp();
  document.getElementById('hpBarFill').style.width = `${Math.max(0, Math.min(100, (state.hp / maxHp) * 100))}%`;
  document.getElementById('hpValText').textContent = Math.max(0, Math.round(state.hp));
  const foodBar = document.getElementById('foodBarFill');
  foodBar.style.width = `${Math.max(0, state.food)}%`;
  foodBar.classList.toggle('low', state.food < 30);
  document.getElementById('foodValText').textContent = Math.round(state.food);

  const lvlEl = document.getElementById('hudLevelBadge');
  if (lvlEl) lvlEl.textContent = state.skillPoints > 0
    ? t('hud.level_points', { level: state.level, points: state.skillPoints })
    : t('hud.level_short', { level: state.level });

  const armorKey = state.equippedArmor || 'none';
  const armorSpec = ARMOR_SPECS[armorKey] || ARMOR_SPECS.none;
  const armorEl = document.getElementById('hudArmorBadge');
  if (armorEl) armorEl.innerHTML = `${armorKey !== 'none' ? texIcon(armorSpec.icon, 14) : '🛡️'} ${t(`armor.${armorKey}`).split(' (')[0]}`;

  const now = Date.now(), buffs = [];
  if (state.activeBuffs?.speedUntil > now) buffs.push(t('hud.buff_speed', { time: formatDuration(Math.ceil((state.activeBuffs.speedUntil - now) / 1000)) }));
  if (state.activeBuffs?.travelerSpeedUntil > now) buffs.push(t('hud.buff_traveler', { time: formatDuration(Math.ceil((state.activeBuffs.travelerSpeedUntil - now) / 1000)) }));
  if (state.activeBuffs?.shieldUntil > now) buffs.push(t('hud.buff_shield', { time: formatDuration(Math.ceil((state.activeBuffs.shieldUntil - now) / 1000)) }));
  if (state.activeBuffs?.stoneSkinUntil > now) buffs.push(t('hud.buff_stone_skin', { time: formatDuration(Math.ceil((state.activeBuffs.stoneSkinUntil - now) / 1000)) }));
  if (state.activeBuffs?.frostShieldUntil > now) buffs.push(t('hud.buff_frost_shield', { time: formatDuration(Math.ceil((state.activeBuffs.frostShieldUntil - now) / 1000)) }));
  if (state.activeBuffs?.miningUntil > now) buffs.push(t('hud.buff_mining', { time: formatDuration(Math.ceil((state.activeBuffs.miningUntil - now) / 1000)) }));
  if (state.food < 25) buffs.push(t('hud.buff_hunger'));
  const bRow = document.getElementById('activeBuffsRow');
  if (bRow) bRow.innerHTML = buffs.map(b => `<span class="buff-chip">${b}</span>`).join('');

  updateStarsUIState();
  updateBaseHudStrip();
  syncSceneBodyClasses();
  if (state.scene === 'interior' && typeof renderInteriorUi === 'function') renderInteriorUi();
  renderHotbarUI();
  renderPcHotkeyHint();
  updateQuestChain();
}

function updateQuestChain() {
  const fLv = getFurnaceLevel();
  const hasWarehouse = scenes.world.buildings.some(b => b.type === 'warehouse' && !b.isConstructing);
  const hasWorkshop = scenes.world.buildings.some(b => b.type === 'workshop' && !b.isConstructing);
  const hasBarracksOrTrap = scenes.world.buildings.some(b => (b.type === 'barracks' || BUILDINGS_CATALOG[b.type]?.isTrap) && !b.isConstructing);
  const hasHangar = scenes.world.buildings.some(b => b.type === 'hangar' && !b.isConstructing);
  const relCount = Object.values(state.relics || {}).filter(Boolean).length;

  if (state.questStep === 0 && hasWarehouse) state.questStep = 1;
  if (state.questStep === 1 && fLv >= 2) state.questStep = 2;
  if (state.questStep === 2 && hasWorkshop) state.questStep = 3;
  if (state.questStep === 3 && fLv >= 3) state.questStep = 4;
  if (state.questStep === 4 && hasBarracksOrTrap) state.questStep = 5;
  if (state.questStep === 5 && fLv >= 4 && hasHangar) state.questStep = 6;
  if (state.questStep === 6 && relCount >= 4) state.questStep = 7;

  document.getElementById('questStepBadge').textContent = `${state.questStep + 1}/8`;
  document.getElementById('questText').textContent = t(`squest.${state.questStep}`, { count: relCount, flv: fLv });
}

let activeDialogContext = null;

function refreshActiveDialog() {
  if (!activeDialogContext) return;
  const ctxDlg = activeDialogContext;
  if (ctxDlg.type === 'death') renderDeathDialog();
  else if (ctxDlg.type === 'merchant') openWanderingMerchantModal(true);
  else if (ctxDlg.type === 'shop') openShopModal(true);
  else if (ctxDlg.type === 'hospital') openHospitalModal(true);
  else if (ctxDlg.type === 'npc') openGenericNpcModal(ctxDlg.npc, true);
}

function renderDeathDialog() {
  const m = document.getElementById('dialogModal');
  document.getElementById('dlgName').textContent = t('dlg.death.title');
  document.getElementById('dlgText').textContent = t('dlg.death.text');
  document.getElementById('dlgBtns').innerHTML = `<button class="dlg-btn red" onclick="closeModal()">${t('common.continue')}</button>`;
  m.classList.add('open');
}

function handlePlayerDeath() {
  resetMovementInputs();
  if (state.onTowerUid) toggleClimbTower();
  state.isMounted = false; state.isOnBoat = false;
  state.hp = getPlayerMaxHp(); state.food = 85;
  state.scene = 'world';
  const sp = getSafeBaseSpawnPoint(0);
  player.x = sp.x;
  player.y = sp.y;
  player.z = 0;
  syncSceneBodyClasses();
  if (typeof EndgameSystem !== 'undefined') EndgameSystem.updateMineDrillBarUI();
  invalidateTerrainChunks(); markMinimapDirty(); snapCameraToScene();
  SoundEngine.playAlert();
  activeDialogContext = { type: 'death' };
  renderDeathDialog();
  updateHUD();
  if (typeof renderMinimap === 'function') renderMinimap();
}

function damagePlayer(amount, isRangedAttack = false) {
  if (state.onTowerUid && !isRangedAttack) return;
  const armorSpec = ARMOR_SPECS[state.equippedArmor || 'none'] || ARMOR_SPECS.none;
  const diffDmg = getDifficultySpec().enemyDmgMult || 1.0;
  let finalDmg = amount * diffDmg * (1 - armorSpec.reduction);
  if (state.activeBuffs?.shieldUntil > Date.now()) finalDmg *= 0.65;
  if (state.activeBuffs?.stoneSkinUntil > Date.now()) finalDmg *= 0.65;
  state.hp -= finalDmg;
  player.hitFlash = 8;
  if (hurtSoundCooldown <= 0) { SoundEngine.playPlayerHurt(); hurtSoundCooldown = 36; }
  updateHUD();
  if (state.hp <= 0) handlePlayerDeath();
}

// Пункт 17: Нормализация скорости через dt (исключает «замедленное действие» на слабых устройствах!)
let hurtSoundCooldown = 0, towerShotCooldown = 0, uiRefreshTick = 0;
let lastLogicTime = performance.now();

setInterval(() => {
  const nowPerf = performance.now();
  const dt = Math.max(0.5, Math.min(2.6, (nowPerf - lastLogicTime) / 16.67));
  lastLogicTime = nowPerf;
  pathsComputedThisTick = 0;

  if (hurtSoundCooldown > 0) hurtSoundCooldown -= dt;
  if (towerShotCooldown > 0) towerShotCooldown -= dt;
  if (player.ramCooldown > 0) player.ramCooldown -= dt;
  const nowMs = Date.now();

  // 1) Движение игрока
  if (!state.onTowerUid) {
    const wasAir = player.z > 0;
    if (player.z > 0 || player.vz > 0) {
      player.z += player.vz * dt; player.vz -= 0.65 * dt;
      if (player.z <= 0) {
        player.z = 0; player.vz = 0;
        if (wasAir && typeof SoundManager !== 'undefined') SoundManager.playLandTap();
      }
    }
    const isJumping = player.z > 8;

    let mx = joyVec.x, my = joyVec.y;
    if (keys['KeyW'] || keys['ArrowUp']) my = -1;
    if (keys['KeyS'] || keys['ArrowDown']) my = 1;
    if (keys['KeyA'] || keys['ArrowLeft']) mx = -1;
    if (keys['KeyD'] || keys['ArrowRight']) mx = 1;

    // Автоподход к зданию/лифту (отменяется при любом ручном движении!)
    if (Math.hypot(mx, my) > 0.08) {
      state.autoWalkTarget = null;
    } else if (state.autoWalkTarget) {
      const aw = state.autoWalkTarget;
      const dxA = aw.x - player.x, dyA = aw.y - player.y;
      const distA = Math.hypot(dxA, dyA);
      if (distA <= 42) {
        state.autoWalkTarget = null;
        if (typeof aw.onArrive === 'function') aw.onArrive();
      } else if (nowMs - (aw.startedAt || 0) > 9000) {
        state.autoWalkTarget = null;
      } else {
        mx = dxA / distA;
        my = dyA / distA;
      }
    }
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    if (mx < -0.05) player.facingLeft = true; else if (mx > 0.05) player.facingLeft = false;

    const ptx = Math.floor(player.x / TILE_W), pty = Math.floor(player.y / TILE_H);
    document.getElementById('biomeBadge').textContent = getBiomeAtTile(ptx, pty);

    const cur = curSceneData();
    const gUnder = cur.ground[pty] && cur.ground[pty][ptx];
    let spd = state.isOnBoat ? 4.8 : (gUnder === 1 ? 4.4 : 3.55);
    const joyMag = Math.hypot(joyVec.x, joyVec.y);
    if (joyMag > 0.88) spd *= 1.25; // Спринт при максимальном отклонении джойстика!
    if (gUnder === 5 && !(state.isMounted && state.activeMount === 'camel')) spd *= 0.88;
    if (gUnder === 7 && !state.isOnBoat) spd *= 1.12; // Лёгкое скольжение по замёрзшему льду!
    if (state.isMounted && state.activeMount && MOUNTS_CATALOG[state.activeMount]) {
      spd *= MOUNTS_CATALOG[state.activeMount].speedMult * (state.upgrades?.horse_saddle ? 1.15 : 1.0);
    }
    spd *= getHungerFactor();
    if (state.activeBuffs?.speedUntil > nowMs) spd *= 1.30;
    if (state.activeBuffs?.travelerSpeedUntil > nowMs) spd *= 1.15;
    if (state.starsPurchases?.fox_pet && state.petStates?.fox_pet?.mode === 'follow') spd *= 1.15;
    if (typeof SocialCoop !== 'undefined') SocialCoop.tickCoopSync();

    player.vx = mx * spd * dt;
    player.vy = my * spd * dt;
    if ((player.stunTimer || 0) > 0) {
      player.stunTimer = Math.max(0, player.stunTimer - dt);
      player.vx = 0; player.vy = 0;
    }
    const isActuallyMoving = len > 0.1 && (player.stunTimer || 0) <= 0;
    if (typeof SoundManager !== 'undefined') {
      SoundManager.updateMovementSfx(isActuallyMoving, gUnder, Boolean(state.isOnBoat), isJumping);
    }
    if (isActuallyMoving) {
      spendHunger(0.0045 * dt);
      if (state.scene === 'world') {
        revealFogAtTile(ptx, pty, state.isMounted || state.isOnBoat ? 13 : 10);
        markMinimapDirty();
      }

      const mSpec = state.isMounted && state.activeMount ? MOUNTS_CATALOG[state.activeMount] : null;
      if (mSpec && mSpec.ramDmg > 0 && player.ramCooldown <= 0 && state.scene === 'world') {
        const hitIdx = state.tribeUnits.findIndex(u =>
          state.tribes.find(t => t.id === u.tribeId)?.status === 'war' &&
          Math.hypot(u.x - player.x, u.y - player.y) < 42
        );
        if (hitIdx !== -1) {
          const u = state.tribeUnits[hitIdx];
          u.hp -= mSpec.ramDmg;
          u.x += mx * 36; u.y += my * 36;
          player.ramCooldown = 35;
          SoundEngine.playHitAnimal();
          addFloatingText(u.x, u.y - 36, t('msg.ram_hit', { dmg: mSpec.ramDmg }), '#fde047');
          if (u.hp <= 0) handleTribeUnitDefeated(hitIdx);
        }
      }
    }

    if (!isPointBlocked(player.x + player.vx, player.y, player.radius, isJumping, state.isOnBoat)) player.x += player.vx;
    if (!isPointBlocked(player.x, player.y + player.vy, player.radius, isJumping, state.isOnBoat)) player.y += player.vy;
  }

  // 2) Контракты рабочих
  for (let i = state.activeJobs.length - 1; i >= 0; i--) {
    const job = state.activeJobs[i];
    if (nowMs >= job.finishAt) {
      state.activeJobs.splice(i, 1);
      if (!state.chestStorage['b_loot_storage']) state.chestStorage['b_loot_storage'] = {};
      const bag = state.chestStorage['b_loot_storage'];
      const mult = (state.starsPurchases?.double_loot ? 2 : 1) * (state.clan ? 1.1 : 1.0);
      Object.entries(job.reward).forEach(([k, v]) => { bag[k] = (bag[k] || 0) + Math.round(v * mult); });
      addFloatingText(player.x, player.y - 48, t('msg.job_done', { worker: getWorkerContractName(job.contractId, job.worker) }), '#4ade80');
      if (state.activePanel === 'workers') renderWorkersPanel();
    }
  }

  updatePetsAI(dt);
  updateAllProjectiles(dt);

  uiRefreshTick += dt;
  if (uiRefreshTick >= 45) {
    uiRefreshTick = 0;
    updateHUD();
    if (state.activePanel === 'workers') renderWorkersPanel();
    if (state.activePanel === 'war') {
      if (state.activeWarTab === 'army') renderArmyPanel();
      else renderTribesPanel();
    }
  }

  // 3) Логика мира / шахты (3 времени суток + авторегенерация ресурсов + LivingWorld!)
  state.dayTimeSec = ((state.dayTimeSec ?? 180) + dt * 0.01667) % DAY_CYCLE_SEC;
  if (typeof LivingWorld !== 'undefined') LivingWorld.update(dt / 60);
  if (uiRefreshTick === 0) {
    updateWeatherAndDayBadge();
    tickWorldResourceRespawns();
    if (typeof EndgameSystem !== 'undefined' && isMineScene()) EndgameSystem.syncDrillEnergy();
  }

  if (state.scene === 'world') {
    state.weatherTimer += dt;
    if (state.weatherTimer > 4200) {
      state.weatherTimer = 0;
      const cycle = ['sunny', 'rain', 'storm', 'sunny'];
      setWeather(cycle[(cycle.indexOf(state.weather) + 1) % cycle.length]);
    }
    if (state.weather === 'storm') {
      state.thunderTimer += dt;
      if (state.thunderTimer > 420) { state.thunderTimer = 0; SoundEngine.playThunder(); }
    }

    // Набеги племён — существенно реже для комфортного развития поселения
    state.raidTimer += dt;
    if (state.raidTimer > 48000) {
      state.raidTimer = 0;
      const hostileTribes = state.tribes.filter(t => t.status === 'war' && !t.captured);
      if (hostileTribes.length > 0) {
        const raiderTribe = hostileTribes[Math.floor(Math.random() * hostileTribes.length)];
        const aliveBefore = state.tribeUnits.filter(u => u.tribeId === raiderTribe.id && !u.isBoss).length;
        if (aliveBefore > 0) {
          const sent = spawnTribeRaidParty(raiderTribe.id, Math.min(5, aliveBefore));
          if (sent > 0) {
            SoundEngine.playAlert();
            addFloatingText(player.x, player.y - 54, t('msg.tribe_raid', { name: getTribeName(raiderTribe), sent }), '#ef4444');
          }
        }
      }
    }

    // Животные с плавным обходом препятствий
    state.animals.forEach(an => {
      an.moveTimer -= dt;
      if (an.aggroTimer > 0) an.aggroTimer -= dt;
      const dist = Math.hypot(player.x - an.x, player.y - an.y);

      if (an.tamed && an.penX !== null) {
        const dPen = Math.hypot(an.penX - an.x, an.penY - an.y);
        if (dPen > 65) {
          moveUnitTowardsGoal(an, an.penX, an.penY, 1.4, dt, 11);
        } else if (an.moveTimer <= 0) {
          an.moveTimer = 110 + Math.random() * 120;
          const ang = Math.random() * Math.PI * 2;
          an.tvx = Math.cos(ang) * 0.4; an.tvy = Math.sin(ang) * 0.4;
        }
        an.produceTimer = (an.produceTimer || 0) + dt;
        if (an.produceTimer >= 3600) {
          an.produceTimer = 0;
          if (an.kind === 'cow') {
            state.milk = (state.milk || 0) + 1;
            addFloatingText(an.x, an.y - 40, t('msg.cow_milk'), '#fef08a');
          } else if (an.kind === 'pig') {
            state.truffle = (state.truffle || 0) + 1;
            addFloatingText(an.x, an.y - 40, t('msg.pig_truffle'), '#c084fc');
          }
          updateHUD();
        }
        if (dPen <= 65) {
          an.vx += (an.tvx - an.vx) * 0.08; an.vy += (an.tvy - an.vy) * 0.08;
          if (an.vx < -0.06) an.facingLeft = true; else if (an.vx > 0.06) an.facingLeft = false;
          moveEntitySmart(an, an.vx * dt, an.vy * dt, 11);
        }
      } else if (an.timid && dist < 175 && state.carrot < 2 && state.wheat < 3) {
        const ang = Math.atan2(an.y - player.y, an.x - player.x);
        an.vx = Math.cos(ang) * an.chaseSpeed; an.vy = Math.sin(ang) * an.chaseSpeed;
        if (an.vx < -0.06) an.facingLeft = true; else if (an.vx > 0.06) an.facingLeft = false;
        moveEntitySmart(an, an.vx * dt, an.vy * dt, 11);
      } else if ((an.hostile && dist < 210) || (an.aggroTimer > 0 && an.dmg > 0 && dist < 340)) {
        const curSpd = an.aggroTimer > 0 ? an.chaseSpeed : Math.min(an.chaseSpeed * 0.88, 2.3);
        moveUnitTowardsGoal(an, player.x, player.y, curSpd, dt, 11);
        if (dist < 30) damagePlayer((an.dmg || 0.35) * dt, false);
      } else if (an.aggroTimer > 0 && an.dmg === 0 && dist < 340) {
        const ang = Math.atan2(an.y - player.y, an.x - player.x);
        an.vx = Math.cos(ang) * an.chaseSpeed; an.vy = Math.sin(ang) * an.chaseSpeed;
        moveEntitySmart(an, an.vx * dt, an.vy * dt, 11);
      } else {
        if (an.moveTimer <= 0) {
          an.moveTimer = 95 + Math.floor(Math.random() * 140);
          if (Math.random() < 0.35) { an.tvx = 0; an.tvy = 0; }
          else { const ang = Math.random() * Math.PI * 2; an.tvx = Math.cos(ang) * an.speed; an.tvy = Math.sin(ang) * an.speed; }
        }
        an.vx += (an.tvx - an.vx) * 0.08; an.vy += (an.tvy - an.vy) * 0.08;
        if (an.vx < -0.06) an.facingLeft = true; else if (an.vx > 0.06) an.facingLeft = false;
        moveEntitySmart(an, an.vx * dt, an.vy * dt, 11);
      }
    });

    updateTribeUnitsAI(dt);
    updateValleyRaidEnemiesAI(dt);
    updateCityGuardsAndTowers(dt);
    updateCargoTrains(dt);

    const cropMult = (1 + getSkillLevel('g_crops') * 0.35) * dt;
    state.crops.forEach(c => {
      if (c.stage < 2) {
        const wBoost = (c.wateredUntil || 0) > nowMs ? 2.5 : 1.0;
        c.timer += cropMult * wBoost;
        if (c.timer >= 6800) { c.timer = 0; c.stage++; }
      }
    });
    scenes.world.resources.forEach(r => {
      if (r.isYoung) {
        const wBoost = (r.wateredUntil || 0) > nowMs ? 2.5 : 1.0;
        r.growTimer = (r.growTimer || 0) + cropMult * wBoost;
        if (r.growTimer >= 23800) { r.isYoung = false; r.hp = 5; r.maxHp = 5; }
      }
    });
  } else if (isMineScene()) {
    if (typeof updateMineCaveIns === 'function') updateMineCaveIns(dt);
    (state.mineMonsters[state.scene] || []).forEach(m => {
      m.moveTimer -= dt;
      const dist = Math.hypot(player.x - m.x, player.y - m.y);
      if (dist < 240) {
        moveUnitTowardsGoal(m, player.x, player.y, m.speed, dt, 12);
        if (dist < 32) damagePlayer(m.dmg * dt, false);
      } else {
        if (m.moveTimer <= 0) {
          m.moveTimer = 80 + Math.random() * 110;
          const ang = Math.random() * Math.PI * 2;
          m.tvx = Math.cos(ang) * m.speed * 0.45; m.tvy = Math.sin(ang) * m.speed * 0.45;
        }
        m.vx += (m.tvx - m.vx) * 0.1; m.vy += (m.tvy - m.vy) * 0.1;
        if (m.vx < -0.05) m.facingLeft = true; else if (m.vx > 0.05) m.facingLeft = false;
        moveEntitySmart(m, m.vx * dt, m.vy * dt, 12);
      }
    });
  }
}, 16);

// =========================================================================
// 14. ДИАЛОГИ NPC
// =========================================================================
function openWanderingMerchantModal(silent = false) {
  resetMovementInputs();
  if (!silent) SoundEngine.playMenuOpen();
  activeDialogContext = { type: 'merchant' };
  const m = document.getElementById('dialogModal');
  document.getElementById('dlgName').textContent = t('dlg.merchant.title');
  document.getElementById('dlgText').textContent = t('dlg.merchant.text');
  document.getElementById('dlgBtns').innerHTML = `
    <button class="dlg-btn gold" onclick="if(state.gold>=35){state.gold-=35;state.strawberryPie+=2;state.pumpkinSoup+=2;SoundEngine.playCraft();updateHUD();}">${t('dlg.merchant.b1')}</button>
    <button class="dlg-btn gold" onclick="if(state.gold>=40){state.gold-=40;state.treasureMaps+=1;SoundEngine.playCraft();updateHUD();}">${t('dlg.merchant.b2')}</button>
    <button class="dlg-btn green" onclick="if(state.gold>=90){state.gold-=90;state.mithril+=3;state.ruby+=3;SoundEngine.playCraft();updateHUD();}">${t('dlg.merchant.b3')}</button>
    <button class="dlg-btn green" onclick="if(state.truffle>=1){state.truffle--;state.gold+=75;SoundEngine.playCraft();updateHUD();}">${t('dlg.merchant.b4')}</button>
    <button class="dlg-btn" onclick="closeModal()">${t('common.close')}</button>
  `;
  m.classList.add('open');
}

function openShopModal(silent = false) {
  resetMovementInputs();
  if (!silent) SoundEngine.playMenuOpen();
  activeDialogContext = { type: 'shop' };
  const m = document.getElementById('dialogModal');
  document.getElementById('dlgName').textContent = t('dlg.shop.title');
  document.getElementById('dlgText').textContent = t('dlg.shop.text');
  document.getElementById('dlgBtns').innerHTML = `
    <button class="dlg-btn green" onclick="closeModal(); ValleyMarket.open('market');">⚖️ ${t('market.open_btn')}</button>
    <button class="dlg-btn gold" onclick="closeModal(); ValleyMarket.open('board');">📋 ${t('market.tab_board')}</button>
    <button class="dlg-btn gold" onclick="if(state.gold>=15){state.gold-=15;state.seed_wheat=(state.seed_wheat||0)+4;state.seed_carrot=(state.seed_carrot||0)+2;SoundEngine.playCraft();updateHUD();}">${t('dlg.shop.b1')}</button>
    <button class="dlg-btn gold" onclick="if(state.gold>=15){state.gold-=15;state.arrows+=20;SoundEngine.playCraft();updateHUD();}">${t('dlg.shop.b2')}</button>
    <button class="dlg-btn gold" onclick="if(state.gold>=12){state.gold-=12;state.torches+=4;SoundEngine.playCraft();updateHUD();}">${t('dlg.shop.b3')}</button>
    <button class="dlg-btn gold" onclick="if(state.gold>=20){state.gold-=20;state.medkits+=2;SoundEngine.playCraft();updateHUD();}">${t('dlg.shop.b4')}</button>
    <button class="dlg-btn green" onclick="if(state.truffle>=1){state.truffle--;state.gold+=65;SoundEngine.playCraft();updateHUD();}">${t('dlg.shop.b5')}</button>
    <button class="dlg-btn green" onclick="if(state.wood>=5){state.wood-=5;state.gold+=25;SoundEngine.playCraft();updateHUD();}">${t('dlg.shop.b6')}</button>
    <button class="dlg-btn" onclick="closeModal()">${t('common.close')}</button>
  `;
  m.classList.add('open');
}

function openHospitalModal(silent = false) {
  resetMovementInputs();
  if (!silent) SoundEngine.playMenuOpen();
  activeDialogContext = { type: 'hospital' };
  const injured = state.cityGuards.filter(g => (g.recoveringUntil || 0) > Date.now());
  const names = injured.map(g => getGuardShortName(g)).join(', ');
  const m = document.getElementById('dialogModal');
  document.getElementById('dlgName').textContent = t('dlg.hosp.title');
  document.getElementById('dlgText').textContent = injured.length > 0
    ? t('dlg.hosp.text_injured', { count: injured.length, names })
    : t('dlg.hosp.text_healthy');
  document.getElementById('dlgBtns').innerHTML = `
    <button class="dlg-btn green" onclick="state.hp=getPlayerMaxHp(); SoundEngine.playJump(); addFloatingText(player.x,player.y-44,t('dlg.hosp.healed_hp_only'),'#4ade80'); updateHUD(); closeModal();">${t('dlg.hosp.heal_btn')}</button>
    <button class="dlg-btn" onclick="closeModal()">${t('common.exit')}</button>
  `;
  m.classList.add('open');
}

function runBiomeNpcAction(actionId) {
  const showErr = (key) => addFloatingText(player.x, player.y - 44, t('msg.missing_res', { name: getResName(key) }), '#f87171');
  if (actionId === 'frost_trade') {
    if ((state.coal || 0) < 10) { showErr('coal'); return; }
    state.coal -= 10;
    state.diamond = (state.diamond || 0) + 2;
    state.mithril = (state.mithril || 0) + 1;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 46, '+2 💎 +1 ✨', '#38bdf8');
  } else if (actionId === 'frost_shield') {
    if ((state.gold || 0) < 20) { showErr('gold'); return; }
    state.gold -= 20;
    state.activeBuffs.shieldUntil = Date.now() + 180000;
    SoundEngine.playJump();
    addFloatingText(player.x, player.y - 46, t('biome_npc.buff_applied'), '#38bdf8');
  } else if (actionId === 'hunter_meal') {
    if ((state.gold || 0) < 12) { showErr('gold'); return; }
    state.gold -= 12;
    state.hp = Math.min(getPlayerMaxHp(), (state.hp || 0) + 45);
    state.food = Math.min(100, (state.food || 0) + 55);
    SoundEngine.playJump();
    addFloatingText(player.x, player.y - 46, '+45 ❤️ +55 🍖', '#4ade80');
  } else if (actionId === 'hunter_arrows') {
    if ((state.gold || 0) < 15) { showErr('gold'); return; }
    state.gold -= 15;
    state.arrows = (state.arrows || 0) + 25;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 46, '+25 🏹', '#fde047');
  } else if (actionId === 'caravan_sell_sand') {
    if ((state.sand || 0) < 10) { showErr('sand'); return; }
    state.sand -= 10;
    state.gold = (state.gold || 0) + 45;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 46, '+45 🪙', '#fde047');
  } else if (actionId === 'caravan_buy_steel') {
    if ((state.gold || 0) < 35) { showErr('gold'); return; }
    state.gold -= 35;
    addCappedResource('steel', 6);
    addCappedResource('parts', 4);
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 46, '+6 🔩 +4 ⚙️', '#60a5fa');
  } else if (actionId === 'pyramid_mining_buff') {
    if ((state.gold || 0) < 25) { showErr('gold'); return; }
    state.gold -= 25;
    state.activeBuffs.miningUntil = Date.now() + 240000;
    SoundEngine.playJump();
    addFloatingText(player.x, player.y - 46, t('biome_npc.buff_applied'), '#fbbf24');
  } else if (actionId === 'shaman_heal') {
    if ((state.gold || 0) < 18) { showErr('gold'); return; }
    state.gold -= 18;
    state.hp = getPlayerMaxHp();
    state.food = 100;
    state.activeBuffs.speedUntil = Date.now() + 180000;
    SoundEngine.playJump();
    addFloatingText(player.x, player.y - 46, t('biome_npc.healed_speed'), '#4ade80');
  } else if (actionId === 'temple_trade') {
    if ((state.wood || 0) < 15) { showErr('wood'); return; }
    state.wood -= 15;
    state.ruby = (state.ruby || 0) + 2;
    state.medkits = (state.medkits || 0) + 1;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 46, '+2 ♦️ +1 🩹', '#f43f5e');
  }
  updateHUD();
  saveGameProgress(false);
}

function openGenericNpcModal(npc, silent = false) {
  resetMovementInputs();
  if (!silent) SoundEngine.playMenuOpen();
  activeDialogContext = { type: 'npc', npc };
  const m = document.getElementById('dialogModal');
  const biomeDialogs = {
    frost_keeper: {
      name: t('biome_npc.frost_keeper.name'),
      role: t('biome_npc.frost_keeper.role'),
      text: t('biome_npc.frost_keeper.text'),
      btns: `
        <button class="dlg-btn gold" onclick="runBiomeNpcAction('frost_trade')">${t('biome_npc.frost_keeper.btn_trade')}</button>
        <button class="dlg-btn green" onclick="runBiomeNpcAction('frost_shield')">${t('biome_npc.frost_keeper.btn_buff')}</button>
        <button class="dlg-btn" onclick="closeModal()">${t('common.exit')}</button>
      `
    },
    winter_hunter_npc: {
      name: t('biome_npc.winter_hunter.name'),
      role: t('biome_npc.winter_hunter.role'),
      text: t('biome_npc.winter_hunter.text'),
      btns: `
        <button class="dlg-btn green" onclick="runBiomeNpcAction('hunter_meal')">${t('biome_npc.winter_hunter.btn_meal')}</button>
        <button class="dlg-btn gold" onclick="runBiomeNpcAction('hunter_arrows')">${t('biome_npc.winter_hunter.btn_arrows')}</button>
        <button class="dlg-btn" onclick="closeModal()">${t('common.exit')}</button>
      `
    },
    caravan_master: {
      name: t('biome_npc.caravan_master.name'),
      role: t('biome_npc.caravan_master.role'),
      text: t('biome_npc.caravan_master.text'),
      btns: `
        <button class="dlg-btn gold" onclick="runBiomeNpcAction('caravan_sell_sand')">${t('biome_npc.caravan_master.btn_sell')}</button>
        <button class="dlg-btn green" onclick="runBiomeNpcAction('caravan_buy_steel')">${t('biome_npc.caravan_master.btn_buy')}</button>
        <button class="dlg-btn" onclick="closeModal()">${t('common.exit')}</button>
      `
    },
    pyramid_scribe: {
      name: t('biome_npc.pyramid_scribe.name'),
      role: t('biome_npc.pyramid_scribe.role'),
      text: t('biome_npc.pyramid_scribe.text'),
      btns: `
        <button class="dlg-btn gold" onclick="runBiomeNpcAction('pyramid_mining_buff')">${t('biome_npc.pyramid_scribe.btn_buff')}</button>
        <button class="dlg-btn" onclick="closeModal()">${t('common.exit')}</button>
      `
    },
    jungle_shaman: {
      name: t('biome_npc.jungle_shaman.name'),
      role: t('biome_npc.jungle_shaman.role'),
      text: t('biome_npc.jungle_shaman.text'),
      btns: `
        <button class="dlg-btn green" onclick="runBiomeNpcAction('shaman_heal')">${t('biome_npc.jungle_shaman.btn_heal')}</button>
        <button class="dlg-btn" onclick="closeModal()">${t('common.exit')}</button>
      `
    },
    temple_keeper: {
      name: t('biome_npc.temple_keeper.name'),
      role: t('biome_npc.temple_keeper.role'),
      text: t('biome_npc.temple_keeper.text'),
      btns: `
        <button class="dlg-btn gold" onclick="runBiomeNpcAction('temple_trade')">${t('biome_npc.temple_keeper.btn_trade')}</button>
        <button class="dlg-btn" onclick="closeModal()">${t('common.exit')}</button>
      `
    }
  };
  const bSpec = npc && biomeDialogs[npc.id];
  if (bSpec) {
    document.getElementById('dlgName').textContent = `${bSpec.name} (${bSpec.role})`;
    document.getElementById('dlgText').textContent = bSpec.text;
    document.getElementById('dlgBtns').innerHTML = bSpec.btns;
    m.classList.add('open');
    return;
  }
  document.getElementById('dlgName').textContent = `${getNpcDisplayName(npc)} (${getNpcRole(npc)})`;
  document.getElementById('dlgText').textContent = t('dlg.npc.text', { hero: getHeroDisplayName() });
  document.getElementById('dlgBtns').innerHTML = `
    <button class="dlg-btn gold" onclick="closeModal(); startTutorialFromBeginning();">${t('panel.menu.tutorial')}</button>
    <button class="dlg-btn green" onclick="closeModal()">${t('common.ok')}</button>
  `;
  m.classList.add('open');
}

function closeModal() {
  SoundEngine.playClick();
  activeDialogContext = null;
  document.getElementById('dialogModal').classList.remove('open');
}

// =========================================================================
// 15. УПРАВЛЕНИЕ (НАСТРАИВАЕМЫЕ КЛАВИШИ ПК, ТАЧ, КЛИКИ В ИНТЕРЬЕРЕ) И ЗАПУСК
// =========================================================================
const keys = {};
const joyZone = document.getElementById('joystickZone');
const joyKnob = document.getElementById('joystickKnob');
const jumpBtn = document.getElementById('jumpBtn');
const mainActionBtn = document.getElementById('mainActionBtn');

let joyPointerId = null;
let joyVec = { x: 0, y: 0 };

function resetMovementInputs() {
  for (const k in keys) keys[k] = false;
  joyPointerId = null; joyVec = { x: 0, y: 0 };
  joyKnob.style.transform = 'translate(0px, 0px)';
  player.vx = 0; player.vy = 0;
  if (typeof SoundManager !== 'undefined') SoundManager.stopLoopSfx('move', 85);
}

window.addEventListener('blur', resetMovementInputs);

window.addEventListener('keydown', e => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

  // Режим переназначения горячей клавиши в Меню (п. 5)
  if (state.listeningKeybind) {
    e.preventDefault();
    if (e.code !== 'Escape') {
      state.keybinds[state.listeningKeybind] = e.code;
      saveGameProgress(false);
    }
    state.listeningKeybind = null;
    renderKeybindsMenu();
    renderPcHotkeyHint();
    renderHotbarUI();
    return;
  }

  keys[e.code] = true;
  const kb = state.keybinds || DEFAULT_KEYBINDS;

  if (e.code === 'Space') { e.preventDefault(); triggerJump(); }
  else if (e.code === 'Enter') performPrimaryAction();
  else if (e.code === 'Escape') {
    if (state.buildModeActive) exitBuildMode();
    else { togglePanel(null); closeChestModal(); closeModal(); closeNameModal(); }
  }
  else if (e.code === kb.inventory || e.code === 'KeyI' || e.code === 'KeyR') {
    const chModal = document.getElementById('chestModal');
    if (chModal && chModal.classList.contains('open')) closeChestModal();
    else openInventoryModal();
  }
  else if (e.code === kb.craft) togglePanel('craft');
  else if (e.code === kb.build || e.code === 'KeyB' || e.code === 'KeyF') {
    if (state.activePanel === 'build' || state.buildModeActive) exitBuildMode();
    else openBuildCatalog();
  }
  else if (e.code === kb.backpack) openBackpackPanel();
  else if (e.code === kb.war) togglePanel('war');
  else if (e.code === kb.pets) togglePanel('pets');
  else if (e.code === kb.rotate) toggleFenceDir();
  else if (e.code >= 'Digit1' && e.code <= 'Digit7') selectHotbarSlot(parseInt(e.code.replace('Digit', ''), 10) - 1);
});
window.addEventListener('keyup', e => { keys[e.code] = false; });

joyZone.addEventListener('pointerdown', e => {
  e.stopPropagation(); SoundEngine.init();
  joyPointerId = e.pointerId; joyZone.setPointerCapture(e.pointerId); moveJoy(e);
});
joyZone.addEventListener('pointermove', e => { if (e.pointerId === joyPointerId) { e.stopPropagation(); moveJoy(e); } });
joyZone.addEventListener('pointerup', e => { if (e.pointerId === joyPointerId) { e.stopPropagation(); resetMovementInputs(); } });
joyZone.addEventListener('pointercancel', e => { if (e.pointerId === joyPointerId) resetMovementInputs(); });

function moveJoy(e) {
  const r = joyZone.getBoundingClientRect();
  let rawDx = e.clientX - (r.left + r.width / 2);
  let rawDy = e.clientY - (r.top + r.height / 2);
  let dx = rawDx, dy = rawDy;
  if (IS_MOBILE_DEVICE && document.body.classList.contains('force-landscape')) { dx = rawDy; dy = -rawDx; }
  const d = Math.hypot(dx, dy), maxR = Math.max(34, Math.round(r.width * 0.34));
  if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
  joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  joyVec = { x: dx / maxR, y: dy / maxR };
}

jumpBtn.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); SoundEngine.init(); triggerJump(); });
mainActionBtn.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); SoundEngine.init(); performPrimaryAction(); });

function triggerJump() {
  if (state.onTowerUid) { toggleClimbTower(); return; }
  if (state.isOnBoat) return;
  if (player.z === 0) {
    // Верхом на коне — мощный высокий прыжок (vz = 11.2), позволяющий перепрыгивать разломы/овраги!
    player.vz = state.isMounted ? 11.2 : 9.2;
    const jumpCost = (state.isMounted && state.upgrades?.horse_saddle) ? 0.14 : 0.28;
    spendHunger(jumpCost);
    SoundEngine.playJump();
  }
}

const activeCanvasPointers = new Map();
let lastPinchDist = null;
canvas.addEventListener('contextmenu', e => e.preventDefault());

function screenPtToWorld(pt) {
  if (state.scene === 'interior') {
    const m = getInteriorMetrics();
    return { wx: pt.x / m.scaleX, wy: pt.y / m.scaleY };
  }
  return { wx: pt.x / camera.zoom + camera.x, wy: pt.y / camera.zoom + camera.y };
}

canvas.addEventListener('pointerdown', e => {
  SoundEngine.init();
  activeCanvasPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activeCanvasPointers.size === 2) {
    const pts = Array.from(activeCanvasPointers.values());
    lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    return;
  }
  if (activeCanvasPointers.size === 1) {
    const pt = clientToCanvasCoords(e.clientX, e.clientY);
    const { wx, wy } = screenPtToWorld(pt);
    const tx = Math.floor(wx / TILE_W), ty = Math.floor(wy / TILE_H);
    state.hoverTile = { tx, ty };

    if (state.buildModeActive && state.activePanel !== 'build') {
      handleBuildMapTap(tx, ty);
      return;
    }
    performPrimaryAction(tx, ty, wx, wy);
  }
});

canvas.addEventListener('pointermove', e => {
  if (activeCanvasPointers.has(e.pointerId)) activeCanvasPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activeCanvasPointers.size === 2) {
    const pts = Array.from(activeCanvasPointers.values());
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    if (lastPinchDist && dist > 10) adjustZoom((dist - lastPinchDist) * 0.0042);
    lastPinchDist = dist;
    return;
  }
  const pt = clientToCanvasCoords(e.clientX, e.clientY);
  const { wx, wy } = screenPtToWorld(pt);
  const cur = curSceneData();
  state.hoverTile = {
    tx: Math.max(0, Math.min(cur.w - 1, Math.floor(wx / TILE_W))),
    ty: Math.max(0, Math.min(cur.h - 1, Math.floor(wy / TILE_H)))
  };
});

function clearCanvasPointer(e) {
  activeCanvasPointers.delete(e.pointerId);
  if (activeCanvasPointers.size < 2) lastPinchDist = null;
}
canvas.addEventListener('pointerup', clearCanvasPointer);
canvas.addEventListener('pointercancel', clearCanvasPointer);

function adjustZoom(delta) {
  camera.targetZoom = Math.max(0.68, Math.min(1.75, camera.targetZoom + delta));
}

window.addEventListener('wheel', e => {
  if (e.target && e.target.closest && e.target.closest('.overlay-panel, .dialog-modal, .interior-drawer, .modal-scroll, [data-scrollable="true"]')) {
    return;
  }
  e.preventDefault();
  adjustZoom(e.deltaY < 0 ? 0.10 : -0.10);
}, { passive: false });

function updateActionButtonUI() {
  const slot = getActiveHotbarTool();
  const icoEl = document.getElementById('actBtnIcon');
  const btn = document.getElementById('mainActionBtn');
  const icoKey = slot.icon || 'empty';
  if (icoEl && icoEl.dataset.cur !== icoKey) {
    icoEl.dataset.cur = icoKey;
    icoEl.innerHTML = slot.icon ? texIcon(slot.icon, 44) : '<span style="font-size:32px;line-height:1;">✋</span>';
  }
  if (btn) {
    // Визуальный индикатор перезарядки лука (1.5с) прямо по круговой кнопке действия!
    const isBowSlot = slot.id === 'bow' || slot.id === 'ammo_fire_arrows';
    const elapsed = Date.now() - (state.lastBowShotAt || 0);
    if (isBowSlot && elapsed >= 0 && elapsed < 1500) {
      const pct = Math.min(100, Math.round((elapsed / 1500) * 100));
      btn.classList.add('bow-reloading');
      btn.style.setProperty('--bow-cd-pct', `${pct}%`);
    } else if (btn.classList.contains('bow-reloading')) {
      btn.classList.remove('bow-reloading');
      btn.style.removeProperty('--bow-cd-pct');
    }
  }
}

// =========================================================================
// 16. СТРАТЕГИЯ БАЗЫ ВЫЖИВАНИЯ: ПЕЧЬ, СЛОТЫ, ТАЙМЕРЫ, СКЛАДЫ И ОФЛАЙН-ДОБЫЧА
// =========================================================================
let activeBaseTab = 'furnace'; // 'furnace' | 'overview' | 'storage' | 'building' | 'slot'

function updateBaseHudStrip() {
  const fChip = document.getElementById('hudFurnaceChip');
  const raidChip = document.getElementById('hudRaidChip');
  const resBox = document.getElementById('hudResCaps');
  const frostEl = document.getElementById('frostOverlay');
  const fs = getFurnaceStats();
  const tempStr = `${state.temperature >= 0 ? '+' : ''}${Math.round(state.temperature)}`;

  if (fChip) {
    const rankStr = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getFurnaceDisplayRank() : fs.fLv;
    fChip.className = 'furnace-chip ' + (fs.frozen ? 'frozen' : fs.modeKey);
    fChip.textContent = fs.frozen
      ? t('hud.furnace_chip_frozen', { temp: tempStr })
      : t('hud.furnace_chip', { lv: rankStr, temp: tempStr, mode: t(`furnace.mode.${fs.modeKey}`) });
  }
  if (raidChip) {
    const activeCnt = (state.activeRaidEnemies || []).length;
    if (activeCnt > 0) {
      raidChip.className = 'raid-chip active-raid';
      raidChip.textContent = t('raid.hud_active', { cnt: activeCnt });
    } else {
      const remSec = Math.max(0, Math.ceil(((state.nextRaidAt || (Date.now() + getNextRaidDelayMs())) - Date.now()) / 1000));
      raidChip.className = 'raid-chip';
      raidChip.textContent = t('raid.hud_timer', { time: formatDuration(remSec) });
    }
  }
  if (frostEl) {
    const hasFrostShield = Boolean(state.activeBuffs?.frostShieldUntil > Date.now());
    frostEl.classList.toggle('active', !hasFrostShield && Boolean(fs.frozen || state.temperature < 0));
  }
  if (resBox) {
    const caps = getStorageCaps();
    const list = ['coal', 'iron', 'steel', 'provisions', 'parts'];
    resBox.innerHTML = list.map(key => {
      const val = Math.floor(state[key] || 0);
      const cap = caps[key] || 100;
      const isLow = key === 'coal' && val <= 5;
      const isFull = val >= cap;
      const cls = isLow ? 'low' : (isFull ? 'full' : '');
      return `<span class="res-cap-pill ${cls}" title="${getResName(key)}: ${val}/${cap}">${texIcon(key, 13)} ${val}/${cap}</span>`;
    }).join('') +
      `<span class="res-cap-pill" title="${getResName('speedups')}">⚡ ${state.speedups || 0}</span>`;
  }

  const vcVal = document.getElementById('hudValleyCoinsVal');
  if (vcVal) vcVal.textContent = Math.floor(state.valley_coins || 0).toLocaleString();

  // Индикатор личных добытых ресурсов игрока в Рюкзаке (отдельно от Склада базы!)
  const bpBox = document.getElementById('hudBackpackRes');
  if (bpBox) {
    const pocketList = ['wood', 'stone', 'gold', 'coal', 'iron', 'steel', 'energy_crystals'];
    bpBox.innerHTML = pocketList.map(key => {
      const val = Math.floor(state[key] || 0);
      return `<span class="bp-res-pill" title="${getResName(key)}: ${val}">${texIcon(key, 13)} <b class="ltr-num">${val}</b></span>`;
    }).join('');
  }
}

// =========================================================================
// ДИНАМИЧЕСКИЕ ОБВАЛЫ В ШАХТЕ + ПРАВИЛА ИГРЫ И ДОГОВОР ИСПОЛЬЗОВАНИЯ
// =========================================================================
function spawnMineCaveIn(tx, ty, floorNum = 1) {
  if (!Array.isArray(state.mineCaveIns)) state.mineCaveIns = [];
  const x = (tx + 0.5) * TILE_W;
  const y = (ty + 0.5) * TILE_H;
  state.mineCaveIns.push({ scene: state.scene, tx, ty, x, y, floorNum, timer: 105, maxTimer: 105 });
  SoundEngine.playAlert();
  addFloatingText(x, y - 38, t('mine.cave_in_warn'), '#ef4444');
}

function updateMineCaveIns(dt) {
  if (!Array.isArray(state.mineCaveIns) || state.mineCaveIns.length === 0) return;
  for (let i = state.mineCaveIns.length - 1; i >= 0; i--) {
    const ci = state.mineCaveIns[i];
    ci.timer -= dt;
    if (ci.timer <= 0) {
      state.mineCaveIns.splice(i, 1);
      if (ci.scene === state.scene) {
        SoundEngine.playHitStone();
        spawnCombatEffect('explosion', ci.x, ci.y, 44);
        if (Math.hypot(player.x - ci.x, player.y - ci.y) < 54) {
          const dmg = 10 + (ci.floorNum || 1) * 3;
          damagePlayer(dmg, false);
          player.stunTimer = 42;
          addFloatingText(player.x, player.y - 46, t('mine.cave_in_hit', { dmg }), '#ef4444');
        }
        const cur = scenes[ci.scene];
        if (cur && Array.isArray(cur.resources) && !cur.resources.some(r => r.tx === ci.tx && r.ty === ci.ty)) {
          const hp = 5 + (ci.floorNum || 1) * 2;
          const node = { uid: `cavein_${Date.now()}_${i}`, type: 'mine_rock_pile', tool: 'pickaxe', tx: ci.tx, ty: ci.ty, hp, maxHp: hp };
          cur.resources.push(node);
          if (typeof SocialCoop !== 'undefined' && SocialCoop.roomCode) {
            SocialCoop.emitWorldEvent('cave_in', { scene: ci.scene, node });
          }
        }
      }
    }
  }
}

function drawMineCaveIns() {
  if (!isMineScene() || !Array.isArray(state.mineCaveIns)) return;
  state.mineCaveIns.forEach(ci => {
    if (ci.scene !== state.scene) return;
    const p = 1 - Math.max(0, ci.timer / (ci.maxTimer || 105));
    ctx.save();
    ctx.fillStyle = `rgba(239, 68, 68, ${(0.18 + p * 0.24).toFixed(2)})`;
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(ci.x, ci.y, 42 * (0.45 + p * 0.55), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    drawNeatTag(ci.x, ci.y - 34, '⚠️ ' + t('mine.cave_in_tag'), '', '#fca5a5');
    ctx.restore();
  });
}

let activeRulesTab = 'rules';
function openRulesPanel(tab = 'rules') {
  activeRulesTab = tab === 'tos' ? 'tos' : 'rules';
  if (state.activePanel !== 'rules') togglePanel('rules');
  else renderRulesPanel();
}
function switchRulesTab(tab) {
  SoundEngine.playClick();
  activeRulesTab = tab === 'tos' ? 'tos' : 'rules';
  renderRulesPanel();
}
function renderRulesPanel() {
  const body = document.getElementById('rulesPanelBody');
  if (!body) return;
  const rTab = document.getElementById('rulesTab-rules');
  const tTab = document.getElementById('rulesTab-tos');
  if (rTab) rTab.classList.toggle('active', activeRulesTab === 'rules');
  if (tTab) tTab.classList.toggle('active', activeRulesTab === 'tos');

  if (activeRulesTab === 'rules') {
    body.innerHTML = `
      <div class="rules-doc">
        <div class="rules-sec"><h4>🔥 ${t('legal.rules.s1_t')}</h4><p>${t('legal.rules.s1_b')}</p></div>
        <div class="rules-sec"><h4>⛏️ ${t('legal.rules.s2_t')}</h4><p>${t('legal.rules.s2_b')}</p></div>
        <div class="rules-sec"><h4>🤝 ${t('legal.rules.s3_t')}</h4><p>${t('legal.rules.s3_b')}</p></div>
        <div class="rules-sec"><h4>🛡️ ${t('legal.rules.s4_t')}</h4><p>${t('legal.rules.s4_b')}</p></div>
        <div class="rules-sec warn"><h4>⚖️ ${t('legal.rules.s5_t')}</h4><p>${t('legal.rules.s5_b')}</p></div>
      </div>
    `;
  } else {
    body.innerHTML = `
      <div class="rules-doc">
        <div class="rules-sec"><h4>📄 ${t('legal.tos.s1_t')}</h4><p>${t('legal.tos.s1_b')}</p></div>
        <div class="rules-sec"><h4>💎 ${t('legal.tos.s2_t')}</h4><p>${t('legal.tos.s2_b')}</p></div>
        <div class="rules-sec"><h4>⭐ ${t('legal.tos.s3_t')}</h4><p>${t('legal.tos.s3_b')}</p></div>
        <div class="rules-sec"><h4>🔒 ${t('legal.tos.s4_t')}</h4><p>${t('legal.tos.s4_b')}</p></div>
        <div class="rules-sec"><h4>🔄 ${t('legal.tos.s5_t')}</h4><p>${t('legal.tos.s5_b')}</p></div>
      </div>
    `;
  }
}

function openBasePanel(tab = 'overview') {
  activeBaseTab = tab;
  state.selectedBaseBuildingUid = null;
  state.selectedBaseSlotId = null;
  if (state.activePanel !== 'base') {
    togglePanel('base');
  } else {
    renderBasePanel();
  }
}

function switchBaseTab(tab) {
  SoundEngine.playClick();
  activeBaseTab = tab;
  state.selectedBaseBuildingUid = null;
  state.selectedBaseSlotId = null;
  renderBasePanel();
}

function openBaseBuildingModal(uid) {
  const b = scenes.world.buildings.find(x => x.uid === uid);
  if (!b) return;
  if (b.type === 'central_furnace') {
    openBasePanel('furnace');
    return;
  }
  state.selectedBaseBuildingUid = uid;
  state.selectedBaseSlotId = null;
  activeBaseTab = 'building';
  if (state.activePanel !== 'base') togglePanel('base');
  else renderBasePanel();
}

function openBaseSlotModal(slotId) {
  const sl = (state.baseSlots || []).find(s => s.id === slotId);
  if (!sl) return;
  if (sl.buildingUid) {
    openBaseBuildingModal(sl.buildingUid);
    return;
  }
  state.selectedBaseSlotId = slotId;
  state.selectedBaseBuildingUid = null;
  activeBaseTab = 'slot';
  if (state.activePanel !== 'base') togglePanel('base');
  else renderBasePanel();
}

function setFurnaceMode(mode) {
  if (!FURNACE_MODES[mode]) return;
  state.furnaceMode = mode;
  SoundEngine.playClick();
  addFloatingText(player.x, player.y - 46, t('msg.furnace_mode', { mode: t(`furnace.mode.${mode}`) }), FURNACE_MODES[mode].color);
  updateHUD();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

function refuelFurnaceEmergency() {
  if ((state.coal || 0) >= 1 && state.furnaceFrozen) {
    state.furnaceFrozen = false;
    state.temperature = Math.max(state.temperature, 8);
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 48, t('msg.furnace_reignited'), '#fb923c');
    updateHUD();
    if (state.activePanel === 'base') renderBasePanel();
    return;
  }
  if ((state.gold || 0) < 15) {
    addFloatingText(player.x, player.y - 42, t('msg.need_gold', { cost: 15 }), '#f87171');
    return;
  }
  state.gold -= 15;
  addCappedResource('coal', 18);
  state.furnaceFrozen = false;
  state.temperature = Math.max(state.temperature, 10);
  if (typeof SoundManager !== 'undefined' && SoundManager.playSfx('furnace', 120)) {} else SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 48, t('msg.furnace_refueled'), '#fbbf24');
  if (typeof OnlineClient !== 'undefined') OnlineClient.reportQuestProgress('furnace_refuel', 1);
  updateHUD();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

function clearBaseSlot(slotId) {
  const sl = (state.baseSlots || []).find(s => s.id === slotId);
  if (!sl || sl.unlocked) return;
  const fLv = getFurnaceLevel();
  if (fLv < (sl.minFurnaceLv || 1)) {
    addFloatingText(player.x, player.y - 42, t('msg.need_furnace_lv', { lv: sl.minFurnaceLv }), '#f87171');
    return;
  }
  const cost = sl.clearCost || { wood: 10, stone: 6 };
  for (const [k, v] of Object.entries(cost)) {
    if ((state[k] || 0) < v) {
      addFloatingText(player.x, player.y - 42, t('msg.missing_res', { name: getResName(k) }), '#f87171');
      return;
    }
  }
  for (const [k, v] of Object.entries(cost)) state[k] -= v;
  sl.unlocked = true;
  SoundEngine.playBuild();
  addFloatingText((sl.tx + sl.w / 2) * TILE_W, sl.ty * TILE_H, t('msg.slot_cleared'), '#4ade80');
  updateHUD();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

function startBuildOnSlot(slotId, type) {
  const sl = (state.baseSlots || []).find(s => s.id === slotId);
  const def = BUILDINGS_CATALOG[type];
  if (!sl || sl.buildingUid || !sl.unlocked || !def) return;
  const fLv = getFurnaceLevel();
  if (fLv < (def.minFurnaceLv || 1)) {
    addFloatingText(player.x, player.y - 42, t('msg.need_furnace_lv', { lv: def.minFurnaceLv }), '#f87171');
    return;
  }
  if (def.uniqueLimit && scenes.world.buildings.filter(x => x.type === type).length >= def.uniqueLimit) {
    const limitMsg = type === 'base_mine' ? t('v18.mine_limit_one') : t('panel.stars.owned');
    addFloatingText(player.x, player.y - 42, limitMsg, '#fbbf24');
    if (typeof showGameToast === 'function') showGameToast(limitMsg, 'warn', '⛏️');
    return;
  }
  const cost = getBaseBuildCost(type, 1);
  const missSlot = typeof getFirstMissingResourceSmart === 'function' ? getFirstMissingResourceSmart(cost) : null;
  if (missSlot) {
    addFloatingText(player.x, player.y - 42, t('msg.missing_res', { name: getResName(missSlot) }), '#f87171');
    return;
  }
  if (typeof consumeResourcesSmart === 'function') consumeResourcesSmart(cost);
  else for (const [k, v] of Object.entries(cost)) state[k] -= v;

  const now = Date.now();
  const durSec = getBaseBuildTimeSec(type, 1);
  const uid = `sb_${type}_${now}`;
  const b = {
    uid,
    type,
    slotId: sl.id,
    isPlayerOwned: true,
    tx: sl.tx,
    ty: sl.ty,
    w: def.w,
    h: def.h,
    level: 0,
    isConstructing: true,
    buildTargetLevel: 1,
    buildStartAt: now,
    buildFinishAt: now + durSec * 1000,
    label: getBuildingName(type)
  };
  scenes.world.buildings.push(b);
  sl.buildingUid = uid;
  pushPlayerOutOfBuilding(b);
  SoundEngine.playBuild();
  addFloatingText((b.tx + b.w / 2) * TILE_W, b.ty * TILE_H - 12, t('msg.build_started', { name: getBuildingName(type), time: formatDuration(durSec) }), '#fde047');
  if (typeof OnlineClient !== 'undefined') OnlineClient.reportQuestProgress('build_upgrade', 1);
  state.selectedBaseBuildingUid = uid;
  state.selectedBaseSlotId = null;
  activeBaseTab = 'building';
  updateHUD();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

function startUpgradeBuilding(uid) {
  const b = scenes.world.buildings.find(x => x.uid === uid);
  if (!b || isBuildingUnderConstruction(b)) return;
  const def = BUILDINGS_CATALOG[b.type];
  if (!def || !def.survivalBase) return;
  const nextLv = (b.level || 1) + 1;
  const maxLv = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getBuildingDynamicMaxLevel(b.type) : (def.maxLevel || 10);
  if (nextLv > maxLv) return;

  // Усиленная турель Ур.3 требует Печь Ур.4
  const fLv = getFurnaceLevel();
  if (b.type === 'trap_turret' && nextLv >= 3 && fLv < 4) {
    addFloatingText(player.x, player.y - 42, t('msg.need_furnace_lv', { lv: 4 }), '#f87171');
    return;
  }

  const cost = getBaseBuildCost(b.type, nextLv);
  const missUpg = typeof getFirstMissingResourceSmart === 'function' ? getFirstMissingResourceSmart(cost) : null;
  if (missUpg) {
    addFloatingText(player.x, player.y - 42, t('msg.missing_res', { name: getResName(missUpg) }), '#f87171');
    return;
  }
  if (typeof consumeResourcesSmart === 'function') consumeResourcesSmart(cost);
  else for (const [k, v] of Object.entries(cost)) state[k] -= v;

  const now = Date.now();
  const durSec = getBaseBuildTimeSec(b.type, nextLv);
  b.buildTargetLevel = nextLv;
  b.buildStartAt = now;
  b.buildFinishAt = now + durSec * 1000;
  SoundEngine.playBuild();
  addFloatingText((b.tx + b.w / 2) * TILE_W, b.ty * TILE_H - 12, t('msg.upgrade_started', { name: getBuildingName(b), lv: nextLv, time: formatDuration(durSec) }), '#fde047');
  if (typeof OnlineClient !== 'undefined') OnlineClient.reportQuestProgress('build_upgrade', 1);
  updateHUD();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

function speedupBuilding(uid, useGold = false) {
  const b = scenes.world.buildings.find(x => x.uid === uid);
  if (!b || !isBuildingUnderConstruction(b)) return;
  const remSec = Math.max(1, Math.ceil((b.buildFinishAt - Date.now()) / 1000));
  const goldCost = Math.max(10, Math.ceil(remSec * 0.8));

  if (!useGold) {
    if ((state.speedups || 0) <= 0) {
      addFloatingText(player.x, player.y - 42, t('msg.missing_res', { name: getResName('speedups') }), '#f87171');
      return;
    }
    state.speedups--;
  } else {
    if ((state.gold || 0) < goldCost) {
      addFloatingText(player.x, player.y - 42, t('msg.need_gold', { cost: goldCost }), '#f87171');
      return;
    }
    state.gold -= goldCost;
  }

  b.buildFinishAt = Date.now() - 10;
  SoundEngine.playCraft();
  addFloatingText((b.tx + b.w / 2) * TILE_W, b.ty * TILE_H - 22, t('msg.speedup_done'), '#38bdf8');
  completeFinishedConstructions();
  updateHUD();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

function recruitBarracksSoldier(uid) {
  const b = scenes.world.buildings.find(x => x.uid === uid);
  if (!b || b.type !== 'barracks' || b.isConstructing) return;
  const cap = getBaseGarrisonCap();
  if (state.cityGuards.length >= cap) {
    addFloatingText(player.x, player.y - 42, t('msg.garrison_full', { cap }), '#fbbf24');
    return;
  }
  const cost = { provisions: 15, steel: 6, gold: 20 };
  for (const [k, v] of Object.entries(cost)) {
    if ((state[k] || 0) < v) {
      addFloatingText(player.x, player.y - 42, t('msg.missing_res', { name: getResName(k) }), '#f87171');
      return;
    }
  }
  for (const [k, v] of Object.entries(cost)) state[k] -= v;

  const gx = (b.tx + b.w / 2) * TILE_W;
  const gy = (b.ty + b.h + 0.5) * TILE_H;
  const isElite = (b.level || 1) >= 3;
  const guard = createNamedGuard({
    uid: `barracks_g_${Date.now()}`,
    isElite,
    sprite: isElite ? 'elite_guard' : 'warrior',
    gx, gy,
    index: state.cityGuards.length
  });
  state.cityGuards.push(guard);
  SoundEngine.playCraft();
  addFloatingText(gx, gy - 36, t('msg.soldier_recruited', { name: getGuardDisplayName(guard) }), '#4ade80');
  updateHUD();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

function completeFinishedConstructions() {
  const now = Date.now();
  let changed = false;
  scenes.world.buildings.forEach(b => {
    if (b.buildFinishAt && b.buildFinishAt <= now) {
      b.level = b.buildTargetLevel || Math.max(1, (b.level || 0) + 1);
      b.isConstructing = false;
      delete b.buildStartAt;
      delete b.buildFinishAt;
      delete b.buildTargetLevel;
      state.xp += 35 * b.level;
      syncPlayerLevel();
      SoundEngine.playCraft();
      addFloatingText(
        (b.tx + b.w / 2) * TILE_W,
        b.ty * TILE_H - 18,
        t('msg.build_completed', { name: getBuildingName(b), lv: b.level }),
        '#4ade80'
      );
      if (typeof showGameToast === 'function') {
        showGameToast(t('toast.building_upgraded', { name: getBuildingName(b), lv: b.level }), 'success', '🏗️');
      }
      changed = true;
    }
  });
  if (changed) {
    updateHUD();
    if (state.activePanel === 'base') renderBasePanel();
    saveGameProgress(false);
  }
}

function renderTimerControlsHTML(b) {
  const now = Date.now();
  const totalMs = Math.max(1000, b.buildFinishAt - (b.buildStartAt || (now - 1000)));
  const remMs = Math.max(0, b.buildFinishAt - now);
  const remSec = Math.ceil(remMs / 1000);
  const pct = Math.max(4, Math.min(100, Math.round((1 - remMs / totalMs) * 100)));
  const lbl = b.isConstructing
    ? t('panel.base.constructing', { lv: b.buildTargetLevel || 1, time: formatDuration(remSec) })
    : t('panel.base.upgrading', { lv: b.buildTargetLevel || 2, time: formatDuration(remSec) });
  const canAskClan = typeof OnlineClient !== 'undefined' && OnlineClient.connected;
  const clanHelpBtn = canAskClan
    ? `<button class="dlg-btn" style="background:#1d4ed8; border-color:#60a5fa;" onclick="OnlineClient.requestBuildHelp('${b.uid}')">🤝 ${b.helpRequested ? t('online.help_requested_btn') : t('online.help_request_btn')}</button>`
    : '';
  const fixedSpeedupsHtml = typeof EndgameSystem !== 'undefined' ? EndgameSystem.renderFixedSpeedupButtonsHTML(b) : '';
  return `
    <div class="base-timer-box">
      <div style="font-size:11.5px; font-weight:900; color:#fde047;">⏱️ ${lbl}</div>
      <div class="base-progress-track"><div class="base-progress-fill" style="width:${pct}%"></div></div>
      ${clanHelpBtn ? `<div class="dlg-btns" style="margin-top:6px;">${clanHelpBtn}</div>` : ''}
      ${fixedSpeedupsHtml}
    </div>
  `;
}

function renderBaseStorageGridHTML() {
  const caps = getStorageCaps();
  const rates = getBaseProductionRates();
  const list = ['coal', 'iron', 'steel', 'provisions', 'parts'];
  return `
    <div class="storage-col-head" style="margin:8px 0 4px;">📦 ${t('base.storage_in_panel')}</div>
    <div class="base-storage-inline-grid">
      ${list.map(key => {
        const val = Math.floor(state[key] || 0);
        const cap = caps[key] || 100;
        const rate = rates[key] || 0;
        return `
          <div class="base-storage-inline-chip" title="${getResName(key)}: ${val}/${cap}">
            <span class="bsi-lbl">${texIcon(key, 15)} ${getResName(key)}</span>
            <span class="bsi-val ltr-num">${val}/${cap}${rate > 0 ? ` <small style="color:#6ee7b7;">+${rate.toFixed(0)}</small>` : ''}</span>
          </div>
        `;
      }).join('')}
      <div class="base-storage-inline-chip" title="${getResName('speedups')}">
        <span class="bsi-lbl">⚡ ${getResName('speedups')}</span>
        <span class="bsi-val ltr-num">${state.speedups || 0}</span>
      </div>
    </div>
  `;
}

function renderBasePanel() {
  const body = document.getElementById('basePanelBody');
  if (!body) return;
  ['furnace', 'overview', 'storage'].forEach(tab => {
    const el = document.getElementById(`baseTab-${tab}`);
    if (el) el.classList.toggle('active', activeBaseTab === tab);
  });

  const f = getFurnaceBuilding();
  const fs = getFurnaceStats();
  const fLv = fs.fLv;
  const caps = getStorageCaps();
  const rates = getBaseProductionRates();

  if (activeBaseTab === 'furnace' && f) {
    if (typeof SoundManager !== 'undefined') {
      if (fs.frozen) SoundManager.stopLoopSfx('furnace', 100);
      else SoundManager.startLoopSfx('furnace', 'furnace', 0.42);
    }
    const tempStr = `${state.temperature >= 0 ? '+' : ''}${Math.round(state.temperature)}°C`;
    const nextLv = fLv + 1;
    const canUpgradeMore = nextLv <= (BUILDINGS_CATALOG.central_furnace.maxLevel || 10);
    const upgCost = canUpgradeMore ? getBaseBuildCost('central_furnace', nextLv) : {};
    const upgTime = canUpgradeMore ? getBaseBuildTimeSec('central_furnace', nextLv) : 0;
    const underConst = isBuildingUnderConstruction(f);
    const rankStr = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getFurnaceDisplayRank() : fLv;
    const temperHtml = typeof EndgameSystem !== 'undefined' ? EndgameSystem.renderFurnaceTemperBox(f) : '';
    const fMaxHp = f.maxHp || getBuildingMaxHp(f);
    const fCurHp = typeof f.hp === 'number' ? Math.max(0, Math.round(f.hp)) : fMaxHp;
    const furnaceNeedsRepair = Boolean(f.isDamaged || fCurHp < fMaxHp);
    const fKitCnt = typeof getAvailableResourceCount === 'function' ? Math.floor(getAvailableResourceCount('item_repair_kit')) : 0;
    const furnaceRepairBoxHtml = furnaceNeedsRepair ? `
      <div class="tribes-hint" style="border-color:#ef4444; background:rgba(127,29,29,0.28); margin-bottom:9px;">
        <div style="font-weight:900; color:#fca5a5; margin-bottom:5px;">🔧 ${t('furnace.repair_title')} (${fCurHp}/${fMaxHp} HP)</div>
        <div class="ic-costs" style="margin-bottom:7px;">${formatCosts(getBuildingRepairCost(f))}</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button class="dlg-btn green" onclick="repairBuilding('${f.uid}')">🔧 ${t('bld.repair_btn')}</button>
          ${fKitCnt > 0 ? `<button class="dlg-btn gold" onclick="repairBuildingWithKit('${f.uid}')">🧰 ${t('bld.repair_kit_btn', { cnt: fKitCnt })}</button>` : ''}
        </div>
      </div>
    ` : '';

    body.innerHTML = `
      <div class="base-hero-box ${fs.frozen ? 'frozen' : ''}">
        <div class="base-hero-sprite">${texIcon(getBaseBuildingSprite(f), 58)}</div>
        <div style="flex:1; min-width:0;">
          <div class="ic-title">${getBuildingName(f)} · <span class="ltr-num">${t('panel.base.lv_badge', { lv: rankStr })}</span></div>
          <div class="ic-meta">${getBuildingDesc('central_furnace')}</div>
          <div class="ic-costs">
            <span class="cost-chip">❤️ <span class="ltr-num">${fCurHp}/${fMaxHp}</span></span>
            <span class="cost-chip">${t('furnace.temp_lbl', { temp: tempStr })}</span>
            <span class="cost-chip">${t('furnace.coal_burn', { rate: fs.coalPerMin })}</span>
            <span class="cost-chip">${t('furnace.heat_radius', { r: Math.round(fs.heatRadiusTiles) })}</span>
            <span class="cost-chip" style="color:${fs.frozen ? '#fca5a5' : '#6ee7b7'};">${t('furnace.prod_mult', { pct: Math.round(fs.prodMult * 100) })}</span>
          </div>
        </div>
      </div>

      ${furnaceRepairBoxHtml}
      ${fs.frozen ? `<div class="tribes-hint" style="border-color:#38bdf8; color:#e0f2fe;">❄️ ${t('furnace.frozen_banner')}</div>` : ''}

      <div class="mode-btn-row">
        ${['eco', 'normal', 'overdrive'].map(mk => `
          <button class="mode-btn ${mk} ${fs.modeKey === mk ? 'active' : ''}" onclick="setFurnaceMode('${mk}')">
            <div>${t(`furnace.mode.${mk}`)}</div>
            <div style="font-size:9.5px; opacity:0.85; font-weight:600; margin-top:2px;">${t(`furnace.mode_desc.${mk}`)}</div>
          </button>
        `).join('')}
      </div>

      <div class="dlg-btns" style="margin-bottom:10px;">
        <button class="dlg-btn gold" onclick="refuelFurnaceEmergency()">${fs.frozen && (state.coal || 0) >= 1 ? t('furnace.reignite_btn') : t('furnace.refuel_btn')}</button>
        <button class="dlg-btn" onclick="switchBaseTab('overview')">${t('panel.base.tab_overview')}</button>
      </div>

      ${renderBaseStorageGridHTML()}
      ${typeof renderFurnaceSmeltingHTML === 'function' ? renderFurnaceSmeltingHTML() : ''}

      ${underConst ? renderTimerControlsHTML(f) : (canUpgradeMore ? `
        <div class="tribes-hint">
          <div style="font-weight:900; color:#fde047; margin-bottom:5px;">⬆️ ${t('panel.base.upgrade_btn', { lv: nextLv, time: formatDuration(upgTime) })}</div>
          <div class="ic-costs" style="margin-bottom:8px;">${formatCosts(upgCost)}</div>
          <button class="dlg-btn green" onclick="startUpgradeBuilding('${f.uid}')">${t('panel.base.upgrade_btn', { lv: nextLv, time: formatDuration(upgTime) })}</button>
        </div>
      ` : temperHtml)}

      <div class="storage-col-head" style="margin:8px 0 5px;">${t('furnace.unlocks_title')}</div>
      <div class="tribes-hint" style="display:flex; flex-direction:column; gap:4px;">
        <div style="color:${fLv >= 1 ? '#6ee7b7' : '#a8a29e'};">${fLv >= 1 ? '✅' : '🔒'} ${t('furnace.tier1')}</div>
        <div style="color:${fLv >= 2 ? '#6ee7b7' : '#a8a29e'};">${fLv >= 2 ? '✅' : '🔒'} ${t('furnace.tier2')}</div>
        <div style="color:${fLv >= 3 ? '#6ee7b7' : '#a8a29e'};">${fLv >= 3 ? '✅' : '🔒'} ${t('furnace.tier3')}</div>
        <div style="color:${fLv >= 4 ? '#6ee7b7' : '#a8a29e'};">${fLv >= 4 ? '✅' : '🔒'} ${t('furnace.tier4')}</div>
      </div>
    `;
    return;
  }

  if (typeof SoundManager !== 'undefined' && activeBaseTab !== 'furnace') {
    SoundManager.stopLoopSfx('furnace', 110);
  }
  if (activeBaseTab === 'building' && state.selectedBaseBuildingUid) {
    const b = scenes.world.buildings.find(x => x.uid === state.selectedBaseBuildingUid);
    if (!b) { activeBaseTab = 'overview'; renderBasePanel(); return; }
    const def = BUILDINGS_CATALOG[b.type] || { maxLevel: 1 };
    const lv = Math.max(1, b.level || 1);
    const nextLv = lv + 1;
    const isUpgradeable = Boolean(def.survivalBase);
    const maxLv = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getBuildingDynamicMaxLevel(b.type) : (def.maxLevel || 10);
    const canUpgrade = isUpgradeable && !b.isConstructing && nextLv <= maxLv;
    const turretGateBlocked = b.type === 'trap_turret' && nextLv >= 3 && fLv < 4;
    const upgCost = canUpgrade ? getBaseBuildCost(b.type, nextLv) : {};
    const upgTime = canUpgrade ? getBaseBuildTimeSec(b.type, nextLv) : 0;
    const bMaxHp = b.maxHp || getBuildingMaxHp(b);
    const bCurHp = typeof b.hp === 'number' ? Math.max(0, Math.round(b.hp)) : bMaxHp;
    const bNeedsRepair = Boolean(b.isDamaged || bCurHp < bMaxHp);

    let extraInfo = `<span class="cost-chip">❤️ <span class="ltr-num">${bCurHp}/${bMaxHp}</span></span>`;
    if (Array.isArray(def.productionPerMin) && !b.isConstructing) {
      const p = def.productionPerMin[Math.min(def.productionPerMin.length - 1, lv - 1)] || {};
      const prodStr = Object.entries(p).map(([k, v]) => `+${(v * fs.prodMult).toFixed(1)} ${getResName(k)}/${t('common.min_short')}`).join(' · ');
      extraInfo += `<span class="cost-chip">⚙️ ${t('panel.base.prod_rate')}: ${prodStr}</span>`;
    }
    if (b.type === 'warehouse' && !b.isConstructing && def.storageBonus) {
      extraInfo += `<span class="cost-chip">📦 +${(def.storageBonus.coal || 70) * lv} ${t('panel.base.storage_bonus')}</span>`;
    }
    if (b.type === 'barracks' && !b.isConstructing) {
      extraInfo += `<span class="cost-chip">🛡️ ${t('panel.base.garrison_stat', { cur: state.cityGuards.length, cap: getBaseGarrisonCap() })}</span>`;
    }
    if (b.type === 'hangar' && !b.isConstructing) {
      extraInfo += `<span class="cost-chip">🚜 ${t('panel.base.hangar_aura', { pct: Math.round(getHangarCombatBonus() * 100) })}</span>`;
    }

    let actionBtns = `<button class="dlg-btn" onclick="switchBaseTab('overview')">${t('panel.base.back_overview')}</button>`;
    if (b.type === 'base_mine' && !b.isConstructing) {
      actionBtns += `<button class="dlg-btn gold" onclick="state.returnPos=getSafeBaseSpawnPoint(0); goToMineLevel('mine1')">${t('panel.base.open_mine')}</button>`;
      actionBtns += `<button class="dlg-btn green" onclick="EndgameSystem.claimAutoDrillRig()">⚙️ ${t('mine.auto_drill_btn')} (Fl.${state.maxMineFloor || 1})</button>`;
    } else if (b.type === 'tech_archive' && !b.isConstructing) {
      actionBtns += `<button class="dlg-btn gold" onclick="togglePanel('tech')">🔬 ${t('tech.panel_title')}</button>`;
    } else if (b.type === 'alchemy_lab' && !b.isConstructing) {
      actionBtns += `<button class="dlg-btn green" onclick="openAlchemyPanel()">🧪 ${t('alchemy.brew_menu_btn')}</button>`;
    } else if (b.type === 'clan_hall' && !b.isConstructing) {
      actionBtns += `<button class="dlg-btn gold" onclick="openClanHub('clan')">🏰 ${getBuildingName('clan_hall')}</button>`;
    } else if (b.type === 'base_shop' && !b.isConstructing) {
      actionBtns += `<button class="dlg-btn green" onclick="ValleyMarket.open('market')">⚖️ ${t('market.open_btn')}</button>`;
      actionBtns += `<button class="dlg-btn gold" onclick="togglePanel(null); openShopModal()">${t('panel.base.open_shop')}</button>`;
    } else if (b.type === 'workshop' && !b.isConstructing) {
      actionBtns += `<button class="dlg-btn gold" onclick="togglePanel('craft')">${t('panel.base.open_craft')}</button>`;
      actionBtns += `<button class="dlg-btn green" onclick="openArmyPanelTab('army')">${t('army.open_upgrades_btn')}</button>`;
    } else if (b.type === 'barracks' && !b.isConstructing) {
      actionBtns += `<button class="dlg-btn green" onclick="recruitMilitaryUnit('infantry')">${t('army.quick_infantry')}</button>`;
      if (lv >= 2) actionBtns += `<button class="dlg-btn gold" onclick="recruitMilitaryUnit('archer')">${t('army.quick_archer')}</button>`;
      actionBtns += `<button class="dlg-btn" onclick="openArmyPanelTab('army')">${t('army.open_manage')}</button>`;
    } else if (b.type === 'hangar' && !b.isConstructing) {
      actionBtns += `<button class="dlg-btn gold" onclick="recruitMilitaryUnit('armored_car')">${t('army.quick_armored')}</button>`;
      actionBtns += `<button class="dlg-btn" onclick="openArmyPanelTab('army')">${t('army.open_manage')}</button>`;
    } else if (b.type === 'trap_minefield' && b.mineDepleted && !b.isConstructing) {
      actionBtns += `<button class="dlg-btn gold" onclick="rearmMinefield('${b.uid}')">${t('trap.rearm_btn')}</button>`;
    }
    if (bNeedsRepair) {
      actionBtns += `<button class="dlg-btn green" onclick="repairBuilding('${b.uid}')">🔧 ${t('bld.repair_btn')}</button>`;
    }
    if (!b.isConstructing && !b.isDamaged && INTERIOR_BG_MAP[b.type] && canEnterBuildingInterior(b)) {
      actionBtns += `<button class="dlg-btn" onclick="enterHomeBuildingInterior('${b.uid}')">${t('panel.base.enter_interior')}</button>`;
    }

    const bKitCnt = typeof getAvailableResourceCount === 'function' ? Math.floor(getAvailableResourceCount('item_repair_kit')) : 0;
    const repairBoxHtml = bNeedsRepair ? `
      <div class="tribes-hint" style="border-color:#ef4444; background:rgba(127,29,29,0.28); margin-bottom:8px;">
        <div style="font-weight:900; color:#fca5a5; margin-bottom:5px;">🔧 ${t('bld.damaged_desc')} (${bCurHp}/${bMaxHp} HP)</div>
        <div class="ic-costs" style="margin-bottom:7px;">${formatCosts(getBuildingRepairCost(b))}</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button class="dlg-btn green" onclick="repairBuilding('${b.uid}')">🔧 ${t('bld.repair_btn')}</button>
          ${bKitCnt > 0 ? `<button class="dlg-btn gold" onclick="repairBuildingWithKit('${b.uid}')">🧰 ${t('bld.repair_kit_btn', { cnt: bKitCnt })}</button>` : ''}
        </div>
      </div>
    ` : '';
    const warehouseStorageHtml = b.type === 'warehouse'
      ? renderBaseStorageGridHTML()
      : (b.type === 'coin_press' && typeof ValleyCoinsEconomy !== 'undefined' ? ValleyCoinsEconomy.renderGoldSmeltAndMintHTML() : '');

    body.innerHTML = `
      <div class="base-hero-box">
        <div class="base-hero-sprite">${texIcon(getBaseBuildingSprite(b), 58)}</div>
        <div style="flex:1; min-width:0;">
          <div class="ic-title">${getBuildingName(b)}${isUpgradeable ? ` · ${t('panel.base.lv_badge', { lv: b.isConstructing ? (b.buildTargetLevel || 1) : lv })}` : ''}</div>
          <div class="ic-meta">${getBuildingDesc(b.type)}</div>
          <div class="ic-costs">${extraInfo}</div>
        </div>
      </div>

      ${repairBoxHtml}
      ${warehouseStorageHtml}
      ${isBuildingUnderConstruction(b) ? renderTimerControlsHTML(b) : (canUpgrade ? `
        <div class="tribes-hint">
          <div style="font-weight:900; color:#fde047; margin-bottom:5px;">⬆️ ${t('panel.base.upgrade_btn', { lv: nextLv, time: formatDuration(upgTime) })}</div>
          <div class="ic-costs" style="margin-bottom:8px;">${formatCosts(upgCost)}</div>
          ${turretGateBlocked
            ? `<span class="unlock-badge locked">🔒 ${t('panel.base.need_furnace_lv', { lv: 4 })}</span>`
            : `<button class="dlg-btn green" onclick="startUpgradeBuilding('${b.uid}')">${t('panel.base.upgrade_btn', { lv: nextLv, time: formatDuration(upgTime) })}</button>`}
        </div>
      ` : (isUpgradeable ? `<div class="tribes-hint" style="color:#6ee7b7;">✅ ${t('panel.base.max_level')}</div>` : ''))}

      <div class="dlg-btns" style="margin-top:8px;">${actionBtns}</div>
    `;
    return;
  }

  if (activeBaseTab === 'slot' && state.selectedBaseSlotId) {
    const sl = (state.baseSlots || []).find(s => s.id === state.selectedBaseSlotId);
    if (!sl) { activeBaseTab = 'overview'; renderBasePanel(); return; }
    const furnaceOk = fLv >= (sl.minFurnaceLv || 1);

    if (!sl.unlocked) {
      body.innerHTML = `
        <div class="base-hero-box">
          <div class="base-hero-sprite">${texIcon('build_slot_locked', 56)}</div>
          <div style="flex:1; min-width:0;">
            <div class="ic-title">${t('panel.base.slot_locked')} · ${t(`panel.base.slot_kind.${sl.slotKind}`)}</div>
            <div class="ic-meta">${furnaceOk ? t('panel.base.clear_slot_btn') : t('panel.base.slot_need_furnace', { lv: sl.minFurnaceLv })}</div>
            <div class="ic-costs">${formatCosts(sl.clearCost || { wood: 10, stone: 6 })}</div>
          </div>
        </div>
        <div class="dlg-btns">
          ${furnaceOk ? `<button class="dlg-btn green" onclick="clearBaseSlot('${sl.id}')">🪓 ${t('panel.base.clear_slot_btn')}</button>` : ''}
          <button class="dlg-btn" onclick="switchBaseTab('overview')">${t('panel.base.back_overview')}</button>
        </div>
      `;
      return;
    }

    const candidates = Object.values(BUILDINGS_CATALOG).filter(def =>
      def.survivalBase && def.id !== 'central_furnace' && Array.isArray(def.slotKinds) && def.slotKinds.includes(sl.slotKind)
    );
    body.innerHTML = `
      <div class="tribes-hint">${t('panel.base.choose_bld_head')} (${t(`panel.base.slot_kind.${sl.slotKind}`)})</div>
      <div class="catalog-grid">
        ${candidates.map(def => {
          const unlocked = fLv >= (def.minFurnaceLv || 1);
          const alreadyMax = Boolean(def.uniqueLimit && scenes.world.buildings.filter(x => x.type === def.id).length >= def.uniqueLimit);
          const canBuildHere = unlocked && !alreadyMax;
          const cost = getBaseBuildCost(def.id, 1);
          const dur = getBaseBuildTimeSec(def.id, 1);
          return `
            <div class="item-card ${canBuildHere ? '' : 'locked-card'}" onclick="${canBuildHere ? `startBuildOnSlot('${sl.id}','${def.id}')` : ''}">
              <div class="craft-big-icon">${texIcon(def.sprite, 46)}</div>
              <div style="flex:1;">
                <div class="ic-title">${getBuildingName(def.id)}</div>
                <div class="ic-meta">${getBuildingDesc(def.id)}</div>
                <div class="ic-costs">${formatCosts(cost)} <span class="cost-chip">⏱️ ${formatDuration(dur)}</span></div>
                <div style="margin-top:5px;">
                  ${alreadyMax
                    ? `<span class="unlock-badge locked">✅ ${def.id === 'base_mine' ? t('v18.mine_limit_one') : t('panel.stars.owned')}</span>`
                    : (unlocked
                      ? `<span class="unlock-badge">🏗️ ${t('panel.base.build_btn')}</span>`
                      : `<span class="unlock-badge locked">🔒 ${t('panel.base.need_furnace_lv', { lv: def.minFurnaceLv })}</span>`)}
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
      <div class="dlg-btns" style="margin-top:10px;">
        <button class="dlg-btn" onclick="switchBaseTab('overview')">${t('panel.base.back_overview')}</button>
      </div>
    `;
    return;
  }

  if (activeBaseTab === 'storage') {
    const keys = ['coal', 'iron', 'steel', 'provisions', 'parts'];
    const maxHrs = getMaxOfflineHours();
    body.innerHTML = `
      <div class="storage-col-head" style="margin-bottom:6px;">${t('panel.base.caps_head')}</div>
      ${keys.map(k => {
        const cur = Math.floor(state[k] || 0);
        const cap = caps[k] || 100;
        const pct = Math.min(100, Math.round((cur / cap) * 100));
        const rate = rates[k] || 0;
        return `
          <div class="cap-bar-row">
            <div class="cap-bar-head">
              <span style="display:inline-flex; align-items:center; gap:5px;">${texIcon(k, 18)} ${getResName(k)}</span>
              <span><b>${cur} / ${cap}</b> ${rate > 0 ? `<small style="color:#6ee7b7;">(+${rate.toFixed(1)}/${t('common.min_short')})</small>` : ''}</span>
            </div>
            <div class="cap-bar-track"><div class="cap-bar-fill ${pct >= 95 ? 'full' : ''}" style="width:${pct}%"></div></div>
          </div>
        `;
      }).join('')}

      <div class="storage-col-head" style="margin:10px 0 6px;">${t('panel.base.offline_head')}</div>
      <div class="tribes-hint">${t('panel.base.offline_cap_info', { hours: maxHrs })}</div>
      <div class="dlg-btns">
        <button class="dlg-btn gold" onclick="simulateOfflineReturn(7200)">${t('panel.base.sim_offline_btn')}</button>
        <button class="dlg-btn" onclick="simulateFurnaceFreezeTest()">${t('panel.base.sim_freeze_btn')}</button>
      </div>
    `;
    return;
  }

  // Вкладка «База и Слоты» (overview) — включает все постройки базы, Дом Героя и любые повреждённые строения
  const built = scenes.world.buildings.filter(b =>
    BUILDINGS_CATALOG[b.type]?.survivalBase ||
    (b.isPlayerOwned && (b.type === 'house' || b.type === 'loot_storage' || b.type === 'farmers_hut')) ||
    b.isDamaged ||
    (typeof b.hp === 'number' && b.hp < (b.maxHp || getBuildingMaxHp(b)))
  );
  const freeSlots = (state.baseSlots || []).filter(sl => !sl.buildingUid);
  const depletedMines = built.filter(b => b.type === 'trap_minefield' && b.mineDepleted && !b.isConstructing);

  body.innerHTML = `
    ${depletedMines.length > 0 ? `
      <div class="tribes-hint" style="border-color:#f97316; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
        <span>💣 ${t('trap.depleted_notice', { count: depletedMines.length })}</span>
        <button class="dlg-btn gold" onclick="rearmAllMines()">${t('trap.rearm_all_btn')}</button>
      </div>
    ` : ''}
    <div class="storage-col-head" style="margin-bottom:6px;">${t('panel.base.built_head', { count: built.length })}</div>
    <div class="catalog-grid" style="margin-bottom:10px;">
      ${built.map(b => {
        const under = isBuildingUnderConstruction(b);
        const rem = under ? formatDuration(Math.max(1, Math.ceil((b.buildFinishAt - Date.now()) / 1000))) : '';
        return `
          <div class="item-card" onclick="openBaseBuildingModal('${b.uid}')">
            <div class="craft-big-icon">${texIcon(getBaseBuildingSprite(b), 46)}</div>
            <div style="flex:1;">
              <div class="ic-title">${getBuildingName(b)} · ${t('panel.base.lv_badge', { lv: b.isConstructing ? (b.buildTargetLevel || 1) : (b.level || 1) })} ${b.isDamaged ? `<span style="color:#f87171;">💥 ${t('bld.damaged')}</span>` : ''}</div>
              <div class="ic-meta">${under ? `⏱️ ${rem}` : (b.isDamaged ? t('bld.damaged_desc') : getBuildingDesc(b.type))}</div>
            </div>
          </div>
        `;
      }).join('')}
    </div>

    <div class="storage-col-head" style="margin-bottom:6px;">${t('panel.base.slots_head', { count: freeSlots.length })}</div>
    <div class="catalog-grid">
      ${freeSlots.map(sl => {
        const fOk = fLv >= (sl.minFurnaceLv || 1);
        const spr = (sl.unlocked && fOk) ? 'build_slot_empty' : 'build_slot_locked';
        const statusTxt = (sl.unlocked && fOk)
          ? t('panel.base.slot_empty')
          : (fOk ? t('panel.base.slot_locked') : t('panel.base.slot_need_furnace', { lv: sl.minFurnaceLv }));
        return `
          <div class="item-card ${fOk ? '' : 'locked-card'}" onclick="openBaseSlotModal('${sl.id}')">
            <div class="craft-big-icon">${texIcon(spr, 44)}</div>
            <div style="flex:1;">
              <div class="ic-title">${t(`panel.base.slot_kind.${sl.slotKind}`)}</div>
              <div class="ic-meta">${statusTxt}</div>
              ${!sl.unlocked && fOk ? `<div class="ic-costs">${formatCosts(sl.clearCost || { wood: 10, stone: 6 })}</div>` : ''}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

// 1-секундный тик экономики базы: завершение таймеров, сжигание угля Печью, температура, производство с лимитами
function tickBaseEconomy() {
  completeFinishedConstructions();
  if (!state.baseProdAcc) state.baseProdAcc = { coal: 0, iron: 0, steel: 0, provisions: 0, parts: 0, gold: 0, coalBurn: 0 };

  const fs = getFurnaceStats();
  // Расход угля Печью
  if (!state.furnaceFrozen) {
    state.baseProdAcc.coalBurn = (state.baseProdAcc.coalBurn || 0) + fs.coalPerMin / 60;
    if (state.baseProdAcc.coalBurn >= 1) {
      const burn = Math.floor(state.baseProdAcc.coalBurn);
      state.baseProdAcc.coalBurn -= burn;
      state.coal = Math.max(0, (state.coal || 0) - burn);
    }
    if ((state.coal || 0) <= 0) {
      state.coal = 0;
      state.furnaceFrozen = true;
      SoundEngine.playAlert();
      addFloatingText(player.x, player.y - 54, t('msg.furnace_frozen'), '#7dd3fc');
    }
  } else if ((state.coal || 0) >= 5) {
    state.furnaceFrozen = false;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 52, t('msg.furnace_reignited'), '#fb923c');
  }

  // Плавная температура
  const freshFs = getFurnaceStats();
  state.temperature = Number((state.temperature + (freshFs.targetTemp - state.temperature) * 0.25).toFixed(1));

  // Пассивное производство ресурсов с учётом режима Печи и лимитов Складов
  const rates = getBaseProductionRates();
  for (const [k, perMin] of Object.entries(rates)) {
    if (perMin <= 0) continue;
    state.baseProdAcc[k] = (state.baseProdAcc[k] || 0) + perMin / 60;
    if (state.baseProdAcc[k] >= 1) {
      const whole = Math.floor(state.baseProdAcc[k]);
      state.baseProdAcc[k] -= whole;
      addCappedResource(k, whole);
    }
  }

  // Регенерация HP героя по уровню сложности + Горение от Огненных стрел + Защита от мороза
  const nowSecTick = Date.now();
  const applyBurnList = (arr, onKill) => {
    if (!Array.isArray(arr)) return;
    for (let i = arr.length - 1; i >= 0; i--) {
      const e = arr[i];
      if (e && e.burnUntil > nowSecTick) {
        const bd = e.burnDmg || 4;
        e.hp -= bd;
        addFloatingText(e.x, e.y - 32, `🔥 -${bd}`, '#fb923c');
        if (e.hp <= 0 && typeof onKill === 'function') onKill(i, e);
      }
    }
  };
  applyBurnList(state.activeRaidEnemies, (idx, e) => { e.hp = 1; damageRaidEnemy(idx, 999, null, false); });
  applyBurnList(state.tribeUnits, (idx) => handleTribeUnitDefeated(idx));
  applyBurnList(state.animals, (idx, an) => {
    if (!an.tamed) {
      state.animals.splice(idx, 1);
      state.rawMeat += 2; state.res_hide = (state.res_hide || 0) + 1; state.gold += 14;
    }
  });
  if (isMineScene() && state.mineMonsters?.[state.scene]) {
    applyBurnList(state.mineMonsters[state.scene], (idx, m) => {
      state.mineMonsters[state.scene].splice(idx, 1); state.gold += 25; state.xp += 22; syncPlayerLevel();
    });
  }

  // Лёгкий мороз в Зимнем биоме и тёмной ночью (снимается факелом в руке или Зельем морозостойкости!)
  if (state.scene === 'world' && typeof player !== 'undefined') {
    const ptxC = Math.floor(player.x / TILE_W), ptyC = Math.floor(player.y / TILE_H);
    const gCold = scenes.world.ground[ptyC]?.[ptxC];
    const dayPhase = typeof getDayPhaseInfo === 'function' ? getDayPhaseInfo().phase : 'day';
    const isColdZone = gCold === 4 || (dayPhase === 'night' && !isPlayerNearBase());
    const hasWarmth = (state.activeBuffs?.frostShieldUntil > nowSecTick) || (getActiveHotbarTool().id === 'torch');
    if (isColdZone && !hasWarmth && state.hp > 15) {
      state.hp = Math.max(15, state.hp - 0.6);
    }
  }

  const diff = getDifficultySpec();
  if (diff.hpRegenPerSec > 0 && state.hp > 0 && state.hp < getPlayerMaxHp() && state.food >= 25) {
    state.hp = Math.min(getPlayerMaxHp(), state.hp + diff.hpRegenPerSec);
  }

  // Таймер периодических Набегов на долину (каждые 15–20 минут)
  if (state.scene === 'world' && (state.activeRaidEnemies || []).length === 0) {
    if (!state.nextRaidAt) state.nextRaidAt = Date.now() + getNextRaidDelayMs();
    if (Date.now() >= state.nextRaidAt) {
      spawnValleyRaidWave(false);
    }
  }

  // Проверка завершения Экспедиции / Разведки
  if (state.activeExpedition && !state.activeExpedition.ready && Date.now() >= state.activeExpedition.finishAt) {
    state.activeExpedition.ready = true;
    SoundEngine.playCraft();
    addFloatingText(player.x, player.y - 52, t('exp.ready_toast'), '#4ade80');
  }

  updateBaseHudStrip();
  if (state.activePanel === 'base') {
    const hasTimer = scenes.world.buildings.some(b => isBuildingUnderConstruction(b));
    if (hasTimer) {
      const panelEl = document.getElementById('basePanel');
      const prevScroll = panelEl ? panelEl.scrollTop : 0;
      renderBasePanel();
      if (panelEl) panelEl.scrollTop = prevScroll;
    }
  }
  if (state.activePanel === 'war' && state.activeWarTab === 'expedition' && state.activeExpedition) {
    renderExpeditionPanel();
  }
}

setInterval(tickBaseEconomy, 1000);

// Офлайн-добыча (Idle): расчёт при возвращении и окно «Пока вас не было...»
function computeOfflineReward(elapsedSec) {
  const maxHrs = getMaxOfflineHours();
  const cappedSec = Math.min(Math.max(0, elapsedSec), maxHrs * 3600);
  const mins = cappedSec / 60;
  if (mins < 1) return null;

  const fs = getFurnaceStats();
  const baseRates = getBaseProductionRates();
  const normFactor = fs.prodMult > 0 ? (1 / fs.prodMult) : 1;

  // Проверяем, хватило ли угля на весь офлайн
  const mineCoalPerMin = (baseRates.coal || 0) * normFactor * (FURNACE_MODES[fs.modeKey]?.prodMult || 1);
  const netCoalDrainPerMin = Math.max(0, fs.coalPerMin - mineCoalPerMin);
  let warmMins = mins;
  let frozenMins = 0;
  let ranOutOfCoal = state.furnaceFrozen;
  if (state.furnaceFrozen) {
    warmMins = 0;
    frozenMins = mins;
  } else if (netCoalDrainPerMin > 0.01) {
    const canSustainMins = (state.coal || 0) / netCoalDrainPerMin;
    if (canSustainMins < mins) {
      warmMins = Math.max(0, canSustainMins);
      frozenMins = Math.max(0, mins - warmMins);
      ranOutOfCoal = true;
    }
  }

  const effMult = ((warmMins * (FURNACE_MODES[fs.modeKey]?.prodMult || 1)) + (frozenMins * 0.5)) / mins;
  const caps = getStorageCaps();
  const earned = {};
  for (const [k, curRate] of Object.entries(baseRates)) {
    if (curRate <= 0) continue;
    const rawRate = curRate * normFactor;
    let totalGain = Math.floor(rawRate * effMult * mins);
    if (k === 'coal') {
      totalGain = Math.max(0, Math.floor((rawRate * effMult - (ranOutOfCoal ? 0 : fs.coalPerMin * 0.5)) * mins));
    }
    if (caps[k] !== undefined) {
      const room = Math.max(0, caps[k] - Math.floor(state[k] || 0));
      totalGain = Math.min(room, totalGain);
    }
    if (totalGain > 0) earned[k] = totalGain;
  }
  return { elapsedSec: Math.round(cappedSec), maxHrs, ranOutOfCoal, earned };
}

function showOfflineModal(data) {
  if (!data) return;
  state.pendingOfflineReward = data;
  const modal = document.getElementById('offlineModal');
  const sub = document.getElementById('offlineSub');
  const grid = document.getElementById('offlineRewardsGrid');
  if (!modal || !sub || !grid) return;

  const durText = formatDuration(data.elapsedSec);
  sub.textContent = data.ranOutOfCoal
    ? t('offline.sub_frozen', { time: durText, hours: data.maxHrs })
    : t('offline.sub', { time: durText, hours: data.maxHrs });

  const entries = Object.entries(data.earned || {});
  if (entries.length === 0) {
    grid.innerHTML = `<div style="grid-column:1/-1; font-size:11.5px; color:#cbd5e1; padding:6px;">${t('offline.none')}</div>`;
  } else {
    grid.innerHTML = entries.map(([k, v]) => `
      <div class="offline-res-card">
        ${texIcon(k, 32)}
        <span>${getResName(k)}</span>
        <span style="color:#4ade80;">+${v}</span>
      </div>
    `).join('');
  }
  modal.classList.add('open');
}

function checkOfflineEarnings() {
  const now = Date.now();
  const prev = state.lastVisitAt || now;
  const elapsedSec = Math.floor((now - prev) / 1000);
  if (elapsedSec >= 60) {
    const reward = computeOfflineReward(elapsedSec);
    if (reward) showOfflineModal(reward);
  }
  state.lastVisitAt = now;
}

function simulateOfflineReturn(seconds = 7200) {
  SoundEngine.playMenuOpen();
  togglePanel(null);
  const reward = computeOfflineReward(seconds);
  if (reward) showOfflineModal(reward);
}

function simulateFurnaceFreezeTest() {
  state.coal = 0;
  state.furnaceFrozen = true;
  state.temperature = -28;
  togglePanel(null);
  SoundEngine.playAlert();
  addFloatingText(player.x, player.y - 54, t('msg.furnace_frozen'), '#7dd3fc');
  updateHUD();
}

function claimOfflineRewards() {
  const data = state.pendingOfflineReward;
  if (data && data.earned) {
    for (const [k, v] of Object.entries(data.earned)) {
      addCappedResource(k, v);
    }
  }
  state.pendingOfflineReward = null;
  state.lastVisitAt = Date.now();
  const modal = document.getElementById('offlineModal');
  if (modal) modal.classList.remove('open');
  SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 50, t('offline.claimed_toast'), '#4ade80');
  updateHUD();
  saveGameProgress(false);
}

// =========================================================================
// 17. ВХОД В ИНТЕРЬЕРЫ БАЗЫ (ЧИСТЫЙ HUD, ВЫХОД У ДВЕРИ, ВЫДВИЖНАЯ ПАНЕЛЬ ДЕКОРА),
//     ПЕРЕЗАРЯДКА МИН, ВОЛНЫ НАБЕГОВ, РАЗВЕДКА И СЛОЖНОСТЬ
// =========================================================================
function enterHomeBuildingInterior(uid) {
  const b = scenes.world.buildings.find(x => x.uid === uid);
  if (!b) return;
  if (!canEnterBuildingInterior(b)) {
    addFloatingText(player.x, player.y - 44, t('msg.interior_town_only'), '#fbbf24');
    return;
  }
  togglePanel(null);
  // Запоминаем точную позицию прямо перед дверью ЭТОГО здания!
  let exitX = (b.tx + b.w / 2) * TILE_W;
  let exitY = (b.ty + b.h + 0.85) * TILE_H;
  if (typeof isPointBlocked === 'function' && isPointBlocked(exitX, exitY, 10, false, false)) {
    exitY = (b.ty + b.h + 1.45) * TILE_H;
  }
  state.returnPos = { x: exitX, y: exitY };
  state.interiorBuildingUid = b.uid;
  state.interiorDrawerOpen = true;
  state.isMounted = false;
  state.interiorType = b.type;
  buildInteriorRoom(b.type);
  state.scene = 'interior';
  player.x = 8 * TILE_W;
  player.y = 9.2 * TILE_H;
  invalidateTerrainChunks();
  snapCameraToScene();
  updateHUD();
  renderInteriorUi();
}

function exitInteriorToWorld() {
  if (state.scene !== 'interior') return;
  SoundEngine.playClick();
  state.scene = 'world';
  state.interiorBuildingUid = null;
  if (state.returnPos && Number.isFinite(state.returnPos.x) && Number.isFinite(state.returnPos.y)) {
    player.x = state.returnPos.x;
    player.y = state.returnPos.y;
  } else {
    const sp = getSafeBaseSpawnPoint(0);
    player.x = sp.x;
    player.y = sp.y;
  }
  const dr = document.getElementById('interiorDrawer');
  if (dr) dr.classList.remove('open');
  invalidateTerrainChunks();
  snapCameraToScene();
  updateHUD();
}

function toggleInteriorDrawer() {
  SoundEngine.playClick();
  state.interiorDrawerOpen = !state.interiorDrawerOpen;
  renderInteriorUi();
}

function renderInteriorUi() {
  const titleEl = document.getElementById('interiorBarTitle');
  const toggleBtn = document.getElementById('btnToggleInteriorDrawer');
  const drawer = document.getElementById('interiorDrawer');
  const body = document.getElementById('interiorDrawerBody');
  if (!drawer || !body) return;
  if (state.scene !== 'interior') {
    drawer.classList.remove('open');
    return;
  }

  const b = scenes.world.buildings.find(x => x.uid === state.interiorBuildingUid);
  const bType = b ? b.type : state.interiorType;
  const def = BUILDINGS_CATALOG[bType] || {};
  const lv = b ? Math.max(1, b.level || 1) : 1;

  if (titleEl) {
    titleEl.textContent = `🏠 ${getBuildingName(b || bType)}${def.survivalBase ? ` · ${t('panel.base.lv_badge', { lv })}` : ''}`;
  }
  if (toggleBtn) {
    toggleBtn.textContent = state.interiorDrawerOpen ? t('interior.hide_drawer') : t('interior.show_drawer');
  }
  drawer.classList.toggle('open', Boolean(state.interiorDrawerOpen));
  if (!state.interiorDrawerOpen) return;

  const fs = getFurnaceStats();
  const nextLv = lv + 1;
  const maxLv = typeof EndgameSystem !== 'undefined' ? EndgameSystem.getBuildingDynamicMaxLevel(bType) : (def.maxLevel || 10);
  const canUpgrade = Boolean(b && def.survivalBase && !b.isConstructing && nextLv <= maxLv);
  const upgCost = canUpgrade ? getBaseBuildCost(b.type, nextLv) : {};
  const upgTime = canUpgrade ? getBaseBuildTimeSec(b.type, nextLv) : 0;
  const tab = state.interiorTab === 'upgrades' ? 'upgrades' : 'functions';

  let actionBtns = '';
  if (bType === 'base_shop' || bType === 'shop') {
    actionBtns += `<button class="dlg-btn green" onclick="ValleyMarket.open('market')">⚖️ ${t('market.open_btn')}</button>`;
    actionBtns += `<button class="dlg-btn gold" onclick="ValleyMarket.open('board')">📋 ${t('market.tab_board')}</button>`;
    actionBtns += `<button class="dlg-btn" onclick="openShopModal()">${t('panel.base.open_shop')}</button>`;
  } else if (bType === 'alchemy_lab') {
    actionBtns += `<button class="dlg-btn green" onclick="openAlchemyPanel()">🧪 ${t('alchemy.brew_menu_btn')}</button>`;
  } else if (bType === 'workshop' || bType === 'blacksmith') {
    actionBtns += `<button class="dlg-btn gold" onclick="togglePanel('craft')">${t('panel.base.open_craft')}</button>`;
    actionBtns += `<button class="dlg-btn green" onclick="openArmyPanelTab('army')">${t('army.open_upgrades_btn')}</button>`;
  } else if (bType === 'barracks') {
    actionBtns += `<button class="dlg-btn green" onclick="recruitMilitaryUnit('infantry'); renderInteriorUi();">${t('army.quick_infantry')}</button>`;
    if (lv >= 2) actionBtns += `<button class="dlg-btn gold" onclick="recruitMilitaryUnit('archer'); renderInteriorUi();">${t('army.quick_archer')}</button>`;
    actionBtns += `<button class="dlg-btn" onclick="openArmyPanelTab('army')">${t('army.open_manage')}</button>`;
  } else if (bType === 'hangar') {
    actionBtns += `<button class="dlg-btn gold" onclick="recruitMilitaryUnit('armored_car'); renderInteriorUi();">${t('army.quick_armored')}</button>`;
    actionBtns += `<button class="dlg-btn" onclick="openArmyPanelTab('army')">${t('army.open_manage')}</button>`;
  } else if (bType === 'warehouse') {
    actionBtns += `<button class="dlg-btn gold" onclick="openBasePanel('storage')">${t('panel.base.tab_storage')}</button>`;
    actionBtns += `<button class="dlg-btn" onclick="openChestModal('b_loot_storage', { label: getBuildingName('warehouse') })">📦 ${t('panel.chest.storage_default')}</button>`;
  } else if (bType === 'hospital') {
    actionBtns += `<button class="dlg-btn green" onclick="openHospitalModal()">🏥 ${t('npc.doctor.title')}</button>`;
    actionBtns += `<button class="dlg-btn" onclick="healAllWoundedUnits(); renderInteriorUi();">🩹 ${t('army.heal_all')}</button>`;
  } else if (bType === 'tech_archive') {
    actionBtns += `<button class="dlg-btn gold" onclick="togglePanel('tech')">🔬 ${t('tech.panel_title')}</button>`;
  } else if (typeof BIOME_INTERIOR_TYPES !== 'undefined' && BIOME_INTERIOR_TYPES.has(bType)) {
    const roomNpc = (scenes.interior.npcs || [])[0];
    if (roomNpc) {
      actionBtns += `<button class="dlg-btn gold" onclick="openGenericNpcModal(scenes.interior.npcs[0])">💬 ${t('biome_npc.talk_btn')}</button>`;
    }
    const roomChest = (scenes.interior.buildings || []).find(cb => cb.type === 'rare_chest' || cb.type === 'chest_box');
    if (roomChest) {
      actionBtns += `<button class="dlg-btn green" onclick="(function(){ const cb = scenes.interior.buildings.find(x=>x.uid==='${roomChest.uid}'); if(cb?.relicGrant) grantRelicIfNew(cb.relicGrant); openChestModal('${roomChest.uid}', cb); })()">🧰 ${t('biome_npc.open_chest_btn')}</button>`;
    }
    if (bType === 'winter_hunter') {
      actionBtns += `<button class="dlg-btn" onclick="state.hp=getPlayerMaxHp(); state.food=100; addFloatingText(player.x,player.y-44,t('msg.rested'),'#4ade80'); updateHUD();">🛏️ ${t('interior.rest_btn')}</button>`;
    }
  }

  let interiorExtraHtml = '';
  if (bType === 'warehouse') {
    interiorExtraHtml += renderBaseStorageGridHTML();
  }
  if (b) {
    const bMaxHp = b.maxHp || getBuildingMaxHp(b);
    const bCurHp = typeof b.hp === 'number' ? Math.max(0, Math.round(b.hp)) : bMaxHp;
    if (b.isDamaged || bCurHp < bMaxHp) {
      const iKitCnt = typeof getAvailableResourceCount === 'function' ? Math.floor(getAvailableResourceCount('item_repair_kit')) : 0;
      interiorExtraHtml += `
        <div class="tribes-hint" style="border-color:#ef4444; background:rgba(127,29,29,0.28); margin:8px 0;">
          <div style="font-weight:900; color:#fca5a5; margin-bottom:4px;">🔧 ${t('bld.damaged_desc')} (${bCurHp}/${bMaxHp} HP)</div>
          <div class="ic-costs" style="margin-bottom:6px;">${formatCosts(getBuildingRepairCost(b))}</div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="dlg-btn green" onclick="repairBuilding('${b.uid}'); renderInteriorUi();">🔧 ${t('bld.repair_btn')}</button>
            ${iKitCnt > 0 ? `<button class="dlg-btn gold" onclick="repairBuildingWithKit('${b.uid}'); renderInteriorUi();">🧰 ${t('bld.repair_kit_btn', { cnt: iKitCnt })}</button>` : ''}
          </div>
        </div>
      `;
    }
  }

  let housePetsHtml = '';
  if (bType === 'house') {
    actionBtns += `<button class="dlg-btn green" onclick="state.hp=getPlayerMaxHp(); state.food=100; addFloatingText(player.x,player.y-44,t('msg.rested'),'#4ade80'); updateHUD();">🛏️ ${t('interior.rest_btn')}</button>`;
    actionBtns += `<button class="dlg-btn gold" onclick="openChestModal('house_main_chest', { label: t('interior.chest_lbl') })">📦 ${t('interior.chest_lbl')}</button>`;
    const petKeys = ['wolf_pet', 'fox_pet', 'firefly_pet'];
    const ownedPets = petKeys.filter(pk => Boolean(state.starsPurchases?.[pk]));
    if (ownedPets.length > 0) {
      housePetsHtml = `
        <div class="storage-col" style="margin-top:9px; border-color:#fbbf24;">
          <div class="storage-col-head" style="color:#fde047;">🐾 ${t('house.pets_head')}</div>
          ${ownedPets.map(pk => {
            const mode = state.petStates?.[pk]?.mode || 'follow';
            return `
              <div class="storage-slot-row">
                <div style="display:flex; align-items:center; gap:7px;">${texIcon(pk, 24)} <span><b>${t(`pet.${pk}.name`)}</b></span></div>
                <button class="transfer-btn" style="background:${mode === 'follow' ? '#15803d' : '#1d4ed8'};" onclick="togglePetMode('${pk}', false)">
                  ${mode === 'follow' ? t('pet.mode_follow') : t('pet.mode_home')}
                </button>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else {
      housePetsHtml = `
        <div class="tribes-hint" style="margin-top:9px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <span>🐾 ${t('house.pets_empty')}</span>
          <button class="dlg-btn gold" onclick="togglePanel('stars')">${t('hud.btn_stars')}</button>
        </div>
      `;
    }
  }

  let prodInfo = '';
  if (b && Array.isArray(def.productionPerMin)) {
    const p = def.productionPerMin[Math.min(def.productionPerMin.length - 1, lv - 1)] || {};
    const prodStr = Object.entries(p).map(([k, v]) => `+${(v * fs.prodMult).toFixed(1)} ${getResName(k)}/${t('common.min_short')}`).join(' · ');
    prodInfo = `<div class="ic-costs" style="margin:6px 0;"><span class="cost-chip">⚙️ ${prodStr}</span></div>`;
  }

  const tabsHtml = def.survivalBase ? `
    <div class="sub-tabs" style="margin-bottom:8px;">
      <button class="sub-tab ${tab === 'functions' ? 'active' : ''}" onclick="state.interiorTab='functions'; renderInteriorUi();">⚙️ ${t('interior.tab_functions')}</button>
      <button class="sub-tab ${tab === 'upgrades' ? 'active' : ''}" onclick="state.interiorTab='upgrades'; renderInteriorUi();">⬆️ ${t('interior.tab_upgrades')}</button>
    </div>
  ` : '';

  const upgradeSectionHtml = b && isBuildingUnderConstruction(b)
    ? renderTimerControlsHTML(b)
    : (canUpgrade ? `
        <div class="tribes-hint" style="margin-bottom:8px;">
          <div style="font-weight:900; color:#fde047; margin-bottom:5px;">⬆️ ${t('panel.base.upgrade_btn', { lv: nextLv, time: formatDuration(upgTime) })}</div>
          <div class="ic-costs" style="margin-bottom:7px;">${formatCosts(upgCost)}</div>
          <button class="dlg-btn green" onclick="startUpgradeBuilding('${b.uid}'); renderInteriorUi();">${t('panel.base.upgrade_btn', { lv: nextLv, time: formatDuration(upgTime) })}</button>
        </div>
      ` : `<div class="tribes-hint" style="color:#6ee7b7;">✅ ${t('panel.base.max_level')}</div>`);

  body.innerHTML = `
    ${tabsHtml}
    <div style="font-size:11px; color:#cbd5e1; margin-bottom:6px;">${getBuildingDesc(bType)}</div>
    ${prodInfo}
    ${interiorExtraHtml}
    ${(!def.survivalBase || tab === 'functions')
      ? `<div class="dlg-btns">${actionBtns}</div>${housePetsHtml}`
      : upgradeSectionHtml}
    <div style="font-size:10px; color:#94a3b8; margin-top:8px;">💡 ${t('interior.decor_tip')}</div>
  `;
}

function rearmMinefield(uid) {
  const b = scenes.world.buildings.find(x => x.uid === uid);
  if (!b || b.type !== 'trap_minefield' || !b.mineDepleted) return;
  const cost = BUILDINGS_CATALOG.trap_minefield.rearmCost || { coal: 6, iron: 4, parts: 2 };
  for (const [k, v] of Object.entries(cost)) {
    if ((state[k] || 0) < v) {
      addFloatingText(player.x, player.y - 42, t('msg.missing_res', { name: getResName(k) }), '#f87171');
      return;
    }
  }
  for (const [k, v] of Object.entries(cost)) state[k] -= v;
  b.mineDepleted = false;
  SoundEngine.playBuild();
  addFloatingText((b.tx + 1) * TILE_W, b.ty * TILE_H - 16, t('trap.rearmed_toast'), '#4ade80');
  updateHUD();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

function rearmAllMines() {
  const depleted = scenes.world.buildings.filter(b => b.type === 'trap_minefield' && b.mineDepleted && !b.isConstructing);
  if (!depleted.length) return;
  let done = 0;
  depleted.forEach(b => {
    const cost = BUILDINGS_CATALOG.trap_minefield.rearmCost || { coal: 6, iron: 4, parts: 2 };
    if (Object.entries(cost).every(([k, v]) => (state[k] || 0) >= v)) {
      Object.entries(cost).forEach(([k, v]) => { state[k] -= v; });
      b.mineDepleted = false;
      done++;
    }
  });
  if (done > 0) {
    SoundEngine.playBuild();
    addFloatingText(player.x, player.y - 46, t('trap.rearmed_all_toast', { count: done }), '#4ade80');
  } else {
    addFloatingText(player.x, player.y - 42, t('msg.not_enough_res'), '#f87171');
  }
  updateHUD();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

// Сложность и графика
function setGameDifficulty(diffKey, silent = false) {
  if (!DIFFICULTY_SPECS[diffKey]) return;
  state.difficulty = diffKey;
  const spec = DIFFICULTY_SPECS[diffKey];
  if ((state.activeRaidEnemies || []).length === 0) {
    state.nextRaidAt = Date.now() + getNextRaidDelayMs();
  }
  if (!silent) {
    SoundEngine.playClick();
    addFloatingText(player.x, player.y - 48, t('diff.changed_toast', { name: t(`diff.${diffKey}.name`) }), '#fde047');
  }
  updateDifficultyButtonsUI();
  updateHUD();
  saveGameProgress(false);
}

function updateDifficultyButtonsUI() {
  const cur = state.difficulty || 'normal';
  document.querySelectorAll('[data-diff-pick]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-diff-pick') === cur);
  });
  const desc = t(`diff.${cur}.desc`);
  const sEl = document.getElementById('startDiffDesc');
  const mEl = document.getElementById('menuDiffDesc');
  if (sEl) sEl.textContent = desc;
  if (mEl) mEl.textContent = desc;
}

function updateGraphicsButtonsUI() {
  const cur = currentGraphicsQuality || 'medium';
  document.querySelectorAll('[data-gfx-pick]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-gfx-pick') === cur);
  });
  const gEl = document.getElementById('menuGfxDesc');
  if (gEl) gEl.textContent = t(`gfx.${cur}_desc`);
}

// Периодические Волны Набегов на долину (звери + мародёры)
function triggerValleyRaidWaveNow() {
  togglePanel(null);
  spawnValleyRaidWave(true);
}

function spawnValleyRaidWave(isManual = false) {
  if (!state.activeRaidEnemies) state.activeRaidEnemies = [];
  if (state.activeRaidEnemies.length > 0) return;

  const diff = getDifficultySpec();
  state.raidWaveNum = (state.raidWaveNum || 0) + 1;
  const wave = state.raidWaveNum;
  const count = Math.max(3, Math.round((3 + Math.min(5, wave)) * diff.raidSizeMult));

  // Точки входа на подступах к базе (вокруг 210, 150 — проходят прямо через оборонительные слоты!)
  const gates = [
    { tx: 210, ty: 134 },
    { tx: 210, ty: 163 },
    { tx: 190, ty: 150 },
    { tx: 230, ty: 150 }
  ];
  const gate = gates[(wave - 1) % gates.length];

  for (let i = 0; i < count; i++) {
    const isBoss = (i === count - 1) && (wave % 2 === 0 || state.difficulty === 'hardcore');
    const isBeast = !isBoss && (i % 3 === 0);
    const spr = isBoss ? 'marauder_boss' : (isBeast ? (wave >= 3 ? 'polar_bear' : 'wild_boar') : 'marauder_raider');
    const hpBase = isBoss ? (135 + wave * 25) : (isBeast ? (42 + wave * 8) : (56 + wave * 10));
    const dmgBase = (isBoss ? 1.15 : (isBeast ? 0.55 : 0.68)) * diff.enemyDmgMult;

    state.activeRaidEnemies.push({
      uid: `raid_${wave}_${i}_${Date.now()}`,
      isRaidEnemy: true,
      isBoss,
      isBeast,
      sprite: spr,
      name: isBoss ? t('raid.boss_name') : (isBeast ? t('raid.beast_name') : t('raid.marauder_name')),
      x: (gate.tx + (i % 3 - 1) * 1.4) * TILE_W,
      y: (gate.ty + (Math.floor(i / 3)) * 1.2) * TILE_H,
      vx: 0, vy: 0, facingLeft: false,
      hp: Math.round(hpBase), maxHp: Math.round(hpBase),
      dmg: Number(dmgBase.toFixed(2)),
      speed: isBeast ? 2.15 : (isBoss ? 1.75 : 1.95),
      hurtAnimTimer: 0, attackCd: 0, navPath: null, navPathTimer: 0
    });
  }

  state.nextRaidAt = Date.now() + getNextRaidDelayMs();
  SoundEngine.playAlert();
  addFloatingText(player.x, player.y - 58, t('raid.started_toast', { wave, count }), '#ef4444');
  updateBaseHudStrip();
}

function damageRaidEnemy(idx, dmg, killerGuard = null, isCrit = false) {
  const arr = state.activeRaidEnemies || [];
  const re = arr[idx];
  if (!re) return;
  re.hp -= dmg;
  re.hurtAnimTimer = 12;
  if (re.isBoss && !killerGuard) {
    const bMsg = t('v18.boss_hit_msg', { dmg: Math.round(dmg) });
    addFloatingText(re.x, re.y - 44, bMsg, '#fde047');
    if (typeof showGameToast === 'function') showGameToast(bMsg, 'gold', '💥');
  } else {
    addFloatingText(re.x, re.y - 30, isCrit ? `💥 -${Math.round(dmg)}!` : `-${Math.round(dmg)}`, isCrit ? '#fde047' : '#f87171');
  }
  if (re.hp <= 0) {
    arr.splice(idx, 1);
    const diff = getDifficultySpec();
    const goldDrop = Math.round((re.isBoss ? 55 : 16) * diff.rewardMult);
    state.gold += goldDrop;
    state.xp += Math.round((re.isBoss ? 65 : 18) * diff.rewardMult);
    syncPlayerLevel();
    if (killerGuard) killerGuard.battlesWon = (killerGuard.battlesWon || 0) + 1;
    if (arr.length === 0) {
      // Волна отбита! Награда с учётом сложности
      const wGold = Math.round((55 + state.raidWaveNum * 15) * diff.rewardMult);
      const wSteel = Math.round((6 + state.raidWaveNum * 2) * diff.rewardMult);
      const wParts = Math.round((4 + state.raidWaveNum) * diff.rewardMult);
      state.gold += wGold;
      addCappedResource('steel', wSteel);
      addCappedResource('parts', wParts);
      if (state.difficulty === 'hardcore' || state.raidWaveNum % 2 === 0) state.blueprints = (state.blueprints || 0) + 1;
      state.nextRaidAt = Date.now() + getNextRaidDelayMs();
      SoundEngine.playCraft();
      addFloatingText(player.x, player.y - 56, t('raid.victory_toast', { wave: state.raidWaveNum, gold: wGold, steel: wSteel }), '#4ade80');
      saveGameProgress(false);
    }
    updateHUD();
  }
}

function getBuildingMaxHp(b) {
  const lv = Math.max(1, b?.level || 1);
  // В ~3.5x прочнее постройки + реже/слабее удары мародёров => в 8-10x медленнее разрушение при набеге!
  if (b?.type === 'central_furnace') return 1600 + lv * 350;
  if (b?.type === 'warehouse' || b?.type === 'barracks' || b?.type === 'hangar') return 950 + lv * 220;
  return 650 + lv * 140;
}

function getBuildingRepairCost(b) {
  const lv = Math.max(1, b?.level || 1);
  // Символическая цена починки — в 4–5 раз дешевле прежней!
  return {
    wood: 2 + lv,
    stone: 2 + lv,
    steel: lv >= 3 ? Math.max(1, Math.floor(lv / 2)) : 0
  };
}

function damageBaseBuilding(b, dmg) {
  if (!b || b.isDamaged) return;
  const maxHp = b.maxHp || getBuildingMaxHp(b);
  b.maxHp = maxHp;
  if (typeof b.hp !== 'number') b.hp = maxHp;
  b.hp = Math.max(0, b.hp - dmg);
  const bx = (b.tx + b.w / 2) * TILE_W;
  const by = (b.ty + b.h / 2) * TILE_H;
  if (Math.random() < 0.35) spawnCombatEffect('spark', bx, by);
  if (b.hp <= 0) {
    b.isDamaged = true;
    SoundEngine.playAlert();
    addFloatingText(bx, by - 46, t('msg.building_damaged', { name: getBuildingName(b) }), '#ef4444');
    updateHUD();
    saveGameProgress(false);
  }
}

function repairBuilding(uid) {
  const b = scenes.world.buildings.find(x => x.uid === uid);
  if (!b) return;
  const maxHp = b.maxHp || getBuildingMaxHp(b);
  const needsRepair = Boolean(b.isDamaged || (typeof b.hp === 'number' && b.hp < maxHp));
  if (!needsRepair) return;
  const cost = getBuildingRepairCost(b);
  const missRep = typeof getFirstMissingResourceSmart === 'function' ? getFirstMissingResourceSmart(cost) : null;
  if (missRep) {
    addFloatingText(player.x, player.y - 44, t('msg.missing_res', { name: getResName(missRep) }), '#f87171');
    return;
  }
  if (typeof consumeResourcesSmart === 'function') consumeResourcesSmart(cost);
  else {
    for (const [k, v] of Object.entries(cost)) {
      if (v > 0) state[k] = Math.max(0, (state[k] || 0) - v);
    }
  }
  b.isDamaged = false;
  b.maxHp = getBuildingMaxHp(b);
  b.hp = b.maxHp;
  SoundEngine.playBuild();
  addFloatingText(player.x, player.y - 46, t('msg.building_repaired', { name: getBuildingName(b) }), '#4ade80');
  if (typeof showGameToast === 'function') {
    showGameToast(t('toast.building_repaired', { name: getBuildingName(b) }), 'success', '🔧');
  }
  updateHUD();
  if (state.activePanel === 'base') renderBasePanel();
  saveGameProgress(false);
}

// Активное разрушение построек, вытаптывание ферм и грабёж складов рейдерами/племенами!
function raiderAttackOrLootBase(u, dt) {
  if (!u.baseAtkCd) u.baseAtkCd = 0;
  if (u.baseAtkCd > 0) u.baseAtkCd -= dt;

  // 1) Вытаптывание созревшего урожая, если рейдер рядом с грядкой
  if (Array.isArray(state.crops) && state.crops.length > 0) {
    const cIdx = state.crops.findIndex(c => c.stage >= 1 && Math.hypot((c.tx + 0.5) * TILE_W - u.x, (c.ty + 0.5) * TILE_H - u.y) < 42);
    if (cIdx !== -1 && u.baseAtkCd <= 0) {
      const c = state.crops.splice(cIdx, 1)[0];
      u.baseAtkCd = 45;
      addFloatingText((c.tx + 0.5) * TILE_W, (c.ty + 0.5) * TILE_H - 22, '🌾 💥', '#f97316');
      SoundEngine.playHitWood();
    }
  }

  // 2) Поиск ближайшей целой постройки базы (склад, ферма, мастерская, палатки, печь)
  const candidates = (scenes.world.buildings || []).filter(b => {
    const cat = BUILDINGS_CATALOG[b.type];
    if (!cat || b.isDamaged || b.isConstructing) return false;
    if (cat.isBridge || cat.isFloor || cat.isRail || cat.walkableTrap) return false;
    return Boolean(cat.survivalBase || b.type === 'warehouse' || b.type === 'loot_storage' || b.type === 'house' || b.type === 'farmers_hut');
  });
  if (candidates.length === 0) return null;

  let bestB = null, bestD = Infinity;
  candidates.forEach(b => {
    const bx = (b.tx + b.w / 2) * TILE_W;
    const by = (b.ty + b.h / 2) * TILE_H;
    const d = Math.hypot(bx - u.x, by - u.y);
    if (d < bestD) { bestD = d; bestB = { b, x: bx, y: by }; }
  });
  if (!bestB) return null;

  const hitReach = Math.max(bestB.b.w, bestB.b.h) * TILE_W * 0.62 + 28;
  if (bestD <= hitReach && u.baseAtkCd <= 0) {
    // Разрушение в ~8-10x медленнее: пауза 92 тика + умеренный урон, чтобы игрок спокойно успел отбить базу!
    u.baseAtkCd = 92;
    const bDmg = Math.max(2, Math.round((u.dmg || 0.7) * 4));
    damageBaseBuilding(bestB.b, bDmg);
    addFloatingText(bestB.x, bestB.y - 34, `💥 -${bDmg}`, '#f97316');
    SoundEngine.playHitWood();

    // Грабёж ресурсов со склада / хранилища при ударе
    if (bestB.b.type === 'warehouse' || bestB.b.type === 'loot_storage' || bestB.b.type === 'base_shop' || bestB.b.type === 'central_furnace') {
      const lootPool = ['gold', 'wood', 'coal', 'provisions', 'wheat'];
      const stolenKey = lootPool.find(k => (state[k] || 0) >= 4);
      if (stolenKey) {
        const amt = Math.min(state[stolenKey], 2 + Math.floor(Math.random() * 4));
        state[stolenKey] = Math.max(0, state[stolenKey] - amt);
        addFloatingText(bestB.x, bestB.y - 52, t('msg.raiders_looted', { v: amt, name: getResName(stolenKey) }), '#ef4444');
        updateHUD();
      }
    }
  }
  return { x: bestB.x, y: bestB.y };
}

function updateValleyRaidEnemiesAI(dt) {
  const arr = state.activeRaidEnemies || [];
  if (arr.length === 0) return;
  const now = Date.now();
  const baseGoal = getSafeBaseSpawnPoint(0);

  for (let i = arr.length - 1; i >= 0; i--) {
    const re = arr[i];
    if (re.hurtAnimTimer > 0) re.hurtAnimTimer -= dt;
    if (re.attackCd > 0) re.attackCd -= dt;

    let target = null, targetIsPlayer = false, bestD = 320;
    state.cityGuards.forEach(g => {
      if ((g.recoveringUntil || 0) > now) return;
      const d = Math.hypot(g.x - re.x, g.y - re.y);
      if (d < bestD) { bestD = d; target = g; }
    });
    const dp = Math.hypot(player.x - re.x, player.y - re.y);
    if (!target && dp < 260) { target = player; targetIsPlayer = true; }

    let gx = target ? target.x : baseGoal.x;
    let gy = target ? target.y : baseGoal.y;
    if (!target) {
      const bGoal = raiderAttackOrLootBase(re, dt);
      if (bGoal) { gx = bGoal.x; gy = bGoal.y; }
    }
    moveUnitTowardsGoal(re, gx, gy, re.speed, dt, 12);
    // Separation steering для рейдеров (dist < 34px), чтобы шли строем, а не сливались в 1 точку!
    for (let j = i - 1; j >= 0; j--) {
      const o = arr[j];
      const dxS = re.x - o.x, dyS = re.y - o.y;
      const dS = Math.hypot(dxS, dyS);
      if (dS > 0.5 && dS < 34) {
        const push = (34 - dS) * 0.15;
        const nx = (dxS / dS) * push, ny = (dyS / dS) * push;
        moveEntitySmart(re, nx, ny, 10);
        moveEntitySmart(o, -nx, -ny, 10);
      }
    }

    if (target && Math.hypot(target.x - re.x, target.y - re.y) < 38 && re.attackCd <= 0) {
      re.attackCd = 34;
      if (targetIsPlayer) {
        damagePlayer(re.dmg * 8, false);
      } else {
        const dmgTaken = Math.max(1, Math.round(re.dmg * 11 * (1 - (target.armor || 0))));
        target.hp -= dmgTaken;
        target.hurtAnimTimer = 14;
        addFloatingText(target.x, target.y - 30, `-${dmgTaken}`, '#f87171');
        if (target.hp <= 0) sendGuardToHospital(target);
      }
    }
  }
}

// Экспедиция / Разведка по Долине
function renderExpeditionPanel() {
  const box = document.getElementById('expeditionContentBox');
  if (!box) return;
  const now = Date.now();
  const squad = state.cityGuards.filter(g => g.selectedForRaid && (g.recoveringUntil || 0) <= now);
  const power = getSquadCombatPower();
  const active = state.activeExpedition;

  let activeHtml = '';
  if (active) {
    const remSec = Math.max(0, Math.ceil((active.finishAt - now) / 1000));
    const ready = active.ready || remSec === 0;
    const pct = ready ? 100 : Math.min(99, Math.max(5, Math.round((1 - (active.finishAt - now) / Math.max(1000, active.finishAt - active.startAt)) * 100)));
    activeHtml = `
      <div class="base-timer-box" style="margin-bottom:10px;">
        <div style="font-size:12px; font-weight:900; color:#fde047;">
          🧭 ${t(`exp.${active.missionId}.name`)} — ${ready ? t('exp.status_ready') : formatDuration(remSec)}
        </div>
        <div class="base-progress-track"><div class="base-progress-fill" style="width:${pct}%"></div></div>
        <div class="dlg-btns">
          ${ready
            ? `<button class="dlg-btn green" onclick="claimExpeditionReward()">${t('exp.claim_btn')}</button>`
            : `<button class="dlg-btn gold" onclick="speedupExpedition()">${t('panel.base.speedup_token', { cnt: state.speedups || 0 })}</button>`}
        </div>
      </div>
    `;
  }

  box.innerHTML = `
    <div class="tribes-hint">
      ${t('exp.summary', { squad: squad.length, power, bp: state.blueprints || 0 })}
    </div>
    ${activeHtml}
    ${EXPEDITION_MISSIONS.map(m => {
      const chance = Math.min(98, Math.max(25, Math.round((power / Math.max(1, m.minPower)) * 75)));
      const rewHtml = Object.entries(m.reward).map(([k, v]) =>
        `<span class="cost-chip">${texIcon(k, 16)} ${getResName(k)}: <b>+${Math.round(v * (getDifficultySpec().rewardMult || 1))}</b></span>`
      ).join('');
      return `
        <div class="expedition-card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
            <span class="ic-title">🧭 ${t(`exp.${m.id}.name`)}</span>
            <span class="cost-chip">⏱️ ${formatDuration(m.durationSec)} · 🎯 ${chance}%</span>
          </div>
          <div class="ic-meta">${t(`exp.${m.id}.desc`)}</div>
          <div class="ic-costs" style="margin-bottom:8px;">${rewHtml}</div>
          <button class="dlg-btn green" ${active || squad.length === 0 ? 'disabled style="opacity:0.5;cursor:not-allowed;"' : ''} onclick="startExpedition('${m.id}')">
            ${t('exp.launch_btn')}
          </button>
        </div>
      `;
    }).join('')}
  `;
}

function startExpedition(missionId) {
  if (state.activeExpedition) return;
  const m = EXPEDITION_MISSIONS.find(x => x.id === missionId);
  const now = Date.now();
  const squad = state.cityGuards.filter(g => g.selectedForRaid && (g.recoveringUntil || 0) <= now);
  if (!m || squad.length === 0) {
    addFloatingText(player.x, player.y - 44, t('msg.raid_none'), '#f87171');
    return;
  }
  state.activeExpedition = {
    missionId: m.id,
    startAt: now,
    finishAt: now + m.durationSec * 1000,
    squadPower: getSquadCombatPower(),
    squadUids: squad.map(g => g.uid),
    ready: false
  };
  SoundEngine.playBuild();
  addFloatingText(player.x, player.y - 48, t('exp.started_toast', { name: t(`exp.${m.id}.name`), time: formatDuration(m.durationSec) }), '#38bdf8');
  renderExpeditionPanel();
  saveGameProgress(false);
}

function speedupExpedition() {
  if (!state.activeExpedition || state.activeExpedition.ready) return;
  if ((state.speedups || 0) <= 0) {
    addFloatingText(player.x, player.y - 42, t('msg.missing_res', { name: getResName('speedups') }), '#f87171');
    return;
  }
  state.speedups--;
  state.activeExpedition.finishAt = Date.now() - 10;
  state.activeExpedition.ready = true;
  SoundEngine.playCraft();
  renderExpeditionPanel();
  updateHUD();
}

function claimExpeditionReward() {
  const act = state.activeExpedition;
  if (!act) return;
  const m = EXPEDITION_MISSIONS.find(x => x.id === act.missionId);
  const diff = getDifficultySpec();
  if (m) {
    const mult = diff.rewardMult || 1.0;
    Object.entries(m.reward).forEach(([k, v]) => {
      addCappedResource(k, Math.max(1, Math.round(v * mult)));
    });
    state.xp += Math.round(50 * mult);
    syncPlayerLevel();
    // Небольшой боевой износ участников разведки (можно вылечить на экране Армии)
    (act.squadUids || []).forEach(uid => {
      const g = state.cityGuards.find(x => x.uid === uid);
      if (g) {
        const wear = Math.round(g.maxHp * (0.12 * (diff.enemyDmgMult || 1)));
        g.hp = Math.max(10, g.hp - wear);
      }
    });
  }
  state.activeExpedition = null;
  SoundEngine.playCraft();
  addFloatingText(player.x, player.y - 52, t('exp.claimed_toast'), '#4ade80');
  updateHUD();
  renderExpeditionPanel();
  saveGameProgress(false);
}

// Авто-защита от застревания героя или воинов внутри Печи (в т.ч. из старых сохранений)
function unstuckEntitiesFromBuildings() {
  const isInsideFurnace = (x, y) => {
    const f = getFurnaceBuilding();
    if (!f) return false;
    const x1 = f.tx * TILE_W - 6, y1 = f.ty * TILE_H - 6;
    const x2 = (f.tx + f.w) * TILE_W + 6, y2 = (f.ty + f.h) * TILE_H + 6;
    return x >= x1 && x <= x2 && y >= y1 && y <= y2;
  };
  if (state.scene === 'world' && isInsideFurnace(player.x, player.y)) {
    const sp = getSafeBaseSpawnPoint(0);
    player.x = sp.x; player.y = sp.y;
  }
  (state.cityGuards || []).forEach((g, idx) => {
    if (isInsideFurnace(g.x, g.y) || isInsideFurnace(g.homeX, g.homeY)) {
      const sp = getSafeBaseSpawnPoint(idx + 1);
      g.x = sp.x; g.y = sp.y; g.homeX = sp.x; g.homeY = sp.y;
    }
    if (!g.unitClass) g.unitClass = 'infantry';
    const spec = UNIT_CLASSES[g.unitClass] || UNIT_CLASSES.infantry;
    if (!g.atkSprite) g.atkSprite = spec.atkSprite;
    if (!g.hurtSprite) g.hurtSprite = spec.hurtSprite;
  });
}

// =========================================================================
// ЗАПУСК ИГРЫ
// =========================================================================
initAllScenes();
const hasSaved = loadGameProgress(false);
['world', 'mine1', 'mine2', 'mine3', 'interior'].forEach(k => {
  if (!state.placedTorches[k]) state.placedTorches[k] = [];
});
if (!state.relics) state.relics = { relic_ice: false, relic_jungle: false, relic_desert: false, relic_mine: false };
if (!state.ownedArmors) state.ownedArmors = { iron: false, obsidian: false, mithril: false };
if (!state.ownedMounts) state.ownedMounts = { horse_fast: false, horse_war: false, camel: false, snow_elk_mount: false, fire_stallion_mount: false, white_wolf_mount: false };
if (!state.activeBuffs) state.activeBuffs = { speedUntil: 0, travelerSpeedUntil: 0, shieldUntil: 0, stoneSkinUntil: 0, frostShieldUntil: 0, miningUntil: 0 };
if (!state.upgrades) state.upgrades = { reinforced_backpack: false, horse_saddle: false, composite_bow: false };
if (!state.statusEffects) state.statusEffects = { poisonUntil: 0, burnUntil: 0 };
if (!state.skills) state.skills = { w_crit: 0, w_hp: 0, w_bow: 0, g_double: 0, g_hunger: 0, g_crops: 0, r_contracts: 0, r_diplomacy: 0, r_hospital: 0 };
if (!state.hotbarConfig || state.hotbarConfig.length !== 7) state.hotbarConfig = [...DEFAULT_HOTBAR_7];
if (!state.keybinds) state.keybinds = { ...DEFAULT_KEYBINDS };
if (!state.unitLevels) state.unitLevels = { infantry: 1, archer: 1, armored_car: 1 };
if (!state.difficulty || !DIFFICULTY_SPECS[state.difficulty]) state.difficulty = 'normal';
if (!Array.isArray(state.activeRaidEnemies)) state.activeRaidEnemies = [];
if (!state.nextRaidAt) state.nextRaidAt = Date.now() + getNextRaidDelayMs();

unstuckEntitiesFromBuildings();
completeFinishedConstructions();
syncPlayerLevel();
syncPurchasedGuards();
updateStarsUIState();
updateDifficultyButtonsUI();
updateGraphicsButtonsUI();
setFenceDir(state.fenceDir || 'v');
snapCameraToScene();
refreshAllLocalizedUI();
syncHudLayoutVars();

if (typeof LivingWorld !== 'undefined') LivingWorld.init();
if (typeof AdminNews !== 'undefined') AdminNews.init();
if (typeof ValleyCoinsEconomy !== 'undefined') ValleyCoinsEconomy.init();

if (hasSaved) {
  checkOfflineEarnings();
} else {
  setTimeout(() => openNameModal(), 350);
}

requestAnimationFrame(renderGame);