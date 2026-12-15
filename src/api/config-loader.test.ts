// src/api/config-loader.test.ts
import { describe, it, expect, afterEach } from 'vitest';
import type { MapAPI } from './MapAPI';
import type { LayerDef } from './types';
import { initMapFromConfig } from './config-loader';
import { SourceRegistry } from '../core/registry/SourceRegistry';
import { resolveOlSource } from '../core/ol/adapters/sources';
import VectorSource from 'ol/source/Vector';

function loadLayers(config: object): LayerDef[] {
    const layers: LayerDef[] = [];
    const map = { addLayer: (layer: LayerDef) => layers.push(layer) } as unknown as MapAPI;
    initMapFromConfig(map, { version: 1, id: 'test', center: [0, 0], zoom: 1, maxZoom: 10, ...config });
    return layers;
}

describe('initMapFromConfig', () => {
    afterEach(() => SourceRegistry.clear());

    it('resolves a source ref to the source registered in the same config', () => {
        const [layer] = loadLayers({
            wfs: [{ id: 'areas', url: 'https://example.test/wfs', typeName: 'ns:areas' }],
            layers: [{ id: 'areas-layer', kind: 'vector', source: { ref: 'areas' } }],
        });

        expect(layer?.source).toMatchObject({ type: 'wfs', options: { typeName: 'ns:areas' } });
        expect(resolveOlSource(layer!.source)).toBeInstanceOf(VectorSource);
    });

    it('throws when a source ref is not registered', () => {
        expect(() =>
            loadLayers({ layers: [{ id: 'l', kind: 'vector', source: { ref: 'missing' } }] })
        ).toThrow("Source 'missing' not found");
    });
});
