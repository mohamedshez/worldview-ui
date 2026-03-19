'use client';

import dynamic from 'next/dynamic';
import { useState, useCallback } from 'react';
import type { ShaderMode } from '@/src/shaders/postprocess';
import type { AltitudeBand } from '@/src/layers/FlightLayer';
import type { SatelliteCategory } from '@/src/layers/SatelliteLayer';
import type { TrackedEntityInfo } from '@/src/globe/EntityClickHandler';
import { useFlights } from '@/src/hooks/useFlights';
import { useSatellites } from '@/src/hooks/useSatellites';
import { useEarthquakes } from '@/src/hooks/useEarthquakes';
import { useShips } from '@/src/hooks/useShips';
import { useCameras } from '@/src/hooks/useCameras';
import { useTraffic } from '@/src/hooks/useTraffic';
import { useIsMobile } from '@/src/hooks/useIsMobile';
import FlightLayer from '@/src/layers/FlightLayer';
import SatelliteLayer from '@/src/layers/SatelliteLayer';
import EarthquakeLayer from '@/src/layers/EarthquakeLayer';
import ShipLayer from '@/src/layers/ShipLayer';
import CCTVLayer from '@/src/layers/CCTVLayer';
import TrafficLayer from '@/src/layers/TrafficLayer';
import Crosshair from '@/src/ui/Crosshair';
import FilmGrain from '@/src/ui/FilmGrain';

// Dynamically import Cesium globe to avoid SSR issues (Cesium requires window object)
const GlobeViewer = dynamic(
  () => import('@/src/globe/GlobeViewer'),
  { ssr: false, loading: () => <div className="w-full h-full bg-wv-black" /> }
);

export default function Home() {
  // UI state
  const [shaderMode, setShaderMode] = useState<ShaderMode>('none');
  const [mapTiles, setMapTiles] = useState<'google' | 'osm'>('osm');
  const isMobile = useIsMobile();

  // Layer visibility toggles
  const [layers, setLayers] = useState({
    flights: true,
    satellites: true,
    earthquakes: true,
    traffic: true,
    cctv: true,
    ships: true,
  });

  // Flight layer filters
  const [showPaths, setShowPaths] = useState(false);
  const [altitudeFilter, setAltitudeFilter] = useState<Record<AltitudeBand, boolean>>({
    low: true,
    mid: true,
    high: true,
    cruise: true,
    ground: false,
  });

  // Satellite layer filters
  const [showSatPaths, setShowSatPaths] = useState(true);
  const [satCategoryFilter, setSatCategoryFilter] = useState<Record<SatelliteCategory, boolean>>({
    iss: true,
    other: true,
  });

  // Tracked entity
  const [trackedEntity, setTrackedEntity] = useState<TrackedEntityInfo | null>(null);

  // Camera state for status bar
  const [cameraState, setCameraState] = useState({
    latitude: -33.8688,
    longitude: 151.2093,
    altitude: 20_000_000,
    heading: 0,
    pitch: -90,
  });

  // Data hooks (enable based on layer visibility)
  const { flights } = useFlights(layers.flights);
  const { satellites } = useSatellites(layers.satellites);
  const { earthquakes } = useEarthquakes(layers.earthquakes);
  const { ships } = useShips(layers.ships);
  const { cameras } = useCameras(layers.cctv);
  const { roads: trafficRoads, vehicles: trafficVehicles } = useTraffic(
    layers.traffic,
    cameraState.latitude,
    cameraState.longitude,
    cameraState.altitude
  );

  // Handlers
  const handleLayerToggle = useCallback((layer: keyof typeof layers) => {
    setLayers(prev => ({ ...prev, [layer]: !prev[layer] }));
  }, []);

  const handleAltitudeToggle = useCallback((band: AltitudeBand) => {
    setAltitudeFilter(prev => ({ ...prev, [band]: !prev[band] }));
  }, []);

  const handleSatCategoryToggle = useCallback((category: SatelliteCategory) => {
    setSatCategoryFilter(prev => ({ ...prev, [category]: !prev[category] }));
  }, []);

  const handleCameraChange = useCallback(
    (lat: number, lon: number, alt: number, heading: number, pitch: number) => {
      setCameraState({ latitude: lat, longitude: lon, altitude: alt, heading, pitch });
    },
    []
  );

  const handleTrackEntity = useCallback((info: TrackedEntityInfo | null) => {
    setTrackedEntity(info);
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-wv-black">
      {/* 3D Globe Viewer */}
      <GlobeViewer
        shaderMode={shaderMode}
        mapTiles={mapTiles}
        onCameraChange={handleCameraChange}
        onTrackEntity={handleTrackEntity}
      >
        {/* Layer components render inside the Cesium Viewer */}
        {layers.flights && (
          <FlightLayer
            flights={flights || []}
            visible={layers.flights}
            showPaths={showPaths}
            altitudeFilter={altitudeFilter}
            isTracking={!!trackedEntity}
          />
        )}
        {layers.satellites && (
          <SatelliteLayer
            satellites={satellites || []}
            visible={layers.satellites}
            showPaths={showSatPaths}
            categoryFilter={satCategoryFilter}
          />
        )}
        {layers.earthquakes && (
          <EarthquakeLayer
            earthquakes={earthquakes || []}
            visible={layers.earthquakes}
            isTracking={!!trackedEntity}
          />
        )}
        {layers.ships && (
          <ShipLayer
            ships={ships || []}
            visible={layers.ships}
            isTracking={!!trackedEntity}
          />
        )}
        {layers.cctv && (
          <CCTVLayer
            cameras={cameras || []}
            visible={layers.cctv}
            selectedCameraId={null}
          />
        )}
        {layers.traffic && (
          <TrafficLayer
            roads={trafficRoads || []}
            vehicles={trafficVehicles || []}
            visible={layers.traffic}
            showRoads={true}
            showVehicles={true}
          />
        )}
      </GlobeViewer>

      {/* Basic HUD overlay elements */}
      {/* Crosshair (centre reticle) */}
      <Crosshair />

      {/* Film grain effect */}
      <FilmGrain />
    </main>
  );
}