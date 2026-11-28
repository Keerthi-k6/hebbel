import { TIERS } from "@hebbel/contracts";
import { useState } from "react";
import {
  buildShareText,
  EMPTY_GLYPH,
  type ShareInput,
  tierGlyphs,
} from "./share-text";
import { isTierId } from "./tiers";

export interface ShareCardProps extends ShareInput {
  /** Copies the text. Reject to show the failure message. The component never touches the clipboard itself. */
  onCopy: (text: string) => Promise<void>;
  /** Optional snapshot of the network: a data:image or http(s) URL. Anything else is ignored. */
  snapshotSrc?: string;
}

type CopyState = "idle" | "copied" | "failed";

export function safeImageSrc(src: unknown): string | null {
  if (typeof src !== "string") return null;
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(src))
    return src;
  try {
    const u = new URL(src);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

export function ShareCard({ onCopy, snapshotSrc, ...input }: ShareCardProps) {
  const [state, setState] = useState<CopyState>("idle");
  const text = buildShareText(input);
  const glyphs = tierGlyphs(input.tiers);
  const img = safeImageSrc(snapshotSrc);
  const copy = async () => {
    try {
      await onCopy(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <section className="hb-share" aria-label="Share card">
      <ol className="hb-strip" aria-label="Your seven tiers">
        {glyphs.map((g, i) => {
          const t = input.tiers[i];
          const tier = isTierId(t) ? TIERS[t] : null;
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed seven slots
              key={i}
              className="hb-sq"
              data-filled={tier ? "true" : "false"}
              style={tier ? { background: tier.color } : undefined}
              aria-label={tier ? tier.name : "not answered"}
            >
              <span aria-hidden="true">{tier ? g : EMPTY_GLYPH}</span>
            </li>
          );
        })}
      </ol>
      <pre className="hb-sharetext">{text}</pre>
      {img ? (
        <img className="hb-snap" src={img} alt="Snapshot of your network" />
      ) : null}
      <p className="hb-note">
        The share version shows tiers and size, never your answers.
      </p>
      <div>
        <button type="button" className="hb-btn" onClick={copy}>
          Copy
        </button>
        <span className="hb-note" role="status" aria-live="polite">
          {state === "copied"
            ? " Copied."
            : state === "failed"
              ? " Copy failed. Select the text instead."
              : ""}
        </span>
      </div>
    </section>
  );
}
