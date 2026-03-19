import { NextRequest, NextResponse } from 'next/server';

interface ShipStub {
  mmsi: string;
  name: string;
  latitude: number;
  longitude: number;
  heading: number | null;
  cog: number | null;
  sog: number;
  navStatus: number | null;
  shipType: number | null;
  destination: string | null;
  imo: number | null;
  callSign: string | null;
  length: number | null;
  width: number | null;
  country: string | null;
  countryCode: string | null;
  timestamp: string;
}

const cache = new Map<string, { data: ShipStub[]; timestamp: number }>();
const CACHE_TTL = 30_000;

const STUB_SHIPS: ShipStub[] = [];

export async function GET(request: NextRequest) {
  const movingOnly = request.nextUrl.searchParams.get('moving') === '1';
  const cacheKey = movingOnly ? 'ships-moving' : 'ships-all';

  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return NextResponse.json(cached.data);
  }

  const data = movingOnly ? STUB_SHIPS.filter((s) => s.sog > 0.5) : STUB_SHIPS;
  cache.set(cacheKey, { data, timestamp: Date.now() });
  return NextResponse.json(data);
}

