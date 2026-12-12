// Genera src/environments/environment.ts a partir de variables de entorno (.env o el entorno del sistema).
// Solo se usan la URL del proyecto y la clave ANON (pública por diseño de Supabase).
// NUNCA escribas aquí la service_role key: pertenece solo a las Edge Functions.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function loadDotEnv(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

const fileEnv = loadDotEnv(resolve(root, '.env'));
const read = (key, fallback) => process.env[key] || fileEnv[key] || fallback;

const supabaseUrl = read('SUPABASE_URL', read('NG_APP_SUPABASE_URL', ''));
const supabaseAnonKey = read('SUPABASE_ANON_KEY', read('NG_APP_SUPABASE_ANON_KEY', ''));
const appName = read('APP_NAME', 'Amigo Secreto Familiar');

if (/service_role/i.test(supabaseAnonKey) || supabaseAnonKey.includes('sb_secret_')) {
  console.error('ERROR: la clave configurada parece una clave secreta (service_role). Usa la clave ANON / publishable.');
  process.exit(1);
}

const content = `// ARCHIVO GENERADO por scripts/gen-environment.mjs. No editar a mano.
export const environment = {
  appName: ${JSON.stringify(appName)},
  supabaseUrl: ${JSON.stringify(supabaseUrl)},
  supabaseAnonKey: ${JSON.stringify(supabaseAnonKey)},
  isConfigured: ${supabaseUrl.startsWith('https://') && supabaseAnonKey.length > 20 ? 'true' : 'false'},
};
`;

mkdirSync(resolve(root, 'src/environments'), { recursive: true });
writeFileSync(resolve(root, 'src/environments/environment.ts'), content);
console.log(`environment.ts generado (Supabase configurado: ${supabaseUrl ? 'sí' : 'no'}).`);
