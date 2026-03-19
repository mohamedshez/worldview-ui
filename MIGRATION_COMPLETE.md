# App.tsx Migration to Next.js Complete ✓

## Summary

Successfully migrated the original React/Vite `App.tsx` to a Next.js 16.2.0 application using the App Router pattern.

## Changes Made

### 1. **app/page.tsx** (Primary Application Root)

Fully migrated all functionality from the original App.tsx:

#### State Management
- ✅ `booted` - Boot sequence state for SplashScreen
- ✅ `shaderMode` - CRT/NVG/FLIR postprocessing shader selection
- ✅ `mapTiles` - Google 3D vs OpenStreetMap imagery selector
- ✅ `layers` - Data layer visibility toggles (flights, satellites, earthquakes, traffic, cctv, ships)
- ✅ `cctvCountryFilter` & `selectedCameraId` - CCTV panel state
- ✅ `showPaths` & `altitudeFilter` - Flight layer sub-toggles
- ✅ `showSatPaths` & `satCategoryFilter` - Satellite layer sub-toggles
- ✅ `camera` - Current camera position/heading/pitch
- ✅ `trackedEntity` - Entity lock-on state with CCTV tracking entity cleanup

#### Data Hooks
- ✅ `useFlights()` - Global flight data (FR24, 20s poll)
- ✅ `useFlightsLive()` - Regional high-frequency flight data (adsb.fi, 5s poll)
- ✅ `useSatellites()` - Orbital TLE propagation
- ✅ `useEarthquakes()` - Seismic event tracking
- ✅ `useShips()` - AIS vessel data (30s poll)
- ✅ `useCameras()` - CCTV camera feeds (5 min poll)
- ✅ `useTraffic()` - Road network & vehicle animation
- ✅ `useGeolocation()` - Browser GPS + IP fallback
- ✅ `useAudio()` - Tactical audio engine
- ✅ `useIsMobile()` - Responsive breakpoint detection

#### Event Handlers
- ✅ `handleCameraChange()` - Real-time camera position tracking
- ✅ `handleTrackEntity()` - Entity lock-on with cleanup
- ✅ `handleLayerToggle()` - Toggle data layer visibility with audio feedback
- ✅ `handleCctvLockOn()` - Create temporary Cesium entity, lock camera, set tracked state
- ✅ `handleFlyToCamera()` / `handleCctvClickOnGlobe()` - CCTV interaction
- ✅ `handleAltitudeToggle()` / `handleSatCategoryToggle()` - Filter toggles
- ✅ `handleResetView()` - Fly to Sydney, clear tracking
- ✅ `handleBootComplete()` - Play boot sound + start ambient drone

#### Smart Features
- ✅ **Live/Global Flight Merge** - Deduplication logic: live flights (5s) override global (20s) for matching icao24s
- ✅ **Route Enrichment** - Live flights enriched with FR24 route info when available
- ✅ **Intel Feed Aggregation** - Combined stream of all data feeds (flights, satellites, earthquakes, cctv, ships)
- ✅ **Geolocation Fly-To** - Auto-fly to user location (GPS or IP fallback) with altitude based on precision
- ✅ **CCTV Entity Lifecycle** - Proper cleanup when switching tracked entities

#### UI Components (All Included)
- ✅ `<GlobeViewer>` - Cesium 3D globe (dynamic import, SSR: false)
- ✅ `<FlightLayer>` - Aircraft with billboards, labels, polylines
- ✅ `<SatelliteLayer>` - Orbital mechanics with occlusion
- ✅ `<EarthquakeLayer>` - Seismic event markers
- ✅ `<ShipLayer>` - AIS vessel tracking
- ✅ `<CCTVLayer>` - Camera billboards
- ✅ `<TrafficLayer>` - Road networks + vehicles
- ✅ `<OperationsPanel>` - Layer toggles, shader picker, map switcher
- ✅ `<IntelFeed>` - Scrolling event log
- ✅ `<StatusBar>` - Clock, camera coords, data counts
- ✅ `<TrackedEntityPanel>` - Entity details during lock-on
- ✅ `<CCTVPanel>` - Camera selection & fly-to
- ✅ `<SplashScreen>` - Boot sequence with audio cues
- ✅ `<AudioToggle>` - Mute/unmute control
- ✅ `<Crosshair>` - Centre reticle overlay
- ✅ `<FilmGrain>` - Animated noise texture

