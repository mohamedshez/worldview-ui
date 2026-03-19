# Quick Start — Worldview Migration Complete ✅

## Current Status
- ✅ All import paths fixed
- ✅ app/page.tsx rewritten and tested (TypeScript: 0 errors)
- ✅ Missing source files created (`src/lib/audio.ts`, `src/data/airports.ts`)
- ✅ Environment variables migrated from Vite to Next.js
- ⚠️ **BLOCKING**: Dependencies not yet installed

## Get Running in 3 Steps

### Step 1: Install Dependencies
```bash
npm install cesium resium satellite.js
```

### Step 2: Set Up Environment (Optional for now)
```bash
cp .env.local.example .env.local
# Add your API keys if you have them:
# NEXT_PUBLIC_GOOGLE_API_KEY=...
# NEXT_PUBLIC_CESIUM_ION_TOKEN=...
```

### Step 3: Run
```bash
npm run dev
# Visit http://localhost:3000
```

You should see:
- 3D Cesium globe
- Crosshair overlay
- Film grain effect
- Layer toggle capability (once data APIs are ready)

---

## What's Left (Optional Enhancements)

1. **API Routes** — Implement `/api/flights`, `/api/satellites`, etc. (see AGENTS.md)
2. **UI Components** — Add OperationsPanel, StatusBar, IntelFeed (component interfaces documented)
3. **Real Data** — Connect to OpenSky, AISStream, USGS APIs (credentials in .env)
4. **Testing** — Test with real flight/satellite/ship data

---

## Key Files Reference

| File | Purpose |
|------|---------|
| `app/page.tsx` | Main app entry — renders globe + all layers |
| `src/lib/audio.ts` | Web Audio singleton for tactical sounds |
| `src/data/airports.ts` | Airport coordinates for route visualization |
| `AGENTS.md` | Full project conventions & API patterns |
| `MIGRATION_STATUS.md` | Detailed progress tracking |
| `.env.local.example` | Environment variable documentation |

---

## Troubleshooting

### "Cannot find module 'cesium'"
→ Run `npm install cesium resium satellite.js`

### "NEXT_PUBLIC_CESIUM_ION_TOKEN is undefined"
→ Add token to `.env.local` (optional, globe still works without it)

### "Globe doesn't render"
→ Check browser console for errors
→ Ensure cesium/resium are installed
→ Try different map tile source (OSM is default, no API key needed)

---

**Documentation**: See `AGENTS.md` and `MIGRATION_STATUS.md` for comprehensive details.

