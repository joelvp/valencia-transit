import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";

const SUPPORTED = ["es", "val", "en"] as const;
type LanguageValue = (typeof SUPPORTED)[number];

export class Language {
  readonly value: LanguageValue;

  constructor(value: string) {
    if (!SUPPORTED.includes(value as LanguageValue)) {
      throw new InvalidArgumentError(
        `Invalid language "${value}". Must be one of: ${SUPPORTED.join(", ")}`,
      );
    }
    this.value = value as LanguageValue;
  }

  static default(): Language {
    return new Language("es");
  }

  // Telegram has no Valencian code: Catalan clients map to Valencian.
  static fromLocale(tag: string | undefined): Language {
    const primary = (tag ?? "").split(/[-_]/)[0]!.trim().toLowerCase();
    if (primary === "en") return new Language("en");
    if (primary === "ca") return new Language("val");
    return Language.default();
  }

  equals(other: Language): boolean {
    return this.value === other.value;
  }

  toString(): string {
    return this.value;
  }
}
