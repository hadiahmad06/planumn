import { readFileSync } from "node:fs";
import { planKey } from "../src/features/plans/localRepository";
import { card, COURSES, expect, freshTerms, label, openSeeded, PROGRAM, SEEDED_ID, seededPlan, semester, test } from "./fixtures";

/**
 * A3 smoke tests, desktop (Hadi's Claude, 2026-11-22): the main signed-out flows of issue #101.
 * Every test starts from an empty browser (fresh context), so they run in any order.
 */

const [fall, spring] = freshTerms();
/** The fall a year after the plan's first one (Fall → Spring → Summer → Fall). */
const nextFall = freshTerms()[3];

test("home → new plan → pick a program → the requirements rail renders", async ({ stubbed: page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Start planning" }).click();
  // Signed out, /plan/new saves a browser plan and moves to its own URL straight away (#228).
  await expect(page).toHaveURL(/\/plan\/local\/[0-9a-f-]{36}$/);

  const rail = page.getByRole("complementary");
  await expect(rail.getByText("Add a major or minor to see its requirements")).toBeVisible();
  await rail.getByRole("button", { name: "Add your major" }).click();
  await page.getByRole("textbox", { name: "Search programs" }).fill("Computer Science B.S.");
  await page.getByRole("button", { name: PROGRAM.name, exact: true }).click();

  await expect(rail.getByRole("heading", { name: PROGRAM.name })).toBeVisible();
  await expect(rail.getByText("Lower division core")).toBeVisible();
  await expect(rail.getByRole("button", { name: `Remove ${PROGRAM.name}` })).toBeVisible();
});

test("search a course, then add it by drag and drop and with + on the selected semester", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  const search = page.getByRole("combobox", { name: "Search courses" });

  // Drag and drop: search result → Fall semester.
  await search.fill(COURSES.csci2041.code);
  const result = page.getByRole("option").filter({ hasText: COURSES.csci2041.title });
  await expect(result).toBeVisible();
  const from = (await result.boundingBox())!;
  const to = (await semester(page, fall).boundingBox())!;
  await page.mouse.move(from.x + 40, from.y + from.height / 2);
  await page.mouse.down();
  // Past dnd-kit's 5px activation distance, then onto the semester (below the dropdown).
  await page.mouse.move(from.x + 60, from.y + from.height / 2 + 10, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height - 20, { steps: 15 });
  await expect(semester(page, fall)).toHaveClass(/border-accent/);
  await page.mouse.up();
  await expect(card(page, fall, COURSES.csci2041)).toBeVisible();

  // "+": select Spring, search, press + on the result.
  await page.getByRole("button", { name: `Select ${label(spring)}: + and Enter add courses here` }).click();
  await search.fill(COURSES.csci1933.code);
  await page.getByRole("button", { name: `Add ${COURSES.csci1933.code} to ${label(spring)}`, exact: true }).click();
  await expect(card(page, spring, COURSES.csci1933)).toBeVisible();
  await expect(page.getByText("2 courses", { exact: true })).toBeVisible();
});

test("keyboard only: arrow to a result and add it with Enter, or Tab to its + menu", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  await page.getByRole("button", { name: `Select ${label(fall)}: + and Enter add courses here` }).click();
  const search = page.getByRole("combobox", { name: "Search courses" });
  await search.fill("CSCI");
  const options = page.getByRole("option");
  // Options hold no interactive controls (#143).
  await expect(options.first()).toBeVisible();
  await expect(options.locator("button, a, input, [tabindex]")).toHaveCount(0);
  await search.press("ArrowDown");
  await expect(search).toHaveAttribute("aria-activedescendant", (await options.nth(1).getAttribute("id"))!);
  await search.press("Enter");
  await expect(semester(page, fall).getByRole("button", { name: /^CSCI 1103,/ })).toHaveCount(1);

  // Tab from the input (past the filter button) reaches the first row's + (outside the option); Enter activates it.
  const add = page.getByRole("button", { name: `Add CSCI 1001 to ${label(fall)}`, exact: true });
  await expect(add).toBeVisible();
  await search.press("Tab");
  await page.keyboard.press("Tab");
  await expect(add).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(semester(page, fall).getByRole("button", { name: /^CSCI 1001,/ })).toHaveCount(1);
});

