import type { ApplicationEvent } from "./ApplicationEvent.ts";
import type { ApplicationEventType } from "./ApplicationEventType.ts";
import type { StoredSystemEvent } from "./StoredSystemEvent.ts";

export interface SystemEventRepository {
  save(event: ApplicationEvent): Promise<void>;
  findAll(): Promise<StoredSystemEvent[]>;
  findByType(type: ApplicationEventType): Promise<StoredSystemEvent[]>;
  findBySubjectId(subjectId: string): Promise<StoredSystemEvent[]>;
  /** Events of those types that occurred at or after `since`, oldest first. */
  findByTypesSince(types: ApplicationEventType[], since: Date): Promise<StoredSystemEvent[]>;
  findLatestBySubjectId(
    subjectId: string,
    types: ApplicationEventType[],
  ): Promise<StoredSystemEvent | null>;
}
