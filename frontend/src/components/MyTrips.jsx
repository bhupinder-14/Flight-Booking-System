import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, CheckCircle2, CircleHelp, Clock3,
  LockKeyhole, Plane, RefreshCw, Ticket, UserRound,
} from "lucide-react";
import { api } from "../api/client.js";
import {
  bookingStatusLabel,
  createTripsController,
  createTripsState,
  formatHoldCountdown,
  holdExpiryAt,
  holdRemainingMs,
  isActiveHoldStatus,
  isCancellableBooking,
  isPayableBooking,
  toTripSummary,
} from "../my-trips/trips-controller.js";

const currency = (value) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(value || 0));

const dateLabel = (value, options = { day: "numeric", month: "short", year: "numeric" }) =>
  value ? new Date(value).toLocaleDateString("en-IN", options) : "—";

const timeLabel = (value) =>
  value ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }) : "—";

function statusNote(booking) {
  if (booking.status === "initiated") return "Seats are held, but payment has not started.";
  if (booking.status === "pending") return "Payment is pending; the held seats can still expire.";
  if (booking.status === "reservation_pending") return "The Booking Service is confirming the seat reservation.";
  if (booking.status === "booked") {
    return `Payment accepted by the simulator${booking.paidAt ? ` on ${dateLabel(booking.paidAt)}` : ""}.`;
  }
  if (booking.status === "cancelled") return "This reservation is cancelled or expired. Its seats are not held.";
  return "The Booking Service returned a status this demo does not recognise.";
}

function refreshLabel(reason) {
  if (reason === "payment") return "Refreshing your bookings after payment…";
  if (reason === "expiry") return "Hold window ended. Refreshing saved booking status…";
  if (reason === "manual") return "Refreshing your bookings…";
  return "Refreshing your bookings…";
}

function LoadingTrips({ label, detail }) {
  return <div className="loading-state" role="status"><span className="loading-orbit"><Plane size={19} /></span><strong>{label}</strong><p>{detail}</p></div>;
}

function HoldCountdown({ booking, now, refreshing = false }) {
  const remaining = holdRemainingMs(booking, now);
  if (remaining == null) return null;
  if (remaining <= 0) {
    return <span className="trip-countdown trip-countdown-expired"><Clock3 size={13} /> {refreshing ? "Expiry reached — refreshing saved status…" : "Expiry reached — refresh to check saved status"}</span>;
  }
  return <span className="trip-countdown"><Clock3 size={13} /> Hold ends in {formatHoldCountdown(remaining)}</span>;
}

function TripStatus({ status }) {
  const paid = status === "booked";
  return (
    <span className={`trip-status trip-status-${status}`}>
      {paid ? <CheckCircle2 size={14} /> : <CircleHelp size={14} />} {bookingStatusLabel(status)}
    </span>
  );
}

