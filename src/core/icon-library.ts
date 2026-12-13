import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

export const iconStyles = ['outline', 'thin', 'solid', 'duotone', 'sharp'] as const;
export type IconStyle = typeof iconStyles[number];
// Prefer the most complete designer pack for each style so consecutive queries stay on one pack.
const defaultPackByStyle: Record<IconStyle, string> = {
  outline: 'lucide',
  thin: 'ph',
  solid: 'heroicons',
  duotone: 'ph',
  sharp: 'ic',
};
type License = 'MIT' | 'Apache-2.0' | 'ISC';
type Artwork = { name: string; style: IconStyle; width: number; height: number; body: string; tags?: string[]; aliases?: string[]; license?: License };
type Pack = { pack: string; license: License; icons: Artwork[] };
type LocalIcon = Artwork & { id: string; pack: string; license: License; priority: number };

function loadLibrary() {
  const bytes = readFileSync(new URL('./data/icons-index.json.gz', import.meta.url));
  const packs: Pack[] = JSON.parse(gunzipSync(bytes).toString('utf8'));
  const byId = new Map<string, LocalIcon>();
  const byWord = new Map<string, Set<LocalIcon>>();
  const prefixes = new Set(packs.map(pack => pack.pack));
  for (const [priority, { pack, license, icons }] of packs.entries()) {
    for (const artwork of icons) {
      const id = pack + ':' + artwork.name;
      const icon = { ...artwork, id, pack, priority, license: artwork.license ?? license };
      byId.set(id, icon);
      for (const alias of artwork.aliases ?? []) byId.set(pack + ':' + alias, icon);
      for (const word of new Set([artwork.name, ...(artwork.aliases ?? []), ...(artwork.tags ?? [])].join('-').split('-'))) {
        if (!byWord.has(word)) byWord.set(word, new Set());
        byWord.get(word)!.add(icon);
      }
    }
  }

  function search(query: string, style: IconStyle | undefined, prefix: string | undefined, limit: number) {
    const words = query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    const lists = words.map(word => byWord.get(word)).sort((a, b) => (a?.size ?? 0) - (b?.size ?? 0));
    const availableStyles = { outline: 0, thin: 0, solid: 0, duotone: 0, sharp: 0 };
    const availablePacks: Record<string, number> = {};
    const styleHits: LocalIcon[] = [];
    if (lists.length && lists.every(list => list !== undefined)) {
      const [first, ...others] = lists;
      for (const icon of first) {
        if ((prefix && icon.pack !== prefix) || !others.every(list => list.has(icon))) continue;
        availableStyles[icon.style]++;
        if (!style || icon.style === style) {
          styleHits.push(icon);
          availablePacks[icon.pack] = (availablePacks[icon.pack] ?? 0) + 1;
        }
      }
    }
    const exact = words.join('-');
    styleHits.sort((a, b) => a.priority - b.priority || Number(b.name === exact) - Number(a.name === exact) ||
      a.name.length - b.name.length || (a.name < b.name ? -1 : Number(a.name > b.name)));
    // Lock to one pack per response so an agent never mixes e.g. Lucide and Feather on one artboard.
    const preferred = style ? defaultPackByStyle[style] : undefined;
    const appliedPack = prefix ?? (preferred && availablePacks[preferred] ? preferred : styleHits[0]?.pack ?? null);
    const hits = appliedPack ? styleHits.filter(icon => icon.pack === appliedPack) : styleHits;
    return { hits: hits.slice(0, limit), total: hits.length, appliedStyle: style ?? null, appliedPack, availableStyles, availablePacks };
  }
  return { byId, prefixes, search };
}

let library: ReturnType<typeof loadLibrary> | undefined;
export function localIconLibrary() {
  return library ??= loadLibrary();
}
