import { useEffect, useRef, useState } from "react";
import { geoOrthographic, geoPath, type GeoPermissibleObjects } from "d3-geo";
import type { Country } from "./types";

type World = {
  features: Array<
    GeoPermissibleObjects & {
      properties?: Record<string, string | number | null>;
    }
  >;
};

type GlobeProps = {
  countries: Country[];
  activeCountryCode?: string;
  onSelect: (country: Country) => void;
};

function featureCode(feature: World["features"][number]): string {
  const properties = feature.properties || {};
  const preferred = properties.ISO_A2_EH || properties.ISO_A2;
  if (preferred && preferred !== "-99") return String(preferred);
  return String(properties.ADM0_A3 || "");
}

export function Globe({ countries, activeCountryCode, onSelect }: GlobeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rotationRef = useRef(-20);
  const tiltRef = useRef(-6);
  const draggingRef = useRef(false);
  const lastPointRef = useRef({ x: 0, y: 0 });
  const dragDistanceRef = useRef(0);
  const hoveredRef = useRef<Country | null>(null);
  const selectRef = useRef(onSelect);
  const [world, setWorld] = useState<World | null>(null);
  const [hovered, setHovered] = useState<Country | null>(null);

  useEffect(() => {
    selectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    let cancelled = false;
    fetch("/countries.geojson")
      .then((response) => response.json() as Promise<World>)
      .then((world) => {
        if (!cancelled) setWorld(world);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const countryByCode = new Map(countries.map((country) => [country.code, country]));
    let frame = 0;
    let lastDraw = 0;
    let projection = geoOrthographic();
    let path = geoPath(projection, context);

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const density = Math.min(window.devicePixelRatio || 1, 2);
      const targetWidth = Math.round(rect.width * density);
      const targetHeight = Math.round(rect.height * density);
      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }
      context.setTransform(density, 0, 0, density, 0, 0);
      context.clearRect(0, 0, rect.width, rect.height);

      const radius = Math.min(rect.width, rect.height) * 0.41;
      const centerX = rect.width / 2;
      const centerY = rect.height / 2;
      projection = geoOrthographic()
        .translate([centerX, centerY])
        .scale(radius)
        .rotate([rotationRef.current, tiltRef.current])
        .clipAngle(90)
        .precision(0.5);
      path = geoPath(projection, context);

      const ocean = context.createRadialGradient(
        centerX - radius * 0.3,
        centerY - radius * 0.35,
        radius * 0.05,
        centerX,
        centerY,
        radius,
      );
      ocean.addColorStop(0, "#49675a");
      ocean.addColorStop(0.7, "#263c31");
      ocean.addColorStop(1, "#14251d");
      context.fillStyle = ocean;
      context.beginPath();
      context.arc(centerX, centerY, radius, 0, Math.PI * 2);
      context.fill();

      for (const feature of world?.features || []) {
        const code = featureCode(feature);
        const country = countryByCode.get(code);
        const isHovered = country?.code === hoveredRef.current?.code;
        const isActive = code === activeCountryCode;
        context.beginPath();
        path(feature);
        context.fillStyle = isHovered
          ? "#f3a36f"
          : isActive
            ? "#e76f36"
            : country?.tried
              ? "#c9f36b"
              : "#638171";
        context.fill();
        context.strokeStyle = isHovered ? "#fffdf7" : isActive ? "#ffc3a0" : "#e9efe733";
        context.lineWidth = isHovered ? 2 : isActive ? 1.6 : 0.7;
        context.stroke();
      }

      context.strokeStyle = "#ffffff38";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(centerX, centerY, radius, 0, Math.PI * 2);
      context.stroke();
    };

    const countryAt = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const feature = world?.features.find((candidate) => {
        context.beginPath();
        path(candidate);
        return context.isPointInPath(x, y);
      });
      return feature ? countryByCode.get(featureCode(feature)) || null : null;
    };

    const onPointerDown = (event: PointerEvent) => {
      draggingRef.current = true;
      dragDistanceRef.current = 0;
      lastPointRef.current = { x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (draggingRef.current) {
        const dx = event.clientX - lastPointRef.current.x;
        const dy = event.clientY - lastPointRef.current.y;
        rotationRef.current += dx * 0.35;
        tiltRef.current = Math.max(-80, Math.min(80, tiltRef.current + dy * 0.3));
        dragDistanceRef.current += Math.hypot(dx, dy);
        lastPointRef.current = { x: event.clientX, y: event.clientY };
        hoveredRef.current = null;
        setHovered(null);
        draw();
        return;
      }
      const country = countryAt(event.clientX, event.clientY);
      hoveredRef.current = country;
      setHovered(country);
      draw();
    };
    const onPointerUp = (event: PointerEvent) => {
      const country = countryAt(event.clientX, event.clientY);
      draggingRef.current = false;
      if (dragDistanceRef.current < 7 && country) selectRef.current(country);
    };
    const onPointerLeave = () => {
      draggingRef.current = false;
      hoveredRef.current = null;
      setHovered(null);
      draw();
    };

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mobile = window.matchMedia("(max-width: 700px)").matches;
    const animate = (time: number) => {
      if (!mobile && !prefersReducedMotion && !draggingRef.current && !hoveredRef.current && time - lastDraw > 45) {
        rotationRef.current += 0.08;
        lastDraw = time;
        draw();
      }
      frame = requestAnimationFrame(animate);
    };

    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointerleave", onPointerLeave);
    draw();
    frame = requestAnimationFrame(animate);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
    };
  }, [activeCountryCode, countries, world]);

  return (
    <div className="globe-stage">
      <canvas
        ref={canvasRef}
        aria-label="Interactive globe. Drag to rotate or select a highlighted destination. Use destination search for small countries."
      />
      {hovered && (
        <div className="globe-tooltip" aria-hidden="true">
          <strong>{hovered.name}</strong>
          <span>{hovered.tried ? `${hovered.visitCount} visit${hovered.visitCount === 1 ? "" : "s"}` : "Not explored yet"}</span>
        </div>
      )}
      <span className="globe-hint">Drag to explore · tap a country</span>
    </div>
  );
}
