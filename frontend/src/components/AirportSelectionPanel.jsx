import { useEffect, useRef } from "react";
import { ArrowRight, ChevronRight, PlaneTakeoff, Search } from "lucide-react";

const city = (airport) => airport.cityName || airport.name || airport.code;

export default function AirportSelectionPanel({
  token, airports, airportsLoading, airportError, reachableDestinations, destinationsLoading,
  destinationError, fromCode, toCode, airportSearch, setAirportSearch, selectionState,
  onChooseDeparture, onChooseDestination, onChangeDeparture, onChangeDestination, onSignIn,
  departDate, setDepartDate, today, travellers, setTravellers, searchBusy, searchError,
  onSearch, onRetryAirports, onRetryDestinations,
}) {
  const from = airports.find((airport) => airport.code === fromCode);
  const to = reachableDestinations.find((airport) => airport.code === toCode);
  const choosingOrigin = selectionState === "chooseDeparture";
  const choices = choosingOrigin ? airports : reachableDestinations;
  const loading = choosingOrigin ? airportsLoading : destinationsLoading;
  const error = choosingOrigin ? airportError : destinationError;
  const matches = choices.filter((airport) => [airport.code, airport.name, city(airport), airport.address]
    .some((value) => String(value || "").toLowerCase().includes(airportSearch.trim().toLowerCase())));
  const next = useRef(null);
  const previous = useRef(selectionState);
  useEffect(() => {
    if (previous.current !== selectionState) next.current?.focus({ preventScroll: true });
    previous.current = selectionState;
  }, [selectionState]);

  return <div className="planner">
    <div className="flight-type"><PlaneTakeoff size={19} /> One-way flight</div>
    <h1 aria-live="polite">{from
      ? <>{fromCode} <span>→</span> {toCode || <em>Where?</em>}</>
      : <>Where are you<br /><em>flying from?</em></>}</h1>
    {!token ? <>
      <p className="invitation">Sign in to choose your departure city, see where you can fly and compare fares in INR.</p>
      <button className="fly" onClick={() => onSignIn()}>Sign in to explore <ArrowRight size={20} /></button>
      <p className="join">New to AERO? <button onClick={() => onSignIn("signup")}>Create an account</button></p>
    </> : <>
      {from && <div className="stops">
        <button onClick={onChangeDeparture}>{city(from)} <u>Change departure</u></button>
        {to && <button onClick={onChangeDestination}>{city(to)} <u>Change destination</u></button>}
      </div>}
      {!to ? <div className="picker">
        <label><Search size={20} /><input key={selectionState} ref={next} type="search"
          aria-label={choosingOrigin ? "Search departures" : "Search reachable destinations"}
          placeholder={choosingOrigin ? "City, airport or code" : "Search destinations"}
          value={airportSearch} onChange={(event) => setAirportSearch(event.target.value)} /></label>
        {loading ? <p role="status">{choosingOrigin ? "Loading airports…" : "Finding routes…"}</p>
          : error ? <p role="alert">{error} <button className="edit-route" onClick={choosingOrigin ? onRetryAirports : onRetryDestinations}>Try again</button></p>
          : matches.length ? <div className="choices" key={airportSearch + selectionState}>
            {matches.map((airport) => <button key={airport.code} onClick={() => (choosingOrigin ? onChooseDeparture : onChooseDestination)(airport)}>
              <b>{airport.code}</b><span>{city(airport)}<small>{airport.name}</small></span><ChevronRight size={17} />
            </button>)}
          </div> : <p role="status">{choices.length ? "No matches. Try a city or airport code."
            : choosingOrigin ? "No departures are available right now."
            : `No upcoming routes from ${city(from)}. Choose another departure.`}</p>}
      </div> : <form onSubmit={onSearch}>
        <div className="options">
          <label>Departure date (optional)<input ref={next} type="date" min={today} value={departDate} onChange={(event) => setDepartDate(event.target.value)} /></label>
          <label>Travellers<select value={travellers} onChange={(event) => setTravellers(Number(event.target.value))}>
            {[1,2,3,4,5,6].map((count) => <option key={count}>{count}</option>)}
          </select></label>
        </div>
        {searchError && <p role="alert">{searchError}</p>}
        <button className="fly" disabled={searchBusy}>{searchBusy ? "Searching…" : "Search flights"} <ArrowRight size={20} /></button>
      </form>}
    </>}
  </div>;
}
