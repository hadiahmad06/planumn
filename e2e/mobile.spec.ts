import { card, COURSES, expect, freshTerms, label, openSeeded, PROGRAM, seededPlan, semester, test, throwTestError } from "./fixtures";
import { hitSize } from "./hitArea";
import { heavy1, MATH_MINOR, openHeavy, seedDisplaySettings, stubHeavy } from "./ui-audit/fixtures";
import { hitOverlaps, isCoarse, openEditorWithSlot, smallText, sweepEditor, undersized } from "./targetSizes";

/** A3 smoke test, mobile viewport (Hadi's Claude, 2026-11-22). Runs in the "mobile" project (Pixel 7). */

const [fall, spring] = freshTerms();

test("mobile: the rail section and the schedule render", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));

  // No side rail below 768px; requirements are a collapsible section above the schedule.
  await expect(page.getByRole("complementary")).toHaveCount(0);
  const toggle = page.getByRole("button", { name: /^Requirements/ });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("heading", { name: PROGRAM.name })).toBeVisible();
  await expect(page.getByText("Lower division core")).toBeVisible();

  // Schedule: one column per year row, with the seeded course and an empty semester.
  await expect(semester(page, fall)).toBeVisible();
  await expect(card(page, fall, COURSES.csci2041)).toBeVisible();
  await expect(semester(page, spring).getByText("Add from search or Requirements")).toBeVisible();
  await expect(page.getByRole("button", { name: `Select ${label(spring)}: + and Enter add courses here` })).toBeVisible();
});

