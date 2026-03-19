import { useCallback, useEffect, useRef } from 'react';
import {
  Viewer as CesiumViewer,
  Cartesian3,
  Color,
  Ion,
  Math as CesiumMath,
  PostProcessStage,
  GoogleMaps,
  OpenStreetMapImageryProvider,
  createGooglePhotorealistic3DTileset,
} from 'cesium';
import { Viewer, Globe, Scene, Camera, useCesium } from 'resium';
import EntityClickHandler from './EntityClickHandler';
import type { TrackedEntityInfo } from './EntityClickHandler';
import {
  CRT_SHADER,
  NVG_SHADER,
  FLIR_SHADER,
  SHADER_DEFAULTS,
  type ShaderMode,
} from '../shaders/postprocess';

// Configure API keys from Next.js environment variables
const GOOGLE_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_API_KEY;
if (GOOGLE_API_KEY) {
  GoogleMaps.defaultApiKey = GOOGLE_API_KEY;
}

const CESIUM_ION_TOKEN = process.env.NEXT_PUBLIC_CESIUM_ION_TOKEN;
if (CESIUM_ION_TOKEN) {
  Ion.defaultAccessToken = CESIUM_ION_TOKEN;
}

interface CameraFeed {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  source: string;
  country: string;
  countryName: string;
  region: string;
  available: boolean;
}

interface GlobeViewerProps {
  shaderMode: ShaderMode;
  mapTiles: 'google' | 'osm';
  onCameraChange?: (lat: number, lon: number, alt: number, heading: number, pitch: number) => void;
  onViewerReady?: (viewer: CesiumViewer) => void;
  onTrackEntity?: (info: TrackedEntityInfo | null) => void;
  onCctvClick?: (cameraData: CameraFeed) => void;
  children?: React.ReactNode;
}

// Default camera: Sydney, Australia — zoomed out to see the full globe
const DEFAULT_POSITION = Cartesian3.fromDegrees(151.2093, -33.8688, 20_000_000);
const DEFAULT_HEADING = CesiumMath.toRadians(0);
const DEFAULT_PITCH = CesiumMath.toRadians(-90);

// Stable constants — prevents resium from recreating the Viewer on every render
const CONTEXT_OPTIONS = {
  webgl: {
    alpha: false,
    depth: true,
    stencil: false,
    antialias: true,
    preserveDrawingBuffer: true,
  },
};
const SCENE_BG_COLOR = new Color(0.04, 0.04, 0.04, 1.0);

function formatUnknownError(error: unknown) {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
  }
  if (typeof error === 'object' && error !== null) {
    try {
      return JSON.parse(JSON.stringify(error));
    } catch {
      return { raw: String(error) };
    }
  }
  return { raw: String(error) };
}

/** Apply OpenStreetMap imagery to the viewer as a fallback */
function applyOSM(viewer: CesiumViewer) {
  if (viewer.isDestroyed()) return;
  const osmProvider = new OpenStreetMapImageryProvider({
    url: 'https://tile.openstreetmap.org/',
  });
  viewer.imageryLayers.removeAll();
  viewer.imageryLayers.addImageryProvider(osmProvider);
}

/**
 * Inner component that lives inside <Viewer> so it can use useCesium().
 * Manages PostProcessStage lifecycle safely.
 */
function ShaderManager({ shaderMode }: { shaderMode: ShaderMode }) {
  const { viewer } = useCesium();
  const shaderStageRef = useRef<PostProcessStage | null>(null);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;

    // Remove existing shader
    if (shaderStageRef.current) {
      try {
        viewer.scene.postProcessStages.remove(shaderStageRef.current);
      } catch {
        // Stage may already have been removed if viewer was recreated
      }
      shaderStageRef.current = null;
    }

    if (shaderMode === 'none') return;

    let fragmentShader: string;
    let uniforms: Record<string, unknown>;

    switch (shaderMode) {
      case 'crt':
        fragmentShader = CRT_SHADER;
        uniforms = { ...SHADER_DEFAULTS.crt };
        break;
      case 'nvg':
        fragmentShader = NVG_SHADER;
        uniforms = { ...SHADER_DEFAULTS.nvg };
        break;
      case 'flir':
        fragmentShader = FLIR_SHADER;
        uniforms = { ...SHADER_DEFAULTS.flir };
        break;
      default:
        return;
    }

    const stage = new PostProcessStage({ fragmentShader, uniforms });
    viewer.scene.postProcessStages.add(stage);
    shaderStageRef.current = stage;

    return () => {
      if (shaderStageRef.current && viewer && !viewer.isDestroyed()) {
        try {
          viewer.scene.postProcessStages.remove(shaderStageRef.current);
        } catch {
          // Cleanup best-effort
        }
        shaderStageRef.current = null;
      }
    };
  }, [shaderMode, viewer]);

  return null;
}

