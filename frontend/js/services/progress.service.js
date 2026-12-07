import { progressApi } from "../api/progress.api.js";

/**
 * Layer 2 (Domain): Student mastery & progress workflows.
 */
export const progressService = {
  getMyProgress() {
    return progressApi.getMyProgress();
  },
};
