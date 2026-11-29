/// <reference types="vite/client" />
import { lazy, Suspense } from "react";

// Dev only (D-017, D-026, D-030). The page hydrates this wrapper as an Astro island. The lab
// loads behind import.meta.env.DEV, so a production build drops it and keeps only this stub.
const Lab = import.meta.env.DEV ? lazy(() => import("./Lab")) : null;

export default function LabGate() {
  if (!Lab) return <p>Not available in this build.</p>;
  return (
    <Suspense fallback={<p>Loading the lab.</p>}>
      <Lab />
    </Suspense>
  );
}
