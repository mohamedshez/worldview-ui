# WorldView Proxy Server

Standalone Express proxy used to aggregate external APIs for flights, satellites, ships, traffic, CCTV, and geolocation.

## Run

```bash
npm install
npm run proxy
```

Server defaults to `http://localhost:3001`.

## Key Endpoints

- `GET /api/flights`
- `GET /api/flights/live?lat=<lat>&lon=<lon>&dist=<nm>`
- `GET /api/satellites?group=stations`
- `GET /api/ships?moving=1`
- `GET /api/traffic/roads?south=<>&west=<>&north=<>&east=<>`
- `GET /api/cctv`
- `GET /api/cctv/image?url=<encoded-url>`
- `GET /api/geolocation`
- `GET /api/health`
- `WS /ws`

## Environment Variables

Create `server/.env` and set values as needed:

- `PORT=3001`
- `OPENSKY_CLIENT_ID=`
- `OPENSKY_CLIENT_SECRET=`
- `AISSTREAM_API_KEY=`
- `NSW_TRANSPORT_API_KEY=`

## Notes

- This server is separate from Next.js route handlers in `app/api/*`.
- If your frontend should use this proxy directly, configure base URLs or rewrites accordingly.

