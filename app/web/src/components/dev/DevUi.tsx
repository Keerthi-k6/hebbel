/// <reference types="vite/client" />
import { lazy, Suspense } from "react";

// Dev only (decisions D-009, D-026). The page hydrates this wrapper as an Astro island.
// The preview loads behind import.meta.env.DEV, so a production build drops it.
const Preview = import.meta.env.DEV ? lazy(() => import("./UiPreview")) : null;

export default function DevUi() {
  if (!Preview) return <p>Not available in this build.</p>;
  return (
    <Suspense fallback={<p>Loading the preview.</p>}>
      <Preview />
    </Suspense>
  );
}
