import type { Plan } from './reviewLayout.ts';

/** Where every file and page of the review is now. */
export interface LaidOut {
  readonly plan: Plan;
  readonly startOf: (index: number) => number;
  /** Lays the review out again, after a file, a height or the layout changed. */
  readonly renew: () => void;
}

export const laidOut = (make: () => Plan): LaidOut => {
  let plan = make();

  return {
    get plan(): Plan {
      return plan;
    },
    startOf: (index) => plan.starts.get(index) ?? 0,
    renew(): void {
      plan = make();
    },
  };
};
