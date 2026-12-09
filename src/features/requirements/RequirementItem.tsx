"use client";

import { useDraggable } from "@dnd-kit/core";
import { useId, useState } from "react";
import { describePattern, patternSearchLinks, type CoursePattern, type PatternMatch } from "@/domain/coursePatterns";
import { describeConstraint, type ConstraintProgress } from "@/domain/creditConstraints";
import type { ApasPair } from "@/domain/apasCompare";
import { catalogTextReadings } from "@/domain/catalogTextReadings";
import { optionAsRow, optionCourseIds, type CourseChoice, type CourseOption, type RequirementResult, type RuleResult } from "@/domain/requirements";
import { cn } from "@/components/ui/cn";
import { InfoTip, TIP_HIT } from "@/components/ui/InfoTip";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { externalId, type DragData } from "@/features/plan-editor/dnd";
import { usePreviewStore } from "@/features/preview/store";
import { ActionMenu } from "@/components/ui/Menu";
import { useIsMobile } from "@/hooks/useIsMobile";
import { addCourseActions } from "@/features/plan-editor/courseActions";
import { useDisplaySettings } from "@/features/plan-editor/displaySettings";
import { hoverCourse, usePlanStore } from "@/features/plan-editor/store";
import { AddToSemesterButton } from "@/features/plan-editor/AddToSemesterButton";
import { openSearchWith } from "@/features/search/searchRequest";
import { ApasSaysLine } from "./ApasSays";
import { CatalogTextBadge, CatalogTextLabel, requirementLabel, requirementWarning, type CatalogTextMode } from "./CatalogTextWarning";

const MAX_CHOICES = 8;

/** A listed course: draggable into the schedule, click for its preview (A27). Also used by the B12 finder. */
export function OptionChip({ option, primary, planned }: { option: CourseOption; primary?: boolean; planned?: boolean }) {
  const mobile = useIsMobile();
  const plan = usePlanStore((s) => s.plan);
  const hidden = useDisplaySettings((s) => s.hiddenSeasons);
  const openPreview = usePreviewStore((s) => s.openPreview);
  const id = option.courseId;
  const data: DragData | undefined = id == null ? undefined : { type: "external", source: "requirement", courseId: id };
  // The same course can be listed in several requirements, so each chip needs its own drag id.
  const instance = useId();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: externalId(`req${instance}`, id ?? 0),
    data,
    disabled: id == null || mobile,
  });
  const label = option.code ?? "Other approved course";
  // L11: the same CourseDog course under other catalog codes (renumbered: ENGW 1102 → ENGW 1102W) also counts.
  const others = option.rows.filter((r) => r.courseId !== id).map((r) => r.code);
  const alsoCounts = others.length ? `${others.join(", ")} (listed by CourseDog as the same course) also counts` : undefined;

  if (id == null) {
    return (
      <span
        title={option.title ? `${option.title} isn't in planu.mn's course data yet` : "Not in planu.mn's course data"}
        className={cn("text-text-tertiary", primary ? "" : "text-micro")}
      >
        {label}
        {primary && option.title ? ` · ${option.title}` : ""}
      </span>
    );
  }
  const className = cn(
    // Below lg every chip is a 24px-tall target (WCAG 2.5.8); the primary row gives up the li's padding for it.
    "min-w-0 cursor-grab truncate rounded-row text-left hover:text-accent max-lg:min-h-6",
    primary ? "font-medium" : "text-micro text-text-secondary underline decoration-dotted underline-offset-2",
    planned && "text-success",
    isDragging && "opacity-40",
  );
  const content = (
    <>
      {label}
      {primary && option.title ? <span className="font-normal text-text-secondary"> · {option.title}</span> : null}
    </>
  );
  if (mobile) {
    return (
      <ActionMenu
        actions={addCourseActions(id, plan, hidden)}
        trigger={
          <button type="button" title={alsoCounts} className={className}>
            {content}
          </button>
        }
      />
    );
  }
  const chip = (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      onClick={() => openPreview(id)}
      onMouseEnter={() => hoverCourse(id)}
      onMouseLeave={() => hoverCourse(null)}
      title={alsoCounts}
      className={className}
    >
      {content}
    </button>
  );
  // Primary rows get a "+" (add to the selected semester); inline "or …" alternatives stay text-only.
  if (!primary) return chip;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {chip}
      {!planned && <AddToSemesterButton courseId={id} code={option.code} className="ml-auto size-5" />}
    </span>
  );
}

function Check({ on }: { on: boolean }) {
  return (
    <span
      aria-label={on ? "Planned" : "Not planned"}
      className={cn(
        "mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border",
        on ? "border-success bg-success text-surface" : "border-border-strong bg-surface",
      )}
    >
      {on && (
        <svg viewBox="0 0 12 12" className="size-2.5" fill="none" stroke="currentColor" strokeWidth={2}>
          <path d="M2.5 6.2l2.3 2.3 4.7-5" />
        </svg>
      )}
    </span>
  );
}

