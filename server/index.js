/**
 * WorldView Backend Proxy Server
 *
 * Run:
 *   npm run proxy
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const NodeCache = require('node-cache');
const { createServer } = require('http');
const { WebSocketServer, WebSocket: WsClient } = require('ws');
const { SYDNEY_ROADS } = require('./data/sydneyRoads.js');

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(cors());
app.use(express.json());

const cache = new NodeCache();

let openskyToken = null;
let openskyTokenExpiry = 0;

async function getOpenSkyToken() {
  if (openskyToken && Date.now() < openskyTokenExpiry) return openskyToken;

  const clientId = process.env.OPENSKY_CLIENT_ID;
  const clientSecret = process.env.OPENSKY_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('OpenSky credentials not configured');

  const res = await fetch(
    'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      }),
    },
  );

  if (!res.ok) throw new Error(`OpenSky token error: ${res.status}`);
  const data = await res.json();
  openskyToken = data.access_token;
  openskyTokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
  return openskyToken;
}

app.get('/api/earthquakes', async (_req, res) => {
  try {
    const cached = cache.get('earthquakes');
    if (cached) return res.json(cached);

    const apiRes = await fetch('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson');
    const data = await apiRes.json();
    cache.set('earthquakes', data, 60);
    return res.json(data);
  } catch (err) {
    console.error('Earthquakes error:', err && err.message ? err.message : err);
    return res.status(500).json({ error: err && err.message ? err.message : 'Unknown error' });
  }
});

app.get('/api/satellites', async (req, res) => {
  try {
    const group = String(req.query.group || 'stations');
    const cacheKey = `satellites-tle-${group}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.type('text/plain').send(cached);

    const searchMap = {
      stations: 'ISS',
      active: '',
      starlink: 'STARLINK',
      'gps-ops': 'GPS',
      weather: 'NOAA',
    };
    const searchTerm = Object.prototype.hasOwnProperty.call(searchMap, group) ? searchMap[group] : group;
    const pageSize = 100;

    let tleText = '';

    try {
      const apiRes = await fetch(
        `https://tle.ivanstanojevic.me/api/tle/?search=${encodeURIComponent(searchTerm)}&page_size=${pageSize}&sort=popularity&sort-dir=desc`,
      );
      if (!apiRes.ok) throw new Error(`TLE API HTTP ${apiRes.status}`);
      const data = await apiRes.json();

      const lines = [];
      for (const sat of data.member || []) {
        if (sat.name && sat.line1 && sat.line2) lines.push(sat.name, sat.line1, sat.line2);
      }
      tleText = lines.join('\n');
    } catch (primaryErr) {
      console.warn('[SAT] Primary TLE API failed, trying CelesTrak fallback:', primaryErr && primaryErr.message ? primaryErr.message : primaryErr);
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

    cache.set(cacheKey, tleText, 7200);
    return res.type('text/plain').send(tleText);
  } catch (err) {
    console.error('Satellites error:', err && err.message ? err.message : err);
    return res.status(500).json({ error: err && err.message ? err.message : 'Unknown error' });
  }
});

const SYDNEY_BBOX = { south: -33.875, west: 151.195, north: -33.855, east: 151.22 };

function bboxOverlapsSydney(south, west, north, east) {
  return !(east < SYDNEY_BBOX.west || west > SYDNEY_BBOX.east || north < SYDNEY_BBOX.south || south > SYDNEY_BBOX.north);
}

function filterRoadsByBbox(roads, south, west, north, east) {
  return roads.filter((road) =>
    Array.isArray(road.geometry) && road.geometry.some((pt) => pt.lat >= south && pt.lat <= north && pt.lon >= west && pt.lon <= east),
  );
}

function calculateLineLength(geometry) {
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
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    distance += R * c;
  }
  return distance;
}

async function fetchFromOverpass(bbox) {
  const query = `
[out:json][timeout:10];
way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential)$"]
  (${bbox.south},${bbox.west},${bbox.north},${bbox.east});
out geom;
`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  const OVERPASS_SERVERS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  let overpassData;
  let lastErr;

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

      overpassData = await overpassRes.json();
      break;
    } catch (fetchErr) {
      clearTimeout(timeoutId);
      if (fetchErr && fetchErr.name === 'AbortError') throw new Error('Overpass API request timeout (15s)');
      lastErr = fetchErr;
      continue;
    }
  }

  if (!overpassData) throw (lastErr || new Error('All Overpass servers failed'));

  return (overpassData.elements || [])
    .filter((el) => el.type === 'way' && el.geometry)
    .map((way) => ({
      id: `way:${way.id}`,
      name: way.tags && way.tags.name ? way.tags.name : 'Unnamed',
      highway: way.tags && way.tags.highway ? way.tags.highway : 'unknown',
      maxspeed: parseInt((way.tags && way.tags.maxspeed) || '50', 10),
      geometry: way.geometry.map((pt) => ({ lat: pt.lat, lon: pt.lon })),
      length_meters: calculateLineLength(way.geometry),
    }));
}

app.get('/api/traffic/roads', async (req, res) => {
  try {
    const { south, west, north, east } = req.query;
    if (!south || !west || !north || !east) {
      return res.status(400).json({ error: 'Missing bbox params: south, west, north, east' });
    }

    const bbox = { south: parseFloat(south), west: parseFloat(west), north: parseFloat(north), east: parseFloat(east) };
    const cacheKey = `traffic-roads:${south},${west},${north},${east}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json({ roads: cached, cached: true, source: 'cache' });

    try {
      const roads = await fetchFromOverpass(bbox);
      if (roads && roads.length > 0) {
        cache.set(cacheKey, roads, 86400);
        return res.json({ roads, cached: false, source: 'overpass' });
      }
    } catch (overpassErr) {
      console.warn('[TRAFFIC] Overpass failed, falling back to static data:', overpassErr && overpassErr.message ? overpassErr.message : overpassErr);
    }

    if (bboxOverlapsSydney(bbox.south, bbox.west, bbox.north, bbox.east)) {
      const filtered = filterRoadsByBbox(SYDNEY_ROADS, bbox.south, bbox.west, bbox.north, bbox.east);
      cache.set(cacheKey, filtered, 86400);
      return res.json({ roads: filtered, cached: false, source: 'static-sydney' });
    }

    return res.json({ roads: [], cached: false, source: 'none' });
  } catch (err) {
    console.error('[TRAFFIC] Error fetching roads:', err && err.message ? err.message : err);
    return res.status(500).json({ error: err && err.message ? err.message : 'Unknown error' });
  }
});

function parseTflCameras(data) {
  return (data || [])
    .filter((cam) => cam.placeType === 'JamCam')
    .map((cam) => {
      const props = {};
      (cam.additionalProperties || []).forEach((p) => {
        props[p.key] = p.value;
      });
      return {
        id: `tfl-${cam.id}`,
        name: cam.commonName || 'Unknown',
        source: 'tfl',
        country: 'GB',
        countryName: 'United Kingdom',
        region: 'London',
        latitude: cam.lat,
        longitude: cam.lon,
        imageUrl: props.imageUrl || '',
        videoUrl: props.videoUrl || '',
        available: props.available === 'true',
        viewDirection: props.view || '',
        lastUpdated: new Date().toISOString(),
      };
    })
    .filter((c) => c.latitude && c.longitude && c.imageUrl);
}

function parseAustinCameras(data) {
  return (data || [])
    .filter((cam) => cam.location && cam.camera_status === 'TURNED_ON')
    .map((cam) => ({
      id: `austin-${cam.camera_id}`,
      name: (cam.location_name || 'Unknown').trim(),
      source: 'austin',
      country: 'US',
      countryName: 'United States',
      region: 'Austin, TX',
      latitude: cam.location.coordinates[1],
      longitude: cam.location.coordinates[0],
      imageUrl: cam.screenshot_address || '',
      available: true,
      lastUpdated: cam.modified_date || new Date().toISOString(),
    }))
    .filter((c) => c.latitude && c.longitude && c.imageUrl);
}

function parseNswCameras(data) {
  return (data.features || []).map((f) => ({
    id: `nsw-${f.id}`,
    name: f.properties && f.properties.title ? f.properties.title : 'Unknown',
    source: 'tfnsw',
    country: 'AU',
    countryName: 'Australia',
    region: (f.properties && f.properties.region) || 'NSW',
    latitude: f.geometry && f.geometry.coordinates ? f.geometry.coordinates[1] : undefined,
    longitude: f.geometry && f.geometry.coordinates ? f.geometry.coordinates[0] : undefined,
    imageUrl: (f.properties && f.properties.href) || '',
    available: true,
    viewDirection: (f.properties && f.properties.direction) || '',
    lastUpdated: new Date().toISOString(),
  }));
}

app.get('/api/cctv', async (req, res) => {
  try {
    const country = req.query.country ? String(req.query.country).toUpperCase() : null;
    const sourceFilter = req.query.source ? String(req.query.source) : null;

    const sources = [
      {
        key: 'cctv-tfl', source: 'tfl', country: 'GB', ttl: 300,
        fetch: async () => {
          const r = await fetch('https://api.tfl.gov.uk/Place/Type/JamCam');
          if (!r.ok) throw new Error(`TfL HTTP ${r.status}`);
          return parseTflCameras(await r.json());
        },
      },
      {
        key: 'cctv-austin', source: 'austin', country: 'US', ttl: 300,
        fetch: async () => {
          const r = await fetch('https://data.austintexas.gov/resource/b4k4-adkb.json?$limit=2000');
          if (!r.ok) throw new Error(`Austin HTTP ${r.status}`);
          return parseAustinCameras(await r.json());
        },
      },
      {
        key: 'cctv-nsw', source: 'tfnsw', country: 'AU', ttl: 300,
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
      if (country && s.country !== country) return false;
      return true;
    });

    const results = await Promise.allSettled(activeSources.map(async (s) => {
      const cached = cache.get(s.key);
      if (cached) return cached;
      const data = await s.fetch();
      cache.set(s.key, data, s.ttl);
      return data;
    }));

    let cameras = [];
    for (const result of results) {
      if (result.status === 'fulfilled') cameras = cameras.concat(result.value);
    }

    const onlineCameras = cameras.filter((c) => c.available !== false);

    return res.json({
      cameras,
      meta: {
        totalCameras: cameras.length,
        onlineCameras: onlineCameras.length,
        sources: [...new Set(cameras.map((c) => c.source))],
        countries: [...new Set(cameras.map((c) => c.country))],
        lastUpdated: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error('[CCTV] Error:', err && err.message ? err.message : err);
    return res.status(500).json({ error: err && err.message ? err.message : 'Unknown error' });
  }
});

app.get('/api/cctv/image', async (req, res) => {
  try {
    const imageUrl = req.query.url;
    if (!imageUrl) return res.status(400).json({ error: 'Missing url param' });

    const imgRes = await fetch(String(imageUrl), {
      headers: {
        'User-Agent': 'WorldView-CCTV/1.0',
        Accept: 'image/*',
      },
    });

    if (!imgRes.ok) return res.status(imgRes.status).json({ error: `Upstream HTTP ${imgRes.status}` });

    const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
    res.set({
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=60',
      'Access-Control-Allow-Origin': '*',
    });

    const buffer = Buffer.from(await imgRes.arrayBuffer());
    return res.send(buffer);
  } catch (err) {
    console.error('[CCTV-IMG] Proxy error:', err && err.message ? err.message : err);
    return res.status(500).json({ error: err && err.message ? err.message : 'Unknown error' });
  }
});

app.get('/api/geolocation', async (req, res) => {
  try {
    const forwarded = req.headers['x-forwarded-for'];
    const firstForwarded = Array.isArray(forwarded) ? forwarded[0] : (forwarded || '');
    const rawIp = String(firstForwarded).split(',')[0].trim() || req.ip || '';
    const isLocal = /^(::1|127\.|::ffff:127\.|0\.0\.0\.0|localhost)/.test(rawIp);
    const ipParam = isLocal ? '' : rawIp;

    const apiRes = await fetch(`http://ip-api.com/json/${ipParam}`);
    const data = await apiRes.json();

    if (data.status !== 'success') {
      return res.status(502).json({ success: false, error: data.message || 'IP geolocation failed' });
    }

    return res.json({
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
    console.error('[GEO] IP geolocation error:', err && err.message ? err.message : err);
    return res.status(500).json({ success: false, error: err && err.message ? err.message : 'Unknown error' });
  }
});

async function collectAISBurst(apiKey, durationMs) {
  const vessels = new Map();

  return new Promise((resolve, reject) => {
    let ws;
    const timeout = setTimeout(() => {
      try { ws.close(); } catch { /* no-op */ }
      resolve(Array.from(vessels.values()));
    }, durationMs);

    try {
      ws = new WsClient('wss://stream.aisstream.io/v0/stream');
    } catch (err) {
      clearTimeout(timeout);
      reject(err);
      return;
    }

    ws.on('open', () => {
      ws.send(JSON.stringify({
        APIKey: apiKey,
        BoundingBoxes: [[[-90, -180], [90, 180]]],
        FilterMessageTypes: ['PositionReport', 'ShipStaticData'],
      }));
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        const meta = msg.MetaData;
        if (!meta) return;
        const mmsi = String(meta.MMSI);

        if (msg.MessageType === 'PositionReport') {
          const pos = msg.Message && msg.Message.PositionReport;
          if (!pos) return;
          const existing = vessels.get(mmsi) || {};
          vessels.set(mmsi, {
            ...existing,
            mmsi,
            name: (meta.ShipName || existing.name || '').trim(),
            latitude: pos.Latitude,
            longitude: pos.Longitude,
            heading: pos.TrueHeading === 511 ? null : pos.TrueHeading,
            cog: pos.Cog >= 360 ? null : pos.Cog,
            sog: pos.Sog,
            navStatus: pos.NavigationalStatus ?? null,
            timestamp: meta.time_utc || new Date().toISOString(),
            shipType: existing.shipType ?? null,
            destination: existing.destination ?? null,
            imo: existing.imo ?? null,
            callSign: existing.callSign ?? null,
            length: existing.length ?? null,
            width: existing.width ?? null,
            country: meta.country ?? existing.country ?? null,
            countryCode: meta.country_code ?? existing.countryCode ?? null,
          });
        } else if (msg.MessageType === 'ShipStaticData') {
          const stat = msg.Message && msg.Message.ShipStaticData;
          if (!stat) return;
          const existing = vessels.get(mmsi) || {};
          vessels.set(mmsi, {
            ...existing,
            mmsi,
            name: (meta.ShipName || stat.Name || existing.name || '').trim(),
            shipType: stat.Type ?? existing.shipType ?? null,
            destination: (stat.Destination || '').trim() || existing.destination || null,
            imo: stat.ImoNumber ?? existing.imo ?? null,
            callSign: (stat.CallSign || '').trim() || existing.callSign || null,
            length: stat.Dimension && stat.Dimension.A && stat.Dimension.B ? stat.Dimension.A + stat.Dimension.B : existing.length ?? null,
            width: stat.Dimension && stat.Dimension.C && stat.Dimension.D ? stat.Dimension.C + stat.Dimension.D : existing.width ?? null,
            country: meta.country ?? existing.country ?? null,
            countryCode: meta.country_code ?? existing.countryCode ?? null,
            latitude: existing.latitude,
            longitude: existing.longitude,
            heading: existing.heading,
            cog: existing.cog,
            sog: existing.sog,
            navStatus: existing.navStatus,
            timestamp: existing.timestamp,
          });
        }
      } catch {
        // ignore malformed payloads
      }
    });

    ws.on('error', () => {
      clearTimeout(timeout);
      resolve(Array.from(vessels.values()));
    });

    ws.on('close', () => {
      clearTimeout(timeout);
      resolve(Array.from(vessels.values()));
    });
  });
}

