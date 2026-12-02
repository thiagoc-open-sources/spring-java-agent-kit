// Reading a hook payload, safely.
//
// Both hooks are handed their event as JSON on stdin. The failure this file
// exists for is the one that showed up the first time the check hook was driven
// from a test: **a hook that waits on a stdin nobody closes hangs, and a hook
// that hangs is worse than a hook that is wrong.** It stalls the session it was
// meant to serve, silently, with no output to explain it.
//
// So the read is bounded three ways: no stdin at all is not an event, a stdin
// that stays open past the deadline is abandoned, and anything that is not
// JSON is not an event either. Every one of those returns `null`, which both
// hooks treat as "say nothing".

const DEADLINE_MS = 5000;

/**
 * The hook payload, or `null` if there isn't one.
 *
 * Never throws and never hangs. `null` is the answer for every failure,
 * because a knowledge tool has no failure mode that is allowed to reach the
 * session it is watching.
 */
export function readHookPayload({ deadlineMs = DEADLINE_MS } = {}) {
  return new Promise((resolve) => {
    // A hook run by hand in a terminal has no event to read and would otherwise
    // sit waiting for one to be typed.
    if (process.stdin.isTTY) return resolve(null);

    let raw = "";
    let done = false;

    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };

    const timer = setTimeout(() => finish(null), deadlineMs);
    if (typeof timer.unref === "function") timer.unref();

    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => (raw += chunk));
    process.stdin.on("error", () => finish(null));
    process.stdin.on("end", () => {
      try {
        const payload = JSON.parse(raw);
        finish(payload !== null && typeof payload === "object" ? payload : null);
      } catch {
        finish(null);
      }
    });
  });
}
