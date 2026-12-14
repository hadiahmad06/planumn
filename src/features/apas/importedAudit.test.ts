// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, prefetch() {} }),
}));
import type { User } from "@supabase/supabase-js";
import type { ApasAudit } from "@/domain/apas";
import { useAuthStore } from "@/features/auth/useAuth";
import {
  addImportedAudit,
  clearImportedAudits,
  importedAuditFor,
  removeImportedAudit,
  useImportedAudit,
} from "./importedAudit";
import { ApasImport, HeldReports } from "./ApasImport";
import { ParsedAudit } from "./ParsedAudit";
import { parseApasHtml } from "./parseReport";
import { APAS_PROTOCOL } from "./protocol";
import { useApasImport } from "./useApasImport";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// Synthetic fixture; never a real report. Its program code (0000000271) maps to no planu.mn program.
const html = readFileSync(
  path.resolve(__dirname, "__fixtures__/apas-audit-fake.html"),
  "utf8",
);
const audit = parseApasHtml(html)!;
// Two more synthetic reports for the same student: a major (CS B.S., 019627107) and a minor
// (Accounting, 0004MIN02), as APAS shows one program per report.
const major: ApasAudit = {
  ...audit,
  program: { code: "1019600271", title: "Computer Science BSCompSc" },
};
const minor: ApasAudit = {
  ...audit,
  program: { code: "2000400000", title: "Accounting Minor" },
  courses: audit.courses.slice(0, 3),
};
const held = () => useImportedAudit.getState().audits;
const keys = () => held().map((a) => a.key);
const user = (id: string) => ({ id }) as User;
const signedIn = (u: User | null) =>
  useAuthStore.setState({ user: u, loading: false, error: null });

beforeEach(() => {
  useAuthStore.setState({ user: null, loading: true, error: null });
  clearImportedAudits();
});

describe("several imported audits, one per program (B1 multi-audit)", () => {
  it("holds a major's and a minor's report side by side, keyed by their planu.mn programs", () => {
    addImportedAudit(major);
    addImportedAudit(minor);
    expect(keys()).toEqual(["019627107", "0004MIN02"]);
    expect(importedAuditFor(held(), "019627107")).toBe(major);
    expect(importedAuditFor(held(), "0004MIN02")).toBe(minor);
    expect(importedAuditFor(held(), "026421707")).toBeNull();
  });

  it("replaces the report for a program imported again, in its place", () => {
    addImportedAudit(major);
    addImportedAudit(minor);
    const newer = { ...major, preparedOn: "12/20/2026 04:30 PM" };
    addImportedAudit(newer);
    expect(keys()).toEqual(["019627107", "0004MIN02"]);
    expect(importedAuditFor(held(), "019627107")).toBe(newer);
  });

  const prog = (
    code: string,
    title: string,
    preparedOn: string | null,
  ): ApasAudit => ({
    ...audit,
    program: { code, title },
    preparedOn,
  });

  it("a rerun of the same four-report import holds three reports, each the newer one, in the same order", () => {
    const batch = (on: string) => [
      prog("1019600271", "Computer Science BSCompSc", on),
      prog("1026400217", "Electrical Engineering BEE", on),
      prog("1050307000", "University Honors Program", on),
      prog("1050307000", "University Honors Program", on),
    ];
    batch("12/13/2026 06:00 PM").forEach((a) => addImportedAudit(a));
    const before = keys();
    expect(before).toHaveLength(3);
    const second = batch("12/14/2026 09:00 AM");
    second.forEach((a) => addImportedAudit(a));
    expect(keys()).toEqual(before);
    expect(held().map((h) => h.audit.preparedOn)).toEqual(
      Array(3).fill("12/14/2026 09:00 AM"),
    );
    expect(held()[0].audit).toBe(second[0]);
    expect(held()[2].audit).toBe(second[3]);
  });

  it("keeps the held report when an older one for the same program arrives, and says which", () => {
    const newer = prog(
      "1019600271",
      "Computer Science BSCompSc",
      "12/13/2026 06:00 PM",
    );
    const older = prog(
      "1019600271",
      "Computer Science BSCompSc",
      "12/13/2026 09:00 AM",
    );
    expect(addImportedAudit(newer)).toEqual({
      replaced: null,
      keptNewer: null,
    });
    const kept = addImportedAudit(older).keptNewer;
    expect(kept?.audit).toBe(newer);
    expect(held()).toHaveLength(1);
    expect(held()[0].audit).toBe(newer);
  });

  it("equal or unreadable dates: the incoming report replaces the held one", () => {
    const a = prog(
      "1019600271",
      "Computer Science BSCompSc",
      "12/13/2026 06:00 PM",
    );
    const b = prog(
      "1019600271",
      "Computer Science BSCompSc",
      "12/13/2026 06:00 PM",
    );
    const c = prog("1019600271", "Computer Science BSCompSc", null);
    addImportedAudit(a);
    expect(addImportedAudit(b).replaced?.audit).toBe(a);
    expect(held()[0].audit).toBe(b);
    expect(addImportedAudit(c).keptNewer).toBeNull();
    expect(held()[0].audit).toBe(c);
  });

  it("keys a report with no planu.mn program by its APAS code, and never pairs it with a program", () => {
    addImportedAudit(audit);
    addImportedAudit(major);
    expect(keys()).toEqual(["apas:0000000271", "019627107"]);
    expect(held()[0].programId).toBeNull();
  });
});

