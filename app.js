const currency = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR", maximumFractionDigits: 0 });
const malaysiaDateTime = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kuala_Lumpur",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});
const malaysiaClockTime = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23"
});
const malaysiaClockDate = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric"
});
let authUser = null;
let csrfToken = "";
let bookings = [];
let bookingError = "";
let vehicleCatalog = { brands: [] };
let serviceCatalog = { notice: "", classes: {}, services: [] };
let activePage = "book";
let reviews = [];
let myReview = null;
let reviewError = "";
let reviewPage = 0;
let reviewRating = 0;
let authMode = "login";
let bookingStep = "slot";
let elapsedBookingConfirmationInFlight = false;
let elapsedBookingConfirmationRetryAt = 0;
let selectedBrand = "";
let selectedModel = "";
let selectedDate = "";
let selectedTime = "";
let modalTrigger = null;
let modalCanDismiss = true;
let profileResumeBooking = false;
let alertedAppointmentIds = new Set();
let alertStorageKey = "";
let appointmentAlertQueue = [];
let activeAppointmentAlert = null;
let alertAudioContext = null;
let alertSoundEnabled = false;

async function apiRequest(action, options = {}) {
  if (window.location.protocol === "file:") {
    throw new Error("Open Motorly through its PHP server; do not open index.html as a file.");
  }
  const headers = { Accept: "application/json" };
  if (options.body) headers["Content-Type"] = "application/json";
  if (options.method && options.method !== "GET") headers["X-CSRF-Token"] = csrfToken;
  let response;
  try {
    response = await fetch(`api/index.php?action=${encodeURIComponent(action)}`, {
      credentials: "same-origin",
      ...options,
      headers: { ...headers, ...(options.headers || {}) }
    });
  } catch (error) {
    throw new Error("Can't reach the Motorly server. Check your connection and try again.");
  }
  let result;
  try {
    result = JSON.parse(await response.text());
  } catch (error) {
    throw new Error(`Motorly returned an unexpected response (HTTP ${response.status}). Check the PHP server.`);
  }
  if (!response.ok) throw new Error(result.error || "Motorly could not complete that request.");
  return result;
}

async function loadJsonFile(filename) {
  const response = await fetch(filename, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`The ${filename} file could not be loaded.`);
  return response.json();
}

