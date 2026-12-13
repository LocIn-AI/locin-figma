/**
 * String keys for LocIn, built from Figma layer names. LocIn stores dotted keys
 * as nested groups ("home.hero.title"), so a key may not also be the group of
 * another key; buildKeys makes them unique and conflict-free.
 */

const DEFAULT_WRAPPER = /^(frame|group|auto layout|section|rectangle)( \d+)?$/i;
const MAX_SEGMENT = 48;

/** One key segment: lowercase letters and digits of any script, joined by "_". */
export function slugSegment(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, MAX_SEGMENT)
    .replace(/_+$/, '');
  return slug || 'text';
}

/**
 * namePath is [root frame, ...ancestors, text layer]. Wrappers that still have
 * Figma's default name ("Frame 12", "Group 3") add nothing to a key and are left
 * out; the root and the layer itself are always kept.
 */
export function keySegments(namePath: readonly string[]): string[] {
  const last = namePath.length - 1;
  return namePath
    .filter((name, i) => i === 0 || i === last || !DEFAULT_WRAPPER.test(name.trim()))
    .map(slugSegment);
}

export function buildKeys(namePaths: readonly (readonly string[])[]): string[] {
  const keys = namePaths.map((p) => keySegments(p).join('.'));
  // Repeat until stable: renaming one key can create a new clash.
  for (let round = 0; round < 10; round++) {
    let changed = false;
    const seen = new Map<string, number>();
    for (let i = 0; i < keys.length; i++) {
      const n = (seen.get(keys[i]) ?? 0) + 1;
      seen.set(keys[i], n);
      if (n > 1) {
        keys[i] = `${keys[i]}_${n}`;
        changed = true;
      }
    }
    const all = new Set(keys);
    for (let i = 0; i < keys.length; i++) {
      // "a.b" next to "a.b.c": "a.b" would have to be a string and a group at once.
      const asGroup = `${keys[i]}.`;
      if ([...all].some((k) => k.startsWith(asGroup))) {
        keys[i] = `${keys[i]}_text`;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return keys;
}

/**
 * LocIn file for a Figma document: "figma/<name>". LocIn drops a trailing
 * ".ext" from file names, so dots and slashes are replaced.
 */
export function figmaFileName(documentName: string): string {
  const name = documentName
    .replace(/[\x00-\x1f]/g, '')
    .replace(/[./\\]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .trim();
  return `figma/${name || 'untitled'}`;
}
