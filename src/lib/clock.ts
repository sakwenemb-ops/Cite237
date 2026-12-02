/** Current time for server components that render per request (after `connection()`), where "now" is the point. */
export function requestTime(): number {
  return Date.now();
}
