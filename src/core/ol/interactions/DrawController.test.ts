// src/core/ol/interactions/DrawController.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type OlMap from 'ol/Map';
import type Interaction from 'ol/interaction/Interaction';
import BaseObject from 'ol/Object';
import BaseEvent from 'ol/events/Event';
import Feature from 'ol/Feature';
import type Geometry from 'ol/geom/Geometry';
import LineString from 'ol/geom/LineString';
import Point from 'ol/geom/Point';
import Polygon from 'ol/geom/Polygon';
import { fromLonLat } from 'ol/proj';
import View from 'ol/View';
import '../../projections';
import Draw, { DrawEvent } from 'ol/interaction/Draw';
import { createEmitter } from '../../state/store';
import type { MapEventMap } from '../../../api/events';
import type { BufferUnits, DrawOptions } from '../../../api/types';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Stand-in for the OpenLayers map, which needs a browser. It only keeps what the drawing code adds. */
class FakeMap extends BaseObject {
    interactions: Interaction[] = [];
    constructor(private view: View) {
        super();
    }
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

async function setup(buffer: DrawOptions['buffer'], { offline = false, projection = 'EPSG:3857' } = {}) {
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

    const created: MapEventMap['buffer:created'][] = [];
    events.on('buffer:created', (e) => created.push(e));

    const map = new FakeMap(new View({ center: [0, 0], zoom: 10, projection }));
    const controller = new DrawController(events);
    controller.attach(map as unknown as OlMap);
    await controller.start({ kind: 'Point', buffer });

    const draw = map.interactions.find((i): i is Draw => i instanceof Draw)!;
    const finishShape = (shape: Geometry = new Point([0, 0])) => draw.dispatchEvent(new DrawEvent('drawend', new Feature(shape)));
    const drawn = () => controller.getLayer()!.getSource()!.getFeatures().map((f) => f.getGeometry()!.getType());
    return { map, log, created, finishShape, drawn };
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

    describe('distance picked with the pointer', () => {
        // Near Trondheim, where one metre on the ground is about 2.2 map units in Web Mercator
        const start = [-403416, 9172067];
        const pointer = [-43857, 8991064];

        async function pick(shape: Geometry, to: number[], options: { projection?: string; units?: BufferUnits } = {}) {
            const { map, created, finishShape, drawn } = await setup({ interactive: true, units: options.units }, options);
            finishShape(shape);
            map.movePointer(to);
            await vi.waitFor(() => expect(drawn()).toEqual(['Polygon']));
            map.pressPointer();
            return created[0]!;
        }

        /** How far the edge of the buffer is from the pointer, as a share of the distance to the shape. */
        function edgeError(shape: Geometry, to: number[], { bufferFeature }: MapEventMap['buffer:created']) {
            const length = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);
            return length(bufferFeature.getGeometry()!.getClosestPoint(to), to) / length(shape.getClosestPoint(to), to);
        }

        it('is measured on the ground in Web Mercator', async () => {
            const { distance, units } = await pick(new Point(start), pointer);

            expect(units).toBe('meters');
            expect(distance / 1000).toBeCloseTo(183, 0);
        });

        const oslo = { 'EPSG:3857': fromLonLat([10.75, 59.91]), 'EPSG:25833': fromLonLat([10.75, 59.91], 'EPSG:25833') };
        const shapes = {
            point: ([x, y]: number[]) => new Point([x!, y!]),
            line: ([x, y]: number[]) => new LineString([[x! - 3000, y!], [x! + 3000, y!]]),
            polygon: ([x, y]: number[]) => new Polygon([[[x! - 3000, y! - 3000], [x! + 3000, y! - 3000], [x! + 3000, y!], [x! - 3000, y!], [x! - 3000, y! - 3000]]]),
        };
        for (const [projection, center] of Object.entries(oslo)) {
            for (const [name, create] of Object.entries(shapes)) {
                it(`gives a buffer that reaches the pointer around a ${name} in ${projection}`, async () => {
                    const shape = create(center);
                    const to = [center[0]! + 500, center[1]! + 4000];

                    expect(edgeError(shape, to, await pick(shape, to, { projection }))).toBeLessThan(0.01);
                });
            }
        }

        it('is converted to the chosen unit', async () => {
            const shape = new Point(start);
            const inMeters = await pick(shape, pointer);
            for (const [units, metersPerUnit] of [['kilometers', 1000], ['miles', 1609.344], ['feet', 0.3048]] as const) {
                const result = await pick(shape, pointer, { units });

                expect(result.units).toBe(units);
                expect((result.distance * metersPerUnit) / inMeters.distance).toBeCloseTo(1, 5);
                expect(edgeError(shape, pointer, result)).toBeLessThan(0.01);
            }
        });

        it('is reported for the buffer that is shown when the user clicks right after moving', async () => {
            const first = [pointer[0]!, pointer[1]!];
            const expected = await pick(new Point(start), first);

            const { map, created, finishShape, drawn } = await setup({ interactive: true });
            finishShape(new Point(start));
            map.movePointer(first);
            await vi.waitFor(() => expect(drawn()).toEqual(['Polygon']));
            await wait(100); // Moves are only handled every 90 ms
            map.movePointer([0, 0]);
            map.pressPointer();

            expect(created[0]!.distance).toBe(expected.distance);
        });
    });
});