test("‹ › arrows snap a course to the next term it is offered", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  const code = COURSES.csci2041.code;

  // CSCI 2041 is fall-only (pinned in fixtures), so › skips Spring and Summer.
  await card(page, fall, COURSES.csci2041).hover();
  const later = page.getByRole("button", { name: `${code}: Move later to ${label(nextFall)}`, exact: true });
  await later.click();
  await expect(card(page, nextFall, COURSES.csci2041)).toBeVisible();
  await expect(card(page, fall, COURSES.csci2041)).toHaveCount(0);

  await card(page, nextFall, COURSES.csci2041).hover();
  await page.getByRole("button", { name: `${code}: Move earlier to ${label(fall)}`, exact: true }).click();
  await expect(card(page, fall, COURSES.csci2041)).toBeVisible();
  await expect(card(page, nextFall, COURSES.csci2041)).toHaveCount(0);
});

test("reload: the browser autosave restores the plan", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  await page.getByRole("textbox", { name: "Plan title" }).fill("Reload me");
  await page.getByRole("textbox", { name: "Plan title" }).press("Enter");
  await page.getByRole("button", { name: "Add your major" }).click();
  await page.getByRole("textbox", { name: "Search programs" }).fill("Computer Science B.S.");
  await page.getByRole("button", { name: PROGRAM.name, exact: true }).click();
  await page.getByRole("button", { name: `Select ${label(fall)}: + and Enter add courses here` }).click();
  await page.getByRole("combobox", { name: "Search courses" }).fill(COURSES.csci2011.code);
  await page.getByRole("button", { name: `Add ${COURSES.csci2011.code} to ${label(fall)}`, exact: true }).click();
  await expect(card(page, fall, COURSES.csci2011)).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /^Saved in your browser/ })).toBeVisible();

  // The new plan moved to /plan/local/<uuid> when it started, so a reload resumes it with no replace prompt.
  await expect(page).toHaveURL(/\/plan\/local\/[0-9a-f-]{36}$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Keep your current autosave?" })).toHaveCount(0);
  await expect(card(page, fall, COURSES.csci2011)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Plan title" })).toHaveValue("Reload me");
  await expect(page.getByRole("complementary").getByRole("heading", { name: PROGRAM.name })).toBeVisible();

  // And /plan/autosave resumes the same plan.
  const planUrl = page.url();
  await page.goto("/plan/autosave");
  await expect(page).toHaveURL(planUrl);
  await expect(card(page, fall, COURSES.csci2011)).toBeVisible();
});

test("clicking a course opens its preview card", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  await card(page, fall, COURSES.csci2041).click();
  const preview = page.getByRole("dialog", { name: `${COURSES.csci2041.code} preview` });
  await expect(preview).toBeVisible();
  await expect(preview.getByText(COURSES.csci2041.title).first()).toBeVisible();
  await expect(preview.getByText(/Principles\/techniques for creating correct/)).toBeVisible();
});

