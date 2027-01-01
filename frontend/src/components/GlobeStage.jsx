import { useEffect, useMemo, useRef, useState } from "react";
import { verified, routeArcs } from "../routes.js";
import Globe from "react-globe.gl";
import earthTexture from "../assets/earth-blue-marble.png";
import GlobeFallback from "./GlobeFallback.jsx";

const GLOBE_READY_TIMEOUT_MS = 12000;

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

export default function GlobeStage({ airports = [], reachableDestinations = [], departureCode = "", destinationCode = "", onAirportSelect }) {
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
  }, [retryCount]);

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

  const departure = airports.find((airport) => airport.code === departureCode);
  const destination = reachableDestinations.find((airport) => airport.code === destinationCode);
  const points = useMemo(() => (departure ? [departure, ...(destination ? [destination] : reachableDestinations)] : airports).filter(verified).map((airport) => ({
    ...airport,
    lat: Number(airport.coordinates.latitude),
    lng: Number(airport.coordinates.longitude),
    isDeparture: airport.code === departureCode,
    isDestination: airport.code === destinationCode,
    isReachable: reachableDestinations.some((destination) => destination.code === airport.code),
    label: `${airport.code} · ${airport.cityName || airport.city?.name || airport.name}`,
  })), [airports, departure, destination, reachableDestinations, departureCode, destinationCode]);

  const arcs = useMemo(() => routeArcs(departure, destination), [departure, destination]);

  useEffect(() => {
    if (displayState !== "ready" || !globeRef.current) return;
    try {
      const globe = globeRef.current;
      const controls = globe.controls();
      controls.enableZoom = false;
      controls.enableDamping = !reducedMotion;
      controls.dampingFactor = 0.08;
      controls.autoRotate = !reducedMotion && !userInteracted && !departureCode;
      controls.autoRotateSpeed = 0.22;
      controls.minDistance = 135;
      controls.maxDistance = 500;
      globe.renderer().setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    } catch (error) {
      setFailureReason(`The WebGL globe could not finish initializing: ${error.message || "renderer setup failed"}`);
      setDisplayState("fallback");
    }
  }, [displayState, reducedMotion, userInteracted, departureCode]);

  useEffect(() => {
    if (displayState !== "ready" || !globeRef.current) return;
    const selected = verified(destination) ? destination : departure;
    if (!verified(selected)) {
      globeRef.current.pointOfView({ lat: 19, lng: 76, altitude: 1.78 }, 0);
    } else {
      try {
        globeRef.current.pointOfView({ lat: selected.coordinates.latitude, lng: selected.coordinates.longitude, altitude: 1.78 }, reducedMotion ? 0 : 700);
      } catch (error) {
        setFailureReason(`The globe camera could not move to the selected airport: ${error.message || "camera update failed"}`);
        setDisplayState("fallback");
      }
    }
  }, [departure, destination, displayState, reducedMotion]);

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

  return <div className="globe-stage" ref={stageRef} onPointerDown={markInteraction} onTouchStart={markInteraction}>
    {displayState !== "ready" && <div className="globe-loading" role="status"><span className="loading-orbit" /><span>{textureState === "ready" ? "Starting the interactive Earth…" : "Loading the local Earth texture…"}</span></div>}
    {webglAvailable && textureState === "ready" && dimensions.width > 0 && dimensions.height > 0 && displayState !== "fallback" && <Globe
      key={retryCount}
      ref={globeRef}
      width={dimensions.width}
      height={dimensions.height}
      globeImageUrl={earthTexture}
      backgroundColor="rgba(0,0,0,0)"
      animateIn={!reducedMotion}
      showGlobe
      showAtmosphere
      atmosphereColor="#82c8dc"
      atmosphereAltitude={0.105}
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
      arcColor={() => "#ffc16b"}
      arcAltitudeAutoScale={0.32}
      arcStroke={0.18}
      arcsTransitionDuration={reducedMotion ? 0 : 350}
      onGlobeReady={() => setDisplayState("ready")}
      onGlobeClick={markInteraction}
      onGlobeRightClick={markInteraction}
    />}
    {displayState === "ready" && <span className="globe-hint">{destination && !arcs.length ? "Route unavailable on map · missing sourced coordinates" : "Drag to rotate"}</span>}
  </div>;
}
