// Renders app/public/icon.svg into the PNG icons the manifest and iOS need.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const svg = readFileSync('app/public/icon.svg', 'utf8');
const targets: [string, number][] = [
  ['app/public/icon-192.png', 192],
  ['app/public/icon-512.png', 512],
  ['app/public/apple-touch-icon.png', 180],
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [path, size] of targets) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`);
  await page.screenshot({ path, clip: { x: 0, y: 0, width: size, height: size } });
}
await browser.close();
console.log('icons written');
