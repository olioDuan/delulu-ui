export type FieldMode = "email" | "handle";

export interface FieldModeConfig {
  mode: FieldMode;
  /** Text in the prefix segment and its menu row. */
  label: string;
  /** Spoken name of the mode. */
  name: string;
  placeholder: string;
}

export const MODES: readonly FieldModeConfig[] = [
  { mode: "email", label: "Mail", name: "Email", placeholder: "you@company.com" },
  { mode: "handle", label: "@", name: "Handle", placeholder: "handle" },
];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const HANDLE_CHARS = /^[a-z0-9_]+$/;

export const HANDLE_MIN = 3;
export const HANDLE_MAX = 20;

export function localError(mode: FieldMode, value: string): string | null {
  if (mode === "email") return EMAIL.test(value) ? null : "Enter a valid email address";
  if (!HANDLE_CHARS.test(value)) return "Use letters, numbers and underscores";
  if (value.length < HANDLE_MIN) return `Use at least ${HANDLE_MIN} characters`;
  if (value.length > HANDLE_MAX) return `Use ${HANDLE_MAX} characters or fewer`;
  return null;
}

export const TAKEN_MESSAGE = "That handle is taken";

const TAKEN = new Set(["admin", "delulu", "root", "support"]);

export function sampleIsTaken(handle: string): Promise<boolean> {
  return new Promise(resolve => setTimeout(() => resolve(TAKEN.has(handle)), 520));
}
