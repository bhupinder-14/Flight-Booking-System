import { useRef, useState } from "react";
import { api } from "../api/client.js";
import { unavailable } from "../journey.js";
import {
  buildPaymentRequest,
  buildReservationRequest,
  classifyCreationFailure,
  classifyPaymentFailure,
  createRequestGate,
  findMatchingBookings,
  getPaymentKeyForBooking,
  paymentOutcomeForBooking,
} from "./booking-flow.js";
import {
  isPayableBooking as isResumableBooking,
} from "../my-trips/trips-controller.js";

const HISTORY_LOOKUP_LIMIT = 50;

export function useCheckout({ token, travellers, page, setPage, handleAuthExpired }) {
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

  const reservationGateRef = useRef(createRequestGate());
  const paymentGateRef = useRef(createRequestGate());
  const paymentKeysRef = useRef(new Map());
  const pendingReservationRef = useRef(null);

  function clearCheckout() {
    setSelectedFlight(null);
    setTravellerDetails([]);
    setCheckoutStep("details");
    setBooking(null);
    setBookingBusy(false);
    setPaymentBusy(false);
    setConfirmation(null);
    setCheckoutError("");
    setPaymentError("");
    setCreationStatus("idle");
    setCreationMatches([]);
    setPaymentCheck("idle");
    pendingReservationRef.current = null;
    paymentKeysRef.current.clear();
  }

  function beginBooking(flight) {
    if (!token) return handleAuthExpired();
    if (unavailable(flight, travellers)) return;
    setSelectedFlight(flight);
    setTravellerDetails(Array.from({ length: travellers }, () => ({ fullName: "" })));
    setBooking(null);
    setCheckoutStep("details");
    setCheckoutError("");
    setPaymentError("");
    setCreationStatus("idle");
    setCreationMatches([]);
    setPaymentCheck("idle");
    pendingReservationRef.current = null;
    setPage("checkout");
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
    const reason = unavailable(selectedFlight, travellerDetails.length);
    if (reason) return setCheckoutError(reason + ". Choose another flight.");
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
      if (error.status === 401) return handleAuthExpired();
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
      if (error.status === 401) return handleAuthExpired();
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
    const reserved = Number(booking?.id) === Number(serverBooking.id) ? booking : null;
    setConfirmation({ booking: { ...reserved, ...serverBooking }, notificationStatus, reconciled });
    setPage("confirmation");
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
      if (error.status === 401) return handleAuthExpired();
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
      if (error.status === 401) return handleAuthExpired();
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
      if (error.status === 401) return handleAuthExpired();
      setPaymentCheck("required");
      setPaymentError(`We still couldn't confirm this booking: ${error.message || "please try again."}`);
    } finally {
      setPaymentBusy(false);
    }
  }

  function resumeBookingPayment(serverBooking) {
    if (!token || !isResumableBooking(serverBooking)) return;
    const resumedFlight = serverBooking.flight ? { ...serverBooking.flight } : {
      id: serverBooking.flightId,
      flightNumber: null,
      departureAirportId: null,
      arrivalAirportId: null,
      departureTime: null,
      arrivalTime: null,
      price: null,
    };
    setSelectedFlight(resumedFlight);
    setTravellerDetails([]);
    setBooking(serverBooking);
    setConfirmation(null);
    setCheckoutStep("payment");
    setCheckoutError("");
    setPaymentError("");
    setCreationStatus("idle");
    setCreationMatches([]);
    setPaymentCheck("idle");
    pendingReservationRef.current = null;
    setPage("checkout");
  }

  function resetToSearch() {
    const creationNeedsReview = ["uncertain", "checking", "check-failed", "found"].includes(creationStatus);
    if (page === "checkout" && (booking || creationNeedsReview)) {
      const message = booking
        ? `Booking #${booking.id} may still hold seats. Leaving does not cancel it; unpaid reservations expire automatically and remain visible in My trips. Leave checkout?`
        : "We couldn't confirm whether this checkout created a reservation. Leaving does not cancel any held seats. Check My trips before booking again. Leave checkout?";
      if (!window.confirm(message)) return false;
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
    return true;
  }

  const checkoutLocked = bookingBusy || paymentBusy;
  const detailsLocked = checkoutLocked || (creationStatus !== "idle" && creationStatus !== "clear");

  return {
    clearCheckout, beginBooking, resetToSearch, resumeBookingPayment, confirmation, checkoutLocked, selectedFlight,
    checkoutProps: {
      selectedFlight, travellerDetails, checkoutStep, booking, bookingBusy, paymentBusy, checkoutError,
      paymentError, creationStatus, creationMatches, paymentCheck, checkoutLocked, detailsLocked,
      updateTraveller, createReservation, selectMatchedBooking, checkCreationHistory, checkPaymentStatus,
      completePayment, resetToSearch,
    },
  };
}
