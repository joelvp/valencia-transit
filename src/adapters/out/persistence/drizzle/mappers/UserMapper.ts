import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import { UserIdentity } from "@/core/domain/user/UserIdentity";
import { Language } from "@/core/domain/user/Language";

type UserRow = {
  id: string;
  language: string | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
};

type UserIdentityRow = {
  provider: string;
  providerId: string;
};

type UserInsert = {
  id: string;
  language: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
};

type UserIdentityInsert = {
  userId: string;
  provider: string;
  providerId: string;
};

export const UserMapper = {
  toDomain(row: UserRow, identityRows: UserIdentityRow[]): User {
    return new User(
      new UserId(row.id),
      row.language ? new Language(row.language) : Language.default(),
      row.firstSeenAt,
      row.lastSeenAt,
      identityRows.map((i) => new UserIdentity(i.provider, i.providerId)),
    );
  },

  toPersistence(user: User): { user: UserInsert; identities: UserIdentityInsert[] } {
    return {
      user: {
        id: user.id.value,
        language: user.language.value,
        firstSeenAt: user.firstSeenAt,
        lastSeenAt: user.lastSeenAt,
      },
      identities: user.identities.map((i) => ({
        userId: user.id.value,
        provider: i.provider,
        providerId: i.providerId,
      })),
    };
  },
};