app.get('/api/ships', async (req, res) => {
  try {
    const wantMoving = req.query.moving === '1';
    const cacheKey = wantMoving ? 'ships-moving' : 'ships-all';

    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    let allVessels = cache.get('ships-all');
    if (!allVessels) {
      const apiKey = process.env.AISSTREAM_API_KEY;
      if (!apiKey) return res.status(503).json({ error: 'AISSTREAM_API_KEY not configured' });

      const raw = await collectAISBurst(apiKey, 20000);
      allVessels = raw.filter(
        (v) => v.latitude != null && v.longitude != null && v.latitude !== 0 && v.longitude !== 0 && Math.abs(v.latitude) <= 90 && Math.abs(v.longitude) <= 180,
      );
      cache.set('ships-all', allVessels, 60);
    }

    const STATIONARY_NAV = new Set([1, 5, 6]);
    const movingVessels = allVessels.filter((v) => v.sog > 0.5 && !STATIONARY_NAV.has(v.navStatus));
    cache.set('ships-moving', movingVessels, 60);

    return res.json(wantMoving ? movingVessels : allVessels);
  } catch (err) {
    console.error('[SHIPS] Error:', err && err.message ? err.message : err);
    return res.status(500).json({ error: err && err.message ? err.message : 'Unknown error' });
  }
});

