import { formatService } from "../services/format.service.js";
import { sessionService } from "../services/session.service.js";
import { alertUi } from "../ui/alert.ui.js";
import { renderNavbar } from "../ui/navbar.ui.js";

async function initAuthPage() {
  const navbarMount = document.getElementById("navbar-mount");
  renderNavbar({ mount: navbarMount, rootPrefix: "./", user: null });

  if (sessionService.isAuthenticated()) {
    const existing = await sessionService.refreshProfile();
    if (existing) {
      window.location.replace("./pages/dashboard.html");
      return;
    }
  }

  const tabLogin = document.getElementById("tab-login");
  const tabRegister = document.getElementById("tab-register");
  const loginForm = document.getElementById("login-form");
  const registerForm = document.getElementById("register-form");
  const alertBox = document.getElementById("auth-alert");
  const loginSubmit = document.getElementById("login-submit");
  const registerSubmit = document.getElementById("register-submit");

  function switchTab(mode) {
    alertUi.clear(alertBox);
    const isLogin = mode === "login";
    tabLogin.classList.toggle("active", isLogin);
    tabRegister.classList.toggle("active", !isLogin);
    tabLogin.setAttribute("aria-selected", String(isLogin));
    tabRegister.setAttribute("aria-selected", String(!isLogin));
    loginForm.hidden = !isLogin;
    registerForm.hidden = isLogin;
  }

  tabLogin.addEventListener("click", () => switchTab("login"));
  tabRegister.addEventListener("click", () => switchTab("register"));

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    alertUi.clear(alertBox);
    loginSubmit.disabled = true;

    try {
      const formData = new FormData(loginForm);
      const email = String(formData.get("email") ?? "").trim();
      const password = String(formData.get("password") ?? "");
      await sessionService.login(email, password);
      window.location.replace("./pages/dashboard.html");
    } catch (err) {
      alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
    } finally {
      loginSubmit.disabled = false;
    }
  });

  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    alertUi.clear(alertBox);
    registerSubmit.disabled = true;

    try {
      const formData = new FormData(registerForm);
      const displayName = String(formData.get("displayName") ?? "").trim();
      const email = String(formData.get("email") ?? "").trim();
      const password = String(formData.get("password") ?? "");
      await sessionService.register(email, password, displayName);
      window.location.replace("./pages/dashboard.html");
    } catch (err) {
      alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
    } finally {
      registerSubmit.disabled = false;
    }
  });
}

void initAuthPage();
