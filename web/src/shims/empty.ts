// Callable no-op stub used to strip heavy optional Mermaid layout/math engines
// (ELK, Cytoscape, cytoscape-fcose, cytoscape-cose-bilkent, KaTeX) from the
// single-file offline HTML bundle without breaking top-level `.use()` calls.
interface EmptyShimFn {
  (...args: unknown[]): Record<string, unknown>;
  use: (...args: unknown[]) => EmptyShimFn;
  warnings: (...args: unknown[]) => void;
  stylesheet: (...args: unknown[]) => EmptyShimFn;
  Stylesheet: (...args: unknown[]) => EmptyShimFn;
  render: (...args: unknown[]) => void;
  renderToString: (...args: unknown[]) => string;
  version: string;
}

const noop = () => undefined;

const shim = ((..._args: unknown[]) => ({
  on: noop,
  one: noop,
  ready: noop,
  layout: () => ({ run: noop, on: noop }),
  nodes: () => ({ forEach: noop, map: () => [] }),
  edges: () => ({ forEach: noop, map: () => [] }),
  destroy: noop,
})) as unknown as EmptyShimFn;

shim.use = () => shim;
shim.warnings = noop;
shim.stylesheet = () => shim;
shim.Stylesheet = () => shim;
shim.render = noop;
shim.renderToString = () => "";
shim.version = "0.0.0-shim";

export const use = shim.use;
export const warnings = noop;
export const render = noop;
export const renderToString = () => "";
export default shim;
