/** Vite sets this: true in `astro dev`, false in the build. Only the debug flag reads it. */
interface ImportMetaEnv {
  readonly DEV: boolean;
  /**
   * "1" only in the static demo build (P1-84, the flagged ADR-012 exception); unset or
   * empty in every other build. astro.config.mjs pins it with a Vite define, so the
   * stand-in client and its fixture day are tree-shaken out of the normal build.
   */
  readonly PUBLIC_STATIC_DEMO: string;
  /** The demo base path with leading and trailing slashes; "/" by default. */
  readonly PUBLIC_BASE_PATH: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Vite's ?raw imports: the file's text as a string. Used for the bundled fixture day. */
declare module "*?raw" {
  const content: string;
  export default content;
}
