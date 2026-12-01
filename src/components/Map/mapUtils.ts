import type { Runestone, RunestoneFeature, RunestoneGeoJSON } from '../../types';
import type {
  Map as MapLibreMap,
  ExpressionSpecification,
  GeoJSONSource,
  MapLayerMouseEvent,
} from 'maplibre-gl';

// Initial center (Stockholm area - Jarlabanke bridge)
export const JARLABANKE_BRIDGE: [number, number] = [18.0686, 59.4293];

// OpenFreeMap - muted basemap so the parchment UI and markers lead the palette
export const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';

// Cluster styling constants (aged map inks: bronze -> umber -> oxblood)
export const CLUSTER_COLORS = {
  SMALL: '#8c6a2e', // Old gold for clusters with < 100 points
  MEDIUM: '#6b5124', // Umber for clusters with 100-750 points
  LARGE: '#8a3b2e', // Oxblood for clusters with > 750 points
} as const;

export const CLUSTER_RADIUSES = {
  SMALL: 20, // Radius for clusters with < 100 points
  MEDIUM: 30, // Radius for clusters with 100-750 points
  LARGE: 40, // Radius for clusters with > 750 points
} as const;

export const CLUSTER_THRESHOLDS = {
  MEDIUM: 100, // Threshold for medium clusters
  LARGE: 750, // Threshold for large clusters
} as const;

export const DEFAULT_ZOOM = 13;
export const SEARCH_ZOOM = 16;

export const CLUSTER_MAX_ZOOM = 13;
export const CAMERA_ANIMATION_DURATION = 2000;
export const CLUSTER_RADIUS = 50;

export const UNVISITED_MARKER_COLOR = '#a34632'; // Red ochre
export const VISITED_MARKER_COLOR = '#3f6f63'; // Verdigris
export const MARKER_RADIUS = 9;
export const MARKER_STROKE_WIDTH = 3;
export const MARKER_STROKE_COLOR = '#fffcf3';

export const CLUSTER_COUNT_TEXT_SIZE = 12;
export const CLUSTER_COUNT_TEXT_COLOR = '#fffcf3';
export const CLUSTER_COUNT_FONT = ['Noto Sans Regular', 'Arial Unicode MS Regular'];

export const RUNESTONES_SOURCE_ID = 'runestones';

export const LAYER_IDS = {
  CLUSTERS: 'clusters',
  CLUSTER_COUNT: 'cluster-count',
  CLUSTER_VISITED: 'cluster-visited',
  CLUSTER_COUNT_VISITED: 'cluster-count-visited',
  CLUSTER_COUNT_UNVISITED: 'cluster-count-unvisited',
  UNVISITED: 'unvisited-runestones',
  VISITED: 'visited-runestones',
} as const;

export const MINIMAP_ZOOM = 14;
export const MARKER_COLOR = UNVISITED_MARKER_COLOR;

export const hasValidCoordinates = (stone: Pick<Runestone, 'latitude' | 'longitude'>): boolean =>
  Number.isFinite(stone.latitude) &&
  Number.isFinite(stone.longitude) &&
  !(stone.latitude === 0 && stone.longitude === 0);

/**
 * Creates GeoJSON features from an array of runestones, handling duplicates
 * and overlapping coordinates with small offsets.
 */
