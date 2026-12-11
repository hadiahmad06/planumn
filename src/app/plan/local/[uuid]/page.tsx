import { Suspense } from "react";
import { PlanLoader } from "@/features/plans/PlanLoader";
import { localIdFromUrl } from "@/features/plans/localRepository";
/** Hadi's Claude. A plan saved in the browser; the URL carries the bare uuid and the `local-` prefix is added back. */
async function Loaded({ params }: { params: Promise<{ uuid: string }> }) {
  const id = localIdFromUrl((await params).uuid);
  return <PlanLoader key={id} id={id} local />;
}
export default function Page(props: { params: Promise<{ uuid: string }> }) {
  return (
    <Suspense fallback={<p className="p-8">Loading your plan…</p>}>
      <Loaded {...props} />
    </Suspense>
  );
}
