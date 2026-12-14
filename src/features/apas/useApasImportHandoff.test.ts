// @vitest-environment happy-dom
import { createElement, act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, prefetch() {} }),
}));
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ApasAudit } from "@/domain/apas";
import {
  addImportedAudit,
  clearImportedAudits,
  useImportedAudit,
} from "./importedAudit";
import { APAS_PROTOCOL as P } from "./protocol";
import { useApasImport } from "./useApasImport";

// Cancel, acknowledgement, replaced/lost/unavailable handling in the hook (#194, #195, #196). Hadi's Claude.
const held = () => useImportedAudit.getState().audits.length;
const fakeAudit = {
  program: { code: "019627107", name: "CS" },
  requirements: [],
  courses: [],
} as unknown as ApasAudit;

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
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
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
    expect(posted.findLast((m) => m.type === P.CANCEL)).toMatchObject({
      nonce,
    });
    // a late report for the cancelled import is ignored (no nonce held), so it is never acknowledged
    fromExt({
      type: P.REPORT,
      nonce,
      report: {
        html: "<html></html>",
        url: `${P.APAS_ORIGIN}/x`,
        title: "",
        capturedAt: "",
      },
    });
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
    const report = {
      html: "<html>x</html>",
      url: `${P.APAS_ORIGIN}/selfservice/audit/read.html`,
      title: "t",
      capturedAt: "now",
    };
    fromExt({ type: P.REPORT, nonce, report });
    await tick();
    expect(hook.state.phase).toBe("received");
    expect(posted.filter((m) => m.type === P.RECEIVED)).toEqual([
      { source: P.PAGE_SOURCE, type: P.RECEIVED, nonce },
    ]);
    fromExt({ type: P.REPORT, nonce, report }); // duplicate: nonce already spent
    await tick();
    expect(posted.filter((m) => m.type === P.RECEIVED)).toHaveLength(1);
  });

  it("doesn't acknowledge a report with the wrong nonce or a bad origin", async () => {
    const nonce = await startImport();
    const ok = {
      html: "<html>x</html>",
      url: `${P.APAS_ORIGIN}/a`,
      title: "",
      capturedAt: "",
    };
    fromExt({ type: P.REPORT, nonce: "f".repeat(32), report: ok });
    fromExt({
      type: P.REPORT,
      nonce,
      report: { ...ok, url: "https://evil.example/" },
    });
    await tick();
    expect(posted.some((m) => m.type === P.RECEIVED)).toBe(false);
    expect(hook.state.phase).toBe("waiting");
  });

  it("a replaced or lost import ends the waiting state with a clear message", async () => {
    let nonce = await startImport();
    fromExt({ type: P.STATUS, nonce, status: "replaced" });
    expect(hook.state).toMatchObject({
      phase: "error",
      message: expect.stringContaining("An import was started in another tab"),
    });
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
    expect(hook.state).toMatchObject({
      phase: "error",
      message: expect.stringContaining("updated or reloaded"),
    });
    fromExt({ type: P.READY, version: "1.0.0" }); // error stays; only checking/missing go to ready
    fromExt({ type: P.UNAVAILABLE });
    expect(hook.state.phase).toBe("error");
  });

  it("unavailable before any import shows the not-installed state", () => {
    fromExt({ type: P.UNAVAILABLE });
    expect(hook.state.phase).toBe("missing");
  });

  describe("all-audits import (several reports in one import)", () => {
    const fixture = readFileSync(
      path.resolve(__dirname, "__fixtures__/apas-audit-fake.html"),
      "utf8",
    );
    // The same synthetic audit under three program codes: a degree, a second major and an honors program.
    const html = (code: string) =>
      fixture.replaceAll('dprog="0000000271"', `dprog="${code}"`);
    const rep = (code: string) => ({
      html: html(code),
      url: `${P.APAS_ORIGIN}/selfservice/audit/read.html?id=${code}`,
      title: "t",
      capturedAt: "now",
    });
    const acks = () => posted.filter((m) => m.type === P.RECEIVED).length;
    const keys = () => useImportedAudit.getState().audits.map((a) => a.key);

    it("holds all three reports of one import, acknowledges each, and keeps the nonce until the last", async () => {
      const nonce = await startImport();
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1019600271"),
        batch: { index: 1, total: 3 },
      });
      await tick();
      expect(hook.state).toMatchObject({
        phase: "received",
        batch: { index: 1, total: 3 },
      });
      expect(keys()).toHaveLength(1);
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1026400217"),
        batch: { index: 2, total: 3 },
      });
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1230100000"),
        batch: { index: 3, total: 3 },
      }); // same tick: none may be lost
      await tick();
      expect(keys()).toHaveLength(3);
      expect(acks()).toBe(3);
      expect(hook.state).toMatchObject({
        phase: "received",
        batch: { index: 3, total: 3 },
      });
      // the import is over: a fourth report with the old nonce is not accepted
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1019600271"),
        batch: { index: 4, total: 3 },
      });
      fromExt({ type: P.REPORT, nonce, report: rep("1019600271") });
      await tick();
      expect(acks()).toBe(3);
    });

    it("says which program several reports of a batch were for, and keeps only the newest", async () => {
      const nonce = await startImport();
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1019600271"),
        batch: { index: 1, total: 3 },
      });
      await tick();
      expect(hook.state).toMatchObject({ sameProgram: [] });
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1050307000"),
        batch: { index: 2, total: 3 },
      });
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1050307000"),
        batch: { index: 3, total: 3 },
      });
      await tick();
      expect(keys()).toHaveLength(2);
      expect(hook.state).toMatchObject({
        batch: { index: 3, total: 3 },
        sameProgram: [{ count: 2 }],
      });
      // a new import starts the count over
      const next = await startImport();
      fromExt({
        type: P.REPORT,
        nonce: next,
        report: rep("1019600271"),
        batch: { index: 1, total: 2 },
      });
      await tick();
      expect(hook.state).toMatchObject({ sameProgram: [] });
    });

    it("notes only the latest import's repeats and older-kept reports, and a rerun keeps three held", async () => {
      const prep = (code: string, on: string) => {
        const r = rep(code);
        return {
          ...r,
          html: r.html.replace(
            /Prepared On[\s\S]{0,200}?\d{1,2}\/\d{1,2}\/\d{4}[^<]*/i,
            (m) => m.replace(/\d{1,2}\/\d{1,2}\/\d{4}[^<]*$/, on),
          ),
        };
      };
      const n1 = await startImport();
      for (const [i, code] of [
        "1019600271",
        "1026400217",
        "1050307000",
        "1050307000",
      ].entries())
        fromExt({
          type: P.REPORT,
          nonce: n1,
          report: prep(code, "12/13/2026 06:00 PM"),
          batch: { index: i + 1, total: 4 },
        });
      await tick();
      expect(hook.state).toMatchObject({
        sameProgram: [{ count: 2 }],
        keptNewer: [],
      });
      expect(keys()).toHaveLength(3);
      const n2 = await startImport();
      for (const [i, code] of [
        "1019600271",
        "1026400217",
        "1050307000",
        "1050307000",
      ].entries())
        fromExt({
          type: P.REPORT,
          nonce: n2,
          report: prep(code, "12/14/2026 09:00 AM"),
          batch: { index: i + 1, total: 4 },
        });
      await tick();
      expect(keys()).toHaveLength(3);
      expect(hook.state).toMatchObject({ sameProgram: [{ count: 2 }] }); // not 4
      expect((hook.state as { replaced: string[] }).replaced).toHaveLength(3);
      // a manually re-sent older report is not taken, and the page is told
      const n3 = await startImport();
      fromExt({
        type: P.REPORT,
        nonce: n3,
        report: prep("1019600271", "12/01/2026 09:00 AM"),
      });
      await tick();
      expect(keys()).toHaveLength(3);
      expect(hook.state).toMatchObject({
        sameProgram: [],
        keptNewer: [{ preparedOn: "12/14/2026 09:00 AM" }],
      });
    });

    it("an older repeat later in the same run isn't reported as a report you'd already added", async () => {
      const prep = (code: string, on: string) => {
        const r = rep(code);
        return {
          ...r,
          html: r.html.replace(
            /Prepared On[\s\S]{0,200}?\d{1,2}\/\d{1,2}\/\d{4}[^<]*/i,
            (m) => m.replace(/\d{1,2}\/\d{1,2}\/\d{4}[^<]*$/, on),
          ),
        };
      };
      clearImportedAudits();
      const n = await startImport();
      fromExt({
        type: P.REPORT,
        nonce: n,
        report: prep("1050307000", "12/14/2026 09:00 AM"),
        batch: { index: 1, total: 2 },
      });
      fromExt({
        type: P.REPORT,
        nonce: n,
        report: prep("1050307000", "12/13/2026 09:00 AM"),
        batch: { index: 2, total: 2 },
      });
      await tick();
      expect(keys()).toHaveLength(1);
      expect(hook.state).toMatchObject({
        sameProgram: [{ count: 2 }],
        keptNewer: [],
      });
    });

    it("ignores a repeated, skipped or differently sized report in the middle of a batch (no ack)", async () => {
      const nonce = await startImport();
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1019600271"),
        batch: { index: 1, total: 3 },
      });
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1019600271"),
        batch: { index: 1, total: 3 },
      }); // repeat
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1230100000"),
        batch: { index: 3, total: 3 },
      }); // skipped one
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1230100000"),
        batch: { index: 2, total: 5 },
      }); // other total
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1230100000"),
        batch: { index: 0, total: 3 },
      }); // invalid
      await tick();
      expect(acks()).toBe(1);
      expect(keys()).toHaveLength(1);
    });

    it("a stopped batch ends in the error state, says how many arrived, and keeps them", async () => {
      const nonce = await startImport();
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1019600271"),
        batch: { index: 1, total: 3 },
      });
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1026400217"),
        batch: { index: 2, total: 3 },
      });
      await tick();
      fromExt({ type: P.STATUS, nonce, status: "stopped" });
      expect(hook.state).toMatchObject({
        phase: "error",
        message: expect.stringContaining("2 of 3 reports arrived and are kept"),
      });
      expect(keys()).toHaveLength(2);
    });

    it("Stop waiting leaves a batch that is still coming, keeps what arrived and tells the extension", async () => {
      const nonce = await startImport();
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1019600271"),
        batch: { index: 1, total: 3 },
      });
      await tick();
      act(() => hook.cancel());
      await tick();
      expect(hook.state.phase).toBe("ready");
      expect(keys()).toHaveLength(1);
      expect(posted.findLast((m) => m.type === P.CANCEL)).toMatchObject({
        nonce,
      });
      fromExt({
        type: P.REPORT,
        nonce,
        report: rep("1230100000"),
        batch: { index: 2, total: 3 },
      });
      await tick();
      expect(acks()).toBe(1);
    });

    it("a single report (no batch) still ends the import and is held", async () => {
      const nonce = await startImport();
      fromExt({ type: P.REPORT, nonce, report: rep("1019600271") });
      await tick();
      expect(hook.state).toMatchObject({ phase: "received", batch: null });
      expect(keys()).toHaveLength(1);
    });
  });
});
