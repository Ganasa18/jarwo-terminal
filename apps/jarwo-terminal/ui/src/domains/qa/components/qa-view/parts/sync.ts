// Children put in order without taking out the ones that stay: a live view's
// iframe taken out reloads, a focused field taken out loses its focus.
export function sync(parent: HTMLElement, nodes: Node[]): void {
  const keep = new Set(nodes);
  for (const child of [...parent.childNodes]) if (!keep.has(child)) child.remove();
  nodes.forEach((node, i) => {
    if (parent.childNodes[i] !== node) parent.insertBefore(node, parent.childNodes[i] ?? null);
  });
}
