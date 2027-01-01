import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, ArrowUpRight, Check,
  CheckCircle2, CircleHelp, CreditCard,
  Globe2, LockKeyhole, Menu, Plane,
  ShieldCheck, Sparkles, Ticket, UserRound, Users, X
} from "lucide-react";
import GlobeFallback from "./components/GlobeFallback.jsx";
import { api } from "./api/client.js";
import {
  buildPaymentRequest,
  buildReservationRequest,
  classifyCreationFailure,
  classifyPaymentFailure,
  createRequestGate,
  findMatchingBookings,
  getPaymentKeyForBooking,
  MAX_PASSENGER_NAME_LENGTH,
  paymentOutcomeForBooking,
} from "./checkout/booking-flow.js";

const GlobeStage = lazy(() => import("./components/GlobeStage.jsx"));
const AirportSelectionPanel = lazy(() => import("./components/AirportSelectionPanel.jsx"));

const STORAGE = {
  token: "aether_token",
  email: "aether_email",
};
const LEGACY_TRIP_CACHE_KEY = "aether_demo_trips";
const HISTORY_PAGE_SIZE = 10;
const HISTORY_LOOKUP_LIMIT = 50;
const BOOKING_STATUS_LABELS = {
  reservation_pending: "Confirming seats",
  initiated: "Awaiting payment",
  pending: "Payment pending",
  booked: "Payment accepted · Demo",
  cancelled: "Cancelled or expired",
};

function isResumableBooking(booking) {
  return booking?.status === "initiated" || booking?.status === "pending";
}

function bookingStatusLabel(status) {
  return BOOKING_STATUS_LABELS[status] || "Status unavailable";
}

const currency = (value) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(value || 0));

const dateLabel = (value, options = { weekday: "short", day: "numeric", month: "short" }) =>
  value ? new Date(value).toLocaleDateString("en-IN", options) : "—";

const timeLabel = (value) =>
  value ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }) : "—";

const getAirportCode = (flight, side) =>
  side === "from" ? flight.departureAirportId : flight.arrivalAirportId;

