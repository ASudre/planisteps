import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import { gettingThereOrBack, hasPlace, nights, transportPlace } from '../itinerary';
import { spread } from '../spread';
import type { Step } from '../steps';
import { daysBetween } from './format';
import { cardNumbers } from './Timeline';

export type Preview = Pick<Step, 'id' | 'type'> & { lat: number; lon: number };

interface Props {
  steps: Step[];
  preview?: Preview;
  activeId?: string;
  onSelect: (step: Step) => void;
}

export function MapView({ steps, preview, activeId, onSelect }: Props) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(null);
  const layer = useRef<L.LayerGroup>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const outside = useRef(new Set<string>());
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    const created = L.map(element.current!, { zoomControl: false, worldCopyJump: true }).setView([30, 10], 2);
    L.control.zoom({ position: 'topright' }).addTo(created);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(created);
    map.current = created;
    layer.current = L.layerGroup().addTo(created);
    const observer = new ResizeObserver(() => created.invalidateSize());
    observer.observe(element.current!);
    return () => {
      observer.disconnect();
      created.remove();
    };
  }, []);

  useEffect(() => {
    layer.current!.clearLayers();
    markers.current.clear();
    outside.current.clear();
    const points: L.LatLngTuple[] = [];
    const all: L.LatLngTuple[] = [];
    const visited: L.LatLngTuple[] = [];
    const drawn: L.Marker[] = [];
    const numbers = cardNumbers(steps);
    steps.forEach((step) => {
      if (step.lat === undefined || step.lon === undefined || !hasPlace(step, steps)) return;
      // Activities of a stay are small dots, off the route.
      const number = numbers.get(step.id!);
      if (number) points.push([step.lat, step.lon]);
      all.push([step.lat, step.lon]);
      // Getting there and back is often far from the rest: it should not set the zoom.
      if (gettingThereOrBack(step, steps)) outside.current.add(step.id!);
      else visited.push([step.lat, step.lon]);
      const title = document.createElement('span');
      title.textContent = step.title; // as text, never as HTML
      const marker = L.marker([step.lat, step.lon], {
        icon: L.divIcon({
          className: `pin ${step.type}${number ? '' : ' dot'}`,
          html: `<span>${number ?? ''}</span>`,
          iconSize: number ? [32, 32] : [18, 18],
        }),
        title: step.title,
      })
        .bindTooltip(title, { direction: 'top', offset: [0, -16] })
        .on('click', () => select.current(step))
        .addTo(layer.current!);
      markers.current.set(step.id!, marker);
      drawn.push(marker);
    });
    if (points.length > 1) {
      L.polyline(points, { color: '#ff5d73', weight: 3, dashArray: '2 8', lineCap: 'round' }).addTo(layer.current!);
    }
    // The days of each overnight transport, halfway along its part of the route.
    const first = steps[0]?.start.slice(0, 10);
    const dayNumber = (date: string) => daysBetween(first, date.slice(0, 10)) + 1;
    const located = (s: Step) => numbers.has(s.id!) && s.lat !== undefined && hasPlace(s, steps);
    steps.forEach((step, index) => {
      // Not the legs getting there and back.
      if (step.type !== 'transport' || nights(step) < 1 || gettingThereOrBack(step, steps)) return;
      const place = transportPlace(step, steps);
      const from = place === 'from' ? step : steps.slice(0, index).reverse().find(located);
      const to = place === 'to' ? step : steps.slice(index + 1).find(located);
      if (from?.lat === undefined || to?.lat === undefined) return;
      // Halfway on screen, which is not halfway in latitude.
      const { project, unproject } = L.CRS.EPSG3857;
      const middle = project.call(L.CRS.EPSG3857, L.latLng(from.lat, from.lon!))
        .add(project.call(L.CRS.EPSG3857, L.latLng(to.lat, to.lon!)))
        .divideBy(2);
      const label = L.marker(unproject.call(L.CRS.EPSG3857, middle), {
        icon: L.divIcon({
          className: 'leg',
          html: `<span>🌙 Day ${dayNumber(step.start)} → ${dayNumber(step.end)}</span>`,
          iconSize: [0, 0],
        }),
      })
        .on('click', () => select.current(step))
        .addTo(layer.current!);
      drawn.push(label);
    });
    // Pins and labels too close to be all seen move apart, again at each zoom level.
    const moveApart = () => {
      const offsets = spread(
        drawn.map((marker) => {
          const icon = marker.getElement()!;
          // The icon of a label has no size of its own.
          const shown = (icon.classList.contains('leg') ? icon.firstElementChild : icon) as HTMLElement;
          const { x, y } = map.current!.project(marker.getLatLng());
          return { x, y, w: shown.offsetWidth, h: shown.offsetHeight };
        }),
      );
      drawn.forEach((marker, n) => {
        const icon = marker.getElement()!;
        icon.style.marginLeft = `${offsets[n].dx - icon.offsetWidth / 2}px`;
        icon.style.marginTop = `${offsets[n].dy - icon.offsetHeight / 2}px`;
      });
    };
    // With nothing else to frame, show them rather than nothing.
    const framed = visited.length ? visited : all;
    if (framed.length) map.current!.fitBounds(L.latLngBounds(framed), { padding: [48, 48], maxZoom: 12 });
    moveApart();
    map.current!.on('zoomend', moveApart);
    return () => {
      map.current?.off('zoomend', moveApart);
    };
  }, [steps]);

  useEffect(() => {
    markers.current.forEach((marker, id) => {
      marker.getElement()?.classList.toggle('active', id === activeId);
      marker.setZIndexOffset(id === activeId ? 1000 : 0);
    });
    const active = activeId && markers.current.get(activeId);
    // Only move the map when the pin is out of view, so hovering does not make it jump.
    // Never towards the transports left out of the zoom.
    if (active && !outside.current.has(activeId) && !map.current!.getBounds().contains(active.getLatLng())) {
      map.current!.panTo(active.getLatLng());
    }
  }, [activeId, steps]);

  // The place picked in the form, before it is saved. It replaces the saved pin of that step.
  useEffect(() => {
    if (!preview) return;
    const position: L.LatLngTuple = [preview.lat, preview.lon];
    const saved = preview.id ? markers.current.get(preview.id) : undefined;
    saved?.setOpacity(0);
    const marker = L.marker(position, {
      icon: L.divIcon({ className: `pin ${preview.type} active`, html: '<span></span>', iconSize: [32, 32] }),
      zIndexOffset: 2000,
    }).addTo(map.current!);
    if (!map.current!.getBounds().pad(-0.1).contains(position)) map.current!.panTo(position);
    return () => {
      marker.remove();
      saved?.setOpacity(1);
    };
  }, [preview, steps]);

  return <div className="map" ref={element} />;
}