test("share link opens a read-only /share# view", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id], [spring]: [COURSES.csci1933.id] }));
  // Controls only the editor has, all visible without hover. Checked here first, so their absence on
  // /share below can't pass just because the locator never matches anything (L13).
  const editorOnly = [
    page.getByRole("combobox", { name: "Search courses" }),
    page.getByRole("textbox", { name: "Plan title" }),
    page.getByRole("button", { name: `Select ${label(fall)}: + and Enter add courses here` }),
    card(page, fall, COURSES.csci2041),
  ];
  for (const control of editorOnly) await expect(control).toBeVisible();

  await page.getByRole("button", { name: "Share snapshot" }).click();
  const link = page.getByRole("textbox", { name: "Read-only snapshot link" });
  await expect(link).toHaveValue(/\/share#v1\./);
  const url = await link.inputValue();
  await page.keyboard.press("Escape");

  // Edit after sharing, so the browser autosave differs from the snapshot.
  await page.getByRole("textbox", { name: "Plan title" }).fill("Local edits");
  await page.getByRole("textbox", { name: "Plan title" }).press("Enter");
  await page.waitForTimeout(4000);
  console.log("DBG", JSON.stringify(await page.evaluate(() => ({
    statuses: [...document.querySelectorAll("[role=status]")].map((e) => ({ t: e.textContent, hidden: !!e.closest("[aria-hidden=true]"), inert: !!e.closest("[inert]") })),
    dialogs: document.querySelectorAll("[role=dialog]").length,
    active: document.activeElement?.outerHTML.slice(0, 120),
    title: (document.querySelector("[aria-label='Plan title']") as HTMLInputElement | null)?.value,
    ls: Object.keys(localStorage),
    scroll: document.querySelector("main")?.scrollTop,
    stuck: document.querySelector("[data-plan-header]")?.getAttribute("data-stuck"),
  }))));
  await expect(page.getByRole("status").filter({ hasText: /^Saved in your browser/ })).toBeVisible();
  const editorUrl = page.url();
  const key = planKey(SEEDED_ID);
  const autosave = () => page.evaluate((k) => localStorage.getItem(k), key);
  const before = await autosave();
  expect(JSON.parse(before ?? "{}")).toMatchObject({ title: "Local edits" });

  // Record every write to the autosave key in the /share document. Autosave is debounced (~600 ms,
  // autosaveController.ts), so a single read right after render would miss a delayed write (#121 review G2).
  await page.addInitScript((key) => {
    const writes: string[] = [];
    (window as unknown as { autosaveWrites: string[] }).autosaveWrites = writes;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === key) writes.push(v);
      return setItem.call(this, k, v);
    };
  }, key);
  const writesToAutosave = () => page.evaluate(() => (window as unknown as { autosaveWrites: string[] }).autosaveWrites.length);
  await page.goto(url);
  await expect(page.getByText("Read-only plan snapshot")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Smoke test plan", level: 1 })).toBeVisible();
  await expect(page.getByText(`Programs: ${PROGRAM.name}`)).toBeVisible();
  const fallSection = page.locator("section").filter({ has: page.getByRole("heading", { name: label(fall), exact: true }) });
  await expect(fallSection.getByText(COURSES.csci2041.code, { exact: true })).toBeVisible();
  await expect(fallSection.getByText(new RegExp(`^${COURSES.csci2041.title} · 4 cr$`))).toBeVisible();
  // Read-only: none of the editor's controls.
  for (const control of editorOnly) await expect(control).toHaveCount(0);
  // Viewing never saves: the autosave is byte-for-byte what the editor left.
  expect(await autosave()).toBe(before);
  await page.waitForTimeout(1500); // longer than the autosave debounce
  expect(await writesToAutosave(), "writes to the autosave while viewing").toBe(0);
  expect(await autosave()).toBe(before);

  // Copying makes a new browser plan, with no prompt, and leaves the plan being edited alone.
  const copy = page.getByRole("button", { name: "Save a copy in your browser" });
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await copy.click();
  await expect(page).toHaveURL(/\/plan\/local\/[0-9a-f-]{36}$/);
  expect(page.url()).not.toBe(editorUrl);
  // The copy is titled "<title> (copy)" (copySnapshot).
  await expect(page.getByRole("textbox", { name: "Plan title" })).toHaveValue("Smoke test plan (copy)");
  await expect(card(page, spring, COURSES.csci1933)).toBeVisible();
  expect(await autosave()).toBe(before);
});

test("Export PDF starts a download", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id, COURSES.csci1933.id] }));
  await expect(card(page, fall, COURSES.csci1933)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export PDF" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  const bytes = await (await file.createReadStream()).toArray();
  expect(Buffer.concat(bytes).subarray(0, 5).toString()).toBe("%PDF-");
  await expect(page.getByText(/^PDF exported/)).toBeVisible();
});

// #118 review (Hadi's Claude): on Workers, pdf2json's bundled pdf.js once hung every upload after the
// first one in an isolate. Upload the synthetic transcript several times in a row.
test("transcript import works on repeated uploads", async ({ request, baseURL }) => {
  const pdf = readFileSync("src/features/transcript/fixtures/synthetic-transcript.pdf");
  for (let i = 0; i < 3; i++) {
    const res = await request.post("/api/transcript", {
      headers: { Origin: new URL(baseURL!).origin },
      multipart: { file: { name: "transcript.pdf", mimeType: "application/pdf", buffer: pdf } },
      timeout: 10_000,
    });
    expect(res.status(), `upload ${i + 1}`).toBe(200);
  }
});

