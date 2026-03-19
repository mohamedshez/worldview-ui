import { NextRequest, NextResponse } from 'next/server';

const cache = new Map<string, { data: string; timestamp: number }>();
const CACHE_TTL = 2 * 60 * 60 * 1000; // 2 hours

// Static fallback TLE (ISS) so parsing/propagation works even without upstream.
const FALLBACK_TLE = `ISS (ZARYA)
1 25544U 98067A   26078.52087963  .00011264  00000+0  20544-3 0  9994
2 25544  51.6428  54.9185 0004377  14.9875 106.7903 15.50009471446642`;

export async function GET(request: NextRequest) {
  const group = request.nextUrl.searchParams.get('group') ?? 'stations';
  const cacheKey = `satellites-${group}`;

  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return new NextResponse(cached.data, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    });
  }

  // Stub response; replace with upstream fetch/proxy when credentials/source are wired.
  cache.set(cacheKey, { data: FALLBACK_TLE, timestamp: Date.now() });

  return new NextResponse(FALLBACK_TLE, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  });
}

