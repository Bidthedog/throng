/**
 * A body's way to open whatever it keeps folded around a node, for the chrome's find and link reveal (075
 * FR-010; the 047 FR-040 reveal, for content a body folds itself rather than through the section fold state).
 *
 * The chrome knows a node — a find match, a diagram, a link target — but not what the body draws around it, and
 * must not (FR-070: no surface names a provider). A body registers a revealer for its root element; the chrome
 * asks for the node, and the nearest registered root answers. A node under no registered root reveals nothing.
 *
 * Synchronous DOM: whatever the revealer opens is open when it returns, so the chrome's scroll can follow at once.
 */
const revealers = new WeakMap<Element, (node: Node) => boolean>();

/** Register `reveal` for everything under `root`. Returns the call that removes it. */
export function registerNodeRevealer(root: Element, reveal: (node: Node) => boolean): () => void {
  revealers.set(root, reveal);
  return () => {
    if (revealers.get(root) === reveal) revealers.delete(root);
  };
}

/** The callback the nearest root registered in `registry` for `node`, if any. */
function nearest(registry: WeakMap<Element, (node: Node) => boolean>, node: Node): ((node: Node) => boolean) | undefined {
  let el: Element | null = node instanceof Element ? node : node.parentElement;
  while (el !== null) {
    const found = registry.get(el);
    if (found !== undefined) return found;
    el = el.parentElement;
  }
  return undefined;
}

/** Open what the nearest registered body folds around `node`; whether anything was. */
export function revealNodeAt(node: Node): boolean {
  return nearest(revealers, node)?.(node) ?? false;
}

/*
 * #856 — a body that lays its content out itself (a virtualised grid, with its sticky row numbers and locked first row
 * and column) brings a node into view its own way: `scrollIntoView` knows nothing of what the grid draws over its cells,
 * so it can leave a match under a locked column, and it moves a match already in view. A scroller answers `true` when
 * it has scrolled the node into view; `false` leaves the node to the default.
 */
const scrollers = new WeakMap<Element, (node: Node) => boolean>();

/** Register `scroll` as the way everything under `root` is brought into view. Returns the call that removes it. */
export function registerNodeScroller(root: Element, scroll: (node: Node) => boolean): () => void {
  scrollers.set(root, scroll);
  return () => {
    if (scrollers.get(root) === scroll) scrollers.delete(root);
  };
}

/**
 * Bring `node` into view: through the nearest registered body's own scroller, or, under none (or one that declines it),
 * centred by `scrollIntoView`. Every route that brings a preview's node into view — find's current match, a Find in
 * Files match revealed — comes through here.
 */
export function scrollNodeIntoView(node: Node): void {
  if (nearest(scrollers, node)?.(node) === true) return;
  // By node type, not `instanceof`: a node in an HTML Preview's frame is an element of that frame's realm.
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  el?.scrollIntoView({ block: 'center' });
}
