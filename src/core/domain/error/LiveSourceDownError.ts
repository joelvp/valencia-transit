import { DomainError } from "./DomainError";

/** A live lookup failed while its source is confirmed down (several failures in a row), not a one-off. */
export class LiveSourceDownError extends DomainError {
  readonly code = "LIVE_SOURCE_DOWN";

  constructor(network: string, cause: unknown) {
    super(
      `Live source for ${network} is down: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
}
