import { useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { MAX_PASSENGER_NAME_LENGTH } from "../checkout/booking-flow.js";
import { bookingStatusLabel, isPayableBooking } from "../my-trips/trips-controller.js";
import { currency, zone } from "../journey.js";
import { Schedule } from "./Flights.jsx";

function FareSummary({ flight, booking, count, children }) {
  const seats = booking ? booking.noofSeats ?? booking.passengers?.length : count;
  const total = booking ? booking.totalCost : flight.price * count;
  return <aside className="sheet fare">
    <small>One way · {flight.flightNumber || "Flight unavailable"}</small>
    <Schedule flight={flight} />
    <p>{zone}{seats != null && <> · {seats} {seats === 1 ? "traveller" : "travellers"}</>}</p>
    {!booking && <p>{currency(flight.price)} per person</p>}
    <div className="fare-action">
      <div>{booking ? "Total due" : "Party total"} <strong>{currency(total)}</strong></div>
      {children}
    </div>
  </aside>;
}

function Travellers({ people, update, locked, onSubmit }) {
  const [touched, setTouched] = useState({});
  const errors = people.map(({ fullName }) => !fullName.trim() ? "Enter a full name."
    : fullName.trim().length > MAX_PASSENGER_NAME_LENGTH ? "Use 150 characters or fewer." : "");
  function submit(event) {
    event.preventDefault();
    if (locked) return;
    const first = errors.findIndex(Boolean);
    if (first < 0) return onSubmit(event);
    setTouched({ all: true });
    event.currentTarget.elements[first].focus();
  }
  return <form id="passengers" noValidate onSubmit={submit}>
    <h2>Passenger names</h2>
    <p>Use the full name on each traveller’s ID. Up to 150 characters per name.</p>
    {people.map(({ fullName }, i) => {
      const error = (touched.all || touched[i]) && errors[i];
      return <label key={i}>Traveller {i + 1} · Full name
        <input required autoComplete="off" value={fullName} disabled={locked}
          aria-invalid={Boolean(error)} aria-describedby={error ? "error-" + i : undefined}
          onBlur={() => setTouched(old => ({ ...old, [i]: true }))}
          onChange={event => update(i, "fullName", event.target.value)} />
        {error && <span role="alert" id={"error-" + i}>{error}</span>}
      </label>;
    })}
  </form>;
}

function Matches({ matches, select }) {
  return <div role="status">
    <h2>Matching reservations</h2>
    {matches.map(match => <div key={match.id}>
      <p>#{match.id} · {bookingStatusLabel(match.status)} · {currency(match.totalCost)}</p>
      {(match.status === "booked" || isPayableBooking(match)) &&
        <button className="edit-route" onClick={() => select(match)}>
          {match.status === "booked" ? "View confirmation" : "Resume payment"}
        </button>}
    </div>)}
  </div>;
}

export default function Checkout({
  selectedFlight, travellerDetails, checkoutStep, booking, checkoutError, paymentError,
  creationStatus, creationMatches, paymentCheck, checkoutLocked, detailsLocked,
  updateTraveller, createReservation, selectMatchedBooking, checkCreationHistory, checkPaymentStatus,
  completePayment, resetToSearch,
}) {
  const payment = checkoutStep === "payment";
  const error = payment ? paymentError : checkoutError;
  const checking = ["uncertain", "checking", "check-failed"].includes(creationStatus);
  function action() {
    if (payment) {
      if (paymentCheck === "required") return ["Check booking status", checkPaymentStatus];
      if (paymentCheck === "blocked") return ["Return to search", resetToSearch];
      return [paymentCheck === "retryable" ? "Retry simulation" : "Simulate payment", completePayment];
    }
    if (checking) return ["Check booking history", checkCreationHistory];
    return [creationStatus === "clear" ? "Retry reservation" : "Reserve seats", null];
  }
  const [label, handler] = action();
  return <main className="journey">
    <header className="journey-head">
      <div><small>{payment ? "Step 2 of 2 · Payment" : "Step 1 of 2 · Before payment"}</small>
        <h1 tabIndex={-1}>{payment ? "Simulated payment" : "Traveller details"}</h1></div>
      <button onClick={resetToSearch} disabled={checkoutLocked}><ArrowLeft size={16} /> Leave checkout</button>
    </header>
    <div className="purchase">
      <section className="sheet">
        {payment ? <>
          <h2>Booking #{booking.id}</h2>
          <p>{bookingStatusLabel(booking.status)}</p>
          <p>This simulation marks your booking as paid. No card is needed and no money moves.</p>
          <p>Leaving checkout won’t cancel your reservation. Check My Trips for its current status.</p>
        </> : <Travellers people={travellerDetails} update={updateTraveller} locked={detailsLocked} onSubmit={createReservation} />}
        {error && <p role="alert">{error}</p>}
        {creationStatus === "found" && <Matches matches={creationMatches} select={selectMatchedBooking} />}
      </section>
      <FareSummary flight={selectedFlight} booking={booking} count={travellerDetails.length}>
        {creationStatus !== "found" && <button className="fly" type={handler ? "button" : "submit"}
          form={handler ? undefined : "passengers"} onClick={handler || undefined} disabled={checkoutLocked}>
          {checkoutLocked ? "Please wait…" : label} <ArrowRight size={17} />
        </button>}
      </FareSummary>
    </div>
  </main>;
}

export function Confirmation({ booking, flight, onTrips, onExplore }) {
  const itinerary = booking.flight || flight;
  return <main className="journey receipt">
    <header className="journey-head"><div>
      <small><CheckCircle2 size={18} /> {bookingStatusLabel(booking.status)}</small>
      <h1 tabIndex={-1}>Booking confirmed</h1>
    </div></header>
    <article className="sheet">
      <h2>Booking #{booking.id}</h2>
      <p>One way · {itinerary?.flightNumber || "Flight unavailable"} · {zone}</p>
      <Schedule flight={itinerary} />
      <p>Travellers · {booking.noofSeats ?? booking.passengers?.length ?? "—"}</p>
      <ul>{booking.passengers?.map((person, index) => <li key={index}>{person.fullName}</li>)}</ul>
      <h2>Simulated total · {currency(booking.totalCost)}</h2>
      <p>No money was transferred.</p>
      <button className="fly" onClick={onTrips}>View My Trips <ArrowRight size={18} /></button>
      <button className="edit-route" onClick={onExplore}>Back to search</button>
    </article>
  </main>;
}
