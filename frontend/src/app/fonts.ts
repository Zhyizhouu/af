import type { SettingsRow } from '../data/db';

const loaders: Partial<Record<SettingsRow['font'], () => Promise<unknown>>> = {
  garamond: () => Promise.all([
    import('@fontsource/eb-garamond/latin-400.css'),
    import('@fontsource/eb-garamond/latin-500.css'),
  ]),
  marcellus: () => import('@fontsource/marcellus/latin-400.css'),
};

const loaded = new Set<SettingsRow['font']>();

/** Lazy so the default build never ships these faces: Vite splits each CSS
 *  import into its own chunk and the woff2 is fetched only when chosen. */
export function loadFont(font: SettingsRow['font']): void {
  const load = loaders[font];
  if (!load || loaded.has(font)) return;
  loaded.add(font);
  load().catch((err) => {
    loaded.delete(font);
    console.warn('font failed to load', font, err);
  });
}
