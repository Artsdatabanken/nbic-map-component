// src/core/ol/OlMapEngine.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import type BaseLayer from 'ol/layer/Base';
import type View from 'ol/View';
import { MapAPI } from '../../api/MapAPI';
import type { MapEventPayload, PointerClickFeature } from '../../index';

type Click = { pixel: number[]; coordinate: number[] };
type Hit = { feature: Feature; layer: BaseLayer };

const fake = vi.hoisted(() => ({
    click: undefined as ((evt: Click) => void) | undefined,
    layers: [] as BaseLayer[],
    hits: [] as Hit[],
}));

// The OpenLayers map needs a browser, so use a stand-in that keeps its layers and reports the given hits.
vi.mock('ol/Map', () => ({
    default: class {
        constructor(private options: { view: View }) {}
        getView() {
            return this.options.view;
        }
        on(type: string, handler: (evt: Click) => void) {
            if (type === 'singleclick') fake.click = handler;
        }
        addLayer(layer: BaseLayer) {
            fake.layers.push(layer);
        }
        addInteraction() {}
        removeInteraction() {}
        forEachFeatureAtPixel(_pixel: number[], callback: (feature: Feature, layer: BaseLayer) => void) {
            fake.hits.forEach(({ feature, layer }) => callback(feature, layer));
        }
    },
}));

async function startMap() {
    const map = new MapAPI({ target: 'map' });
    await new Promise<void>((resolve, reject) => {
        map.on('ready', () => resolve());
        map.on('error', (e) => reject(new Error(e.message)));
    });
    return map;
}

function clickOn(map: MapAPI, hits: Hit[]) {
    let payload: MapEventPayload<'pointer:click'> | undefined;
    map.on('pointer:click', (e) => (payload = e));
    fake.hits = hits;
    fake.click?.({ pixel: [1, 1], coordinate: [10, 20] });
    return payload;
}

describe('pointer:click', () => {
    beforeEach(() => {
        fake.layers = [];
        fake.hits = [];
    });
    afterEach(() => vi.unstubAllGlobals());

    it('sends the layer id, feature id and properties of each feature', async () => {
        const map = await startMap();
        map.addLayer({ id: 'places', kind: 'vector', source: { type: 'memory' } });
        const layer = fake.layers.find((l) => l.get('id') === 'places')!;
        const withId = new Feature({ geometry: new Point([0, 0]), name: 'Oslo' });
        withId.setId(42);
        const withoutId = new Feature({ name: 'Bergen' });

        const payload = clickOn(map, [
            { feature: withId, layer },
            { feature: withoutId, layer },
        ]);

        const features: PointerClickFeature[] = payload?.features ?? [];
        expect(payload?.clickCoordinate).toEqual([10, 20]);
        expect(features.map(({ layerId, featureId, properties }) => [layerId, featureId, properties.name])).toEqual([
            ['places', 42, 'Oslo'],
            ['places', undefined, 'Bergen'],
        ]);
        expect(features[0]?.feature).toBe(withId);
        expect(features[0]?.layer).toBe(layer);
    });

    it('sends null when no feature was hit', async () => {
        expect(clickOn(await startMap(), [])).toEqual({ features: null, clickCoordinate: [10, 20] });
    });

    it('has an id on every layer the component adds that can be clicked', async () => {
        const position = { coords: { latitude: 59.9, longitude: 10.7, accuracy: 10 } };
        vi.stubGlobal('navigator', {
            geolocation: {
                watchPosition: (success: (p: typeof position) => void) => {
                    success(position);
                    return 1;
                },
                clearWatch: () => {},
            },
        });
        const map = await startMap();
        map.enableDrawEditing({ showVertices: true, showVerticesPersistent: true });
        map.activateGeolocation();

        const clickable = fake.layers.filter((l) => l.get('nbic:role') !== 'hover');
        expect(clickable.map((l) => l.get('nbic:role')).sort()).toEqual(['draw', 'draw-vertices', 'geolocation']);
        expect(clickable.map((l) => l.get('id')).sort()).toEqual(['draw-layer', 'draw-vertices-layer', 'geolocation-layer']);
    });
});
