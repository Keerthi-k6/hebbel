import type { ReactElement, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

/*
 * These tests drive InputBar's own handlers with fake events and a fake focus model (P2-70).
 * The component is called as a plain function with its three hooks stubbed, so the element
 * tree it returns can be walked and the real handlers on the real buttons run. They prove the
 * mechanics on our side. They cannot prove what a real iOS keyboard does: that is a phone check.
 */
const fakeField = {
  disabled: false,
  focus() {
    active = fakeField;
  },
};
let active: unknown = null;

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  let n = 0;
  return {
    ...actual,
    useId: () => `id${n++}`,
    useRef: () => ({ current: fakeField }),
    useEffect: () => {},
  };
});

const { InputBar, keepFieldFocus, submitAndRefocus } = await import(
  "./InputBar"
);

type Props = Record<string, unknown> & { children?: ReactNode };
type El = ReactElement<Props>;

function walk(node: ReactNode, out: El[] = []): El[] {
  if (Array.isArray(node)) {
    for (const c of node) walk(c, out);
  } else if (node && typeof node === "object" && "props" in node) {
    const el = node as El;
    out.push(el);
    walk(el.props.children, out);
  }
  return out;
}

function build(extra: Record<string, unknown> = {}) {
  const calls = { submit: 0, suggestion: [] as string[], keep: 0 };
  const tree = InputBar({
    value: "qdrant",
    onChange: () => {},
    onSubmit: () => {
      calls.submit++;
    },
    secondsLeft: 10,
    totalSeconds: 25,
    noSignal: true,
    suggestion: "Qdrant",
    onSendSuggestion: (s: string) => calls.suggestion.push(s),
    onKeepEditing: () => {
      calls.keep++;
    },
    ...extra,
  }) as El;
  const els = walk(tree);
  const byText = (t: string) =>
    els.find(
      (e) =>
        e.type === "button" && [e.props.children].flat().join("") === t,
    ) as El;
  return {
    calls,
    form: tree,
    send: els.find((e) => e.props.className === "hb-send") as El,
    sendSuggestion: byText("Send Qdrant"),
    keepEditing: byText("Keep editing"),
  };
}

type Handler = (e: unknown) => void;
const evt = () => ({
  defaultPrevented: false,
  preventDefault() {
    this.defaultPrevented = true;
  },
});

/** What a browser does on a press: if nothing cancels it, focus moves to the button. */
function press(button: El, kind: "onPointerDown" | "onMouseDown") {
  const e = evt();
  (button.props[kind] as Handler)(e);
  if (!e.defaultPrevented) active = button;
  return e;
}

describe("dock buttons keep the answer field focused", () => {
  it("cancels pointerdown and mousedown on Send, and the field keeps focus", () => {
    const { send } = build();
    for (const kind of ["onPointerDown", "onMouseDown"] as const) {
      fakeField.focus();
      const e = press(send, kind);
      expect(e.defaultPrevented).toBe(true);
      expect(active).toBe(fakeField);
    }
  });
  it("the same press without the guard moves focus off the field (failure path)", () => {
    const bare = { props: { onPointerDown: () => {} } } as unknown as El;
    fakeField.focus();
    press(bare, "onPointerDown");
    expect(active).toBe(bare);
  });
  it("Send has no click handler of its own, so a tap still reaches the form's submit", () => {
    const { send } = build();
    expect(send.props.type).toBe("submit");
    expect(send.props.onClick).toBeUndefined();
  });
  it("Send {suggestion} and Keep editing cancel the press and keep focus", () => {
    const { sendSuggestion, keepEditing } = build();
    for (const b of [sendSuggestion, keepEditing]) {
      for (const kind of ["onPointerDown", "onMouseDown"] as const) {
        fakeField.focus();
        expect(press(b, kind).defaultPrevented).toBe(true);
        expect(active).toBe(fakeField);
      }
    }
  });
  it("their clicks still run: the suggestion is sent, Keep editing dismisses", () => {
    const { sendSuggestion, keepEditing, calls } = build();
    (sendSuggestion.props.onClick as Handler)(evt());
    (keepEditing.props.onClick as Handler)(evt());
    expect(calls.suggestion).toEqual(["Qdrant"]);
    expect(calls.keep).toBe(1);
  });
  it("the guard cancels the event and nothing else", () => {
    const e = evt();
    keepFieldFocus(e);
    expect(e.defaultPrevented).toBe(true);
  });
});

describe("submit refocuses the field", () => {
  it("submits once and puts focus back on the field in the same handler, with no timer", () => {
    const timers = vi.spyOn(globalThis, "setTimeout");
    const raf = vi.fn();
    vi.stubGlobal("requestAnimationFrame", raf);
    const { form, calls } = build({ noSignal: false });
    fakeField.disabled = false;
    active = null; // something else blurred the field
    const e = evt();
    (form.props.onSubmit as Handler)(e);
    expect(e.defaultPrevented).toBe(true);
    expect(calls.submit).toBe(1);
    expect(active).toBe(fakeField);
    expect(timers).not.toHaveBeenCalled();
    expect(raf).not.toHaveBeenCalled();
    timers.mockRestore();
    vi.unstubAllGlobals();
  });
  it("an expired field is not refocused and nothing is submitted (failure path)", () => {
    const { form, calls } = build({ secondsLeft: 0, noSignal: false });
    fakeField.disabled = true;
    active = null;
    (form.props.onSubmit as Handler)(evt());
    fakeField.disabled = false;
    expect(calls.submit).toBe(0);
    expect(active).toBeNull();
  });
  it("a busy submit sends nothing but the read-only field keeps focus", () => {
    const { form, calls } = build({ busy: true, noSignal: false });
    fakeField.disabled = false;
    active = null;
    (form.props.onSubmit as Handler)(evt());
    expect(calls.submit).toBe(0);
    expect(active).toBe(fakeField);
  });
  it("a missing field does not throw", () => {
    const e = evt();
    const send = vi.fn();
    expect(() => submitAndRefocus(e, true, send, null)).not.toThrow();
    expect(send).toHaveBeenCalledOnce();
  });
});

describe("keyboard activation still works", () => {
  it("Enter in the field is the form's submit and sends", () => {
    const { form, calls } = build({ noSignal: false });
    fakeField.disabled = false;
    (form.props.onSubmit as Handler)(evt());
    expect(calls.submit).toBe(1);
  });
  it("Enter or Space on a focused suggestion button is a click, which still runs", () => {
    const { sendSuggestion, calls } = build();
    // A browser turns Enter/Space on a button into a click, with no pointer events at all.
    (sendSuggestion.props.onClick as Handler)(evt());
    expect(calls.suggestion).toEqual(["Qdrant"]);
  });
  it("no button listens for keys, so the guard cannot swallow Enter or Space", () => {
    const { send, sendSuggestion, keepEditing } = build();
    for (const b of [send, sendSuggestion, keepEditing]) {
      expect(b.props.onKeyDown).toBeUndefined();
      expect(b.props.onKeyUp).toBeUndefined();
      expect(b.props.onKeyPress).toBeUndefined();
    }
  });
});