let lastFlightFetchTime = 0;
const FLIGHT_MIN_INTERVAL = 15000;

const FR24_ZONES = [
  { name: 'europe', bounds: '72,35,-15,45' },
  { name: 'north_america', bounds: '72,15,-170,-50' },
  { name: 'south_america', bounds: '15,-60,-90,-30' },
  { name: 'middle_east', bounds: '45,10,25,65' },
  { name: 'asia_east', bounds: '55,5,65,150' },
  { name: 'oceania', bounds: '5,-50,100,180' },
  { name: 'africa', bounds: '38,-40,-20,55' },
];

async function fetchFR24Zone(bounds) {
  const url = `https://data-cloud.flightradar24.com/zones/fcgi/feed.js?bounds=${bounds}&faa=1&satellite=1&mlat=1&flarm=1&adsb=1&gnd=0&air=1&vehicles=0&estimated=0&maxage=14400&gliders=0&stats=0&limit=1500`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; WorldView/1.0)',
      Accept: 'application/json',
    },
  });
  if (!res.ok) throw new Error(`FR24 HTTP ${res.status}`);
  return res.json();
}

function parseFR24Aircraft(id, arr) {
  if (!Array.isArray(arr) || arr.length < 15) return null;
  const lat = arr[1];
  const lon = arr[2];
  if (lat == null || lon == null || lat === 0 || lon === 0) return null;

  const icao24 = (arr[0] || '').toLowerCase();
  if (!icao24) return null;

  const altFeet = arr[4] ?? 0;
  return {
    icao24,
    callsign: (arr[13] || '').trim(),
    registration: arr[9] || '',
    aircraftType: arr[8] || '',
    description: '',
    operator: arr[18] || '',
    country: '',
    latitude: lat,
    longitude: lon,
    altitude: altFeet * 0.3048,
    altitudeFeet: altFeet,
    onGround: altFeet <= 0,
    velocity: arr[5] != null ? arr[5] * 0.514444 : null,
    velocityKnots: arr[5] ?? null,
    heading: arr[3] ?? null,
    verticalRate: arr[15] != null ? arr[15] * 0.00508 : null,
    squawk: arr[6] || '',
    category: '',
    originAirport: arr[11] || '',
    destAirport: arr[12] || '',
    airline: arr[18] || '',
  };
}

