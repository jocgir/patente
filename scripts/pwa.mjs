// What makes Patente installable (« Add to Home Screen »), read by scripts/build.mjs and by the icon script:
//   node node_modules/descaps-common/scripts/pwa-icons.mjs scripts/pwa.mjs public/icons
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPwa, LANGS } from 'descaps-common/pwa/build';

export const icon = {
  background: '#92d0f0',
  glyph:
    '<path d="M8 32L26 15l18 17v19H8z" fill="#15324a"/><path d="M44 40h5" stroke="#15324a" stroke-width="4"/><path d="M49 40c2-9 9-9 9-4s-5 4-9 4c4 0 9-1 9 4s-7 5-9-4z" fill="#ffc94d" stroke="#15324a" stroke-width="2"/><path d="M18 38l6 6 10-12" fill="none" stroke="#ffc94d" stroke-width="5"/>',
};
/** The name and description in every language of the family: English for those without a catalog yet. */
function texts() {
  const read = l => {
    const file = new URL(`../locales/ui/${l}.json`, import.meta.url);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  };
  const en = read('en');
  return Object.fromEntries(
    LANGS.map(l => {
      const c = read(l) ?? en;
      return [l, { name: c['layout.appName'], description: c['layout.description'] }];
    }),
  );
}
export const app = { id: 'patente', themeColor: '#92d0f0', backgroundColor: '#ffffff', texts: texts() };

/** buildPwa's files in dist/; its service worker knows nothing of notifications: src/sw-push.js is added to it. */
export function buildInstallable(dist) {
  const dir = dist instanceof URL ? fileURLToPath(dist) : dist,
    built = buildPwa(dir, app);
  appendFileSync(join(dir, 'sw.js'), '\n' + readFileSync(new URL('../src/sw-push.js', import.meta.url), 'utf8'));
  return built;
}
