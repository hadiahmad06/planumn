/**
 * Hadi's Claude, 2026-12-11. Friendly text for browser-storage write failures (#232). The raw exception
 * names an internal key ("Setting the value of 'planumn:plan:local-…' exceeded the quota"), so nothing
 * from it is shown. Wording says "in your browser", never "this device".
 */
export const STORAGE_FULL_MESSAGE =
  "Your browser's storage for planu.mn is full. Download a plan file or delete plans in the recycle bin to make room.";
export const STORAGE_FAILED_MESSAGE =
  "Your browser could not save this change. Download a plan file to keep a copy, then try again.";

/** True for the many shapes a "storage is full" failure takes (Chromium, Firefox, old Safari). */
export function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { name?: unknown; code?: unknown; message?: unknown };
  return (
    e.name === "QuotaExceededError" ||
    e.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    e.code === 22 ||
    e.code === 1014 ||
    (typeof e.message === "string" && /quota/i.test(e.message))
  );
}

/** The friendly Error for a failed storage write. Already-friendly errors pass through unchanged. */
export function friendlyStorageError(error: unknown): Error {
  if (error instanceof StorageWriteError) return error;
  return new StorageWriteError(isQuotaError(error) ? STORAGE_FULL_MESSAGE : STORAGE_FAILED_MESSAGE, error);
}

export class StorageWriteError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "StorageWriteError";
  }
}

/** Runs a storage write; any failure becomes a friendly `StorageWriteError`. */
export function guardWrite<T>(write: () => T): T {
  try {
    return write();
  } catch (e) {
    throw friendlyStorageError(e);
  }
}
