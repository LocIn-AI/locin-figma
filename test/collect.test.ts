import { describe, expect, it } from 'vitest';
import { collectTextNodes, nodeAtPath, type TreeNode } from '../src/shared/collect';

const text = (id: string, name: string, characters = name): TreeNode => ({ id, name, type: 'TEXT', characters });
const frame = (id: string, name: string, children: TreeNode[]): TreeNode => ({ id, name, type: 'FRAME', children });

const hero = frame('1', 'Hero', [
  text('2', 'Title', 'Welcome back'),
  frame('3', 'Frame 12', [text('4', 'Subtitle', 'Pick up where you left off'), text('5', 'Spacer', '   ')]),
  { id: '6', name: 'Icon', type: 'VECTOR' },
  frame('7', 'Actions', [{ id: '8', name: 'Button', type: 'INSTANCE', children: [text('9', 'Label', 'Continue')] }]),
]);

describe('collectTextNodes', () => {
  it('finds text layers depth first with index and name paths', () => {
    const refs = collectTextNodes([hero]);
    expect(refs.map((r) => r.node.id)).toEqual(['2', '4', '9']);
    expect(refs.map((r) => r.indexPath)).toEqual([[0], [1, 0], [3, 0, 0]]);
    expect(refs[2].namePath).toEqual(['Hero', 'Actions', 'Button', 'Label']);
    expect(refs.every((r) => r.root === hero)).toBe(true);
  });

  it('skips text layers that are empty or only whitespace', () => {
    expect(collectTextNodes([hero]).some((r) => r.node.id === '5')).toBe(false);
  });

  it('accepts a selected text layer as its own root', () => {
    const t = text('10', 'Lonely');
    const refs = collectTextNodes([t]);
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({ indexPath: [], namePath: ['Lonely'] });
  });

  it('does not collect a node twice when a selected node is inside another selected node', () => {
    const inner = hero.children![1];
    const refs = collectTextNodes([inner, hero, hero]);
    expect(refs.map((r) => r.node.id)).toEqual(['2', '4', '9']);
  });

  it('handles several roots', () => {
    const other = frame('20', 'Footer', [text('21', 'Copyright', '© 2026')]);
    expect(collectTextNodes([hero, other]).map((r) => r.root.id)).toEqual(['1', '1', '1', '20']);
  });
});

describe('nodeAtPath', () => {
  it('finds the same node in a structural copy', () => {
    const copy = structuredClone(hero);
    for (const ref of collectTextNodes([hero])) {
      expect(nodeAtPath(copy, ref.indexPath)?.name).toBe(ref.node.name);
    }
  });

  it('returns null when the tree changed shape', () => {
    expect(nodeAtPath(hero, [1, 5])).toBeNull();
    expect(nodeAtPath(hero, [])).toBe(hero);
  });
});