test("mobile: the error page fits the screen and keeps its actions", async ({ stubbed: page }) => {
  // L6 (Hadi's Claude, 2026-11-22).
  await page.goto("/info/error-check");
  const alert = page.getByRole("alert", { name: "This page hit a snag" });
  await throwTestError(page, alert);
  await expect(alert.getByRole("heading", { name: "This page hit a snag" })).toBeVisible();
  await expect(alert.getByRole("button", { name: "Try again" })).toBeInViewport();
  await expect(alert.getByRole("link", { name: "Go to the home page" })).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

/**
 * #279 diagnostics (Hadi's Claude, 2026-12-15). The workload tip's second tap has failed to close it a few times under heavy
 * machine load and never solo; it could not be reproduced (80 runs x 10 workers + 8 CPU hogs, and 225 taps under 1x/6x/20x CDP CPU
 * throttling), so the cause is unknown. `watchTip` logs what the page saw (pointer, touch, click, focus events and every change of the
 * tip's open state, with timestamps), and `tipDiagnostics` returns it with the open state and activeElement, so the next failure explains itself.
 * The assertions are unchanged: nothing here retries, skips or loosens them.
 */
async function watchTip(page: import("@playwright/test").Page, tip: import("@playwright/test").Locator) {
  await tip.evaluate((el) => {
    const log: string[] = [];
    (window as unknown as { __tipLog: string[] }).__tipLog = log;
    const t0 = performance.now();
    const note = (what: string) => log.push(`${Math.round(performance.now() - t0)}ms ${what}`);
    const name = (n: EventTarget | null) => (n instanceof Element ? `${n.tagName.toLowerCase()}${n.hasAttribute("data-info-tip") ? "[tip]" : ""}${n.closest("[role=status]") ? "[popup]" : ""}` : String(n));
    for (const type of ["touchstart", "touchend", "pointerdown", "pointerup", "pointercancel", "click", "focusin", "focusout"])
      document.addEventListener(type, (e) => note(`${type} ${(e as PointerEvent).pointerType ?? ""} -> ${name(e.target)}${e.defaultPrevented ? " (prevented)" : ""}`), true);
    new MutationObserver((ms) => {
      for (const m of ms) if (m.type === "attributes") note(`aria-expanded=${(m.target as Element).getAttribute("aria-expanded")}`);
      note(`popups in DOM: ${document.querySelectorAll("[role=status][data-radix-popper-content-wrapper], [data-radix-popper-content-wrapper] [role=status]").length}`);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-expanded"] });
    note(`start expanded=${el.getAttribute("aria-expanded")}`);
  });
}

async function tipDiagnostics(page: import("@playwright/test").Page) {
  const d = await page
    .evaluate((sel) => {
      const el = document.querySelector<HTMLElement>(sel);
      const a = document.activeElement;
      return {
        expanded: el?.getAttribute("aria-expanded") ?? "(tip not in DOM)",
        tips: document.querySelectorAll("[data-info-tip]").length,
        popups: document.querySelectorAll("[role=status]").length,
        activeElement: a ? `${a.tagName.toLowerCase()} ${a.getAttribute("aria-label") ?? a.textContent?.slice(0, 30) ?? ""}` : "none",
        events: (window as unknown as { __tipLog?: string[] }).__tipLog ?? [],
      };
    }, "[data-info-tip]")
    .catch((e) => ({ error: String(e) }));
  return JSON.stringify(d, null, 1);
}

test("mobile: a semester's workload tip opens on tap and closes on a second tap (touch, no hover)", async ({ stubbed: page }) => {
  // L16 (Hadi's Claude, 2026-12-07): info/warning tooltips used to be hover-only `title=`s.
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  const tip = semester(page, fall).locator("[data-info-tip]").first();
  await expect(tip).toBeVisible();
  await watchTip(page, tip);
  await expect(tip).toHaveAttribute("aria-expanded", "false");
  await tip.tap();
  await expect(tip).toHaveAttribute("aria-expanded", "true");
  const popup = page.getByRole("status").filter({ hasText: /A rough signal from past grades|No workload rating/ });
  await expect(popup).toBeVisible();
  await expect(popup).toBeInViewport();
  await tip.tap();
  try {
    await expect(popup).toHaveCount(0);
  } catch (error) {
    const diagnostics = await tipDiagnostics(page);
    await test.info().attach("workload-tip-diagnostics", { body: diagnostics, contentType: "application/json" });
    throw new Error(`#279: the workload tip did not close on the second tap. What the page saw:\n${diagnostics}\n\n${error instanceof Error ? error.message : error}`, { cause: error });
  }
  // Tapping elsewhere also dismisses it.
  await tip.tap();
  await expect(popup).toBeVisible();
  await page.touchscreen.tap(2, 2);
  await expect(popup).toHaveCount(0);
});

// 812x375 is phone landscape (#176): the desktop sidebar layout, but short, so the header is compact like a phone's (More menu).
for (const [width, height] of [[320, 812], [375, 812], [414, 812], [812, 375]]) {
  test(`mobile: every plan action fits at ${width}x${height} without sideways scroll (#147, #176)`, async ({ stubbed: page }) => {
    await page.setViewportSize({ width, height });
    await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
    const actions = page.getByRole("group", { name: "Plan actions" });
    const status = page.getByRole("group", { name: "Plan status" });
    // The title gets its own full row on phones: wide enough to read, and Autofill sits below it (#209 review).
    const title = (await page.getByRole("textbox", { name: "Plan title" }).boundingBox())!;
    if (width < 768) expect(title.width).toBeGreaterThan(width * 0.6);
    const autofill = (await page.getByRole("button", { name: "Autofill my plan" }).boundingBox())!;
    if (width < 768) expect(autofill.y).toBeGreaterThanOrEqual(title.y + title.height);
    await expect(actions).toBeVisible();
    // Narrow (< 768px) or short (< 560px) windows keep Export PDF and Catalog updates in the "More" menu.
    const phone = width < 768 || height < 560;
    const targets = [
      actions.getByRole("button", { name: "Autofill my plan" }),
      actions.getByRole("button", { name: "Share snapshot" }),
      ...(phone
        ? [actions.getByRole("button", { name: "More plan actions" })]
        : [actions.getByRole("button", { name: "Export PDF" }), status.getByRole("button", { name: "Catalog updates" })]),
      status.getByRole("button", { name: /\/120 cr/ }),
      status.getByRole("button", { name: "View" }),
    ];
    for (const t of targets) {
      await expect(t).toBeInViewport({ ratio: 1 });
      const box = await t.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(24);
    }
    if (phone) {
      await actions.getByRole("button", { name: "More plan actions" }).click();
      await expect(page.getByRole("menuitem", { name: "Export PDF" })).toBeVisible();
      await page.getByRole("menuitem", { name: "Catalog updates" }).click();
      await expect(page.getByRole("dialog", { name: "Catalog updates" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(actions.getByRole("button", { name: "More plan actions" })).toBeFocused();
    }
    const m = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth,
      view: window.innerWidth,
      main: document.querySelector("main")!.scrollWidth - document.querySelector("main")!.clientWidth,
    }));
    expect(m.doc).toBe(m.view);
    expect(m.main).toBeLessThanOrEqual(0);
  });
}

test("mobile: tapping a low search result opens its semester picker in view", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  await page.getByRole("combobox", { name: "Search courses" }).fill("CSCI");
  const options = page.getByRole("option");
  await expect(options.first()).toBeVisible();
  const last = options.last();
  await last.scrollIntoViewIfNeeded();
  const name = (await last.locator("span").first().textContent())!;
  await last.tap();
  const picker = page.getByRole("group", { name: `Add ${name} to which semester?` });
  await expect(picker).toBeVisible();
  await expect(picker).toBeInViewport({ ratio: 1 });
  await expect(picker.getByText(`Add ${name} to…`)).toBeVisible();
});

for (const closeWith of ["Escape", "tap outside"] as const) {
  test(`mobile: adding from the picker then closing the dropdown (${closeWith}) keeps the editor (#168)`, async ({ stubbed: page }) => {
    // Hadi's Claude, 2026-12-08.
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/plan/new");
    const search = page.getByRole("combobox", { name: "Search courses" });
    await search.fill(COURSES.csci2041.code);
    const option = page.getByRole("option").first();
    await expect(option).toBeVisible();
    await option.tap();
    const picker = page.getByRole("group", { name: /^Add .* to which semester\?$/ });
    await expect(picker).toBeVisible();
    await picker.getByRole("button").first().tap();
    await expect(picker.getByRole("status")).toContainText("Added to");
    if (closeWith === "Escape") await page.keyboard.press("Escape");
    else await page.touchscreen.tap(5, 600); // below the dropdown (max-h 60vh), over the editor
    await expect(page.getByRole("option")).toHaveCount(0);
    await expect(page.getByText("The plan could not be displayed")).toHaveCount(0);
    await expect(search).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("mobile: a course card's warning icon has a tap target of at least 24x24 (WCAG 2.5.8)", async ({ stubbed: page }) => {
  // CSCI 2041 has a fall-only offering history in the stub, so a spring placement carries a warning.
  await openSeeded(page, seededPlan({ [spring]: [COURSES.csci2041.id] }));
  const tip = semester(page, spring).locator("[data-info-tip]").filter({ hasText: /hasn't run in Spring/ });
  await expect(tip).toBeVisible();
  const box = await tip.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(24);
  expect(box!.height).toBeGreaterThanOrEqual(24);
});

test("mobile: every control in the requirements rail passes WCAG 2.5.8 target size (size, or spacing) (#188)", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  await page.getByRole("button", { name: /^Requirements/ }).click();
  const rail = page.locator("main section").first();
  for (const toggle of await rail.locator('button[aria-expanded="false"]').all()) if (await toggle.isVisible()) await toggle.click();
  await page.keyboard.press("Escape"); // the program picker is also an aria-expanded trigger: close it so its popover is not measured as part of the rail

  const failures = await page.evaluate(() => {
    const root = document.querySelector("main section")!;
    const controls = [...root.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea")].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && e.getAttribute("aria-hidden") !== "true" && e.tabIndex >= 0;
    });
    // The tappable box: where elementFromPoint says this control (or its label) answers, around its own box. Includes ::before hit areas.
    const hitBox = (e: HTMLElement) => {
      const r = e.getBoundingClientRect();
      const label = e.closest("label");
      let l = 1e9, t = 1e9, rt = -1e9, b = -1e9;
      for (let y = Math.floor(r.top) - 14; y <= Math.ceil(r.bottom) + 14; y++)
        for (let x = Math.floor(r.left) - 14; x <= Math.ceil(r.right) + 14; x++) {
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
          const hit = document.elementFromPoint(x + 0.5, y + 0.5);
          if (hit && (e.contains(hit) || label?.contains(hit))) [l, t, rt, b] = [Math.min(l, x), Math.min(t, y), Math.max(rt, x + 1), Math.max(b, y + 1)];
        }
      return { l: l + scrollX, t: t + scrollY, r: rt + scrollX, b: b + scrollY };
    };
    const boxes = controls.map((e) => {
      e.scrollIntoView({ block: "center" });
      return { name: (e.getAttribute("aria-label") ?? e.textContent ?? "").trim().slice(0, 40), ...hitBox(e) };
    });
    const small = (x: (typeof boxes)[number]) => x.r - x.l < 24 || x.b - x.t < 24;
    const centre = (x: (typeof boxes)[number]) => ({ x: (x.l + x.r) / 2, y: (x.t + x.b) / 2 });
    return boxes
      .filter((x) => {
        if (x.r < x.l || !small(x)) return false; // not probed, or big enough
        const c = centre(x);
        // Spacing exception: a 24px circle on it touches no other target (or, for an undersized one, its circle).
        return boxes.some((o) => {
          if (o === x || o.r < o.l) return false;
          if (small(o)) return Math.hypot(centre(o).x - c.x, centre(o).y - c.y) < 24;
          return Math.hypot(Math.max(o.l - c.x, 0, c.x - o.r), Math.max(o.t - c.y, 0, c.y - o.b)) < 12;
        });
      })
      .map((x) => `${x.name}: ${Math.round(x.r - x.l)}x${Math.round(x.b - x.t)}`);
  });
  expect(failures).toEqual([]);
});

test.describe("phone 375x667, long plan scrolled to the bottom", () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  test("mobile: Plan check is reachable from the More menu and opens its popup in view (UI audit, kind B)", async ({ stubbed: page }) => {
    // Hadi's Claude, 2026-12-14: the Plan check chip scrolls away with the content; More used to offer only requirements and View.
    const fx = await heavy1();
    await openHeavy(page, fx);
    const main = page.locator("main");
    await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(page.locator("[data-plan-header]")).toHaveAttribute("data-stuck", "true");
    const chip = page.getByRole("button", { name: /^Plan check/ });
    await expect(chip).not.toBeInViewport();
    await page.getByRole("button", { name: "More plan actions" }).tap();
    await page.getByRole("menuitem", { name: "Plan check" }).tap();
    const popup = page.getByRole("dialog");
    await expect(popup).toBeVisible();
    await expect(popup.getByRole("heading", { name: "Plan check" })).toBeVisible();
    const r = await popup.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, vw: window.innerWidth, vh: window.innerHeight };
    });
    expect(r.left).toBeGreaterThanOrEqual(0);
    expect(r.top).toBeGreaterThanOrEqual(0);
    expect(r.right).toBeLessThanOrEqual(r.vw);
    expect(r.bottom).toBeLessThanOrEqual(r.vh);
    // Escape closes it and focus returns to the chip.
    await page.keyboard.press("Escape");
    await expect(popup).toHaveCount(0);
    await expect(chip).toBeFocused();
  });
});

test("mobile: small rail controls take a 44px tap and the tools start collapsed (#267 R1, R3; #271 Q1, Q2)", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  await page.getByRole("button", { name: /^Requirements/ }).click();
  const toggles = ["Double-dip finder", "Liberal Education coverage", "Prerequisite chain", "Minor finder"].map((name) =>
    page.getByRole("region", { name }).getByRole("button", { name: new RegExp(`^${name === "Liberal Education coverage" ? "Liberal Education" : name}`) }),
  );
  for (const t of toggles) await expect(t).toHaveAttribute("aria-expanded", "false");
  const controls = [
    page.getByRole("checkbox", { name: "Hide completed requirements" }),
    page.getByRole("button", { name: `Remove ${PROGRAM.name}` }),
    page.getByRole("button", { name: new RegExp(`^${PROGRAM.name}`) }),
    page.getByRole("group", { name: "Planning tools" }).getByRole("button", { name: "Find a minor" }),
    ...toggles,
  ];
  for (const c of controls) {
    const { w, h, coarse } = await hitSize(c);
    expect(coarse, "the mobile project is a touch device").toBe(true);
    expect(Math.min(w, h), `${await c.evaluate((e) => e.getAttribute("aria-label") ?? (e.textContent?.slice(0, 30) || e.outerHTML.slice(0, 60)))}: ${w}x${h}`).toBeGreaterThanOrEqual(44);
  }
});

/** Every `hit-area` / `hit-row` control in the page's main area: its own box (centre, top and bottom edges) must hit the control, and the 15px around its centre (inside a 44px target) must never hit a different control. */
async function railOverlaps(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const main = document.querySelector("main") ?? document.body;
    const controls = [...main.querySelectorAll<HTMLElement>('[class~="hit-area"],[class~="hit-row"]')].filter((el) => {
      const cs = getComputedStyle(el);
      return cs.display !== "none" && cs.visibility === "visible" && el.getClientRects().length > 0 && !el.closest("[aria-hidden=true]");
    });
    const name = (el: HTMLElement) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40);
    let checked = 0;
    // And the promised 44x44 zones of two different controls never intersect (a tap in the overlap would be a coin toss).
    const zones = controls.map((el) => {
      const r = el.getClientRects()[0];
      const w = Math.max(r.width, 44), h = Math.max(r.height, 44);
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      return { el, x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 };
    });
    for (let i = 0; i < zones.length; i++)
      for (let j = i + 1; j < zones.length; j++) {
        const a = zones[i], b = zones[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        if (ox > 1 && oy > 1) out.push(`hit zones of "${name(a.el)}" and "${name(b.el)}" overlap by ${Math.round(ox)}x${Math.round(oy)}`);
      }
    const interactive = "button,a[href],input,select,textarea,label,summary,[role=button],[role=link],[role=checkbox]";
    for (const el of controls) {
      el.scrollIntoView({ block: "center" });
      const r = el.getClientRects()[0];
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      // The control's own box (centre and both edges) must hit the control; the 15px around its centre, which a 44px target
      // promises, may land on text but never on a different control.
      const own = [cy, r.top + 1.5, r.bottom - 1.5];
      for (const y of [...own, cy - 15, cy + 15]) {
        if (y < 60 || y > innerHeight - 1) continue; // under the sticky header or off screen
        const hit = document.elementFromPoint(cx, y);
        const other = hit?.closest(interactive);
        const mine = !!hit && (el.contains(hit) || hit.closest("label") === el);
        const bad = own.includes(y) ? !mine : !!other && !mine && !(other instanceof HTMLLabelElement && other.contains(el));
        if (bad) {
          out.push(`${name(el)} [${Math.round(r.width)}x${Math.round(r.height)}] at y${y >= cy ? "+" : ""}${Math.round(y - cy)} from its centre is covered by ${hit?.tagName} "${(hit?.textContent ?? "").trim().slice(0, 30)}"`);
          break;
        }
      }
      checked++;
    }
    if (checked < 10) out.push(`only ${checked} controls checked`);
    return out;
  });
}

