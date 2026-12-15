/** Shown when live updates stop, so nobody trusts an old number. */
export const LinkNotice = ({ lost }: { lost: boolean }) =>
  lost ? (
    <p className="notice" role="status">
      Connection lost. Reconnecting, so the numbers below may be out of date.
    </p>
  ) : null