function ChoiceRow({ choice, match, joined }: { choice: CourseChoice; match: number | null; joined?: boolean }) {
  // L11: an option counts for any row of its CourseDog group; show the row the student planned.
  const planned = match == null ? undefined : choice.options.find((o) => optionCourseIds(o).includes(match));
  const primary = (planned && optionAsRow(planned, match!)) ?? choice.options.find((o) => o.courseId != null) ?? choice.options[0];
  if (!primary) return null;
  const alternatives = choice.options.filter((o) => o !== planned && o !== primary && (o.code || o.courseId != null));
  return (
    <li className="py-0.5 max-lg:py-0">
      {/* Its own line, so the checkbox column stays aligned with the other rows. */}
      {joined && <span className="block pl-0.5 text-micro leading-none text-text-tertiary">and</span>}
      <div className="flex items-start gap-2">
        <Check on={match != null} />
        <div className="flex min-w-0 flex-1 flex-col">
          <OptionChip option={primary} primary planned={match != null} />
          {alternatives.length > 0 && (
            <span className="flex flex-wrap items-baseline gap-x-1.5 text-micro text-text-tertiary">
              or {alternatives.map((o) => <OptionChip key={o.groupId} option={o} />)}
            </span>
          )}
        </div>
      </div>
    </li>
  );
}

function Notes({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-micro text-text-tertiary">
      <button type="button" onClick={() => setOpen(!open)} className="underline decoration-dotted underline-offset-2 hover:text-text-secondary max-lg:min-h-6">
        {open ? "Hide notes" : "Notes"}
      </button>
      {open && <p className="mt-1 whitespace-pre-line">{text}</p>}
    </div>
  );
}

