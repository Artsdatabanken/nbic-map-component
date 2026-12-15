# nbic-map-component

Shared, framework-agnostic map component built on OpenLayers, designed to be used by host applications (Angular, React, Lit, plain TS/JS) through a stable API.

The library separates what the host application wants to do (MapApi) from how it is rendered (MapEngine / OpenLayers), making it easier to maintain, test, and extend.

---

## Architecture
```bash
The architecture is intentionally layered:

Host app (Angular/React/Lit/vanilla)
   |
   |  calls methods + subscribes to events
   v
MapApi (public facade)
   |
   |  delegates 1:1 to an engine, keeps public types stable
   v
MapEngine (interface)
   |
   |  concrete implementation chosen at runtime (or build-time)
   v
OlMapEngine (OpenLayers implementation)
   |
   +--> LayerRegistry (indexes layers/sources)
   +--> Adapters (LayerDef -> OL layer, StyleDef -> OL style, SourceDef -> OL source)
   +--> Controllers (Draw / Hover / Select / Geo / Controls / Zoom)
   |
   v
OpenLayers (ol/Map, ol/layer, ol/source, ol/interaction, ol/style)
```

### Design description
```bash
The host application (Angular, React, Lit, etc.):
	•	Owns application state
	•	Decides when and what to draw (layers, features, interactions)
	•	Talks only to MapApi

It never accesses OpenLayers directly.

MapApi
	•	Public API exposed by nbic-map-component
	•	Stable contract for host applications
	•	Methods like:
	•	adding/removing layers
	•	starting/stopping drawing
	•	selecting features
	•	controlling interactions

MapEngine
	•	Internal orchestration layer
	•	Translates MapApi calls into engine actions
	•	An interface only. It uses OpenLayers types, but contains no map logic
	•	Makes it possible to swap rendering engines in the future

OlMapEngine
	•	Concrete implementation using OpenLayers
	•	Owns:
	•	ol/Map
	•	layers, sources, interactions
	•	OpenLayers-specific logic (cluster, hover, select, draw)

Why this design?
	•	Clear separation of concerns
	•	Host apps stay simple and future-proof
	•	OpenLayers complexity is fully encapsulated
	•	Easier testing and playground setup
````
---

## Internal structure
```bash
src/
├─ api/
│  ├─ MapAPI.ts         # Public facade, exported as NbicMapComponent
│  ├─ types.ts          # Public types
│  ├─ events.ts         # Public events
│  ├─ config.schema.ts  # Validates the config passed to createMap
│  └─ config-loader.ts  # Adds the sources and layers from the config
│
├─ core/
│  ├─ MapEngine.ts      # Internal engine interface
│  ├─ projections.ts    # UTM projections and their valid extents
│  ├─ geojson/          # GeoJSON builders
│  ├─ place-search/     # Geonorge place search
│  ├─ registry/         # Shared sources that layers refer to by id
│  ├─ state/            # Event emitter
│  └─ ol/
│     ├─ OlMapEngine.ts
│     ├─ adapters/      # Layer / source / style adapters
│     ├─ controls/      # Map controls
│     ├─ geo/           # Geolocation
│     ├─ interactions/  # Draw and hover
│     ├─ layers/        # LayerRegistry, base-layer logic
│     ├─ select/        # Feature selection
│     ├─ utils/         # Geometry, coordinate and picking helpers
│     └─ zoom/          # Zoom and ground resolution
│
├─ presets/             # Predefined layers & sources (WMTS, base maps)
├─ tokens/              # Norge i bilder token handling
├─ factory.ts           # createMap
└─ index.ts             # Public entry point
```

---

## 🚀 Getting started

### Install dependencies

```bash
npm install
```
### Build the library
```bash
npm run build
```
### Run tests
```bash
npm run test
npm run test:watch
```
### Lint and type check
```bash
npm run lint
npm run typecheck
```

## 🧪 Playground (local testing)
This repo includes a small Vite-powered playground to test the component in the browser.

### Start it
```bash
npm run dev
```

## 📖 Usage
### Install via npm
```bash
npm install @artsdatabanken/nbic-map-component
```
Include the OpenLayers styles in the app, for example in the global stylesheet:
```css
@import 'ol/ol.css';
```
### Basic usage in Angular
```ts
import { MapEvents, NbicMapComponent, nbicMapPresets } from '@artsdatabanken/nbic-map-component';
import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild } from '@angular/core';

@Component({ selector: 'app-root', templateUrl: './app.component.html', styleUrl: './app.component.css' })
export class AppComponent implements AfterViewInit, OnDestroy {
  @ViewChild('mapEl', { static: true }) mapEl!: ElementRef<HTMLDivElement>;
  private map!: InstanceType<typeof NbicMapComponent>;

  ngAfterViewInit(): void {
    this.map = new NbicMapComponent({
          target: this.mapEl.nativeElement,
          projection: 'EPSG:3857',          // View must match WMTS projection
          center: [1157722.7042500454, 9208962.278247332],
          zoom: 4,
          minZoom: 1,
          maxZoom: 18,
          enableRotation: false,            // Keep the map facing north. Rotation is on by default
          controls: { scaleLine: true, fullscreen: true, geolocation: true, zoom: true, attribution: true },
        });

    this.map.on(MapEvents.Ready, () => {
          this.map.addLayer(nbicMapPresets.topografiskBaseLayer);
          this.map.activateHoverInfo();
        });
  }

  ngOnDestroy(): void {
    this.map.destroy();
  }
}
```
### html
```html
<div #mapEl class="map"></div>
```
### css
```css
.map {
    height: 60vh;
    width: 100%;
}
```

### Place search
`map.searchPlaces(query, options?)` does a prefix search in [Geonorge stedsnavn](https://ws.geonorge.no/stedsnavn/v1/#/default/get_navn) straight from the browser and returns one `PlaceSearchResult` per spelling (Tromsø, Romsa and Tromssa are three results with the same `placeId`).

- `zoomLevel` suits the place type (a church gets closer than a fjord) and is computed for this map's view, so it can be passed straight to `setZoom`.
- `coordinates` are WGS84 `{ lat, lon }`.
- Options: `signal`, `limit` (default 10, max 500), `fuzzy`, `municipalityNumbers`, `countyNumbers`.
- Abort `signal` to cancel. The promise then rejects with an `AbortError`.

The zoom per type lives in `src/core/place-search/place-zoom.ts`.

Debounced search with RxJS:
```ts
const places$ = term$.pipe(
  debounceTime(300),
  distinctUntilChanged(),
  switchMap((term) => new Observable<PlaceSearchResult[]>((subscriber) => {
    const controller = new AbortController();
    map.searchPlaces(term, { signal: controller.signal })
      .then((places) => { subscriber.next(places); subscriber.complete(); }, (err) => subscriber.error(err));
    return () => controller.abort();
  })),
);

// on select
map.setCenter(map.transformCoordsFrom([place.coordinates.lon, place.coordinates.lat], 'EPSG:4326', 'EPSG:25833'));
map.setZoom(place.zoomLevel);
```