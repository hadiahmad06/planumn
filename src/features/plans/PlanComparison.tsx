"use client";
import { plural } from "@/domain/plural";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ArrowLeftIcon, CopyIcon, PlusIcon, UndoIcon, UserIcon } from "@/components/ui/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Plan } from "@/domain/plan";
import {
  plannedCourseIds,
  semesterKindLabel,
  PRIOR_CREDIT_LABEL,
} from "@/domain/plan";
import { TWIN_CITIES_LIBED } from "@/domain/libed";
import { termLabel } from "@/domain/terms";
import { courseCode, formatCredits } from "@/domain/course";
import { useAuth } from "@/features/auth/useAuth";
import { UserMenu } from "@/features/auth/UserMenu";
import { fetchCourses, useCourseCache } from "@/features/catalog/courseCache";
import { programName } from "@/features/requirements/programOptions";
import { CloudPlanRepository } from "./clientRepository";
import { LocalPlanRepository, isLocalPlanId, localPlanPath } from "./localRepository";
import {
  comparePlans,
  duplicatePlan,
  type ComparedCourse,
  type ComparedPlaceholder,
  type CourseDifference,
} from "./compare";
const repo = new CloudPlanRepository();
const DIFFERENCE: Record<CourseDifference, string> = {
  same: "Same course and lock",
  "lock-changed": "Different lock state",
  "different-term": "Also in another term of the other plan",
  "only-here": "Extra entry in this term",
};

