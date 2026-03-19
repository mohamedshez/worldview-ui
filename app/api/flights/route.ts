import { NextResponse } from 'next/server';
import { setFlightRouteRegistry } from '@/src/lib/server/flightRouteRegistry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Flight {
  icao24: string;
  callsign: string;
  registration: string;
  aircraftType: string;
  description: string;
  operator: string;
  country: string;
  latitude: number;
  longitude: number;
  altitude: number;
  altitudeFeet: number;
  onGround: boolean;
  velocity: number | null;
  velocityKnots: number | null;
  heading: number | null;
  verticalRate: number | null;
  squawk: string;
  category: string;
  originAirport: string;
  destAirport: string;
  airline: string;
}

const cache = new Map<string, { data: Flight[]; timestamp: number }>();
const CACHE_TTL = 30_000;
const FLIGHT_MIN_INTERVAL = 15_000;
let lastFlightFetchTime = 0;

const FR24_ZONES = [
  { name: 'europe', bounds: '72,35,-15,45' },
  { name: 'north_america', bounds: '72,15,-170,-50' },
  { name: 'south_america', bounds: '15,-60,-90,-30' },
  { name: 'middle_east', bounds: '45,10,25,65' },
  { name: 'asia_east', bounds: '55,5,65,150' },
  { name: 'oceania', bounds: '5,-50,100,180' },
  { name: 'africa', bounds: '38,-40,-20,55' },
] as const;

function jsonError(message: string, status = 500) {
  return NextResponse.json({ error: message }, { status });
}

async function fetchFR24Zone(bounds: string): Promise<Record<string, unknown>> {
  const url = `https://data-cloud.flightradar24.com/zones/fcgi/feed.js?bounds=${bounds}&faa=1&satellite=1&mlat=1&flarm=1&adsb=1&gnd=0&air=1&vehicles=0&estimated=0&maxage=14400&gliders=0&stats=0&limit=1500`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; WorldView/1.0)',
      Accept: 'application/json',
    },
  });
  if (!res.ok) throw new Error(`FR24 HTTP ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

function parseFR24Aircraft(_key: string, payload: unknown): Flight | null {
  if (!Array.isArray(payload) || payload.length < 15) return null;

  const lat = Number(payload[1]);
  const lon = Number(payload[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat === 0 || lon === 0) return null;

  const icao24 = String(payload[0] ?? '').toLowerCase();
  if (!icao24) return null;

  const altitudeFeet = Number(payload[4] ?? 0);
  const velocityKnots = payload[5] == null ? null : Number(payload[5]);
  const verticalRateFpm = payload[15] == null ? null : Number(payload[15]);

  return {
    icao24,
    callsign: String(payload[13] ?? '').trim(),
    registration: String(payload[9] ?? ''),
    aircraftType: String(payload[8] ?? ''),
    description: '',
    operator: String(payload[18] ?? ''),
    country: '',
    latitude: lat,
    longitude: lon,
    altitude: altitudeFeet * 0.3048,
    altitudeFeet,
    onGround: altitudeFeet <= 0,
    velocity: Number.isFinite(velocityKnots as number) ? (velocityKnots as number) * 0.514444 : null,
    velocityKnots: Number.isFinite(velocityKnots as number) ? (velocityKnots as number) : null,
    heading: payload[3] == null ? null : Number(payload[3]),
    verticalRate: Number.isFinite(verticalRateFpm as number) ? (verticalRateFpm as number) * 0.00508 : null,
    squawk: String(payload[6] ?? ''),
    category: '',
    originAirport: String(payload[11] ?? ''),
    destAirport: String(payload[12] ?? ''),
    airline: String(payload[18] ?? ''),
  };
}

export async function GET() {
  const cacheKey = 'flights-global';
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return NextResponse.json(cached.data);
  }

  const now = Date.now();
  if (now - lastFlightFetchTime < FLIGHT_MIN_INTERVAL) {
    return NextResponse.json(cached?.data ?? []);
  }
  lastFlightFetchTime = now;

  try {
    let flights: Flight[] = [];

    try {
      const zoneResults = await Promise.allSettled(FR24_ZONES.map((zone) => fetchFR24Zone(zone.bounds)));
      const seen = new Set<string>();
      const routeRegistry: Record<string, { originAirport: string; destAirport: string; airline: string }> = {};

      for (const result of zoneResults) {
        if (result.status !== 'fulfilled') continue;

        for (const [key, value] of Object.entries(result.value)) {
          if (key === 'full_count' || key === 'version' || key === 'stats') continue;
          const flight = parseFR24Aircraft(key, value);
          if (!flight || seen.has(flight.icao24)) continue;
          seen.add(flight.icao24);

          if (!flight.onGround) {
            flights.push(flight);
          }

          if (flight.originAirport || flight.destAirport) {
            routeRegistry[flight.icao24] = {
              originAirport: flight.originAirport,
              destAirport: flight.destAirport,
              airline: flight.airline,
            };
          }
        }
      }

      if (Object.keys(routeRegistry).length > 0) {
        setFlightRouteRegistry(routeRegistry, 90_000);
      }

      if (flights.length === 0) {
        throw new Error('FR24 returned no usable aircraft data');
      }
    } catch (fr24Err) {
      console.warn('[FLT] FR24 failed, trying adsb.fi fallback:', fr24Err);

      const adsbRes = await fetch('https://opendata.adsb.fi/api/v2/lat/0/lon/0/dist/250');
      if (!adsbRes.ok) throw new Error(`adsb.fi HTTP ${adsbRes.status}`);

      const adsbData = (await adsbRes.json()) as { aircraft?: Array<Record<string, unknown>> };
      flights = (adsbData.aircraft ?? [])
        .filter((aircraft) => aircraft.lat != null && aircraft.lon != null)
        .map((aircraft) => {
          const rawAlt = aircraft.alt_baro;
          const isGround = rawAlt === 'ground';
          const altitudeFeet = isGround ? 0 : Number(rawAlt ?? 0);
          const velocityKnots = aircraft.gs == null ? null : Number(aircraft.gs);
          const baroRate = aircraft.baro_rate == null ? null : Number(aircraft.baro_rate);

          return {
            icao24: String(aircraft.hex ?? '').toLowerCase(),
            callsign: String(aircraft.flight ?? '').trim(),
            registration: String(aircraft.r ?? ''),
            aircraftType: String(aircraft.t ?? ''),
            description: String(aircraft.desc ?? ''),
            operator: String(aircraft.ownOp ?? ''),
            country: '',
            latitude: Number(aircraft.lat),
            longitude: Number(aircraft.lon),
            altitude: altitudeFeet * 0.3048,
            altitudeFeet,
            onGround: isGround,
            velocity: Number.isFinite(velocityKnots as number) ? (velocityKnots as number) * 0.514444 : null,
            velocityKnots: Number.isFinite(velocityKnots as number) ? (velocityKnots as number) : null,
            heading: aircraft.track == null && aircraft.mag_heading == null
              ? null
              : Number(aircraft.track ?? aircraft.mag_heading),
            verticalRate: Number.isFinite(baroRate as number) ? (baroRate as number) * 0.00508 : null,
            squawk: String(aircraft.squawk ?? ''),
            category: String(aircraft.category ?? ''),
            originAirport: '',
            destAirport: '',
            airline: '',
          } satisfies Flight;
        })
        .filter((flight) => !flight.onGround);
    }

    cache.set(cacheKey, { data: flights, timestamp: Date.now() });
    return NextResponse.json(flights);
  } catch (err) {
    console.error('[FLT] Flights route error:', err);
    return jsonError(err instanceof Error ? err.message : 'Unknown error');
  }
}
