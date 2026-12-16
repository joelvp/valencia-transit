# Agent System — Developer Guide

Guide for developers working with the AI agent system in Valencia Transit.

## Overview

This project uses Claude Code with specialized **subagents** and **skills** to assist development following DDD + Hexagonal Architecture patterns.

```
Developer prompt
  → Main agent reads CLAUDE.md (+ .claude/rules/)
  → Recognizes intent (domain? adapters? testing?)
  → Delegates to a specialized subagent (after asking you)
  → Subagent uses skills as needed
```

## Quick Reference

### Subagents

All three run on Sonnet (see [model-strategy.md](../../.claude/rules/model-strategy.md)).

| Agent           | Specialization                                           | When to use                                         | Skills it preloads                                                                 |
| --------------- | -------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `domain-expert` | DDD: aggregates, VOs, domain services, events, use cases | Any business concept — even without DDD terminology | `new-aggregate`, `new-usecase`, `event-design`                                     |
| `adapters`      | Primary and secondary adapters, schema, sources, wiring  | Database, Telegram, REST, ETL, live providers, DI   | `new-migration`, `new-mapper`, `new-repository`, `gtfs-import`, `new-handler`, `new-network` |
| `test-engineer` | Unit, integration, component and e2e tests               | Testing, verification, coverage                     | `new-test`, `verify`                                                               |

### Skills

| Skill            | Invoked by | Description                                                            |
| ---------------- | ---------- | ---------------------------------------------------------------------- |
| `/new-aggregate` | you, agent | Scaffold a write-side aggregate (entity, VOs, port, tests)             |
| `/new-usecase`   | you, agent | Use case with id inputs, union results, plain views and a test         |
| `/new-handler`   | you, agent | Primary adapter handler (Telegram/REST/CLI) with tests and wiring      |
| `/new-migration` | you, agent | Drizzle schema change and migration workflow                           |
| `/new-network`   | you, agent | Add a network or data source: config, static import, live provider     |
| `/new-test`      | you, agent | Test file for an existing source, detecting the right test type        |
| `/verify`        | you, agent | Format, typecheck, lint, unit tests, all tests with coverage           |
| `/update-logs`   | you, agent | Append to the local CHANGELOG.md and tick phase checklists             |
| `new-mapper`     | agent only | Domain ↔ persistence mapper (write side)                               |
| `new-repository` | agent only | Repository (write side) or query port implementation (read side)       |
| `event-design`   | agent only | Design and wire domain, application and analytics events               |
| `gtfs-import`    | agent only | GTFS zip → `NetworkTimetable` → atomic replace through `TimetableStore` |

## How Delegation Works

1. You write a prompt in natural language (business or technical)
2. The main agent matches your **intent** to a subagent:
   - Real-world concepts (places, routes, timetables, a new network) → `domain-expert`
   - Interfaces/storage (tables, APIs, Telegram, DB schema, data sources) → `adapters`
   - Quality (tests, coverage, verification) → `test-engineer`
3. The main agent **asks your permission** before delegating (a plan if several agents are needed)
4. The subagent executes, using skills as needed

### Invoking agents explicitly

You can skip intent recognition and invoke directly:

```
@domain-expert create a FareZone aggregate with id, name and base price
```

### Invoking skills directly

```
/new-aggregate Vehicle
/verify
/update-logs
```

## File Structure

```
CLAUDE.md                   # Main instructions (imports the rules below)
.claude/
├── agents/                 # Subagent definitions (frontmatter + prompt)
│   ├── adapters.md
│   ├── domain-expert.md
│   └── test-engineer.md
├── rules/                  # Shared conventions, loaded by CLAUDE.md and the agents
│   ├── code-conventions.md
│   ├── design-principles.md
│   ├── model-strategy.md
│   ├── token-efficiency.md
│   └── workflow.md
├── skills/                 # One SKILL.md per skill
│   ├── event-design/
│   ├── gtfs-import/
│   ├── new-aggregate/
│   ├── new-handler/
│   ├── new-mapper/
│   ├── new-migration/
│   ├── new-network/
│   ├── new-repository/
│   ├── new-test/
│   ├── new-usecase/
│   ├── update-logs/
│   └── verify/
└── settings.local.json     # Local permissions (gitignored)
```

## Adding a New Skill

1. Create `.claude/skills/<name>/SKILL.md` with frontmatter (`name`, `description`, `user-invocable`)
2. Write the instructions in markdown
3. If an agent should preload it, add it to that agent's `skills:` list
4. Add it to the table above and test it in Claude Code

## Adding a New Agent

1. Create `.claude/agents/<name>.md` with frontmatter (`name`, `description`, `model`, `tools`, `skills`)
2. Write the agent prompt in markdown
3. Add a row to the delegation table in `CLAUDE.md` and to this guide
4. Test in Claude Code

Only `.claude/` is maintained. Supporting another coding agent is an open follow-up: see
[PLAN.md](../../PLAN.md#open-follow-ups-from-the-architecture-refactor).
