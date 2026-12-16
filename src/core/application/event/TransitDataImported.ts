import { ApplicationEvent } from "./ApplicationEvent.ts";
import { ApplicationEventType } from "./ApplicationEventType.ts";

export class TransitDataImported extends ApplicationEvent {
  readonly eventName = ApplicationEventType.TRANSIT_DATA_IMPORTED;

  constructor(
    readonly network: string,
    readonly stationsCount: number,
    readonly linesCount: number,
    readonly schedulesCount: number,
    readonly tripsCount: number,
    traceId?: string,
  ) {
    super(network, "network", traceId);
  }
}
