/** The part of a Figma node the collector reads, so it can run on a mocked tree in tests. */
export interface TreeNode {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly children?: readonly TreeNode[];
  /** Only on TEXT nodes. */
  readonly characters?: string;
}

export interface TextRef<T extends TreeNode = TreeNode> {
  node: T;
  root: T;
  /** Child indexes from the root to the node; the same path finds it in a clone of the root. */
  indexPath: number[];
  /** Layer names from the root to the node, both included. */
  namePath: string[];
}

function descendantIds(node: TreeNode, into: Set<string>): void {
  for (const child of node.children ?? []) {
    into.add(child.id);
    descendantIds(child, into);
  }
}

/**
 * Every TEXT node with visible characters inside the selected roots, depth first.
 * A selected node that sits inside another selected node is not a root of its own.
 */
export function collectTextNodes<T extends TreeNode>(selection: readonly T[]): TextRef<T>[] {
  const nested = new Set<string>();
  for (const node of selection) descendantIds(node, nested);
  const seen = new Set<string>();
  const roots = selection.filter((n) => {
    if (nested.has(n.id) || seen.has(n.id)) return false;
    seen.add(n.id);
    return true;
  });

  const out: TextRef<T>[] = [];
  const walk = (node: T, root: T, indexPath: number[], namePath: string[]) => {
    if (node.type === 'TEXT') {
      if ((node.characters ?? '').trim()) out.push({ node, root, indexPath, namePath });
      return;
    }
    (node.children ?? []).forEach((child, i) =>
      walk(child as T, root, [...indexPath, i], [...namePath, child.name]),
    );
  };
  for (const root of roots) walk(root, root, [], [root.name]);
  return out;
}

/** The node at indexPath under root, or null when the tree no longer has that shape. */
export function nodeAtPath<T extends TreeNode>(root: T, indexPath: readonly number[]): T | null {
  let node: TreeNode | undefined = root;
  for (const i of indexPath) {
    node = node?.children?.[i];
    if (!node) return null;
  }
  return node as T;
}
