// =========================================================================
// SCRIPTS/BUILD_DIST.JS — СБОРКА КЛИЕНТА В dist/ ДЛЯ RAILWAY DEPLOY
// Копирует клиентские файлы (HTML/CSS/JS) и все ассеты в dist/ без изменения исходников
// =========================================================================

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const CLIENT_FILES = [
  'index.html', 'style.css', 'i18n.js', 'i18n_extra.js',
  'config.js', 'sound_manager.js', 'world.js', 'endgame.js', 'social_coop.js',
  'alchemy_market.js', 'living_world.js', 'admin_news.js', 'v18_features.js', 'game.js', 'online.js'
];

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirSync(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

let copiedFiles = 0;
for (const f of CLIENT_FILES) {
  const src = path.join(ROOT, f);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(DIST, f));
    copiedFiles++;
  }
}

const assetsSrc = path.join(ROOT, 'assets');
if (fs.existsSync(assetsSrc)) {
  copyDirSync(assetsSrc, path.join(DIST, 'assets'));
}
const soundsSrc = path.join(ROOT, 'sounds');
if (fs.existsSync(soundsSrc)) {
  copyDirSync(soundsSrc, path.join(DIST, 'sounds'));
}

const assetCount = fs.existsSync(path.join(DIST, 'assets')) ? fs.readdirSync(path.join(DIST, 'assets')).length : 0;
console.log(`[build_dist] Built dist/ cleanly: ${copiedFiles} client files + ${assetCount} assets.`);