it("removes one report and leaves the others (L17)", () => {
  addImportedAudit(major);
  addImportedAudit(minor);
  removeImportedAudit("019627107");
  expect(keys()).toEqual(["0004MIN02"]);
  removeImportedAudit("nope");
  expect(keys()).toEqual(["0004MIN02"]);
});

it("each held report has its own Remove button (L17)", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  addImportedAudit(major);
  addImportedAudit(minor);
  const Held = () =>
    createElement(HeldReports, { held: useImportedAudit((s) => s.audits) });
  act(() => root.render(createElement(Held)));
  const buttons = [...container.querySelectorAll("button")].filter(
    (b) => b.textContent === "Remove",
  );
  expect(buttons).toHaveLength(2);
  act(() => buttons[0].click());
  expect(keys()).toEqual(["0004MIN02"]);
  expect(container.querySelectorAll("li")).toHaveLength(1);
  act(() => root.unmount());
  container.remove();
});

it("re-sending byte-identical HTML after removing the received report is held again (L17)", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const fromExt = (data: object) =>
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { source: APAS_PROTOCOL.EXTENSION_SOURCE, ...data },
          origin: window.location.origin,
          source: window as unknown as MessageEventSource,
        }),
      );
    });
  act(() => root.render(createElement(ApasImport)));
  fromExt({ type: APAS_PROTOCOL.READY, version: "1" });
  for (let round = 0; round < 2; round++) {
    let nonce = "";
    const onStart = (e: MessageEvent) => {
      if (e.data?.type === APAS_PROTOCOL.START) nonce = e.data.nonce;
    };
    window.addEventListener("message", onStart);
    const btn = [...container.querySelectorAll("button")].find((b) =>
      /Import from APAS|Add another report/.test(b.textContent ?? ""),
    )!;
    act(() => btn.click());
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    window.removeEventListener("message", onStart);
    fromExt({
      type: APAS_PROTOCOL.REPORT,
      nonce,
      report: {
        html,
        url: "https://umn.uachieve.com/audit",
        title: "APAS",
        capturedAt: "2026-12-07T00:00:00Z",
      },
    });
    expect(keys()).toEqual(["apas:0000000271"]);
    const remove = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Remove",
    )!;
    act(() => remove.click());
    expect(keys()).toEqual([]);
    const discard = [...container.querySelectorAll("button")].find((b) =>
      /^Discard report/.test(b.textContent ?? ""),
    )!;
    act(() => discard.click());
  }
  act(() => root.unmount());
  container.remove();
});

describe("Discard while the page looks for the extension (L17)", () => {
  let container: HTMLElement;
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("clears the reports but doesn't claim the extension is ready", async () => {
    let hook!: ReturnType<typeof useApasImport>;
    const Probe = () => {
      hook = useApasImport();
      return null;
    };
    act(() => root.render(createElement(Probe)));
    addImportedAudit(major);
    expect(hook.state.phase).toBe("checking");
    act(() => hook.discard());
    expect(held()).toEqual([]);
    expect(hook.state.phase).toBe("checking");
    await act(async () => new Promise((r) => setTimeout(r, 1700)));
    expect(hook.state.phase).toBe("missing");
    act(() => hook.discard());
    expect(hook.state.phase).toBe("missing");
  });
});

