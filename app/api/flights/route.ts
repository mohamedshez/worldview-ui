import { NextResponse } from 'next/server';

// Minimal in-memory cache for stub responses.
const cache = new Map<string, { data: unknown; timestamp: number }>();
const CACHE_TTL = 30_000;

export async function GET() {
  const cached = cache.get('flights');
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return NextResponse.json(cached.data);
  }

  // Stub payload so hooks can poll without 500s while upstream integration is pending.
  const data: unknown[] = [];
  cache.set('flights', { data, timestamp: Date.now() });
  return NextResponse.json(data);
}
