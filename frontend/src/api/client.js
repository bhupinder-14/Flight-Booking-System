const API_BASE = (import.meta.env && import.meta.env.VITE_API_BASE_URL) || "";

export class ApiError extends Error {
  constructor(message, { status = 0, code = "" } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

function errorMessage(payload, status) {
  if (status === 429) return "Too many requests. Please wait before trying again.";
  const candidate = payload?.error?.message ?? payload?.error ?? payload?.message;
  if (Array.isArray(candidate)) return candidate.join(", ");
  if (typeof candidate === "string" && candidate.trim()) return candidate;
  return `Request failed (${status})`;
}

export async function api(path, { token, method = "GET", body, headers = {} } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { "x-access-token": token } : {}),
        ...headers,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError("Unable to reach the server. Check your connection and try again.", {
      status: 0,
      code: "NETWORK_ERROR",
    });
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.success === false) {
    throw new ApiError(errorMessage(payload, response.status), {
      status: response.status,
      code: payload?.error?.code || "",
    });
  }
  return payload?.data ?? payload;
}
