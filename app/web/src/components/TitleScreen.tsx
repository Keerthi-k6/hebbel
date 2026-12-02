/// <reference types="vite/client" />
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { SoundButton } from "./Controls";
import { titleMascotCells } from "./Mascot";
import { RUN_MAX } from "./share-text";

/**
 * The v9 title screen (D-065): board, wordmark, intro copy, actions and the mascot on its
 * pad, plus the menu dialog. Copy is pinned to the title-screen table in
 * ops/design-brief-v9.md; the wordmark is text in the system monospace, never an image.
 */
export const TITLE_WORDMARK = "HEBBEL";
export const TITLE_HEADLINE = "Think of a better answer.";
/** The one short line under the title (UI v2 stage 2): the intro paragraph moved to How to play. */
export const TITLE_FACTS = "7 prompts. 25 seconds each.";
/** Training party is not built yet, so the menu lists it as inactive (D-119, stage 2). */
export const MENU_PARTY_NOTE = "Not available yet";
/** Shown in the menu while a round clock is live (the brief's menu note). */
export const MENU_CLOCK_NOTE =
  "The round clock keeps running while the menu is open.";

/**
 * The mascot box on the pad: 108 CSS px, the design page's own clamp maximum
 * (#titleMascot, width clamp(65px, 7.1vw, 108px)) and above the 100 CSS px floor of
 * D-076 item a. The sprite inside is the stage 3 awake head at every blink frame (D-090),
 * so the size never depends on the player's growth stage.
 */
export const TITLE_MASCOT_SIZE = 108;

/**
 * The hero mascot: the shared title sprite grids (the stage 3 head, D-090), both frames from
 * titleMascotCells and framed by the page's own 9 by 9 viewBox (its mascotSVG), so the awake
 * face and the blink never change scale against each other.
 */
