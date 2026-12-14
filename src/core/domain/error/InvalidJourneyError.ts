import { DomainError } from "./DomainError";

export class InvalidJourneyError extends DomainError {
  readonly code = "INVALID_JOURNEY";

  constructor(message: string) {
    super(message);
  }
}
