import { NextRequest, NextResponse } from 'next/server';
import type { CameraApiResponse, CameraFeed, CameraMeta } from '@/src/types/camera';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CACHE = new Map<string, { data: CameraFeed[]; timestamp: number }>();

function parseTflCameras(data: unknown): CameraFeed[] {
  if (!Array.isArray(data)) return [];

  return data
    .filter((cam) => typeof cam === 'object' && cam !== null && (cam as Record<string, unknown>).placeType === 'JamCam')
    .map((cam) => {
      const c = cam as Record<string, unknown>;
      const props: Record<string, string> = {};
      const additional = Array.isArray(c.additionalProperties) ? c.additionalProperties : [];
      for (const entry of additional) {
        const e = entry as Record<string, unknown>;
        if (typeof e.key === 'string' && typeof e.value === 'string') props[e.key] = e.value;
      }

      return {
        id: `tfl-${String(c.id ?? '')}`,
        name: String(c.commonName ?? 'Unknown'),
        source: 'tfl',
        country: 'GB',
        countryName: 'United Kingdom',
        region: 'London',
        latitude: Number(c.lat),
        longitude: Number(c.lon),
        imageUrl: props.imageUrl || '',
        videoUrl: props.videoUrl || '',
        available: props.available === 'true',
        viewDirection: props.view || '',
        lastUpdated: new Date().toISOString(),
      } satisfies CameraFeed;
    })
    .filter((c) => Number.isFinite(c.latitude) && Number.isFinite(c.longitude) && !!c.imageUrl);
}

function parseAustinCameras(data: unknown): CameraFeed[] {
  if (!Array.isArray(data)) return [];

  return data
    .filter((cam) => {
      const c = cam as Record<string, unknown>;
      return !!c.location && c.camera_status === 'TURNED_ON';
    })
    .map((cam) => {
      const c = cam as Record<string, unknown>;
      const location = c.location as { coordinates?: number[] } | undefined;
      const coordinates = Array.isArray(location?.coordinates) ? location.coordinates : [];
      return {
        id: `austin-${String(c.camera_id ?? '')}`,
        name: String(c.location_name ?? 'Unknown').trim(),
        source: 'austin',
        country: 'US',
        countryName: 'United States',
        region: 'Austin, TX',
        latitude: Number(coordinates[1]),
        longitude: Number(coordinates[0]),
        imageUrl: String(c.screenshot_address ?? ''),
        available: true,
        lastUpdated: String(c.modified_date ?? new Date().toISOString()),
      } satisfies CameraFeed;
    })
    .filter((c) => Number.isFinite(c.latitude) && Number.isFinite(c.longitude) && !!c.imageUrl);
}

function parseNswCameras(data: unknown): CameraFeed[] {
  const features = (data as { features?: unknown[] })?.features;
  if (!Array.isArray(features)) return [];

  return features
    .map((feature) => {
      const f = feature as Record<string, unknown>;
      const props = (f.properties as Record<string, unknown> | undefined) ?? {};
      const geometry = (f.geometry as { coordinates?: number[] } | undefined) ?? {};
      const coordinates = Array.isArray(geometry.coordinates) ? geometry.coordinates : [];

      return {
        id: `nsw-${String(f.id ?? '')}`,
        name: String(props.title ?? 'Unknown'),
        source: 'tfnsw',
        country: 'AU',
        countryName: 'Australia',
        region: String(props.region ?? 'NSW'),
        latitude: Number(coordinates[1]),
        longitude: Number(coordinates[0]),
        imageUrl: String(props.href ?? ''),
        available: true,
        viewDirection: String(props.direction ?? ''),
        lastUpdated: new Date().toISOString(),
      } satisfies CameraFeed;
    })
    .filter((c) => Number.isFinite(c.latitude) && Number.isFinite(c.longitude) && !!c.imageUrl);
}

type SourceSpec = {
  key: string;
  source: CameraFeed['source'];
  country: string;
  ttlMs: number;
  fetch: () => Promise<CameraFeed[]>;
};

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const countryFilter = searchParams.get('country')?.toUpperCase();
    const sourceFilter = searchParams.get('source')?.toLowerCase();

    const sources: SourceSpec[] = [
      {
        key: 'cctv-tfl',
        source: 'tfl',
        country: 'GB',
        ttlMs: 300_000,
        fetch: async () => {
          const r = await fetch('https://api.tfl.gov.uk/Place/Type/JamCam');
          if (!r.ok) throw new Error(`TfL HTTP ${r.status}`);
          return parseTflCameras(await r.json());
        },
      },
      {
        key: 'cctv-austin',
        source: 'austin',
        country: 'US',
        ttlMs: 300_000,
        fetch: async () => {
          const r = await fetch('https://data.austintexas.gov/resource/b4k4-adkb.json?$limit=2000');
          if (!r.ok) throw new Error(`Austin HTTP ${r.status}`);
          return parseAustinCameras(await r.json());
        },
      },
      {
        key: 'cctv-nsw',
        source: 'tfnsw',
        country: 'AU',
        ttlMs: 300_000,
        fetch: async () => {
          const apiKey = process.env.NSW_TRANSPORT_API_KEY;
          if (!apiKey) throw new Error('NSW_TRANSPORT_API_KEY not configured');

          const r = await fetch('https://api.transport.nsw.gov.au/v1/live/cameras', {
            headers: { Authorization: `apikey ${apiKey}` },
          });
          if (!r.ok) throw new Error(`NSW HTTP ${r.status}`);
          return parseNswCameras(await r.json());
        },
      },
    ];

    const activeSources = sources.filter((s) => {
      if (sourceFilter && s.source !== sourceFilter) return false;
      if (countryFilter && s.country !== countryFilter) return false;
      return true;
    });

    const results = await Promise.allSettled(
      activeSources.map(async (source) => {
        const cached = CACHE.get(source.key);
        if (cached && Date.now() - cached.timestamp < source.ttlMs) {
          return cached.data;
        }

        const data = await source.fetch();
        CACHE.set(source.key, { data, timestamp: Date.now() });
        return data;
      }),
    );

    let cameras: CameraFeed[] = [];
    for (const result of results) {
      if (result.status === 'fulfilled') {
        cameras = cameras.concat(result.value);
      } else {
        console.warn('[CCTV] Source failed:', result.reason);
      }
    }

    // Build metadata
    const uniqueCountries = [...new Set(cameras.map((c) => c.country))];
    const uniqueSources = [...new Set(cameras.map((c) => c.source))];
    const onlineCount = cameras.filter((c) => c.available).length;

    const meta: CameraMeta = {
      totalCameras: cameras.length,
      onlineCameras: onlineCount,
      sources: uniqueSources,
      countries: uniqueCountries,
      lastUpdated: new Date().toISOString(),
    };

    const response: CameraApiResponse = {
      cameras,
      meta,
    };


    return NextResponse.json(response);
  } catch (err) {
    console.error('[CCTV API] Error:', err);
    return NextResponse.json(
      { error: 'Failed to fetch camera data' },
      { status: 500 }
    );
  }
}

