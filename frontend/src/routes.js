function coordinate(value, limit) {
  if (typeof value !== "number" && !(typeof value === "string" && value.trim())) return null;
  const number = Number(value);
  return Math.abs(number) <= limit ? number : null;
}

export function normalizeAirport(airport) {
  const raw = "coordinates" in airport ? airport.coordinates : airport;
  const latitude = coordinate(raw?.latitude, 90);
  const longitude = coordinate(raw?.longitude, 180);
  const coordinateProvenance = airport.coordinateProvenance || (airport.coordinateSource ? {
    source: airport.coordinateSource,
    recordId: airport.coordinateSourceRecordId,
    retrievedAt: airport.coordinateRetrievedAt,
  } : null);
  return {
    ...airport,
    cityName: airport.city?.name || airport.cityName || airport.City?.name || "",
    coordinates: latitude === null || longitude === null ? null : { latitude, longitude },
    coordinateProvenance,
  };
}

export function verified(airport) {
  return Boolean(airport?.coordinates && airport.coordinateProvenance?.source?.trim?.());
}

export function routeArcs(from, to) {
  if (!verified(from) || !verified(to) || from.code === to.code) return [];
  return [{
    startLat: from.coordinates.latitude, startLng: from.coordinates.longitude,
    endLat: to.coordinates.latitude, endLng: to.coordinates.longitude,
  }];
}
