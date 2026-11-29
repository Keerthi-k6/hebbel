// The shared contracts mention HTMLElement (renderer contract). The Worker has no DOM.
// Declaring the name keeps `tsc -b` happy without pulling in lib.dom next to the Workers types.
interface HTMLElement {
  readonly __notInWorkers?: never;
}
