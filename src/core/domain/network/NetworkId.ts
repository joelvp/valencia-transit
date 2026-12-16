import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";
import { StringValueObject } from "@/core/domain/shared/StringValueObject";

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

/** A transit network: its own id space and data sources (`metrovalencia`). A slug, never contains ":". */
export class NetworkId extends StringValueObject {
  constructor(value: string) {
    super(value);
    if (!SLUG_PATTERN.test(value)) {
      throw new InvalidArgumentError(`NetworkId must be a lowercase slug, got "${value}"`);
    }
  }
}
