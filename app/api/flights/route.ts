import { NextResponse } from 'next/server';

// Simple in-memory cache (for serverless, consider using Upstash Redis or Vercel KV)
const cache = new Map();
const CACHE_TTL = 30 * 1000; // 30 seconds

export async function GET() {
    const cached = cache.get('flights');
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
        return NextResponse.json(cached.data);
    }

    try {
        // Fetch from FR24 or adsb.fi as per original logic
        const response = await fetch('https://...');
        const data = await response.json();

        cache.set('flights', { data, timestamp: Date.now() });
        return NextResponse.json(data);
    } catch (error) {
        return NextResponse.json({ error: 'Failed to fetch flights' }, { status: 500 });
    }
}
