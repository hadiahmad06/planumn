"use client";

import { useEffect, useState } from "react";
import type { Plan } from "@/domain/plan";
import type { Requirement, Rule } from "@/domain/requirements";
import { Button } from "@/components/ui/Button";
import { CloseIcon, CompassIcon, LayersIcon, ListCheckIcon } from "@/components/ui/icons";
import { LibEdCoverage } from "@/features/libed/LibEdCoverage";
import { MinorFinder } from "@/features/minors/MinorFinder";
import { PrereqChain } from "@/features/unlocks/PrereqChain";
import { planActions } from "@/features/plan-editor/store";
import { useDisplaySettings } from "@/features/plan-editor/displaySettings";
import { cn } from "@/components/ui/cn";
import { canRetryProgram, loadProgram, usePrograms } from "./programStore";
import { programName } from "./programOptions";
import { apasPairIndex } from "@/domain/apasCompare";
import { AdmissionChecklist } from "./AdmissionChecklist";
import { catalogTextMode, ProgramCatalogTextBadge } from "./CatalogTextWarning";
import { ApasProgramSummary } from "./ApasSays";
import { DoubleDipFinder } from "./DoubleDipFinder";
import { ProgramPicker } from "./ProgramPicker";
import { RequirementRowsSkeleton, rememberRowCount } from "./RequirementsSkeleton";
import { openRailTool, useDoubleDipCount } from "./railTools";
import { RequirementItem, type RequirementApas } from "./RequirementItem";
import { useApasComparisons } from "./useApasComparison";
import { useAudit } from "./useAudit";

/** Tools strip buttons: quiet bordered chips with an accent icon, so the strip reads as a toolset, not as calls to action. */
const TOOL = "hit-area gap-1.5! border-border-strong! bg-surface! hover:bg-sunken! hover:border-accent! px-2.5! text-text-primary! [&_svg]:text-accent";

/** Searchable text of a rule: its name, notes, and listed course codes/titles (not JSON keys or ids). */
function ruleText(rule: Rule): string[] {
  const own = [rule.name, rule.notes ?? ""];
  if (rule.kind === "courses") return [...own, ...rule.choices.flatMap((c) => c.options.flatMap((o) => [o.code ?? "", o.title ?? "", ...o.rows.map((r) => r.code)]))];
  if (rule.kind === "text") return [...own, rule.text];
  return [...own, ...rule.children.flatMap(ruleText)];
}

/** True if the requirement's name, a rule name/notes, or a listed course code/title matches the filter (A28). */
export function matchesFilter(r: Requirement, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [r.name, r.notes ?? "", ...r.rules.flatMap(ruleText)].some((t) => t.toLowerCase().includes(q));
}

