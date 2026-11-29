/** Vite sets this: true in `astro dev`, false in the build. Only the debug flag reads it. */
interface ImportMeta {
  readonly env: { readonly DEV: boolean };
}
