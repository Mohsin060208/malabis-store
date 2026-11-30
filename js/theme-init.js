/* Runs before first paint so the saved theme is applied without a flash. */
try {
  var t = localStorage.getItem("theme");
  if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
} catch (e) { /* storage unavailable: follow the system theme */ }
