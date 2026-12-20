// Pure request-freshness guard shared by the page's async panels so a late
// worker or engine reply from an earlier input can never overwrite a newer one.

/** True only when `requestId` matches the most recently issued `currentId`. */
export function isCurrent(requestId, currentId) {
  return requestId === currentId;
}

/** Monotonic request gate: each next() or cancel() invalidates earlier ids. */
export function createRequestGate() {
  let current = 0;
  return {
    next() { return ++current; },
    cancel() { current++; },
    isCurrent(id) { return isCurrent(id, current); },
    get value() { return current; },
  };
}