test("mobile: no hit-area control in the rail has its box or centre covered by a neighbour's hit area (#272 review)", async ({ stubbed: page }) => {
  // A heavy plan: several programs (admission links, two or more remove buttons), and one program answering 500 so Retry shows.
  await page.setViewportSize({ width: 375, height: 812 }); // narrow enough that the program pills stack
  const fx = await heavy1();
  await stubHeavy(page, fx);
  await seedDisplaySettings(page, { ...fx.display });
  await page.route(`**/api/programs/${MATH_MINOR.id}`, (route) => route.fulfill({ status: 500, json: { error: "Couldn't load this program. Try again." } }));
  await openSeeded(page, fx.plan, "local-e2e-heavy");
  await page.getByRole("button", { name: /^Requirements/ }).click();
  await expect(page.getByRole("button", { name: "Retry" }).first()).toBeVisible();
  // Open every tool and every notes/links expander, so every kind of control is on the page.
  for (const t of ["Double-dip finder", "Liberal Education", "Prerequisite chain", "Minor finder"])
    await page.getByRole("region", { name: new RegExp(t) }).getByRole("button", { name: new RegExp(`^${t}`) }).click();
  while (await page.getByRole("button", { name: /Show what the catalog says/ }).count()) await page.getByRole("button", { name: /Show what the catalog says/ }).first().click();

  const failures = await railOverlaps(page);
  expect(failures).toEqual([]);
});

