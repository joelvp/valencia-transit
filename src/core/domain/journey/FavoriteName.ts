import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError.ts";

export class FavoriteName {
  static readonly MAX_LENGTH = 30;

  readonly value: string;

  constructor(raw: string) {
    const value = raw.trim();
    if (value.length === 0 || value.length > FavoriteName.MAX_LENGTH) {
      throw new InvalidArgumentError(
        `FavoriteName must be 1-${FavoriteName.MAX_LENGTH} characters`,
      );
    }
    this.value = value;
  }

  equals(other: FavoriteName): boolean {
    return this.value === other.value;
  }
}
