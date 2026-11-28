import { createRoot } from "react-dom/client";
import RendererGallery from "./RendererGallery";

/** Mounts the gallery into an element. The dev page calls this through a dynamic import. */
export function mountGallery(el: HTMLElement): () => void {
  const root = createRoot(el);
  root.render(<RendererGallery />);
  return () => root.unmount();
}
