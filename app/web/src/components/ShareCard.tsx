import { TIERS, type TierId } from "@hebbel/contracts";
import { useState } from "react";
import {
  buildShareText,
  EMPTY_GLYPH,
  type ShareInput,
  TIMEOUT_GLYPH,
  tierGlyphs,
  tileLabel,
} from "./share-text";
import { isTierId } from "./tiers";

/** One strip entry: a tier, a timeout, or not answered. */
export type StripEntry = TierId | "timeout" | null | undefined;

export interface ShareCardProps extends ShareInput {
  /** Copies the text. Reject to show the fallback. The component never touches the clipboard itself. */
  onCopy: (text: string) => Promise<void>;
  /** Optional snapshot of the network: a data:image or blob: URL. Anything else is ignored. */
  snapshotSrc?: string;
  /**
   * The strip as the HUD shows it, timeouts marked. Left out, the tiles read the
   * tiers alone (the landing and lab examples have no timeouts).
   */
  strip?: readonly StripEntry[];
}

export type CopyState = "idle" | "copied" | "failed";

/** The status line under the copy button, from the copy outcome. */
export function copyStatus(state: CopyState): string {
  if (state === "copied") return "Result copied.";
  if (state === "failed") return "Select the result and copy it.";
  return "";
}

export function safeImageSrc(src: unknown): string | null {
  if (typeof src !== "string") return null;
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(src))
    return src;
  // blob: only, no http(s): the snapshot must not trigger a third-party fetch.
  return /^blob:/.test(src) && src.length > 5 ? src : null;
}

/**
 * The pure markup, so tests can render any copy state. The strip carries the round
 * number, the tier glyph and the points; the text is the brief's share block.
 */
export function ShareCardView({
  input,
  state,
  onCopy,
  snapshotSrc,
  strip,
  copyKind = "secondary",
}: {
  input: ShareInput;
  state: CopyState;
  /** Called with the share text; reject to show the select-and-copy fallback. */
  onCopy: (text: string) => Promise<void>;
  snapshotSrc?: string;
  strip?: readonly StripEntry[];
  /** Copy result is the one primary only on the recap (UI v2 stage 4); elsewhere it is secondary. */
  copyKind?: "primary" | "secondary";
}) {
  const text = buildShareText(input);
  const glyphs = tierGlyphs(input.tiers);
  const items = strip ?? input.tiers;
  const img = safeImageSrc(snapshotSrc);
  return (
    <section className="hb-share" aria-label="Share card">
      <p className="hb-note hb-caps">Your signal</p>
      <ol className="hb-strip" aria-label="Your signal">
        {glyphs.map((g, i) => {
          const t = items[i];
          const tier = isTierId(t) ? TIERS[t] : null;
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed seven slots
              key={i}
              className="hb-sq"
              data-filled={tier ? "true" : "false"}
              data-lost={t === "timeout" ? "true" : undefined}
              style={tier ? { background: tier.color } : undefined}
              aria-label={tileLabel(i + 1, t)}
            >
              <span aria-hidden="true">
                {tier ? g : t === "timeout" ? TIMEOUT_GLYPH : EMPTY_GLYPH}
              </span>
            </li>
          );
        })}
      </ol>
      {img ? (
        <img
          className="hb-snap"
          src={img}
          width={480}
          height={270}
          alt="Your pixel mascot after the run"
        />
      ) : null}
      <pre className="hb-sharetext">{text}</pre>
      <p className="hb-note">
        The share version shows the score and the tiers, never your answers.
      </p>
      <div className="hb-copyrow">
        <button
          type="button"
          className={`hb-btn hb-k-${copyKind}`}
          onClick={() => void onCopy(text)}
        >
          Copy result
        </button>
        <span className="hb-note" role="status" aria-live="polite">
          {copyStatus(state)}
        </span>
      </div>
      {state === "failed" ? (
        <div className="hb-manual">
          <textarea
            className="hb-copyfield"
            readOnly
            rows={3}
            value={text}
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
      ) : null}
    </section>
  );
}

/** The share card with its copy state: success, or the select-and-copy fallback. */
export function ShareCard({
  onCopy,
  snapshotSrc,
  strip,
  ...input
}: ShareCardProps) {
  const [state, setState] = useState<CopyState>("idle");
  const run = async (text: string): Promise<void> => {
    try {
      await onCopy(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <ShareCardView
      input={input}
      state={state}
      onCopy={run}
      {...(snapshotSrc ? { snapshotSrc } : {})}
      {...(strip ? { strip } : {})}
    />
  );
}
