export type Entry = { heading: string; number: number | undefined; body: string };
export const wordLimit: number;
export const amendmentLimit: number;
export function entries(source: string): Entry[];
export function decisionProblems(base: string, head: string): string[];
