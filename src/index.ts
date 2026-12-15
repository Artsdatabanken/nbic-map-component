// src/index.ts
export { MapAPI as NbicMapComponent } from './api/MapAPI';
export type { MapInit, LayerDef, PlaceSearchOptions, PlaceSearchResult } from './api/types';
export { createMap } from './factory';

export { MapEvents } from './api/events';
export type { MapEventName, MapEventPayload, PointerClickFeature } from './api/events';
export * as nbicMapGeojson from './core/geojson';
export * as nbicMapUtils from './core/ol/utils';
export * as nbicMapPresets from './presets';
export {createNibToken, type NibTokenConfig, type NibToken, type NibTokenManager} from './tokens';