function BookingsList({ snapshot, controller, onFindFlight, now }) {
  const refreshing = snapshot.listStatus === "refreshing";
  const hasItems = snapshot.items.length > 0;
  const initialLoading = snapshot.listStatus === "idle" || snapshot.listStatus === "loading"
    || (refreshing && !hasItems);

  if (initialLoading) {
    const loading = snapshot.refreshReason === "payment"
      ? {
          label: "Refreshing your bookings after payment…",
          detail: "Payment was completed. Fetching the latest saved statuses from the Booking Service.",
        }
      : snapshot.refreshReason === "expiry"
        ? { label: "Checking hold status…", detail: "The hold window ended. Fetching the latest saved status." }
        : { label: "Loading your bookings…", detail: "Fetching your reservations from the Booking Service." };
    return <LoadingTrips {...loading} />;
  }

  if (snapshot.listStatus === "error") {
    return (
      <div className="empty-state" role="alert">
        <div className="empty-icon"><Ticket size={23} /></div>
        <h3>We couldn't load your bookings.</h3>
        <p>{snapshot.listError}</p>
        <button className="primary-button" type="button" onClick={() => controller.retryList()}>Try again <ArrowRight size={16} /></button>
      </div>
    );
  }

  if (!hasItems) {
    return (
      <div className="empty-state">
        <div className="empty-icon"><Ticket size={23} /></div>
        <h3>Nothing on the itinerary. Yet.</h3>
        <p>Find a flight and your bookings will appear here from the Booking Service.</p>
        <button className="primary-button" type="button" onClick={onFindFlight}>Find a flight <ArrowRight size={16} /></button>
      </div>
    );
  }

  const pagination = snapshot.pagination;
  return (
    <>
      {refreshing && <div className="trips-refresh-banner" role="status"><RefreshCw size={14} /> {refreshLabel(snapshot.refreshReason)}</div>}
      {snapshot.listError && (
        <div className="inline-alert trips-refresh-error" role="alert">
          {snapshot.listError} <button className="text-button" type="button" onClick={() => controller.retryList()}>Try again</button>
        </div>
      )}
      <div className="trips-toolbar">
        <span>{pagination?.total ?? snapshot.items.length} booking(s) from the Booking Service</span>
        <button className="outline-button" type="button" onClick={() => controller.refreshList()} disabled={refreshing}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>
      <div className="trips-list">
        {snapshot.items.map((booking) => {
          const trip = toTripSummary(booking);
          return (
            <article className="trip-card" key={booking.id}>
              <div className="trip-card-top">
                <TripStatus status={booking.status} />
                <span className="trip-reference">REF {trip.reference}</span>
              </div>
              <div className="trip-route">
                <div><strong>{trip.from}</strong><span>Departure airport</span><small>{dateLabel(trip.departureTime, { day: "numeric", month: "short" })} · {timeLabel(trip.departureTime)}</small></div>
                <div className="trip-route-line"><Plane size={17} /></div>
                <div><strong>{trip.to}</strong><span>Arrival airport</span><small>{dateLabel(trip.arrivalTime, { day: "numeric", month: "short" })} · {timeLabel(trip.arrivalTime)}</small></div>
              </div>
              <p className="trip-status-note">{statusNote(booking)}</p>
              <HoldCountdown booking={booking} now={now} refreshing={refreshing} />
              <div className="trip-card-bottom">
                <span>{trip.flightNumber} · {trip.seats} traveller(s){trip.flightAvailable ? ` · ${dateLabel(trip.departureTime)}` : ""}</span>
                <strong>{currency(trip.amount)}</strong>
              </div>
              <div className="trip-card-actions">
                <span>Booked {dateLabel(trip.createdAt)}</span>
                <button className="choose-button" type="button" onClick={() => controller.openDetail(booking.id)}>View details <ArrowRight size={15} /></button>
              </div>
            </article>
          );
        })}
      </div>
      {pagination && pagination.totalPages > 1 && (
        <div className="trips-pagination">
          <button className="outline-button" type="button" onClick={() => controller.goToPage(snapshot.page - 1)} disabled={snapshot.page <= 1 || snapshot.listStatus !== "ready"}>Previous</button>
          <span>Page {pagination.page} of {pagination.totalPages}</span>
          <button className="outline-button" type="button" onClick={() => controller.goToPage(snapshot.page + 1)} disabled={snapshot.page >= pagination.totalPages || snapshot.listStatus !== "ready"}>Next</button>
        </div>
      )}
      <p className="local-history-note"><LockKeyhole size={14} /> Bookings and passenger names are stored by the Booking Service. This browser does not cache trip details.</p>
    </>
  );
}