function TitleSprite({ blink = false }: { blink?: boolean }) {
  return (
    <svg
      {...(blink ? { className: "hb-titleblink" } : {})}
      viewBox="0 0 9 9"
      width={TITLE_MASCOT_SIZE}
      height={TITLE_MASCOT_SIZE}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {titleMascotCells(blink).map(([x, y, w, h, f]) => (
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

/** The board rasters ship as public assets, referenced through the base URL (P1-84's demo). */
function boardStyle(): CSSProperties {
  const base = import.meta.env.BASE_URL;
  return {
    "--hb-board-desktop": `url("${base}title-board.png")`,
    "--hb-board-mobile": `url("${base}title-board-mobile.png")`,
  } as CSSProperties;
}

export interface TitleScreenProps {
  /** A stored run is unfinished: the primary action reads Resume and resumes it. */
  resumed: boolean;
  /** A load warning (a saved state that couldn't be read), empty most days. */
  notice: string;
  /** Other short notes for the day, such as a storage warning. Rendered under the title, never over the actions. */
  notes?: readonly string[];
  /** The challenge intro when a challenge link was opened (its copy is P1-79's). */
  challenge?: ReactNode;
  /** True from the tap on Begin training until the first prompt docks: the start transition. */
  starting: boolean;
  /**
   * The menu dialog for the top bar's Menu key (D-077 point 2). PlayView renders it here
   * on the hero only; during a run the same element docks to the game screen instead.
   */
  menu?: ReactNode;
  /** The sound icon in the top bar. Left out, the bar shows the menu alone. */
  sound?: { on: boolean; onChange(on: boolean): void };
  /**
   * The active day is already complete (D-118, B-12): View result is the one primary,
   * "Come back tomorrow" is a plain note and the day's score shows. Left out, the day is
   * playable as usual.
   */
  finished?: { points: number; onViewResult(): void };
  onBegin(): void;
}

/**
 * Home (UI v2 stage 2, docs/ui-spec-v1.md "Screens"): the scene, the title, one line, one
 * primary action and a quiet row. Nothing here scrolls the page. The rules, the guides and
 * the FAQ live on How to play; Training party lives under the Menu.
 */
export function TitleScreen({
  resumed,
  notice,
  notes = [],
  challenge,
  starting,
  menu,
  sound,
  finished,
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
            <TitleSprite />
            <TitleSprite blink />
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
          {menu}
          {sound ? (
            <SoundButton on={sound.on} onChange={sound.onChange} />
          ) : null}
        </nav>
      </header>
      <div className="hb-titleintro">
        <div className="hb-titlehero">
          <p className="hb-wordmark">{TITLE_WORDMARK}</p>
          <h1 className="hb-titlehead">{TITLE_HEADLINE}</h1>
          {notice ? (
            <p className="hb-titlenote" role="status">
              {notice}
            </p>
          ) : null}
          {notes.map((n) => (
            <p key={n} className="hb-titlenote" role="status">
              {n}
            </p>
          ))}
          {challenge}
        </div>
        <div className="hb-titleactions">
          {finished ? (
            <p className="hb-titlefacts" role="status">
              Today's run is complete: {finished.points} / {RUN_MAX}.
            </p>
          ) : (
            <p className="hb-titlefacts">{TITLE_FACTS}</p>
          )}
          {finished ? (
            <>
              <button
                type="button"
                className="hb-titleprimary hb-k-primary"
                onClick={finished.onViewResult}
              >
                View result
              </button>
              {/* B-21: nothing to start today, so this is a plain note, not a button. */}
              <p className="hb-k-note hb-titlecomeback">Come back tomorrow</p>
            </>
          ) : (
            <button
              type="button"
              className="hb-titleprimary hb-k-primary"
              onClick={onBegin}
            >
              {resumed ? "Resume" : "Begin training"}
            </button>
          )}
          <nav className="hb-titlequiet" aria-label="More">
            <a className="hb-k-quiet" href={`${base}archive/`}>
              View archive
            </a>
            <a className="hb-k-quiet" href={`${base}how-to-play/`}>
              How to play
            </a>
          </nav>
        </div>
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
  /** A run is under way: the menu shows Resume and Settings, and Home leaves the run. */
  runActive: boolean;
  /** A round clock is live: the menu shows the clock note. */
  roundLive: boolean;
  /**
   * During a run: Home leaves the run through the leave confirmation (P1-77); progress saves
   * per prompt and the title shows Resume. On the title, Home only closes the menu.
   */
  onBackToTitle(): void;
  /**
   * The result and recap screens (UI v2 stage 4): Home goes home from the menu there, with
   * no Resume row. Left out, Home behaves as above.
   */
  onHome?(): void;
  /** Opens the existing controls drawer, the settings surface during a run. */
  onOpenSettings(): void;
  /** The sound switch. Left out, the menu has no Sound row. */
  sound?: { on: boolean; onChange(on: boolean): void };
}

/**
 * What the menu's Home row runs: the end screens' own Home when given, else the leave path
 * during a run, else nothing (on the title Home only closes the menu). Exported for the test:
 * the static markup cannot click.
 */
export function runHome(o: {
  runActive: boolean;
  onBackToTitle(): void;
  onHome?: () => void;
}): "home" | "title" | "none" {
  if (o.onHome) {
    o.onHome();
    return "home";
  }
  if (o.runActive) {
    o.onBackToTitle();
    return "title";
  }
  return "none";
}

/** The pages the menu links to, in order (UI v2 stage 2). Paths are relative to the base URL. */
export const MENU_LINKS: readonly { label: string; path: string }[] = [
  { label: "How to play", path: "how-to-play/" },
  { label: "Hall of Fame", path: "hall-of-fame/" },
  { label: "Archive", path: "archive/" },
  { label: "About", path: "about/" },
  { label: "Privacy", path: "privacy/" },
];

/**
 * The menu dialog, reachable from the title and during play. A native dialog: showModal
 * keeps focus inside, Escape closes, and the close event syncs the state back. The list is
 * Home, How to play, Hall of Fame, Archive, About, Privacy, Training party (inactive) and
 * Sound; Resume and Settings join it only during a run.
 */
export function GameMenu({
  runActive,
  roundLive,
  onBackToTitle,
  onHome,
  onOpenSettings,
  sound,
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
        className="hb-btn hb-menukey hb-k-icon"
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
            className="hb-menuclose hb-k-icon"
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
            className="hb-menuitem"
            onClick={() => {
              close();
              runHome({
                runActive,
                onBackToTitle,
                ...(onHome ? { onHome } : {}),
              });
            }}
          >
            Home
          </button>
          {MENU_LINKS.map((l) => (
            <a
              key={l.path}
              className="hb-menuitem"
              href={`${base}${l.path}`}
              onClick={close}
            >
              {l.label}
            </a>
          ))}
          <button type="button" className="hb-menuitem" aria-disabled="true">
            Training party
            <span className="hb-menutag">{MENU_PARTY_NOTE}</span>
          </button>
          {sound ? (
            <button
              type="button"
              className="hb-menuitem"
              aria-pressed={sound.on}
              onClick={() => sound.onChange(!sound.on)}
            >
              Sound
              <span className="hb-menutag">{sound.on ? "On" : "Off"}</span>
            </button>
          ) : null}
          {runActive ? (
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
          ) : null}
        </div>
        {roundLive ? <p className="hb-menunote">{MENU_CLOCK_NOTE}</p> : null}
      </dialog>
    </div>
  );
}
