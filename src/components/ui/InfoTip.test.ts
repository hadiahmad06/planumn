// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { InfoTip } from "./InfoTip";

// L16 (Hadi's Claude, 2026-12-07): ⚠ tooltips must open on tap, click and keyboard focus, not only mouse hover.
const TEXT = "Two readings may be off";
let root: Root | undefined;
let host: HTMLElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

function mount(label?: string) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(createElement(InfoTip, { content: TEXT, label } as never, "⚠ 2")));
  return host.querySelector("button")!;
}
const tip = () => document.querySelector('[role="status"]');
const pointer = (el: Element, type: string, pointerType: string) =>
  act(() => {
    const e = new Event(type, { bubbles: true });
    Object.assign(e, { pointerType });
    el.dispatchEvent(e);
  });

describe("InfoTip", () => {
  it("is a closed button until used, named by its text when no label is given", () => {
    const button = mount();
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.textContent).toContain(TEXT); // sr-only copy
    expect(tip()).toBeNull();
  });

  it("a label replaces the sr-only copy", () => {
    const button = mount("2 readings");
    expect(button.getAttribute("aria-label")).toBe("2 readings");
    expect(button.textContent).toBe("⚠ 2");
  });

  it("opens on a tap (click) and closes on the next", () => {
    const button = mount();
    act(() => button.click());
    expect(tip()?.textContent).toBe(TEXT);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    act(() => button.click());
    expect(tip()).toBeNull();
  });

  it("a touch pointer entering does not open it (taps do)", () => {
    const button = mount();
    pointer(button, "pointerover", "touch");
    expect(tip()).toBeNull();
  });

  it("opens on mouse hover and stays after a click pins it", () => {
    const button = mount();
    pointer(button, "pointerover", "mouse");
    expect(tip()).not.toBeNull();
    act(() => button.click()); // hover-opened -> pinned, not closed
    expect(tip()).not.toBeNull();
    pointer(button, "pointerout", "mouse");
    expect(tip()).not.toBeNull();
  });

  it("closes on Escape", () => {
    const button = mount();
    act(() => button.click());
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(tip()).toBeNull();
  });
});