const getAirportName = (flight, side) => {
  const airport = side === "from" ? flight.departureAirport : flight.arrivalAirport;
  return airport?.City?.name || airport?.city?.name || airport?.name || getAirportCode(flight, side) || "—";
};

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
  const [mobileMenu, setMobileMenu] = useState(false);

  const [fromCode, setFromCode] = useState("");
  const [toCode, setToCode] = useState("");
  const [departDate, setDepartDate] = useState("");
  const [travellers, setTravellers] = useState(1);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [flights, setFlights] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [sort, setSort] = useState("price_ASC");
  const [priceCeiling, setPriceCeiling] = useState(30000);

  const [page, setPage] = useState("home");
  const [selectedFlight, setSelectedFlight] = useState(null);
  const [travellerDetails, setTravellerDetails] = useState([]);
  const [checkoutStep, setCheckoutStep] = useState("details");
  const [booking, setBooking] = useState(null);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const [creationStatus, setCreationStatus] = useState("idle");
  const [creationMatches, setCreationMatches] = useState([]);
  const [paymentCheck, setPaymentCheck] = useState("idle");
  const [confirmation, setConfirmation] = useState(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [history, setHistory] = useState({ status: "idle", items: [], pagination: null, error: "" });

  const reservationGateRef = useRef(createRequestGate());
  const paymentGateRef = useRef(createRequestGate());
  const paymentKeysRef = useRef(new Map());
  const pendingReservationRef = useRef(null);

  const today = new Date().toISOString().slice(0, 10);
  const maxFlightPrice = Math.max(30000, ...flights.map((flight) => Number(flight.price) || 0));
  const sortedFlights = useMemo(() => {
    const filtered = flights.filter((flight) => Number(flight.price || 0) <= priceCeiling);
    return filtered.sort((a, b) => {
      if (sort === "price_DESC") return Number(b.price) - Number(a.price);
      if (sort === "departureTime_ASC") return new Date(a.departureTime) - new Date(b.departureTime);
      return Number(a.price) - Number(b.price);
    });
  }, [flights, priceCeiling, sort]);

  async function loadAirports(activeToken = token) {
    if (!activeToken) return;
    setAirportsLoading(true);
    setAirportError("");
    try {
      const result = await api("/flightsService/api/v1/airports/catalog", { token: activeToken });
      const list = Array.isArray(result) ? result.map(normalizeAirport) : [];
      setAirports(list);
      setSearchError("");
    } catch (error) {
      setAirportError(`Could not load the airport catalogue: ${error.message}`);
    } finally {
      setAirportsLoading(false);
    }
  }

  async function chooseDeparture(airport) {
    if (!airport?.code || !token) return;
    setFromCode(airport.code);
    setToCode("");
    setSelectionState("chooseDestination");
    setReachableDestinations([]);
    setDestinationError("");
    setAirportSearch("");
    setDestinationsLoading(true);
    try {
      const result = await api(`/flightsService/api/v1/airports/${encodeURIComponent(airport.code)}/destinations`, { token });
      setReachableDestinations(Array.isArray(result) ? result.map(normalizeAirport) : []);
    } catch (error) {
      setDestinationError(`Could not load reachable destinations: ${error.message}`);
    } finally {
      setDestinationsLoading(false);
    }
  }

  function chooseDestination(airport) {
    if (!airport?.code || !reachableDestinations.some((destination) => destination.code === airport.code)) return;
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
    // Retire the legacy browser trip cache, including any passenger names it held.
    localStorage.removeItem(LEGACY_TRIP_CACHE_KEY);
  }, []);

  useEffect(() => {
    if (page !== "trips" || !token) return undefined;
    let active = true;
    setHistory({ status: "loading", items: [], pagination: null, error: "" });
    const query = new URLSearchParams({ page: String(historyPage), limit: String(HISTORY_PAGE_SIZE) });
    api(`/bookingService/api/v1/bookings?${query.toString()}`, { token })
      .then((result) => {
        if (!active) return;
        setHistory({
          status: "ready",
          items: Array.isArray(result?.items) ? result.items : [],
          pagination: result?.pagination || null,
          error: "",
        });
      })
      .catch((error) => {
        if (!active) return;
        setHistory({
          status: "error",
          items: [],
          pagination: null,
          error: error.message || "Unable to load your bookings.",
        });
      });
    return () => { active = false; };
  }, [page, token, historyPage, historyRefresh]);

  function signOut() {
    Object.values(STORAGE).forEach((key) => localStorage.removeItem(key));
    localStorage.removeItem(LEGACY_TRIP_CACHE_KEY);
    setToken("");
    setEmail("");
    setAirports([]);
    setReachableDestinations([]);
    setFromCode("");
    setToCode("");
    setSelectionState("chooseDeparture");
    setFlights([]);
    setHasSearched(false);
    setSelectedFlight(null);
    setTravellerDetails([]);
    setCheckoutStep("details");
    setBooking(null);
    setConfirmation(null);
    setCheckoutError("");
    setPaymentError("");
    setCreationStatus("idle");
    setCreationMatches([]);
    setPaymentCheck("idle");
    setHistoryPage(1);
    setHistory({ status: "idle", items: [], pagination: null, error: "" });
    pendingReservationRef.current = null;
    paymentKeysRef.current.clear();
    setPage("home");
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
      await loadAirports(jwt);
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
    try {
      const params = new URLSearchParams({
        trips: `${fromCode}-${toCode}`,
        travellers: String(travellers),
        sort,
      });
      if (departDate) params.set("tripDate", departDate);
      const result = await api(`/flightsService/api/v1/flights?${params.toString()}`, { token });
      const foundFlights = Array.isArray(result) ? result : [];
      setFlights(foundFlights);
      setPriceCeiling(Math.max(30000, ...foundFlights.map((flight) => Number(flight.price) || 0)));
      setPage("home");
      setTimeout(() => document.getElementById("flight-results")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
    } catch (error) {
      setSearchError(error.message || "Flight search failed.");
    } finally {
      setSearchBusy(false);
    }
  }

  function beginBooking(flight) {
    if (!token) {
      setAuthMode("signin");
      setAuthOpen(true);
      return;
    }
    setSelectedFlight(flight);
    setTravellerDetails(Array.from({ length: travellers }, (_, index) => ({
      fullName: index === 0 ? "" : "",
      type: "Adult",
    })));
    setBooking(null);
    setCheckoutStep("details");
    setCheckoutError("");
    setPaymentError("");
    setCreationStatus("idle");
    setCreationMatches([]);
    setPaymentCheck("idle");
    pendingReservationRef.current = null;
    setPage("checkout");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updateTraveller(index, field, value) {
    setTravellerDetails((current) => current.map((person, i) => i === index ? { ...person, [field]: value } : person));
  }

  async function createReservation(event) {
    event?.preventDefault();
    if (reservationGateRef.current.active) return;
    if (booking) {
      setCheckoutStep("payment");
      return;
    }
    if (creationStatus !== "idle" && creationStatus !== "clear") return;
    setCheckoutError("");
    const request = buildReservationRequest(selectedFlight?.id, travellerDetails);
    if (request.error) {
      setCheckoutError(request.error);
      return;
    }
    setBookingBusy(true);
    try {
      pendingReservationRef.current = request.payload;
      const operation = await reservationGateRef.current.run(() => api("/bookingService/api/v1/bookings", {
        token,
        method: "POST",
        body: request.payload,
      }));
      if (!operation.started) return;
      const created = operation.value;
      if (!created?.id || created.totalCost == null) {
        setCreationStatus("uncertain");
        setCheckoutError("The Booking Service did not return usable reservation details. Check booking history before trying again.");
        return;
      }
      pendingReservationRef.current = null;
      setBooking(created);
      setCheckoutStep("payment");
      setCreationStatus("idle");
      setCreationMatches([]);
      setCheckoutError("");
    } catch (error) {
      const outcome = classifyCreationFailure(error);
      setCreationStatus(outcome.action === "check-history" ? "uncertain" : "idle");
      setCheckoutError(outcome.message);
    } finally {
      setBookingBusy(false);
    }
  }

  async function checkCreationHistory() {
    if (reservationGateRef.current.active) return;
    const attemptedRequest = pendingReservationRef.current;
    if (!attemptedRequest) {
      setCreationStatus("check-failed");
      setCheckoutError("The previous traveller details are no longer available. Start a new search to book again.");
      return;
    }
    setBookingBusy(true);
    setCheckoutError("");
    setCreationStatus("checking");
    try {
      const operation = await reservationGateRef.current.run(() =>
        api(`/bookingService/api/v1/bookings?page=1&limit=${HISTORY_LOOKUP_LIMIT}`, { token })
      );
      if (!operation.started) return;
      const matches = findMatchingBookings(operation.value?.items, attemptedRequest);
      setCreationMatches(matches);
      if (matches.length) {
        setCreationStatus("found");
        if (!matches.some(isResumableBooking)) {
          setCheckoutError("A matching booking was found, but it is not currently payable. Review its status below.");
        }
      } else {
        setCreationStatus("clear");
        setCheckoutError("No matching reservation was found in your booking history. You can try again.");
      }
    } catch (error) {
      setCreationStatus("check-failed");
      setCheckoutError(`We couldn't check booking history: ${error.message || "please try again."}`);
    } finally {
      setBookingBusy(false);
    }
  }

  function showConfirmation(serverBooking, { notificationStatus = null, reconciled = false } = {}) {
    setBooking(serverBooking);
    setPaymentCheck("idle");
    setPaymentError("");
    setConfirmation({ booking: serverBooking, notificationStatus, reconciled });
    setPage("confirmation");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function selectMatchedBooking(match) {
    if (match.status === "booked") {
      pendingReservationRef.current = null;
      showConfirmation(match, { reconciled: true });
      return;
    }
    if (!isResumableBooking(match)) {
      setCheckoutError("That reservation is not payable in its current state. Start a new search to book again.");
      return;
    }
    pendingReservationRef.current = null;
    setBooking(match);
    setCheckoutStep("payment");
    setCreationStatus("idle");
    setCreationMatches([]);
    setCheckoutError("");
    setPaymentCheck("idle");
    setPaymentError("");
  }

  async function completePayment() {
    if (!booking || paymentGateRef.current.active) return;
    if (paymentCheck !== "idle" && paymentCheck !== "retryable") return;
    setPaymentError("");
    const request = buildPaymentRequest(booking);
    if (request.error) {
      setPaymentError(request.error);
      return;
    }
    let key;
    try {
      key = getPaymentKeyForBooking(paymentKeysRef.current, request.payload.bookingId);
    } catch (error) {
      setPaymentError(error.message || "Unable to prepare payment.");
      return;
    }
    try {
      setPaymentBusy(true);
      const operation = await paymentGateRef.current.run(() => api("/bookingService/api/v1/bookings/payments", {
        token,
        method: "POST",
        headers: { "x-idempotency-key": key },
        body: request.payload,
      }));
      if (!operation.started) return;
      const result = operation.value;
      if (
        result?.status !== "succeeded"
        || result?.booking?.status !== "booked"
        || Number(result.booking.id) !== request.payload.bookingId
      ) {
        setPaymentCheck("required");
        setPaymentError("The payment response did not confirm this booking. Check its status before trying again.");
        return;
      }
      showConfirmation(result.booking, { notificationStatus: result.notificationStatus ?? null });
    } catch (error) {
      const outcome = classifyPaymentFailure(error);
      setPaymentCheck(outcome.action === "reconcile" ? "required" : "blocked");
      setPaymentError(outcome.message);
    } finally {
      setPaymentBusy(false);
    }
  }

  async function checkPaymentStatus() {
    if (!booking || paymentGateRef.current.active) return;
    setPaymentBusy(true);
    setPaymentError("");
    try {
      const operation = await paymentGateRef.current.run(() =>
        api(`/bookingService/api/v1/bookings/${encodeURIComponent(booking.id)}`, { token })
      );
      if (!operation.started) return;
      const freshBooking = operation.value;
      if (!freshBooking?.id || Number(freshBooking.id) !== Number(booking.id)) {
        setPaymentCheck("required");
        setPaymentError("The Booking Service did not return this booking. Check its status again before retrying.");
        return;
      }
      const outcome = paymentOutcomeForBooking(freshBooking);
      if (outcome.kind === "paid") {
        showConfirmation(freshBooking, { reconciled: true });
        return;
      }
      setBooking(freshBooking);
      setPaymentCheck(outcome.kind === "retry" ? "retryable" : "blocked");
      setPaymentError(outcome.message);
    } catch (error) {
      setPaymentCheck("required");
      setPaymentError(`We still couldn't confirm this booking: ${error.message || "please try again."}`);
    } finally {
      setPaymentBusy(false);
    }
  }

  function resetToSearch() {
    const creationNeedsReview = ["uncertain", "checking", "check-failed", "found"].includes(creationStatus);
    if (page === "checkout" && (booking || creationNeedsReview)) {
      const message = booking
        ? `Booking #${booking.id} may still hold seats. Leaving does not cancel it; unpaid reservations expire automatically and remain visible in My trips. Leave checkout?`
        : "We couldn't confirm whether this checkout created a reservation. Leaving does not cancel any held seats. Check My trips before booking again. Leave checkout?";
      if (!window.confirm(message)) return;
    }
    setPage("home");
    setSelectedFlight(null);
    setTravellerDetails([]);
    setBooking(null);
    setConfirmation(null);
    setCheckoutStep("details");
    setCheckoutError("");
    setPaymentError("");
    setCreationStatus("idle");
    setCreationMatches([]);
    setPaymentCheck("idle");
    pendingReservationRef.current = null;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const selectedFrom = airports.find((airport) => airport.code === fromCode);
  const selectedTo = airports.find((airport) => airport.code === toCode);
  const checkoutLocked = bookingBusy || paymentBusy;
  const detailsLocked = checkoutLocked || (creationStatus !== "idle" && creationStatus !== "clear");
  const confirmedBooking = confirmation?.booking || null;
  const confirmedFlight = confirmedBooking?.flight || selectedFlight;
  const selectedFromCode = selectedFlight ? getAirportCode(selectedFlight, "from") : "";
  const selectedToCode = selectedFlight ? getAirportCode(selectedFlight, "to") : "";
  const confirmedFromCode = confirmedFlight?.departureAirportId || selectedFromCode || "—";
  const confirmedToCode = confirmedFlight?.arrivalAirportId || selectedToCode || "—";
  const confirmedFromName = confirmedFromCode === selectedFromCode
    ? getAirportName(selectedFlight, "from")
    : confirmedFromCode;
  const confirmedToName = confirmedToCode === selectedToCode
    ? getAirportName(selectedFlight, "to")
    : confirmedToCode;
  const confirmedPassengerNames = (confirmedBooking?.passengers || [])
    .map((passenger) => passenger.fullName)
    .filter(Boolean)
    .join(", ");

  return (
    <div className="min-h-screen bg-[#f7f7f4] text-ink">
      <header className={`site-header ${page === "home" ? "site-header-dark" : ""}`}>
        <div className="nav-shell">
          <button className="brand" onClick={resetToSearch} aria-label="AERO home" disabled={checkoutLocked}>
            <span className="brand-mark"><Plane size={17} strokeWidth={1.8} /></span>
            <span>AERO<span className="brand-sub">A WORLD OF POSSIBILITY</span></span>
          </button>
          <nav className={`main-nav ${mobileMenu ? "nav-open" : ""}`}>
            <button className={page === "home" ? "nav-link active" : "nav-link"} disabled={checkoutLocked} onClick={() => { resetToSearch(); setMobileMenu(false); }}>Explore</button>
            <button className={page === "trips" ? "nav-link active" : "nav-link"} disabled={checkoutLocked} onClick={() => { setPage("trips"); setMobileMenu(false); }}>My trips</button>
            <a className="nav-link" href="#footer" onClick={() => setMobileMenu(false)}>Our promise</a>
          </nav>
          <div className="nav-actions">
            {token ? (
              <div className="account-menu">
                <span className="account-avatar"><UserRound size={16} /></span>
                <span className="account-email">{email}</span>
                <button className="text-button" onClick={signOut} disabled={checkoutLocked}>Sign out</button>
              </div>
            ) : (
              <button className="signin-link" onClick={() => { setAuthMode("signin"); setAuthOpen(true); }}>
                Sign in <ArrowUpRight size={15} />
              </button>
            )}
          </div>
          <button className="mobile-menu-button" onClick={() => setMobileMenu((value) => !value)} aria-label="Toggle menu">
            {mobileMenu ? <X /> : <Menu />}
          </button>
        </div>
      </header>

      {page === "home" && (
        <>
          <main>
            <section className="aero-discovery" id="search">
              <div className="aero-discovery-shell">
                <div className="aero-intro">
                  <span className="aero-eyebrow"><i /> FLIGHT DISCOVERY, REIMAGINED</span>
                  <h1>The world is<br /><em>within reach.</em></h1>
                  <p>Choose a point of departure. Follow the possibilities from there.</p>
                </div>
                <div className="aero-experience-grid">
                  <Suspense fallback={<div className="airport-panel-loading" aria-label="Loading airport selection"><span className="loading-orbit"><Globe2 size={18} /></span></div>}>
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
                      onChangeDeparture={() => { setSelectionState("chooseDeparture"); setToCode(""); setReachableDestinations([]); }}
                      onChangeDestination={() => setSelectionState("chooseDestination")}
                      onRetryAirports={() => loadAirports()}
                      onRetryDestinations={() => { const selected = airports.find((airport) => airport.code === fromCode); if (selected) chooseDeparture(selected); }}
                      onSignIn={() => { setAuthMode("signin"); setAuthOpen(true); }}
                      departDate={departDate}
                      setDepartDate={setDepartDate}
                      today={today}
                      travellers={travellers}
                      setTravellers={setTravellers}
                      searchBusy={searchBusy}
                      searchError={searchError}
                      onSearch={searchFlights}
                    />
                  </Suspense>
                  <div className="globe-composition">
                    <div className="globe-stage-frame">
                      <GlobeErrorBoundary>
                        <Suspense fallback={<GlobeFallback reason="Loading the interactive globe renderer…" />}>
                          <GlobeStage
                            airports={airports}
                            reachableDestinations={reachableDestinations}
                            departureCode={fromCode}
                            destinationCode={toCode}
                            selectionState={selectionState}
                            onAirportSelect={(airport) => {
                              if (selectionState === "chooseDeparture") chooseDeparture(airport);
                              else if (reachableDestinations.some((destination) => destination.code === airport.code)) chooseDestination(airport);
                            }}
                          />
                        </Suspense>
                      </GlobeErrorBoundary>
                    </div>
                    <div className="globe-instruction"><span>01</span> DRAG TO EXPLORE <i /> SCROLL TO ZOOM</div>
                    <div className="globe-caption">A living atlas for the journeys ahead</div>
                    {airports.length > 0 && <div className="globe-coordinate-note">Only airports with sourced coordinates appear on the globe.</div>}
                  </div>
                </div>
              </div>
            </section>

            {hasSearched && (
              <section className="results-section content-shell" id="flight-results">
                <div className="results-top">
                  <div><span className="section-kicker">THE POSSIBILITIES</span><h2>Your flights, thoughtfully found.</h2>
                    <p>{selectedFrom?.City?.name || selectedFrom?.name || fromCode} to {selectedTo?.City?.name || selectedTo?.name || toCode} · {departDate ? dateLabel(departDate) : "All dates"}</p>
                  </div>
                  <div className="result-controls">
                    <label className="sort-control">Sort by
                      <select value={sort} onChange={(e) => setSort(e.target.value)}>
                        <option value="price_ASC">Price: low to high</option>
                        <option value="price_DESC">Price: high to low</option>
                        <option value="departureTime_ASC">Departure time</option>
                      </select>
                    </label>
                  </div>
                </div>
                {searchBusy ? <LoadingState label="Finding the right way there…" /> :
                  sortedFlights.length ? (
                    <div className="flight-layout">
                      <aside className="filter-card">
                        <div className="filter-title">Refine your search <span>01</span></div>
                        <label className="range-label">Maximum price <strong>{currency(priceCeiling)}</strong></label>
                        <input className="price-range" type="range" min="1000" max={maxFlightPrice} step="500" value={priceCeiling} onChange={(e) => setPriceCeiling(Number(e.target.value))} />
                        <div className="range-ends"><span>₹1,000</span><span>{currency(maxFlightPrice)}</span></div>
                        <div className="filter-divider" />
                        <div className="filter-note"><Sparkles size={15} /> Prices shown are returned by your local flight inventory.</div>
                      </aside>
                      <div className="flight-list">
                        {sortedFlights.map((flight) => <FlightCard key={flight.id} flight={flight} onChoose={() => beginBooking(flight)} />)}
                      </div>
                    </div>
                  ) : (
                    <div className="empty-state"><div className="empty-icon"><Plane size={23} /></div><h3>No flights found for this journey.</h3><p>Try another date or route. Results are taken directly from the connected Flight Service.</p><button className="outline-button" onClick={() => document.getElementById("search")?.scrollIntoView({ behavior: "smooth" })}>Change search</button></div>
                  )}
              </section>
            )}

          </main>
        </>
      )}

      {page === "checkout" && selectedFlight && (
        <main className="checkout-page content-shell">
          <button className="back-link" onClick={resetToSearch} disabled={checkoutLocked}><ArrowLeft size={16} /> Back to flights</button>
          <div className="checkout-heading"><span className="section-kicker">YOUR JOURNEY, COMING TOGETHER</span><h1>Almost <em>there.</em></h1><p>A few details, then the world is yours.</p></div>
          <div className="checkout-steps">
            <div className={checkoutStep === "details" ? "checkout-step current" : "checkout-step done"}><span>{checkoutStep === "details" ? "01" : <Check size={15} />}</span> Traveller details</div>
            <div className="step-line" />
            <div className={checkoutStep === "payment" ? "checkout-step current" : "checkout-step"}><span>02</span> Payment</div>
          </div>
          <div className="checkout-grid">
            <section className="checkout-main">
              {checkoutStep === "details" ? (
                <form className="panel checkout-panel" onSubmit={createReservation}>
                  <div className="panel-heading"><div><span className="section-kicker">THE PEOPLE ON THIS JOURNEY</span><h2>Traveller details</h2></div><Users size={21} /></div>
                  <p className="muted-copy">Enter each traveller's full name as it appears on their government-issued ID.</p>
                  {travellerDetails.map((person, index) => (
                    <div className="traveller-form" key={index}>
                      <div className="traveller-form-title"><span className="traveller-index">0{index + 1}</span><strong>Traveller {index + 1}</strong><span className="adult-pill">Adult</span></div>
                      <label className="form-label">Full name
                        <input className="text-input" value={person.fullName} onChange={(e) => updateTraveller(index, "fullName", e.target.value)} placeholder="As shown on your ID" autoComplete="name" maxLength={MAX_PASSENGER_NAME_LENGTH} disabled={detailsLocked} required />
                      </label>
                    </div>
                  ))}
                  <div className="notice-box"><LockKeyhole size={17} /><span><strong>About traveller details</strong> Passenger names are sent to the Booking Service when you reserve seats and are stored with the booking. Your browser does not save them.</span></div>
                  {checkoutError && <div className="inline-alert" role="alert">{checkoutError}</div>}
                  {creationStatus === "found" && (
                    <div className="recovery-box" role="status">
                      <strong>Matching reservations found</strong>
                      <p>Open an existing booking instead of creating another seat hold.</p>
                      {creationMatches.map((match) => (
                        <div className="recovery-booking" key={match.id}>
                          <div><strong>#{match.id} · {bookingStatusLabel(match.status)}</strong><small>{match.noofSeats} traveller(s) · {currency(match.totalCost)}</small></div>
                          {match.status === "booked" && <button className="outline-button" type="button" onClick={() => selectMatchedBooking(match)}>View confirmation</button>}
                          {isResumableBooking(match) && <button className="outline-button" type="button" onClick={() => selectMatchedBooking(match)}>Resume payment</button>}
                        </div>
                      ))}
                    </div>
                  )}
                  {creationStatus === "found" ? null : creationStatus === "uncertain" || creationStatus === "checking" || creationStatus === "check-failed" ? (
                    <button className="primary-button full-button" type="button" onClick={checkCreationHistory} disabled={bookingBusy}>
                      {creationStatus === "checking" ? "Checking booking history…" : creationStatus === "check-failed" ? "Check booking history again" : "Check booking history"} <ArrowRight size={17} />
                    </button>
                  ) : (
                    <button className="primary-button full-button" type="submit" disabled={bookingBusy}>
                      {bookingBusy ? "Holding your seats…" : creationStatus === "clear" ? "Try reservation again" : "Continue to payment"} <ArrowRight size={17} />
                    </button>
                  )}
                </form>
              ) : (
                <div className="panel checkout-panel payment-panel">
                  <div className="panel-heading"><div><span className="section-kicker">A SIMPLE, SECURE DEMO</span><h2>Payment</h2></div><CreditCard size={22} /></div>
                  <div className="payment-demo"><div className="payment-icon"><ShieldCheck size={24} /></div><div><strong>Simulated payment</strong><p>This demo marks the booking as paid through the Booking Service. No card details are requested or stored, and no real money moves.</p></div></div>
                  <div className="payment-lines"><span>Booking reference</span><strong>#{booking?.id ?? "—"}</strong><span>Amount due</span><strong className="amount-large">{currency(booking?.totalCost)}</strong></div>
                  {paymentError && <div className="inline-alert" role="alert">{paymentError}</div>}
                  {paymentCheck === "required" ? (
                    <>
                      <p className="small-note payment-recovery-note">No further payment attempt starts until the saved booking status is checked.</p>
                      <button className="primary-button full-button" type="button" onClick={checkPaymentStatus} disabled={paymentBusy}>
                        {paymentBusy ? "Checking booking status…" : "Check booking status"} <ArrowRight size={17} />
                      </button>
                    </>
                  ) : paymentCheck === "blocked" ? (
                    <button className="outline-button full-button" type="button" onClick={resetToSearch}>Start a new search</button>
                  ) : (
                    <button className="primary-button full-button" type="button" onClick={completePayment} disabled={paymentBusy}>
                      {paymentBusy ? "Confirming payment…" : `${paymentCheck === "retryable" ? "Retry" : "Confirm"} demo payment · ${currency(booking?.totalCost)}`} <ArrowRight size={17} />
                    </button>
                  )}
                  <p className="small-note payment-hold-note">Seats are held once under this booking. Traveller details are locked to prevent a second hold. Leaving does not cancel the reservation; unpaid reservations expire automatically. Payment retries reuse the same payment key.</p>
                </div>
              )}
            </section>
            <aside className="panel itinerary-panel">
              <span className="section-kicker">YOUR ITINERARY</span><h3>Flight summary</h3>
              <div className="itinerary-route">
                <div><strong>{getAirportCode(selectedFlight, "from")}</strong><span>{getAirportName(selectedFlight, "from")}</span><small>{timeLabel(selectedFlight.departureTime)}</small></div>
                <div className="itinerary-middle"><span className="route-rule" /><Plane size={17} /><span className="route-rule" /></div>
                <div><strong>{getAirportCode(selectedFlight, "to")}</strong><span>{getAirportName(selectedFlight, "to")}</span><small>{timeLabel(selectedFlight.arrivalTime)}</small></div>
              </div>
              <div className="summary-row"><span>Flight</span><strong>{selectedFlight.flightNumber}</strong></div>
              <div className="summary-row"><span>Date</span><strong>{dateLabel(selectedFlight.departureTime)}</strong></div>
              <div className="summary-row"><span>Travellers</span><strong>{booking?.noofSeats ?? travellers}</strong></div>
              <div className="summary-row"><span>Aircraft</span><strong>{selectedFlight.airplaneDetail?.modelNumber || "—"}</strong></div>
              <div className="summary-total"><span>Total {booking ? "to pay" : "estimated"}</span><strong>{currency(booking?.totalCost ?? Number(selectedFlight.price) * travellers)}</strong></div>
              <p className="small-note">{booking ? "The booking reference and amount above come from the saved reservation." : "Seat availability and fare are supplied by the connected Flight Service. Your reservation is created when you continue to payment."}</p>
            </aside>
          </div>
        </main>
      )}

      {page === "confirmation" && confirmedBooking && (
        <main className="confirmation-page content-shell">
          <div className="confirmation-card">
            <div className="success-mark"><Check size={28} /></div>
            <span className="section-kicker">A JOURNEY TO LOOK FORWARD TO</span>
            <h1>It's <em>happening.</em></h1>
            <p className="confirmation-copy">Your demo payment was accepted by the Booking Service. Here's the booking record returned by the service.</p>
            <div className="confirmation-ref"><span>BOOKING REFERENCE</span><strong>#{confirmedBooking.id}</strong></div>
            <div className="confirmation-route">
              <div><span>{confirmedFromCode}</span><strong>{confirmedFromName}</strong><small>{timeLabel(confirmedFlight?.departureTime)}</small></div>
              <div className="confirmation-plane"><Plane size={20} /></div>
              <div><span>{confirmedToCode}</span><strong>{confirmedToName}</strong><small>{timeLabel(confirmedFlight?.arrivalTime)}</small></div>
            </div>
            <div className="confirmation-details"><div><span>Flight</span><strong>{confirmedFlight?.flightNumber || "—"}</strong></div><div><span>Date</span><strong>{dateLabel(confirmedFlight?.departureTime)}</strong></div><div><span>Travellers</span><strong>{confirmedBooking.noofSeats}</strong></div><div><span>Total</span><strong>{currency(confirmedBooking.totalCost)}</strong></div></div>
            {confirmedPassengerNames && <p className="small-note confirmation-passengers"><strong>Passengers:</strong> {confirmedPassengerNames}</p>}
            <div className="notice-box"><InfoIcon /><span><strong>Simulation and storage</strong> This project uses a simulated payment; no real money moved. Passenger names are stored with the booking in the Booking Service, not in this browser. {confirmation.reconciled ? "Payment was confirmed from the saved booking; email delivery status was not available in that check." : confirmation.notificationStatus === "queued" ? "The confirmation email is queued." : confirmation.notificationStatus === "pending" ? "The confirmation email is pending." : "The confirmation email status is unavailable."}</span></div>
            <div className="confirmation-actions"><button className="primary-button" onClick={() => { setPage("trips"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>View my trips <ArrowRight size={17} /></button><button className="outline-button" onClick={resetToSearch}>Explore more flights</button></div>
          </div>
        </main>
      )}

      {page === "trips" && (
        <main className="trips-page content-shell">
          <div className="checkout-heading"><span className="section-kicker">YOUR TRAVEL JOURNAL</span><h1>My <em>trips.</em></h1><p>Your bookings from the Booking Service.</p></div>
          {!token ? (
            <div className="empty-state"><div className="empty-icon"><UserRound size={23} /></div><h3>Sign in to view your journey.</h3><p>Sign in to load your bookings from the Booking Service.</p><button className="primary-button" onClick={() => { setAuthMode("signin"); setAuthOpen(true); }}>Sign in <ArrowRight size={16} /></button></div>
          ) : history.status === "idle" || history.status === "loading" ? (
            <LoadingState label="Loading your bookings…" detail="Fetching your reservations from the Booking Service." />
          ) : history.status === "error" ? (
            <div className="empty-state" role="alert"><div className="empty-icon"><Ticket size={23} /></div><h3>We couldn't load your bookings.</h3><p>{history.error}</p><button className="primary-button" onClick={() => setHistoryRefresh((value) => value + 1)}>Try again <ArrowRight size={16} /></button></div>
          ) : history.items.length ? (
            <>
              <div className="trips-list">{history.items.map((trip) => {
                const tripFlight = trip.flight;
                const paid = trip.status === "booked";
                return <article className="trip-card" key={trip.id}>
                  <div className="trip-card-top"><span className={`trip-status trip-status-${trip.status}`}>{paid ? <CheckCircle2 size={14} /> : <CircleHelp size={14} />} {bookingStatusLabel(trip.status)}</span><span className="trip-reference">REF #{trip.id}</span></div>
                  <div className="trip-route"><div><strong>{tripFlight?.departureAirportId || "—"}</strong><span>Departure airport</span><small>{timeLabel(tripFlight?.departureTime)}</small></div><div className="trip-route-line"><Plane size={17} /></div><div><strong>{tripFlight?.arrivalAirportId || "—"}</strong><span>Arrival airport</span><small>{timeLabel(tripFlight?.arrivalTime)}</small></div></div>
                  <div className="trip-card-bottom"><span>{tripFlight?.flightNumber || "Flight details unavailable"} · {tripFlight ? dateLabel(tripFlight.departureTime) : "—"} · {trip.noofSeats} traveller(s)</span><strong>{currency(trip.totalCost)}</strong></div>
                </article>;
              })}</div>
              {history.pagination && history.pagination.totalPages > 1 && (
                <div className="trips-pagination">
                  <button className="outline-button" type="button" onClick={() => setHistoryPage((value) => Math.max(1, value - 1))} disabled={historyPage <= 1 || history.status === "loading"}>Previous</button>
                  <span>Page {history.pagination.page} of {history.pagination.totalPages}</span>
                  <button className="outline-button" type="button" onClick={() => setHistoryPage((value) => value + 1)} disabled={historyPage >= history.pagination.totalPages || history.status === "loading"}>Next</button>
                </div>
              )}
            </>
          ) : (
            <div className="empty-state"><div className="empty-icon"><Ticket size={23} /></div><h3>Nothing on the itinerary. Yet.</h3><p>Find a flight and your bookings will appear here from the Booking Service.</p><button className="primary-button" onClick={resetToSearch}>Find a flight <ArrowRight size={16} /></button></div>
          )}
          <p className="local-history-note"><LockKeyhole size={14} /> Bookings and passenger names are stored by the Booking Service. This browser does not cache trip details.</p>
        </main>
      )}

      <Footer />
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

function FlightCard({ flight, onChoose }) {
  const from = getAirportCode(flight, "from");
  const to = getAirportCode(flight, "to");
  const departed = new Date(flight.departureTime).getTime() < Date.now();
  return (
    <article className="flight-card">
      <div className="flight-card-top"><div className="airline-mark"><Plane size={17} /></div><div className="flight-identity"><strong>{flight.airplaneDetail?.modelNumber || "Scheduled flight"}</strong><span>{flight.flightNumber} · Flight inventory</span></div><span className={departed ? "past-inventory" : "live-inventory"}><span /> {departed ? "Departure passed" : "Seats in inventory"}</span></div>
      <div className="flight-card-middle">
        <div className="flight-point"><strong>{timeLabel(flight.departureTime)}</strong><span>{from}</span><small>{getAirportName(flight, "from")}</small></div>
        <div className="flight-duration"><span>Journey</span><div><i /><Plane size={15} /><i /></div><small>{dateLabel(flight.departureTime, { day: "numeric", month: "short", year: "numeric" })}</small></div>
        <div className="flight-point destination"><strong>{timeLabel(flight.arrivalTime)}</strong><span>{to}</span><small>{getAirportName(flight, "to")}</small></div>
        <div className="flight-fare"><span>FARE / PERSON</span><strong>{currency(flight.price)}</strong><small>{flight.totalSeats} seats shown</small></div>
      </div>
      <div className="flight-card-bottom"><span><ShieldCheck size={14} /> Fare and seat count from live local API</span><button className="choose-button" onClick={onChoose} disabled={departed} title={departed ? "This flight's scheduled departure has passed" : "Select this flight"}>{departed ? "Not bookable" : "Select flight"} <ArrowRight size={15} /></button></div>
    </article>
  );
}

function AuthModal({ mode, setMode, error, busy, onClose, onSubmit }) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="auth-modal">
        <button className="modal-close" onClick={onClose} aria-label="Close"><X size={19} /></button>
        <div className="auth-brand"><span className="brand-mark"><Plane size={16} /></span><span>AERO</span></div>
        <span className="section-kicker">{mode === "signin" ? "WELCOME BACK" : "A NEW WAY TO GO"}</span>
        <h2>{mode === "signin" ? "Your next journey awaits." : "Let's get you going."}</h2>
        <p>{mode === "signin" ? "Sign in to access the live flight inventory." : "Create an account to begin exploring flights."}</p>
        <form onSubmit={onSubmit}>
          <label className="form-label">Email address<input className="text-input" type="email" name="email" autoComplete="email" placeholder="you@example.com" required /></label>
          <label className="form-label">Password<input className="text-input" type="password" name="password" minLength="4" autoComplete={mode === "signin" ? "current-password" : "new-password"} placeholder="Enter your password" required /></label>
          {error && <div className="inline-alert">{error}</div>}
          <button className="primary-button full-button" disabled={busy}>{busy ? "Please wait…" : mode === "signin" ? "Sign in securely" : "Create account"} <ArrowRight size={16} /></button>
        </form>
        <div className="auth-switch">{mode === "signin" ? "New to AERO?" : "Already have an account?"} <button onClick={() => setMode(mode === "signin" ? "signup" : "signin")}>{mode === "signin" ? "Create an account" : "Sign in"}</button></div>
        <div className="auth-security"><LockKeyhole size={13} /> Your credentials are sent directly to your local API Gateway.</div>
      </div>
    </div>
  );
}

function LoadingState({ label, detail = "Checking the connected Flight Service inventory." }) {
  return <div className="loading-state" role="status"><span className="loading-orbit"><Plane size={19} /></span><strong>{label}</strong><p>{detail}</p></div>;
}

function Footer() {
  return <footer className="site-footer" id="footer">
      <div className="footer-shell"><div className="footer-brand"><div className="brand"><span className="brand-mark"><Plane size={17} /></span><span>AERO<span className="brand-sub">A WORLD OF POSSIBILITY</span></span></div><p>For the love of getting there.</p></div>
      <div className="footer-right"><span>MADE FOR MEANINGFUL MILES</span><span>DEMO EXPERIENCE · LOCAL FLIGHT INVENTORY</span></div>
    </div>
  </footer>;
}

function InfoIcon() {
  return <CircleHelp size={17} />;
}

function normalizeAirport(airport) {
  const latitude = airport.coordinates?.latitude ?? airport.latitude;
  const longitude = airport.coordinates?.longitude ?? airport.longitude;
  return {
    ...airport,
    cityName: airport.city?.name || airport.cityName || airport.City?.name || "",
    coordinates: latitude == null || longitude == null ? null : { latitude: Number(latitude), longitude: Number(longitude) },
    coordinateProvenance: airport.coordinateProvenance || (airport.coordinateSource ? {
      source: airport.coordinateSource,
      recordId: airport.coordinateSourceRecordId,
      retrievedAt: airport.coordinateRetrievedAt,
    } : null),
  };
}

export default App;
