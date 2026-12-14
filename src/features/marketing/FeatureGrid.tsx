import type { ReactNode } from "react";
import {
  ArrowRightIcon,
  BarChartIcon,
  CompareIcon,
  CompassIcon,
  LayersIcon,
  ListCheckIcon,
  ShareIcon,
  SparkleIcon,
  UploadIcon,
  AlertIcon,
} from "@/components/ui/icons";
import { ButtonLink } from "@/components/ui/Button";

/**
 * The home page's feature cards (Hadi's Claude). Every card describes something the app does today (the
 * source is named in `source`); a card links to its page only where one exists outside a plan.
 * Not advertised on purpose: APAS import (behind NEXT_PUBLIC_APAS_IMPORT, off in production).
 */
interface Feature {
  icon: ReactNode;
  title: string;
  text: string;
  /** Where it lives in the code, for the next person who edits this list. */
  source: string;
  link?: { href: string; label: string };
}

const FEATURES: Feature[] = [
  {
    icon: <ListCheckIcon size={20} />,
    title: "Requirements, tracked",
    text: "Add a major or minor and watch each requirement fill in as you plan. Drag a listed course straight into a semester.",
    source: "features/requirements/RequirementsRail",
  },
  {
    icon: <SparkleIcon size={20} />,
    title: "Autofill what’s left",
    text: "Get suggestions for your remaining semesters from the requirements you haven’t met. Nothing is added until you say so.",
    source: "features/plan-editor/AutofillButton",
  },
  {
    icon: <LayersIcon size={20} />,
    title: "Double-dip finder",
    text: "Spot courses that count toward two or more unfinished requirements or Lib Ed designations at once.",
    source: "features/requirements/DoubleDipFinder",
  },
  {
    icon: <CompassIcon size={20} />,
    title: "Minor finder",
    text: "See which UMN minors your planned courses already count toward, ranked by how close you are.",
    source: "features/minors/MinorFinder",
  },
  {
    icon: <BarChartIcon size={20} />,
    title: "Know a course first",
    text: "Read the description, past grades and when it has been offered before you commit a semester to it, with Gopher Grades one click away.",
    source: "features/preview/CourseDetails",
  },
  {
    icon: <AlertIcon size={20} />,
    title: "Plan check",
    text: "Catch missing prerequisites, terms a course hasn’t run in, heavy loads, and how far you are toward 120 credits.",
    source: "features/plan-editor/HealthPanel",
  },
  {
    icon: <UploadIcon size={20} />,
    title: "Import your transcript",
    text: "Upload your unofficial UMN transcript and the courses you’ve taken are matched and placed for you.",
    source: "app/plan/import",
    link: { href: "/plan/import", label: "Import a transcript" },
  },
  {
    icon: <ShareIcon size={20} />,
    title: "Share a snapshot",
    text: "Send a read-only link to your plan for an advisor, a friend or a parent. No account needed to view it.",
    source: "features/sharing/SharePlanButton",
  },
  {
    icon: <CompareIcon size={20} />,
    title: "Compare and recover",
    text: "Try a different path in a copy and compare the two. Deleted plans wait in a recycle bin for 30 days.",
    source: "app/plans/compare, features/plans/MyPlans",
    link: { href: "/plans/compare", label: "Compare plans" },
  },
];

export function FeatureGrid() {
  return (
    <section aria-labelledby="features-heading" className="mt-20 lg:mt-28">
      <div className="max-w-2xl">
        <h2 id="features-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Everything between you and graduation.
        </h2>
        <p className="mt-3 text-lg leading-relaxed text-text-secondary">
          Planning tools that work from your real requirements and UMN’s course data, not a blank spreadsheet.
        </p>
      </div>
      <ul className="mt-10 grid gap-4 sm:grid-cols-2 md:grid-cols-3">
        {FEATURES.map((f) => (
          <li
            key={f.title}
            className="flex flex-col rounded-card border border-border bg-surface p-5 shadow-card transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-overlay motion-reduce:transition-none"
          >
            <span className="flex size-10 items-center justify-center rounded-row bg-accent-soft text-accent">{f.icon}</span>
            <h3 className="mt-4 text-lg font-semibold">{f.title}</h3>
            <p className="mt-1.5 flex-1 leading-relaxed text-text-secondary">{f.text}</p>
            {f.link && (
              <ButtonLink href={f.link.href} variant="secondary" size="sm" icon={<ArrowRightIcon size={14} />} className="mt-4 self-start">
                {f.link.label}
              </ButtonLink>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