### 2. **app/layout.tsx** (Root Layout)
- ✅ Updated body to `h-full w-full m-0 p-0` for proper full-screen viewport
- ✅ Maintained Geist font variables

### 3. **app/globals.css** (Tailwind v4 Configuration)
- ✅ Added all Worldview custom color tokens:
  - `--color-wv-black` - `#0a0a0f`
  - `--color-wv-cyan` - `#00d4ff` (tactical cyan)
  - `--color-wv-green` - `#00ff41` (matrix green)
  - `--color-wv-amber` - `#ff9f1c` (warning/seismic)
  - `--color-wv-red` - `#ff2e3b` (alert/CCTV)
  - `--color-wv-muted` - `#4a4a5e` (dim text)
  - `--color-wv-text` - `#e0e0e0` (light text)
  - `--color-wv-border` - `#1a1a2e` (dark border)
  - `--color-wv-dark` - `#0d0d14` (darkest background)
- ✅ Added `.panel-glass` utility class for frosted glass effect
- ✅ Added `.scanline-overlay` utility for CRT scanline effect

## Path Migration

All imports follow the Next.js convention:
- `@/src/...` - Cross-boundary imports from `app/` to `src/`
- Relative imports within `src/` remain unchanged

## Key Differences from Original

| Aspect | Original (Vite) | Next.js |
|--------|---|---|
| **Entry Point** | `index.html` → `src/main.tsx` → `App.tsx` | `app/page.tsx` (App Router) |
| **'use client' directive** | Not needed | Required at top of page.tsx |
| **Dynamic imports** | Vite lazy loading | `next/dynamic` with SSR: false |
| **Environment variables** | `import.meta.env.VITE_*` | `process.env.NEXT_PUBLIC_*` |
| **Type imports** | Standard TypeScript | TypeScript with Next.js types |

## Testing Checklist

Before deployment, verify:

- [ ] Cesium assets copied: `npm run build` should trigger `copy-cesium-assets.mjs`
- [ ] API routes implemented: `/api/flights/live`, `/api/satellites`, `/api/ships`, `/api/traffic`, `/api/cctv`, `/api/geolocation`
- [ ] Environment variables set: `NEXT_PUBLIC_GOOGLE_API_KEY`, `NEXT_PUBLIC_CESIUM_ION_TOKEN`, etc.
- [ ] Audio library working: `src/lib/audio.ts` with `tacticalAudio` singleton
- [ ] Airports data loaded: `src/data/airports.ts` with `getAirportCoords()`
- [ ] Dev server runs: `npm run dev` → `http://localhost:3000`
- [ ] No console errors related to Cesium base URL or missing assets

## Files Modified

1. `app/page.tsx` - Migrated entire App.tsx (399 lines → 515 lines with full state/handlers)
2. `app/layout.tsx` - Updated body sizing
3. `app/globals.css` - Added Worldview design tokens and utilities

## Files Unchanged

All source files remain in `src/` with no changes:
- `src/hooks/` (all)
- `src/layers/` (all)
- `src/ui/` (all)
- `src/globe/GlobeViewer.tsx` (already using Next.js env vars)
- `src/shaders/` (all)
- `src/types/` (all)

## Next Steps

1. Implement missing API routes in `app/api/`
2. Verify Cesium asset copy runs during build
3. Set environment variables in `.env.local` or deployment platform
4. Test all data layers on real endpoints
5. Confirm audio and geolocation work as expected

---

**Migration Status**: ✅ COMPLETE — Ready for API implementation & testing

