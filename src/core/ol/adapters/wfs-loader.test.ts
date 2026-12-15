// src/core/ol/adapters/wfs-loader.test.ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { get as getProjection, transform } from 'ol/proj';
import type { Extent } from 'ol/extent';
import type { WFSDefOptions } from '../../../api/types';
import type { Point } from 'ol/geom';
import '../../projections';
import { createWfsVectorSource } from './wfs-loader';

const jsonResponse = (...points: number[][]) =>
    new Response(
        JSON.stringify({
            type: 'FeatureCollection',
            features: points.map((coordinates) => ({
                type: 'Feature',
                properties: {},
                geometry: { type: 'Point', coordinates },
            })),
        }),
        { headers: { 'content-type': 'application/json' } }
    );

type LoadOptions = Pick<WFSDefOptions, 'srsName' | 'strategy' | 'maxFeatures'> & { mapProjection?: string; extent?: Extent };

async function load(
    respond: () => Promise<Response>,
    { mapProjection = 'EPSG:3857', extent = [0, 0, 10, 10], ...options }: LoadOptions = {}
) {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(respond);
    vi.stubGlobal('fetch', fetchMock);
    const source = createWfsVectorSource({ url: 'https://example.test/wfs', typeName: 'ns:t', ...options });
    const result = new Promise<string>((resolve) => {
        source.on('featuresloadend', (e) => resolve(`loaded ${e.features?.length}`));
        source.on('featuresloaderror', () => resolve('error'));
    });
    source.loadFeatures(extent, 1, getProjection(mapProjection)!);
    const outcome = await result;

    const requested = fetchMock.mock.calls[0]?.[0];
    const query = requested ? new URL(requested).searchParams : undefined;
    const bboxParts = query?.get('bbox')?.split(',') ?? [];
    return {
        source,
        fetchMock,
        query,
        result: outcome,
        srsName: query?.get('srsName'),
        bbox: bboxParts.slice(0, 4).map(Number),
        bboxSrs: bboxParts[4],
        firstPoint: (source.getFeatures()[0]?.getGeometry() as Point | undefined)?.getCoordinates(),
    };
}

describe('createWfsVectorSource', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('reports a successful load with the features', async () => {
        const { source, result } = await load(async () => jsonResponse([1, 1], [2, 2]));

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

    it("uses the map's projection when srsName is left out", async () => {
        const extent = [255000, 6645000, 265000, 6655000];
        const { srsName, bbox, bboxSrs, firstPoint } = await load(async () => jsonResponse([260000, 6650000]), {
            mapProjection: 'EPSG:25833',
            extent,
        });

        expect(srsName).toBe('EPSG:25833');
        expect(bboxSrs).toBe('EPSG:25833');
        expect(bbox).toEqual(extent);
        expect(firstPoint).toEqual([260000, 6650000]);
    });

    it("converts the bbox and the features when srsName differs from the map's projection", async () => {
        const oslo = [10.75, 59.91];
        const { srsName, bbox, bboxSrs, firstPoint } = await load(async () => jsonResponse(oslo), {
            srsName: 'EPSG:4326',
            mapProjection: 'EPSG:25833',
            extent: [255000, 6645000, 265000, 6655000],
        });

        expect(srsName).toBe('EPSG:4326');
        expect(bboxSrs).toBe('EPSG:4326');
        const [minX, minY, maxX, maxY] = bbox as [number, number, number, number];
        expect(minX).toBeCloseTo(10.61, 2);
        expect(minY).toBeCloseTo(59.87, 2);
        expect(maxX).toBeCloseTo(10.8, 2);
        expect(maxY).toBeCloseTo(59.97, 2);

        const [x, y] = transform(oslo, 'EPSG:4326', 'EPSG:25833') as [number, number];
        expect(firstPoint?.[0]).toBeCloseTo(x, 3);
        expect(firstPoint?.[1]).toBeCloseTo(y, 3);
    });

    it('still covers all of Norway when a UTM map is zoomed out past the North Pole', async () => {
        const { bbox } = await load(async () => jsonResponse(), {
            srsName: 'EPSG:3857',
            mapProjection: 'EPSG:25833',
            extent: [-6e6, 0, 7e6, 13e6],
        });

        const [minX, minY, maxX, maxY] = bbox as [number, number, number, number];
        const southWest = transform([4, 57.5], 'EPSG:4326', 'EPSG:3857') as [number, number];
        const northEast = transform([31.5, 71.5], 'EPSG:4326', 'EPSG:3857') as [number, number];
        expect(minX).toBeLessThan(southWest[0]);
        expect(minY).toBeLessThan(southWest[1]);
        expect(maxX).toBeGreaterThan(northEast[0]);
        expect(maxY).toBeGreaterThan(northEast[1]);
    });

    it("loads everything once when strategy is 'all'", async () => {
        const { source, fetchMock, query, result } = await load(async () => jsonResponse([1, 1], [2, 2]), {
            strategy: 'all',
        });

        expect(result).toBe('loaded 2');
        expect(query?.has('bbox')).toBe(false);
        expect(query?.has('count')).toBe(false);

        source.loadFeatures([5000, 5000, 6000, 6000], 1, getProjection('EPSG:3857')!);
        expect(fetchMock).toHaveBeenCalledOnce();
    });

    it("limits the number of features when strategy is 'all' and maxFeatures is set", async () => {
        const { query } = await load(async () => jsonResponse([1, 1]), { strategy: 'all', maxFeatures: 50 });

        expect(query?.get('count')).toBe('50');
    });

    it('loads by map area by default', async () => {
        const { source, fetchMock, query } = await load(async () => jsonResponse([1, 1]));

        expect(query?.has('bbox')).toBe(true);
        expect(query?.get('count')).toBe('2000');

        source.loadFeatures([5000, 5000, 6000, 6000], 1, getProjection('EPSG:3857')!);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('fails with a clear message when srsName is not a known projection', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { result } = await load(async () => jsonResponse([1, 1]), { srsName: 'EPSG:99999' });

        expect(result).toBe('error');
        expect(String(logged.mock.calls[0]?.[1])).toContain("Unknown projection 'EPSG:99999'");
    });
});
