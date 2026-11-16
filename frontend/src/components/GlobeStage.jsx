import { useEffect, useMemo, useRef, useState } from "react";
import Globe from "react-globe.gl";
import earthTexture from "../assets/earth-blue-marble.png";
import GlobeFallback from "./GlobeFallback.jsx";

const GLOBE_READY_TIMEOUT_MS = 12000;

function hasVerifiedCoordinates(airport) {
  const latitude = Number(airport.coordinates?.latitude);
  const longitude = Number(airport.coordinates?.longitude);
  return Boolean(airport.coordinateProvenance?.source)
    && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
    && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
}

function supportsWebGL() {
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!context) return false;
    context.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function useReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return undefined;
    const update = () => setReducedMotion(query.matches);
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return reducedMotion;
}

export default function GlobeStage({ airports = [], reachableDestinations = [], departureCode = "", destinationCode = "", selectionState = "chooseDeparture", onAirportSelect }) {
  const globeRef = useRef(null);
  const stageRef = useRef(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [webglAvailable, setWebglAvailable] = useState(null);
  const [textureState, setTextureState] = useState("loading");
  const [displayState, setDisplayState] = useState("loading");
  const [failureReason, setFailureReason] = useState("");
  const [userInteracted, setUserInteracted] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const reducedMotion = useReducedMotion();
  const textureStateRef = useRef(textureState);
  textureStateRef.current = textureState;

  useEffect(() => {
    let active = true;
    setWebglAvailable(supportsWebGL());
    setTextureState("loading");
    setFailureReason("");
    setDisplayState("loading");

    const image = new Image();
    image.onload = () => { if (active) setTextureState("ready"); };
    image.onerror = () => {
      if (!active) return;
      setTextureState("error");
      setFailureReason("The bundled NASA Earth texture could not be loaded. Check the frontend asset request and retry.");
    };
    image.src = earthTexture;

    return () => {
      active = false;
      image.onload = null;
      image.onerror = null;
    };
  }, [retryCount]);

  useEffect(() => {
    const element = stageRef.current;
    if (!element) return undefined;
    const resize = () => setDimensions({ width: element.clientWidth, height: element.clientHeight });
    resize();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(resize);
      observer.observe(element);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => {
    if (webglAvailable === false) {
      setFailureReason("WebGL is unavailable or blocked in this browser. Showing the textured Earth fallback.");
      setDisplayState("fallback");
    } else if (textureState === "error") {
      setDisplayState("fallback");
    }
  }, [textureState, webglAvailable]);

  useEffect(() => {
    if (displayState !== "loading") return undefined;
    const timeout = window.setTimeout(() => {
      setFailureReason((current) => current || (textureStateRef.current === "ready"
        ? "The WebGL globe did not become ready within 12 seconds. Showing the textured Earth fallback."
        : "The local Earth texture did not load within 12 seconds. Showing the fallback and airport list."));
      setDisplayState("fallback");
    }, GLOBE_READY_TIMEOUT_MS);
    return () => window.clearTimeout(timeout);
  }, [displayState, retryCount]);

  const points = useMemo(() => airports.filter(hasVerifiedCoordinates).map((airport) => ({
    ...airport,
    lat: Number(airport.coordinates.latitude),
    lng: Number(airport.coordinates.longitude),
    isDeparture: airport.code === departureCode,
    isDestination: airport.code === destinationCode,
    isReachable: reachableDestinations.some((destination) => destination.code === airport.code),
    label: `${airport.code} · ${airport.cityName || airport.city?.name || airport.name}`,
  })), [airports, reachableDestinations, departureCode, destinationCode]);

  const arcs = useMemo(() => {
    const departure = airports.find((airport) => airport.code === departureCode);
    if (!departure || !hasVerifiedCoordinates(departure)) return [];
    return reachableDestinations.filter(hasVerifiedCoordinates).map((destination) => ({
      startLat: Number(departure.coordinates.latitude),
      startLng: Number(departure.coordinates.longitude),
      endLat: Number(destination.coordinates.latitude),
      endLng: Number(destination.coordinates.longitude),
      label: `${departure.code} to ${destination.code} · scheduled route`,
    }));
  }, [airports, departureCode, reachableDestinations]);

  useEffect(() => {
    if (displayState !== "ready" || !globeRef.current) return;
    try {
      const globe = globeRef.current;
      const controls = globe.controls();
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.autoRotate = !reducedMotion && !userInteracted;
      controls.autoRotateSpeed = 0.22;
      controls.minDistance = 135;
      controls.maxDistance = 500;
      globe.renderer().setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      const material = globe.globeMaterial();
      material.color?.set("#c8d7df");
      material.emissive?.set("#07111d");
      material.emissiveIntensity = 0.12;
      material.shininess = 5;
    } catch (error) {
      setFailureReason(`The WebGL globe could not finish initializing: ${error.message || "renderer setup failed"}`);
      setDisplayState("fallback");
    }
  }, [displayState, reducedMotion, userInteracted]);

  useEffect(() => {
    if (displayState !== "ready" || !globeRef.current) return;
    const targetCode = selectionState === "routeSelected" && destinationCode ? destinationCode : departureCode;
    const selected = airports.find((airport) => airport.code === targetCode);
    if (selected && hasVerifiedCoordinates(selected)) {
      try {
        globeRef.current.pointOfView({ lat: selected.coordinates.latitude, lng: selected.coordinates.longitude, altitude: 1.9 }, reducedMotion ? 0 : 1100);
      } catch (error) {
        setFailureReason(`The globe camera could not move to the selected airport: ${error.message || "camera update failed"}`);
        setDisplayState("fallback");
      }
    }
  }, [airports, departureCode, destinationCode, displayState, reducedMotion, selectionState]);

  useEffect(() => {
    if (displayState !== "ready" || !globeRef.current) return undefined;
    let canvas;
    try { canvas = globeRef.current.renderer().domElement; }
    catch { return undefined; }
    const handleContextLoss = (event) => {
      event.preventDefault();
      setFailureReason("The browser lost the WebGL graphics context. The textured Earth fallback is available; retry the interactive globe when ready.");
      setDisplayState("fallback");
    };
    canvas.addEventListener("webglcontextlost", handleContextLoss, false);
    return () => canvas.removeEventListener("webglcontextlost", handleContextLoss, false);
  }, [displayState]);

  function retryGlobe() {
    setUserInteracted(false);
    setDisplayState("loading");
    setWebglAvailable(null);
    setTextureState("loading");
    setRetryCount((count) => count + 1);
  }

  function markInteraction() {
    setUserInteracted(true);
  }

  if (displayState === "fallback") return <GlobeFallback reason={failureReason} onRetry={retryGlobe} />;

  return <div className="globe-stage" ref={stageRef} onPointerDown={markInteraction} onWheel={markInteraction} onTouchStart={markInteraction}>
    {displayState !== "ready" && <div className="globe-loading" role="status"><span className="loading-orbit" /><span>{textureState === "ready" ? "Starting the interactive Earth…" : "Loading the local Earth texture…"}</span></div>}
    {webglAvailable && textureState === "ready" && dimensions.width > 0 && dimensions.height > 0 && displayState !== "fallback" && <Globe
      key={retryCount}
      ref={globeRef}
      width={dimensions.width}
      height={dimensions.height}
      globeImageUrl={earthTexture}
      backgroundColor="#050b19"
      showGlobe
      showAtmosphere
      atmosphereColor="#82c8dc"
      atmosphereAltitude={0.16}
      enablePointerInteraction
      pointsData={points}
      pointLat="lat"
      pointLng="lng"
      pointLabel="label"
      pointAltitude={0.012}
      pointRadius={(point) => point.isDeparture || point.isDestination ? 0.48 : point.isReachable ? 0.34 : 0.2}
      pointColor={(point) => point.isDeparture ? "#f1d49c" : point.isDestination ? "#f4ead4" : point.isReachable ? "#7bd6c9" : "#c6d5dd"}
      pointsTransitionDuration={reducedMotion ? 0 : 350}
      onPointClick={(point) => { markInteraction(); onAirportSelect?.(point); }}
      arcsData={arcs}
      arcColor={() => ["rgba(241,212,156,0.88)", "rgba(123,214,201,0.42)"]}
      arcAltitudeAutoScale={0.38}
      arcStroke={0.45}
      arcDashLength={0.45}
      arcDashGap={0.24}
      arcDashAnimateTime={reducedMotion ? 0 : 2600}
      arcLabel="label"
      onGlobeReady={() => setDisplayState("ready")}
      onGlobeClick={markInteraction}
      onGlobeRightClick={markInteraction}
    />}
    {displayState === "ready" && <span className="globe-selection-state" aria-live="polite">{selectionState === "routeSelected" ? "ROUTE SELECTED" : selectionState === "chooseDestination" ? "CHOOSE A REACHABLE DESTINATION" : "CHOOSE A DEPARTURE"}</span>}
  </div>;
}
