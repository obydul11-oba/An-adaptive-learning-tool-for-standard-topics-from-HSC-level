import { clearElement, createEl } from "./dom.ui.js";

/**
 * Layer 3 (UI): Accessible inline status/error alert helper.
 */
export const alertUi = {
  show(container, message, variant = "error") {
    clearElement(container);
    const box = createEl("div", {
      className: `alert alert-${variant}`,
      attrs: { role: variant === "error" ? "alert" : "status" },
      text: message,
    });
    container.appendChild(box);
  },

  clear(container) {
    clearElement(container);
  },
};
