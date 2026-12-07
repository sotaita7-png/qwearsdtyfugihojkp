// Keep the public app inside the SVG wrapper. Its own browser context remains on
// Render, so Orbit API requests and the Wisp WebSocket use the backend origin.
const frame = document.getElementById("orbit-app");
const status = document.getElementById("orbit-launch-status");
const overlay = document.getElementById("orbit-launch-overlay");
if (frame && status) {
  frame.addEventListener("load", () => { if (overlay) overlay.hidden = true; }, { once: true });
  frame.addEventListener("error", () => {
    status.textContent = "Orbit could not be loaded. Use the link below to open it directly.";
  }, { once: true });
  setTimeout(() => {
    if (!overlay?.hidden) status.textContent = "Orbit is starting. Render may take a little while to wake up.";
  }, 12000);
}
