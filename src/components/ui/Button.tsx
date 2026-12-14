import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";
import { cn } from "./cn";

/**
 * Shared button primitive (Hadi's Claude). Use it for any call to action instead of hand-rolled classes.
 *
 *   <Button variant="primary" size="md" icon={<PlusIcon />} onClick={...}>Add year</Button>
 *   <ButtonLink href="/plan/new" size="lg" icon={<ArrowRightIcon />}>Start planning</ButtonLink>
 *
 * - `variant`: "primary" (filled accent; the one main action in a group), "secondary" (outlined, accent
 *   text), "ghost" (text with a tinted hover; low-emphasis actions), "danger" (outlined red; destructive actions such as
 *   "Delete forever"). Default "primary".
 * - `size`: "sm" (32px tall, 14px text), "md" (40px), "lg" (48px, for hero calls to action). Every size is >= 24px
 *   (WCAG 2.5.8) and lg is >= 44px; below 44px the `hit-area` utility (globals.css) extends the tap area to 44px on touch. Default "md".
 * - `icon`: an icon from ./icons.tsx, shown before the label. Icons are decorative (aria-hidden).
 * - `Button` is a <button type="button"> unless you pass `type`; `ButtonLink` is a Next <Link> (no disabled state: use a disabled `Button`).
 * - Colours come from the design tokens, so dark mode works; transitions are off under
 *   prefers-reduced-motion; the focus ring shows for keyboard focus only.
 * - Need only the classes (e.g. for a Radix `asChild` trigger)? Use `buttonClasses({ variant, size })`.
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

interface Look {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Icon shown before the label. */
  icon?: ReactNode;
}

const BASE =
  "hit-area inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border font-medium whitespace-nowrap select-none " +
  "transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out motion-reduce:transition-none " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent " +
  "active:translate-y-px motion-reduce:active:translate-y-0 " +
  "disabled:pointer-events-none disabled:opacity-50";

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    "border-transparent bg-accent text-surface shadow-card hover:bg-accent-hover hover:shadow-overlay active:bg-accent-hover active:shadow-card",
  secondary:
    "border-accent bg-surface text-accent hover:bg-accent-soft active:bg-accent-soft",
  ghost:
    "border-transparent bg-transparent text-text-secondary hover:bg-accent-soft hover:text-accent active:bg-accent-soft",
  danger:
    "border-danger bg-surface text-danger hover:bg-danger/10 active:bg-danger/10",
};

const SIZE: Record<ButtonSize, string> = {
  sm: "min-h-8 px-3.5 text-sm",
  md: "min-h-10 px-5 text-sm",
  lg: "min-h-12 px-7 text-base",
};

/** The classes behind `Button` and `ButtonLink`, for elements that can't be either (e.g. Radix `asChild`). */
export function buttonClasses({ variant = "primary", size = "md", className }: Look & { className?: string } = {}) {
  return cn(BASE, VARIANT[variant], SIZE[size], className);
}

function Content({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <>
      {icon}
      {children}
    </>
  );
}

export function Button({
  variant,
  size,
  icon,
  className,
  type = "button",
  children,
  ...props
}: Look & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={buttonClasses({ variant, size, className })} {...props}>
      <Content icon={icon}>{children}</Content>
    </button>
  );
}

/** A link has no disabled state (aria-disabled leaves it keyboard-activatable): render a disabled `Button` instead. */
export function ButtonLink({ variant, size, icon, className, children, ...props }: Look & Omit<ComponentProps<typeof Link>, "aria-disabled">) {
  return (
    <Link className={buttonClasses({ variant, size, className })} {...props}>
      <Content icon={icon}>{children}</Content>
    </Link>
  );
}