/** Left rail: the plan's programs and their requirements (A22–A28). */
export function RequirementsRail({ plan }: { plan: Plan }) {
  const entries = usePrograms(plan.programs);
  const { results, planned } = useAudit(plan);
  // C4: APAS's own results, when an audit for one of these programs was imported in this tab.
  const apas = useApasComparisons(results, planned);
  const [query, setQuery] = useState("");
  const [hideDone, setHideDone] = useState(false);
  const dips = useDoubleDipCount();
  // Hadi's Claude, 2026-12-14: each program's requirements list collapses; the choice persists per program id.
  const collapsedPrograms = useDisplaySettings((s) => s.collapsedPrograms);
  const toggleProgram = useDisplaySettings((s) => s.toggleProgram);
  // #214: remember how many requirements each program had, so its loading skeleton is as tall as the real list.
  useEffect(() => {
    for (const r of results) rememberRowCount(r.program.id, r.requirements.length);
  }, [results]);
  const loading = plan.programs.some((id) => {
    const e = entries[id];
    return !e || e.status === "loading";
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 className="text-micro font-semibold tracking-wide text-text-secondary uppercase">Requirements</h2>
        {plan.programs.length === 0 && (
          <p className="text-text-secondary">Add a major or minor to see its requirements, then drag courses from here into your semesters.</p>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {plan.programs.map((id) => (
            <span key={id} className="flex items-center gap-1 rounded-full bg-accent-soft py-0.5 pr-0.5 pl-3 text-[13px] text-accent">
              {programName(id)}
              <button type="button" onClick={() => planActions.removeProgram(id)} aria-label={`Remove ${programName(id)}`} className="hit-area inline-flex size-6 pointer-coarse:size-11 cursor-pointer items-center justify-center rounded-full hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent">
                <CloseIcon size={12} />
              </button>
            </span>
          ))}
          <ProgramPicker selected={plan.programs} />
        </div>
      </div>

      {/* Tools: the finders further down the rail, one click away (scroll to, expand and focus them). */}
      <div className="flex flex-col gap-1.5" role="group" aria-label="Planning tools">
        <h2 className="text-micro font-semibold tracking-wide text-text-secondary uppercase">Tools</h2>
        <div className="flex flex-wrap gap-1.5 pointer-coarse:gap-3">
          <Button variant="ghost" size="sm" className={TOOL} icon={<CompassIcon />} onClick={() => openRailTool("minors")}>
            Find a minor
          </Button>
          {plan.programs.length > 0 && (
            <Button variant="ghost" size="sm" className={TOOL} icon={<LayersIcon />} disabled={dips === "loading"} onClick={() => openRailTool("double-dips")}>
              Double-dips{dips === "loading" ? " (…)" : dips != null ? ` (${dips})` : ""}
            </Button>
          )}
          <Button variant="ghost" size="sm" className={TOOL} icon={<ListCheckIcon />} onClick={() => openRailTool("prereq-chain")}>
            Prereq chain
          </Button>
        </div>
      </div>

      {plan.programs.length > 0 && (
        <div className="flex flex-col gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter requirements or courses"
            aria-label="Filter requirements"
            className="w-full rounded-full border border-border bg-surface px-3 py-1.5 outline-none placeholder:text-text-tertiary focus:border-accent"
          />
          <label className="flex items-center gap-2 text-micro text-text-secondary hit-area pointer-coarse:min-h-11">
            <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} className="accent-accent" />
            Hide completed requirements
          </label>
        </div>
      )}

      {plan.programs.map((id) => {
        const entry = entries[id];
        const result = results.find((r) => r.program.id === id);
        const shown = result?.requirements.filter((r) => matchesFilter(r.requirement, query) && !(hideDone && r.satisfied)) ?? [];
        const compared = apas.get(id);
        const index = compared && apasPairIndex(compared.comparison);
        const apasFor = (requirementId: string): RequirementApas | undefined =>
          index && { requirement: index.requirements.get(requirementId), rules: index.rules.get(requirementId) ?? new Map() };
        // Hadi, 2026-11-04: ⚠ N = requirements that aren't "full", on every program; only APAS-checked
        // programs count their catalog-text readings, tentatively.
        const mode = result && catalogTextMode(result);
        // A filter always shows matches: a collapsed program opens while the query is non-empty (without changing the saved choice).
        const filtering = query.trim().length > 0;
        const collapsed = collapsedPrograms.includes(id) && !filtering;
        const bodyId = `program-${id}-requirements`;
        return (
          <section key={id} className="flex flex-col gap-2">
            <div className="flex items-baseline gap-2">
              <h3 className="min-w-0 flex-1 font-semibold">
                <button
                  type="button"
                  onClick={() => !filtering && toggleProgram(id)}
                  aria-expanded={!collapsed}
                  aria-disabled={filtering || undefined}
                  title={filtering ? "Clear the filter to collapse this program" : undefined}
                  aria-controls={bodyId}
                  className="hit-area -ml-1 flex min-h-6 pointer-coarse:min-h-11 pointer-coarse:items-center w-full cursor-pointer items-baseline gap-1.5 rounded-row px-1 text-left font-semibold hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <span aria-hidden className={cn("inline-block shrink-0 text-micro text-text-tertiary transition-transform", !collapsed && "rotate-90")}>
                    ▶
                  </span>
                  <span className="min-w-0">{result?.program.name ?? programName(id)}</span>
                </button>
              </h3>
              {result && <ProgramCatalogTextBadge result={result} />}
              {result && (
                <span className="shrink-0 text-micro text-text-secondary">
                  {result.filled}/{result.units}
                </span>
              )}
            </div>
            <div id={bodyId} className={cn("flex flex-col gap-2", collapsed && "hidden")}>
            {/* B17: UMN's own sample plan for the program, linked rather than copied (Hadi, 2026-10-27). */}
            {result?.program.samplePlanUrl && (
              <a
                href={result.program.samplePlanUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hit-row -mt-1 self-start text-micro text-accent underline"
                title="The department's suggested semester-by-semester plan on UMN's sample plan site. Opens in a new tab."
              >
                Sample four-year plan (UMN) ↗
              </a>
            )}
            {(!entry || entry.status === "loading") && <RequirementRowsSkeleton programId={id} />}
            {entry?.status === "error" && (
              <p className="text-danger">
                {entry.http === 404 ? (
                  // A 404 repeats on retry, and the bare "Program not found" didn't say which program (UI audit #267 R4).
                  <>
                    {programName(id) === id ? `Program ${id}` : programName(id)} isn&apos;t in this catalog year, so its requirements can&apos;t be shown. Remove it with the × above, or pick another program.
                  </>
                ) : (
                  <>{entry.message}</>
                )}
                {canRetryProgram(entry) && (
                  <>
                    {" "}
                    <button type="button" onClick={() => void loadProgram(id, true)} className="underline hit-row">
                      Retry
                    </button>
                  </>
                )}
              </p>
            )}
            {compared && <ApasProgramSummary audit={compared.audit} comparison={compared.comparison} />}
            {result && <AdmissionChecklist plan={plan} result={result} />}
            {result && mode && (
              <ul className="flex flex-col gap-1.5">
                {shown.map((r) => (
                  <RequirementItem
                    key={r.requirement.id}
                    result={r}
                    defaultOpen={query.trim().length > 0}
                    apas={apasFor(r.requirement.id)}
                    mode={mode}
                  />
                ))}
                {shown.length === 0 && <li className="text-text-tertiary">{query ? "No matching requirements" : "All requirements completed"}</li>}
              </ul>
            )}
            </div>
          </section>
        );
      })}

      <DoubleDipFinder plan={plan} results={results} loading={loading} />

      {/* B3, Ishaan's Claude: Twin Cities Lib Ed designation coverage. */}
      <LibEdCoverage plan={plan} />
      <MinorFinder plan={plan} /> {/* B14, Ishaan's Claude */}
      <PrereqChain plan={plan} /> {/* B22, Ishaan's Claude */}
    </div>
  );
}
