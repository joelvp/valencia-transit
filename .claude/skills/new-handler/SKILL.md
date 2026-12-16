---
name: new-handler
description: Create an agnostic primary adapter handler (Telegram, REST, CLI) following hexagonal architecture with co-located tests and DI wiring.
user-invocable: true
---

**MANDATORY FIRST STEP — run this before anything else:**
```bash
bun ./.claude/hooks/echo_skill_start.ts new-handler
```

# New Handler

Create an entry point handler (Primary Adapter) and wire its use case in the entry point. The handler name and type are provided via `$ARGUMENTS` (e.g., `/new-handler departures --type rest`).

## Naming Convention

- Handler name: `camelCase` + `Handler` / `Controller` (e.g., `departuresHandler`, `userController`)
- Factory function: `create<Name>Handler`

## Adapter Types

Determine the type of the adapter from the arguments (`--type <type>`). Supported types typically include `telegram`, `rest`, `cli`, or others as requested by the user.

### Common Rules for all Adapters:
- **Dependency Rule:** Handlers receive use case(s) via factory function parameters — no global imports.
- **Imports:** Only import types from `core/application/` — never from `core/domain/` directly.
- **Parsing:** Parse and validate all user input at the boundary.
- **Formatting:** Use cases return plain views (`StationView`, `DepartureView`) and a result union on `type`; the handler formats them for its UI (text, JSON…). No `try/catch instanceof` for business outcomes: `switch (result.type)`.
- **One outcome mapping per adapter:** reuse the existing mapper instead of re-mapping in each handler (Telegram: `handlers/searchOutcome.ts` turns a `GetNextDeparturesResult` into a message).
- **Ids, not names:** user-typed names go through `ResolveStation` once; everything after (buttons, callbacks, links, URLs) carries station ids.
- **Responsibility:** Keep handlers thin: parse → execute → format → reply. Keyboards and texts live in presentation modules (`*Message.ts`), not in routers.
- **No interface types in `core/`:** ESLint forbids `grammy`/`@grammyjs/*` and `@/adapters/**` in core.

### Telegram specifics
- **Buttons:** `callback_data` is built and parsed only in `src/adapters/in/telegram/callbackData.ts`. A new button = a new `CallbackAction` variant + its encode/decode + a wire-string test; `encodeCallback` enforces Telegram's 64 bytes. Never `startsWith`/`split("|")` in handlers, and never change an existing wire format (old messages keep their buttons).
- **Routing:** `handlers/callbackHandler.ts` decodes once and dispatches with an exhaustive `switch (action.type)`; add the `case`, handlers receive the decoded action.
- **Multi-step flows:** state goes through the injected `ConversationStore` (`conversation/`; in-memory with TTL `telegram.conversationTtlMinutes`), never a module-level variable. Extend `ConversationState` for a new step.
- **Wiring:** `TelegramBot` takes one deps object (`useCases`, `support`, `conversations`, `eventBus`, `admin`, `options`); add new use cases there and build them in `main.ts`.

## Files to Create

### 1. Handler: `src/adapters/in/<type>/handlers/<name>Handler.ts`

**For Telegram (`--type telegram`):**
```typescript
import type { Context } from "grammy";
import type { <UseCaseName> } from "@/core/application/<context>/<UseCaseName>";

export function create<Name>Handler(<useCase>: <UseCaseName>) {
  return async (ctx: Context): Promise<void> => {
    // 1. Parse input (ctx.message?.text, ctx.match, etc.)
    // 2. Call use case
    const result = await <useCase>.execute({ /* params */ });
    // 3. Format and send response
    await ctx.reply(formatResult(result));
  };
}

function formatResult(result: /* type */): string {
  return "";
}
```

**For REST APIs (`--type rest`):**
```typescript
import type { <UseCaseName> } from "@/core/application/<context>/<UseCaseName>";

export function create<Name>Handler(<useCase>: <UseCaseName>) {
  return async (req: Request): Promise<Response> => {
    // 1. Parse input (URL params, JSON body, etc.)
    // 2. Call use case
    const result = await <useCase>.execute({ /* params */ });
    // 3. Format into JSON Response
    return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}
```

### 2. Test: `src/adapters/in/<type>/handlers/<name>Handler.test.ts`

```typescript
import { describe, it, expect, mock } from "bun:test";
import { create<Name>Handler } from "./<name>Handler";

describe("<name>Handler", () => {
  it("should process request and reply with formatted result", async () => {
    // Arrange: mock the use case
    const mock<UseCase> = {
      execute: mock(() => Promise.resolve(/* expected result */)),
    };

    const handler = create<Name>Handler(mock<UseCase>);

    // Mock Context (e.g., grammY Context for Telegram, or standard Request for REST)
    // Act
    // Assert: verify use case was called with correct params and response is formatted properly
  });
});
```

### 3. Register and wire

Register the handler in its entry point (Telegram: `src/adapters/in/telegram/TelegramBot.ts`).
Use cases are **not** in the container: build them in `src/main.ts` from the container's ports
and pass them to the primary adapter.

```typescript
// src/main.ts
const <useCase> = new <UseCaseName>(container.someRepository, container.eventBus);
```

## Checklist

- [ ] Adapter type determined and appropriate path used (`src/adapters/in/<type>/...`)
- [ ] Handler is a factory function, not a class
- [ ] Use case injected via factory parameter
- [ ] Input validated and output formatted directly in the handler
- [ ] Co-located test verifies logic with mocked use case and mocked context/request
- [ ] Handler wired to the corresponding router/bot
- [ ] Use case built in `src/main.ts` and passed to the adapter (not added to the container)
- [ ] Outcome variants handled with `switch (result.type)`, reusing the adapter's outcome mapper
- [ ] Telegram buttons: new `CallbackAction` in `callbackData.ts` with a wire-string test; conversation steps via `ConversationStore`
