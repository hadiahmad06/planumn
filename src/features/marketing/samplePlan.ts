import type { CourseSummary } from "@/domain/course";
import { evaluateProgram, type CourseOption, type Program, type Rule } from "@/domain/requirements";

/**
 * The static example plan on the home page (Hadi's Claude). Course ids, codes, titles and credits are rows of
 * data/catalog.db (Twin Cities); the requirement names follow UMN's Computer Science B.S. (CourseDog program
 * 019627107) but list only some of its courses, so the counts are an illustration, not that program's audit.
 * Nothing here is fetched, saved or shared with the editor's stores.
 */
const c = (id: number, dept: string, number: string, title: string, credits: number): CourseSummary => ({
  id,
  dept,
  number,
  title,
  credits: { min: credits, max: credits },
});

export const SAMPLE_COURSES = {
  csci1133: c(87, "CSCI", "1133", "Introduction to Computing and Programming Concepts", 4),
  math1271: c(114, "MATH", "1271", "Calculus I", 4),
  writ1301: c(328, "WRIT", "1301", "University Writing", 4),
  csci1933: c(94, "CSCI", "1933", "Introduction to Algorithms and Data Structures", 4),
  math1272: c(196, "MATH", "1272", "Calculus II", 4),
  csci2011: c(77, "CSCI", "2011", "Discrete Structures of Computer Science", 4),
  csci2021: c(1004, "CSCI", "2021", "Machine Architecture and Organization", 4),
  csci2041: c(1473, "CSCI", "2041", "Advanced Programming Principles", 4),
  phys1301w: c(1403, "PHYS", "1301W", "Introductory Physics for Science and Engineering I", 4),
  csci3081w: c(649, "CSCI", "3081W", "Program Design and Development", 4),
  csci4041: c(1607, "CSCI", "4041", "Algorithms and Data Structures", 4),
  math2243: c(18, "MATH", "2243", "Linear Algebra and Differential Equations", 4),
} as const;

const k = SAMPLE_COURSES;

export interface SampleSemester {
  /** UMN term code (Fall 2027 = "1279"). */
  term: string;
  courses: CourseSummary[];
}

/** Two academic years, in the order the editor shows them. */
export const SAMPLE_YEARS: { startYear: number; semesters: SampleSemester[] }[] = [
  {
    startYear: 2027,
    semesters: [
      { term: "1279", courses: [k.csci1133, k.math1271, k.writ1301] },
      { term: "1283", courses: [k.csci1933, k.math1272, k.csci2011] },
    ],
  },
  {
    startYear: 2028,
    semesters: [
      { term: "1289", courses: [k.csci2021, k.csci2041, k.phys1301w] },
      { term: "1293", courses: [k.csci3081w, k.csci4041, k.math2243] },
    ],
  },
];

const option = (course: CourseSummary): CourseOption => {
  const row = { courseId: course.id, code: `${course.dept} ${course.number}`, title: course.title, credits: course.credits };
  return { groupId: `sample-${course.id}`, courseId: course.id, code: row.code, title: row.title, credits: course.credits, rows: [row] };
};

/** One rule per course, as UMN's catalog lists them ("Calculus I", "Calculus II", ...), so counts are per course. */
const requirement = (id: string, name: string, courses: CourseSummary[]) => ({
  id,
  name,
  notes: null,
  rules: courses.map((course): Rule => ({
    id: `${id}-${course.id}`,
    kind: "courses",
    name: course.title,
    notes: null,
    choices: [{ options: [option(course)] }],
    minCourses: 1,
    minCredits: course.credits.min,
  })),
});

const STILL_TO_PLAN = [
  c(662, "CSCI", "4061", "Introduction to Operating Systems", 4),
  c(70, "STAT", "3021", "Introduction to Probability and Statistics", 3),
];

const PROGRAM: Program = {
  id: "019627107",
  name: "Computer Science B.S. Comp.Sc.",
  type: "Major",
  requirements: [
    requirement("sample-math", "Mathematics Core", [k.math1271, k.math1272, k.csci2011]),
    requirement("sample-intro", "Computer Science Introductory Core", [k.csci1133, k.csci1933]),
    requirement("sample-core", "Computer Science Core", [k.csci2021, k.csci2041, k.csci3081w, k.csci4041, k.math2243, ...STILL_TO_PLAN]),
  ],
};

const planned = SAMPLE_YEARS.flatMap((y) => y.semesters.flatMap((s) => s.courses)).map((course) => ({ courseId: course.id, credits: course.credits.min }));

/** The real audit evaluator run on the sample, once, on the server. Catalog-text readings are not counted. */
export const SAMPLE_AUDIT = evaluateProgram(PROGRAM, planned, { catalogText: "show" });

export const SAMPLE_CREDITS = planned.reduce((n, p) => n + p.credits, 0);
