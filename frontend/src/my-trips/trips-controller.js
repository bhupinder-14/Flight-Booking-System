import { api } from "../api/client.js";
import { isAmbiguousFailure } from "../checkout/booking-flow.js";

export const TRIPS_PAGE_SIZE = 10;
export const HOLD_EXPIRY_MS = 5 * 60 * 1000;

const PAYABLE_STATUSES = new Set(["initiated", "pending"]);
const CANCELLABLE_STATUSES = new Set(["initiated", "pending"]);
const ACTIVE_HOLD_STATUSES = new Set(["reservation_pending", "initiated", "pending"]);
const STATUS_LABELS = {
  reservation_pending: "Confirming seats",
  initiated: "Awaiting payment",
  pending: "Payment pending",
  booked: "Payment accepted · Demo",
  cancelled: "Cancelled or expired",
};

export function createTripsState() {
  return {
    page: 1,
    listStatus: "idle",
    refreshReason: "",
    items: [],
    pagination: null,
    listError: "",
    selectedId: null,
    detailStatus: "idle",
    detail: null,
    detailError: "",
    cancelStatus: "idle",
    cancelError: "",
    actionNotice: "",
  };
}

export function bookingStatusLabel(status) {
  return STATUS_LABELS[status] || "Status unavailable";
}

export function isPayableBooking(booking) {
  return PAYABLE_STATUSES.has(booking?.status);
}

export function isCancellableBooking(booking) {
  return CANCELLABLE_STATUSES.has(booking?.status);
}

export function isActiveHoldStatus(status) {
  return ACTIVE_HOLD_STATUSES.has(status);
}

export function isAuthError(error) {
  return Number(error?.status) === 401;
}

export function holdExpiryAt(booking) {
  if (!isActiveHoldStatus(booking?.status)) return null;
  const createdAt = Date.parse(booking?.createdAt);
  return Number.isFinite(createdAt) ? createdAt + HOLD_EXPIRY_MS : null;
}

export function holdRemainingMs(booking, now = Date.now()) {
  const expiryAt = holdExpiryAt(booking);
  return expiryAt == null ? null : Math.max(0, expiryAt - now);
}