app.get('/api/flights', async (_req, res) => {
  try {
    const cacheKey = 'flights-global';
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const now = Date.now();
    if (now - lastFlightFetchTime < FLIGHT_MIN_INTERVAL) {
      const stale = cache.get(cacheKey);
      return res.json(stale || []);
    }
    lastFlightFetchTime = now;

    let flights = [];

    try {
      const zoneResults = await Promise.allSettled(FR24_ZONES.map((z) => fetchFR24Zone(z.bounds)));
      const seen = new Set();

      for (const result of zoneResults) {
        if (result.status !== 'fulfilled') continue;
        const data = result.value;
        for (const [key, value] of Object.entries(data)) {
          if (key === 'full_count' || key === 'version' || key === 'stats') continue;
          if (seen.has(key)) continue;
          seen.add(key);
          const flight = parseFR24Aircraft(key, value);
          if (flight && !flight.onGround) flights.push(flight);
        }
      }
    } catch (fr24Err) {
      console.warn('[FLT] FR24 failed, trying adsb.fi fallback:', fr24Err && fr24Err.message ? fr24Err.message : fr24Err);
      try {
        const adsbRes = await fetch('https://opendata.adsb.fi/api/v2/lat/0/lon/0/dist/250');
        if (!adsbRes.ok) throw new Error(`adsb.fi HTTP ${adsbRes.status}`);
        const adsbData = await adsbRes.json();

        flights = (adsbData.aircraft || [])
          .filter((a) => a.lat != null && a.lon != null)
          .map((a) => ({
            icao24: a.hex || '',
            callsign: (a.flight || '').trim(),
            registration: a.r || '',
            aircraftType: a.t || '',
            description: a.desc || '',
            operator: a.ownOp || '',
            country: '',
            latitude: a.lat,
            longitude: a.lon,
            altitude: a.alt_baro === 'ground' ? 0 : (a.alt_baro ?? 0) * 0.3048,
            altitudeFeet: a.alt_baro === 'ground' ? 0 : (a.alt_baro ?? 0),
            onGround: a.alt_baro === 'ground',
            velocity: a.gs != null ? a.gs * 0.514444 : null,
            velocityKnots: a.gs ?? null,
            heading: a.track ?? a.mag_heading ?? null,
            verticalRate: a.baro_rate != null ? a.baro_rate * 0.00508 : null,
            squawk: a.squawk || '',
            category: a.category || '',
            originAirport: '',
            destAirport: '',
            airline: '',
          }));
      } catch (adsbErr) {
        console.error('[FLT] adsb.fi fallback also failed:', adsbErr && adsbErr.message ? adsbErr.message : adsbErr);
      }
    }

    cache.set(cacheKey, flights, 30);
    return res.json(flights);
  } catch (err) {
    console.error('Flights error:', err && err.message ? err.message : err);
    return res.status(500).json({ error: err && err.message ? err.message : 'Unknown error' });
  }
});

