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
 * The ‹ › arrows sit half over the card's bottom edge, so their touch box only grows outward, away from the card
 * face: the button's own top and sides (on a coarse pointer each button is 44px wide, so the pair is a wider pill)
 * and 20px downward, to 44px tall. It never reaches into the card beyond the visible pill.
 */
export const TOUCH_HIT_DOWN =
  "[@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:top-0 [@media(pointer:coarse)]:after:h-11 [@media(pointer:coarse)]:after:content-['']";
