/**
 * Touch hit area for the small card controls (info, add to semester; UI audit S4, Hadi's Claude, 2026-12-14).
 * On a coarse pointer (a finger) an invisible 44x44 box, centred on the control, is added as its ::after, so the
 * control looks the same and nothing around it grows. The control needs `relative` (or any positioned) and must
 * not clip overflow. A pointer (mouse, pen) keeps the plain 24px control.
 */
export const TOUCH_HIT =
  "[@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:top-1/2 [@media(pointer:coarse)]:after:left-1/2 [@media(pointer:coarse)]:after:size-11 [@media(pointer:coarse)]:after:-translate-x-1/2 [@media(pointer:coarse)]:after:-translate-y-1/2 [@media(pointer:coarse)]:after:content-['']";

/**
 * Same 44x44 box for a control that sits near the card's right edge (the info button, 6px in): the box reaches 2px
 * past the control on the right and the rest to its left, so it never covers the card's own right edge.
 */
export const TOUCH_HIT_END =
  "[@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:top-1/2 [@media(pointer:coarse)]:after:-right-0.5 [@media(pointer:coarse)]:after:size-11 [@media(pointer:coarse)]:after:-translate-y-1/2 [@media(pointer:coarse)]:after:content-['']";

/**
 * The ‹ › arrows sit half over the card's bottom edge, and cards are only 6px apart, so on a coarse pointer the pill
 * is lifted to end 3px (half the gap) below its card, and its touch box is the button itself plus 20px sideways
 * away from the other arrow: 44px wide, 24px tall, entirely inside the card's box (+3px). A taller box would cover
 * the next card's top or the card's own face (reviews of #274). 44px tall is not possible here.
 */
export const TOUCH_HIT_ARROW = {
  earlier: "[@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-left-5 [@media(pointer:coarse)]:after:right-0 [@media(pointer:coarse)]:after:inset-y-0 [@media(pointer:coarse)]:after:content-['']",
  later: "[@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:left-0 [@media(pointer:coarse)]:after:-right-5 [@media(pointer:coarse)]:after:inset-y-0 [@media(pointer:coarse)]:after:content-['']",
} as const;