export default function GlobeViewer({ shaderMode, mapTiles, onCameraChange, onViewerReady, onTrackEntity, onCctvClick, children }: GlobeViewerProps) {
  const viewerRef = useRef<CesiumViewer | null>(null);
  const google3dTilesetRef = useRef<Awaited<ReturnType<typeof createGooglePhotorealistic3DTileset>> | null>(null);
  const google3dReadyRef = useRef(false);
  const cameraChangedListenerRef = useRef<(() => void) | null>(null);
  const renderErrorListenerRef = useRef<((scene: unknown, error: unknown) => void) | null>(null);

  // Apply Google 3D Tiles on viewer ready
  const handleViewerReady = useCallback(async (viewer: CesiumViewer) => {
    try {
      viewerRef.current = viewer;

      // Remove stale listeners if a new Cesium viewer instance gets mounted.
      if (cameraChangedListenerRef.current) {
        try { viewer.camera.changed.removeEventListener(cameraChangedListenerRef.current); } catch { /* best effort */ }
        cameraChangedListenerRef.current = null;
      }
      if (renderErrorListenerRef.current) {
        try { viewer.scene.renderError.removeEventListener(renderErrorListenerRef.current); } catch { /* best effort */ }
        renderErrorListenerRef.current = null;
      }

      // Configure globe defaults
      const globe = viewer.scene.globe;
      if (globe) {
        globe.baseColor = Color.BLACK;
        globe.depthTestAgainstTerrain = true;
        globe.showGroundAtmosphere = true;
        globe.translucency.enabled = false;
        globe.translucency.frontFaceAlpha = 1.0;
        globe.translucency.backFaceAlpha = 1.0;
      }

      // Capture Cesium render-loop faults with useful diagnostics.
      viewer.scene.rethrowRenderErrors = false;
      const onRenderError = (_scene: unknown, error: unknown) => {
        console.error('[Cesium] renderError details:', formatUnknownError(error));
        if (!viewer.isDestroyed()) {
          viewer.useDefaultRenderLoop = true;
        }
      };
      viewer.scene.renderError.addEventListener(onRenderError);
      renderErrorListenerRef.current = onRenderError;

      // Only attempt Google tiles if mapTiles === 'google'
      if (mapTiles === 'google' && GOOGLE_API_KEY) {
        try {
          // Clear imagery & hide the globe so its black surface doesn't bleed
          // through gaps in the Google 3D tileset
          viewer.imageryLayers.removeAll();
          if (globe) globe.show = false;
          const tileset = await createGooglePhotorealistic3DTileset();
          if (!viewer.isDestroyed()) {
            viewer.scene.primitives.add(tileset);
            google3dTilesetRef.current = tileset;
            google3dReadyRef.current = true;
          }
        } catch (err) {
          console.warn('Google 3D Tiles failed to load — falling back to OSM.', formatUnknownError(err));
          if (globe) globe.show = true;
          applyOSM(viewer);
        }
      } else {
        if (globe) globe.show = true;
        applyOSM(viewer);
      }

      // Fly to default position
      viewer.camera.flyTo({
        destination: DEFAULT_POSITION,
        orientation: {
          heading: DEFAULT_HEADING,
          pitch: DEFAULT_PITCH,
          roll: 0,
        },
        duration: 3,
      });

      // Camera move listener — report position to parent
      const onCameraChanged = () => {
        if (!onCameraChange || viewer.isDestroyed()) return;
        const carto = viewer.camera.positionCartographic;
        onCameraChange(
          CesiumMath.toDegrees(carto.latitude),
          CesiumMath.toDegrees(carto.longitude),
          carto.height,
          CesiumMath.toDegrees(viewer.camera.heading),
          CesiumMath.toDegrees(viewer.camera.pitch),
        );
      };
      viewer.camera.changed.addEventListener(onCameraChanged);
      cameraChangedListenerRef.current = onCameraChanged;

      // Lower the threshold so it fires more frequently
      viewer.camera.percentageChanged = 0.01;

      try {
        onViewerReady?.(viewer);
      } catch (err) {
        console.error('[GlobeViewer] onViewerReady callback failed:', formatUnknownError(err));
      }
    } catch (err) {
      console.error('[GlobeViewer] handleViewerReady failed:', formatUnknownError(err));
    }
  }, [onCameraChange, onViewerReady, mapTiles]);

  // React to mapTiles changes after initial mount
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;

    const globe = viewer.scene.globe;

    if (mapTiles === 'google' && !google3dReadyRef.current && GOOGLE_API_KEY) {
      // Switch to Google 3D Tiles — hide globe & strip OSM imagery
      viewer.imageryLayers.removeAll();
      if (globe) globe.show = false;
      (async () => {
        try {
          const tileset = await createGooglePhotorealistic3DTileset();
          if (!viewer.isDestroyed()) {
            viewer.scene.primitives.add(tileset);
            google3dTilesetRef.current = tileset;
            google3dReadyRef.current = true;
          }
        } catch (err) {
          console.warn('Google 3D Tiles failed, staying on OSM.', err);
          if (globe) globe.show = true;
          applyOSM(viewer);
        }
      })();
    } else if (mapTiles === 'osm') {
      // Remove Google 3D tileset (if present) and switch to OSM
      if (google3dTilesetRef.current) {
        try {
          viewer.scene.primitives.remove(google3dTilesetRef.current);
        } catch { /* already removed */ }
        google3dTilesetRef.current = null;
      }
      google3dReadyRef.current = false;
      if (globe) globe.show = true;
      applyOSM(viewer);
    }
  }, [mapTiles]);

  // Cleanup Cesium listeners and tileset references on unmount.
  useEffect(() => {
    return () => {
      const viewer = viewerRef.current;
      if (!viewer || viewer.isDestroyed()) return;

      if (cameraChangedListenerRef.current) {
        try { viewer.camera.changed.removeEventListener(cameraChangedListenerRef.current); } catch { /* best effort */ }
        cameraChangedListenerRef.current = null;
      }
      if (renderErrorListenerRef.current) {
        try { viewer.scene.renderError.removeEventListener(renderErrorListenerRef.current); } catch { /* best effort */ }
        renderErrorListenerRef.current = null;
      }
      if (google3dTilesetRef.current) {
        try { viewer.scene.primitives.remove(google3dTilesetRef.current); } catch { /* best effort */ }
        google3dTilesetRef.current = null;
      }
    };
  }, []);

  return (
    <Viewer
      full
      ref={(e) => {
        if (e?.cesiumElement && e.cesiumElement !== viewerRef.current) {
          void handleViewerReady(e.cesiumElement).catch((err: unknown) => {
            console.error('[GlobeViewer] viewer init rejected:', formatUnknownError(err));
          });
        }
      }}
      animation={false}
      baseLayerPicker={false}
      baseLayer={undefined}
      shouldAnimate={true}
      fullscreenButton={false}
      geocoder={false}
      homeButton={false}
      infoBox={false}
      navigationHelpButton={false}
      sceneModePicker={false}
      selectionIndicator={false}
      timeline={false}
      orderIndependentTranslucency={false}
      showRenderLoopErrors={false}
      contextOptions={CONTEXT_OPTIONS}
    >
      <Scene backgroundColor={SCENE_BG_COLOR} />
      {/* Globe is always shown so its spherical geometry contributes to the
          depth buffer — this occludes billboards/labels on the far side of
          Earth. When Google 3D Tiles are active they render on top visually,
          but the globe still provides the depth sphere underneath. */}
      <Globe
        enableLighting={true}
        depthTestAgainstTerrain={true}
        baseColor={Color.BLACK}
      />
      <Camera />
      <ShaderManager shaderMode={shaderMode} />
      <EntityClickHandler onTrackEntity={onTrackEntity} onCctvClick={onCctvClick} />
      {children}
    </Viewer>
  );
}
