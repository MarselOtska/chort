// Usage: node tools/build-icon-index.mjs /path/to/chort-svg
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = process.argv[2];
if (!root) throw Error('Pass the chort-svg corpus directory');
const lock = JSON.parse(readFileSync(join(root, 'packs.lock.json'), 'utf8'));
// Order is the pack preference within each style.
const packs = ['lucide', 'radix-icons', 'heroicons', 'carbon', 'tabler', 'feather', 'iconoir', 'ph', 'mynaui', 'bi', 'ri', 'octicon', 'ic'];
const synonyms = {
  billing: ['invoice', 'receipt', 'credit-card', 'wallet'],
  ai: ['sparkles', 'sparkle', 'wand', 'cpu', 'bot', 'robot', 'chip'],
  auth: ['lock', 'key', 'shield'],
  analytics: ['chart', 'graph', 'trending'],
  settings: ['gear', 'cog', 'sliders', 'equalizer', 'adjustments'],
  search: ['magnifying-glass', 'magnify'],
  mail: ['envelope', 'inbox'],
  account: ['user', 'person', 'profile'],
};
// Radix models fine strokes as filled paths. Keep inspected line glyphs only.
const radixLines = new Set('gear home lock-closed magic-wand bar-chart arrow-right magnifying-glass file-text slider dashboard person envelope-closed'.split(' '));

// Accept complete static geometry only. Unsupported markup, references and paint servers drop the whole icon.
const tag = /<\/?(?:path|g|circle|rect|ellipse|line|polygon|polyline)(?: (?:d|points|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|width|height|fill|fill-rule|clip-rule|opacity|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-miterlimit|stroke-dasharray)="[a-zA-Z0-9., +%-]+")*\s*\/?>/g;
function classify(pack, name, body, width, height) {
  if (!body.includes('currentColor') || body.replace(tag, '').trim()) return;
  const filled = body.includes('fill="currentColor"') && !body.includes('stroke="');
  const layered = /opacity="(?:0?\.\d+)"/.test(body);
  if (layered) {
    if (pack === 'ph' && name.endsWith('-duotone') && filled && (body.match(/<path /g) ?? []).length >= 2) return 'duotone';
    return;
  }
  if (pack === 'ph' && filled) {
    if (name.endsWith('-fill')) return 'solid';
    if (/-(thin|light)$/.test(name)) return 'thin';
    if (!/-(bold|duotone)$/.test(name)) return 'outline';
  }
  if (pack === 'radix-icons' && filled && width === 15 && height === 15 && radixLines.has(name)) return 'thin';
  if (filled && (
    (pack === 'heroicons' && name.endsWith('-solid')) ||
    (['bi', 'ri'].includes(pack) && name.endsWith('-fill')) ||
    (pack === 'octicon' && /-fill(?:-\d+)?$/.test(name))
  )) return 'solid';
  if (filled && pack === 'ic' && name.startsWith('sharp-')) return 'sharp';
  // Carbon also contains rounded artwork. Keep square corners and straight path segments.
  if (filled && pack === 'carbon' && !/ r[xy]=/.test(body) &&
      [...body.matchAll(/ d="([^"]+)"/g)].every(([, d]) => !/[acqst]/i.test(d))) return 'sharp';
  if (width !== 24 || height !== 24 || !body.includes('stroke="currentColor"') ||
      !body.includes('stroke-linecap="round"') || !body.includes('fill="none"')) return;
  if (pack === 'mynaui' && body.includes('stroke-width="1.5"') && !name.endsWith('-solid')) return 'thin';
  if (['lucide', 'tabler', 'feather', 'iconoir', 'heroicons'].includes(pack) && /stroke-width="(?:1\.5|2)"/.test(body)) return 'outline';
}

const index = [];
const counts = {};
for (const pack of packs) {
  const { version, integrity } = lock[pack];
  const archive = join(root, '.cache', 'packs', pack + '-' + version + '.tgz');
  if ('sha512-' + createHash('sha512').update(readFileSync(archive)).digest('base64') !== integrity) throw Error('Integrity mismatch: ' + pack);
  const json = file => JSON.parse(execFileSync('tar', ['-xOf', archive, 'package/' + file], { maxBuffer: 32 * 1024 * 1024 }));
  const data = json('icons.json');
  const { license: { spdx: license } } = json('info.json');
  if (data.prefix !== pack || !['ISC', 'MIT', 'Apache-2.0'].includes(license)) throw Error('Unexpected pack or license: ' + pack);
  const notice = readFileSync(join(root, 'data', 'dataset_chort_svg', 'licenses', pack, 'LICENSE'), 'utf8');
  const featherNames = new Set(pack === 'lucide' ? notice.split('derived from the Feather project:\n\n')[1].split('\n')[0].split(', ') : []);
  const aliases = new Map();
  for (const [name, alias] of Object.entries(data.aliases ?? {})) {
    if (Object.keys(alias).some(key => key !== 'parent' && key !== 'hidden')) continue;
    if (!aliases.has(alias.parent)) aliases.set(alias.parent, []);
    aliases.get(alias.parent).push(name);
  }
  const icons = [];
  for (const name of Object.keys(data.icons).sort()) {
    const raw = data.icons[name];
    if (Object.keys(raw).some(key => !['body', 'width', 'height'].includes(key))) continue;
    const width = raw.width ?? data.width ?? 16, height = raw.height ?? data.height ?? 16;
    const style = classify(pack, name, raw.body, width, height);
    if (!style) continue;
    const aka = (aliases.get(name) ?? []).filter(alias => classify(pack, alias, raw.body, width, height) === style);
    const words = '-' + [name, ...aka].join('- -') + '-';
    const tags = Object.keys(synonyms).filter(key => synonyms[key].some(word => words.includes('-' + word + '-')));
    const feather = [name, ...aka].some(n => featherNames.has(n));
    icons.push({ name, style, width, height, body: raw.body, ...(tags.length && { tags }), ...(aka.length && { aliases: aka }), ...(feather && { license: 'MIT' }) });
    counts[style] = (counts[style] ?? 0) + 1;
  }
  if (!icons.length) throw Error('Empty pack: ' + pack);
  index.push({ pack, version, license, notice, icons });
}
const bytes = gzipSync(JSON.stringify(index), { level: 9 });
if (bytes.length > 5 * 1024 * 1024) throw Error('Icon index exceeds 5 MiB');
const dir = new URL('../src/core/data/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('icons-index.json.gz', dir), bytes);
console.log({ counts, bytes: bytes.length });
