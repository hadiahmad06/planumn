import { CATALOG_DATA_THROUGH } from "@/domain/dataSources";
import { SiteHeader, SiteFooter } from "@/features/marketing/SiteChrome";
import { LandingActions } from "@/features/marketing/LandingActions";
import { PlanPreview } from "@/features/marketing/PlanPreview";
import { FeatureGrid } from "@/features/marketing/FeatureGrid";
/** Written by Michael's Codex; hero, plan preview and feature cards reworked by Hadi's Claude. */
export default function Home() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-6">
        <section className="grid items-start gap-10 pb-6 pt-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-14 lg:pt-14">
          <div className="lg:sticky lg:top-8 lg:pt-10">
            <h1 className="max-w-xl text-5xl font-semibold leading-[1.06] tracking-tight sm:text-6xl lg:text-5xl xl:text-[3.1rem]">
              <span className="block">Your degree.</span>{" "}
              <span className="block text-balance">A plan you can see.</span>
            </h1>
            <p className="mb-8 mt-6 max-w-lg text-lg leading-relaxed text-text-secondary">
              Make room for your major, your interests, and everything that
              comes next. Map your University of Minnesota courses, semester by
              semester.
            </p>
            <LandingActions />
          </div>
          <PlanPreview />
        </section>
        <FeatureGrid />
        <p className="mt-16 max-w-3xl text-sm leading-relaxed text-text-secondary">
          Planumn is an independent student project, not an official UMN degree
          audit. Catalog and grade data currently run through{" "}
          {CATALOG_DATA_THROUGH}. Confirm
          requirements and future offerings with your advisor and the University
          catalog.
        </p>
      </main>
      <SiteFooter />
    </>
  );
}
