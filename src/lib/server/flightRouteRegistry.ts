export interface FlightRouteInfo {
  originAirport: string;
  destAirport: string;
  airline: string;
}

let registry: Record<string, FlightRouteInfo> = {};
let expiresAt = 0;

export function setFlightRouteRegistry(nextRegistry: Record<string, FlightRouteInfo>, ttlMs = 90_000) {
  registry = nextRegistry;
  expiresAt = Date.now() + ttlMs;
}

export function getFlightRouteRegistry(): Record<string, FlightRouteInfo> {
  if (Date.now() > expiresAt) return {};
  return registry;
}

