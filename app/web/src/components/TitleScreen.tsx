/// <reference types="vite/client" />
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Mascot, type MascotStage, mascotCells } from "./Mascot";

/**
 * The v9 title screen (D-065): board, wordmark, intro copy, actions and the mascot on its
 * pad, plus the menu dialog. Copy is pinned to the title-screen table in
 * ops/design-brief-v9.md; the wordmark is text in the system monospace, never an image.
 */
export const TITLE_WORDMARK = "HEBBEL";
export const TITLE_HEADLINE = "Think of a better answer.";
export const TITLE_BODY =
  "Name a vector database. The obvious one works. The one you almost forgot might light up half the network.";
export const TITLE_FACTS = "7 prompts / 25 seconds each";
/** Training Party needs live rooms on the Worker (D-065 item 6): an unavailable entry only. */
export const TITLE_PARTY_NOTE =
  "Unavailable in this preview. Live rooms need the game server.";
/** Shown in the menu while a round clock is live (the brief's menu note). */
export const MENU_CLOCK_NOTE =
  "The round clock keeps running while the menu is open.";

/**
 * The mascot box on the pad: 108 px is the smallest 9-cell SVG whose 5-cell head still draws
 * at least 56 CSS px (12 px per cell, the D-064 size floor). Stages 3 and 4 draw a 7-cell
 * head, so they clear the floor by more.
 */
export const TITLE_MASCOT_SIZE = 108;

/** The board rasters ship as public assets, referenced through the base URL (P1-84's demo). */
function boardStyle(): CSSProperties {
  const base = import.meta.env.BASE_URL;
  return {
    "--hb-board-desktop": `url("${base}title-board.png")`,
    "--hb-board-mobile": `url("${base}title-board-mobile.png")`,
  } as CSSProperties;
}

/**
 * The blink frame: the same grid with the eyes shut. The Mascot component has no blink prop
 * and the sprite grids are P1-73's and D-073's, so the shut face is drawn here from the
 * shared mascotCells and follows any grid change underneath.
 */
function BlinkFace({ stage }: { stage: MascotStage }) {
  return (
    <svg
      className="hb-titleblink"
      viewBox="0 0 9 9"
      width={TITLE_MASCOT_SIZE}
      height={TITLE_MASCOT_SIZE}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {mascotCells(stage, "idle", "shut").map(([x, y, w, h, f]) => (
        <rect
          key={`${x}-${y}-${w}-${h}-${f}`}
          x={x}
          y={y}
          width={w}
          height={h}
          fill={f}
        />
      ))}
    </svg>
  );
}

export interface TitleScreenProps {
  /** A stored run is unfinished: the primary action reads Resume and resumes it. */
  resumed: boolean;
  /** A load warning (a saved state that couldn't be read), empty most days. */
  notice: string;
  /** The challenge intro when a challenge link was opened (its copy is P1-79's). */
  challenge?: ReactNode;
  /** The player's current stage: the mascot grows on the pad. */
  stage: MascotStage;
  /** True from the tap on Begin training until the first prompt docks: the start transition. */
  starting: boolean;
  /**
   * The menu dialog for the siteBar's Menu key (D-077 point 2). PlayView renders it here
   * on the hero only; during a run the same element docks to the game screen instead.
   */
  menu?: ReactNode;
  onBegin(): void;
}

export function TitleScreen({
  resumed,
  notice,
  challenge,
  stage,
  starting,
  menu,
  onBegin,
}: TitleScreenProps) {
  const base = import.meta.env.BASE_URL;
  return (
    <div className="hb-title" data-starting={starting ? "true" : undefined}>
      <div className="hb-titleboard" aria-hidden="true" style={boardStyle()}>
        <div className="hb-boardart" />
        <div className="hb-titlepulse" />
        <div className="hb-titlestation">
          <div className="hb-titlemascot">
            <Mascot stage={stage} mood="idle" size={TITLE_MASCOT_SIZE} />
            <BlinkFace stage={stage} />
          </div>
          <div className="hb-titlepad" />
        </div>
      </div>
      <header className="hb-sitebar">
        <a className="hb-brand" href={base} aria-label="Hebbel title screen">
          <span className="hb-brandmark" aria-hidden="true" />
          Hebbel
        </a>
        <nav className="hb-sitenav" aria-label="Game">
          <a href={`${base}how-to-play/`}>How to play</a>
          <a href={`${base}#hall-of-fame`}>Hall of Fame</a>
          {menu}
        </nav>
      </header>
      <div className="hb-titleintro">
        <p className="hb-wordmark">{TITLE_WORDMARK}</p>
        <h1 className="hb-titlehead">{TITLE_HEADLINE}</h1>
        <p className="hb-titlebody">{TITLE_BODY}</p>
        <div className="hb-titleactions">
          <button type="button" className="hb-titleprimary" onClick={onBegin}>
            {resumed ? "Resume" : "Begin training"}
          </button>
          <div className="hb-titleparty">
            <button
              type="button"
              className="hb-titleplain"
              aria-disabled="true"
            >
              Training Party
            </button>
            <p className="hb-titlenote">{TITLE_PARTY_NOTE}</p>
          </div>
        </div>
        <p className="hb-titlefacts">{TITLE_FACTS}</p>
        {notice ? (
          <p className="hb-titlenote" role="status">
            {notice}
          </p>
        ) : null}
        {challenge}
      </div>
    </div>
  );
}

