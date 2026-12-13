import type { DomainEvent } from "@/core/domain/shared/DomainEvent.ts";
import type { ApplicationEvent } from "./ApplicationEvent.ts";

export type AuditEvent = DomainEvent | ApplicationEvent;