test("mobile: stacked remove-program buttons never steal each other's taps (#272 review)", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const plan = seededPlan({ [fall]: [COURSES.csci2041.id] });
  plan.programs = ["026421707", "214929607", PROGRAM.id, "0264MING07"]; // long names: the pills stack, one per row
  await openSeeded(page, plan);
  await page.getByRole("button", { name: /^Requirements/ }).click();
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(4);
  const failures = await railOverlaps(page);
  expect(failures).toEqual([]);
});

/**
 * Hit area of a card control: its ::after box, and that points inside it land on the control.
 * `end`: the info button, 44x44, anchored to the card edge (2px past the control on the right, the rest to its left).
 * `arrow`: a ‹ › arrow, 44px wide (its own 24px + 20px sideways) and 24px tall, with the pill lifted so it ends 3px (half the gap)
 * below the card: anything lower covers the next card's top (review of #274).
 */
const hitArea = (el: Element, mode: string) => {
  const b = el.getBoundingClientRect();
  const at = (dx: number, dy: number) => {
    const e = document.elementFromPoint(b.left + b.width / 2 + dx, b.top + b.height / 2 + dy);
    return Boolean(e && el.contains(e));
  };
  const after = getComputedStyle(el, "::after");
  const want = mode === "end" ? ["44px", "44px"] : ["44px", "24px"];
  const pts = mode === "end" ? [at(1, 0), at(-19, 0), at(-29, 0), at(0, 21), at(0, -21)] : [at(0, 0), at(0, 11), at(0, -11)];
  return { box: [Math.round(b.width), Math.round(b.height)], pts, after: [after.width, after.height], ok: pts.every(Boolean) && after.width === want[0] && after.height === want[1] };
};

test("mobile: a course card's info button has a 44px touch target", async ({ stubbed: page }) => {
  // UI audit S4 (Hadi's Claude, 2026-12-14): 24px controls are fine for a pointer, too small for a finger.
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  const info = page.getByRole("button", { name: "Course details for CSCI 2041" });
  await expect(info).toBeVisible();
  expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
  const r = await info.evaluate(hitArea, "end");
  expect(r.box).toEqual([24, 24]); // the control itself does not grow
  expect(r.ok).toBe(true);
});

test.describe("touch tablet (1024 wide, not phone layout)", () => {
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });
  test("the ‹ › arrows are 44px wide and the info button 44x44, inside the card", async ({ stubbed: page }) => {
    await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
    const arrows = semester(page, fall).getByRole("button", { name: /^CSCI 2041: (Move|No )/ });
    await expect(arrows).toHaveCount(2);
    // CSCI 2041 is offered in the fall only: ‹ has no earlier term and is disabled, › is enabled. The enabled one has the box.
    const later = semester(page, fall).getByRole("button", { name: /^CSCI 2041: Move later/ });
    expect((await later.evaluate(hitArea, "arrow")).ok).toBe(true);
    expect((await semester(page, fall).getByRole("button", { name: "Course details for CSCI 2041" }).evaluate(hitArea, "end")).ok).toBe(true);
  });

  test("touch boxes never sit over the card face, and a disabled arrow takes no tap", async ({ stubbed: page }) => {
    await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
    const section = semester(page, fall);
    const cardBtn = section.locator("[data-course-card]");
    await expect(cardBtn).toBeVisible();
    const earlier = section.getByRole("button", { name: /^CSCI 2041: No earlier/ });
    const later = section.getByRole("button", { name: /^CSCI 2041: Move later/ });
    await expect(earlier).toBeDisabled();
    const r = await page.evaluate(() => {
      const card = document.querySelector("[data-course-card]") as HTMLElement;
      const li = card.closest("li")!;
      // The card as drawn is the li's width (on touch the face button's own box stops 48px short of it, under the info button's zone).
      const b = li.getBoundingClientRect();
      const who = (x: number, y: number) => {
        const e = document.elementFromPoint(x, y);
        return e === card || card.contains(e) ? "card" : e?.closest("button")?.getAttribute("aria-label") ?? e?.tagName ?? "nothing";
      };
      const cx = b.left + b.width / 2;
      const cy = b.top + b.height / 2;
      // The info button's own corner (right ~42px) is its touch box; the arrows' pill straddles the bottom edge at the centre.
      const face = {
        // Second row (the title): the first row can carry the warning and Elective tips, which are real controls.
        "centre of the card face": who(cx, b.top + b.height * 0.55),
        "10px in from the left": who(b.left + 10, cy),
        "10px in from the top": who(b.left + b.width * 0.2, b.top + 10),
        "10px in from the bottom, left quarter": who(b.left + b.width * 0.2, b.bottom - 10),
        "10px in from the bottom, right quarter": who(b.left + b.width * 0.75, b.bottom - 10),
        "50px in from the right": who(b.right - 50, cy),
      };
      const centre = (label: string) => {
        const el = li.querySelector(`button[aria-label^="${label}"]`) as HTMLElement;
        const r = el.getBoundingClientRect();
        return who(r.left + r.width / 2, r.top + r.height / 2);
      };
      return { face, later: centre("CSCI 2041: Move later"), earlier: centre("CSCI 2041: No earlier"), info: centre("Course details for CSCI 2041") };
    });
    for (const [where, hit] of Object.entries(r.face)) expect(hit, where).toBe("card");
    expect(r.later).toMatch(/^CSCI 2041: Move later/);
    expect(r.info).toBe("Course details for CSCI 2041");
    // The disabled ‹ takes no tap: whatever is under it gets it (the card or the pill), never the disabled button.
    expect(r.earlier).not.toMatch(/No earlier/);
    await expect(later).toBeEnabled();
  });
});

