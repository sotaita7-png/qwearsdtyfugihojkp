// CDN entry point for Orbit. Keep the app on its backend origin so its API, cookies,
// service worker, Scramjet assets, and Wisp WebSocket remain same-origin.
const target = new URL("https://srdf.onrender.com/");
const source = new URL(location.href);
target.search = source.search;
target.hash = source.hash;
const status = document.getElementById("orbit-launch-status");
if (status) status.textContent = "Opening Orbit… Render may take a moment to wake up.";
location.replace(target.href);
