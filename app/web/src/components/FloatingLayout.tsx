import { type ReactNode, useEffect, useRef, useState } from "react";
import { isCompact, watchLayout } from "./layout";

export interface FloatingLayoutProps {
  /** Status bar. Docked to the top. */
  top: ReactNode;
  /** Occasional panels (intro, epoch end). The result card docks to the bottom instead (P1-56). */
  center?: ReactNode;
  /** Prompt, message, input bar, the result sheet and the controls drawer. Docked to the bottom. */
  bottom: ReactNode;
  /**
   * Element that receives --hb-inset-top, --hb-inset-bottom, --hb-vw and --hb-vh. The renderer
   * reads the insets to keep the network clear of the panels (P1-40). Defaults to the document
   * element, so the page and the scene both see them.
   */
  host?: HTMLElement | null;
}

/**
 * A see-through layer the size of the visual viewport, laid over a full-bleed scene (D-036).
 * It is a flex column (top, free middle, dock), so panels cannot overlap whatever their height.
 * Only the panels catch touches; the rest passes through, so the page scrolls over the scene.
 *
 * Mount it inside HebbelRoot so the reduce-effects rules apply. The page needs this viewport meta
 * (see VIEWPORT_META in layout.ts): "interactive-widget=resizes-content" so the on-screen keyboard
 * resizes the page, and "viewport-fit=cover" so env(safe-area-inset-*) has a value.
 */
export function FloatingLayout({
  top,
  center,
  bottom,
  host,
}: FloatingLayoutProps) {
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const target =
      host === undefined ? document.documentElement : (host ?? null);
    if (!target) return;
    return watchLayout({
      host: target,
      top: topRef.current,
      bottom: bottomRef.current,
      env: {
        ResizeObserver: window.ResizeObserver,
        visualViewport: window.visualViewport,
      },
      onViewport: (w, h) => setCompact(isCompact(w, h)),
    });
  }, [host]);
  return (
    <div className="hb-hero" data-compact={compact ? "true" : "false"}>
      <div className="hb-top" ref={topRef}>
        {top}
      </div>
      <div className="hb-center">{center}</div>
      <div className="hb-dock" ref={bottomRef}>
        {bottom}
      </div>
    </div>
  );
}
