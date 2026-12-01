import { useEffect, useRef, useCallback, useState } from 'react';
import { MapPin, Compass } from 'lucide-react';
import '../../styles/map.web.css';
import { Map as MapLibreMap, Marker as MapLibreMarker, type GeoJSONSource } from 'maplibre-gl';
import { RunestoneModal } from '../Runestone/RunestoneModal';
import { observer } from 'mobx-react-lite';
import { mapStore } from '@stores/mapStore';
import { STYLE_URL, RUNESTONES_SOURCE_ID, addMapSourcesAndLayers } from './mapUtils';

export const MapComponent = observer(function MapComponent() {
  const mapContainer = useRef<HTMLDivElement | null>(null);
  const userMarkerRef = useRef<MapLibreMarker | null>(null);
  const [styleError, setStyleError] = useState<string | null>(null);
  // Bumped by Retry after a style failure to recreate the map from scratch
  const [mapAttempt, setMapAttempt] = useState(0);

  const {
    userLocation,
    mapInstance,
    geoJsonData,
    hasRunestones,
    loading,
    error,
    isLocating,
    locationError,
    selectedRunestone,
    isModalOpen,
  } = mapStore;

  // User location marker synchronization (no cleanup on coordinate change:
  // just move the marker; removal only when location/map goes null or on unmount)
  // biome-ignore lint/correctness/useExhaustiveDependencies: userLocation and mapInstance are MobX store observables
  useEffect(() => {
    if (!mapInstance) return;

    if (!userLocation) {
      if (userMarkerRef.current) {
        userMarkerRef.current.remove();
        userMarkerRef.current = null;
      }
      return;
    }

    const [lng, lat] = userLocation;

    if (!userMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'user-location-marker';

      const marker = new MapLibreMarker({ element: el }).setLngLat([lng, lat]).addTo(mapInstance);
      userMarkerRef.current = marker;
    } else {
      userMarkerRef.current.setLngLat([lng, lat]);
    }
  }, [userLocation, mapInstance]);

  // Remove user marker on unmount
  useEffect(() => {
    return () => {
      if (userMarkerRef.current) {
        userMarkerRef.current.remove();
        userMarkerRef.current = null;
      }
    };
  }, []);

  // Initialize map on mount (and again when retrying after a style failure)
  // biome-ignore lint/correctness/useExhaustiveDependencies: mapAttempt is a deliberate re-init trigger
  useEffect(() => {
    if (!mapContainer.current) return;

    let mounted = true;
    let loaded = false;
    const map = new MapLibreMap({
      container: mapContainer.current,
      center: mapStore.center,
      zoom: mapStore.zoom,
      style: STYLE_URL,
      // Symbol fade would leave pie sectors and counts lingering over re-clustered circles
      fadeDuration: 0,
    });

    const handleLoadError = (e: { error?: Error; sourceId?: string; tile?: unknown }) => {
      console.error('Map error:', e.error ?? e);
      // Failed tiles, glyphs etc. after load (or tagged with a source) are transient:
      // MapLibre keeps the map usable, so only a failure before 'load' is fatal.
      if (!mounted || loaded || e.sourceId || e.tile) return;
      setStyleError('Failed to load map style. Check your connection and retry.');
    };
    map.on('error', handleLoadError);

    map.on('load', () => {
      if (!mounted) return;
      loaded = true;
      mapStore.setMapInstance(map);
      mapStore.loadRunestones();
    });

    return () => {
      mounted = false;
      map.remove();
      if (userMarkerRef.current) {
        userMarkerRef.current.remove();
        userMarkerRef.current = null;
      }
      mapStore.setMapInstance(null);
    };
  }, [mapAttempt]);

  const handleRetry = () => {
    if (styleError) {
      setStyleError(null);
      setMapAttempt((n) => n + 1);
    } else {
      mapStore.loadRunestones();
    }
  };
  const displayedError = styleError || error;

  // biome-ignore lint/correctness/useExhaustiveDependencies: mapInstance, geoJsonData, and runestones are MobX store observables
  const updateMapLayers = useCallback(() => {
    if (!mapInstance) return;

    const source = mapInstance.getSource(RUNESTONES_SOURCE_ID) as GeoJSONSource;

    if (source) {
      // Source already exists on mapInstance: update data
      source.setData(geoJsonData);
    } else {
      // Source does not exist on mapInstance: add source and layers
      try {
        addMapSourcesAndLayers(
          mapInstance,
          geoJsonData,
          (runestone) => mapStore.openModal(runestone),
          () => mapStore.runestones,
        );
      } catch (err) {
        console.error('Error adding map layers:', err);
      }
    }
  }, [mapInstance, geoJsonData]);

  // Update map layers when geoJsonData or hasRunestones changes
  // biome-ignore lint/correctness/useExhaustiveDependencies: updateMapLayers, mapInstance, and hasRunestones are MobX store observables
  useEffect(() => {
    if (!mapInstance || !hasRunestones) return;

    // Wait for style to be loaded if not ready yet
    if (!mapInstance.isStyleLoaded()) {
      const handler = () => {
        if (hasRunestones) {
          updateMapLayers();
        }
      };
      mapInstance.once('styledata', handler);
      return () => {
        mapInstance.off('styledata', handler);
      };
    }

    updateMapLayers();
  }, [updateMapLayers, mapInstance, hasRunestones]);

  return (
    <div className="relative w-full h-full">
      <div ref={mapContainer} className="w-full h-full" />

      {/* Loading indicator */}
      {loading && (
        <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 bg-white/90 backdrop-blur-sm px-6 py-3 rounded-lg shadow-lg z-1001">
          <div className="flex items-center gap-3">
            <div className="animate-spin h-5 w-5 border-2 border-primary border-t-transparent rounded-full"></div>
            <span className="text-sm font-medium text-gray-700">Loading runestones...</span>
          </div>
        </div>
      )}

      {/* Error Message */}
      {displayedError && (
        <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 bg-red-50/95 backdrop-blur-sm px-6 py-4 rounded-lg shadow-lg z-1001 border border-red-200 max-w-sm text-center">
          <div className="text-red-600 font-medium mb-2">Error</div>
          <p className="text-gray-700 text-sm mb-3">{displayedError}</p>
          <button
            type="button"
            onClick={handleRetry}
            className="bg-red-100 hover:bg-red-200 text-red-700 px-4 py-3 rounded text-sm font-medium transition-colors min-h-12"
          >
            Retry
          </button>
        </div>
      )}

      {/* No Data Message */}
      {!loading && !displayedError && mapInstance && !hasRunestones && (
        <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 bg-white/90 backdrop-blur-sm px-6 py-4 rounded-lg shadow-lg z-1001">
          <p className="text-gray-700 font-medium">No runestones found</p>
        </div>
      )}

      {locationError && (
        <div
          role="alert"
          className="absolute bottom-6 left-1/2 -translate-x-1/2 z-1000 flex items-center gap-3 bg-red-50/95 border border-red-200 px-4 py-2 rounded-lg shadow-lg max-w-[calc(100%-2rem)]"
        >
          <span className="text-sm text-gray-700">{locationError}</span>
          <button
            type="button"
            onClick={() => mapStore.setLocationError(null)}
            className="text-red-700 text-lg leading-none cursor-pointer"
            aria-label="Dismiss"
          >
            ✕
          </button>
        </div>
      )}

      {/* Map Control Buttons */}
      <div className="absolute bottom-24 right-4 flex flex-col gap-3 z-1000">
        {/* Location Button */}
        <button
          type="button"
          onClick={() => mapStore.getCurrentLocation()}
          disabled={isLocating}
          className="w-12 h-12 bg-white rounded-full shadow-lg hover:shadow-xl transition-shadow flex items-center justify-center cursor-pointer disabled:opacity-50"
          title="Go to my location"
        >
          {isLocating ? (
            <div className="animate-spin h-5 w-5 border-2 border-primary border-t-transparent rounded-full"></div>
          ) : (
            <MapPin size={24} color="#2a2217" />
          )}
        </button>

        {/* Compass Button */}
        <button
          type="button"
          onClick={() => mapStore.resetBearing()}
          className="w-12 h-12 bg-white rounded-full shadow-lg hover:shadow-xl transition-shadow flex items-center justify-center cursor-pointer"
          title="Reset map orientation"
        >
          <Compass size={24} color="#2a2217" />
        </button>
      </div>

      {/* Runestone Modal */}
      <RunestoneModal
        runestone={selectedRunestone}
        isOpen={isModalOpen}
        onClose={() => mapStore.closeModal()}
      />
    </div>
  );
});
