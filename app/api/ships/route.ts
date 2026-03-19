import { NextRequest, NextResponse } from 'next/server';
import type { WebSocket as WsClient } from 'ws';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ShipData {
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

const cache = new Map<string, { data: ShipData[]; timestamp: number }>();
const CACHE_TTL = 60_000;

async function collectAISBurst(apiKey: string, durationMs = 20_000): Promise<ShipData[]> {
  const wsMod = await import('ws');
  const WebSocketCtor = wsMod.WebSocket;
  const vessels = new Map<string, ShipData>();

  return new Promise((resolve) => {
    let ws: WsClient | null = null;

    const finish = () => {
      resolve(Array.from(vessels.values()));
    };

    const timeout = setTimeout(() => {
      try {
        ws?.close();
      } catch {
        // no-op
      }
      finish();
    }, durationMs);

    try {
      ws = new WebSocketCtor('wss://stream.aisstream.io/v0/stream');
    } catch {
      clearTimeout(timeout);
      finish();
      return;
    }

    ws.on('open', () => {
      ws?.send(
        JSON.stringify({
          APIKey: apiKey,
          BoundingBoxes: [[[-90, -180], [90, 180]]],
          FilterMessageTypes: ['PositionReport', 'ShipStaticData'],
        }),
      );
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          MessageType?: string;
          MetaData?: Record<string, unknown>;
          Message?: Record<string, Record<string, unknown>>;
        };

        const meta = msg.MetaData;
        if (!meta) return;

        const mmsi = String(meta.MMSI ?? '');
        if (!mmsi) return;

        if (msg.MessageType === 'PositionReport') {
          const pos = msg.Message?.PositionReport;
          if (!pos) return;
          const existing = vessels.get(mmsi);

          vessels.set(mmsi, {
            mmsi,
            name: String(meta.ShipName ?? existing?.name ?? '').trim(),
            latitude: Number(pos.Latitude),
            longitude: Number(pos.Longitude),
            heading: Number(pos.TrueHeading) === 511 ? null : Number(pos.TrueHeading),
            cog: Number(pos.Cog) >= 360 ? null : Number(pos.Cog),
            sog: Number(pos.Sog),
            navStatus: pos.NavigationalStatus == null ? null : Number(pos.NavigationalStatus),
            timestamp: String(meta.time_utc ?? new Date().toISOString()),
            shipType: existing?.shipType ?? null,
            destination: existing?.destination ?? null,
            imo: existing?.imo ?? null,
            callSign: existing?.callSign ?? null,
            length: existing?.length ?? null,
            width: existing?.width ?? null,
            country: existing?.country ?? null,
            countryCode: existing?.countryCode ?? null,
          });
        } else if (msg.MessageType === 'ShipStaticData') {
          const stat = msg.Message?.ShipStaticData;
          if (!stat) return;
          const existing = vessels.get(mmsi);

          const dimension = (stat.Dimension as { A?: unknown; B?: unknown; C?: unknown; D?: unknown } | undefined);
          const dimensionA = Number(dimension?.A);
          const dimensionB = Number(dimension?.B);
          const dimensionC = Number(dimension?.C);
          const dimensionD = Number(dimension?.D);

          vessels.set(mmsi, {
            mmsi,
            name: String(meta.ShipName ?? stat.Name ?? existing?.name ?? '').trim(),
            shipType: stat.Type == null ? existing?.shipType ?? null : Number(stat.Type),
            destination: String(stat.Destination ?? '').trim() || existing?.destination || null,
            imo: stat.ImoNumber == null ? existing?.imo ?? null : Number(stat.ImoNumber),
            callSign: String(stat.CallSign ?? '').trim() || existing?.callSign || null,
            length: Number.isFinite(dimensionA) && Number.isFinite(dimensionB)
              ? dimensionA + dimensionB
              : existing?.length ?? null,
            width: Number.isFinite(dimensionC) && Number.isFinite(dimensionD)
              ? dimensionC + dimensionD
              : existing?.width ?? null,
            country: String(meta.country ?? existing?.country ?? '') || null,
            countryCode: String(meta.country_code ?? existing?.countryCode ?? '') || null,
            latitude: existing?.latitude ?? 0,
            longitude: existing?.longitude ?? 0,
            heading: existing?.heading ?? null,
            cog: existing?.cog ?? null,
            sog: existing?.sog ?? 0,
            navStatus: existing?.navStatus ?? null,
            timestamp: existing?.timestamp ?? new Date().toISOString(),
          });
        }
      } catch {
        // skip malformed messages
      }
    });

    ws.on('error', () => {
      clearTimeout(timeout);
      finish();
    });

    ws.on('close', () => {
      clearTimeout(timeout);
      finish();
    });
  });
}

export async function GET(request: NextRequest) {
  const movingOnly = request.nextUrl.searchParams.get('moving') === '1';
  const cacheKey = movingOnly ? 'ships-moving' : 'ships-all';

  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return NextResponse.json(cached.data);
  }

  try {
    let allVessels = cache.get('ships-all')?.data;
    if (!allVessels) {
      const apiKey = process.env.AISSTREAM_API_KEY;
      if (!apiKey) {
        return NextResponse.json({ error: 'AISSTREAM_API_KEY not configured' }, { status: 503 });
      }

      const raw = await collectAISBurst(apiKey, 20_000);
      allVessels = raw.filter(
        (v) =>
          v.latitude != null
          && v.longitude != null
          && v.latitude !== 0
          && v.longitude !== 0
          && Math.abs(v.latitude) <= 90
          && Math.abs(v.longitude) <= 180,
      );

      cache.set('ships-all', { data: allVessels, timestamp: Date.now() });
    }

    const STATIONARY_NAV = new Set([1, 5, 6]);
    const movingVessels = allVessels.filter(
      (v) => v.sog > 0.5 && !STATIONARY_NAV.has(v.navStatus ?? -1),
    );
    cache.set('ships-moving', { data: movingVessels, timestamp: Date.now() });

    const result = movingOnly ? movingVessels : allVessels;
    cache.set(cacheKey, { data: result, timestamp: Date.now() });
    return NextResponse.json(result);
  } catch (err) {
    console.error('[SHIPS] Error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}