/** The catalog's description of a rule (C1): visible, clamped to three lines until expanded. */
function RuleDescription({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 220;
  return (
    <div className="text-micro text-text-secondary">
      <p className={cn("whitespace-pre-line", long && !open && "line-clamp-3")}>{text}</p>
      {long && (
        <button type="button" onClick={() => setOpen(!open)} className="text-accent hover:underline max-lg:min-h-6">
          {open ? "Less" : "More"}
        </button>
      )}
    </div>
  );
}

/**
 * C2: credit constraints planu.mn read from the catalog's wording. Hadi, 2026-11-04: they count toward
 * progress, tentatively, only for APAS-checked programs; elsewhere they're shown, as since 2026-10-28.
 */
/** Hadi's Claude, #153: what a counted program's "N cr planned" leaves out (caps only apply when counting). */
function capNote(p: ConstraintProgress, counted: boolean): string | null {
  if (!counted || p.planned == null) return null;
  if (p.constraint.kind === "max") return p.constraint.scope ? "If another list here also lists a course, it isn't counted against this limit; it counts in that list." : null;
  return "If a list inside it has an \"at most\" limit, credits over that limit don't count here.";
}

function CreditConstraints({ items, mode }: { items: ConstraintProgress[]; mode: CatalogTextMode }) {
  return (
    <div className="rounded-row border border-dashed border-border px-2 py-1.5 text-micro">
      <CatalogTextLabel
        mode={mode}
        what="these credit limits"
        shownTitle="planu.mn read these limits from the catalog's wording, so they may be off. They aren't counted in your progress yet; APAS or your advisor has the final word."
      />
      <ul>
        {items.map((p, i) => (
          <li key={i} title={p.constraint.sentence} className="flex items-baseline gap-2">
            <span className={cn("text-text-secondary", p.met && "text-success")}>
              {describeConstraint(p.constraint)}
              {p.constraint.source === "override" ? " (corrected by planu.mn)" : ""}
            </span>
            <span className="ml-auto shrink-0 text-text-tertiary">
              {p.planned == null ? "can't check" : `${p.planned} cr planned`}
              {p.constraint.kind === "max" && p.met === false && <span className="block text-right font-medium text-warning">over the {p.constraint.credits} cr limit</span>}
            </span>
            {capNote(p, mode.counted) && (
              <InfoTip content={capNote(p, mode.counted)!} label="How these credits were counted" className={cn("shrink-0 text-text-tertiary", TIP_HIT)}>
                ⓘ
              </InfoTip>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * C5: a course count planu.mn read from the catalog's wording for a rule whose data requires nothing
 * ("Students are required to take one upper division writing intensive course within the major").
 * Counted, tentatively, only for APAS-checked programs (Hadi, 2026-11-04).
 */
function RequiredCoursesBox({ count, mode }: { count: number; mode: CatalogTextMode }) {
  return (
    <div className="rounded-row border border-dashed border-border px-2 py-1.5 text-micro">
      <CatalogTextLabel
        mode={mode}
        what="this course count"
        shownTitle="planu.mn read this course count from the catalog's wording, so it may be off. It isn't counted in your progress yet; APAS or your advisor has the final word."
      />
      <p className="text-text-secondary">
        Catalog text says {count} {count === 1 ? "course is" : "courses are"} required from this list
      </p>
    </div>
  );
}

/**
 * C3: a course pattern planu.mn read from the catalog's wording for a rule that lists no courses
 * ("4xxx/5xxx EE, excluding EE 4981H"). Matching planned courses are listed; they count toward the credit
 * limits around them, tentatively, only for APAS-checked programs (Hadi, 2026-11-04).
 */
function CoursePatternBox({ pattern, matches, mode }: { pattern: CoursePattern; matches: PatternMatch[]; mode: CatalogTextMode }) {
  const searches = patternSearchLinks(pattern);
  return (
    <div className="flex flex-col gap-0.5 rounded-row border border-dashed border-border px-2 py-1.5 text-micro">
      <CatalogTextLabel
        mode={mode}
        what="this course pattern"
        shownTitle="planu.mn read this course pattern from the catalog's wording, so it may be off. Matching courses aren't counted in your progress yet; APAS or your advisor has the final word."
      />
      <p className="text-text-secondary" title={pattern.sentences.join("\n")}>
        Courses matching {describePattern(pattern)}
      </p>
      {pattern.exclude.length > 0 && <p className="text-text-secondary">Excluding {pattern.exclude.join(", ")}</p>}
      {pattern.include.length > 0 && <p className="text-text-secondary">Also counts: {pattern.include.join(", ")}</p>}
      <p className={matches.length ? "text-success" : "text-text-tertiary"}>
        {matches.length ? `Planned: ${matches.map((m) => `${m.code} (${m.credits} cr)`).join(", ")}` : "No planned course matches yet"}
      </p>
      {searches.length > 0 && (
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-text-tertiary">Find courses:</span>
          {searches.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => openSearchWith({ ...(s.dept ? { dept: s.dept } : {}), ...(s.level ? { level: s.level } : {}) })}
              title={`Open course search filtered to ${s.dept ?? "any department"}${s.level ? `, level ${s.level === 5000 ? "5xxx and up" : `${s.level / 1000}xxx`}` : ""}`}
              className="text-accent hover:underline max-lg:min-h-6"
            >
              {s.label}
            </button>
          ))}
        </p>
      )}
    </div>
  );
}

function ruleStatus(r: RuleResult): string | null {
  if (r.rule.kind === "courses") {
    const { minCourses, minCredits } = r.rule;
    if (minCourses === 0 && minCredits === 0) return "optional";
    const parts = [];
    if (minCourses > 0) parts.push(`${Math.min(r.coursesCount ?? 0, minCourses)}/${minCourses} course${minCourses === 1 ? "" : "s"}`);
    if (minCredits > 0) parts.push(`${r.credits ?? 0}/${minCredits} cr`);
    return parts.join(" · ");
  }
  if (r.rule.kind === "anyOf") return r.units ? "choose one" : null;
  if (r.rule.kind === "numberOf") {
    const count = r.rule.count ?? 1;
    const total = r.rule.totalCourses;
    return `${Math.min(r.areas ?? 0, count)}/${count} areas` + (total ? ` · ${Math.min(r.coursesCount ?? 0, total)}/${total} courses` : "");
  }
  if (r.rule.kind === "allOf") return r.units ? `${r.filled}/${r.units}` : null;
  return null;
}

/** C4: APAS pairs for one requirement: the requirement's own, and its rules' by rule id. */
export interface RequirementApas {
  requirement?: ApasPair;
  rules: Map<string, ApasPair>;
}

function RuleView({
  result,
  depth,
  hideTitle,
  apas,
  mode,
}: {
  result: RuleResult;
  depth: number;
  hideTitle?: boolean;
  apas?: Map<string, ApasPair>;
  mode: CatalogTextMode;
}) {
  const [showAll, setShowAll] = useState(false);
  const { rule } = result;
  const status = ruleStatus(result);
  const apasPair = apas?.get(rule.id);

  return (
    <div className={cn("flex flex-col gap-1", depth > 0 && "border-l border-border pl-2.5")}>
      {!hideTitle && (
        <div className="flex items-baseline gap-2">
          <span className={cn("font-medium", result.satisfied && result.units > 0 ? "text-success" : "text-text-primary")}>{rule.name}</span>
          {status && <span className="ml-auto shrink-0 text-micro text-text-tertiary">{status}</span>}
        </div>
      )}
      {apasPair && <ApasSaysLine pair={apasPair} />}
      {rule.description && <RuleDescription text={rule.description} />}
      {result.constraints?.length ? <CreditConstraints items={result.constraints} mode={mode} /> : null}
      {rule.kind === "courses" && rule.textMinCourses ? <RequiredCoursesBox count={rule.textMinCourses} mode={mode} /> : null}
      {rule.pattern && <CoursePatternBox pattern={rule.pattern} matches={result.patternMatches ?? []} mode={mode} />}
      {rule.notes && <Notes text={rule.notes} />}
      {rule.kind === "numberOf" && (
        <p className="text-micro text-text-secondary">
          Complete {rule.count ?? 1} of these {rule.children.length}
          {rule.totalCourses ? `, ${rule.totalCourses} courses in all` : ""}. A course counts in one of them only.
        </p>
      )}
      {rule.kind === "text" && <p className="text-text-secondary">{rule.text}</p>}
      {rule.kind === "courses" && (
        <ul>
          {(showAll ? rule.choices : rule.choices.slice(0, MAX_CHOICES)).map((choice, i) => (
            <ChoiceRow key={i} choice={choice} match={result.choiceMatches?.[i] ?? null} joined={!!choice.group && rule.choices[i - 1]?.group === choice.group} />
          ))}
          {rule.choices.length > MAX_CHOICES && (
            <li>
              <button type="button" onClick={() => setShowAll(!showAll)} className="text-micro text-accent hover:underline max-lg:min-h-6">
                {showAll ? "Show fewer" : `Show all ${rule.choices.length}`}
              </button>
            </li>
          )}
        </ul>
      )}
      {result.children && (
        <div className="flex flex-col gap-2">
          {result.children.map((c, i) => (
            <div key={c.rule.id} className="flex flex-col gap-1">
              {rule.kind === "anyOf" && i > 0 && <span className="text-micro font-semibold tracking-wide text-text-tertiary uppercase">or</span>}
              <RuleView result={c} depth={depth + 1} apas={apas} mode={mode} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * One requirement as an accordion item: progress ring, name, x/y; expands into its rules (A24–A25).
 * ⚠ N = its parts read from catalog text (Hadi, 2026-11-04), on every program; `mode` = whether its program
 * counts them (tentatively, APAS-checked programs only) or only shows them.
 */
export function RequirementItem({
  result,
  defaultOpen,
  apas,
  mode,
}: {
  result: RequirementResult;
  defaultOpen?: boolean;
  apas?: RequirementApas;
  mode: CatalogTextMode;
}) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  const readings = catalogTextReadings(result);
  const { requirement } = result;
  const single = result.rules.length === 1 && result.rules[0].rule.name.trim() === requirement.name.trim();
  const inside = apas ? [...apas.rules.values()] : [];
  const insideDisagree = inside.filter((p) => p.verdict === "disagree").length;

  return (
    <li className="rounded-card bg-surface shadow-card">
      {/* The ⚠ N tip is its own button (L16), so it sits beside the toggle, not inside it. */}
      <div className="flex w-full items-center">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2.5 py-2.5 pr-2.5 pl-3 text-left">
          <ProgressRing value={result.filled} total={result.units} />
          <span className="min-w-0 flex-1 font-medium">{requirement.name}</span>
        </button>
        <CatalogTextBadge
          n={readings.count}
          label={requirementLabel(readings.count)}
          title={requirementWarning(readings, mode)}
        />
        {/* The count stays part of the toggle's hit area (a second, keyboard-skipped target; the first button carries the state). */}
        <button type="button" tabIndex={-1} aria-hidden onClick={() => setOpen(!open)} className="shrink-0 self-stretch py-2.5 pr-3 pl-2.5 text-micro text-text-secondary">
          {result.filled}/{result.units}
        </button>
      </div>
      {apas?.requirement && (
        <div className="-mt-1 px-3 pb-2">
          <ApasSaysLine pair={apas.requirement} />
        </div>
      )}
      {!apas?.requirement && inside.length > 0 && !open && (
        <p className="-mt-1 px-3 pb-2 text-micro text-text-tertiary">
          APAS compared {inside.length} part{inside.length === 1 ? "" : "s"} inside
          {insideDisagree > 0 && <span className="font-medium text-warning"> · {insideDisagree} disagree{insideDisagree === 1 ? "s" : ""}</span>}
        </p>
      )}
      {open && (
        <div className="flex flex-col gap-3 border-t border-border px-3 py-2.5">
          {requirement.notes && <Notes text={requirement.notes} />}
          {result.constraints?.length ? <CreditConstraints items={result.constraints} mode={mode} /> : null}
          {result.rules.map((r) => (
            <RuleView key={r.rule.id} result={r} depth={0} hideTitle={single} apas={apas?.rules} mode={mode} />
          ))}
        </div>
      )}
    </li>
  );
}
