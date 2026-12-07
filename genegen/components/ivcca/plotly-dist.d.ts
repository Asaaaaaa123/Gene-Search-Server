declare module 'plotly.js/dist/plotly' {
  const Plotly: {
    downloadImage: (gd: HTMLElement, opts: Record<string, unknown>) => Promise<unknown>;
    /** Resolves to a data URL, or to the raw SVG markup / base64 data with `imageDataOnly: true`. */
    toImage: (gd: HTMLElement, opts: Record<string, unknown>) => Promise<string>;
    relayout: (gd: HTMLElement, update: Record<string, unknown>) => Promise<unknown>;
    update: (
      gd: HTMLElement,
      traceUpdate: Record<string, unknown>,
      layoutUpdate: Record<string, unknown>,
      traces?: number[],
    ) => Promise<unknown>;
  };
  export default Plotly;
}