async function getCsrfToken() {
  const result = await apiRequest("csrf");
  csrfToken = result.csrfToken;
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

function renderAuth(message = "", mode = authMode) {
  authMode = mode;
  document.querySelector("#app-shell").hidden = true;
  document.querySelector("#auth-screen").hidden = false;
  const localSetup = ["", "localhost", "127.0.0.1", "::1"].includes(window.location.hostname)
    ? '<p class="auth-setup-note">Setting up Motorly? <a href="README.md">Open the setup instructions</a>.</p>'
    : "";
  const registering = authMode === "register";
  document.querySelector("#auth-content").innerHTML = `
    <h2 id="auth-title">${registering ? "Create your account" : "Welcome back"}</h2>
    <p class="auth-subtitle">${registering ? "Create an account to send and track service requests." : "Sign in to book a car service and manage your requests."}</p>
    <form class="auth-form" id="auth-form" novalidate>
      ${registering ? '<div class="form-field"><label for="auth-name">Full name</label><input id="auth-name" name="name" autocomplete="name" maxlength="100" required></div>' : ""}
      <div class="form-field"><label for="auth-email">Email address</label><input id="auth-email" name="email" type="email" autocomplete="email" maxlength="254" required></div>
      <div class="form-field"><label for="auth-password">Password</label><input id="auth-password" name="password" type="password" autocomplete="${registering ? "new-password" : "current-password"}" ${registering ? 'minlength="10" maxlength="72"' : ""} required></div>
      <div class="auth-error ${message ? "visible" : ""}" id="auth-error" role="alert">${escapeHtml(message)}</div>
      <button class="button button-primary" type="submit">${registering ? "Create account" : "Log in"}</button>
    </form>
    <p class="auth-switch">${registering ? "Already have an account?" : "New to Motorly?"} <button type="button" data-action="switch-auth">${registering ? "Log in" : "Create account"}</button></p>${localSetup}`;
}

async function enterApp(user) {
  authUser = user;
  elapsedBookingConfirmationRetryAt = 0;
  alertedAppointmentIds = loadAlertedAppointmentIds(user.id);
  appointmentAlertQueue = [];
  activeAppointmentAlert = null;
  updateAlertButton();
  bookingError = "";
  await Promise.all([loadBookings(), loadReviews()]);
  document.querySelector("#auth-screen").hidden = true;
  document.querySelector("#app-shell").hidden = false;
  activePage = "home";
  bookingStep = "slot";
  selectedBrand = "";
  selectedModel = "";
  selectedDate = "";
  selectedTime = "";
  render();
  void confirmElapsedBookings();
}

async function loadBookings() {
  try {
    const result = await apiRequest("bookings");
    bookings = result.bookings;
    bookingError = "";
  } catch (error) {
    bookings = [];
    bookingError = error.message;
    console.error("Could not load booking requests:", error);
  }
}

async function loadReviews() {
  try {
    const result = await apiRequest("reviews");
    if (!Array.isArray(result.reviews) || (result.myReview !== null && typeof result.myReview !== "object")) {
      throw new Error("Motorly returned invalid review data.");
    }
    reviews = result.reviews;
    myReview = result.myReview;
    reviewError = "";
    reviewRating = myReview?.rating || 0;
    reviewPage = 0;
  } catch (error) {
    reviews = [];
    myReview = null;
    reviewError = error.message;
    console.error("Could not load Motorly reviews:", error);
  }
}

async function initialize() {
  try {
    const [vehicles, services] = await Promise.all([
      loadJsonFile("vehicle-catalog.json"),
      loadJsonFile("service-catalog.json")
    ]);
    if (!Array.isArray(vehicles.brands) || !Array.isArray(services.services) || services.services.length === 0) {
      throw new Error("Motorly's vehicle or service catalog is empty or invalid.");
    }
    for (const brand of vehicles.brands) {
      if (!brand || typeof brand.name !== "string" || !Array.isArray(brand.models)) {
        throw new Error("Motorly's vehicle catalog contains an invalid brand.");
      }
      for (const model of brand.models) {
        const range = vehicles.modelYearRanges?.[brand.name]?.[model];
        if (!Array.isArray(range) || range.length !== 2 || !Number.isInteger(range[0]) ||
          (range[1] !== null && (!Number.isInteger(range[1]) || range[1] < range[0]))) {
          throw new Error(`Motorly's vehicle year range is missing or invalid for ${brand.name} ${model}.`);
        }
      }
    }
    vehicleCatalog = vehicles;
    serviceCatalog = services;
    await getCsrfToken();
    const result = await apiRequest("me");
    if (result.user) await enterApp(result.user);
    else renderAuth();
  } catch (error) {
    renderAuth(`${error.message} Check the setup instructions and try again.`);
  }
}

async function submitAuth(form) {
  const errorBox = document.querySelector("#auth-error");
  const values = Object.fromEntries(new FormData(form).entries());
  if (authMode === "register" && (String(values.password).length < 10 || String(values.password).length > 72)) {
    errorBox.textContent = "Choose a password between 10 and 72 characters.";
    errorBox.classList.add("visible");
    return;
  }
  try {
    const result = await apiRequest(authMode === "register" ? "register" : "login", { method: "POST", body: JSON.stringify(values) });
    csrfToken = result.csrfToken;
    await enterApp(result.user);
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.classList.add("visible");
  }
}

function malaysiaNowParts() {
  return Object.fromEntries(malaysiaDateTime.formatToParts(new Date()).map((part) => [part.type, part.value]));
}

function malaysiaToday() {
  const parts = malaysiaNowParts();
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function getModelYearRange(brand, model) {
  const range = vehicleCatalog.modelYearRanges?.[brand]?.[model];
  if (!Array.isArray(range) || range.length !== 2) return null;
  const currentYear = Number(malaysiaNowParts().year);
  const firstYear = range[0];
  const lastYear = range[1] === null ? currentYear : Math.min(range[1], currentYear);
  if (!Number.isInteger(firstYear) || !Number.isInteger(lastYear) || firstYear > lastYear) return null;
  return { firstYear, lastYear };
}

function bookingPriceClass(brand, model) {
  const make = String(brand || "").toLowerCase();
  const vehicleModel = String(model || "").toLowerCase();
  const premiumMakes = ["acura", "audi", "bmw", "infiniti", "jaguar", "land rover", "lexus", "mercedes", "mini", "porsche", "volvo"];
  if (premiumMakes.some((brandName) => make.includes(brandName))) return "premium";
  if (/\b(suv|mpv|cr-v|hr-v|cx-\d|x\d{1,2}|corolla cross|yaris cross|fortuner|hilux|ranger|alphard|vellfire|innova|sorento|santa fe|tucson|x-trail|terios|avanza|rush|br-v|wr-v|ativa|raize|haval|tank|omoda|tiggo|jaecoo|sealion|atto 3|aruz|alza|exora|outlander|pajero|everest|territory)\b/i.test(vehicleModel)) return "suv";
  if (/\b(civic|accord|corolla|camry|altis|inspire|teana|preve|inspira|waja|s70|saga|persona|city|vios|mazda[356]|3 series|5 series|e-class|c-class)\b/i.test(vehicleModel)) return "standard";
  return "compact";
}

function serviceEstimate(serviceId) {
  const service = serviceCatalog.services.find((item) => item.id === serviceId);
  if (!service) return null;
  const estimate = Number(service.prices?.[bookingPriceClass(selectedBrand, selectedModel)]);
  return Number.isFinite(estimate) && estimate > 0 ? estimate : null;
}

function serviceOptionsMarkup() {
  const maintenance = serviceCatalog.services.filter((item) => item.type === "Maintenance");
  const repairs = serviceCatalog.services.filter((item) => item.type === "Repair");
  const options = (items) => items.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
  return `<option value="">Choose a service</option><optgroup label="Maintenance">${options(maintenance)}</optgroup><optgroup label="Repairs">${options(repairs)}</optgroup>`;
}

function getAvailableTimeSlots(date) {
  const parts = malaysiaNowParts();
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const currentMinutes = Number(parts.hour) * 60 + Number(parts.minute);
  const slots = [];
  for (let minutes = 8 * 60; minutes <= 19 * 60 + 30; minutes += 15) {
    if (date === today && minutes <= currentMinutes) continue;
    const hour = String(Math.floor(minutes / 60)).padStart(2, "0");
    const minute = String(minutes % 60).padStart(2, "0");
    slots.push(`${hour}:${minute}`);
  }
  return slots;
}

function formatTimeSlot(time) {
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

function renderBookingSlotStep() {
  const today = malaysiaToday();
  const slots = selectedDate ? getAvailableTimeSlots(selectedDate) : [];
  const timeOptions = slots.length
    ? `<option value="">Choose a time</option>${slots.map((time) => `<option value="${time}" ${time === selectedTime ? "selected" : ""}>${formatTimeSlot(time)}</option>`).join("")}`
    : `<option value="">${selectedDate ? "No times left today — choose another date" : "Choose a date first"}</option>`;
  return `<section class="booking-hero"><p class="eyebrow">STEP 1 OF 3 · APPOINTMENT</p><h1>Choose a day and time</h1><p>Pick a preferred 15-minute appointment slot. Your request stays pending until its scheduled time.</p></section>
    ${bookingError ? `<div class="booking-warning" role="alert">${escapeHtml(bookingError)}</div>` : ""}
    <div class="booking-layout"><section class="booking-panel">
      <form class="booking-form" id="booking-slot-form">
        <div class="form-grid">
          <div class="form-field"><label for="slot-date">Preferred date *</label><input id="slot-date" name="requestedDate" type="date" min="${today}" value="${escapeHtml(selectedDate)}" required></div>
          <div class="form-field"><label for="slot-time">Preferred time (MYT) *</label><select id="slot-time" name="requestedTime" ${slots.length ? "" : "disabled"} required>${timeOptions}</select></div>
          <p class="booking-slot-hours full">Preferred slots are available every 15 minutes from 8:00 AM to 7:30 PM Malaysia time.</p>
          <p class="form-error full" id="slot-form-error" role="alert" hidden></p>
        </div>
        <div class="modal-actions"><button class="button button-primary" type="submit">Continue to car details</button></div>
      </form>
    </section></div>`;
}

function renderBookingForm() {
  const yearRange = getModelYearRange(selectedBrand, selectedModel);
  const years = yearRange
    ? Array.from({ length: yearRange.lastYear - yearRange.firstYear + 1 }, (_, index) => yearRange.lastYear - index)
    : [];
  return `<div class="booking-layout">
    <section class="booking-panel">
      <div class="booking-selection">
        <p class="eyebrow">STEP 3 OF 3 · SERVICE REQUEST</p>
        <button class="text-link" type="button" data-action="back-model">← Change model</button>
        <p class="eyebrow">YOUR CAR</p>
        <h2>${escapeHtml(selectedBrand)} ${escapeHtml(selectedModel)}</h2>
        <div class="booking-slot-summary"><span>Preferred appointment</span><strong>${escapeHtml(formatBookingDate(selectedDate))} · ${escapeHtml(formatTimeSlot(selectedTime))} MYT</strong><button class="text-link" type="button" data-action="change-slot">Change date or time</button></div>
      </div>
      ${bookingError ? `<div class="booking-warning" role="alert">${escapeHtml(bookingError)} Booking requests are disabled until this database issue is fixed.</div>` : ""}
      <form class="booking-form" id="booking-form">
        <div class="form-grid">
          <div class="form-field"><label for="booking-year">Vehicle year *</label><select id="booking-year" name="year" required><option value="">Select year</option>${years.map((year) => `<option value="${year}">${year}</option>`).join("")}</select><p class="estimate-hint">Approximate model years; imported models may follow broader production dates.</p></div>
          <div class="form-field"><label for="booking-plate">Car number plate *</label><input id="booking-plate" name="plate" maxlength="24" autocomplete="off" placeholder="e.g. VAB 1234" required></div>
          <div class="form-field full"><label for="booking-service">Service or part needed *</label><select id="booking-service" name="serviceId" required>${serviceOptionsMarkup()}</select></div>
          <div class="form-field"><label for="booking-name">Your name *</label><input id="booking-name" name="customerName" value="${escapeHtml(authUser?.name || "")}" maxlength="100" autocomplete="name" required></div>
          <div class="form-field"><label for="booking-phone">Phone number *</label><input id="booking-phone" name="customerPhone" value="${escapeHtml(authUser?.phone || "")}" maxlength="40" type="tel" autocomplete="tel" placeholder="+60 12-345 6789" required></div>
          <div class="form-field full"><label for="booking-notes">Notes (optional)</label><textarea id="booking-notes" name="notes" maxlength="2000" placeholder="Describe the issue or any details the workshop should know."></textarea></div>
          <div class="form-field full estimate-field"><label for="booking-estimate">Estimated service cost (MYR)</label><input id="booking-estimate" type="text" value="" readonly placeholder="Choose a service to see its estimate"><p class="estimate-hint" id="booking-estimate-note">${escapeHtml(serviceCatalog.notice)} Estimate for a ${escapeHtml(serviceCatalog.classes[bookingPriceClass(selectedBrand, selectedModel)] || "vehicle")}; the workshop confirms the actual quote.</p></div>
          <p class="booking-disclaimer full">Your request stays pending until the scheduled time. When that time arrives, Motorly automatically marks it confirmed and moves it to Booking history (or does so the next time you open Motorly). This time-based status is not a live workshop confirmation; Motorly has no workshop partner network or live availability.</p>
          <p class="form-error full" id="booking-form-error" role="alert" hidden></p>
        </div>
        <div class="modal-actions"><button class="button" type="button" data-action="back-model">Back to cars</button><button class="button button-primary" type="submit" ${bookingError ? "disabled" : ""}>Send booking request</button></div>
      </form>
    </section>
  </div>`;
}

function renderPaymentMethods() {
  return `<div class="payment-methods" aria-label="Accepted payment methods">
    <span class="payment-method"><svg viewBox="0 0 32 24" aria-hidden="true"><rect x="2" y="4" width="28" height="17" rx="3"></rect><circle cx="16" cy="12.5" r="4"></circle><path d="M5 8h4M23 17h4"></path></svg>Cash</span>
    <span class="payment-method"><svg viewBox="0 0 32 24" aria-hidden="true"><path d="M3 3h8v8H3zM21 3h8v8h-8zM3 13h8v8H3zM21 13h3v3h-3zM26 13h3v8h-3zM13 3h3v3h-3zM13 8h5v3h-5zM14 15h4v6h-4z"></path></svg>QR payment</span>
    <span class="payment-method"><svg viewBox="0 0 32 24" aria-hidden="true"><rect x="2" y="3" width="28" height="18" rx="3"></rect><path d="M3 8h26M7 16h6M22 16h3"></path></svg>Card</span>
    <span class="payment-method payment-method-shopeepay"><span class="shopeepay-mark" aria-hidden="true">S</span>ShopeePay</span>
  </div>`;
}

function openPaymentNotice() {
  openModal("Please pay in person", "BOOKING REQUEST RECEIVED", `<div class="payment-popup-content">
    <p class="payment-popup-copy">To help prevent fraudulent payments and refund disputes, please make payment face-to-face at the workshop. Do not send advance payments or transfer funds to personal accounts. Confirm the final amount directly with workshop staff.</p>
    <p class="payment-popup-label">Accepted payment methods</p>
    ${renderPaymentMethods()}
    <div class="modal-actions"><button class="button button-primary" type="button" data-action="understand-payment">I understand</button></div>
  </div>`, { dismissible: false });
}

function renderBooking() {
  if (bookingStep === "slot") return renderBookingSlotStep();
  if (selectedBrand && selectedModel) return renderBookingForm();
  const matchingBrands = vehicleCatalog.brands.filter((brand) => !selectedBrand || brand.name === selectedBrand);
  if (selectedBrand) {
    const brand = matchingBrands[0];
    if (!brand) {
      selectedBrand = "";
      return renderBooking();
    }
    const models = brand.models.filter((model) => !modelSearch || model.toLowerCase().includes(modelSearch));
    return `<section class="booking-hero"><p class="eyebrow">STEP 2 OF 3 · CHOOSE YOUR CAR</p><h1>${escapeHtml(brand.name)} models</h1><p>Select the model you want to book service for.</p><button class="text-link" type="button" data-action="back-brand">← All brands</button></section>
      <label class="catalog-search"><span aria-hidden="true">⌕</span><input id="model-search" type="search" placeholder="Search ${escapeHtml(brand.name)} models..." autocomplete="off"></label>
      <div class="model-grid">${models.map((model) => `<button class="model-card" type="button" data-model="${escapeHtml(model)}"><span class="model-card-icon" aria-hidden="true">🚘</span><strong>${escapeHtml(model)}</strong><span>Choose this model →</span></button>`).join("")}</div><p class="empty-state model-no-matches" id="model-no-matches" ${models.length ? "hidden" : ""}>No models match your search.</p>`;
  }
  return `<section class="booking-hero"><p class="eyebrow">STEP 2 OF 3 · CHOOSE YOUR CAR</p><h1>Choose your car brand</h1><p>Pick a brand first, then select your model.</p></section>
    <label class="catalog-search"><span aria-hidden="true">⌕</span><input id="brand-search" type="search" placeholder="Search car brands..." autocomplete="off"></label>
    <div class="brand-grid">${vehicleCatalog.brands.map((brand, index) => `<button class="brand-card ${index < 2 ? "national-brand" : ""}" type="button" data-brand="${escapeHtml(brand.name)}"><span class="brand-card-mark" aria-hidden="true">${escapeHtml(brand.name.slice(0, 2).toUpperCase())}</span><strong>${escapeHtml(brand.name)}</strong><span>${brand.models.length} models</span></button>`).join("")}</div><p class="empty-state model-no-matches" id="brand-no-matches" hidden>No brands match your search.</p>`;
}

let modelSearch = "";

function statusLabel(status) {
  return ({ pending: "Awaiting workshop confirmation", confirmed: "Confirmed", declined: "Not available", cancelled: "Cancelled" })[status] || "Pending";
}

function bookingDueAt(booking) {
  const dueAt = new Date(`${booking.requestedDate}T${booking.requestedTime}:00+08:00`).getTime();
  return Number.isFinite(dueAt) ? dueAt : null;
}

function isBookingHistory(booking, now = Date.now()) {
  return ["cancelled", "declined"].includes(booking.status) || (bookingDueAt(booking) !== null && bookingDueAt(booking) <= now);
}

function formatBookingDate(date) {
  return new Intl.DateTimeFormat("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(new Date(`${date}T00:00:00+08:00`));
}

function loadAlertedAppointmentIds(userId) {
  alertStorageKey = `motorly-alerted-bookings:${userId}`;
  try {
    const saved = JSON.parse(localStorage.getItem(alertStorageKey) || "[]");
    if (!Array.isArray(saved)) throw new TypeError("Saved appointment alert state is not a list.");
    return new Set(saved.map(String));
  } catch (error) {
    console.error("Could not load appointment alert state:", error);
    toast("Appointment alerts may repeat after a refresh because this browser could not load its saved alert state.");
    return new Set();
  }
}

function saveAlertedAppointmentIds() {
  if (!alertStorageKey) return;
  try {
    localStorage.setItem(alertStorageKey, JSON.stringify([...alertedAppointmentIds]));
  } catch (error) {
    console.error("Could not save appointment alert state:", error);
    toast("This browser could not save appointment alert state. Keep Motorly open to avoid repeated alerts.");
  }
}

function updateAlertButton() {
  const button = document.querySelector("#enable-appointment-alerts");
  if (!button) return;
  if ("Notification" in window && Notification.permission === "denied") {
    button.hidden = true;
    button.title = "";
    return;
  }
  button.hidden = false;
  if (!("Notification" in window)) {
    button.textContent = "♧ In-app alerts active";
    button.title = "Browser notifications are unavailable; in-app alerts still work while Motorly is open.";
    return;
  }
  button.textContent = Notification.permission === "granted"
    ? "♧ Browser alerts enabled"
    : "♧ Enable browser alerts";
  button.title = "Enable browser notifications and an alert sound. Motorly must remain open for appointment alerts.";
}

async function enableAppointmentAlerts() {
  let permission = "unsupported";
  let audioResume = null;
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (AudioContextConstructor) {
    try {
      if (!alertAudioContext) alertAudioContext = new AudioContextConstructor();
      audioResume = alertAudioContext.resume().then(() => {
        alertSoundEnabled = true;
      }).catch((error) => {
        console.error("Could not enable appointment alert sound:", error);
        toast("The alert sound could not be enabled. Browser and in-app notifications can still work.");
      });
    } catch (error) {
      console.error("Could not enable appointment alert sound:", error);
      toast("The alert sound could not be enabled. Browser and in-app notifications can still work.");
    }
  }

  if ("Notification" in window) {
    permission = Notification.permission;
    if (permission === "default") {
      try {
        permission = await Notification.requestPermission();
      } catch (error) {
        console.error("Could not request browser notification permission:", error);
        toast("Browser notification permission could not be requested. In-app alerts will still work.");
      }
    }
  }

  if (audioResume) await audioResume;
  updateAlertButton();
  if (permission === "granted" && alertSoundEnabled) toast("Browser appointment alerts and sound are enabled.");
  else if (permission === "denied") toast("Browser alerts are blocked. Allow notifications for Motorly in your browser settings; in-app alerts still work.");
  else if (permission === "granted") toast("Browser appointment alerts are enabled.");
  else if (permission === "unsupported") toast("Browser notifications are unavailable here. In-app alerts still work while Motorly is open.");
  else toast("In-app appointment alerts are active. Allow browser notifications if you want operating-system alerts.");
}

function playAppointmentAlertSound() {
  if (!alertSoundEnabled || !alertAudioContext || alertAudioContext.state !== "running") return;
  const now = alertAudioContext.currentTime;
  const oscillator = alertAudioContext.createOscillator();
  const gain = alertAudioContext.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(880, now);
  oscillator.frequency.exponentialRampToValueAtTime(660, now + 0.18);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.16, now + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
  oscillator.connect(gain);
  gain.connect(alertAudioContext.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.43);
}

function showNextAppointmentAlert() {
  if (activeAppointmentAlert || appointmentAlertQueue.length === 0) return;
  activeAppointmentAlert = appointmentAlertQueue.shift();
  const booking = activeAppointmentAlert;
  document.querySelector("#appointment-alert-detail").textContent =
    `${booking.brand} ${booking.model} (${booking.plate || "plate not recorded"}) · ${booking.serviceName}\n${formatBookingDate(booking.requestedDate)} at ${formatTimeSlot(booking.requestedTime)} MYT`;
  updateAppointmentAlertStatus(booking);
  document.querySelector("#appointment-alert-backdrop").hidden = false;
  document.querySelector("#dismiss-appointment-alert").focus();
}

function updateAppointmentAlertStatus(booking) {
  const dueAt = bookingDueAt(booking);
  document.querySelector("#appointment-alert-status").textContent = booking.status === "confirmed"
    ? dueAt !== null && dueAt <= Date.now()
      ? "The scheduled time has arrived. Motorly marked this booking confirmed automatically; this is not a live workshop response."
      : "The workshop has confirmed this appointment."
    : "This request is still awaiting workshop confirmation.";
}

function dismissAppointmentAlert() {
  if (!activeAppointmentAlert) return;
  activeAppointmentAlert = null;
  document.querySelector("#appointment-alert-backdrop").hidden = true;
  showNextAppointmentAlert();
}

function scanAppointmentNotifications(now = new Date()) {
  if (!authUser) return;
  const nowMs = now.getTime();
  for (const booking of bookings) {
    if (!["pending", "confirmed"].includes(booking.status)) continue;
    const id = String(booking.id);
    if (alertedAppointmentIds.has(id)) continue;
    const dueAt = new Date(`${booking.requestedDate}T${booking.requestedTime}:00+08:00`).getTime();
    if (!Number.isFinite(dueAt) || nowMs < dueAt || nowMs - dueAt > 5 * 60 * 1000) continue;

    alertedAppointmentIds.add(id);
    saveAlertedAppointmentIds();
    appointmentAlertQueue.push(booking);
    playAppointmentAlertSound();
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        const notification = new Notification("Motorly service time", {
          body: `${booking.brand} ${booking.model}: ${booking.serviceName} is due now.`,
          tag: `motorly-booking-${id}`,
          renotify: false
        });
        notification.onclick = () => window.focus();
      } catch (error) {
        console.error("Could not display the system appointment notification:", error);
        toast("The system notification failed; the in-app reminder is shown instead.");
      }
    }
  }
  void confirmElapsedBookings(now);
  showNextAppointmentAlert();
}

async function confirmElapsedBookings(now = new Date()) {
  if (!authUser || elapsedBookingConfirmationInFlight) return;
  const nowMs = now.getTime();
  const hasElapsedPending = bookings.some((booking) =>
    booking.status === "pending" && bookingDueAt(booking) !== null && bookingDueAt(booking) <= nowMs
  );
  if (!hasElapsedPending || nowMs < elapsedBookingConfirmationRetryAt) return;

  elapsedBookingConfirmationInFlight = true;
  try {
    const result = await apiRequest("bookings-confirm-elapsed", { method: "POST", body: "{}" });
    if (!Number.isInteger(result.confirmedCount) || result.confirmedCount < 0) {
      throw new Error("Motorly returned an invalid booking status update.");
    }

    let updatedCount = 0;
    for (const booking of bookings) {
      const dueAt = bookingDueAt(booking);
      if (booking.status !== "pending" || dueAt === null || dueAt > nowMs) continue;
      booking.status = "confirmed";
      updatedCount += 1;
    }
    elapsedBookingConfirmationRetryAt = 0;
    if (updatedCount > 0) {
      updateBookingNavigationCounts();
      refreshPendingBookingSummary(nowMs);
      if (activePage === "bookings" || activePage === "history") render();
      if (activeAppointmentAlert) updateAppointmentAlertStatus(activeAppointmentAlert);
      toast(`${updatedCount} past booking${updatedCount === 1 ? "" : "s"} moved to Booking history as confirmed. This is based on the scheduled time, not a workshop response.`);
    }
  } catch (error) {
    elapsedBookingConfirmationRetryAt = nowMs + 60_000;
    console.error("Could not confirm elapsed booking requests:", error);
    toast(`A past booking could not be moved to history: ${error.message}`);
  } finally {
    elapsedBookingConfirmationInFlight = false;
  }
}

function formatCountdown(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${days}d ${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
}

function updateRealtimeHeader() {
  const now = new Date();
  const time = document.querySelector("#malaysia-clock");
  const date = document.querySelector("#malaysia-clock-date");
  const countdown = document.querySelector("#next-booking-countdown");
  if (time) time.textContent = `${malaysiaClockTime.format(now)} MYT`;
  if (date) date.textContent = malaysiaClockDate.format(now);

  if (countdown) {
    const next = bookings
      .filter((booking) => ["pending", "confirmed"].includes(booking.status))
      .map((booking) => ({
        booking,
        dueAt: new Date(`${booking.requestedDate}T${booking.requestedTime}:00+08:00`).getTime()
      }))
      .filter((item) => Number.isFinite(item.dueAt) && item.dueAt > now.getTime())
      .sort((left, right) => left.dueAt - right.dueAt)[0];
    if (activeAppointmentAlert) countdown.textContent = "A requested service time is due now";
    else if (next) countdown.textContent = `Next request in ${formatCountdown(next.dueAt - now.getTime())} · ${next.booking.brand} ${next.booking.model}`;
    else countdown.textContent = "No upcoming service requests";
  }

  updatePendingBookingTimers(now.getTime());
  scanAppointmentNotifications(now);
}

function renderBookingCard(booking, now) {
  const dueAt = bookingDueAt(booking);
  const canCancel = booking.status === "pending" && dueAt !== null && dueAt > now;
  let note = "Request received. The preferred time and final price still need workshop confirmation.";
  if (booking.status === "confirmed") {
    note = dueAt !== null && dueAt <= now
      ? "The scheduled time has passed, so Motorly automatically marked this booking confirmed and moved it to history. This is not a live workshop confirmation."
      : "The workshop has confirmed this appointment.";
  } else if (booking.status === "pending" && dueAt !== null && dueAt <= now) {
    note = "The scheduled time has passed. Motorly is updating this booking and moving it to history.";
  } else if (booking.status === "cancelled") {
    note = "This booking request was cancelled.";
  } else if (booking.status === "declined") {
    note = "The requested appointment time was not available.";
  }
  return `<article class="booking-card">
    <div class="booking-card-head"><div><p class="eyebrow">${escapeHtml(booking.brand)} · ${escapeHtml(booking.year)}</p><h2>${escapeHtml(booking.model)}</h2></div><span class="booking-status status-${escapeHtml(booking.status)}">${escapeHtml(statusLabel(booking.status))}</span></div>
    <div class="booking-card-details">
      <div><span>Number plate</span><strong>${escapeHtml(booking.plate)}</strong></div>
      <div><span>Service</span><strong>${escapeHtml(booking.serviceName)}</strong></div>
      <div><span>Preferred appointment</span><strong>${escapeHtml(formatBookingDate(booking.requestedDate))} · ${escapeHtml(formatTimeSlot(booking.requestedTime))} MYT</strong></div>
      <div><span>Price estimate</span><strong>${currency.format(booking.estimateCost)}</strong></div>
    </div>
    <p class="booking-card-note">${escapeHtml(note)}</p>
    ${canCancel ? `<div class="booking-card-actions"><button class="button button-quiet" type="button" data-action="cancel-booking" data-id="${booking.id}">Cancel request</button></div>` : ""}
  </article>`;
}

function renderBookings(showHistory = false) {
  const now = Date.now();
  const historyBookings = bookings.filter((booking) => isBookingHistory(booking, now));
  const activeBookings = bookings.filter((booking) =>
    ["pending", "confirmed"].includes(booking.status) && !isBookingHistory(booking, now)
  );
  const visibleBookings = showHistory ? historyBookings : activeBookings;
  const estimatedTotal = activeBookings.reduce((total, booking) => total + Number(booking.estimateCost), 0);
  const cards = visibleBookings.map((booking) => renderBookingCard(booking, now)).join("");
  const emptyState = showHistory
    ? '<div class="empty-state"><div class="empty-emoji">▤</div><strong>No booking history yet</strong><p>Past, cancelled, and unavailable booking requests will appear here.</p><button class="button button-primary" type="button" data-action="new-booking">Book a service</button></div>'
    : '<div class="empty-state"><div class="empty-emoji">🚘</div><strong>No upcoming bookings</strong><p>Choose your car brand and service to get started.</p><button class="button button-primary" type="button" data-action="new-booking">Book a service</button></div>';
  if (showHistory) {
    return `<section class="booking-hero"><p class="eyebrow">PAST SERVICE REQUESTS</p><h1>Booking history</h1><p>Appointments move here when their scheduled time arrives (or when you next open Motorly). Cancelled and unavailable requests are kept here too.</p><button class="button button-primary" type="button" data-action="new-booking">＋ Book another service</button></section>
      ${bookingError ? `<div class="booking-warning" role="alert">${escapeHtml(bookingError)}</div>` : ""}
      <div class="booking-list">${cards || emptyState}</div>`;
  }
  return `<section class="booking-hero"><p class="eyebrow">UPCOMING SERVICE REQUESTS</p><h1>My bookings</h1><p>Check your future service dates and confirmation status.</p><button class="button button-primary" type="button" data-action="new-booking">＋ Book another service</button></section>
    <section class="booking-total" aria-label="Estimated total across active bookings"><div><p class="eyebrow">ESTIMATED TOTAL · UPCOMING BOOKINGS</p><strong>${currency.format(estimatedTotal)}</strong><span>${activeBookings.length} upcoming booking${activeBookings.length === 1 ? "" : "s"}</span></div><p>Planning estimate only; it is not a record of payment. The workshop confirms the actual cost.</p></section>
    ${bookingError ? `<div class="booking-warning" role="alert">${escapeHtml(bookingError)}</div>` : ""}
    <div class="booking-list">${cards || emptyState}</div>`;
}

function formatReviewDate(value) {
  const date = new Date(String(value || "").replace(" ", "T"));
  if (!Number.isFinite(date.getTime())) return "Recently";
  return new Intl.DateTimeFormat("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(date);
}

function renderReviewSection() {
  const publicReviews = reviews;
  const total = publicReviews.length;
  const maxPage = Math.max(0, Math.ceil(total / 5) - 1);
  reviewPage = Math.min(reviewPage, maxPage);
  const start = total ? reviewPage * 5 + 1 : 0;
  const shownReviews = publicReviews.slice(reviewPage * 5, reviewPage * 5 + 5);
  const average = total
    ? (publicReviews.reduce((sum, review) => sum + Number(review.rating), 0) / total).toFixed(1)
    : "—";
  const cards = shownReviews.map((review) => {
    const rating = Number(review.rating);
    const stars = "★".repeat(rating) + "☆".repeat(5 - rating);
    return `<article class="review-card">
      <div class="review-card-stars" aria-label="${rating} out of 5 stars">${stars}</div>
      <p class="review-card-text">${escapeHtml(review.review_text)}</p>
      <div class="review-card-footer"><strong>Motorly member</strong><span>${escapeHtml(formatReviewDate(review.updated_at || review.created_at))}</span></div>
    </article>`;
  }).join("");
  const rating = Number(myReview?.rating || reviewRating || 0);
  const reviewText = myReview?.review_text || "";
  const submitLabel = myReview ? "Update my review" : "Share my review";

  return `<section class="home-reviews" id="motorly-reviews" aria-labelledby="reviews-title">
    <div class="home-section-heading reviews-heading">
      <div><p class="eyebrow">CUSTOMER FEEDBACK</p><h2 id="reviews-title">Reviews from Motorly members</h2><p>Real reviews shared by signed-in Motorly members. Your name and email are not displayed.</p></div>
      <div class="review-summary"><strong>${average}</strong><span class="review-summary-stars" aria-hidden="true">${total ? "★".repeat(Math.round(Number(average))) : "☆☆☆☆☆"}</span><small>${total} ${total === 1 ? "review" : "reviews"} saved</small></div>
    </div>
    ${reviewError ? `<div class="booking-warning" role="alert">${escapeHtml(reviewError)}</div>` : ""}
    <div class="review-carousel-toolbar">
      <span class="review-range" aria-live="polite">${total ? `Showing ${start}–${Math.min(start + 4, total)} of ${total}` : "No reviews yet"}</span>
      <div class="review-carousel-controls">
        <button class="review-arrow" type="button" data-action="reviews-previous" aria-label="Previous reviews" ${reviewPage === 0 ? "disabled" : ""}>←</button>
        <button class="review-arrow review-arrow-next" type="button" data-action="reviews-next" aria-label="Next reviews" ${reviewPage >= maxPage ? "disabled" : ""}>→</button>
      </div>
    </div>
    ${total
      ? `<div class="review-grid">${cards}</div>`
      : '<div class="review-empty"><span aria-hidden="true">✦</span><strong>Be the first to share your experience</strong><p>There are no submitted reviews yet. Your feedback can help improve Motorly.</p></div>'}
    <form class="review-form" id="review-form">
      <div class="review-form-heading"><div><p class="eyebrow">YOUR EXPERIENCE</p><h3>${myReview ? "Update your review" : "Write a review"}</h3></div><span class="review-member-note">Posted as Motorly member</span></div>
      <div class="review-rating-row"><span class="review-rating-label">Your rating</span><div class="review-star-picker" role="group" aria-label="Choose a rating from 1 to 5 stars">
        ${[1, 2, 3, 4, 5].map((star) => `<button class="review-star ${star <= rating ? "selected" : ""}" type="button" aria-pressed="${star === rating}" aria-label="${star} ${star === 1 ? "star" : "stars"}" data-action="review-rating" data-rating="${star}">★</button>`).join("")}
      </div><span class="review-rating-hint" id="review-rating-hint">${rating ? `${rating} out of 5` : "Select a star rating"}</span></div>
      <input id="review-rating" name="rating" type="hidden" value="${rating}">
      <label class="sr-only" for="review-text">Your review</label>
      <textarea id="review-text" name="reviewText" maxlength="1000" minlength="10" placeholder="Tell us what you think about Motorly (10–1000 characters)..." required>${escapeHtml(reviewText)}</textarea>
      <div class="review-form-footer"><p>Reviews are published immediately. Please keep feedback respectful and do not include private information.</p><button class="button button-primary" type="submit">${submitLabel}</button></div>
      <div class="form-error" id="review-error" role="alert" hidden></div>
    </form>
  </section>`;
}

function renderHome() {
  const now = Date.now();
  const upcoming = bookings.filter((booking) =>
    ["pending", "confirmed"].includes(booking.status) && !isBookingHistory(booking, now)
  );
  const pendingCount = upcoming.filter((booking) => booking.status === "pending").length;
  const historyCount = bookings.filter((booking) => isBookingHistory(booking, now)).length;
  const next = upcoming
    .map((booking) => ({ booking, dueAt: bookingDueAt(booking) }))
    .filter((item) => item.dueAt !== null)
    .sort((left, right) => left.dueAt - right.dueAt)[0];

  return `<div class="home-page">
    <section class="home-hero">
      <div class="home-hero-copy">
        <p class="hero-chip"><i></i> MALAYSIA-FOCUSED CAR SERVICE PLANNING</p>
        <h1>Make your next car-service request with confidence.</h1>
        <p>Motorly brings your preferred service time, vehicle details, and planning estimate together in one place.</p>
        <div class="home-hero-actions"><button class="button button-primary" type="button" data-page="book">＋ Book a service</button><a class="button button-quiet" href="#motorly-reviews">Learn more ↓</a></div>
        <p class="home-hero-disclaimer">Motorly is a booking-request platform, not a workshop. Time slots and estimates are not live availability or confirmed quotes.</p>
      </div>
      <figure class="home-hero-visual"><img src="assets/honda-civic-2023.jpg" alt="Example Honda Civic image from the vehicle catalogue"><figcaption>Example vehicle from the Motorly catalogue</figcaption></figure>
    </section>
    <div class="home-quick-stats" aria-label="Your Motorly overview">
      <article><span>Upcoming bookings</span><strong>${upcoming.length}</strong><small>Active requests and confirmed appointments</small></article>
      <article><span>Pending requests</span><strong>${pendingCount}</strong><small>Waiting for workshop confirmation</small></article>
      <article><span>Booking history</span><strong>${historyCount}</strong><small>Past, cancelled, or unavailable requests</small></article>
      <article><span>Next requested time</span><strong>${next ? escapeHtml(formatBookingDate(next.booking.requestedDate)) : "No request"}</strong><small>${next ? `${escapeHtml(next.booking.brand)} ${escapeHtml(next.booking.model)} · ${escapeHtml(formatTimeSlot(next.booking.requestedTime))} MYT` : "Your future requests will appear here"}</small></article>
    </div>
    <section class="home-story-section" id="motorly-story">
      <div class="home-section-heading"><div><p class="eyebrow">ABOUT MOTORLY</p><h2>A clearer way to plan car care</h2><p>Motorly is a Malaysia-focused car-service booking experience designed to help drivers organise a request before contacting a workshop.</p></div></div>
      <div class="home-story-copy"><p>Choose a preferred 15-minute time slot, select your vehicle and service, and review an estimated planning amount. Motorly keeps your requests together so you can check what is pending and what has moved into history.</p><p>Motorly currently has no workshop partner network, live workshop availability, payment processing, or automatic workshop notifications. A booking’s time-based status is not proof that a workshop has confirmed it.</p></div>
      <figure class="home-workshop-feature">
        <img src="assets/motorly-workshop-concept.png" alt="AI-generated concept image of a Motorly-branded workshop. This is illustrative artwork, not a verified Motorly location.">
      </figure>
    </section>
    <section class="home-contact-section">
      <div class="home-section-heading"><div><p class="eyebrow">CONTACT & LOCATION</p><h2>Get in touch with Motorly</h2><p>Contact details supplied for this project. A specific Motorly workshop address has not been provided.</p></div></div>
      <div class="home-contact-grid">
        <div class="home-map-card"><div class="home-map-note"><strong>Kuala Lumpur area — illustrative map only</strong><span>This is a city-level map, not a workshop pin or service-location claim.</span></div><iframe title="Illustrative map of Kuala Lumpur, not a Motorly workshop location" src="https://maps.google.com/maps?q=Kuala%20Lumpur&output=embed" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe><a class="text-link" href="https://www.google.com/maps/search/?api=1&amp;query=Kuala%20Lumpur" target="_blank" rel="noopener noreferrer">Open Kuala Lumpur in Google Maps ↗</a></div>
        <div class="home-contact-card"><span class="eyebrow">MOTORLY CONTACT</span><a class="home-contact-link" href="https://wa.me/60176602273" target="_blank" rel="noopener noreferrer"><span aria-hidden="true">◉</span><span><small>WhatsApp</small><strong>017-6602273</strong></span></a><a class="home-contact-link" href="mailto:rishenshen96@gmail.com"><span aria-hidden="true">✉</span><span><small>Email</small><strong>rishenshen96@gmail.com</strong></span></a><p>WhatsApp opens a chat with the supplied number. Email opens your default email application.</p></div>
      </div>
    </section>
    ${renderReviewSection()}
  </div>`;
}

function updateBookingNavigationCounts() {
  const now = Date.now();
  const activeBookings = bookings.filter((booking) =>
    ["pending", "confirmed"].includes(booking.status) && !isBookingHistory(booking, now)
  );
  const historyBookings = bookings.filter((booking) => isBookingHistory(booking, now));
  document.querySelector("#booking-nav-count").textContent = activeBookings.length ? String(activeBookings.length) : "";
  document.querySelector("#history-nav-count").textContent = historyBookings.length ? String(historyBookings.length) : "";
}

function pendingBookingRequests() {
  return bookings
    .filter((booking) => booking.status === "pending")
    .map((booking) => ({ booking, dueAt: bookingDueAt(booking) }))
    .sort((left, right) => (left.dueAt ?? Number.MAX_SAFE_INTEGER) - (right.dueAt ?? Number.MAX_SAFE_INTEGER));
}

function pendingBookingCountdown(dueAt, now) {
  if (dueAt === null) return "Appointment time unavailable";
  if (dueAt <= now) return "Scheduled time reached";
  return `In ${formatCountdown(dueAt - now)}`;
}

function renderPendingBookingSummary(now = Date.now()) {
  const pending = pendingBookingRequests();
  const count = pending.length;
  const countLabel = count === 1 ? "car has a pending booking" : "cars have pending bookings";
  if (!count) {
    return `<section class="pending-bookings-summary">
      <div class="pending-booking-total"><strong>0</strong><span> cars with pending bookings</span></div>
      <div class="empty-state"><div class="empty-emoji">✓</div><strong>No pending bookings</strong><p>New service requests will appear here with their remaining time.</p></div>
    </section>`;
  }
  return `<section class="pending-bookings-summary">
    <div class="pending-booking-total"><strong>${count}</strong><span> ${countLabel}</span></div>
    <p class="pending-bookings-note">Each entry represents one car with a pending service request.</p>
    <div class="pending-booking-list">${pending.map(({ booking, dueAt }) => `<article class="pending-booking-item">
      <div class="pending-booking-head"><strong>${escapeHtml(booking.brand)} ${escapeHtml(booking.model)}</strong><span>${escapeHtml(booking.serviceName)}</span></div>
      <div class="pending-booking-appointment"><span>Requested appointment</span><strong>${escapeHtml(formatBookingDate(booking.requestedDate))} · ${escapeHtml(formatTimeSlot(booking.requestedTime))} MYT</strong></div>
      <div class="pending-booking-time"><span>Time remaining</span><strong class="pending-booking-timer" data-due-at="${dueAt ?? ""}">${escapeHtml(pendingBookingCountdown(dueAt, now))}</strong></div>
    </article>`).join("")}</div>
  </section>`;
}

function openPendingBookingsModal() {
  openModal("Pending bookings", "SERVICE REQUESTS", renderPendingBookingSummary());
  document.querySelector("#next-booking-countdown").setAttribute("aria-expanded", "true");
}

function refreshPendingBookingSummary(now = Date.now()) {
  const body = document.querySelector("#modal-body");
  if (!body.querySelector(".pending-bookings-summary")) return;
  body.innerHTML = renderPendingBookingSummary(now);
}

function updatePendingBookingTimers(now = Date.now()) {
  document.querySelectorAll("#modal-body .pending-booking-timer").forEach((timer) => {
    const rawDueAt = timer.dataset.dueAt;
    const dueAt = rawDueAt ? Number(rawDueAt) : null;
    timer.textContent = pendingBookingCountdown(Number.isFinite(dueAt) ? dueAt : null, now);
  });
}

function render() {
  const accountName = authUser?.name || authUser?.email || "Your account";
  const initials = accountName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  document.querySelector("#profile-name").textContent = authUser?.name || "Your account";
  document.querySelector("#profile-email").textContent = authUser?.email || "";
  document.querySelector(".avatar").textContent = initials;
  document.querySelector(".top-avatar").textContent = initials;
  updateBookingNavigationCounts();
  document.querySelectorAll(".nav-link[data-page]").forEach((link) => {
    const active = link.dataset.page === activePage;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  document.querySelector("#page-crumb").textContent = ({ home: "Home", bookings: "My bookings", history: "Booking history" })[activePage] || "Book a service";
  document.querySelector("#page-content").innerHTML = activePage === "home"
    ? renderHome()
    : activePage === "bookings"
      ? renderBookings()
      : activePage === "history"
        ? renderBookings(true)
        : renderBooking();
}

function field(label, name, value = "", placeholder = "", required = false, type = "text", extra = "") {
  return `<div class="form-field"><label for="field-${name}">${label}${required ? " *" : ""}</label><input id="field-${name}" name="${name}" type="${type}" value="${escapeHtml(value ?? "")}" placeholder="${escapeHtml(placeholder)}" ${required ? "required" : ""} ${extra}></div>`;
}

function openModal(title, eyebrow, html, { dismissible = true } = {}) {
  modalTrigger = document.activeElement;
  modalCanDismiss = dismissible;
  document.querySelector("#modal-title").textContent = title;
  document.querySelector("#modal-eyebrow").textContent = eyebrow;
  document.querySelector("#modal-body").innerHTML = html;
  document.querySelector(".close-modal").hidden = !dismissible;
  document.querySelector("#modal-backdrop").hidden = false;
  if (modalTrigger?.id === "next-booking-countdown") modalTrigger.setAttribute("aria-expanded", "true");
  document.body.style.overflow = "hidden";
  const first = document.querySelector("#modal-backdrop").querySelector("input, select, textarea, button");
  if (first) first.focus();
}

function closeModal(force = false) {
  if (!modalCanDismiss && !force) return;
  document.querySelector("#modal-backdrop").hidden = true;
  document.body.style.overflow = "";
  document.querySelector("#next-booking-countdown").setAttribute("aria-expanded", "false");
  document.querySelector(".close-modal").hidden = false;
  if (modalTrigger?.isConnected) modalTrigger.focus();
  modalTrigger = null;
  modalCanDismiss = true;
  profileResumeBooking = false;
}

function profileForm({ requireAddress = false, resumeBooking = false } = {}) {
  profileResumeBooking = resumeBooking;
  openModal("Your account details", "ACCOUNT", `<form id="profile-form"><div class="form-grid">
    ${field("Full name", "name", authUser?.name || "", "", true)}
    <div class="form-field"><label for="account-email">Email address</label><input id="account-email" value="${escapeHtml(authUser?.email || "")}" readonly></div>
    ${field("Phone number", "phone", authUser?.phone || "", "e.g. +60 12-345 6789")}
    <div class="form-field full"><label for="profile-address">Home address${requireAddress ? " *" : " (optional)"}</label><textarea id="profile-address" name="address" maxlength="255" ${requireAddress ? "required" : ""}>${escapeHtml(authUser?.address || "")}</textarea>${requireAddress ? '<p class="estimate-hint">Add your home address to continue to car details.</p>' : ""}</div>
    <div class="form-field"><label for="profile-gender">Gender (optional)</label><select id="profile-gender" name="gender"><option value="" ${!authUser?.gender ? "selected" : ""}>Not specified</option><option value="female" ${authUser?.gender === "female" ? "selected" : ""}>Female</option><option value="male" ${authUser?.gender === "male" ? "selected" : ""}>Male</option></select></div>
    <div class="form-error full" id="profile-error" role="alert" hidden></div>
    </div><div class="modal-actions"><button type="button" class="button" data-action="close-modal">Cancel</button><button class="button button-primary" type="submit">Save details</button></div></form>`);
  if (requireAddress) document.querySelector("#profile-address")?.focus();
}

async function submitReview(form) {
  const error = document.querySelector("#review-error");
  const submitButton = form.querySelector('button[type="submit"]');
  const values = Object.fromEntries(new FormData(form).entries());
  const rating = Number(values.rating);
  const text = String(values.reviewText || "").trim();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    error.textContent = "Choose a star rating before submitting your review.";
    error.hidden = false;
    return;
  }
  if (text.length < 10 || text.length > 1000) {
    error.textContent = "Write a review between 10 and 1,000 characters.";
    error.hidden = false;
    return;
  }

  submitButton.disabled = true;
  try {
    const result = await apiRequest("review", {
      method: "POST",
      body: JSON.stringify({ rating, reviewText: text })
    });
    if (!result.review || !Number.isInteger(Number(result.review.id))) {
      throw new Error("Motorly returned an invalid saved review.");
    }
    myReview = result.review;
    reviewRating = Number(result.review.rating);
    reviews = [result.review, ...reviews.filter((review) => String(review.id) !== String(result.review.id))];
    reviewError = "";
    reviewPage = 0;
    render();
    document.querySelector("#motorly-reviews")?.scrollIntoView({ behavior: "smooth", block: "start" });
    toast("Your review has been published.");
  } catch (requestError) {
    error.textContent = requestError.message;
    error.hidden = false;
    submitButton.disabled = false;
  }
}

function updateBookingEstimate() {
  const serviceId = document.querySelector("#booking-service")?.value;
  const estimateField = document.querySelector("#booking-estimate");
  if (!estimateField) return;
  const estimate = serviceEstimate(serviceId);
  estimateField.value = estimate === null ? "" : currency.format(estimate);
}

function updateBookingTimes() {
  const dateField = document.querySelector("#slot-date");
  const timeField = document.querySelector("#slot-time");
  if (!dateField || !timeField) return;
  if (!dateField.value) {
    timeField.disabled = true;
    timeField.innerHTML = '<option value="">Choose a date first</option>';
    return;
  }
  const previous = timeField.value;
  const slots = getAvailableTimeSlots(dateField.value);
  timeField.disabled = slots.length === 0;
  timeField.innerHTML = slots.length
    ? `<option value="">Choose a time</option>${slots.map((time) => `<option value="${time}" ${time === previous ? "selected" : ""}>${formatTimeSlot(time)}</option>`).join("")}`
    : '<option value="">No times left today — choose another date</option>';
}

function toast(message) {
  const item = document.createElement("div");
  item.className = "toast";
  item.textContent = message;
  document.querySelector("#toast-region").append(item);
  window.setTimeout(() => item.remove(), 3500);
}

async function logOut() {
  try {
    await apiRequest("logout", { method: "POST", body: "{}" });
    authUser = null;
    bookings = [];
    bookingError = "";
    reviews = [];
    myReview = null;
    reviewError = "";
    reviewPage = 0;
    reviewRating = 0;
    elapsedBookingConfirmationRetryAt = 0;
    alertedAppointmentIds = new Set();
    appointmentAlertQueue = [];
    activeAppointmentAlert = null;
    alertStorageKey = "";
    document.querySelector("#appointment-alert-backdrop").hidden = true;
    authMode = "login";
    renderAuth();
    updateAlertButton();
    await getCsrfToken();
  } catch (error) {
    toast(error.message);
  }
}

function setMobileMenu(open) {
  const sidebar = document.querySelector("#sidebar");
  const button = document.querySelector("#mobile-menu");
  sidebar.classList.toggle("open", open);
  document.querySelector(".mobile-scrim").classList.toggle("visible", open);
  button.setAttribute("aria-expanded", String(open));
  button.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
}

async function cancelBooking(id) {
  const booking = bookings.find((item) => String(item.id) === String(id));
  if (!booking || booking.status !== "pending" || isBookingHistory(booking) || !confirm("Cancel this pending booking request?")) return;
  try {
    await apiRequest("booking-cancel", { method: "POST", body: JSON.stringify({ id: booking.id }) });
    booking.status = "cancelled";
    render();
    toast("Booking request cancelled.");
  } catch (error) {
    toast(error.message);
  }
}

document.addEventListener("click", async (event) => {
  const nav = event.target.closest("[data-page]");
  if (nav) {
    event.preventDefault();
    activePage = nav.dataset.page;
    bookingStep = "slot";
    selectedBrand = "";
    selectedModel = "";
    modelSearch = "";
    selectedDate = "";
    selectedTime = "";
    if (activePage === "home") await loadReviews();
    render();
    setMobileMenu(false);
    return;
  }
  const brandButton = event.target.closest("[data-brand]");
  if (brandButton) {
    const brand = vehicleCatalog.brands.find((item) => item.name === brandButton.dataset.brand);
    if (!brand) return;
    selectedBrand = brand.name;
    selectedModel = "";
    modelSearch = "";
    render();
    return;
  }
  const modelButton = event.target.closest("[data-model]");
  if (modelButton) {
    const brand = vehicleCatalog.brands.find((item) => item.name === selectedBrand);
    if (!brand?.models.includes(modelButton.dataset.model)) return;
    selectedModel = modelButton.dataset.model;
    modelSearch = "";
    render();
    return;
  }
  const action = event.target.closest("[data-action]");
  if (!action) return;
  if (action.dataset.action === "switch-auth") { renderAuth("", authMode === "login" ? "register" : "login"); return; }
  if (action.dataset.action === "back-brand") { selectedBrand = ""; selectedModel = ""; modelSearch = ""; render(); return; }
  if (action.dataset.action === "back-model") { selectedModel = ""; modelSearch = ""; render(); return; }
  if (action.dataset.action === "change-slot") { bookingStep = "slot"; render(); return; }
  if (action.dataset.action === "new-booking") { activePage = "book"; bookingStep = "slot"; selectedBrand = ""; selectedModel = ""; selectedDate = ""; selectedTime = ""; render(); return; }
  if (action.dataset.action === "review-rating") {
    const rating = Number(action.dataset.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return;
    reviewRating = rating;
    document.querySelector("#review-rating").value = String(rating);
    document.querySelectorAll(".review-star").forEach((star) => {
      const starValue = Number(star.dataset.rating);
      star.classList.toggle("selected", starValue <= rating);
      star.setAttribute("aria-pressed", String(starValue === rating));
    });
    document.querySelector("#review-rating-hint").textContent = `${rating} out of 5`;
    return;
  }
  if (action.dataset.action === "reviews-previous") {
    reviewPage = Math.max(0, reviewPage - 1);
    render();
    return;
  }
  if (action.dataset.action === "reviews-next") {
    const lastPage = Math.max(0, Math.ceil(reviews.length / 5) - 1);
    reviewPage = Math.min(lastPage, reviewPage + 1);
    render();
    return;
  }
  if (action.dataset.action === "cancel-booking") { await cancelBooking(action.dataset.id); return; }
  if (action.dataset.action === "profile") { profileForm(); return; }
  if (action.dataset.action === "pending-bookings") { openPendingBookingsModal(); return; }
  if (action.dataset.action === "logout") { await logOut(); return; }
  if (action.dataset.action === "close-modal") { closeModal(); return; }
  if (action.dataset.action === "understand-payment") {
    activePage = "home";
    render();
    closeModal(true);
    return;
  }
});

document.querySelector("#page-content").addEventListener("input", (event) => {
  if (event.target.id === "brand-search") {
    const query = event.target.value.trim().toLowerCase();
    document.querySelectorAll(".brand-card").forEach((card) => {
      card.hidden = !card.dataset.brand.toLowerCase().includes(query);
    });
    const noMatches = document.querySelector("#brand-no-matches");
    if (noMatches) noMatches.hidden = vehicleCatalog.brands.some((brand) => brand.name.toLowerCase().includes(query));
  }
  if (event.target.id === "model-search") {
    modelSearch = event.target.value.trim().toLowerCase();
    const brand = vehicleCatalog.brands.find((item) => item.name === selectedBrand);
    document.querySelectorAll(".model-card").forEach((card) => {
      card.hidden = !card.dataset.model.toLowerCase().includes(modelSearch);
    });
    const noMatches = document.querySelector("#model-no-matches");
    if (noMatches) noMatches.hidden = Boolean(brand?.models.some((model) => model.toLowerCase().includes(modelSearch)));
  }
});

document.querySelector("#page-content").addEventListener("change", (event) => {
  if (event.target.id === "booking-service") updateBookingEstimate();
  if (event.target.id === "slot-date") updateBookingTimes();
});

document.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  if (form.id === "auth-form") {
    await submitAuth(form);
    return;
  }
  if (form.id === "review-form") {
    await submitReview(form);
    return;
  }
  if (form.id === "booking-slot-form") {
    const values = Object.fromEntries(new FormData(form).entries());
    const error = document.querySelector("#slot-form-error");
    if (!values.requestedDate || !values.requestedTime) {
      error.textContent = "Choose an available appointment date and time.";
      error.hidden = false;
      return;
    }
    selectedDate = String(values.requestedDate);
    selectedTime = String(values.requestedTime);
    if (!String(authUser?.address || "").trim()) {
      profileForm({ requireAddress: true, resumeBooking: true });
      return;
    }
    bookingStep = "vehicle";
    render();
    return;
  }
  if (form.id === "profile-form") {
    const values = Object.fromEntries(new FormData(form).entries());
    const error = document.querySelector("#profile-error");
    try {
      const result = await apiRequest("profile", {
        method: "PUT",
        body: JSON.stringify({
          name: String(values.name).trim(),
          phone: String(values.phone || "").trim(),
          address: String(values.address || "").trim(),
          gender: values.gender
        })
      });
      authUser = result.user;
      const resumeBooking = profileResumeBooking;
      if (resumeBooking && !String(authUser?.address || "").trim()) {
        error.textContent = "Add your home address to continue to car details.";
        error.hidden = false;
        return;
      }
      if (resumeBooking) bookingStep = "vehicle";
      render();
      closeModal();
      toast("Account details saved.");
    } catch (requestError) {
      error.textContent = requestError.message;
      error.hidden = false;
    }
    return;
  }
  if (form.id === "booking-form") {
    const values = Object.fromEntries(new FormData(form).entries());
    const error = document.querySelector("#booking-form-error");
    const yearRange = getModelYearRange(selectedBrand, selectedModel);
    const year = Number(values.year);
    if (!selectedBrand || !selectedModel || !yearRange || !Number.isInteger(year) || year < yearRange.firstYear || year > yearRange.lastYear ||
      !String(values.plate).trim() || !values.serviceId || !selectedDate || !selectedTime || !String(values.customerName).trim() || !String(values.customerPhone).trim()) {
      error.textContent = "Complete all required booking details before sending your request.";
      error.hidden = false;
      return;
    }
    try {
      const result = await apiRequest("bookings", {
        method: "POST",
        body: JSON.stringify({
          brand: selectedBrand,
          model: selectedModel,
          plate: String(values.plate).trim(),
          year,
          serviceId: values.serviceId,
          requestedDate: selectedDate,
          requestedTime: selectedTime,
          customerName: String(values.customerName).trim(),
          customerPhone: String(values.customerPhone).trim(),
          notes: String(values.notes || "").trim()
        })
      });
      bookings.unshift(result.booking);
      bookingError = "";
      activePage = "bookings";
      bookingStep = "slot";
      selectedBrand = "";
      selectedModel = "";
      selectedDate = "";
      selectedTime = "";
      render();
      openPaymentNotice();
    } catch (requestError) {
      error.textContent = requestError.message;
      error.hidden = false;
    }
  }
});

document.querySelector("#modal-backdrop").addEventListener("click", (event) => {
  if (event.target.id === "modal-backdrop" && modalCanDismiss) closeModal();
});
document.querySelector(".close-modal").addEventListener("click", closeModal);
document.querySelector("#enable-appointment-alerts").addEventListener("click", enableAppointmentAlerts);
document.querySelector("#dismiss-appointment-alert").addEventListener("click", dismissAppointmentAlert);
document.querySelector("#mobile-menu").addEventListener("click", () => {
  setMobileMenu(!document.querySelector("#sidebar").classList.contains("open"));
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !document.querySelector("#appointment-alert-backdrop").hidden) dismissAppointmentAlert();
  else if (event.key === "Escape" && !document.querySelector("#modal-backdrop").hidden && modalCanDismiss) closeModal();
  else if (event.key === "Escape" && document.querySelector("#sidebar").classList.contains("open")) setMobileMenu(false);
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") updateRealtimeHeader();
});
window.addEventListener("storage", (event) => {
  if (event.key !== alertStorageKey || !event.newValue) return;
  try {
    const saved = JSON.parse(event.newValue);
    if (!Array.isArray(saved)) throw new TypeError("Saved appointment alert state is not a list.");
    saved.forEach((id) => alertedAppointmentIds.add(String(id)));
  } catch (error) {
    console.error("Could not sync appointment alert state from another tab:", error);
    toast("Appointment alert state could not be synced between browser tabs.");
  }
});

const scrim = document.createElement("div");
scrim.className = "mobile-scrim";
scrim.addEventListener("click", () => setMobileMenu(false));
document.body.append(scrim);
updateAlertButton();
updateRealtimeHeader();
window.setInterval(updateRealtimeHeader, 1000);
initialize();
