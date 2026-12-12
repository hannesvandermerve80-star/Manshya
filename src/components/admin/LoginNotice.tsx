import './theme.css'

/** Standard banking notice above the sign-in form. */
export function LoginNotice() {
  return <p className="mb-login-notice" role="note">
    <strong>Authorised Manshya staff only.</strong> Sign-ins and every action in the back office are recorded. Never share
    your password or sign-in code; Manshya will never ask for them.
  </p>
}
