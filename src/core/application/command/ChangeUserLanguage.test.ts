import { describe, it, expect, mock } from "bun:test";
import { ChangeUserLanguage } from "./ChangeUserLanguage";
import type { UserRepository } from "@/core/domain/user/UserRepository";
import type { EventBus } from "@/core/application/event/EventBus";
import { UserLanguageChanged } from "@/core/domain/user/UserLanguageChanged";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import { UserIdentity } from "@/core/domain/user/UserIdentity";
import { Language } from "@/core/domain/user/Language";
import { makeTransactionManager } from "./journeyTestSupport";

const validUuid = "550e8400-e29b-41d4-a716-446655440000";
const userId = new UserId(validUuid);

function makeUser(): User {
  const user = User.register(userId, new UserIdentity("telegram", "42"), new Date());
  user.pullEvents();
  return user;
}

function makeDeps(user: User | null = makeUser()): {
  userRepository: UserRepository;
  eventBus: EventBus;
} {
  const userRepository: UserRepository = {
    findByIdentity: mock(() => Promise.resolve(null)),
    findById: mock(() => Promise.resolve(null)),
    findForChange: mock(() => Promise.resolve(user)),
    save: mock((u: User) => Promise.resolve(u)),
  };
  const eventBus: EventBus = { publish: mock(() => Promise.resolve()) };
  return { userRepository, eventBus };
}

describe("ChangeUserLanguage", () => {
  it("should change the language and save the user", async () => {
    const user = makeUser();
    const { userRepository, eventBus } = makeDeps(user);

    const result = await new ChangeUserLanguage(
      userRepository,
      makeTransactionManager(),
      eventBus,
    ).execute(userId, new Language("en"));

    expect(result).toEqual({ status: "changed" });
    expect(user.language.value).toBe("en");
    expect(userRepository.save).toHaveBeenCalledWith(user);
  });

  it("should lock, change and save the user inside a transaction", async () => {
    const { userRepository, eventBus } = makeDeps();
    const tx = makeTransactionManager();
    userRepository.save = mock((u: User) => {
      expect(tx.committed).toBe(false);
      return Promise.resolve(u);
    });

    await new ChangeUserLanguage(userRepository, tx, eventBus).execute(userId, new Language("en"));

    expect(userRepository.findForChange).toHaveBeenCalledWith(userId);
    expect(tx.committed).toBe(true);
  });

  it("should return user-not-found without saving or publishing", async () => {
    const { userRepository, eventBus } = makeDeps(null);

    const result = await new ChangeUserLanguage(
      userRepository,
      makeTransactionManager(),
      eventBus,
    ).execute(userId, new Language("en"));

    expect(result).toEqual({ status: "user-not-found" });
    expect(userRepository.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should publish a UserLanguageChanged event with lang, userId and traceId", async () => {
    const { userRepository, eventBus } = makeDeps();
    const requestId = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";

    await new ChangeUserLanguage(userRepository, makeTransactionManager(), eventBus).execute(
      userId,
      new Language("val"),
      requestId,
    );

    expect(eventBus.publish).toHaveBeenCalledTimes(1);
    const published = (eventBus.publish as ReturnType<typeof mock>).mock
      .calls[0]![0] as UserLanguageChanged;
    expect(published).toBeInstanceOf(UserLanguageChanged);
    expect(published.language).toBe("val");
    expect(published.userId).toBe(validUuid);
    expect(published.traceId).toBe(requestId);
  });

  it("should publish nothing when the language is unchanged", async () => {
    const { userRepository, eventBus } = makeDeps();

    const result = await new ChangeUserLanguage(
      userRepository,
      makeTransactionManager(),
      eventBus,
    ).execute(userId, new Language("es"));

    expect(result).toEqual({ status: "changed" });
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should leave traceId undefined when no requestId is provided", async () => {
    const { userRepository, eventBus } = makeDeps();

    await new ChangeUserLanguage(userRepository, makeTransactionManager(), eventBus).execute(
      userId,
      new Language("en"),
    );

    const published = (eventBus.publish as ReturnType<typeof mock>).mock
      .calls[0]![0] as UserLanguageChanged;
    expect(published.traceId).toBeUndefined();
  });
});
