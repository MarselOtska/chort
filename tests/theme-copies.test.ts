import { describe, expect, it } from 'vitest';
import type { Actor, Doc, Node } from '../src/shared/types.ts';
import type { Operation } from '../src/shared/ops.ts';
import { emptyDoc } from '../src/core/doc/migrate.ts';
import { createStore } from '../src/core/doc/store.ts';
import { validate } from '../src/core/doc/validate.ts';

// A frame theme is part of what a copy shows: duplicates and component instances must carry it.
const human: Actor = { kind: 'human', id: 'local', name: 'You' };

async function setup() {
  const store = createStore({ file: 't.chort', doc: emptyDoc() });
  const commit = (op: Operation) => store.commit(human, 't', op);
  await commit({ name: 'addPage', args: { name: 'Page' } });
  const page = Object.keys(store.snapshot().pages)[0];
  await commit({ name: 'setTokens', args: { set: { '--bg': '#ffffff' }, themes: { dark: { '--bg': '#000000' } } } });
  const made = await commit({ name: 'insertNodes', args: { parent: page, nodes: [{ type: 'frame', name: 'Card', theme: 'dark', styles: [['background', 'var(--bg)']], children: [
    { type: 'frame', name: 'Inset', theme: 'dark', styles: [['background', 'var(--bg)']] },
  ] }] } });
  const [card, inset] = made.created;
  const doc = () => store.snapshot();
  const childOf = (d: Doc, parent: string) => Object.values(d.nodes).find(n => n.parent === parent) as Node;
  return { store, commit, page, card, inset, doc, childOf };
}

describe('frame themes on copies', () => {
  it('duplicating a themed frame keeps the theme on the copy and its children', async () => {
    const t = await setup();
    const copy = (await t.commit({ name: 'duplicateNodes', args: { ids: [t.card] } })).created[0];
    expect(t.doc().nodes[copy].theme).toBe('dark');
    expect(t.childOf(t.doc(), copy).theme).toBe('dark');
    validate(t.doc());
  });

  it('instances carry the main theme and follow it when the main changes', async () => {
    const t = await setup();
    await t.commit({ name: 'createComponent', args: { id: t.card } });
    const root = (await t.commit({ name: 'insertInstance', args: { component: t.card, parent: t.page } })).created[0];
    expect(t.doc().nodes[root].theme).toBe('dark');
    expect(t.childOf(t.doc(), root).theme).toBe('dark');
    await t.commit({ name: 'setTheme', args: { ids: [t.inset], theme: null } });
    expect(t.childOf(t.doc(), root).theme).toBeUndefined();
    validate(t.doc());
  });

  it('a theme set on an instance is an override the main does not undo', async () => {
    const t = await setup();
    await t.commit({ name: 'setTokens', args: { themes: { brand: { '--bg': '#ff0055' } } } });
    await t.commit({ name: 'createComponent', args: { id: t.card } });
    const root = (await t.commit({ name: 'insertInstance', args: { component: t.card, parent: t.page } })).created[0];
    await t.commit({ name: 'setTheme', args: { ids: [root], theme: 'brand' } });
    expect(t.doc().nodes[root].over).toContain('@theme');
    await t.commit({ name: 'setTheme', args: { ids: [t.card], theme: null } });
    expect(t.doc().nodes[root].theme).toBe('brand');
    validate(t.doc());
  });
});
