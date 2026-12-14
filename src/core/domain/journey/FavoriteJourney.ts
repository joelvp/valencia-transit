import type { Journey } from "./Journey.ts";
import type { FavoriteName } from "./FavoriteName.ts";

export type FavoriteJourney = { readonly journey: Journey; readonly name: FavoriteName | null };
