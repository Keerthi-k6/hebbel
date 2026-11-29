import { CardGallery, HebbelRoot, ShareCard } from "../components";
import { LAB_SHARE } from "./fixtures";

/** Below the first screen: every result card, then the share card. Fixtures only. */
export function LabGallery({ reduceEffects }: { reduceEffects: boolean }) {
  return (
    <HebbelRoot reduceEffects={reduceEffects}>
      <section className="lab-gallery" aria-label="Card gallery">
        <h2 className="lab-h">Result cards</h2>
        <CardGallery />
        <h2 className="lab-h">Share card</h2>
        <div className="lab-share">
          <ShareCard {...LAB_SHARE} onCopy={() => Promise.resolve()} />
        </div>
      </section>
    </HebbelRoot>
  );
}
