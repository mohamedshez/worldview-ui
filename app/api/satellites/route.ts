import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const cache = new Map<string, { data: string; timestamp: number }>();
const CACHE_TTL = 2 * 60 * 60 * 1000; // 2 hours

export async function GET(request: NextRequest) {
  const group = request.nextUrl.searchParams.get('group') ?? 'stations';
  const cacheKey = `satellites-tle-${group}`;

  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return new NextResponse(cached.data, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    });
  }

  const searchMap: Record<string, string> = {
    stations: 'ISS',
    active: '',
    starlink: 'STARLINK',
    'gps-ops': 'GPS',
    weather: 'NOAA',
  };
  const searchTerm = Object.prototype.hasOwnProperty.call(searchMap, group) ? searchMap[group] : group;
  const pageSize = 100;

  try {
    let tleText = '';

    try {
      const apiRes = await fetch(
        `https://tle.ivanstanojevic.me/api/tle/?search=${encodeURIComponent(searchTerm)}&page_size=${pageSize}&sort=popularity&sort-dir=desc`,
      );
      if (!apiRes.ok) throw new Error(`TLE API HTTP ${apiRes.status}`);
      const data = (await apiRes.json()) as { member?: Array<{ name?: string; line1?: string; line2?: string }> };

      const lines: string[] = [];
      for (const sat of data.member || []) {
        if (sat.name && sat.line1 && sat.line2) lines.push(sat.name, sat.line1, sat.line2);
      }
      tleText = lines.join('\n');
    } catch (primaryErr) {
      console.warn('[SAT] Primary TLE API failed, trying CelesTrak fallback:', primaryErr);
      const celestrakRes = await fetch(
        `https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=TLE`,
        {
          headers: {
            'User-Agent': 'WorldView-Satellite-Tracker/1.0 (educational project)',
            Accept: 'text/plain',
          },
        },
      );
      if (!celestrakRes.ok) throw new Error(`CelesTrak HTTP ${celestrakRes.status}`);
      tleText = await celestrakRes.text();
    }

    cache.set(cacheKey, { data: tleText, timestamp: Date.now() });

    return new NextResponse(tleText, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    });
  } catch (err) {
    console.error('Satellites error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}

