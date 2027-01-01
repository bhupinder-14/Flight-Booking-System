const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0 });
export const currency = (value) => value != null && Number.isFinite(Number(value)) ? money.format(value) : "—";
export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");
}

export function dateLabel(value) {
  if (!value) return "—";
  const date = new Date(/^\d{4}-\d\d-\d\d$/.test(value) ? value + "T12:00:00" : value);
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export const timeLabel = value => value ? new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "—";

export function duration(flight) {
  const minutes = Math.round((Date.parse(flight.arrivalTime) - Date.parse(flight.departureTime)) / 60000);
  return minutes > 0 ? Math.floor(minutes / 60) + "h " + minutes % 60 + "m" : "—";
}

export function unavailable(flight, seats, now = Date.now()) {
  const departure = Date.parse(flight.departureTime);
  if (!Number.isFinite(departure)) return "Schedule unavailable";
  if (departure <= now) return "Departed";
  if (!(Number(flight.totalSeats) >= seats)) return "Not enough seats";
  if (flight.price == null || !Number.isFinite(Number(flight.price))) return "Fare unavailable";
  return "";
}

export function boardFlights(flights, sort, ceiling) {
  return flights.filter(f => f.price == null || Number(f.price) <= ceiling).sort((a, b) => {
    if (sort === "departureTime_ASC") return Date.parse(a.departureTime) - Date.parse(b.departureTime);
    return sort === "price_DESC" ? b.price - a.price : a.price - b.price;
  });
}
