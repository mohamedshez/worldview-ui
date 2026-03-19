import { NextRequest, NextResponse } from 'next/server';
import type { CameraApiResponse, CameraFeed, CameraMeta } from '@/src/types/camera';

const CACHE = new Map<string, { data: CameraApiResponse; timestamp: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

function generateMockCameras(): CameraFeed[] {
  const cameras: CameraFeed[] = [
    // London (TfL)
    {
      id: 'tfl-piccadilly-1',
      name: 'Piccadilly Circus',
      source: 'tfl',
      country: 'GB',
      countryName: 'United Kingdom',
      region: 'London',
      latitude: 51.5097,
      longitude: -0.1337,
      imageUrl: 'https://tfl.gov.uk/traffic/piccadilly.jpg',
      available: true,
      viewDirection: 'South',
      lastUpdated: new Date().toISOString(),
    },
    {
      id: 'tfl-oxford-street-1',
      name: 'Oxford Street',
      source: 'tfl',
      country: 'GB',
      countryName: 'United Kingdom',
      region: 'London',
      latitude: 51.5155,
      longitude: -0.1417,
      imageUrl: 'https://tfl.gov.uk/traffic/oxford-street.jpg',
      available: true,
      viewDirection: 'East',
      lastUpdated: new Date().toISOString(),
    },
    {
      id: 'tfl-tower-bridge-1',
      name: 'Tower Bridge',
      source: 'tfl',
      country: 'GB',
      countryName: 'United Kingdom',
      region: 'London',
      latitude: 51.5055,
      longitude: -0.0754,
      imageUrl: 'https://tfl.gov.uk/traffic/tower-bridge.jpg',
      available: true,
      viewDirection: 'North',
      lastUpdated: new Date().toISOString(),
    },
    // Austin, TX (ATXDOT)
    {
      id: 'austin-mopac-1',
      name: 'MoPac @ Anderson',
      source: 'austin',
      country: 'US',
      countryName: 'United States',
      region: 'Austin, TX',
      latitude: 30.3272,
      longitude: -97.7533,
      imageUrl: 'https://atxdot.org/cameras/mopac-anderson.jpg',
      available: true,
      viewDirection: 'North',
      lastUpdated: new Date().toISOString(),
    },
    {
      id: 'austin-i35-1',
      name: 'I-35 @ Downtown',
      source: 'austin',
      country: 'US',
      countryName: 'United States',
      region: 'Austin, TX',
      latitude: 30.2672,
      longitude: -97.7405,
      imageUrl: 'https://atxdot.org/cameras/i35-downtown.jpg',
      available: true,
      viewDirection: 'South',
      lastUpdated: new Date().toISOString(),
    },
    // Sydney (TfNSW)
    {
      id: 'tfnsw-sydney-cbd-1',
      name: 'Sydney CBD - Martin Place',
      source: 'tfnsw',
      country: 'AU',
      countryName: 'Australia',
      region: 'NSW',
      latitude: -33.8653,
      longitude: 151.2102,
      imageUrl: 'https://tfnsw.transport.nsw.gov.au/camera/martin-place.jpg',
      available: true,
      viewDirection: 'West',
      lastUpdated: new Date().toISOString(),
    },
    {
      id: 'tfnsw-sydney-harbor-1',
      name: 'Sydney Harbour Bridge',
      source: 'tfnsw',
      country: 'AU',
      countryName: 'Australia',
      region: 'NSW',
      latitude: -33.8527,
      longitude: 151.2093,
      imageUrl: 'https://tfnsw.transport.nsw.gov.au/camera/harbour-bridge.jpg',
      available: true,
      viewDirection: 'North',
      lastUpdated: new Date().toISOString(),
    },
    // South Korea (Seoul)
    {
      id: 'seoul-gwanghwamun-1',
      name: 'Gwanghwamun Gate',
      source: 'tfl',
      country: 'KR',
      countryName: 'South Korea',
      region: 'Seoul',
      latitude: 37.5749,
      longitude: 126.9769,
      imageUrl: 'https://seoul.go.kr/traffic/gwanghwamun.jpg',
      available: true,
      viewDirection: 'South',
      lastUpdated: new Date().toISOString(),
    },
    // Japan (Tokyo)
    {
      id: 'tokyo-shibuya-1',
      name: 'Shibuya Crossing',
      source: 'tfl',
      country: 'JP',
      countryName: 'Japan',
      region: 'Tokyo',
      latitude: 35.6595,
      longitude: 139.7004,
      imageUrl: 'https://tokyo.jp/traffic/shibuya.jpg',
      available: true,
      viewDirection: 'East',
      lastUpdated: new Date().toISOString(),
    },
    // Sweden (Stockholm)
    {
      id: 'stockholm-central-1',
      name: 'Stockholm Central Station',
      source: 'tfl',
      country: 'SE',
      countryName: 'Sweden',
      region: 'Stockholm',
      latitude: 59.3293,
      longitude: 18.0686,
      imageUrl: 'https://stockholm.se/traffic/central.jpg',
      available: true,
      viewDirection: 'North',
      lastUpdated: new Date().toISOString(),
    },
  ];

  return cameras;
}

export async function GET(request: NextRequest) {
  const cacheKey = 'cctv-cameras';
  const cached = CACHE.get(cacheKey);

  // Return cached data if fresh
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return NextResponse.json(cached.data);
  }

  try {
    const searchParams = request.nextUrl.searchParams;
    const countryFilter = searchParams.get('country');

    let cameras = generateMockCameras();

    // Apply country filter if provided
    if (countryFilter) {
      cameras = cameras.filter((c) => c.country === countryFilter.toUpperCase());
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

    // Cache the response
    CACHE.set(cacheKey, {
      data: response,
      timestamp: Date.now(),
    });

    return NextResponse.json(response);
  } catch (err) {
    console.error('[CCTV API] Error:', err);
    return NextResponse.json(
      { error: 'Failed to fetch camera data' },
      { status: 500 }
    );
  }
}

