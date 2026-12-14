import { StationId } from "./StationId";
import { StationName } from "./StationName";
import type { StationLocation } from "./StationLocation";
import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { TransportType } from "@/core/domain/network/TransportType";

export class Station {
  constructor(
    readonly id: StationId,
    readonly name: StationName,
    readonly location: StationLocation,
    readonly transportTypes: TransportType[] = [],
  ) {}

  /** `id` is the serialised `<network>:<code>` form. */
  static create(
    id: string,
    name: string,
    location: StationLocation,
    transportTypes: TransportType[] = [],
  ): Station {
    return new Station(StationId.parse(id), new StationName(name), location, transportTypes);
  }

  get network(): NetworkId {
    return this.id.network;
  }

  withTransportTypes(transportTypes: TransportType[]): Station {
    return new Station(this.id, this.name, this.location, transportTypes);
  }

  equals(other: Station): boolean {
    return this.id.equals(other.id);
  }
}
