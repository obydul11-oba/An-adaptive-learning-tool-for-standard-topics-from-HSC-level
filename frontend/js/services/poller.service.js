import { jobApi } from "../api/job.api.js";
import { APP_CONFIG } from "../config/app.config.js";

const TERMINAL_STATUSES = new Set([
  "COMPLETED",
  "PARTIALLY_COMPLETED",
  "NEEDS_REVIEW",
  "FAILED",
]);

/**
 * Layer 2 (Domain): Non-overlapping recursive poller for document processing jobs.
 */
export const pollerService = {
  isTerminal(status) {
    return TERMINAL_STATUSES.has(status);
  },

  startJobPolling(jobId, { onUpdate, onDone, onError, intervalMs = APP_CONFIG.POLL_INTERVAL_MS }) {
    let cancelled = false;
    let timerId = null;

    async function tick() {
      if (cancelled) return;
      try {
        const jobStatus = await jobApi.getStatus(jobId);
        if (cancelled) return;
        onUpdate?.(jobStatus);
        if (TERMINAL_STATUSES.has(jobStatus.status)) {
          onDone?.(jobStatus);
          return;
        }
        timerId = window.setTimeout(tick, intervalMs);
      } catch (err) {
        if (cancelled) return;
        onError?.(err);
      }
    }

    void tick();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  },
};