app.get('/api/flights/live', async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat) || 0;
    const lon = parseFloat(req.query.lon) || 0;
    const dist = Math.min(parseInt(req.query.dist, 10) || 250, 250);

    const cacheKey = `flights-live-${lat.toFixed(1)}-${lon.toFixed(1)}-${dist}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const adsbUrl = `https://opendata.adsb.fi/api/v2/lat/${lat.toFixed(4)}/lon/${lon.toFixed(4)}/dist/${dist}`;
    const adsbRes = await fetch(adsbUrl, {
      headers: {
        'User-Agent': 'WorldView-Tracker/1.0 (educational project)',
        Accept: 'application/json',
      },
    });

    if (!adsbRes.ok) throw new Error(`adsb.fi HTTP ${adsbRes.status}`);
    const adsbData = await adsbRes.json();

    const flights = (adsbData.aircraft || [])
      .filter((a) => a.lat != null && a.lon != null && a.alt_baro !== 'ground')
      .map((a) => ({
        icao24: (a.hex || '').toLowerCase(),
        callsign: (a.flight || '').trim(),
        registration: a.r || '',
        aircraftType: a.t || '',
        description: a.desc || '',
        operator: a.ownOp || '',
        country: '',
        latitude: a.lat,
        longitude: a.lon,
        altitude: (a.alt_baro ?? 0) * 0.3048,
        altitudeFeet: a.alt_baro ?? 0,
        onGround: a.alt_baro === 'ground' || a.alt_baro === 0,
        velocity: a.gs != null ? a.gs * 0.514444 : null,
        velocityKnots: a.gs ?? null,
        heading: a.track ?? a.mag_heading ?? null,
        verticalRate: a.baro_rate != null ? a.baro_rate * 0.00508 : null,
        squawk: a.squawk || '',
        category: a.category || '',
        originAirport: '',
        destAirport: '',
        airline: '',
      }));

    cache.set(cacheKey, flights, 4);
    return res.json(flights);
  } catch (err) {
    console.warn('[FLT-LIVE] adsb.fi error (returning empty):', err && err.message ? err.message : err);
    return res.json([]);
  }
});

