// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { escapeClosesPreview, PANEL_ATTR, restoreOpener, takeOpener } from "./focus";
import { usePreviewStore } from "./store";

/** Focus management for course previews (#141). Written by Hadi's Claude (a11y worker, 2026-12-07). */
beforeEach(() => usePreviewStore.setState({ pinned: [], hovered: null, focusRequest: null }));
afterEach(() => {
  document.body.innerHTML = "";
});

const button = (label: string, parent: HTMLElement = document.body) => {
  const el = document.createElement("button");
  el.textContent = label;
  parent.append(el);
  return el;
};
const escape = (target: Element) => {
  const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  Object.defineProperty(e, "target", { value: target });
  return e;
};

describe("opener tracking", () => {
  it("remembers the focused element on open and gives it back once", () => {
    const card = button("card");
    card.focus();
    usePreviewStore.getState().openPreview(7);
    expect(takeOpener(7)).toBe(card);
    expect(takeOpener(7)).toBeNull();
  });
  it("asks the panel for focus on every open, including re-opening a pinned course", () => {
    const store = usePreviewStore.getState();
    store.openPreview(7);
    const first = usePreviewStore.getState().focusRequest;
    store.openPreview(7);
    const second = usePreviewStore.getState().focusRequest;
    expect(first).toMatchObject({ id: 7 });
    expect(second!.n).toBe(first!.n + 1);
    expect(usePreviewStore.getState().pinned).toEqual([7]);
  });
  it("does not take a control inside a preview as the opener, so the card stays the opener", () => {
    const card = button("card");
    card.focus();
    usePreviewStore.getState().openPreview(7);
    const panel = document.createElement("div");
    panel.setAttribute(PANEL_ATTR, "7");
    document.body.append(panel);
    button("inside", panel).focus();
    usePreviewStore.getState().openPreview(7);
    expect(takeOpener(7)).toBe(card);
  });
  it("raising a panel reorders without asking for focus", () => {
    const store = usePreviewStore.getState();
    store.openPreview(1);
    store.openPreview(2);
    const before = usePreviewStore.getState().focusRequest;
    store.raisePreview(1);
    expect(usePreviewStore.getState().pinned).toEqual([2, 1]);
    expect(usePreviewStore.getState().focusRequest).toBe(before);
  });
  it("restores focus only while the opener is still on the page", () => {
    const card = button("card");
    expect(restoreOpener(card)).toBe(true);
    expect(document.activeElement).toBe(card);
    card.remove();
    expect(restoreOpener(card)).toBe(false);
    expect(restoreOpener(null)).toBe(false);
  });
});

describe("Escape", () => {
  it("closes from the card or the page, and from inside a panel", () => {
    const card = button("card");
    expect(escapeClosesPreview(escape(card))).toBe(true);
    const panel = document.createElement("div");
    panel.setAttribute(PANEL_ATTR, "1");
    document.body.append(panel);
    expect(escapeClosesPreview(escape(button("close", panel)))).toBe(true);
  });
  it("leaves Escape to text fields, menus, modal dialogs and handlers that used it", () => {
    const input = document.createElement("input");
    document.body.append(input);
    expect(escapeClosesPreview(escape(input))).toBe(false);
    const card = button("card");
    const used = escape(card);
    used.preventDefault();
    expect(escapeClosesPreview(used)).toBe(false);
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    document.body.append(menu);
    expect(escapeClosesPreview(escape(card))).toBe(false);
  });
});
