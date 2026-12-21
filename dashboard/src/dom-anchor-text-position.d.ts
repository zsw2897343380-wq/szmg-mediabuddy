declare module "dom-anchor-text-position" {
  export function fromRange(
    root: Element,
    range: Range,
  ): { start: number; end: number };
}
