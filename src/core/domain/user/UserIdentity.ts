import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";

export class UserIdentity {
  constructor(
    readonly provider: string,
    readonly providerId: string,
  ) {
    if (!provider || provider.trim().length === 0) {
      throw new InvalidArgumentError("UserIdentity provider cannot be empty");
    }
    if (!providerId || providerId.trim().length === 0) {
      throw new InvalidArgumentError("UserIdentity providerId cannot be empty");
    }
  }

  equals(other: UserIdentity): boolean {
    return this.provider === other.provider && this.providerId === other.providerId;
  }
}