function TripDetail({ snapshot, controller, now, onResumePayment }) {
  const detail = snapshot.detail;
  const cancelBusy = snapshot.cancelStatus === "busy" || snapshot.cancelStatus === "rechecking";
  const backButton = (
    <button className="back-link" type="button" onClick={() => controller.closeDetail()} disabled={cancelBusy}>
      <ArrowLeft size={16} /> Back to bookings
    </button>
  );

  if (!detail) {
    if (snapshot.detailStatus === "error") {
      return (
        <>
          {backButton}
          <div className="empty-state" role="alert">
            <div className="empty-icon"><Ticket size={23} /></div>
            <h3>We couldn't load this booking.</h3>
            <p>{snapshot.detailError}</p>
            <button className="primary-button" type="button" onClick={() => controller.retryDetail()}>Try again <ArrowRight size={16} /></button>
          </div>
        </>
      );
    }
    return (
      <>
        {backButton}
        <LoadingTrips label={`Loading booking #${snapshot.selectedId}…`} detail="Fetching owner-scoped details from the Booking Service." />
      </>
    );
  }

  const trip = toTripSummary(detail);
  const payable = isPayableBooking(detail);
  const cancellable = isCancellableBooking(detail);
  const actionsLocked = snapshot.cancelStatus !== "idle" || snapshot.detailStatus === "refreshing";
  const passengerRows = Array.isArray(detail.passengers) ? detail.passengers : [];

  return (
    <>
      {backButton}
      <article className="panel trip-detail">
        <div className="trip-detail-heading">
          <div><span className="section-kicker">OWNER BOOKING DETAIL</span><h2>Booking {trip.reference}</h2></div>
          <TripStatus status={detail.status} />
        </div>
        <p className="trip-status-note">{statusNote(detail)}</p>
        <HoldCountdown booking={detail} now={now} refreshing={snapshot.detailStatus === "refreshing"} />
        {snapshot.detailStatus === "refreshing" && <div className="trips-refresh-banner" role="status"><RefreshCw size={14} /> Refreshing this booking from the Booking Service…</div>}
        {snapshot.detailError && (
          <div className="inline-alert" role="alert">
            {snapshot.detailError} <button className="text-button" type="button" onClick={() => controller.refreshDetail()}>Retry refresh</button>
          </div>
        )}
        {snapshot.actionNotice && <div className="notice-box" role="status"><CircleHelp size={17} /><span>{snapshot.actionNotice}</span></div>}

        <div className="trip-route trip-detail-route">
          <div><strong>{trip.from}</strong><span>Departure airport</span><small>{dateLabel(trip.departureTime, { day: "numeric", month: "short", year: "numeric" })} · {timeLabel(trip.departureTime)}</small></div>
          <div className="trip-route-line"><Plane size={17} /></div>
          <div><strong>{trip.to}</strong><span>Arrival airport</span><small>{dateLabel(trip.arrivalTime, { day: "numeric", month: "short", year: "numeric" })} · {timeLabel(trip.arrivalTime)}</small></div>
        </div>
        {!trip.flightAvailable && (
          <div className="notice-box"><CircleHelp size={17} /><span><strong>Flight details unavailable</strong> The Flight Service did not supply flight information for this booking. The saved booking reference, amount, seats and status are still shown.</span></div>
        )}
        <div className="trip-detail-grid">
          <div><span>FLIGHT</span><strong>{trip.flightNumber}</strong></div>
          <div><span>BOOKED ON</span><strong>{dateLabel(trip.createdAt)}</strong></div>
          <div><span>SEATS</span><strong>{trip.seats}</strong></div>
          <div><span>AMOUNT</span><strong>{currency(trip.amount)}</strong></div>
        </div>

        <div className="trip-passengers">
          <span className="section-kicker">PASSENGERS ON THIS BOOKING</span>
          {passengerRows.length ? (
            <ul>{passengerRows.map((passenger, index) => <li key={passenger.id ?? index}><UserRound size={14} /> {passenger.fullName}</li>)}</ul>
          ) : <p>No passenger names were returned for this booking.</p>}
          <p className="small-note">Shown only in this signed-in owner's detail view. Passenger names are not stored by this browser.</p>
        </div>

        {snapshot.cancelStatus === "confirming" && (
          <div className="trip-cancel-confirm" role="alertdialog" aria-label="Confirm cancellation">
            <strong>Cancel booking {trip.reference}?</strong>
            <p>This unpaid hold will be cancelled and its seats released. The Booking Service will confirm the result.</p>
            <div>
              <button className="outline-button" type="button" onClick={() => controller.dismissCancel()}>Keep reservation</button>
              <button className="danger-button" type="button" onClick={() => controller.confirmCancel()}>Confirm cancellation</button>
            </div>
          </div>
        )}
        {snapshot.cancelStatus === "busy" && <div className="trip-cancel-status" role="status">Cancelling the unpaid reservation…</div>}
        {snapshot.cancelStatus === "rechecking" && <div className="trip-cancel-status" role="status">Checking the current saved booking status…</div>}
        {snapshot.cancelStatus === "error" && (
          <div className="inline-alert trip-cancel-error" role="alert">
            {snapshot.cancelError} <button className="text-button" type="button" onClick={() => controller.dismissCancel()}>Dismiss</button>
          </div>
        )}

        {snapshot.cancelStatus === "idle" && (
          <div className="trip-detail-actions">
            {payable && (
              <button className="primary-button" type="button" onClick={() => onResumePayment(detail)} disabled={actionsLocked}>
                Resume payment <ArrowRight size={16} />
              </button>
            )}
            {cancellable && (
              <button className="outline-button" type="button" onClick={() => controller.beginCancel()} disabled={actionsLocked}>
                Cancel unpaid reservation
              </button>
            )}
            <button className="outline-button" type="button" onClick={() => controller.refreshDetail()} disabled={actionsLocked}>
              <RefreshCw size={14} /> Refresh status
            </button>
            {payable && <p className="small-note trip-action-note">Payment can be resumed only while the hold is awaiting payment. Retries reuse the same payment key for this booking.</p>}
            {detail.status === "reservation_pending" && <p className="small-note trip-action-note">Seats are still being confirmed. Refresh the status before paying or cancelling.</p>}
            {detail.status === "booked" && <p className="small-note trip-action-note">This booking is paid. Cancellation is not available for paid bookings.</p>}
            {detail.status === "cancelled" && <p className="small-note trip-action-note">This reservation is already inactive; no further action is available.</p>}
          </div>
        )}
      </article>
    </>
  );
}

