/// <reference types="vite/client" />
import { lazy, Suspense } from "react";

// Dev only (decisions D-009, D-026). The page hydrates this wrapper as an Astro island.
// The gallery itself loads behind import.meta.env.DEV, so a production build drops it.
const Gallery = import.meta.env.DEV
  ? lazy(() => import("./RendererGallery"))
  : null;

export default function DevGallery() {
  if (!Gallery) return <p>Not available in this build.</p>;
  return (
    <Suspense fallback={<p>Loading the gallery.</p>}>
      <Gallery />
    </Suspense>
  );
}
