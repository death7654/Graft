/** Windows tools end lines with "\r\n"; the simulator uses "\n". */
export const normalizeNewlines = (s: string) => s.replace(/\r\n/g, '\n');

/** Whether a real run printed what the simulator printed. */
export const sameOutput = (actual: string, expected: string) => normalizeNewlines(actual).trim() === normalizeNewlines(expected).trim();