export default function MyTrips({
  token,
  refreshAfterPayment = false,
  onAuthExpired,
  onSignIn,
  onFindFlight,
  onResumePayment,
}) {
  const [snapshot, setSnapshot] = useState(() => createTripsState());
  const [now, setNow] = useState(() => Date.now());
  const controllerRef = useRef(null);
  const authExpiredRef = useRef(onAuthExpired);
  const handledExpiriesRef = useRef(new Set());

  useEffect(() => {
    authExpiredRef.current = onAuthExpired;
  }, [onAuthExpired]);

  useEffect(() => {
    if (!token) {
      controllerRef.current = null;
      setSnapshot(createTripsState());
      return undefined;
    }
    const controller = createTripsController({
      token,
      request: api,
      onAuthExpired: (error) => authExpiredRef.current?.(error),
    });
    controllerRef.current = controller;
    setSnapshot(controller.getSnapshot());
    const unsubscribe = controller.subscribe(setSnapshot);
    controller.start({ reason: refreshAfterPayment ? "payment" : "" });
    return () => {
      unsubscribe();
      controller.dispose();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [token, refreshAfterPayment]);

  const holdsByKey = new Map();
  for (const booking of [snapshot.detail, ...snapshot.items]) {
    if (!booking || holdExpiryAt(booking) == null) continue;
    holdsByKey.set(`${booking.id}:${booking.createdAt}`, booking);
  }
  const activeHolds = [...holdsByKey.values()];
  const hasActiveHolds = activeHolds.length > 0;

  useEffect(() => {
    if (!token || !hasActiveHolds) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [token, hasActiveHolds]);

  useEffect(() => {
    if (!token || !hasActiveHolds || !controllerRef.current) return;
    const due = activeHolds.filter((booking) => {
      const key = `${booking.id}:${booking.createdAt}`;
      return holdExpiryAt(booking) <= now && !handledExpiriesRef.current.has(key);
    });
    if (!due.length) return;
    due.forEach((booking) => handledExpiriesRef.current.add(`${booking.id}:${booking.createdAt}`));
    controllerRef.current.refreshAfterExpiry();
  }, [token, hasActiveHolds, now, snapshot.items, snapshot.detail]);

  const controller = controllerRef.current;

  return (
    <main className="trips-page content-shell">
      <div className="checkout-heading"><span className="section-kicker">YOUR TRAVEL JOURNAL</span><h1>My <em>trips.</em></h1><p>Your bookings from the Booking Service.</p></div>
      {!token ? (
        <div className="empty-state">
          <div className="empty-icon"><UserRound size={23} /></div>
          <h3>Sign in to view your journey.</h3>
          <p>Sign in to load your owner-scoped bookings from the Booking Service.</p>
          <button className="primary-button" type="button" onClick={onSignIn}>Sign in <ArrowRight size={16} /></button>
        </div>
      ) : !controller ? (
        <LoadingTrips label="Loading your bookings…" detail="Connecting to the Booking Service." />
      ) : snapshot.selectedId != null ? (
        <TripDetail snapshot={snapshot} controller={controller} now={now} onResumePayment={onResumePayment} />
      ) : (
        <BookingsList snapshot={snapshot} controller={controller} onFindFlight={onFindFlight} now={now} />
      )}
    </main>
  );
}
