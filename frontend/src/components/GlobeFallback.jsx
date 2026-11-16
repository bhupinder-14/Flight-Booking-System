import { useEffect, useRef, useState } from "react";
import earthTexture from "../assets/earth-blue-marble.png";

const FALLBACK_SIZE = 640;

function projectEquirectangularToSphere(image, canvas) {
  const source = document.createElement("canvas");
  source.width = image.naturalWidth;
  source.height = image.naturalHeight;
  const sourceContext = source.getContext("2d", { willReadFrequently: true });
  if (!sourceContext || !source.width || !source.height) throw new Error("The Earth texture could not be decoded.");
  sourceContext.drawImage(image, 0, 0);
  const sourcePixels = sourceContext.getImageData(0, 0, source.width, source.height);
  const output = canvas.getContext("2d");
  if (!output) throw new Error("A 2D canvas is not available for the Earth fallback.");

  canvas.width = FALLBACK_SIZE;
  canvas.height = FALLBACK_SIZE;
  const projected = output.createImageData(FALLBACK_SIZE, FALLBACK_SIZE);
  const light = [-0.48, -0.23, 0.85];
  const lightLength = Math.hypot(...light);

  for (let y = 0; y < FALLBACK_SIZE; y += 1) {
    const ny = (2 * (y + 0.5)) / FALLBACK_SIZE - 1;
    for (let x = 0; x < FALLBACK_SIZE; x += 1) {
      const nx = (2 * (x + 0.5)) / FALLBACK_SIZE - 1;
      const radiusSquared = nx * nx + ny * ny;
      if (radiusSquared >= 1) continue;

      const nz = Math.sqrt(1 - radiusSquared);
      const longitude = Math.atan2(nx, nz);
      const latitude = Math.asin(-ny);
      const sourceX = Math.min(source.width - 1, Math.max(0, Math.floor(((longitude / (2 * Math.PI)) + 0.5) * source.width)));
      const sourceY = Math.min(source.height - 1, Math.max(0, Math.floor((0.5 - latitude / Math.PI) * source.height)));
      const sourceOffset = (sourceY * source.width + sourceX) * 4;
      const targetOffset = (y * FALLBACK_SIZE + x) * 4;
      const diffuse = Math.max(0, (nx * light[0] + ny * light[1] + nz * light[2]) / lightLength);
      const shade = 0.34 + diffuse * 0.72;

      projected.data[targetOffset] = Math.min(255, sourcePixels.data[sourceOffset] * shade);
      projected.data[targetOffset + 1] = Math.min(255, sourcePixels.data[sourceOffset + 1] * shade);
      projected.data[targetOffset + 2] = Math.min(255, sourcePixels.data[sourceOffset + 2] * shade);
      projected.data[targetOffset + 3] = 255;
    }
  }

  output.putImageData(projected, 0, 0);
}

export default function GlobeFallback({ reason, onRetry }) {
  const canvasRef = useRef(null);
  const [fallbackState, setFallbackState] = useState("loading");
  const [textureError, setTextureError] = useState("");

  useEffect(() => {
    let active = true;
    const image = new Image();
    const timeout = window.setTimeout(() => {
      if (!active) return;
      setFallbackState("error");
      setTextureError("The local Earth texture did not load in time.");
    }, 12000);

    image.onload = () => {
      if (!active) return;
      try {
        if (!canvasRef.current) throw new Error("The fallback canvas is unavailable.");
        projectEquirectangularToSphere(image, canvasRef.current);
        setFallbackState("ready");
      } catch (error) {
        setFallbackState("error");
        setTextureError(error.message || "The Earth texture could not be projected.");
      } finally {
        window.clearTimeout(timeout);
      }
    };
    image.onerror = () => {
      if (!active) return;
      window.clearTimeout(timeout);
      setFallbackState("error");
      setTextureError("The bundled Earth texture could not be loaded.");
    };
    image.src = earthTexture;

    return () => {
      active = false;
      window.clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
    };
  }, []);

  return <div className="globe-fallback" role="status" aria-label="Static Earth globe fallback">
    <div className={`fallback-earth-orbit ${fallbackState === "ready" ? "fallback-earth-ready" : ""}`}>
      <canvas ref={canvasRef} className="fallback-earth-canvas" aria-label="NASA Blue Marble texture projected onto a shaded sphere" />
      <span className="fallback-atmosphere" />
    </div>
    <div className="fallback-copy">
      <strong>{fallbackState === "ready" ? "Earth · static globe view" : "Earth view unavailable"}</strong>
      <span>{fallbackState === "ready" ? "The interactive WebGL globe could not start. Use the airport list to continue." : textureError || reason || "Preparing the local Earth fallback…"}</span>
      {onRetry && <button type="button" className="fallback-retry" onClick={onRetry}>Retry interactive globe</button>}
    </div>
  </div>;
}
