/// <reference types="vite/client" />
import { useEffect, useState } from "react";
import { browserStorage } from "../play/saved";
import "../play/title.css";
import { SoundButton } from "./Controls";
import { readSound, writeSound } from "./page-sound";
import { GameMenu } from "./TitleScreen";

/**
 * The top bar of every reading page (UI v2 stage 5, docs/ui-spec-v1.md): the same bar as home.
 * The Hebbel mark links home on the left; Menu and the sound icon sit on the right. The menu is
 * the game's own dialog (Home, How to play, Hall of Fame, Archive, About, Privacy, Sound).
 * Until it hydrates the bar shows the mark and a Menu key; the page footer links keep the site
 * reachable without scripts.
 */
export default function PageBar() {
  const base = import.meta.env.BASE_URL;
  // null until hydrated, and null on a device with no saved state: no sound button then.
  const [sound, setSound] = useState<boolean | null>(null);
  useEffect(() => {
    setSound(readSound(browserStorage()));
  }, []);
  const goHome = () => window.location.assign(base);
  const onSound = (on: boolean) => {
    if (writeSound(browserStorage(), on)) setSound(on);
  };
  const soundSwitch =
    sound === null ? undefined : { on: sound, onChange: onSound };
  return (
    <header className="hb-sitebar hb-pagebar">
      <a className="hb-brand" href={base} aria-label="Hebbel home">
        <span className="hb-brandmark" aria-hidden="true" />
        Hebbel
      </a>
      <nav className="hb-sitenav" aria-label="Menu">
        <GameMenu
          runActive={false}
          roundLive={false}
          onBackToTitle={goHome}
          onHome={goHome}
          onOpenSettings={() => {}}
          {...(soundSwitch ? { sound: soundSwitch } : {})}
        />
        {soundSwitch ? (
          <SoundButton on={soundSwitch.on} onChange={soundSwitch.onChange} />
        ) : null}
      </nav>
    </header>
  );
}
