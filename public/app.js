"use strict";

const address = document.querySelector("#address");
const form = document.querySelector("#address-form");
const viewer = document.querySelector("#viewer");
const homePanel = document.querySelector("#home-panel");
const viewerPanel = document.querySelector("#viewer-panel");
const backButton = document.querySelector("#back");
const forwardButton = document.querySelector("#forward");
const reloadButton = document.querySelector("#reload");
const homeButton = document.querySelector("#home");
const statusText = document.querySelector("#status-text");
const statusDot = document.querySelector("#status-dot");

let history = [];
let historyIndex = -1;
let allowedHosts = [];

function encodeOrigin(origin) { return btoa(unescape(encodeURIComponent(origin))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, ""); }
function decodeOrigin(value) { try { return decodeURIComponent(escape(atob(value.replace(/-/g, "+").replace(/_/g, "/")))); } catch { return null; } }

function normalizeAddress(value) {
  const trimmed = value.trim();
  if (!trimmed) throw new Error("Enter a website address.");
  return new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
}

function hostAllowed(hostname) {
  return allowedHosts.some((rule) => rule.startsWith("*.") ? hostname.endsWith(`.${rule.slice(2)}`) : hostname === rule);
}

function proxyAddress(destination) {
  return `/p/${encodeOrigin(destination.origin)}${destination.pathname}${destination.search}${destination.hash}`;
}

function renderNavigation() {
  backButton.disabled = historyIndex <= 0;
  forwardButton.disabled = historyIndex >= history.length - 1;
}

function openAddress(value, addToHistory = true) {
  let destination;
  try { destination = normalizeAddress(value); } catch (error) { setStatus(error.message, false); return; }
  if (!["http:", "https:"].includes(destination.protocol)) { setStatus("Only http and https addresses are supported.", false); return; }
  if (!hostAllowed(destination.hostname)) { setStatus("That host has not been approved in config/allowed-hosts.json.", false); return; }
  address.value = destination.href;
  homePanel.hidden = true;
  viewerPanel.hidden = false;
  setStatus(`Opening ${destination.hostname}…`, false);
  viewer.src = proxyAddress(destination);
  if (addToHistory) {
    history = history.slice(0, historyIndex + 1);
    history.push(destination.href);
    historyIndex = history.length - 1;
    renderNavigation();
  }
}

function setStatus(message, ready) {
  statusText.textContent = message;
  statusDot.classList.toggle("ready", ready);
}

function goHome() {
  viewer.removeAttribute("src");
  viewerPanel.hidden = true;
  homePanel.hidden = false;
  address.value = "";
}

form.addEventListener("submit", (event) => { event.preventDefault(); openAddress(address.value); });
backButton.addEventListener("click", () => { if (historyIndex > 0) { historyIndex -= 1; openAddress(history[historyIndex], false); renderNavigation(); } });
forwardButton.addEventListener("click", () => { if (historyIndex < history.length - 1) { historyIndex += 1; openAddress(history[historyIndex], false); renderNavigation(); } });
reloadButton.addEventListener("click", () => { if (viewer.src) { setStatus("Reloading…", false); viewer.contentWindow.location.reload(); } });
homeButton.addEventListener("click", goHome);

viewer.addEventListener("load", () => {
  try {
    const current = new URL(viewer.contentWindow.location.href);
    const parts = current.pathname.match(/^\/p\/([^/]+)(\/.*)?$/);
    if (!parts) return;
    const origin = decodeOrigin(parts[1]);
    if (!origin) return;
    const destination = new URL(`${parts[2] || "/"}${current.search}${current.hash}`, origin);
    address.value = destination.href;
    setStatus(`Connected to ${destination.hostname}`, true);
  } catch {
    setStatus("Site loaded", true);
  }
});

fetch("/api/config")
  .then((response) => response.json())
  .then((config) => {
    allowedHosts = config.allowedHosts || [];
  })
  .catch(() => setStatus("Could not load the approved-site list.", false));

renderNavigation();