/**
 * Sweeps every point (3px grid) of every card face in view and returns those that land on a DIFFERENT card's control
 * (an arrow's touch box reaching into the next card, say). A card's own controls over its own face are fine and have
 * their own tests. Two scroll positions.
 */
async function stolenTaps(page: import("@playwright/test").Page) {
  const out = { stolen: 0, total: 0, withArrows: 0, sample: [] as string[] };
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    await page.locator("main").evaluate((el, f) => el.scrollTo(0, (el.scrollHeight - el.clientHeight) * f), frac);
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const res = { stolen: 0, total: 0, withArrows: 0, sample: [] as string[] };
      const vh = innerHeight;
      const header = document.querySelector("[data-plan-header]")?.getBoundingClientRect();
      for (const card of document.querySelectorAll<HTMLElement>("li[data-no-select] > button:first-child")) {
        const own = card.closest("li");
        const b = card.getBoundingClientRect();
        if (b.top < 60 || b.bottom > vh - 2 || (header && b.top < header.bottom + 2)) continue; // fully in view, clear of the pinned header
        if (own?.querySelector('button[aria-label*=" Move "], button[aria-label*=": No "]')) res.withArrows++;
        for (let y = b.top + 1; y < b.bottom - 1; y += 3)
          for (let x = b.left + 1; x < b.right - 1; x += 3) {
            res.total++;
            const e = document.elementFromPoint(x, y);
            const li = e?.closest("li");
            if (li && li !== own && li.hasAttribute("data-no-select")) {
              res.stolen++;
              if (res.sample.length < 4) res.sample.push(`${card.getAttribute("aria-label")?.slice(0, 24)} @${Math.round(x - b.left)},${Math.round(y - b.top)} -> ${e?.closest("button")?.getAttribute("aria-label")?.slice(0, 40)}`);
            }
          }
      }
      return res;
    });
    out.stolen += r.stolen;
    out.total += r.total;
    out.withArrows += r.withArrows;
    out.sample.push(...r.sample);
  }
  return out;
}

for (const width of [375, 768, 1024]) {
  test.describe(`touch ${width}`, () => {
    test.use({ viewport: { width, height: 900 }, hasTouch: true, isMobile: true });
    test(`no card's controls cover another card's face at ${width} (heavy plan)`, async ({ stubbed: page }) => {
      await openHeavy(page, await heavy1());
      await expect(page.locator("li[data-no-select] > button:first-child").first()).toBeVisible();
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
      const r = await stolenTaps(page);
      expect(r.total, "cards were swept").toBeGreaterThan(500);
      if (width >= 768) expect(r.withArrows, "cards with arrows (unlocked terms) were swept").toBeGreaterThan(5);
      expect(r.sample, `${r.stolen} of ${r.total} face points land on another card's control`).toEqual([]);
    });
  });
}

/**
 * UI audit leftovers (Hadi's Claude, 2026-12-15): inside and between course cards, no control's visible box is covered by
 * a neighbour's hit area. Every card's controls (face, info button, Remove x, the arrows) are swept on a 3px grid over
 * their drawn box (round ones over the inscribed ellipse). A point is a problem when a different control takes it and
 *  - the victim is the info button, Remove x or an arrow: any other control on top is one (their boxes must not overlap), or
 *  - the victim is a card face: the thief is a control of ANOTHER card, or its hit area reaches past its own drawn box
 *    (the info button's 44px zone over the face edge; the Remove x's 24px box over the card above). A control drawn
 *    over its own card's face is fine, and so are the arrows' zones (kept inside their own card by touchHit.ts) and the warning / Elective tips' 8px-grown zones around their chip.
 * Fails on v2/main f19e083 at 375 (info zone over the face: hundreds of points) and 768 (info zone, and Remove x over the card above).
 * Also runs at 1024x768 touch (the Remove x's hit area reached the top of the info button's zone, which won those taps).
 */