export const createGeoJSONData = (stones: Runestone[]): RunestoneGeoJSON => {
  // Remove duplicates by id and stones without usable coordinates
  // (missing coordinates come through as 0,0 and would land in the Gulf of Guinea)
  const seenIds = new Set<number>();
  const uniqueStones = stones.filter((stone) => {
    if (seenIds.has(stone.id) || !hasValidCoordinates(stone)) return false;
    seenIds.add(stone.id);
    return true;
  });

  // Group stones by coordinates to handle overlapping locations
  const coordinateGroups = uniqueStones.reduce((acc: Record<string, Runestone[]>, stone) => {
    const coordKey = `${stone.longitude.toFixed(6)},${stone.latitude.toFixed(6)}`;
    acc[coordKey] = acc[coordKey] || [];
    acc[coordKey].push(stone);
    return acc;
  }, {});

  // Create features with slight offsets for overlapping stones
  const features: RunestoneFeature[] = [];
  Object.values(coordinateGroups).forEach((stonesAtLocation) => {
    stonesAtLocation.forEach((stone, index) => {
      const baseLng = stone.longitude;
      const baseLat = stone.latitude;

      // Add small offset for overlapping stones (except the first one)
      const offset = index * 0.00005; // Very small offset (~5.5 meters)
      const offsetLng = baseLng + (index > 0 ? offset * Math.cos(index) : 0);
      const offsetLat = baseLat + (index > 0 ? offset * Math.sin(index) : 0);

      features.push({
        type: 'Feature',
        properties: {
          id: stone.id,
          signature_text: stone.signature_text,
          found_location: stone.found_location,
          parish: stone.parish,
          material: stone.material,
          material_type: stone.material_type,
          rune_type: stone.rune_type,
          dating: stone.dating,
          english_translation: stone.english_translation,
          swedish_translation: stone.swedish_translation,
          norse_text: stone.norse_text,
          transliteration: stone.transliteration,
          overlapping_count: stonesAtLocation.length,
          original_coordinates: [baseLng, baseLat],
          visited: !!stone.visited,
        },
        geometry: {
          type: 'Point',
          coordinates: [offsetLng, offsetLat],
        },
      });
    });
  });

  return {
    type: 'FeatureCollection',
    features,
  };
};

// Visited share of a cluster is drawn as a pie wedge, snapped to this many steps
export const CLUSTER_PIE_STEPS = 24;
const PIE_IMAGE_RADIUS = CLUSTER_RADIUSES.LARGE; // images are drawn at the largest radius and scaled down
const PIE_PIXEL_RATIO = 2;
const pieImageId = (step: number) => `cluster-visited-${step}`;

/** Draws the verdigris wedge (fraction step/STEPS, clockwise from 12 o'clock) for each step. */
const addClusterPieImages = (map: MapLibreMap): void => {
  const size = PIE_IMAGE_RADIUS * 2 * PIE_PIXEL_RATIO;
  const c = size / 2;
  for (let step = 1; step <= CLUSTER_PIE_STEPS; step++) {
    if (map.hasImage(pieImageId(step))) continue;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return; // no canvas (tests / headless): clusters still render as plain circles
    const start = -Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, c, start, start + (2 * Math.PI * step) / CLUSTER_PIE_STEPS);
    ctx.closePath();
    ctx.fillStyle = VISITED_MARKER_COLOR;
    ctx.fill();
    if (step < CLUSTER_PIE_STEPS) {
      ctx.lineWidth = 1.5 * PIE_PIXEL_RATIO;
      ctx.strokeStyle = MARKER_STROKE_COLOR;
      ctx.stroke();
    }
    map.addImage(pieImageId(step), ctx.getImageData(0, 0, size, size), {
      pixelRatio: PIE_PIXEL_RATIO,
    });
  }
};

const PIE_LABEL_DISTANCE = 0.55; // share of the radius from the centre to a sector's count

/**
 * text-offset (ems) that puts a count in the middle of the visited sector (step/STEPS of the
 * circle, clockwise from 12 o'clock) or of the unvisited rest.
 */
export const pieLabelOffset = (
  step: number,
  radius: number,
  visitedSide: boolean,
): [number, number] => {
  const share = step / CLUSTER_PIE_STEPS;
  const angle = Math.PI * (visitedSide ? share : 1 + share);
  const distance = (radius * PIE_LABEL_DISTANCE) / CLUSTER_COUNT_TEXT_SIZE;
  return [distance * Math.sin(angle), -distance * Math.cos(angle)];
};

/**
 * Adds map sources and layers for runestones with clustering support.
 */
