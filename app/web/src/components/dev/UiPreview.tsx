import { useEffect, useState } from "react";
import { CardGallery } from "../CardGallery";
import { Controls } from "../Controls";
import { HebbelRoot } from "../HebbelRoot";
import { Hud } from "../Hud";
import { InputBar } from "../InputBar";
import { PromptCard } from "../PromptCard";
import { ResultCard } from "../ResultCard";
import { ShareCard } from "../ShareCard";
import {
  PREVIEW_PROMPT,
  PREVIEW_SCORED,
  PREVIEW_SHARE,
  PREVIEW_STRIP,
  PREVIEW_TIMER_TOTAL,
} from "./ui-fixtures";

const noop = () => {};

/** Counts down from the total, then starts again, so the timer always shows a running state. */
function useLoopingTimer(total: number): number {
  const [left, setLeft] = useState(total);
  useEffect(() => {
    const id = setInterval(() => {
      setLeft((s) => (s <= 1 ? total : s - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [total]);
  return left;
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-xl">{title}</h2>
      {children}
    </section>
  );
}

/** Dev only (D-026). Fixed fake data, no accepted answers, no wiring to the game. */
export default function UiPreview() {
  const [reduceEffects, setReduceEffects] = useState(false);
  const [fast, setFast] = useState(false);
  const [wait, setWait] = useState(false);
  const [draft, setDraft] = useState("");
  const secondsLeft = useLoopingTimer(PREVIEW_TIMER_TOTAL);
  return (
    <HebbelRoot reduceEffects={reduceEffects}>
      <div className="mx-auto max-w-5xl">
        <Section title="Controls">
          <Controls
            onReplay={noop}
            onSkip={noop}
            fast={fast}
            onFastChange={setFast}
            reduceEffects={reduceEffects}
            onReduceEffectsChange={setReduceEffects}
            waitForContinue={wait}
            onWaitForContinueChange={setWait}
          />
        </Section>
        <Section title="Prompt, timer running">
          <Hud
            modelB={42}
            todayB={9}
            strip={PREVIEW_STRIP}
            epoch={3}
            batch={3}
            loss={1.9}
          />
          <PromptCard position={4} text={PREVIEW_PROMPT} />
          <InputBar
            value={draft}
            onChange={setDraft}
            onSubmit={noop}
            secondsLeft={secondsLeft}
            totalSeconds={PREVIEW_TIMER_TOTAL}
          />
        </Section>
        <Section title="No signal, try again">
          <InputBar
            value="zzz"
            onChange={noop}
            onSubmit={noop}
            secondsLeft={12}
            totalSeconds={PREVIEW_TIMER_TOTAL}
            noSignal
            shakeKey={1}
          />
        </Section>
        <Section title="Scored result">
          <ResultCard
            result={PREVIEW_SCORED}
            mascotStage={2}
            onContinue={noop}
          />
        </Section>
        <Section title="Signal lost result">
          <ResultCard
            result={{ kind: "lost" }}
            mascotStage={2}
            onContinue={noop}
          />
        </Section>
        <Section title="Share card">
          <ShareCard {...PREVIEW_SHARE} onCopy={() => Promise.resolve()} />
        </Section>
        <Section title="Every result card">
          <CardGallery />
        </Section>
      </div>
    </HebbelRoot>
  );
}
