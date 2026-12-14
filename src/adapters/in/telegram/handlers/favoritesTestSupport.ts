import { mock } from "bun:test";
import type { FavoritesSupport } from "./favoriteHandler";

export function makeFavorites(
  saved: { favorites?: unknown[]; recents?: unknown[] } = {},
  addStatus = "added",
) {
  return {
    add: { execute: mock(() => Promise.resolve({ status: addStatus })) },
    remove: { execute: mock(() => Promise.resolve({ status: "removed" })) },
    remember: { execute: mock(() => Promise.resolve()) },
    list: {
      execute: mock(() =>
        Promise.resolve({ favorites: saved.favorites ?? [], recents: saved.recents ?? [] }),
      ),
    },
  };
}

export const asFavorites = (f: ReturnType<typeof makeFavorites>) =>
  f as unknown as FavoritesSupport;
