/** Mount the canonical Build views with the host's view and lifecycle adapters. */
export function mountActivityViews(renderers) {
  let active = true;
  return {
    render(view, options) {
      if (!active) return false;
      const name = view === 'graph' || view === 'gantt' ? 'timeline' : view;
      if (!Object.hasOwn(renderers, name)) return false;
      renderers[name](options);
      return true;
    },
    dispose() { active = false; },
  };
}