/** Written by Michael's Codex. Compare owned snapshots without mounting the editor or autosaving either input. */
export function PlanComparison() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<{
    owner?: string;
    plans?: Plan[];
    error?: string;
  }>({});
  // Plans saved in the browser (Hadi's Claude, 2026-12-11): compared alongside account plans, signed in or not.
  const [browserPlans, setBrowserPlans] = useState<Plan[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<[string, string]>(["", ""]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [catalogError, setCatalogError] = useState(false);
  const courses = useCourseCache((s) => s.courses);
  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => new LocalPlanRepository(window.localStorage).list())
      .then(
        (rows) => active && setBrowserPlans(rows.filter((plan) => plan.id && !plan.deletion_scheduled_at)),
        () => active && setBrowserPlans([]),
      );
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!user) return;
    let active = true;
    repo.list().then(
      (rows) => {
        if (!active) return;
        setState({
          owner: user.id,
          plans: rows.filter((plan) => plan.id && !plan.deletion_scheduled_at),
        });
      },
      (e) => {
        if (active)
          setState({
            owner: user.id,
            error:
              e instanceof Error
                ? e.message
                : "Your plans could not be loaded.",
          });
      },
    );
    return () => {
      active = false;
    };
  }, [user, attempt]);
  const current = user && state.owner === user.id ? state : {};
  const accountPlans = current.plans ?? [];
  // Ready once the browser plans are read and, signed in, the account's plans too.
  const allPlans =
    loading || browserPlans === null || (user && !current.plans && !current.error)
      ? undefined
      : [...accountPlans, ...browserPlans];
  const pick = (side: 0 | 1) =>
    allPlans?.find((plan) => plan.id === selected[side]) ??
    (side === 0 ? allPlans?.[0] : (allPlans?.[1] ?? allPlans?.[0]));
  const left = pick(0);
  const right = pick(1);
  const ids = [
    ...new Set([
      ...(left ? plannedCourseIds(left) : []),
      ...(right ? plannedCourseIds(right) : []),
    ]),
  ].join(",");
  useEffect(() => {
    let active = true;
    if (ids)
      void fetchCourses(ids.split(",").map(Number)).catch(() => {
        if (active) setCatalogError(true);
      });
    return () => {
      active = false;
    };
  }, [ids]);
  async function duplicate(plan: Plan) {
    if (busy) return;
    setBusy(plan.id);
    setError("");
    try {
      // A browser plan is copied in the browser; an account plan in the account.
      const inBrowser = isLocalPlanId(plan.id);
      const saved = await (inBrowser ? new LocalPlanRepository(window.localStorage) : repo).save(duplicatePlan(plan));
      if (!saved.id)
        throw new Error(
          "The copy could not be opened. Check My Plans before retrying.",
        );
      router.push(inBrowser ? localPlanPath(saved.id) : `/plan/${encodeURIComponent(saved.id)}`);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Your copy could not be saved.",
      );
      setBusy(null);
    }
  }
  function list(
    entries: ComparedCourse[],
    present: boolean,
    hasSlots: boolean,
  ) {
    return entries.length ? (
      <ul className="space-y-3">
        {entries.map(({ course: entry, difference }, index) => {
          const course = courses[entry.id];
          return (
            <li
              key={`${entry.id}-${index}`}
              className="rounded-row border border-border p-3 text-sm"
            >
              <p className="font-medium">
                {course ? courseCode(course) : "Unknown course"}
                {entry.lock === "locked" && " · Locked"}
                {entry.lock === "autofilled" && " · Autofilled"}
              </p>
              <p className="mt-1 break-words text-xs text-text-secondary">
                {course
                  ? `${course.title} · ${formatCredits(course.credits)} cr`
                  : "Catalog details unavailable or loading"}
              </p>
              <p
                className={`mt-2 text-xs ${difference === "same" ? "text-text-secondary" : "font-medium text-accent"}`}
              >
                {DIFFERENCE[difference]}
              </p>
            </li>
          );
        })}
      </ul>
    ) : hasSlots ? null : (
      <p className="text-sm text-text-tertiary">
        {present ? "No entries in this term" : "Term is not in this plan"}
      </p>
    );
  }
  function slots(entries: ComparedPlaceholder[]) {
    if (!entries.length) return null;
    return (
      <div className="mt-3">
        <h4 className="mb-2 text-xs font-medium">Placeholder slots</h4>
        <ul className="space-y-3">
          {entries.map(({ placeholder, difference }, i) => (
            <li
              key={`${placeholder.key}-${i}`}
              className="rounded-row border border-border p-3 text-sm"
            >
              <p className="break-words font-medium">{placeholder.label}</p>
              <p className="mt-1 text-xs text-text-secondary">
                {placeholder.credits} cr
                {placeholder.libEd
                  ? ` · ${TWIN_CITIES_LIBED.find((tag) => tag.code === placeholder.libEd)?.label ?? placeholder.libEd}`
                  : ""}
              </p>
              <p
                className={`mt-2 text-xs ${difference === "same" ? "text-text-secondary" : "font-medium text-accent"}`}
              >
                {difference === "same"
                  ? "Same slot contents"
                  : difference === "changed"
                    ? "Slot contents differ"
                    : difference === "different-term"
                      ? "Same slot contents appear in another term of the other plan"
                      : "Extra slot in this term"}
              </p>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <main className="mx-auto max-w-5xl px-6 py-8">
      <nav className="mb-10 flex items-center justify-between">
        <ButtonLink href="/plans" variant="ghost" icon={<ArrowLeftIcon />} className="-ml-5">
          My Plans
        </ButtonLink>
        <UserMenu />
      </nav>
      <h1 className="text-title font-semibold">Compare plans</h1>
      <p className="mt-3 max-w-2xl text-text-secondary">
        Explore two saved plans side by side, in your account or in your browser. Comparing does not change either
        plan. Duplicate a plan to try a new path in its own copy.
      </p>
      <p className="mt-2 max-w-2xl text-xs text-text-secondary">
        Placeholders count as the same when their name, credits and Lib Ed tag
        match. Prior credit is compared as one group, whatever date it is
        filed under.
      </p>
      {loading ? (
        <p role="status" className="mt-6">
          Checking your account…
        </p>
      ) : user && current.error ? (
        <p role="alert" className="mt-6 text-danger">
          {current.error}{" "}
          <Button
            size="sm"
            variant="secondary"
            icon={<UndoIcon />}
            className="ml-1 align-middle"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Retry
          </Button>
        </p>
      ) : !allPlans ? (
        <p role="status" className="mt-6">
          Loading your plans…
        </p>
      ) : !allPlans.length ? (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <span>You have no active saved plans.</span>
          <ButtonLink href="/plan/new" icon={<PlusIcon />}>
            Create a plan
          </ButtonLink>
          {!user && (
            <ButtonLink href="/auth?next=%2Fplans%2Fcompare" variant="secondary" icon={<UserIcon />}>
              Sign in
            </ButtonLink>
          )}
        </div>
      ) : (
        <>
          {!user && (
            <p className="mt-4 text-sm text-text-secondary">
              Comparing plans saved in your browser.{" "}
              <Link href="/auth?next=%2Fplans%2Fcompare" className="rounded-sm font-medium text-accent underline underline-offset-2">
                Sign in
              </Link>{" "}
              to compare plans in your account too.
            </p>
          )}
          <div className="my-7 grid gap-4 md:grid-cols-2">
            {([0, 1] as const).map((side) => {
              const plan = side === 0 ? left : right;
              return (
                <section
                  key={side}
                  className="min-w-0 space-y-3 rounded-card border border-border-strong bg-surface p-4"
                >
                  <label
                    className="block text-sm font-medium"
                    htmlFor={`compare-${side}`}
                  >
                    {side === 0 ? "Left plan" : "Right plan"}
                  </label>
                  <select
                    id={`compare-${side}`}
                    value={plan?.id ?? ""}
                    onChange={(e) =>
                      setSelected([
                        side === 0 ? e.target.value : (left?.id ?? ""),
                        side === 1 ? e.target.value : (right?.id ?? ""),
                      ])
                    }
                    className="w-full rounded-row border border-border-strong bg-surface p-2"
                  >
                    {[
                      { label: "In your account", plans: accountPlans },
                      { label: "In your browser", plans: browserPlans ?? [] },
                    ]
                      .filter((group) => group.plans.length)
                      .map((group) => (
                        <optgroup key={group.label} label={group.label}>
                          {group.plans.map((p) => (
                            <option key={p.id} value={p.id!}>
                              {p.title || "Untitled plan"}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                  </select>
                  {plan && (
                    <>
                      <p className="text-sm text-text-secondary">
                        {plural(
                          plan.semesters.reduce(
                            (n, s) => n + s.courses.length,
                            0,
                          ),
                          "course",
                        )}{" "}
                        ·{" "}
                        {plural(
                          plan.semesters.reduce(
                            (n, s) => n + (s.placeholders?.length ?? 0),
                            0,
                          ),
                          "placeholder",
                        )}{" "}
                        ·{" "}
                        {plan.programs.length
                          ? plan.programs.map(programName).join("; ")
                          : "No programs selected"}
                      </p>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<CopyIcon />}
                        disabled={Boolean(busy)}
                        onClick={() => void duplicate(plan)}
                      >
                        {busy === plan.id
                          ? "Saving copy…"
                          : "Duplicate this plan"}
                      </Button>
                    </>
                  )}
                </section>
              );
            })}
          </div>
          {error && (
            <p role="alert" className="my-4 text-danger">
              {error}
            </p>
          )}
          {catalogError && (
            <p role="alert" className="my-4 text-sm text-danger">
              Some catalog details could not load.{" "}
              <Button
                size="sm"
                variant="secondary"
                className="ml-1 align-middle"
                onClick={() => {
                  setCatalogError(false);
                  void fetchCourses(
                    ids.split(",").filter(Boolean).map(Number),
                  ).catch(() => setCatalogError(true));
                }}
              >
                Retry catalog
              </Button>
            </p>
          )}
          {left && right && (
            <div className="space-y-5">
              {comparePlans(left, right).map((term) => (
                <section
                  key={term.key}
                  className="rounded-card border border-border bg-surface p-4"
                >
                  <h2 className="mb-4 font-semibold">
                    {term.key === "prior"
                      ? PRIOR_CREDIT_LABEL
                      : termLabel(term.index)}
                  </h2>
                  {term.leftPresent &&
                    term.rightPresent &&
                    term.leftKind !== term.rightKind && (
                      <p className="mb-3 text-xs font-medium text-accent">
                        Semester type differs between these plans.
                      </p>
                    )}
                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <h3 className="mb-2 text-xs font-medium text-text-secondary">
                        Left: {left.title || "Untitled plan"}
                      </h3>
                      {term.leftPresent && (
                        <p className="mb-3 text-xs text-text-secondary">
                          {semesterKindLabel(term.leftKind) ??
                            "Regular semester"}
                        </p>
                      )}
                      {list(
                        term.left,
                        term.leftPresent,
                        term.leftSlots.length > 0,
                      )}
                      {slots(term.leftSlots)}
                    </div>
                    <div>
                      <h3 className="mb-2 text-xs font-medium text-text-secondary">
                        Right: {right.title || "Untitled plan"}
                      </h3>
                      {term.rightPresent && (
                        <p className="mb-3 text-xs text-text-secondary">
                          {semesterKindLabel(term.rightKind) ??
                            "Regular semester"}
                        </p>
                      )}
                      {list(
                        term.right,
                        term.rightPresent,
                        term.rightSlots.length > 0,
                      )}
                      {slots(term.rightSlots)}
                    </div>
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}
