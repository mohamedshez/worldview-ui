import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const forwardedFor = request.headers.get('x-forwarded-for') || '';
    const rawIp = forwardedFor.split(',')[0]?.trim() || request.headers.get('x-real-ip') || '';
    const isLocal = /^(::1|127\.|::ffff:127\.|0\.0\.0\.0|localhost)$/.test(rawIp);
    const ipParam = isLocal ? '' : rawIp;

    const apiRes = await fetch(`http://ip-api.com/json/${ipParam}`);
    const data = (await apiRes.json()) as {
      status?: string;
      message?: string;
      lat?: number;
      lon?: number;
      city?: string;
      country?: string;
      countryCode?: string;
      regionName?: string;
      query?: string;
    };

    if (data.status !== 'success') {
      return NextResponse.json({ success: false, error: data.message || 'IP geolocation failed' }, { status: 502 });
    }

    return NextResponse.json({
      success: true,
      latitude: data.lat,
      longitude: data.lon,
      city: data.city,
      country: data.country,
      countryCode: data.countryCode,
      region: data.regionName,
      ip: data.query,
    });
  } catch (err) {
    console.error('[GEO] IP geolocation error:', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}

