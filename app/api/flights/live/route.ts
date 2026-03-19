import { NextRequest, NextResponse } from 'next/server';
import { getFlightRouteRegistry } from '@/src/lib/server/flightRouteRegistry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface LiveFlight {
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

const cache = new Map<string, { data: LiveFlight[]; timestamp: number }>();
const CACHE_TTL = 4_000;

export async function GET(request: NextRequest) {
  const lat = Number(request.nextUrl.searchParams.get('lat') ?? 0);
  const lon = Number(request.nextUrl.searchParams.get('lon') ?? 0);
  const dist = Math.min(Number(request.nextUrl.searchParams.get('dist') ?? 250), 250);

  const safeLat = Number.isFinite(lat) ? lat : 0;
  const safeLon = Number.isFinite(lon) ? lon : 0;
  const safeDist = Number.isFinite(dist) ? dist : 250;

  // Create cache key from query params
  const cacheKey = `live-${safeLat.toFixed(1)}-${safeLon.toFixed(1)}-${safeDist}`;

  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return NextResponse.json(cached.data);
  }

  try {
    const adsbUrl = `https://opendata.adsb.fi/api/v2/lat/${safeLat.toFixed(4)}/lon/${safeLon.toFixed(4)}/dist/${safeDist}`;
    const adsbRes = await fetch(adsbUrl, {
      headers: {
        'User-Agent': 'WorldView-Tracker/1.0 (educational project)',
        Accept: 'application/json',
      },
    });

    if (!adsbRes.ok) throw new Error(`adsb.fi HTTP ${adsbRes.status}`);
    const adsbData = (await adsbRes.json()) as { aircraft?: Array<Record<string, unknown>> };
    const routeMap = getFlightRouteRegistry();

    const data: LiveFlight[] = (adsbData.aircraft ?? [])
      .filter((aircraft) => aircraft.lat != null && aircraft.lon != null && aircraft.alt_baro !== 'ground')
      .map((aircraft) => {
        const hex = String(aircraft.hex ?? '').toLowerCase();
        const routeInfo = routeMap[hex];
        const altitudeFeet = Number(aircraft.alt_baro ?? 0);
        const velocityKnots = aircraft.gs == null ? null : Number(aircraft.gs);
        const baroRate = aircraft.baro_rate == null ? null : Number(aircraft.baro_rate);

        return {
          icao24: hex,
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
          onGround: false,
          velocity: Number.isFinite(velocityKnots as number) ? (velocityKnots as number) * 0.514444 : null,
          velocityKnots: Number.isFinite(velocityKnots as number) ? (velocityKnots as number) : null,
          heading: aircraft.track == null && aircraft.mag_heading == null
            ? null
            : Number(aircraft.track ?? aircraft.mag_heading),
          verticalRate: Number.isFinite(baroRate as number) ? (baroRate as number) * 0.00508 : null,
          squawk: String(aircraft.squawk ?? ''),
          category: String(aircraft.category ?? ''),
          originAirport: routeInfo?.originAirport ?? '',
          destAirport: routeInfo?.destAirport ?? '',
          airline: routeInfo?.airline ?? '',
        };
      });

    cache.set(cacheKey, { data, timestamp: Date.now() });
    return NextResponse.json(data);
  } catch (err) {
    console.warn('[FLT-LIVE] adsb.fi error (returning empty):', err);
    return NextResponse.json([]);
  }
}

