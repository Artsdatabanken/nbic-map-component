// playground/ui.ts
import { nbicMapPresets } from '../src';
import { MapAPI } from '../src/api/MapAPI';
import type { DrawKind, DrawStyleOptions, PlaceSearchResult } from '../src/api/types';

type UiLayers = {
  cluster: string;
  polygon: string;
  accuracy: string;
};

type WireUiConfig = {
  map: MapAPI;
  log: (msg: string) => void;
  renderFeatures: () => void;
  layers: UiLayers;
  baseLayerIds: string[];
  overlayLayerIds: string[];
};

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el;
}

export function wireUi(cfg: WireUiConfig) {
  const { map, log, renderFeatures, layers, baseLayerIds, overlayLayerIds } = cfg;  
  log('Available layers: ' + Object.values(layers).join(', '));
  // --- base layer select
  const baseSelect = $('baseSelect') as HTMLSelectElement;
  baseSelect.innerHTML = baseLayerIds
    .map((id) => `<option value="${id}">${id}</option>`)
    .join('');
  baseSelect.addEventListener('change', () => {
    const id = baseSelect.value;
    for (const b of baseLayerIds) map.setLayerVisibility(b, b === id);
    log(`base: ${id}`);
  });

  const btnFitNorway = $('btnFitNorway') as HTMLButtonElement;
  btnFitNorway.addEventListener('click', () => {
    const coordinate = nbicMapPresets.norwayCoordinate;
    const transformCoordsFrom = map.transformCoordsFrom([coordinate[0], coordinate[1]], 'EPSG:4326', 'EPSG:3857');
    map.setCenter(transformCoordsFrom);
    map.setZoom(4);
    log('view: fit Norway');
  });

  // ---- place search ----
  const placeSearch = $('placeSearch') as HTMLInputElement;
  const placeResults = $('placeResults');
  let placeSearchTimer: number | undefined;
  let placeSearchController: AbortController | undefined;

  const goToPlace = (place: PlaceSearchResult) => {
    map.setCenter(map.transformCoordsFrom([place.coordinates.lon, place.coordinates.lat], 'EPSG:4326', 'EPSG:3857'));
    map.setZoom(place.zoomLevel);
    log(`place: ${place.name} (${place.type}) zoom=${place.zoomLevel.toFixed(2)}`);
  };

  const renderPlaces = (places: PlaceSearchResult[]) => {
    placeResults.replaceChildren(
      ...places.map((place) => {
        const button = document.createElement('button');
        button.type = 'button';
        const details = document.createElement('small');
        details.textContent = [place.type, place.language, ...place.municipalities, ...place.counties].join(' · ');
        button.append(place.name, details);
        button.addEventListener('click', () => goToPlace(place));
        return button;
      }),
    );
  };

  placeSearch.addEventListener('input', () => {
    window.clearTimeout(placeSearchTimer);
    placeSearchController?.abort();
    placeSearchTimer = window.setTimeout(async () => {
      const controller = new AbortController();
      placeSearchController = controller;
      try {
        renderPlaces(await map.searchPlaces(placeSearch.value, { signal: controller.signal }));
      } catch (err) {
        if ((err as Error).name !== 'AbortError') log(`place search failed: ${String(err)}`);
      }
    }, 300);
  });
  // ---- helpers ----
  const bindClick = (id: string, fn: () => void) => $(id).addEventListener('click', fn);

  // ---- draw buttons ----
    const drawKind = $('drawKind') as HTMLSelectElement;
    const drawStart = $('drawStart') as HTMLButtonElement;
    const drawStop = $('drawStop') as HTMLButtonElement;
    const drawUndo = $('drawUndo') as HTMLButtonElement;
    const drawFinish = $('drawFinish') as HTMLButtonElement;
    const drawAbort = $('drawAbort') as HTMLButtonElement;
    const drawClear = $('drawClear') as HTMLButtonElement;

    const editingEnabled = $('editingEnabled') as HTMLInputElement;
    const verticesPersistent = $('verticesPersistent') as HTMLInputElement;
    const interactiveBuffer = $('interactiveBuffer') as HTMLInputElement;

    const selectedStroke = $('selectedStroke') as HTMLInputElement;
  function setDisabled(el: HTMLElement, disabled: boolean) {
    (el as HTMLButtonElement).disabled = disabled;
  }
    let isDrawing = false;
    const refreshDrawButtons = () => {
      setDisabled(drawStart, isDrawing);
      setDisabled(drawUndo, !isDrawing);
      setDisabled(drawFinish, !isDrawing);
      setDisabled(drawAbort, !isDrawing);
    };
    refreshDrawButtons();

    drawStart.addEventListener('click', () => {
      const kind = drawKind.value as DrawKind;
      const style: DrawStyleOptions = {
        strokeColor: selectedStroke.value,
        strokeWidth: 3,
        fillColor: 'rgba(0,255,0,0.12)',
        text: kind === 'Text'
          ? {
              label: 'location_pin',
              font: 'normal normal 400 36px "Material Icons"',
              fillColor: selectedStroke.value,
              strokeColor: 'transparent',
              strokeWidth: 0,
              offsetY: -10,
            }
          : undefined,
      };
      map.startDrawing({ kind, style, snap: true, buffer: interactiveBuffer.checked ? {interactive: true} : undefined });
      isDrawing = true;
      refreshDrawButtons();
      log(`draw:start ${kind}`);
    });

    drawUndo.addEventListener('click', () => map.undoLastPoint());
    drawStop.addEventListener('click', () => map.stopDrawing());
    drawFinish.addEventListener('click', () => map.finishCurrent());
    drawAbort.addEventListener('click', () => map.abortCurrent());
    drawClear.addEventListener('click', () => map.clearDrawn());

    // --- editing
    const applyEditing = () => {
      if (!editingEnabled.checked) {
        map.disableDrawEditing();
        log('editing: off');
        return;
      }
      map.enableDrawEditing({
        showVertices: true,
        showVerticesPersistent: verticesPersistent.checked,
        vertexStyle: { strokeColor: '#1976d2', strokeWidth: 2, fillColor: '#fff', pointRadius: 5 },
      });
      log(`editing: on (persistent=${verticesPersistent.checked})`);
    };
    editingEnabled.addEventListener('change', applyEditing);
    verticesPersistent.addEventListener('change', applyEditing);
    applyEditing();

  // --- react to events (to keep UI in sync)
    map.on('draw:start', () => {
      isDrawing = true;
      refreshDrawButtons();
    });
    map.on('draw:end', () => {
      isDrawing = false;
      refreshDrawButtons();
    });
    map.on('draw:cleared', () => {
      isDrawing = false;
      refreshDrawButtons();
    });

  // --- overlay toggles
    const overlayToggles = $('overlayToggles');
    overlayToggles.innerHTML = '';
    for (const id of overlayLayerIds) {
      const row = document.createElement('label');
      row.className = 'row';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = true;
      cb.addEventListener('change', () => {
        map.setLayerVisibility(id, cb.checked);
        log(`overlay ${id}: ${cb.checked ? 'on' : 'off'}`);
      });
      const span = document.createElement('span');
      span.textContent = id;
      row.append(cb, span);
      overlayToggles.appendChild(row);
    }

  // ---- misc ----
  bindClick('btnActivateHover', () => map.activateHoverInfo());
  bindClick('btnDeactivateHover', () => map.deactivateHoverInfo());
  bindClick('btnClearLog', () => {
    const el = document.getElementById('eventLog');
    if (el) el.textContent = '';
  });

  // Refresh feature dump when actions happen (optional)
  renderFeatures();
  log('UI wired.');
}
