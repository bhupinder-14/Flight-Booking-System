import { useLayoutEffect, useRef } from "react";
import { ArrowRight, UserRound, X } from "lucide-react";

function Wordmark() {
  return <span className="wordmark">
    <svg width="32" height="29" viewBox="0 0 32 29" fill="currentColor" aria-hidden="true">
      <path d="M0 27 19 2h8L8 27zm12 0 12-16 7 16h-8l-1.6-5.5L17 27z" />
    </svg>AERO
  </span>;
}

export function Header({ page, signedIn, email, locked, onExplore, onTrips, onSignIn, onSignOut }) {
  return <header className="mast"><nav aria-label="Main">
    <Wordmark />
    <button aria-current={page === "home" ? "page" : undefined} disabled={locked} onClick={onExplore}>Explore</button>
    <button aria-current={page === "trips" ? "page" : undefined} disabled={locked} onClick={onTrips}>My Trips</button>
    {signedIn && <span className="identity">{email}</span>}
    <button className="account-action" disabled={locked} onClick={signedIn ? onSignOut : onSignIn}>
      <UserRound size={16} />{signedIn ? "Sign out" : "Sign in"}
    </button>
  </nav></header>;
}

export function AuthModal({ mode, setMode, error, busy, onClose, onSubmit }) {
  const dialog = useRef(null);
  const signIn = mode === "signin";
  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    element.querySelector("input").focus();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="access" aria-labelledby="access-title"
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <Wordmark />
    <button className="dismiss" aria-label="Close" disabled={busy} onClick={onClose}><X /></button>
    <h2 id="access-title">{signIn ? "Sign in to AERO" : "Create an account"}</h2>
    <form onSubmit={onSubmit}>
      <label>Email address<input type="email" name="email" autoComplete="email" required /></label>
      <label>Password<input type="password" name="password" minLength={4} autoComplete={signIn ? "current-password" : "new-password"} required /></label>
      {error && <p role="alert">{error}</p>}
      <button className="fly" disabled={busy}>{busy ? "Please wait…" : signIn ? "Sign in" : "Create account"} <ArrowRight size={19} /></button>
    </form>
    <button className="edit-route" disabled={busy} onClick={() => setMode(signIn ? "signup" : "signin")}>
      {signIn ? "Create an account" : "Sign in instead"}
    </button>
  </dialog>;
}
