import { NextRequest, NextResponse } from 'next/server';
import sydneyRoadsModule from '@/server/data/sydneyRoads.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RoadPoint {
  lat: number;
  lon: number;
}

interface RoadSegment {
  id: string;
  name: string;
  highway: string;
  maxspeed: number;
  geometry: RoadPoint[];
  length_meters: number;
}

const { SYDNEY_ROADS } = sydneyRoadsModule as { SYDNEY_ROADS: RoadSegment[] };

const cache = new Map<string, { data: RoadSegment[]; timestamp: number }>();
const CACHE_TTL = 24 * 60 * 60 * 1000;
const SYDNEY_BBOX = { south: -33.875, west: 151.195, north: -33.855, east: 151.22 };

function bboxOverlapsSydney(south: number, west: number, north: number, east: number) {
  return !(east < SYDNEY_BBOX.west || west > SYDNEY_BBOX.east || north < SYDNEY_BBOX.south || south > SYDNEY_BBOX.north);
}

function filterRoadsByBbox(roads: RoadSegment[], south: number, west: number, north: number, east: number) {
  return roads.filter((road) =>
    Array.isArray(road.geometry) && road.geometry.some((pt) => pt.lat >= south && pt.lat <= north && pt.lon >= west && pt.lon <= east),
  );
}

function calculateLineLength(geometry: RoadPoint[]) {
  if (!geometry || geometry.length < 2) return 0;

  const R = 6371000;
  let distance = 0;

  for (let i = 0; i < geometry.length - 1; i++) {
    const lat1 = (geometry[i].lat * Math.PI) / 180;
    const lon1 = (geometry[i].lon * Math.PI) / 180;
    const lat2 = (geometry[i + 1].lat * Math.PI) / 180;
    const lon2 = (geometry[i + 1].lon * Math.PI) / 180;

    const dLat = lat2 - lat1;
    const dLon = lon2 - lon1;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    distance += R * c;
  }

  return distance;
}

async function fetchFromOverpass(bbox: { south: number; west: number; north: number; east: number }): Promise<RoadSegment[]> {
  const query = `
[out:json][timeout:10];
way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential)$"]
  (${bbox.south},${bbox.west},${bbox.north},${bbox.east});
out geom;
`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15_000);

  const OVERPASS_SERVERS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  let overpassData: { elements?: Array<Record<string, unknown>> } | null = null;
  let lastErr: unknown = null;

  for (const serverUrl of OVERPASS_SERVERS) {
    try {
      const overpassRes = await fetch(serverUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (overpassRes.status === 429) {
        lastErr = new Error(`Overpass API HTTP 429 (${serverUrl})`);
        continue;
      }
      if (!overpassRes.ok) {
        lastErr = new Error(`Overpass API HTTP ${overpassRes.status} (${serverUrl})`);
        continue;
      }

      overpassData = (await overpassRes.json()) as { elements?: Array<Record<string, unknown>> };
      break;
    } catch (fetchErr) {
      clearTimeout(timeoutId);
      if (fetchErr instanceof Error && fetchErr.name === 'AbortError') {
        throw new Error('Overpass API request timeout (15s)');
      }
      lastErr = fetchErr;
      continue;
    }
  }

  if (!overpassData) throw (lastErr || new Error('All Overpass servers failed'));

  return (overpassData.elements || [])
    .filter((el) => el.type === 'way' && Array.isArray(el.geometry))
    .map((way) => {
      const tags = (way.tags as Record<string, unknown> | undefined) ?? {};
      const geometry = (way.geometry as Array<{ lat?: number; lon?: number }>).map((pt) => ({
        lat: Number(pt.lat),
        lon: Number(pt.lon),
      }));
      return {
        id: `way:${String(way.id ?? '')}`,
        name: String(tags.name ?? 'Unnamed'),
        highway: String(tags.highway ?? 'unknown'),
        maxspeed: parseInt(String(tags.maxspeed ?? '50'), 10),
        geometry,
        length_meters: calculateLineLength(geometry),
      } satisfies RoadSegment;
    });
}

export async function GET(request: NextRequest) {
  try {
    const south = request.nextUrl.searchParams.get('south');
    const west = request.nextUrl.searchParams.get('west');
    const north = request.nextUrl.searchParams.get('north');
    const east = request.nextUrl.searchParams.get('east');

    if (!south || !west || !north || !east) {
      return NextResponse.json({ error: 'Missing bbox params: south, west, north, east' }, { status: 400 });
    }

    const bbox = {
      south: Number(south),
      west: Number(west),
      north: Number(north),
      east: Number(east),
    };

    const cacheKey = `traffic-roads:${south},${west},${north},${east}`;
    const cached = cache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      return NextResponse.json({ roads: cached.data, cached: true, source: 'cache' });
    }

    try {
      const roads = await fetchFromOverpass(bbox);
      if (roads.length > 0) {
        cache.set(cacheKey, { data: roads, timestamp: Date.now() });
        return NextResponse.json({ roads, cached: false, source: 'overpass' });
      }
    } catch (overpassErr) {
      console.warn('[TRAFFIC] Overpass failed, falling back to static data:', overpassErr);
    }

    if (bboxOverlapsSydney(bbox.south, bbox.west, bbox.north, bbox.east)) {
      const filtered = filterRoadsByBbox(SYDNEY_ROADS, bbox.south, bbox.west, bbox.north, bbox.east);
      cache.set(cacheKey, { data: filtered, timestamp: Date.now() });
      return NextResponse.json({ roads: filtered, cached: false, source: 'static-sydney' });
    }

    return NextResponse.json({ roads: [], cached: false, source: 'none' });
  } catch (err) {
    console.error('[TRAFFIC] Error fetching roads:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}

