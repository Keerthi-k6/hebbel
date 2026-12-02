/**
 * The browser features sharing needs, each one optional. Over plain http:// on a local network
 * the clipboard and share APIs are missing, so every caller works without them.
 */
export interface ShareEnv {
  /** navigator.clipboard.writeText, when it exists. */
  clipboardWrite?: (text: string) => Promise<void>;
  /** navigator.share, when it exists. */
  nativeShare?: (data: {
    title: string;
    text: string;
    url?: string;
  }) => Promise<void>;
  /** Selects the text in a hidden read-only field and runs document.execCommand("copy"). */
  execCopy?: (text: string) => boolean;
  createObjectURL?: (blob: Blob) => string;
  revokeObjectURL?: (url: string) => void;
}

/** The slice of `window` this module reads. Tests pass a stub with none of these. */
export interface WindowLike {
  navigator?: {
    clipboard?: { writeText?: (text: string) => Promise<void> };
    share?: (data: {
      title: string;
      text: string;
      url?: string;
    }) => Promise<void>;
  };
  document?: {
    body?: { appendChild(n: never): unknown; removeChild(n: never): unknown };
    createElement?: (tag: string) => unknown;
    execCommand?: (cmd: string) => boolean;
  };
  URL?: {
    createObjectURL?: (blob: Blob) => string;
    revokeObjectURL?: (url: string) => void;
  };
}

interface FieldLike {
  value: string;
  readOnly: boolean;
  style: Record<string, string>;
  setAttribute(name: string, value: string): void;
  focus(): void;
  select(): void;
  setSelectionRange?(a: number, b: number): void;
}

function execCopyIn(doc: NonNullable<WindowLike["document"]>) {
  const { body, createElement, execCommand } = doc;
  if (!body || !createElement || !execCommand) return undefined;
  return (text: string): boolean => {
    const field = createElement.call(doc, "textarea") as FieldLike;
    field.value = text;
    field.readOnly = true;
    field.setAttribute("aria-hidden", "true");
    field.style.position = "fixed";
    field.style.top = "0";
    field.style.left = "-9999px";
    body.appendChild(field as never);
    try {
      field.focus();
      field.select();
      field.setSelectionRange?.(0, text.length);
      return execCommand.call(doc, "copy") === true;
    } catch {
      return false;
    } finally {
      try {
        body.removeChild(field as never);
      } catch {
        // Already gone.
      }
    }
  };
}

/** Reads what the window offers. A missing API leaves its entry out. */
export function browserShareEnv(
  win: WindowLike | undefined = typeof window === "undefined"
    ? undefined
    : (window as unknown as WindowLike),
): ShareEnv {
  const env: ShareEnv = {};
  if (!win) return env;
  const nav = win.navigator;
  const clip = nav?.clipboard;
  if (clip && typeof clip.writeText === "function") {
    env.clipboardWrite = (t) => clip.writeText?.(t) ?? Promise.reject();
  }
  const share = nav?.share;
  if (nav && typeof share === "function") {
    env.nativeShare = (d) => share.call(nav, d);
  }
  if (win.document) {
    const exec = execCopyIn(win.document);
    if (exec) env.execCopy = exec;
  }
  const url = win.URL;
  if (url && typeof url.createObjectURL === "function") {
    env.createObjectURL = (b) => url.createObjectURL?.(b) ?? "";
    if (typeof url.revokeObjectURL === "function") {
      env.revokeObjectURL = (u) => url.revokeObjectURL?.(u);
    }
  }
  return env;
}

export type CopyOutcome = "copied" | "manual";

/** Clipboard API first, then execCommand. "manual" means neither worked: show the text field. */
export async function copyWithFallback(
  env: ShareEnv,
  text: string,
): Promise<CopyOutcome> {
  if (env.clipboardWrite) {
    try {
      await env.clipboardWrite(text);
      return "copied";
    } catch {
      // Denied or blocked: try the older way.
    }
  }
  if (env.execCopy) {
    try {
      if (env.execCopy(text)) return "copied";
    } catch {
      // Fall through to manual.
    }
  }
  return "manual";
}
