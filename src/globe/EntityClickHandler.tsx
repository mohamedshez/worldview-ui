import { useEffect, useRef, useCallback } from 'react';
import {
  Cartesian2,
  Cartesian3,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  defined,
  Entity as CesiumEntity,
  JulianDate,
} from 'cesium';
import { useCesium } from 'resium';

/** Helper entity names to skip (not user-facing data entities) */
function isHelperEntity(name: string | undefined): boolean {
  if (!name) return false;
  const n = name.toLowerCase();
  return (
    n.includes('orbit') ||
    n.includes('ground track') ||
    n.includes('nadir') ||
    n.includes('trail') ||
    n.includes('route-origin') ||
    n.includes('route-dest')
  );
}

export interface TrackedEntityInfo {
  name: string;
  entityType: 'satellite' | 'aircraft' | 'ship' | 'earthquake' | 'cctv' | 'unknown';
  description: string;
}

/** Duck-type check: is this a CCTV CameraFeed object stored as billboard id? */
function isCameraFeed(obj: unknown): obj is { id: string; name: string; latitude: number; longitude: number; source: string; country: string; countryName: string; region: string; available: boolean } {
  if (!obj || typeof obj !== 'object') return false;
  const o = obj as Record<string, unknown>;
  return typeof o.latitude === 'number' && typeof o.longitude === 'number' && typeof o.source === 'string' && typeof o.name === 'string';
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

interface EntityClickHandlerProps {
  onTrackEntity?: (info: TrackedEntityInfo | null) => void;
  onCctvClick?: (cameraData: CameraFeed) => void;
}

/**
 * Handles click events on Cesium entities.
 * - Click entity → zoom in and lock camera to track it
 * - Click empty space / ESC → unlock but keep current camera position
 */
export default function EntityClickHandler({ onTrackEntity, onCctvClick }: EntityClickHandlerProps) {
  const { viewer } = useCesium();
  const isTrackingRef = useRef(false);
  const onTrackEntityRef = useRef(onTrackEntity);
  const onCctvClickRef = useRef(onCctvClick);
  const viewerRef = useRef(viewer);

  // Update refs when props change (in effect, not during render)
  useEffect(() => {
    onTrackEntityRef.current = onTrackEntity;
    onCctvClickRef.current = onCctvClick;
    viewerRef.current = viewer;
  }, [onTrackEntity, onCctvClick, viewer]);

  /** Unlock tracking without moving the camera */
  const unlock = useCallback(() => {
    const v = viewerRef.current;
    if (!v || v.isDestroyed()) return;
    isTrackingRef.current = false;
    v.trackedEntity = undefined;
    v.selectedEntity = undefined;
    onTrackEntityRef.current?.(null);
  }, []);

  useEffect(() => {
    const v = viewerRef.current;
    if (!v || v.isDestroyed()) return;

    const handler = new ScreenSpaceEventHandler(v.scene.canvas);

    handler.setInputAction((movement: { position: Cartesian2 }) => {
      const viewer = viewerRef.current;
      if (!viewer || viewer.isDestroyed()) return;

      // Use drillPick with a generous limit to find entities behind 3D tiles
      const pickedList = viewer.scene.drillPick(movement.position, 10) as Array<{ id?: unknown }>;

      // Find the first real data entity in the pick list.
      // Primitives from PointPrimitiveCollection/LabelCollection set `id` to a
      // backing CesiumEntity, so picked.id instanceof CesiumEntity works for both
      // Entity-based layers and primitive-based layers.
      let entity: CesiumEntity | null = null;
      for (const picked of pickedList) {
        if (defined(picked?.id) && picked.id instanceof CesiumEntity) {
          const candidate = picked.id as CesiumEntity;
          if (isHelperEntity(candidate.name)) continue;
          // Accept any entity with a position (backing entities from primitive layers
          // have only position + description — no point/billboard/label graphics)
          if (candidate.position) {
            entity = candidate;
            break;
          }
        }
      }

      // --- Fallback: try regular pick if drillPick found nothing ---
      let singlePick: { id?: unknown } | null = null;
      if (!entity) {
        const pick = viewer.scene.pick(movement.position);
        singlePick = (pick as { id?: unknown } | undefined) ?? null;
        if (defined(singlePick?.id) && singlePick.id instanceof CesiumEntity) {
          const candidate = singlePick.id as CesiumEntity;
          if (!isHelperEntity(candidate.name) && candidate.position) {
            entity = candidate;
          }
        }
      }

      // --- Check for CCTV billboard pick (stored CameraFeed as id) ---
      if (!entity) {
        const allPicks = singlePick ? [...pickedList, singlePick] : pickedList;
        for (const picked of allPicks) {
          if (isCameraFeed(picked?.id)) {
            onCctvClickRef.current?.(picked.id);
            return;
          }
        }
      }

      // --- Click on empty space → just unlock, keep current view ---
      if (!entity) {
        if (isTrackingRef.current || viewer.trackedEntity) {
          unlock();
        }
        return;
      }

      // --- Determine entity type from description/properties ---
      const entityType = classifyEntity(entity);
      const info: TrackedEntityInfo = {
        name: entity.name || 'Unknown',
        entityType,
        description: typeof entity.description?.getValue(viewer.clock.currentTime) === 'string'
          ? entity.description.getValue(viewer.clock.currentTime)
          : '',
      };

      // Set a sensible viewFrom offset so the camera arrives at a useful distance
      const offset = entityType === 'satellite'
        ? new Cartesian3(0, -500_000, 500_000)    // ~700 km offset for satellites
        : entityType === 'aircraft'
          ? new Cartesian3(0, -30_000, 30_000)     // ~42 km for aircraft
          : entityType === 'ship'
            ? new Cartesian3(0, -1_200, 2_100)     // ~2.4 km offset for ships (close overhead)
            : new Cartesian3(0, -200_000, 200_000);  // ~280 km for earthquakes/other

      // Cesium's Entity.viewFrom expects a Cartesian3
      if ('viewFrom' in entity) {
        entity.viewFrom = offset as any;
      }

      // Use Cesium's built-in entity tracking — camera flies to entity and follows it
      viewer.trackedEntity = entity;
      isTrackingRef.current = true;
      onTrackEntityRef.current?.(info);
    }, ScreenSpaceEventType.LEFT_CLICK);

    // --- ESC key → unlock tracking, keep current view ---
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (isTrackingRef.current || viewer?.trackedEntity)) {
        unlock();
      }
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      if (!handler.isDestroyed()) handler.destroy();
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [unlock]);

  return null;
}

/** Classify an entity by inspecting its description HTML for known keywords */
function classifyEntity(entity: CesiumEntity): TrackedEntityInfo['entityType'] {
  const name = (entity.name || '').toLowerCase();
  let desc = '';
  try {
    const val = entity.description?.getValue(JulianDate.now());
    if (typeof val === 'string') desc = val.toLowerCase();
  } catch { /* ignore */ }

  if (desc.includes('norad') || name.includes('iss') || (desc.includes('altitude') && desc.includes('km'))) {
    return 'satellite';
  }
  if (desc.includes('callsign') || desc.includes('icao24') || desc.includes('aircraft') || desc.includes('squawk')) {
    return 'aircraft';
  }
  if (desc.includes('mmsi') || desc.includes('imo:') || desc.includes('call sign') || desc.includes('destination')) {
    return 'ship';
  }
  if (desc.includes('magnitude') || desc.includes('depth')) {
    return 'earthquake';
  }
  return 'unknown';
}
