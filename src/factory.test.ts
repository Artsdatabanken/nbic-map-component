// src/factory.test.ts
import { describe, it, expect, vi } from 'vitest';
import type View from 'ol/View';
import { createMap } from './factory';
import { MapAPI } from './api/MapAPI';

const views = vi.hoisted(() => [] as View[]);

// The OpenLayers map needs a browser, so use a stand-in. The view it receives is the real one.
vi.mock('ol/Map', () => ({
    default: class {
        constructor({ view }: { view: View }) {
            views.push(view);
        }
        on() {}
        addLayer() {}
    },
}));

const config = { version: 1, id: 'test', center: [0, 0], zoom: 3, maxZoom: 10 };

/** Waits for the map to start, tries to turn it, and returns the rotation it ended up with. */
async function rotationAfterTurning(map: MapAPI) {
    await new Promise<void>((resolve, reject) => {
        map.on('ready', () => resolve());
        map.on('error', (e) => reject(new Error(e.message)));
    });
    const view = views.at(-1);
    view?.setRotation(1);
    return view?.getRotation();
}

describe('enableRotation', () => {
    it('lets the map rotate by default', async () => {
        expect(await rotationAfterTurning(new MapAPI({ target: 'map' }))).toBe(1);
        expect(await rotationAfterTurning(createMap('map', config))).toBe(1);
    });

    it('keeps the map facing north when it is false', async () => {
        expect(await rotationAfterTurning(new MapAPI({ target: 'map', enableRotation: false }))).toBe(0);
        expect(await rotationAfterTurning(createMap('map', { ...config, enableRotation: false }))).toBe(0);
    });
});
