import { sessionService } from "../services/session.service.js";
import { clearElement, createEl } from "./dom.ui.js";

/**
 * Layer 3 (UI): Shared navigation bar and page-level authentication guards.
 */
export async function requireAuthenticatedPage(loginHref = "../index.html") {
  if (!sessionService.isAuthenticated()) {
    window.location.replace(loginHref);
    return null;
  }
  const user = await sessionService.refreshProfile();
  if (!user) {
    window.location.replace(loginHref);
    return null;
  }
  return user;
}

export async function requireAdminPage(
  loginHref = "../index.html",
  fallbackHref = "./dashboard.html"
) {
  const user = await requireAuthenticatedPage(loginHref);
  if (!user) return null;
  if (user.role !== "ADMIN") {
    window.location.replace(fallbackHref);
    return null;
  }
  return user;
}

export function renderNavbar({ mount, activePage = "", rootPrefix = "../", user = null }) {
  clearElement(mount);

  const navLinks = createEl("div", { className: "nav-links" });
  const pages = [
    { key: "dashboard", label: "ড্যাশবোর্ড", href: `${rootPrefix}pages/dashboard.html` },
    { key: "progress", label: "আমার অগ্রগতি", href: `${rootPrefix}pages/progress.html` },
  ];

  if (user?.role === "ADMIN") {
    pages.push({ key: "admin", label: "রিভিউ ও অডিট", href: `${rootPrefix}pages/admin.html` });
  }

  for (const item of pages) {
    navLinks.appendChild(
      createEl("a", {
        className: `nav-link${activePage === item.key ? " active" : ""}`,
        attrs: { href: item.href },
        text: item.label,
      })
    );
  }

  const userBox = createEl("div", { className: "nav-user" });
  if (user) {
    userBox.appendChild(createEl("span", { text: `${user.displayName} (${user.role})` }));
    userBox.appendChild(
      createEl("button", {
        className: "btn btn-secondary",
        attrs: { type: "button" },
        text: "লগআউট",
        onClick: async () => {
          await sessionService.logout();
          window.location.replace(`${rootPrefix}index.html`);
        },
      })
    );
  }

  const inner = createEl("div", { className: "container navbar-inner" }, [
    createEl("a", {
      className: "brand",
      attrs: { href: user ? `${rootPrefix}pages/dashboard.html` : `${rootPrefix}index.html` },
      text: "HSC শিখন সহায়ক",
    }),
    user ? navLinks : null,
    user ? userBox : null,
  ]);

  mount.className = "navbar";
  mount.appendChild(inner);
}
