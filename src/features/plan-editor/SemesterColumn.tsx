"use client";

import { useDndContext, useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useState } from "react";
import { formatCredits } from "@/domain/course";
import { placeholderCredits, SEMESTER_KINDS, semesterKindLabel, semesterTitle, type Semester } from "@/domain/plan";
import { compareTerms } from "@/domain/terms";
import { currentTerm } from "@/domain/health";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { cn } from "@/components/ui/cn";
import { Button } from "@/components/ui/Button";
import { CalendarIcon, DotsIcon, PlusIcon } from "@/components/ui/icons";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { useCreditTotal } from "@/features/catalog/courseCache";
import { CourseCard } from "./CourseCard";
import { PlaceholderCard } from "./PlaceholderCard";
import { PlaceholderDialog } from "./PlaceholderDialog";
import { RegistrationDialog } from "./RegistrationDialog";
import { SemesterFrame } from "./SemesterFrame";
import { WorkloadBadge } from "./WorkloadBadge";
import { cardIds, semesterId, type DragData, type DropData } from "./dnd";
import { issueKey } from "./useHealth";
import type { HealthIssue } from "@/domain/health";
import { planActions, useEditorUi } from "./store";
import { ContextMenu } from "@/components/ui/ContextMenu";
import { useIsMobile } from "@/hooks/useIsMobile";

/** Quiet "Add placeholder" affordance: muted until hovered or focused, 24px+ target, so a plan full of empty semesters stays calm. */
function AddPlaceholderLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-6 shrink-0 items-center gap-1 rounded-full px-2 whitespace-nowrap text-micro font-medium text-text-secondary transition-colors hover:bg-accent-soft hover:text-accent focus-visible:bg-accent-soft focus-visible:text-accent focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
    >
      <PlusIcon size={12} />
      Add placeholder
    </button>
  );
}

