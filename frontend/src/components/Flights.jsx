import { useEffect, useState } from "react";
import { ArrowRight, Pencil } from "lucide-react";
import { boardFlights, currency, dateLabel, duration, timeLabel, unavailable, zone } from "../journey.js";

export function Schedule({ flight }) {
  if (!flight?.departureAirportId && !flight?.arrivalAirportId) return <p>Flight details unavailable</p>;
  function stop(code, time) {
    return <div><b>{code || "—"}</b> {timeLabel(time)}<small>{dateLabel(time)}</small></div>;
  }
  return <div className="schedule">
    {stop(flight.departureAirportId, flight.departureTime)}
    <span>{duration(flight)}<i /></span>
    {stop(flight.arrivalAirportId, flight.arrivalTime)}
  </div>;
}

function FlightRow({ flight, count, onChoose, now }) {
  const reason = unavailable(flight, count, now);
  return <article className="departure sheet">
    <div><strong>{flight.flightNumber || "—"}</strong><small>{flight.totalSeats == null ? "Capacity unknown" : flight.totalSeats + (Number(flight.totalSeats) === 1 ? " seat left" : " seats left")}</small></div>
    <Schedule flight={flight} />
    <div><strong>{currency(flight.price == null ? null : flight.price * count)} total</strong>
      <small>{currency(flight.price)} per person</small></div>
    <button className="fly" disabled={!!reason} onClick={() => onChoose(flight)}>
      {reason || <>Select <ArrowRight size={17} /></>}
    </button>
  </article>;
}

export default function Flights({ flights, from, to, count, day, sort, setSort, ceiling, setCeiling, onEdit, onChoose }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);
  const rows = boardFlights(flights, sort, ceiling);
  const max = Math.max(0, ...flights.map(f => Number(f.price) || 0));
  return <section className="journey board">
    <header className="journey-head">
      <div><small>One way · {day ? dateLabel(day) : "All dates"} · {count} {count === 1 ? "traveller" : "travellers"}</small>
        <h1 tabIndex={-1}>{from.code} <span>→</span> {to.code}</h1>
        <p>{from.cityName || from.name} to {to.cityName || to.name} · Local times in {zone}</p></div>
      <button onClick={onEdit}><Pencil size={16} /> Edit search</button>
    </header>
    {!!flights.length && <div className="board-tools">
      <label>Sort by<select value={sort} onChange={e => setSort(e.target.value)}>
        <option value="price_ASC">Lowest price</option><option value="price_DESC">Highest price</option>
        <option value="departureTime_ASC">Earliest departure</option>
      </select></label>
      {max > 0 && <label>Max per person · {currency(ceiling)}
        <input type="range" min={0} max={max} step="1" value={ceiling} onChange={e => setCeiling(Number(e.target.value))} /></label>}
    </div>}
    {!rows.length && <div className="sheet" role="status">
      <h2>{flights.length ? "No flights match your fare filter" : "No scheduled flights for this search"}</h2>
      <button className="edit-route" onClick={flights.length ? () => setCeiling(max) : onEdit}>{flights.length ? "Reset fare filter" : "Change date or route"}</button>
    </div>}
    {rows.map(f => <FlightRow key={f.id} flight={f} count={count} onChoose={onChoose} now={now} />)}
  </section>;
}