test("L12: short-history courses show their seasons in the season filter and the preview, as a guess", async ({ stubbed: page }) => {
  // Real catalog data: CSCI 4115 has 2 recorded terms (Fall 2025, Spring 2026), CHEM 1072 has 3.
  await page.goto("/plan/new");
  const search = page.getByRole("combobox", { name: "Search courses" });
  await search.fill("csci 4115");
  await page.getByRole("button", { name: "Search filters" }).click();
  await page.getByRole("combobox", { name: "Offered in" }).selectOption("fall");
  const csci = page.getByRole("option", { name: /^CSCI 4115 / });
  await expect(csci).toBeVisible();
  await expect(csci.getByText("limited history (2 terms)")).toBeVisible();
  await csci.click();
  const preview = page.getByRole("dialog", { name: "CSCI 4115 preview" });
  await expect(preview.getByRole("list", { name: "Course facts" }).getByText("Offered Fall · Spring · limited history (2 terms), a guess")).toBeVisible();

  await search.fill("chem 1072");
  await page.getByRole("combobox", { name: "Offered in" }).selectOption("spring");
  const chem = page.getByRole("option", { name: /^CHEM 1072 General Chemistry/ });
  await expect(chem).toBeVisible();
  await expect(chem.getByText(/limited history/)).toHaveCount(0);
  await chem.click();
  const chemPreview = page.getByRole("dialog", { name: "CHEM 1072 preview" });
  await expect(chemPreview.getByRole("list", { name: "Course facts" }).getByText("Offered Fall · Spring", { exact: true })).toBeVisible();
});

test("program picker lists each program once and disables ones already added (#150)", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  await page.getByRole("button", { name: "Add your major" }).click();
  await page.getByRole("textbox", { name: "Search programs" }).fill("Computer Science Minor");
  await expect(page.getByRole("button", { name: "Computer Science Minor" })).toHaveCount(1);
  await page.getByRole("button", { name: "Computer Science Minor" }).click();

  await page.getByRole("button", { name: "Add program" }).click();
  await page.getByRole("textbox", { name: "Search programs" }).fill("Computer Science Minor");
  const added = page.getByRole("listitem").filter({ hasText: "Computer Science Minor" }).getByRole("button");
  await expect(added).toHaveCount(1);
  await expect(added).toBeDisabled();
  await expect(added).toContainText("added");
});

test("the search placeholder example and a hyphenated code find courses", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  const search = page.getByRole("combobox", { name: "Search courses" });
  const example = /csci 2041, (.+?)…/.exec((await search.getAttribute("placeholder")) ?? "")?.[1];
  expect(example).toBeTruthy();
  await search.fill(example!);
  await expect(page.getByRole("option").first()).toBeVisible();
  await search.fill("csci-2041");
  await expect(page.getByRole("option").first()).toContainText("CSCI 2041");
  await search.fill("%");
  await expect(page.getByRole("option")).toHaveCount(0);
});

test("editor: Autofill is the primary header action and says why it is off without a program (Hadi's Claude)", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  const autofill = page.getByRole("button", { name: "Autofill my plan" });
  await expect(autofill).toBeDisabled();
  await expect(page.getByText("Add a major first")).toBeVisible();
  await expect(autofill).toHaveAccessibleDescription("Add a major first");
});

test("rail Tools strip scrolls to, expands and focuses a finder (Hadi's Claude)", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  const tools = page.getByRole("group", { name: "Planning tools" });
  const scrollBefore = await page.evaluate(() => window.scrollY);
  await tools.getByRole("button", { name: "Find a minor" }).click();
  const toggle = page.getByRole("region", { name: "Minor finder" }).getByRole("button", { name: /^Minor finder/ });
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  // The rail scrolls itself: the window stays put and the toggle ends up fully visible below the 56px header.
  await expect.poll(async () => (await toggle.boundingBox())!.y).toBeGreaterThanOrEqual(56);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await expect(tools.getByRole("button", { name: /^Double-dips/ })).toBeVisible();
});