async function cardOverlaps(page: import("@playwright/test").Page) {
  const out = { cards: 0, points: 0, problems: [] as string[] };
  for (const frac of [0, 0.5, 1]) {
    await page.locator("main").evaluate((el, f) => el.scrollTo(0, (el.scrollHeight - el.clientHeight) * f), frac);
    await page.waitForTimeout(250);
    const r = await page.evaluate(() => {
      const res = { cards: 0, points: 0, problems: [] as string[] };
      const interactive = "a[href],button,summary,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=menuitem],[role=tab]";
      const header = document.querySelector("[data-plan-header]")?.getBoundingClientRect();
      const kind = (b: Element) => {
        const l = b.getAttribute("aria-label") ?? "";
        return l.startsWith("Course details") ? "info" : l === "Remove course" ? "remove" : / (Move |No earlier|No later)|: /.test(l) && b.closest("span.absolute") ? "arrow" : "face";
      };
      const name = (b: Element) => kind(b) + " " + (b.getAttribute("aria-label") ?? "").slice(0, 24);
      for (const li of document.querySelectorAll<HTMLElement>("li[data-no-select]")) {
        const lb = li.getBoundingClientRect();
        if (lb.top < (header?.bottom ?? 0) + 30 || lb.bottom > innerHeight - 30) continue;
        res.cards++;
        // Geometry too, for what the grid misses (a rounded corner): a Remove x's 24px box must not reach into another card.
        const rm = li.querySelector<HTMLElement>('button[aria-label="Remove course"]');
        const rb = rm && getComputedStyle(rm).display !== "none" ? rm.getBoundingClientRect() : null;
        if (rb)
          for (const other of document.querySelectorAll<HTMLElement>("li[data-no-select]")) {
            if (other === li) continue;
            const ob = other.getBoundingClientRect();
            const ix = Math.min(rb.right, ob.right) - Math.max(rb.left, ob.left), iy = Math.min(rb.bottom, ob.bottom) - Math.max(rb.top, ob.top);
            if (ix > 0.5 && iy > 0.5) {
              res.points++;
              const msg = "remove " + (li.querySelector("button")?.getAttribute("aria-label") ?? "").slice(0, 16) + " overlaps the card above by " + Math.round(iy * 10) / 10 + "px";
              if (!res.problems.includes(msg)) res.problems.push(msg);
            }
          }
        for (const c of li.querySelectorAll<HTMLElement>("button")) {
          const cs = getComputedStyle(c);
          if (cs.display === "none" || cs.visibility !== "visible" || (c as HTMLButtonElement).disabled) continue;
          const r = c.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) continue;
          const k = kind(c);
          for (let y = r.top + 1; y < r.bottom - 1; y += 3)
            for (let x = r.left + 1; x < r.right - 1; x += 3) {
              const nx = (x - r.left) / r.width * 2 - 1, ny = (y - r.top) / r.height * 2 - 1;
              if (k !== "face" && nx * nx + ny * ny > 1) continue; // outside the round control
              if (k === "face" && (Math.min(x - r.left, r.right - x) < 6 && Math.min(y - r.top, r.bottom - y) < 6)) continue; // rounded corner
              const top = document.elementFromPoint(x, y);
              const other = top?.closest(interactive);
              if (!other || other === c || c.contains(other) || other.contains(c)) continue;
              res.points++;
              const ob = other.getBoundingClientRect();
              const inOwnBox = x >= ob.left && x <= ob.right && y >= ob.top && y <= ob.bottom;
              const ok = k === "face" && (kind(other) === "arrow" || !!other.closest("[data-info-tip]") || (other.closest("li") === li && inOwnBox));
              if (ok) continue;
              const msg = name(c) + " is covered by " + name(other) + (inOwnBox ? " (drawn box)" : " (hit area)") + (other.closest("li") !== li ? " of another card" : "");
              if (!res.problems.includes(msg)) res.problems.push(msg);
            }
        }
      }
      return res;
    });
    out.cards += r.cards;
    out.points += r.points;
    for (const m of r.problems) if (!out.problems.includes(m)) out.problems.push(m);
  }
  return out;
}

