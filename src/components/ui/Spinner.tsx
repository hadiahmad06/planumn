import { cn } from "./cn";

/**
 * Small loading spinner (Hadi's Claude, APAS UI polish). Spins unless the user prefers reduced motion; then it
 * stays a static ring with a centre dot, so it still reads as "in progress". Decorative: put the words next to it.
 */
export function Spinner({
  size = 20,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn("relative inline-flex shrink-0 text-accent", className)}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        className="animate-spin motion-reduce:animate-none"
      >
        <circle
          cx="10"
          cy="10"
          r="8"
          stroke="currentColor"
          strokeOpacity={0.2}
          strokeWidth={2.5}
        />
        <path
          d="M10 2a8 8 0 0 1 8 8"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      </svg>
      <span className="absolute left-1/2 top-1/2 hidden size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current motion-reduce:block" />
    </span>
  );
}