export function formatHoldCountdown(milliseconds) {
  if (milliseconds == null) return "";
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

export function bookingsListPath(page = 1) {
  const query = new URLSearchParams({
    page: String(Math.max(1, Number(page) || 1)),
    limit: String(TRIPS_PAGE_SIZE),
  });
  return `/bookingService/api/v1/bookings?${query.toString()}`;
}

function bookingPath(id) {
  return `/bookingService/api/v1/bookings/${encodeURIComponent(id)}`;
}

function messageOf(error, fallback) {
  return error?.message || fallback;
}

export function toTripSummary(booking) {
  const flight = booking?.flight || null;
  return {
    id: booking?.id ?? null,
    reference: booking?.id == null ? "—" : `#${booking.id}`,
    status: booking?.status || "unknown",
    statusLabel: bookingStatusLabel(booking?.status),
    flightAvailable: Boolean(flight),
    flightNumber: flight?.flightNumber || "Flight details unavailable",
    from: flight?.departureAirportId || "—",
    to: flight?.arrivalAirportId || "—",
    departureTime: flight?.departureTime || null,
    arrivalTime: flight?.arrivalTime || null,
    seats: Number(booking?.noofSeats || 0),
    amount: Number(booking?.totalCost || 0),
    createdAt: booking?.createdAt || null,
    paidAt: booking?.paidAt || null,
  };
}

export function createTripsController({
  token = "",
  request = api,
  onAuthExpired = null,
} = {}) {
  let sessionToken = token || "";
  let disposed = false;
  let state = createTripsState();
  let listSequence = 0;
  let detailSequence = 0;
  let cancelSequence = 0;
  const listeners = new Set();

  function emit() {
    if (disposed) return;
    listeners.forEach((listener) => listener(state));
  }

  function setState(patch) {
    state = { ...state, ...patch };
    emit();
  }

  function isCurrentList(sequence, requestToken) {
    return !disposed && sessionToken === requestToken && listSequence === sequence;
  }

  function isCurrentDetail(sequence, requestToken) {
    return !disposed && sessionToken === requestToken && detailSequence === sequence;
  }

  function expireSession() {
    if (disposed) return;
    sessionToken = "";
    listSequence += 1;
    detailSequence += 1;
    cancelSequence += 1;
    state = createTripsState();
    emit();
    onAuthExpired?.();
  }

  function mergeListBooking(updated) {
    if (!updated?.id || !state.items.some((item) => Number(item.id) === Number(updated.id))) return;
    setState({
      items: state.items.map((item) => Number(item.id) === Number(updated.id) ? updated : item),
    });
  }

  function start({ reason = "" } = {}) {
    return loadPage(1, { reason });
  }

  function loadPage(page = 1, { reason = "" } = {}) {
    if (disposed || !sessionToken) return Promise.resolve();
    const pageNumber = Math.max(1, Math.floor(Number(page) || 1));
    const requestToken = sessionToken;
    const sequence = ++listSequence;
    const isRefresh = Boolean(reason);

    if (!isRefresh) {
      detailSequence += 1;
      cancelSequence += 1;
    }
    setState({
      page: pageNumber,
      listStatus: isRefresh ? "refreshing" : "loading",
      refreshReason: reason,
      listError: "",
      ...(isRefresh ? {} : { items: [], pagination: null }),
      ...(isRefresh ? {} : {
        selectedId: null,
        detailStatus: "idle",
        detail: null,
        detailError: "",
        cancelStatus: "idle",
        cancelError: "",
        actionNotice: "",
      }),
    });

    return request(bookingsListPath(pageNumber), { token: requestToken })
      .then((result) => {
        if (!isCurrentList(sequence, requestToken)) return;
        setState({
          listStatus: "ready",
          refreshReason: "",
          listError: "",
          items: Array.isArray(result?.items) ? result.items : [],
          pagination: result?.pagination || null,
        });
      })
      .catch((error) => {
        if (!isCurrentList(sequence, requestToken)) return;
        if (isAuthError(error)) {
          expireSession();
          return;
        }
        const message = messageOf(error, "Unable to load your bookings.");
        if (state.items.length) {
          setState({ listStatus: "ready", refreshReason: "", listError: message });
        } else {
          setState({ listStatus: "error", refreshReason: "", listError: message });
        }
      });
  }

  function retryList() {
    return loadPage(state.page);
  }

  function refreshList() {
    return loadPage(state.page, { reason: "manual" });
  }

  function goToPage(page) {
    return loadPage(page);
  }

  function loadDetail(id, { mode = "open" } = {}) {
    if (disposed || !sessionToken || id == null) return Promise.resolve();
    const requestToken = sessionToken;
    const sequence = ++detailSequence;
    const opening = mode === "open";

    if (opening) {
      cancelSequence += 1;
      setState({
        selectedId: id,
        detailStatus: "loading",
        detail: null,
        detailError: "",
        cancelStatus: "idle",
        cancelError: "",
        actionNotice: "",
      });
    } else {
      setState({ detailStatus: "refreshing", detailError: "" });
    }

    return request(bookingPath(id), { token: requestToken })
      .then((freshBooking) => {
        if (!isCurrentDetail(sequence, requestToken)) return;
        if (!freshBooking || freshBooking.id == null) {
          throw new Error("The Booking Service returned an invalid booking.");
        }
        setState({
          detail: freshBooking,
          detailStatus: "ready",
          detailError: "",
          cancelStatus: ["busy", "rechecking"].includes(state.cancelStatus) ? state.cancelStatus : "idle",
          cancelError: ["busy", "rechecking"].includes(state.cancelStatus) ? state.cancelError : "",
          ...(opening ? {} : { actionNotice: "" }),
        });
        mergeListBooking(freshBooking);
      })
      .catch((error) => {
        if (!isCurrentDetail(sequence, requestToken)) return;
        if (isAuthError(error)) {
          expireSession();
          return;
        }
        const message = messageOf(error, "Unable to load this booking.");
        if (opening || !state.detail) {
          setState({ detailStatus: "error", detailError: message });
        } else {
          setState({ detailStatus: "ready", detailError: message });
        }
      });
  }

  function openDetail(id) {
    return loadDetail(id, { mode: "open" });
  }

  function closeDetail() {
    if (state.cancelStatus === "busy" || state.cancelStatus === "rechecking") return;
    detailSequence += 1;
    cancelSequence += 1;
    setState({
      selectedId: null,
      detailStatus: "idle",
      detail: null,
      detailError: "",
      cancelStatus: "idle",
      cancelError: "",
      actionNotice: "",
    });
  }

  function retryDetail() {
    return state.selectedId == null ? Promise.resolve() : loadDetail(state.selectedId, { mode: "open" });
  }

  function refreshDetail() {
    return state.selectedId == null ? Promise.resolve() : loadDetail(state.selectedId, { mode: "refresh" });
  }

  function beginCancel() {
    if (
      disposed
      || state.detailStatus !== "ready"
      || !isCancellableBooking(state.detail)
      || state.cancelStatus === "busy"
      || state.cancelStatus === "rechecking"
    ) return;
    setState({ cancelStatus: "confirming", cancelError: "", actionNotice: "" });
  }

  function dismissCancel() {
    if (state.cancelStatus === "busy" || state.cancelStatus === "rechecking") return;
    setState({ cancelStatus: "idle", cancelError: "" });
  }

  function recheckAfterCancelFailure(id, requestToken, conflict) {
    const sequence = ++detailSequence;
    setState({
      cancelStatus: "rechecking",
      cancelError: "",
      actionNotice: "",
    });
    return request(bookingPath(id), { token: requestToken })
      .then((freshBooking) => {
        if (!isCurrentDetail(sequence, requestToken)) return;
        if (!freshBooking || freshBooking.id == null) {
          throw new Error("The Booking Service returned an invalid booking.");
        }
        setState({
          detail: freshBooking,
          detailStatus: "ready",
          detailError: "",
          cancelStatus: "idle",
          cancelError: "",
          actionNotice: conflict
            ? "This booking changed before cancellation. Its latest saved status is shown below."
            : "We couldn't confirm whether cancellation completed. Its latest saved status is shown below.",
        });
        mergeListBooking(freshBooking);
      })
      .catch((error) => {
        if (!isCurrentDetail(sequence, requestToken)) return;
        if (isAuthError(error)) {
          expireSession();
          return;
        }
        setState({
          cancelStatus: "error",
          cancelError: `We couldn't refresh this booking after cancellation failed. ${messageOf(error, "Please try again.")}`,
        });
      });
  }

  function confirmCancel() {
    if (!sessionToken || !state.detail?.id || state.cancelStatus !== "confirming" || !isCancellableBooking(state.detail)) {
      return Promise.resolve();
    }
    const requestToken = sessionToken;
    const detailSequenceAtStart = detailSequence;
    const sequence = ++cancelSequence;
    const bookingId = state.detail.id;
    setState({ cancelStatus: "busy", cancelError: "", actionNotice: "" });

    return request(`${bookingPath(bookingId)}/cancel`, {
      token: requestToken,
      method: "POST",
    })
      .then((updatedBooking) => {
        if (
          disposed
          || sessionToken !== requestToken
          || detailSequence !== detailSequenceAtStart
          || cancelSequence !== sequence
        ) return;
        if (!updatedBooking || updatedBooking.id == null) {
          setState({ cancelStatus: "error", cancelError: "The Booking Service returned an invalid cancellation result." });
          return;
        }
        setState({
          detail: updatedBooking,
          detailStatus: "ready",
          detailError: "",
          cancelStatus: "idle",
          cancelError: "",
          actionNotice: "Reservation cancelled. Its seats have been released.",
        });
        mergeListBooking(updatedBooking);
      })
      .catch((error) => {
        if (
          disposed
          || sessionToken !== requestToken
          || detailSequence !== detailSequenceAtStart
          || cancelSequence !== sequence
        ) return;
        if (isAuthError(error)) {
          expireSession();
          return;
        }
        if (Number(error?.status) === 409 || isAmbiguousFailure(error)) {
          return recheckAfterCancelFailure(bookingId, requestToken, Number(error?.status) === 409);
        }
        setState({ cancelStatus: "error", cancelError: messageOf(error, "Unable to cancel this booking.") });
      });
  }

  function refreshAfterExpiry() {
    if (disposed || !sessionToken) return Promise.resolve();
    const selectedId = state.selectedId;
    const listRefresh = loadPage(state.page, { reason: "expiry" });
    if (selectedId != null) loadDetail(selectedId, { mode: "refresh" });
    return listRefresh;
  }

  function setToken(nextToken) {
    if (disposed) return;
    const normalized = nextToken || "";
    if (normalized === sessionToken) return;
    sessionToken = normalized;
    listSequence += 1;
    detailSequence += 1;
    cancelSequence += 1;
    state = createTripsState();
    emit();
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function dispose() {
    disposed = true;
    listSequence += 1;
    detailSequence += 1;
    cancelSequence += 1;
    listeners.clear();
  }

  return {
    start,
    setToken,
    loadPage,
    retryList,
    refreshList,
    goToPage,
    openDetail,
    closeDetail,
    retryDetail,
    refreshDetail,
    beginCancel,
    dismissCancel,
    confirmCancel,
    refreshAfterExpiry,
    subscribe,
    dispose,
    getSnapshot: () => state,
  };
}
