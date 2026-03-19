import { NextRequest, NextResponse } from 'next/server';

const IMAGE_CACHE = new Map<string, { buffer: Uint8Array; timestamp: number }>();
const CACHE_TTL = 60 * 1000; // 60 seconds

/**
 * CORS-bypassing image proxy for camera feeds.
 * Fetches the image from the upstream URL and returns it directly,
 * allowing the frontend to display camera snapshots without CORS errors.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl.searchParams.get('url');

  if (!url) {
    return NextResponse.json(
      { error: 'Missing url parameter' },
      { status: 400 }
    );
  }

  // Validate URL is a reasonable image URL
  try {
    const parsedUrl = new URL(url);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return NextResponse.json(
        { error: 'Invalid URL protocol' },
        { status: 400 }
      );
    }
  } catch {
    return NextResponse.json(
      { error: 'Invalid URL format' },
      { status: 400 }
    );
  }

  // Check cache first
  const cacheKey = url;
  const cached = IMAGE_CACHE.get(cacheKey);

  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return new NextResponse(Buffer.from(cached.buffer), {
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'public, max-age=60',
      },
    });
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Worldview/1.0 (+https://worldview.local)',
      },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      return NextResponse.json(
        { error: `Upstream returned ${response.status}` },
        { status: response.status }
      );
    }

    const contentType = response.headers.get('content-type');
    if (!contentType?.startsWith('image/')) {
      return NextResponse.json(
        { error: 'Response is not an image' },
        { status: 400 }
      );
    }

    const buffer = new Uint8Array(await response.arrayBuffer());

    // Cache the image
    IMAGE_CACHE.set(cacheKey, {
      buffer,
      timestamp: Date.now(),
    });

    // Prevent cache from growing unbounded
    if (IMAGE_CACHE.size > 1000) {
      // Remove oldest entries
      const entries = Array.from(IMAGE_CACHE.entries());
      entries.sort((a, b) => a[1].timestamp - b[1].timestamp);
      for (let i = 0; i < 100; i++) {
        IMAGE_CACHE.delete(entries[i][0]);
      }
    }

    return new NextResponse(Buffer.from(buffer), {
      headers: {
        'Content-Type': contentType || 'image/jpeg',
        'Cache-Control': 'public, max-age=60',
      },
    });
  } catch (err) {
    console.error('[CCTV Image Proxy] Error fetching image:', err);
    return NextResponse.json(
      { error: 'Failed to fetch image' },
      { status: 502 }
    );
  }
}

