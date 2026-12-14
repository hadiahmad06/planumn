/**
 * "1 course", "2 courses": the count with the right noun form, for student-facing text.
 * Written by Hadi's Claude.
 */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