/**
 * The board layer alone, fading out into the network once the run has started (the spec's
 * .7s exit). The intro block unmounts at once: only the decoration lingers. With reduce
 * effects the fade animation is off and the base opacity of 0 removes the layer immediately.
 */
export function TitleBoardFade() {
  return (
    <div className="hb-title hb-titleleaving" aria-hidden="true">
      <div className="hb-titleboard" style={boardStyle()}>
        <div className="hb-boardart" />
      </div>
    </div>
  );
}

export interface GameMenuProps {
  /** A run is under way: the menu shows Resume, and Back to title leaves the run. */
  runActive: boolean;
  /** A round clock is live: the menu shows the clock note. */
  roundLive: boolean;
  /** From the title: the begin flow, readying countdown included. */
  onBegin(): void;
  /**
   * During a run: back to the title. The leave confirmation is P1-77's; until then the
   * existing behaviour stands (progress saves per prompt, the title shows Resume).
   */
  onBackToTitle(): void;
  /** Opens the existing controls drawer: the settings surface until P1-77 lands. */
  onOpenSettings(): void;
}

/**
 * The menu dialog, reachable from the title and during play. A native dialog: showModal
 * keeps focus inside, Escape closes, and the close event syncs the state back.
 */
export function GameMenu({
  runActive,
  roundLive,
  onBegin,
  onBackToTitle,
  onOpenSettings,
}: GameMenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  const base = import.meta.env.BASE_URL;
  const close = () => setOpen(false);
  return (
    <div className="hb-menu">
      <button
        type="button"
        className="hb-btn hb-menukey"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Menu
      </button>
      <dialog
        ref={ref}
        className="hb-menudialog"
        aria-labelledby="hb-menu-heading"
        onClose={close}
      >
        <form method="dialog" className="hb-menucloseform">
          <button
            type="submit"
            className="hb-menuclose"
            aria-label="Close menu"
          >
            ×
          </button>
        </form>
        <h2 id="hb-menu-heading">Menu</h2>
        <div className="hb-menulist">
          {runActive ? (
            <button type="button" className="hb-menuitem" onClick={close}>
              Resume
            </button>
          ) : null}
          <button
            type="button"
            className="hb-menuitem hb-menuprimary"
            onClick={() => {
              close();
              // A run is already under way and live play has no restart (one run per day),
              // so from a run this only closes the menu.
              if (!runActive) onBegin();
            }}
          >
            Begin training
          </button>
          <button type="button" className="hb-menuitem" aria-disabled="true">
            Training Party
            <span className="hb-menutag">Unavailable</span>
          </button>
          <a
            className="hb-menuitem"
            href={`${base}how-to-play/`}
            onClick={close}
          >
            How to play
          </a>
          <a
            className="hb-menuitem"
            href={`${base}#hall-of-fame`}
            onClick={close}
          >
            Hall of Fame
          </a>
          <button
            type="button"
            className="hb-menuitem"
            onClick={() => {
              close();
              onOpenSettings();
            }}
          >
            Settings
          </button>
          {/* The FAQ answers live on the how-to-play page until P1-75 splits them out. */}
          <a
            className="hb-menuitem"
            href={`${base}how-to-play/`}
            onClick={close}
          >
            FAQ
          </a>
          <button type="button" className="hb-menuitem" onClick={onBackToTitle}>
            Back to title
          </button>
        </div>
        {roundLive ? <p className="hb-menunote">{MENU_CLOCK_NOTE}</p> : null}
      </dialog>
    </div>
  );
}
