import { useMemo } from "react";
import { ArrowRight, CalendarDays, Check, CircleHelp, MapPin, Plane, Search, ShieldCheck, Users } from "lucide-react";

function airportLabel(airport) {
  return airport.cityName || airport.city?.name || airport.name || "Airport";
}

export default function AirportSelectionPanel({
  token, airports, airportsLoading, airportError, reachableDestinations, destinationsLoading,
  destinationError, fromCode, toCode, airportSearch, setAirportSearch, selectionState,
  onChooseDeparture, onChooseDestination, onChangeDeparture, onChangeDestination, onSignIn, departDate, setDepartDate, today,
  travellers, setTravellers, searchBusy, searchError, onSearch, onRetryAirports, onRetryDestinations,
}) {
  const departure = airports.find((airport) => airport.code === fromCode);
  const destination = reachableDestinations.find((airport) => airport.code === toCode);
  const choices = selectionState === "chooseDeparture" ? airports : reachableDestinations;
  const filteredChoices = useMemo(() => {
    const query = airportSearch.trim().toLocaleLowerCase();
    if (!query) return choices;
    return choices.filter((airport) => [airport.code, airport.name, airport.cityName, airport.city?.name, airport.address]
      .some((value) => String(value || "").toLocaleLowerCase().includes(query)));
  }, [airportSearch, choices]);

  function choose(airport) {
    if (selectionState === "chooseDeparture") onChooseDeparture(airport);
    else if (selectionState === "chooseDestination") onChooseDestination(airport);
  }

  return (
    <section className="airport-panel" aria-label="Choose your airports">
      <div className="selection-progress" aria-label={`Selection step: ${selectionState}`}>
        <span className={selectionState === "chooseDeparture" ? "progress-step current" : "progress-step complete"}><i>{selectionState === "chooseDeparture" ? "01" : <Check size={12} />}</i> FROM</span>
        <span className="progress-rule" />
        <span className={selectionState === "chooseDestination" ? "progress-step current" : selectionState === "routeSelected" ? "progress-step complete" : "progress-step"}><i>{selectionState === "routeSelected" ? <Check size={12} /> : "02"}</i> TO</span>
      </div>

      <div className="airport-current-row">
        <span className="airport-current-icon"><MapPin size={16} /></span>
        <div><span className="field-label">DEPARTURE</span><strong>{departure ? `${departure.code} · ${airportLabel(departure)}` : "Choose a departure"}</strong></div>
        {departure && token && <button className="airport-edit-button" type="button" onClick={onChangeDeparture}>Change</button>}
      </div>
      <div className="airport-current-row destination-current-row">
        <span className="airport-current-icon"><Plane size={16} /></span>
        <div><span className="field-label">DESTINATION</span><strong>{destination ? `${destination.code} · ${airportLabel(destination)}` : "Routes appear after departure"}</strong></div>
        {destination && token && <button className="airport-edit-button" type="button" onClick={onChangeDestination}>Change</button>}
      </div>

      {!token ? (
        <div className="catalog-message"><CircleHelp size={16} /><span>Sign in to load the live airport catalogue and routes.</span><button type="button" onClick={onSignIn}>Sign in <ArrowRight size={14} /></button></div>
      ) : (
        <>
          {selectionState !== "routeSelected" && <>
          <label className="airport-search-label" htmlFor="airport-search">{selectionState === "chooseDeparture" ? "DEPART FROM" : "AVAILABLE DESTINATIONS"}</label>
          <div className="airport-search-box"><Search size={15} /><input id="airport-search" type="search" placeholder="Search airports or cities" value={airportSearch} onChange={(event) => setAirportSearch(event.target.value)} /></div>

          {airportsLoading || destinationsLoading ? (
            <div className="airport-list-status" role="status"><span className="mini-spinner" />{airportsLoading ? "Loading airport catalogue…" : "Checking scheduled routes…"}</div>
          ) : airportError || destinationError ? (
            <div className="airport-list-status airport-list-error" role="alert"><span>{airportError || destinationError}</span><button type="button" onClick={airportError ? onRetryAirports : onRetryDestinations}>Try again</button></div>
          ) : filteredChoices.length ? (
            <div className="airport-options" role="listbox" aria-label={selectionState === "chooseDeparture" ? "Departure airports" : "Reachable destinations"}>
              {filteredChoices.map((airport) => {
                const selected = airport.code === fromCode || airport.code === toCode;
                return <button className={`airport-option ${selected ? "selected" : ""}`} type="button" role="option" aria-selected={selected} key={airport.code} onClick={() => choose(airport)} disabled={selectionState === "routeSelected"}>
                  <span className="airport-option-code">{airport.code}</span>
                  <span className="airport-option-name"><strong>{airportLabel(airport)}</strong><small>{airport.name}{airport.address ? ` · ${airport.address}` : ""}</small></span>
                  {selected && <Check size={15} />}
                </button>;
              })}
            </div>
          ) : (
            <div className="airport-list-status">{selectionState === "chooseDestination" && !reachableDestinations.length ? "No upcoming destinations are currently returned for this departure." : !airports.length ? "The airport catalogue contains no records yet." : "No airports match that search."}</div>
          )}
          </>}
        </>
      )}

      {selectionState === "routeSelected" && token && <>
        <div className="airport-options-divider" />
        <div className="trip-option-row">
          <label><span className="field-label">DATE · OPTIONAL</span><span><CalendarDays size={14} /><input type="date" min={today} value={departDate} onChange={(event) => setDepartDate(event.target.value)} /></span></label>
          <label><span className="field-label">TRAVELLERS</span><span><Users size={14} /><select value={travellers} onChange={(event) => setTravellers(Number(event.target.value))}>{[1,2,3,4,5,6].map((count) => <option key={count} value={count}>{count}</option>)}</select></span></label>
        </div>
        {searchError && <div className="discovery-error" role="alert">{searchError}</div>}
        <button className="discovery-search-button" type="button" onClick={onSearch} disabled={searchBusy}>
          {searchBusy ? "Searching schedules…" : "Explore available flights"}<ArrowRight size={17} />
        </button>
        <div className="discovery-assurance"><ShieldCheck size={14} /> Routes and fares from Flight Service</div>
      </>}
    </section>
  );
}