describe("imported audits and the signed-in account (review fix, #89)", () => {
  const holdTwo = () => {
    addImportedAudit(major);
    addImportedAudit(minor);
  };

  it("clears every report on sign-out, so the next account never sees them (A → sign-out → B)", () => {
    signedIn(user("A"));
    holdTwo();
    signedIn(null);
    expect(held()).toEqual([]);
    signedIn(user("B"));
    expect(held()).toEqual([]);
  });

  it("clears when the account switches without a sign-out in between", () => {
    signedIn(user("A"));
    holdTwo();
    signedIn(user("B"));
    expect(held()).toEqual([]);
  });

  it("clears when a guest's reports are followed by a sign-in", () => {
    signedIn(null);
    holdTwo();
    signedIn(user("B"));
    expect(held()).toEqual([]);
  });

  it("keeps them when auth only finishes loading, or the same user's session refreshes", () => {
    holdTwo();
    signedIn(user("A")); // loading → A: who was already signed in, not a change
    expect(keys()).toEqual(["019627107", "0004MIN02"]);
    signedIn(user("A")); // token refresh
    expect(keys()).toEqual(["019627107", "0004MIN02"]);
  });
});

describe("failed or new imports keep the held audits (L17)", () => {
  let container: HTMLElement;
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("a parsed report joins the reports already held", () => {
    addImportedAudit(major);
    act(() => root.render(createElement(ParsedAudit, { html })));
    expect(keys()).toEqual(["019627107", "apas:0000000271"]);
  });

  it("with several held reports the student picks which one is shown", () => {
    addImportedAudit(major);
    addImportedAudit(minor);
    let key: string | null = "0004MIN02";
    const show = () =>
      act(() =>
        root.render(
          createElement(ParsedAudit, {
            html,
            held: held(),
            viewKey: key,
            onView: (k: string) => (key = k),
          }),
        ),
      );
    show();
    const radios = () => [
      ...container.querySelectorAll<HTMLElement>('[role="radio"]'),
    ];
    expect(
      container
        .querySelector('[role="radiogroup"]')
        ?.getAttribute("aria-label"),
    ).toBe("Report to view");
    expect(
      radios()
        .slice(0, 2)
        .map((r) => r.textContent),
    ).toEqual(["Computer Science BSCompSc", "Accounting Minor"]);
    expect(container.querySelector("dd")?.textContent).toContain(
      "Accounting Minor",
    );
    act(() => radios()[0].click());
    expect(key).toBe("019627107");
    show();
    expect(container.querySelector("dd")?.textContent).toContain(
      "Computer Science BSCompSc",
    );
  });

  it("a single held report shows no picker", () => {
    act(() =>
      root.render(
        createElement(ParsedAudit, {
          html,
          held: held(),
          viewKey: null,
          onView: () => {},
        }),
      ),
    );
    expect(container.querySelector('[role="radiogroup"]')).toBeNull();
  });

  it("a page that isn't an audit keeps the held reports (L17)", () => {
    addImportedAudit(major);
    addImportedAudit(minor);
    act(() =>
      root.render(
        createElement(ParsedAudit, {
          html: "<html><body><h1>Request an APAS</h1></body></html>",
        }),
      ),
    );
    expect(keys()).toEqual(["019627107", "0004MIN02"]);
  });

  it("starting another import keeps the held reports; a cancelled import keeps them and Discard clears them all", async () => {
    let hook!: ReturnType<typeof useApasImport>;
    const Probe = () => {
      hook = useApasImport();
      return null;
    };
    act(() => root.render(createElement(Probe)));

    let nonce = "";
    const onStart = (e: MessageEvent) => {
      if (e.data?.type === APAS_PROTOCOL.START) nonce = e.data.nonce;
    };
    window.addEventListener("message", onStart);
    addImportedAudit(major);
    act(() => hook.start());
    expect(keys()).toEqual(["019627107"]);
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    window.removeEventListener("message", onStart);
    expect(nonce).not.toBe("");

    addImportedAudit(minor);
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            source: APAS_PROTOCOL.EXTENSION_SOURCE,
            type: APAS_PROTOCOL.STATUS,
            nonce,
            status: "cancelled",
          },
          origin: window.location.origin,
          source: window as unknown as MessageEventSource,
        }),
      );
    });
    expect(hook.state.phase).toBe("error");
    expect(keys()).toEqual(["019627107", "0004MIN02"]); // L17: a failed import keeps the reports held

    addImportedAudit(major);
    addImportedAudit(minor);
    act(() => hook.discard());
    expect(held()).toEqual([]);
  });
});
