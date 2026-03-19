/**
 * Airport coordinates data — used by FlightLayer for route visualization.
 * 
 * Maps ICAO codes to geographic coordinates.
 * In production, this could be fetched from an API, but a static
 * subset of major airports is sufficient for route rendering.
 */

export interface AirportCoords {
  lat: number;
  lon: number;
}

/**
 * Major world airports indexed by ICAO code.
 * This is a representative subset — most commonly appearing in flight data.
 * For full coverage, consider integrating with an airport API.
 */
const AIRPORTS: Record<string, AirportCoords> = {
  // United States
  KJFK: { lat: 40.6413, lon: -73.7781 },   // New York JFK
  KLAX: { lat: 33.9425, lon: -118.4081 },  // Los Angeles
  KORD: { lat: 41.9742, lon: -87.9073 },   // Chicago ORD
  KDFW: { lat: 32.8973, lon: -97.038 },    // Dallas Fort Worth
  KATL: { lat: 33.6367, lon: -84.4277 },   // Atlanta
  KDEN: { lat: 39.8561, lon: -104.6737 },  // Denver
  KSFO: { lat: 37.6213, lon: -122.379 },   // San Francisco
  KSEA: { lat: 47.4502, lon: -122.3088 },  // Seattle
  KMIAMI: { lat: 25.7959, lon: -80.2870 }, // Miami
  KBOS: { lat: 42.3656, lon: -71.0096 },   // Boston

  // Europe
  EGLL: { lat: 51.4700, lon: -0.4543 },    // London Heathrow
  LFPG: { lat: 49.0097, lon: 2.5479 },     // Paris CDG
  EDDF: { lat: 50.0379, lon: 8.5622 },     // Frankfurt
  EHAM: { lat: 52.3086, lon: 4.7639 },     // Amsterdam
  LEMD: { lat: 40.4721, lon: -3.5898 },    // Madrid
  LIRF: { lat: 41.8002, lon: 12.2388 },    // Rome Fiumicino
  UUWW: { lat: 55.9726, lon: 37.4146 },    // Moscow Vnukovo

  // Asia Pacific
  RJTT: { lat: 35.5494, lon: 139.7798 },   // Tokyo Haneda
  ZKJS: { lat: 31.1434, lon: 121.8050 },   // Shanghai Pudong
  ZGSZ: { lat: 22.6328, lon: 113.8107 },   // Shenzhen
  VHHH: { lat: 22.3193, lon: 114.1694 },   // Hong Kong
  SINGNB: { lat: 1.3521, lon: 103.8198 },  // Singapore
  RCTP: { lat: 25.0797, lon: 121.2342 },   // Taipei
  YSSY: { lat: -33.9461, lon: 151.1777 },  // Sydney
  NZAA: { lat: -37.0082, lon: 174.7917 },  // Auckland

  // Middle East
  OMDB: { lat: 25.2532, lon: 55.3644 },    // Dubai
  OEJD: { lat: 31.4056, lon: 74.2364 },    // Islamabad
  VOPB: { lat: 19.0176, lon: 72.8479 },    // Mumbai

  // Latin America
  SBGR: { lat: -23.4356, lon: -46.4731 },  // São Paulo Guarulhos
  SAEZ: { lat: -34.8222, lon: -58.5358 },  // Buenos Aires
  CYYZ: { lat: 43.6772, lon: -79.6301 },   // Toronto Pearson
  CYUL: { lat: 45.4655, lon: -73.7486 },   // Montreal

  // Middle East & Africa
  FAOR: { lat: -25.5928, lon: 28.2396 },   // Johannesburg OR Tambo
  HSSS: { lat: -4.0383, lon: 39.2047 },    // Dar es Salaam
};

/**
 * Get airport coordinates by ICAO code.
 * Returns null if airport not found.
 * 
 * @param icaoCode — ICAO airport code (e.g., 'KJFK')
 * @returns Latitude and longitude, or null if not found
 */
export function getAirportCoords(icaoCode: string): AirportCoords | null {
  if (!icaoCode) return null;
  
  // Normalize to uppercase and trim whitespace
  const normalized = icaoCode.toUpperCase().trim();
  
  return AIRPORTS[normalized] || null;
}

/**
 * Check if an airport code is known.
 */
export function isKnownAirport(icaoCode: string): boolean {
  return getAirportCoords(icaoCode) !== null;
}

/**
 * Get a list of all known airport codes.
 */
export function getKnownAirports(): string[] {
  return Object.keys(AIRPORTS);
}

