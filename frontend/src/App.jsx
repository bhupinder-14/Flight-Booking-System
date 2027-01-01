import { Component, lazy, Suspense, useEffect, useRef, useState } from "react";
import GlobeFallback from "./components/GlobeFallback.jsx";
import MyTrips from "./components/MyTrips.jsx";
import { api } from "./api/client.js";
import { useCheckout } from "./checkout/useCheckout.js";
import { localDay } from "./journey.js";
import Flights from "./components/Flights.jsx";
import Checkout, { Confirmation } from "./components/Checkout.jsx";
import AirportSelectionPanel from "./components/AirportSelectionPanel.jsx";
import { AuthModal, Header } from "./components/Navigation.jsx";
import { normalizeAirport } from "./routes.js";

const InteractiveGlobe = lazy(() => import("./components/GlobeStage.jsx"));

function GlobeStage(props) {
  const [query] = useState(() => window.matchMedia("(max-width: 800px)"));
  const [compact, setCompact] = useState(query.matches);
  useEffect(() => {
    const update = () => setCompact(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [query]);
  return compact ? <GlobeFallback /> : <InteractiveGlobe {...props} />;
}

const STORAGE = {
  token: "aether_token",
  email: "aether_email",
};
const APP_STORAGE_PREFIX = "aether_";
function clearRetiredAccountStorage() {
  const activeKeys = Object.values(STORAGE);
  Object.keys(localStorage).forEach((key) => {
    if (key.startsWith(APP_STORAGE_PREFIX) && !activeKeys.includes(key)) localStorage.removeItem(key);
  });
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem(STORAGE.token) || "");
  const [email, setEmail] = useState(() => localStorage.getItem(STORAGE.email) || "");
  const [airports, setAirports] = useState([]);
  const [airportsLoading, setAirportsLoading] = useState(false);
  const [airportError, setAirportError] = useState("");
  const [reachableDestinations, setReachableDestinations] = useState([]);
  const [destinationsLoading, setDestinationsLoading] = useState(false);
  const [destinationError, setDestinationError] = useState("");
  const [airportSearch, setAirportSearch] = useState("");
  const [selectionState, setSelectionState] = useState("chooseDeparture");
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState("signin");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const discoveryVersion = useRef(0);
  const [afterAuth, setAfterAuth] = useState("home");

  function openAuth(mode = "signin", next = "home") {
    setAfterAuth(next);
    setAuthMode(mode);
    setAuthError("");
    setAuthOpen(true);
  }

  function invalidateSearch() {
    discoveryVersion.current++;
    setSearchBusy(false);
    setHasSearched(false);
    setFlights([]);
    setSearchError("");
    setAirportSearch("");
  }

  function changeAirport(departure) {
    invalidateSearch();
    setToCode("");
    setSelectionState(departure ? "chooseDeparture" : "chooseDestination");
    if (departure) {
      setFromCode("");
      setDestinationsLoading(false);
      setDestinationError("");
      setReachableDestinations([]);
    }
  }

  const [fromCode, setFromCode] = useState("");
  const [toCode, setToCode] = useState("");
  const [departDate, setDepartDate] = useState("");
  const [travellers, setTravellers] = useState(1);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [flights, setFlights] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [sort, setSort] = useState("price_ASC");
  const [priceCeiling, setPriceCeiling] = useState(0);

  const [page, setPage] = useState("home");
  const checkout = useCheckout({ token, travellers, page, setPage, handleAuthExpired });
  const { resetToSearch, checkoutLocked, confirmation, resumeBookingPayment } = checkout;
  const [today, setToday] = useState(localDay);
  useEffect(() => {
    const update = () => setToday(localDay());
    const timer = setInterval(update, 30000);
    window.addEventListener("focus", update);
    return () => { clearInterval(timer); window.removeEventListener("focus", update); };
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.querySelector("main h1")?.focus({ preventScroll: true });
  }, [page, hasSearched, searchBusy, checkout.checkoutProps.checkoutStep]);

  function explore() {
    if (resetToSearch()) invalidateSearch();
  }

  async function loadAirports(activeToken = token) {
    if (!activeToken) return;
    setAirportsLoading(true);
    setAirportError("");
    const version = ++discoveryVersion.current;
    try {
      const result = await api("/flightsService/api/v1/airports/catalog", { token: activeToken });
      if (version !== discoveryVersion.current) return;
      const list = Array.isArray(result) ? result.map(normalizeAirport) : [];
      setAirports(list);
      setSearchError("");
    } catch (error) {
      if (version !== discoveryVersion.current) return;
      if (error.status === 401) return handleAuthExpired();
      setAirportError(`Could not load the airport catalogue: ${error.message}`);
    } finally {
      if (version === discoveryVersion.current) setAirportsLoading(false);
    }
  }

  async function chooseDeparture(airport) {
    if (!airport?.code || !token) return;
    invalidateSearch();
    setFromCode(airport.code);
    setToCode("");
    setSelectionState("chooseDestination");
    setReachableDestinations([]);
    setDestinationError("");
    setAirportSearch("");
    setDestinationsLoading(true);
    const version = ++discoveryVersion.current;
    try {
      const result = await api(`/flightsService/api/v1/airports/${encodeURIComponent(airport.code)}/destinations`, { token });
      if (version !== discoveryVersion.current) return;
      setReachableDestinations(Array.isArray(result) ? result.map(normalizeAirport) : []);
    } catch (error) {
      if (version !== discoveryVersion.current) return;
      if (error.status === 401) return handleAuthExpired();
      setDestinationError(`Could not load reachable destinations: ${error.message}`);
    } finally {
      if (version === discoveryVersion.current) setDestinationsLoading(false);
    }
  }

  function chooseDestination(airport) {
    if (!airport?.code || !reachableDestinations.some((destination) => destination.code === airport.code)) return;
    invalidateSearch();
    setToCode(airport.code);
    setSelectionState("routeSelected");
    setAirportSearch("");
  }

  useEffect(() => {
    if (token) loadAirports(token);
  // Load airports once when an existing session is restored.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Purge retired AERO browser state, including any passenger names it held.
    clearRetiredAccountStorage();
  }, []);

  function clearAccountState() {
    Object.values(STORAGE).forEach((key) => localStorage.removeItem(key));
    clearRetiredAccountStorage();
    setToken("");
    setEmail("");
    setAuthOpen(false);
    setAuthError("");
    setAuthBusy(false);
    discoveryVersion.current++;
    setDepartDate("");
    setTravellers(1);
    setSort("price_ASC");
    setAirports([]);
    setAirportsLoading(false);
    setAirportError("");
    setReachableDestinations([]);
    setDestinationsLoading(false);
    setDestinationError("");
    setAirportSearch("");
    setFromCode("");
    setToCode("");
    setSelectionState("chooseDeparture");
    setFlights([]);
    setHasSearched(false);
    setSearchBusy(false);
    setSearchError("");
    checkout.clearCheckout();
    setPage("home");
  }

  function signOut() {
    clearAccountState();
  }

  function handleAuthExpired() {
    clearAccountState();
    setAfterAuth("home");
    setAuthMode("signin");
    setAuthError("Your session has expired. Sign in again to view your bookings.");
    setAuthOpen(true);
  }

  async function handleAuth(event) {
    event.preventDefault();
    setAuthError("");
    setAuthBusy(true);
    const form = new FormData(event.currentTarget);
    const nextEmail = String(form.get("email") || "").trim();
    const password = String(form.get("password") || "");
    try {
      if (authMode === "signup") {
        await api("/api/v1/user/signup", {
          method: "POST", body: { email: nextEmail, password },
        });
      }
      const jwt = await api("/api/v1/user/signin", {
        method: "POST", body: { email: nextEmail, password },
      });
      if (typeof jwt !== "string") throw new Error("The sign-in response did not contain a JWT token.");
      setToken(jwt);
      setEmail(nextEmail);
      localStorage.setItem(STORAGE.token, jwt);
      localStorage.setItem(STORAGE.email, nextEmail);
      setAuthOpen(false);
      setSearchError("");
      setPage(afterAuth);
      loadAirports(jwt);
      setAuthError("");
    } catch (error) {
      setAuthError(error.message || "Unable to authenticate.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function searchFlights(event) {
    event?.preventDefault();
    setSearchError("");
    if (!token) {
      setAuthMode("signin");
      setAuthOpen(true);
      setSearchError("Sign in to search the live flight inventory.");
      return;
    }
    if (departDate && departDate < localDay()) return setSearchError("Choose today or a future departure date.");
    if (!fromCode || !toCode) {
      setSearchError("Choose both departure and arrival airports.");
      return;
    }
    if (fromCode === toCode) {
      setSearchError("Departure and arrival airports must be different.");
      return;
    }
    setSearchBusy(true);
    setHasSearched(true);
    setFlights([]);
    const version = ++discoveryVersion.current;
    try {
      const params = new URLSearchParams({
        trips: `${fromCode}-${toCode}`,
        travellers: String(travellers),
        sort,
      });
      if (departDate) params.set("tripDate", departDate);
      const result = await api(`/flightsService/api/v1/flights?${params.toString()}`, { token });
      if (version !== discoveryVersion.current) return;
      const foundFlights = Array.isArray(result) ? result : [];
      setFlights(foundFlights);
      setPriceCeiling(Math.max(0, ...foundFlights.map((flight) => Number(flight.price) || 0)));
      setPage("home");
    } catch (error) {
      if (version !== discoveryVersion.current) return;
      if (error.status === 401) return handleAuthExpired();
      setHasSearched(false);
      setSearchError(error.message || "Flight search failed.");
    } finally {
      if (version === discoveryVersion.current) setSearchBusy(false);
    }
  }

  const selectedFrom = airports.find((airport) => airport.code === fromCode);
  const selectedTo = reachableDestinations.find((airport) => airport.code === toCode);
  return (
    <div className="min-h-screen bg-[#f7f7f4] text-ink">
      <Header page={page} email={email} signedIn={Boolean(token)} locked={checkoutLocked || searchBusy}
        onExplore={explore} onTrips={() => {
          if (!token) openAuth("signin", "trips");
          else if (page !== "checkout" || resetToSearch()) setPage("trips");
        }}
        onSignIn={() => openAuth()} onSignOut={signOut} />

      {page === "home" && (
        <>
          <main>
            {hasSearched && !searchBusy ? (
              <Flights flights={flights} from={selectedFrom} to={selectedTo} day={departDate}
                count={travellers} sort={sort} setSort={setSort} ceiling={priceCeiling}
                setCeiling={setPriceCeiling} onEdit={invalidateSearch} onChoose={checkout.beginBooking} />
            ) : <section className="atlas" id="search">
              <div className="scene">
                <AirportSelectionPanel
                  token={token}
                  airports={airports}
                  airportsLoading={airportsLoading}
                  airportError={airportError}
                  reachableDestinations={reachableDestinations}
                  destinationsLoading={destinationsLoading}
                  destinationError={destinationError}
                  fromCode={fromCode}
                  toCode={toCode}
                  airportSearch={airportSearch}
                  setAirportSearch={setAirportSearch}
                  selectionState={selectionState}
                  onChooseDeparture={chooseDeparture}
                  onChooseDestination={chooseDestination}
                  onChangeDeparture={() => changeAirport(true)}
                  onChangeDestination={() => changeAirport(false)}
                  onRetryAirports={() => loadAirports()}
                  onRetryDestinations={() => { const selected = airports.find((airport) => airport.code === fromCode); if (selected) chooseDeparture(selected); }}
                  onSignIn={openAuth}
                  departDate={departDate}
                  setDepartDate={(value) => { invalidateSearch(); setDepartDate(value); }}
                  today={today}
                  travellers={travellers}
                  setTravellers={(value) => { invalidateSearch(); setTravellers(value); }}
                  searchBusy={searchBusy}
                  searchError={searchError}
                  onSearch={searchFlights}
                />
                <div className="earth">
                  <GlobeErrorBoundary>
                    <Suspense fallback={<GlobeFallback reason="Loading the interactive globe renderer…" />}>
                      <GlobeStage
                        airports={airports}
                        reachableDestinations={reachableDestinations}
                        departureCode={fromCode}
                        destinationCode={toCode}
                        onAirportSelect={(airport) => {
                          if (selectionState === "chooseDeparture") chooseDeparture(airport);
                          else if (selectionState === "chooseDestination" && reachableDestinations.some((destination) => destination.code === airport.code)) chooseDestination(airport);
                        }}
                      />
                    </Suspense>
                  </GlobeErrorBoundary>
                  <a className="credit" href="https://svs.gsfc.nasa.gov/2915" target="_blank" rel="noreferrer">Blue Marble · NASA / GSFC ↗</a>
                </div>
              </div>
            </section>}
          </main>
        </>
      )}

      {page === "checkout" && <Checkout {...checkout.checkoutProps} />}
      {page === "confirmation" && confirmation && (
        <Confirmation booking={confirmation.booking} flight={checkout.selectedFlight}
          onTrips={() => setPage("trips")} onExplore={explore} />
      )}

      {page === "trips" && (
        <MyTrips
          key={token || "signed-out"}
          token={token}
          refreshAfterPayment={Boolean(confirmation)}
          onAuthExpired={handleAuthExpired}
          onSignIn={() => { setAuthMode("signin"); setAuthError(""); setAuthOpen(true); }}
          onFindFlight={explore}
          onResumePayment={resumeBookingPayment}
        />
      )}

      {authOpen && <AuthModal mode={authMode} setMode={(mode) => { setAuthMode(mode); setAuthError(""); }} error={authError} busy={authBusy} onClose={() => setAuthOpen(false)} onSubmit={handleAuth} />}
    </div>
  );
}

class GlobeErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error("AERO globe renderer failed:", error);
  }

  render() {
    if (this.state.failed) return <GlobeFallback reason="The interactive globe renderer failed. Use the airport list to continue." onRetry={() => this.setState({ failed: false })} />;
    return this.props.children;
  }
}

export default App;
