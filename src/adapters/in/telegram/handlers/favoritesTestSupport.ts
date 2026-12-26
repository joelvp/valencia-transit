import { mock } from "bun:test";
import type { FavoritesSupport } from "./favoriteHandler";

export function makeFavorites(
  saved: { favorites?: unknown[]; recents?: unknown[]; stations?: unknown[] } = {},
  addStatus = "added",
) {
  return {
    add: { execute: mock(() => Promise.resolve({ status: addStatus })) },
    remove: { execute: mock(() => Promise.resolve({ status: "removed" })) },
    record: {
      execute: mock<(...args: unknown[]) => Promise<unknown>>(() =>
        Promise.resolve({ isFavorite: false, suggestFavorite: false }),
      ),
    },
    isFavorite: { execute: mock(() => Promise.resolve(false)) },
    rename: {
      execute: mock<(...args: unknown[]) => Promise<unknown>>(() =>
        Promise.resolve({ status: "renamed" }),
      ),
    },
    moveUp: {
      execute: mock<(...args: unknown[]) => Promise<unknown>>(() =>
        Promise.resolve({ status: "moved" }),
      ),
    },
    stations: {
      add: { execute: mock(() => Promise.resolve({ status: addStatus })) },
      remove: { execute: mock(() => Promise.resolve({ status: "removed" })) },
      isFavorite: { execute: mock(() => Promise.resolve(false)) },
      list: { execute: mock(() => Promise.resolve(saved.stations ?? [])) },
    },
    list: {
      execute: mock(() =>
        Promise.resolve({ favorites: saved.favorites ?? [], recents: saved.recents ?? [] }),
      ),
    },
  };
}

export const asFavorites = (f: ReturnType<typeof makeFavorites>) =>
  f as unknown as FavoritesSupport;
