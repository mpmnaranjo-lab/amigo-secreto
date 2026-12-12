// Genera avatares SVG ficticios para la demostración (sin fotos reales de personas).
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = resolve(root, 'public/demo/avatars');
mkdirSync(dir, { recursive: true });

const palettes = [
  ['#7b1e2b', '#e9c46a'], ['#a4343f', '#f4e1c1'], ['#5c2a35', '#d4a656'],
  ['#8e3b46', '#fff4e0'], ['#4a1d26', '#c9a227'], ['#b5544c', '#fbeee0'],
];

palettes.forEach(([bg, accent], i) => {
  const n = String(i + 1).padStart(2, '0');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" role="img" aria-label="Avatar de demostración ${n}">
  <rect width="200" height="200" fill="${bg}"/>
  <circle cx="100" cy="82" r="38" fill="${accent}"/>
  <path d="M30 200c0-50 31-84 70-84s70 34 70 84z" fill="${accent}" opacity=".92"/>
  <text x="100" y="186" text-anchor="middle" font-family="Georgia, serif" font-size="14" fill="${bg}">DEMO ${n}</text>
</svg>
`;
  writeFileSync(resolve(dir, `avatar-${n}.svg`), svg);
});
console.log('Avatares de demostración generados en public/demo/avatars.');
