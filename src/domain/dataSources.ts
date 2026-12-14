/**
 * Where planu.mn's course and grade data comes from, and how far it runs. Written by Hadi's Claude
 * (D2, #98).
 *
 * `data/catalog.db` is a GopherGrades build. Social Coding at UMN, who maintain GopherGrades, let
 * planu.mn use it; the site credits them in the footer and on the info pages (Hadi, 2026-11-22).
 */

/**
 * The last term with grade records in `data/catalog.db`. Every "data through …" sentence in the UI
 * reads this, so a catalog refresh (ticket D1) changes this one line.
 */
export const CATALOG_DATA_THROUGH = "Summer 2026";

/** The course and grade data source, for credit lines and links. */
export const GOPHERGRADES = {
  name: "GopherGrades",
  url: "https://umn.lol",
  sourceUrl: "https://github.com/samyok/gophergrades",
  maintainer: "Social Coding at UMN",
} as const;

/** GopherGrades' per-class page base; the class slug is the course code without its space. */
export const GOPHERGRADES_CLASS_URL = `${GOPHERGRADES.url}/class/`;

/**
 * The GopherGrades page for a course (grades by professor), e.g. "CSCI 1933" → https://umn.lol/class/CSCI1933.
 * Suffix letters stay ("CSCI 3081W"). Written by Hadi's Claude, 2026-12-14.
 */
export function gopherGradesClassUrl(dept: string, number: string): string {
  return (
    GOPHERGRADES_CLASS_URL +
    encodeURIComponent(`${dept}${number}`.replace(/\s+/g, "").toUpperCase())
  );
}
