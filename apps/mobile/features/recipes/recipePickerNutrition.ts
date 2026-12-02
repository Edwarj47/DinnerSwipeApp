import { Calculation } from "@/features/premium/calculator";
import { lookupRetryDelay } from "@/services/apiErrors";

function waitForLookup(delay: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new Error("Lookup cancelled.")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, delay);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}

// Visible rows share a queue: never fan out a library into simultaneous provider lookups.
export function createCalorieLookupQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  let nextStart = 0;
  return (lookup: () => Promise<Calculation>, signal: AbortSignal) => {
    const task = tail.then(async () => {
      if (signal.aborted) throw new Error("Lookup cancelled.");
      await waitForLookup(Math.max(0, nextStart - Date.now()), signal);
      nextStart = Date.now() + 3500;
      try { return await lookup(); }
      catch (error) { nextStart = Math.max(nextStart, Date.now() + lookupRetryDelay(error)); throw error; }
    });
    tail = task.catch(() => undefined);
    return task;
  };
}

export function calculatedRecipeCalories(calculation?: Calculation): number | null {
  if (!calculation || calculation.nutrition_unavailable) return null;
  const calories = calculation.totals?.calories;
  if (calories == null || !Number.isFinite(calories) || calories < 0 || !Number.isFinite(calculation.servings) || calculation.servings <= 0) return null;
  return Math.round(calories / calculation.servings * 100) / 100;
}