app.get('/api/health', (_req, res) => {
  return res.json({
    status: 'ok',
    uptime: process.uptime(),
    cache: cache.getStats(),
  });
});

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

let flightPollingInterval = null;

wss.on('connection', (ws) => {
  ws.on('message', (msg) => {
    try {
      const data = JSON.parse(msg.toString());
      if (data.type === 'subscribe-flights' && data.bbox) startFlightPolling(data.bbox);
    } catch {
      // ignore malformed messages
    }
  });

  ws.on('close', () => {
    if (wss.clients.size === 0 && flightPollingInterval) {
      clearInterval(flightPollingInterval);
      flightPollingInterval = null;
    }
  });
});

async function startFlightPolling(bbox) {
  if (flightPollingInterval) clearInterval(flightPollingInterval);

  const poll = async () => {
    try {
      const token = await getOpenSkyToken();
      const params = new URLSearchParams({
        lamin: String(bbox.south),
        lomin: String(bbox.west),
        lamax: String(bbox.north),
        lomax: String(bbox.east),
      });

      const apiRes = await fetch(`https://opensky-network.org/api/states/all?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!apiRes.ok) return;
      const data = await apiRes.json();

      const flights = (data.states || []).map((s) => ({
        icao24: s[0],
        callsign: (s[1] || '').trim(),
        country: s[2],
        longitude: s[5],
        latitude: s[6],
        altitude: s[7],
        onGround: s[8],
        velocity: s[9],
        heading: s[10],
        verticalRate: s[11],
      }));

      const payload = JSON.stringify({ type: 'flights', data: flights, time: Date.now() });
      for (const client of wss.clients) {
        if (client.readyState === 1) client.send(payload);
      }
    } catch (err) {
      console.error('[WS] Flight poll error:', err && err.message ? err.message : err);
    }
  };

  await poll();
  flightPollingInterval = setInterval(poll, 10000);
}

module.exports = { app, server };

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`\nWorldView proxy server listening on http://localhost:${PORT}`);
    console.log(`WebSocket: ws://localhost:${PORT}/ws\n`);
  });
}