// 1024x768 is touch too (a tablet/iPad landscape): not the <768 mobile layout, but a coarse pointer, so the touch hit zones apply.
for (const [width, height] of [[375, 900], [768, 900], [1024, 768]]) {
  test.describe(`card controls touch ${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });
    for (const theme of ["light", "dark"]) test(`no card control's box is covered by a neighbour's hit area at ${width} (heavy plan, ${theme})`, async ({ stubbed: page }) => {
      await page.addInitScript((t) => { try { localStorage.setItem("planumn:theme:v1", t); } catch {} }, theme);
      await openHeavy(page, await heavy1());
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
      await expect(page.locator("li[data-no-select] > button:first-child").first()).toBeVisible();
      expect(await isCoarse(page)).toBe(true);
      const r = await cardOverlaps(page);
      expect(r.cards, "cards were swept").toBeGreaterThan(10);
      expect(r.problems, `${r.points} overlapping points`).toEqual([]);
    });
  });
}

// UI audit leftovers (Hadi's Claude, 2026-12-15): a double-dip result row is a 44px-tall tap (`hit-row`). Fails on v2/main f19e083 (24px).
test("mobile: double-dip result rows in the rail are at least 44px tall (heavy plan, 375 px touch)", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openHeavy(page, await heavy1());
  await page.getByRole("button", { name: /^Requirements/ }).click();
  const finder = page.getByRole("region", { name: "Double-dip finder" });
  await finder.getByRole("button", { name: /^Double-dip finder/ }).click();
  const rows = finder.locator("ul > li").locator("> button");
  await expect(rows.first()).toBeVisible();
  expect(await isCoarse(page)).toBe(true);
  // `hit-row` is a real 44px box on touch, so the drawn height is the tap height. One read: the list re-renders while Lib Ed loads, so poll until every row passes.
  await expect
    .poll(() => rows.evaluateAll((els) => ({ n: els.length, short: els.map((e) => e.getBoundingClientRect().height).filter((h) => h < 43.5) })))
    .toMatchObject({ short: [] });
  expect(await rows.count(), "result rows").toBeGreaterThan(0);
}
);

// UI audit #266 (semester header), #268, #269, #270; policy #271 Q2: 44x44 on touch, through hit areas, not bigger chrome.
for (const width of [375, 412]) {
  test(`mobile: top bar, plan header, search box and semester header controls have a 44 px hit area at ${width} px (touch)`, async ({ stubbed: page }) => {
    await page.setViewportSize({ width, height: 812 });
    await openEditorWithSlot(page);
    expect(await isCoarse(page)).toBe(true);
    expect(await sweepEditor(page, 44)).toEqual([]);
  });
}

test("mobile: a dialog's Close button has a 44 px hit area, and no structural text is under 12 px", async ({ stubbed: page }) => {
  await openEditorWithSlot(page);
  await semester(page, spring).getByRole("button", { name: "Add placeholder" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  expect(await undersized(dialog.getByRole("button", { name: "Close dialog" }), 44)).toEqual([]);
  await page.keyboard.press("Escape");
  const bad: string[] = [];
  for (const root of [page.locator("header.sticky.top-0"), page.locator("[data-plan-header]"), page.locator("main section[aria-label] > header")]) {
    for (const el of await root.all()) bad.push(...(await smallText(el, 12)));
  }
  expect(bad).toEqual([]);
});

// PR #273/#275 review: the grown hit areas must not cover a neighbour's visible box (the bug class that blocked the rail PR), at phone and tablet widths.
for (const [width, height] of [[375, 812], [768, 1024]]) {
  test(`mobile: no hit area covers a neighbouring control (heavy plan, ${width} px, touch)`, async ({ stubbed: page }) => {
    await page.setViewportSize({ width, height });
    await openHeavy(page, await heavy1());
    await expect(page.getByTestId("browser-plan-banner")).toBeVisible();
    expect(await isCoarse(page)).toBe(true);
    // The requirements rail too: a collapsible section above the schedule on a phone, a side column from 768 px.
    const rail = page.getByRole("button", { name: /^Requirements/ });
    if (await rail.count()) await rail.click();
    await expect(page.getByRole("button", { name: /Electrical Engineering B\.E\.E\./ }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /read from catalog text/ }).first(), "the rail's catalog-text badges are in view of the sweep").toBeVisible();
    const { checked, problems } = await hitOverlaps(page);
    expect(checked, "controls with .hit-area that were checked").toBeGreaterThan(15);
    expect(problems).toEqual([]);
  });
}

// PR #275 review: the 44px tap areas must not make the header (or the banner) taller; the header is already tall.
// Maxima are the heights on v2/main c6234c2 (heavy plan 1, banner showing) plus 4px.
for (const [width, height, top, condensed, banner] of [[375, 812, 147.5, 91.5, 55.5], [768, 1024, 385, 257, 81.5]] as const) {
  test(`mobile: header and banner heights at ${width} px touch stay within 4px of v2/main`, async ({ stubbed: page }) => {
    await page.setViewportSize({ width, height });
    await openHeavy(page, await heavy1());
    const bannerBox = page.getByTestId("browser-plan-banner");
    await expect(bannerBox).toBeVisible();
    const header = page.locator("[data-plan-header]");
    const heightOf = async () => (await header.evaluate((el) => el.getBoundingClientRect().height));
    expect(await heightOf()).toBeLessThanOrEqual(top + 4);
    if (banner !== null) expect((await bannerBox.boundingBox())!.height).toBeLessThanOrEqual(banner + 4);
    await page.locator("main").evaluate((el) => el.scrollTo({ top: 700 }));
    await expect.poll(heightOf).toBeLessThanOrEqual(condensed + 4);
  });
}

// UI audit leftovers (Hadi's Claude, 2026-12-15): a double-dip target chip is 12px (`text-micro`), not 10px, and fits its row at every width.
for (const [width, height] of [[375, 812], [768, 1024], [1280, 800]]) {
  test(`double-dip target chips are 12px and do not overflow at ${width}`, async ({ stubbed: page }) => {
    await page.setViewportSize({ width, height });
    await openHeavy(page, await heavy1());
    const toggle = page.getByRole("button", { name: /^Requirements/ });
    if (width < 768) await toggle.click();
    const finder = page.getByRole("region", { name: "Double-dip finder" });
    await finder.getByRole("button", { name: /^Double-dip finder/ }).click();
    const chips = finder.locator("ul > li > div > span");
    await expect(chips.first()).toBeVisible();
    await expect
      .poll(() =>
        chips.evaluateAll((els) => {
          const box = els[0]?.closest("ul")?.getBoundingClientRect();
          return {
            n: els.length,
            small: els.map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((f) => f < 12),
            over: els.filter((e) => e.getBoundingClientRect().right > (box?.right ?? 0) + 0.5).length,
            page: document.documentElement.scrollWidth > innerWidth,
          };
        }),
      )
      .toMatchObject({ small: [], over: 0, page: false });
  });
}

// Review of #284: the Remove x must beat the info button's zone (z-10) but stay under the sticky plan header (z-20), so a card scrolled under the pinned header is not painted over it.
for (const [width, height] of [[1024, 768], [375, 812]]) {
  test.describe(`remove x under the pinned header ${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });
    test(`the pinned header, not a card's Remove x, is on top where they overlap at ${width}`, async ({ stubbed: page }) => {
      await openHeavy(page, await heavy1());
      await expect(page.locator("li[data-no-select] > button:first-child").first()).toBeVisible();
      expect(await isCoarse(page)).toBe(true);
      const r = await page.evaluate(async () => {
        const main = document.querySelector("main")!;
        const header = document.querySelector("[data-plan-header]")!;
        // The x shows on hover or focus-within (and always under hover:none); focus each card so it is drawn wherever the emulation says hover.
        const lis = [...document.querySelectorAll<HTMLElement>("li[data-no-select]")].filter((li) => li.querySelector('button[aria-label="Remove course"]')).slice(0, 6);
        let checked = 0;
        const bad: string[] = [];
        for (const li of lis) {
          li.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
          const b = li.querySelector<HTMLElement>('button[aria-label="Remove course"]');
          if (!b || getComputedStyle(b).display === "none") continue;
          // Scroll so the x's centre sits 6px above the header's bottom edge, i.e. under the header (twice: the header may resize).
          for (let i = 0; i < 2; i++) {
            const c = b.getBoundingClientRect();
            main.scrollTo(0, main.scrollTop + (c.top + c.height / 2) - (header.getBoundingClientRect().bottom - 6));
            await new Promise((res) => setTimeout(res, 150));
          }
          const c2 = b.getBoundingClientRect();
          const x = c2.left + c2.width / 2, y = c2.top + c2.height / 2;
          if (y >= header.getBoundingClientRect().bottom - 1 || y <= 0) continue;
          checked++;
          const top = document.elementFromPoint(x, y);
          if (!top || !header.contains(top)) bad.push(`${top?.tagName} ${top?.getAttribute("aria-label") ?? ""}`);
        }
        return { checked, bad };
      });
      // Phones (< 768) have no Remove x on cards (their actions are in a menu), so there is nothing to scroll under the header there; the check still guards a future x.
      if (width >= 768) expect(r.checked, "x buttons scrolled under the header").toBeGreaterThan(0);
      expect(r.bad).toEqual([]);
    });
  });
}

/**
 * The ‹ › arrows must never be drawn over a card's text (code, lock, elective chip, credits, title) on touch
 * (Hadi's Claude, 2026-12-15). Text boxes are measured per text node (a Range), clipped to the element that clips them,
 * so a truncated title counts only as far as it shows. Years and seasons layouts at 768 and 1024.
 */
