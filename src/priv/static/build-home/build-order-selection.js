/** Make graph nodes selectable when the host can resolve them to tickets. */
export function markBuildOrderTickets(host, resolve) {
  const graph = host.querySelector('svg.aiur-bo-graph');
  if (!graph) return;
  let interactive = false;
  for (const node of graph.querySelectorAll('.aiur-bo-graph-node')) {
    const identity = resolve(node.dataset.ticket);
    if (!identity) {
      if (node.hasAttribute('data-activity-graph-id')) {
        delete node.dataset.activityGraphId;
        for (const name of ['tabindex', 'role', 'aria-label']) node.removeAttribute(name);
      }
      continue;
    }
    node.dataset.activityGraphId = identity.id;
    node.tabIndex = 0;
    node.setAttribute('role', 'button');
    node.setAttribute('aria-label', identity.title);
    interactive = true;
  }
  graph.setAttribute('role', interactive ? 'group' : 'img');
}