export const addMapSourcesAndLayers = (
  map: MapLibreMap,
  geoJsonData: RunestoneGeoJSON,
  onRunestoneClick: (runestone: Runestone) => void,
  getRunestones: () => Runestone[],
): void => {
  // Add source with clustering
  map.addSource(RUNESTONES_SOURCE_ID, {
    type: 'geojson',
    data: geoJsonData,
    cluster: true,
    clusterMaxZoom: CLUSTER_MAX_ZOOM,
    clusterRadius: CLUSTER_RADIUS,
    clusterProperties: {
      visited_count: ['+', ['case', ['get', 'visited'], 1, 0]],
    },
  });

  addClusterPieImages(map);

  // Add cluster circles
  map.addLayer({
    id: LAYER_IDS.CLUSTERS,
    type: 'circle',
    source: RUNESTONES_SOURCE_ID,
    filter: ['has', 'point_count'],
    paint: {
      'circle-color': [
        'step',
        ['get', 'point_count'],
        CLUSTER_COLORS.SMALL,
        CLUSTER_THRESHOLDS.MEDIUM,
        CLUSTER_COLORS.MEDIUM,
        CLUSTER_THRESHOLDS.LARGE,
        CLUSTER_COLORS.LARGE,
      ],
      'circle-radius': [
        'step',
        ['get', 'point_count'],
        CLUSTER_RADIUSES.SMALL,
        CLUSTER_THRESHOLDS.MEDIUM,
        CLUSTER_RADIUSES.MEDIUM,
        CLUSTER_THRESHOLDS.LARGE,
        CLUSTER_RADIUSES.LARGE,
      ],
      // stroke sits outside the radius, so it frames the pie wedge too
      'circle-stroke-width': 2,
      'circle-stroke-color': MARKER_STROKE_COLOR,
    },
  });

  // Visited share of each cluster as a pie sector over the cluster circle
  const visited: ExpressionSpecification = ['get', 'visited_count'];
  const total: ExpressionSpecification = ['get', 'point_count'];
  const isPartial: ExpressionSpecification = ['all', ['>', visited, 0], ['<', visited, total]];
  // partial visits never round to an empty or full circle
  const pieStep: ExpressionSpecification = [
    'max',
    1,
    ['min', CLUSTER_PIE_STEPS - 1, ['round', ['*', CLUSTER_PIE_STEPS, ['/', visited, total]]]],
  ];
  const byClusterSize = (small: unknown, medium: unknown, large: unknown) =>
    [
      'step',
      total,
      small,
      CLUSTER_THRESHOLDS.MEDIUM,
      medium,
      CLUSTER_THRESHOLDS.LARGE,
      large,
    ] as ExpressionSpecification;

  map.addLayer({
    id: LAYER_IDS.CLUSTER_VISITED,
    type: 'symbol',
    source: RUNESTONES_SOURCE_ID,
    filter: ['all', ['has', 'point_count'], ['>', visited, 0]],
    layout: {
      'icon-image': [
        'concat',
        'cluster-visited-',
        ['to-string', ['case', isPartial, pieStep, CLUSTER_PIE_STEPS]],
      ],
      'icon-size': byClusterSize(
        CLUSTER_RADIUSES.SMALL / PIE_IMAGE_RADIUS,
        CLUSTER_RADIUSES.MEDIUM / PIE_IMAGE_RADIUS,
        1,
      ),
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  });

  // text-offset for a sector's label, looked up by pie step since expressions cannot build arrays
  const sectorLabelOffset = (visitedSide: boolean) => {
    const forRadius = (radius: number) => [
      'match',
      pieStep,
      ...Array.from({ length: CLUSTER_PIE_STEPS - 1 }, (_, i) => [
        i + 1,
        ['literal', pieLabelOffset(i + 1, radius, visitedSide)],
      ]).flat(),
      ['literal', [0, 0]],
    ];
    return byClusterSize(
      forRadius(CLUSTER_RADIUSES.SMALL),
      forRadius(CLUSTER_RADIUSES.MEDIUM),
      forRadius(CLUSTER_RADIUSES.LARGE),
    );
  };

  // Cluster count labels: one centred total, or one count per sector for partly visited clusters
  const addCountLayer = (
    id: string,
    filter: ExpressionSpecification,
    textField: ExpressionSpecification,
    textOffset?: ExpressionSpecification,
  ) =>
    map.addLayer({
      id,
      type: 'symbol',
      source: RUNESTONES_SOURCE_ID,
      filter: ['all', ['has', 'point_count'], filter],
      layout: {
        'text-field': textField,
        'text-size': CLUSTER_COUNT_TEXT_SIZE,
        'text-font': CLUSTER_COUNT_FONT,
        'text-allow-overlap': true,
        ...(textOffset && { 'text-offset': textOffset }),
      },
      paint: {
        'text-color': CLUSTER_COUNT_TEXT_COLOR,
        // keeps the count legible across the wedge edge
        'text-halo-color': 'rgba(0, 0, 0, 0.35)',
        'text-halo-width': 1,
      },
    });

  addCountLayer(LAYER_IDS.CLUSTER_COUNT, ['!', isPartial], ['to-string', total]);
  addCountLayer(
    LAYER_IDS.CLUSTER_COUNT_VISITED,
    isPartial,
    ['to-string', visited],
    sectorLabelOffset(true),
  );
  addCountLayer(
    LAYER_IDS.CLUSTER_COUNT_UNVISITED,
    isPartial,
    ['to-string', ['-', total, visited]],
    sectorLabelOffset(false),
  );

  // Add individual runestone points (unclustered) - unvisited runestones
  map.addLayer({
    id: LAYER_IDS.UNVISITED,
    type: 'circle',
    source: RUNESTONES_SOURCE_ID,
    filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'visited'], false]],
    paint: {
      'circle-color': UNVISITED_MARKER_COLOR,
      'circle-radius': MARKER_RADIUS,
      'circle-stroke-width': MARKER_STROKE_WIDTH,
      'circle-stroke-color': MARKER_STROKE_COLOR,
    },
  });

  // Add individual runestone points (unclustered) - visited runestones
  map.addLayer({
    id: LAYER_IDS.VISITED,
    type: 'circle',
    source: RUNESTONES_SOURCE_ID,
    filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'visited'], true]],
    paint: {
      'circle-color': VISITED_MARKER_COLOR,
      'circle-radius': MARKER_RADIUS,
      'circle-stroke-width': MARKER_STROKE_WIDTH,
      'circle-stroke-color': MARKER_STROKE_COLOR,
    },
  });

  // Add event listeners
  // Click event for clusters - zoom in
  map.on('click', LAYER_IDS.CLUSTERS, (e) => {
    const features = map.queryRenderedFeatures(e.point, {
      layers: [LAYER_IDS.CLUSTERS],
    });
    const clusterId = features[0].properties?.cluster_id;
    const source = map.getSource(RUNESTONES_SOURCE_ID) as GeoJSONSource;

    if (source && clusterId !== undefined) {
      source
        .getClusterExpansionZoom(clusterId)
        .then((zoom: number) => {
          const coordinates = (features[0].geometry as unknown as { coordinates: [number, number] })
            .coordinates;
          map.easeTo({
            center: coordinates,
            zoom: zoom,
          });
        })
        .catch((err: Error) => {
          console.error('Error getting cluster expansion zoom:', err);
        });
    }
  });

  // Click event for individual runestones - open modal (both visited and unvisited)
  const onPointClick = (e: MapLayerMouseEvent) => {
    const feature = e.features?.[0];
    if (feature?.geometry?.type !== 'Point') return;

    const properties = feature.properties!;

    // Look up fresh data on every click (no stale closure over initial array)
    const runestone = getRunestones().find((stone) => stone.id === properties.id);
    if (!runestone) return;

    // Open the modal with this runestone
    onRunestoneClick(runestone);
  };

  map.on('click', LAYER_IDS.UNVISITED, onPointClick);
  map.on('click', LAYER_IDS.VISITED, onPointClick);

  // Change cursor to pointer when hovering over clusters or points
  const setPointer = () => {
    map.getCanvas().style.cursor = 'pointer';
  };
  const resetCursor = () => {
    map.getCanvas().style.cursor = '';
  };

  map.on('mouseenter', LAYER_IDS.CLUSTERS, setPointer);
  map.on('mouseleave', LAYER_IDS.CLUSTERS, resetCursor);
  map.on('mouseenter', LAYER_IDS.UNVISITED, setPointer);
  map.on('mouseleave', LAYER_IDS.UNVISITED, resetCursor);
  map.on('mouseenter', LAYER_IDS.VISITED, setPointer);
  map.on('mouseleave', LAYER_IDS.VISITED, resetCursor);
};