async function arrowTextOverlaps(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const out = { cards: 0, compact: 0, withArrows: 0, hits: [] as string[] };
    const vh = innerHeight;
    for (const li of document.querySelectorAll<HTMLElement>("li[data-no-select]")) {
      const face = li.querySelector<HTMLElement>(":scope > button");
      const pill = li.querySelector<HTMLElement>(":scope > span.absolute");
      if (!face || !pill) continue;
      const fb = li.getBoundingClientRect();
      if (fb.top < 60 || fb.bottom > vh - 2) continue;
      out.cards++;
      if (Math.round(fb.height) === 52) out.compact++;
      out.withArrows++;
      for (const arrow of pill.querySelectorAll<HTMLElement>("button")) {
        const a = arrow.getBoundingClientRect();
        const walker = document.createTreeWalker(face, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.textContent?.trim()) continue;
          const el = n.parentElement!;
          if (getComputedStyle(el).visibility === "hidden" || el.closest("[hidden]")) continue;
          const r = document.createRange();
          r.selectNodeContents(n);
          const t = r.getBoundingClientRect();
          // Clip to the element that clips the text (a truncated title): its own box.
          const c = el.getBoundingClientRect();
          const box = { l: Math.max(t.left, c.left), r: Math.min(t.right, c.right), t: Math.max(t.top, c.top), b: Math.min(t.bottom, c.bottom) };
          if (box.r > box.l && box.b > box.t && box.l < a.right && box.r > a.left && box.t < a.bottom && box.b > a.top && getComputedStyle(arrow).display !== "none")
            out.hits.push(`"${n.textContent!.trim().slice(0, 24)}" under ${arrow.textContent} (${Math.round(a.left - fb.left)},${Math.round(a.top - fb.top)} ${Math.round(a.width)}x${Math.round(a.height)}; card ${Math.round(fb.width)}x${Math.round(fb.height)})`);
        }
      }
    }
    return out;
  });
}

for (const width of [768, 1024]) {
  for (const layout of ["years", "seasons"] as const) {
    test.describe(`arrows vs text touch ${width} ${layout}`, () => {
      test.use({ viewport: { width, height: 900 }, hasTouch: true, isMobile: true });
      test(`the ‹ › arrows never cover a card's text at ${width} (${layout} layout, heavy plan)`, async ({ stubbed: page }) => {
        const fx = await heavy1();
        // Unlock the prior-credit courses: they are 52px compact cards, which the heavy plan only has locked (no arrows).
        const plan = { ...fx.plan, semesters: fx.plan.semesters.map((s) => (s.kind === "prior" ? { ...s, courses: s.courses.map((c) => ({ ...c, lock: "unlocked" as const })) } : s)) };
        await openHeavy(page, { ...fx, plan, display: { ...fx.display, layout } });
        await expect(page.locator("li[data-no-select] > button:first-child").first()).toBeVisible();
        expect(await isCoarse(page)).toBe(true);
        const seen = { cards: 0, compact: 0, hits: [] as string[] };
        for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
          await page.locator("main").evaluate((el, f) => el.scrollTo(0, (el.scrollHeight - el.clientHeight) * f), frac);
          await page.waitForTimeout(300);
          const r = await arrowTextOverlaps(page);
          seen.cards += r.cards;
          seen.compact += r.compact;
          seen.hits.push(...r.hits);
        }
        expect(seen.cards, "cards with arrows were swept").toBeGreaterThan(5);
        expect(seen.compact, "unlocked compact (prior-credit) cards with arrows were swept").toBeGreaterThan(0);
        expect([...new Set(seen.hits)].slice(0, 8), `${seen.hits.length} arrow/text overlaps`).toEqual([]);
      });
    });
  }
}

/**
 * The arrows add no height (Hadi's Claude, 2026-12-15): the same heavy plan is rendered twice in this run, once as seeded (unlocked cards show
 * arrows and get the touch text classes) and once with every course locked (no arrows, no classes: the layout before the arrows existed, since
 * locked and unlocked cards have the same fixed heights), and every semester box and every card must be exactly as tall in both. The reference is
 * measured on the same machine and fonts, not hardcoded, so CI's font metrics cannot move it. Heights are compared as rendered (fractional):
 * exact equality. Four layouts: 768 and 1024, years and seasons.
 */
for (const width of [768, 1024]) {
  for (const layout of ["years", "seasons"] as const) {
    test.describe(`arrow heights touch ${width} ${layout}`, () => {
      test.use({ viewport: { width, height: 900 }, hasTouch: true, isMobile: true });
      test(`semester boxes and cards are as tall as with no arrows (${width}, ${layout})`, async ({ stubbed: page }) => {
        const fx = await heavy1();
        const measure = async (plan: typeof fx.plan, id: string) => {
          await openHeavy(page, { ...fx, plan, display: { ...fx.display, layout } }, id);
          await expect(page.locator("li[data-no-select] > button:first-child").first()).toBeVisible();
          await page.waitForTimeout(800);
          return page.evaluate(() => ({
            sections: [...document.querySelectorAll("main section[aria-label]")].map((s) => s.getBoundingClientRect().height),
            cards: [...document.querySelectorAll("li[data-no-select]")].map((li) => ({ h: li.getBoundingClientRect().height, arrows: Boolean(li.querySelector(":scope > span.absolute")) })),
          }));
        };
        const unlock = (lock: "locked" | "unlocked") => ({ ...fx.plan, semesters: fx.plan.semesters.map((s) => ({ ...s, courses: s.courses.map((c) => ({ ...c, lock: lock === "locked" ? ("locked" as const) : s.kind === "prior" ? ("unlocked" as const) : c.lock })) })) });
        const withArrows = await measure(unlock("unlocked"), "local-e2e-heavy-arrows");
        const noArrows = await measure(unlock("locked"), "local-e2e-heavy-locked");
        expect(withArrows.cards.filter((c) => c.arrows).length, "cards that show arrows").toBeGreaterThan(5);
        expect(noArrows.cards.filter((c) => c.arrows).length, "locked plan shows no arrows").toBe(0);
        expect(withArrows.sections.length).toBeGreaterThan(5);
        expect(withArrows.sections).toEqual(noArrows.sections);
        expect(withArrows.cards.map((c) => c.h)).toEqual(noArrows.cards.map((c) => c.h));
      });
    });
  }
}
