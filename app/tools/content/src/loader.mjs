// Zero-dependency resolve hook so plain node can run the workspace TypeScript sources.
// Contracts and scoring use extensionless relative imports; retry them as .ts and /index.ts.
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (!/^\.{1,2}\//.test(specifier) || /\.[cm]?[jt]s$/.test(specifier))
      throw err;
    for (const suffix of [".ts", "/index.ts"]) {
      try {
        return await nextResolve(specifier + suffix, context);
      } catch {
        // try the next candidate
      }
    }
    throw err;
  }
}
