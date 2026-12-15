// src/core/ol/interactions/DrawController.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type OlMap from 'ol/Map';
import type Interaction from 'ol/interaction/Interaction';
import BaseObject from 'ol/Object';
import BaseEvent from 'ol/events/Event';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import View from 'ol/View';
import Draw, { DrawEvent } from 'ol/interaction/Draw';
import { createEmitter } from '../../state/store';
import type { MapEventMap } from '../../../api/events';
import type { DrawOptions } from '../../../api/types';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Stand-in for the OpenLayers map, which needs a browser. It only keeps what the drawing code adds. */
class FakeMap extends BaseObject {
    interactions: Interaction[] = [];
    view = new View({ center: [0, 0], zoom: 10 });
    getView() { return this.view; }
    addLayer() {}
    removeLayer() {}
    addInteraction(interaction: Interaction) { this.interactions.push(interaction); }
    removeInteraction() {}
    movePointer(coordinate: number[]) {
        this.dispatchEvent(Object.assign(new BaseEvent('pointermove'), { coordinate }));
    }
    pressPointer() { this.dispatchEvent('pointerdown'); }
}

async function setup(buffer: DrawOptions['buffer'], { offline = false } = {}) {
    vi.resetModules();
    if (offline) {
        vi.doMock('@turf/buffer', () => {
            throw new Error('offline');
        });
    }
    const { DrawController } = await import('./DrawController');
    const events = createEmitter<MapEventMap>();
    const log: string[] = [];
    events.on('draw:end', () => log.push('draw:end'));
    events.on('buffer:created', () => log.push('buffer:created'));
    events.on('error', (e) => log.push(`error in ${e.scope}`));

    const map = new FakeMap();
    const controller = new DrawController(events);
    controller.attach(map as unknown as OlMap);
    await controller.start({ kind: 'Point', buffer });

    const draw = map.interactions.find((i): i is Draw => i instanceof Draw)!;
    const finishShape = () => draw.dispatchEvent(new DrawEvent('drawend', new Feature(new Point([0, 0]))));
    const drawn = () => controller.getLayer()!.getSource()!.getFeatures().map((f) => f.getGeometry()!.getType());
    return { map, log, finishShape, drawn };
}

describe('drawing with a buffer', () => {
    beforeEach(() => {
        vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.doUnmock('@turf/buffer');
    });

    it('adds a buffer with a fixed distance', async () => {
        const { log, finishShape, drawn } = await setup({ interactive: false, distance: 100 });
        finishShape();

        await vi.waitFor(() => expect(log).toEqual(['buffer:created', 'draw:end']));
        expect(drawn()).toEqual(['Polygon']);
    });

    it('adds the buffer the user picks with the pointer', async () => {
        const { map, log, finishShape, drawn } = await setup({ interactive: true });
        finishShape();
        map.movePointer([500, 0]);
        await vi.waitFor(() => expect(drawn()).toEqual(['Polygon']));
        map.pressPointer();

        expect(log).toEqual(['buffer:created']);
    });

    it('leaves nothing behind when the user clicks before the buffer library has loaded', async () => {
        const { map, finishShape, drawn } = await setup({ interactive: true });
        finishShape();
        map.movePointer([500, 0]);
        map.pressPointer();
        await wait(50);

        expect(drawn()).toEqual([]);
    });

    it('still finishes the drawing when the buffer library cannot be loaded', async () => {
        const { log, finishShape, drawn } = await setup({ interactive: false, distance: 100 }, { offline: true });
        // Vitest only fails the import again once the first attempt is done
        await wait(50);
        finishShape();

        await vi.waitFor(() => expect(log).toEqual(['error in buffer', 'draw:end']));
        expect(drawn()).toEqual([]);
    });
});
