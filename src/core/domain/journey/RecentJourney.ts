import type { Journey } from "./Journey.ts";

export type RecentJourney = {
  readonly journey: Journey;
  readonly searchCount: number;
  readonly suggested: boolean;
};
