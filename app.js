(() => {
  "use strict";

  const config = window.BUS_WIDGET_CONFIG || {};
  const endpoint = "/api/departures";
  const statusElement = document.querySelector("#status");
  const listElement = document.querySelector("#departure-list");
  const refreshButton = document.querySelector("#refresh-button");
  const swapButton = document.querySelector("#swap-button");
  const updatedAtElement = document.querySelector("#updated-at");
  const formatter = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit"
  });
  const updatedAtFormatter = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  let departures = [];
  let from = config.from;
  let to = config.to;
  let activeRequestController = null;

  function updateJourneyLabels() {
    document.querySelector("#from-label").textContent = from?.name || "Starting point";
    document.querySelector("#to-label").textContent = to?.name || "Destination";
  }

  updateJourneyLabels();

  function isValidPlace(place) {
    return place &&
      Number.isFinite(place.lat) &&
      Number.isFinite(place.lon) &&
      place.lat >= -90 && place.lat <= 90 &&
      place.lon >= -180 && place.lon <= 180;
  }

  function setStatus(message, isError) {
    statusElement.replaceChildren(document.createTextNode(message));
    statusElement.hidden = false;
    statusElement.classList.toggle("error", Boolean(isError));
  }

  function formatTime(timestamp) {
    return formatter.format(new Date(timestamp));
  }

  function getBusDeparture(itinerary) {
    const leg = (itinerary.legs || []).find(item =>
      item.mode === "BUS" && item.route && item.start?.scheduledTime
    );
    if (!leg) return null;
    return {
      line: leg.route.shortName || leg.route.longName || "Bus",
      destination: leg.headsign || leg.to?.name || "Bus journey",
      timestamp: Date.parse(leg.start.scheduledTime)
    };
  }

  function renderDepartures() {
    const now = Date.now();
    departures = departures.filter(item => item.timestamp > now);
    listElement.replaceChildren();

    departures.forEach((departure, index) => {
      const minutes = Math.max(0, Math.ceil((departure.timestamp - now) / 60000));
      const item = document.createElement("li");
      item.className = "departure-card";

      const info = document.createElement("div");
      info.className = "departure-info";
      const badge = document.createElement("span");
      badge.className = "line-badge";
      badge.textContent = departure.line;
      const copy = document.createElement("div");
      copy.className = "route-copy";
      const route = document.createElement("span");
      route.className = "route-name";
      route.textContent = departure.destination;
      const time = document.createElement("span");
      time.className = "departure-time";
      time.textContent = `Departs at ${formatTime(departure.timestamp)}`;
      copy.append(route, time);
      info.append(badge, copy);

      const countdown = document.createElement("div");
      countdown.className = "countdown";
      const value = document.createElement("strong");
      value.textContent = String(minutes);
      value.setAttribute("data-departure", String(departure.timestamp));
      const unit = document.createElement("span");
      unit.textContent = minutes === 1 ? "MINUTE" : "MINUTES";
      countdown.append(value, unit);
      item.append(info, countdown);
      item.style.animationDelay = `${index * 40}ms`;
      listElement.append(item);
    });

    if (departures.length === 0) {
      setStatus("No upcoming bus departures found. Try refreshing in a moment.", false);
    } else {
      statusElement.hidden = true;
    }
  }

  function updateCountdowns() {
    const now = Date.now();

    for (let index = departures.length - 1; index >= 0; index--) {
      const departure = departures[index];
      const card = listElement.children[index];

      if (departure.timestamp <= now) {
        departures.splice(index, 1);
        card?.remove();
        continue;
      }

      const minutes = Math.ceil((departure.timestamp - now) / 60000);
      const value = card?.querySelector(".countdown strong");
      const unit = card?.querySelector(".countdown span");
      if (value && value.textContent !== String(minutes)) {
        value.textContent = String(minutes);
        unit.textContent = minutes === 1 ? "MINUTE" : "MINUTES";
      }
    }

    if (departures.length === 0 && listElement.children.length === 0) {
      setStatus("No upcoming bus departures found. Try refreshing in a moment.", false);
    }
  }

  function markUpdated() {
    const updatedAt = new Date();
    updatedAtElement.dateTime = updatedAt.toISOString();
    updatedAtElement.textContent = updatedAtFormatter.format(updatedAt);
  }

  async function loadDepartures(replaceInProgress = false) {
    if (activeRequestController) {
      if (!replaceInProgress) return;
      activeRequestController.abort();
    }

    if (!isValidPlace(from) || !isValidPlace(to)) {
      setStatus("Add valid latitude and longitude values for both locations in config.js.", false);
      return;
    }

    const requestController = new AbortController();
    activeRequestController = requestController;
    refreshButton.disabled = true;
    refreshButton.setAttribute("aria-busy", "true");
    setStatus("Finding the next bus journeys…", false);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from: {
            name: from.name,
            lat: from.lat,
            lon: from.lon
          },
          to: {
            name: to.name,
            lat: to.lat,
            lon: to.lon
          }
        }),
        signal: requestController.signal
      });

      if (!response.ok) {
        throw new Error(`The Digitransit API returned HTTP ${response.status}.`);
      }

      const result = await response.json();
      if (result.errors?.length) {
        throw new Error(result.errors.map(error => error.message).join(" "));
      }

      markUpdated();
      const seenDepartures = new Set();
      departures = (result.data?.planConnection?.edges || [])
        .map(edge => edge.node)
        .map(getBusDeparture)
        .filter(item => item && Number.isFinite(item.timestamp) && item.timestamp > Date.now())
        .sort((a, b) => a.timestamp - b.timestamp)
        .filter(item => {
          const key = `${item.line}:${item.timestamp}`;
          if (seenDepartures.has(key)) return false;
          seenDepartures.add(key);
          return true;
        })
        .slice(0, 3);
      renderDepartures();
    } catch (error) {
      if (error.name !== "AbortError") {
        setStatus(`Could not load departures: ${error.message}`, true);
      }
    } finally {
      if (activeRequestController === requestController) {
        activeRequestController = null;
        refreshButton.disabled = false;
        refreshButton.removeAttribute("aria-busy");
      }
    }
  }

  swapButton.addEventListener("click", () => {
    [from, to] = [to, from];
    updateJourneyLabels();
    loadDepartures(true);
  });
  refreshButton.addEventListener("click", () => loadDepartures());
  loadDepartures();
  window.setInterval(updateCountdowns, 1000);
  window.setInterval(loadDepartures, 30000);
})();
