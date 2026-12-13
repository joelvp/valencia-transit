import type { DomainEventType } from "@/core/domain/shared/DomainEventType.ts";
import type { ApplicationEventType } from "./ApplicationEventType.ts";

export type AuditEventType = DomainEventType | ApplicationEventType;