export function SemesterColumn({ semester, issues }: { semester: Semester; issues: Map<string, HealthIssue[]> }) {
  const data: DropData = { type: "semester", term: semester.index };
  const { setNodeRef } = useDroppable({ id: semesterId(semester.index), data });
  // Card droppables win collision detection over the semester, so `isOver` alone misses most of a populated
  // semester (#187). The drop target is the semester when `over` is it or any card inside it. Hovering a card in
  // the course's own semester is a reorder (the cards shift to show it), not a move into the term, so no highlight.
  const { active, over } = useDndContext();
  const overData = over?.data.current as DropData | undefined;
  const activeData = active?.data.current as DragData | undefined;
  const isOver =
    !!overData &&
    overData.type !== "cancel" &&
    overData.term === semester.index &&
    !(overData.type === "planned" && activeData?.type === "planned" && activeData.term === semester.index);
  const courseCredits = useCreditTotal(semester.courses.map((c) => c.id));
  // B2: placeholder slots count toward the semester's credits.
  const slots = semester.placeholders ?? [];
  const slotCredits = placeholderCredits(semester);
  const credits = { min: courseCredits.min + slotCredits, max: courseCredits.max + slotCredits };
  const [confirming, setConfirming] = useState(false);
  const [addingSlot, setAddingSlot] = useState(false);
  const [registering, setRegistering] = useState(false);
  // The prior-credit semester (B18) is named by its kind, never by its placeholder term.
  const label = semesterTitle(semester);

  const selected = useEditorUi((s) => s.selectedTerm === semester.index);
  const mobile = useIsMobile();
  const selectTerm = useEditorUi((s) => s.selectTerm);

  const prior = semester.kind === "prior";
  // For prior credit the heading already is the kind label, so no chip repeating it.
  const kindLabel = prior ? null : semesterKindLabel(semester.kind);
  const remove = () => (semester.courses.length || slots.length ? setConfirming(true) : planActions.removeSemester(semester.index));

  // Register is for the semester in progress and later ones; a past semester's courses are already taken.
  const canRegister = !prior && semester.courses.length > 0 && compareTerms(semester.index, currentTerm(new Date())) >= 0;

  const ids = cardIds(semester.index, semester.courses);
  return (
    // Right-clicking a course opens the course menu instead (Radix skips the outer menu then).
    <ContextMenu actions={[{ label: `Remove ${label}`, run: remove, danger: true }]}>
    <SemesterFrame
      sectionRef={setNodeRef}
      label={label}
      state={isOver ? "over" : selected ? "selected" : "idle"}
      heading={
        <button
          type="button"
          onClick={() => selectTerm(selected ? null : semester.index)}
          aria-pressed={selected}
          aria-label={selected ? `${label}, selected: + and Enter add courses here` : `Select ${label}: + and Enter add courses here`}
          title={selected ? "Deselect" : "Select: + and Enter add courses here"}
          className={cn(
            "rounded-row text-micro font-semibold tracking-wide whitespace-nowrap uppercase hover:text-accent",
            selected ? "text-accent" : "text-text-secondary",
          )}
        >
          {label}
        </button>
      }
      kindLabel={kindLabel}
      credits={formatCredits(credits)}
      badge={!prior && <WorkloadBadge semester={semester} />}
      menu={
        <Menu
          trigger={
            <button type="button" aria-label={`${label} options`} className="-my-1 -mr-1 flex size-8 min-w-8 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-surface hover:text-text-primary focus-visible:outline-2 focus-visible:outline-accent">
              <DotsIcon />
            </button>
          }
        >
          <MenuItem onSelect={() => setRegistering(true)}>Register for this semester…</MenuItem>
          <MenuItem onSelect={() => setAddingSlot(true)}>Add placeholder…</MenuItem>
          {!prior && SEMESTER_KINDS.filter((k) => k.kind !== semester.kind).map((k) => (
            <MenuItem key={k.kind} onSelect={() => planActions.setSemesterKind(semester.index, k.kind)}>
              Mark as {k.label.toLowerCase()}
            </MenuItem>
          ))}
          {semester.kind && !prior && <MenuItem onSelect={() => planActions.setSemesterKind(semester.index, null)}>Mark as regular semester</MenuItem>}
          <MenuItem danger onSelect={remove}>Remove {label}</MenuItem>
        </Menu>
      }
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="flex flex-1 flex-col gap-1.5">
          {semester.courses.map((c, i) => (
            <CourseCard key={ids[i]} sortableId={ids[i]} term={semester.index} index={i} planned={c} issues={issues.get(issueKey(semester.index, c.id))} />
          ))}
          {slots.map((slot) => (
            <PlaceholderCard key={slot.key} term={semester.index} slot={slot} />
          ))}
          {semester.courses.length === 0 && slots.length === 0 && (
            <li className="flex flex-1 list-none flex-col items-center justify-center gap-1 rounded-card border border-dashed border-border-strong/70 px-2 py-4 text-center text-micro text-text-tertiary">
              {prior
                ? "Drag the UMN equivalents of AP, IB or transfer courses here, or add a placeholder"
                : mobile
                  ? "Add from search or Requirements"
                  : "Drop courses here"}
              <AddPlaceholderLink onClick={() => setAddingSlot(true)} />
            </li>
          )}
        </ul>
      </SortableContext>
      {canRegister && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Button variant="secondary" size="sm" icon={<CalendarIcon size={14} />} onClick={() => setRegistering(true)} aria-label={`Register for ${label}`}>
            Register
          </Button>
          <AddPlaceholderLink onClick={() => setAddingSlot(true)} />
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Remove ${label}?`}
        description={`Its ${semester.courses.length} course${semester.courses.length === 1 ? "" : "s"}${slots.length ? ` and ${slots.length} placeholder${slots.length === 1 ? "" : "s"}` : ""} will be removed from the plan.`}
        confirmLabel="Remove"
        onConfirm={() => planActions.removeSemester(semester.index)}
      />
      <PlaceholderDialog term={semester.index} open={addingSlot} onOpenChange={setAddingSlot} />
      {/* B16: registration handoff (checklist + Schedule Builder). */}
      <RegistrationDialog semester={semester} open={registering} onOpenChange={setRegistering} />
    </SemesterFrame>
    </ContextMenu>
  );
}
