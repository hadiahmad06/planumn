// @vitest-environment happy-dom
import { createElement, act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, replace() {}, prefetch() {} }) }));
import type { ApasAudit } from "@/domain/apas";
import { addImportedAudit, clearImportedAudits, useImportedAudit } from "./importedAudit";
import { APAS_PROTOCOL as P } from "./protocol";
import { useApasImport } from "./useApasImport";

// Cancel, acknowledgement, replaced/lost/unavailable handling in the hook (#194, #195, #196). Hadi's Claude.
const held = () => useImportedAudit.getState().audits.length;
const fakeAudit = { program: { code: "019627107", name: "CS" }, requirements: [], courses: [] } as unknown as ApasAudit;

describe("useApasImport hand-off", () => {
  let container: HTMLElement;
  let root: ReturnType<typeof createRoot>;
  let hook!: ReturnType<typeof useApasImport>;
  const posted: Record<string, unknown>[] = [];
  const spy = (e: MessageEvent) => {
    if (e.data?.source === P.PAGE_SOURCE) posted.push(e.data);
  };
  const fromExt = (data: Record<string, unknown>) =>
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { source: P.EXTENSION_SOURCE, ...data },
          origin: window.location.origin,
          source: window as unknown as MessageEventSource,
        }),
      );
    });
  const tick = () => act(async () => new Promise((r) => setTimeout(r, 0)));
  const startImport = async () => {
    act(() => hook.start());
    await tick();
    return posted.findLast((m) => m.type === P.START)!.nonce as string;
  };

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    clearImportedAudits();
    posted.length = 0;
    window.addEventListener("message", spy);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    const Probe = () => {
      hook = useApasImport();
      return null;
    };
    act(() => root.render(createElement(Probe)));
    fromExt({ type: P.READY, version: "1.0.0" });
    expect(hook.state.phase).toBe("ready");
  });
  afterEach(() => {
    window.removeEventListener("message", spy);
    act(() => root.unmount());
    container.remove();
    clearImportedAudits();
  });

  it("cancel leaves waiting, keeps the held reports and tells the extension", async () => {
    addImportedAudit(fakeAudit);
    const nonce = await startImport();
    expect(hook.state.phase).toBe("waiting");
    act(() => hook.cancel());
    await tick();
    expect(hook.state.phase).toBe("ready");
    expect(held()).toBe(1);
    expect(posted.findLast((m) => m.type === P.CANCEL)).toMatchObject({ nonce });
    // a late report for the cancelled import is ignored (no nonce held), so it is never acknowledged
    fromExt({ type: P.REPORT, nonce, report: { html: "<html></html>", url: `${P.APAS_ORIGIN}/x`, title: "", capturedAt: "" } });
    await tick();
    expect(hook.state.phase).toBe("ready");
    expect(posted.some((m) => m.type === P.RECEIVED)).toBe(false);
  });

  it("cancel does nothing outside the waiting state; discard still clears every held report", async () => {
    addImportedAudit(fakeAudit);
    act(() => hook.cancel());
    expect(hook.state.phase).toBe("ready");
    expect(posted.some((m) => m.type === P.CANCEL)).toBe(false);
    expect(held()).toBe(1);
    act(() => hook.discard());
    expect(held()).toBe(0);
  });

  it("acknowledges a report for the held nonce, once", async () => {
    const nonce = await startImport();
    const report = { html: "<html>x</html>", url: `${P.APAS_ORIGIN}/selfservice/audit/read.html`, title: "t", capturedAt: "now" };
    fromExt({ type: P.REPORT, nonce, report });
    await tick();
    expect(hook.state.phase).toBe("received");
    expect(posted.filter((m) => m.type === P.RECEIVED)).toEqual([{ source: P.PAGE_SOURCE, type: P.RECEIVED, nonce }]);
    fromExt({ type: P.REPORT, nonce, report }); // duplicate: nonce already spent
    await tick();
    expect(posted.filter((m) => m.type === P.RECEIVED)).toHaveLength(1);
  });

  it("doesn't acknowledge a report with the wrong nonce or a bad origin", async () => {
    const nonce = await startImport();
    const ok = { html: "<html>x</html>", url: `${P.APAS_ORIGIN}/a`, title: "", capturedAt: "" };
    fromExt({ type: P.REPORT, nonce: "f".repeat(32), report: ok });
    fromExt({ type: P.REPORT, nonce, report: { ...ok, url: "https://evil.example/" } });
    await tick();
    expect(posted.some((m) => m.type === P.RECEIVED)).toBe(false);
    expect(hook.state.phase).toBe("waiting");
  });

  it("a replaced or lost import ends the waiting state with a clear message", async () => {
    let nonce = await startImport();
    fromExt({ type: P.STATUS, nonce, status: "replaced" });
    expect(hook.state).toMatchObject({ phase: "error", message: expect.stringContaining("An import was started in another tab") });
    nonce = await startImport();
    fromExt({ type: P.STATUS, nonce, status: "lost" });
    expect(hook.state.phase).toBe("error");
  });

  it("asks whether the import is still pending when the tab regains focus, once APAS was opened", async () => {
    const nonce = await startImport();
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(posted.some((m) => m.type === P.CHECK)).toBe(false); // not opened yet: not-pending would be a race
    fromExt({ type: P.STATUS, nonce, status: "opened" });
    act(() => void window.dispatchEvent(new Event("focus")));
    await tick();
    expect(posted.findLast((m) => m.type === P.CHECK)).toMatchObject({ nonce });
    fromExt({ type: P.STATUS, nonce, status: "lost" });
    expect(hook.state.phase).toBe("error");
    posted.length = 0;
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(posted.some((m) => m.type === P.CHECK)).toBe(false); // nothing pending any more
  });

  it("an unavailable extension is an error while waiting and the not-installed state otherwise", async () => {
    await startImport();
    fromExt({ type: P.UNAVAILABLE });
    expect(hook.state).toMatchObject({ phase: "error", message: expect.stringContaining("updated or reloaded") });
    fromExt({ type: P.READY, version: "1.0.0" }); // error stays; only checking/missing go to ready
    fromExt({ type: P.UNAVAILABLE });
    expect(hook.state.phase).toBe("error");
  });

  it("unavailable before any import shows the not-installed state", () => {
    fromExt({ type: P.UNAVAILABLE });
    expect(hook.state.phase).toBe("missing");
  });
});
