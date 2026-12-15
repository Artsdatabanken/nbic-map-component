// src/core/ol/adapters/wfs-loader.test.ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { get as getProjection } from 'ol/proj';
import { createWfsVectorSource } from './wfs-loader';

const featureCollection = JSON.stringify({
    type: 'FeatureCollection',
    features: [1, 2].map((n) => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: [n, n] },
    })),
});

async function load(fetchMock: () => Promise<Response>) {
    vi.stubGlobal('fetch', vi.fn(fetchMock));
    const source = createWfsVectorSource(
        { url: 'https://example.test/wfs', typeName: 'ns:t', srsName: 'EPSG:3857' },
        'EPSG:3857'
    );
    const result = new Promise<string>((resolve) => {
        source.on('featuresloadend', (e) => resolve(`loaded ${e.features?.length}`));
        source.on('featuresloaderror', () => resolve('error'));
    });
    source.loadFeatures([0, 0, 10, 10], 1, getProjection('EPSG:3857')!);
    return { source, result: await result };
}

describe('createWfsVectorSource', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('reports a successful load with the features', async () => {
        const { source, result } = await load(
            async () => new Response(featureCollection, { headers: { 'content-type': 'application/json' } })
        );

        expect(result).toBe('loaded 2');
        expect(source.getFeatures()).toHaveLength(2);
    });

    it('reports and logs a failed load', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { source, result } = await load(async () => {
            throw new Error('network down');
        });

        expect(result).toBe('error');
        expect(source.getFeatures()).toHaveLength(0);
        expect(logged).toHaveBeenCalledOnce();
    });
});
