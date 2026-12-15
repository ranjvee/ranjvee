(() => {
  "use strict";

  const config = window.BUS_WIDGET_CONFIG || {};
  const endpoint = "/api/fixed-departures";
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
  let isReverseJourney = false;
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

  function getFixedStopDepartures(result) {
    const departures = [];

    (result.data?.stops || []).forEach(stop => {
      if (!stop) return;
      const configuredStop = (config.fixedStops || []).find(item => item.gtfsId === stop.gtfsId);
      const stopName = configuredStop?.name || stop.name || "Fixed stop";

      (stop.stoptimesWithoutPatterns || []).forEach(stoptime => {
        const departureSeconds = Number.isFinite(stoptime.realtimeDeparture)
          ? stoptime.realtimeDeparture
          : stoptime.scheduledDeparture;
        const timestamp = (Number(stoptime.serviceDay) + Number(departureSeconds)) * 1000;
        const mode = stoptime.trip?.route?.mode || "BUS";
        const modeLabel = mode === "SUBWAY" || mode === "METRO"
          ? "METRO"
          : mode === "BUS"
            ? "BUS"
            : mode;

        departures.push({
          line: stoptime.trip?.route?.shortName ||
            (modeLabel === "METRO" ? "Metro" : stoptime.trip?.route?.longName || modeLabel),
          modeLabel,
          destination: configuredStop?.destination || stoptime.headsign || stop.name || "Departure",
          stopId: stop.gtfsId,
          stopName,
          stopCode: stop.code || "",
          timestamp
        });
      });
    });

    return departures;
  }

  function selectByStop(items, limit) {
    const groups = new Map();
    items.forEach(item => {
      if (!groups.has(item.stopId)) groups.set(item.stopId, []);
      groups.get(item.stopId).push(item);
    });

    const selected = [];
    while (selected.length < limit) {
      let foundDeparture = false;
      groups.forEach(group => {
        const item = group.shift();
        if (item && selected.length < limit) {
          selected.push(item);
          foundDeparture = true;
        }
      });
      if (!foundDeparture) break;
    }

    return selected;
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
      badge.title = departure.modeLabel;
      badge.setAttribute("aria-label", `${departure.modeLabel} ${departure.line}`);
      const copy = document.createElement("div");
      copy.className = "route-copy";
      const route = document.createElement("span");
      route.className = "route-name";
      const stopDetails = departure.stopCode
        ? `${departure.stopName} · ${departure.stopCode}`
        : departure.stopName;
      route.textContent = `${departure.destination} · ${stopDetails}`;
      const mode = document.createElement("span");
      mode.className = "departure-mode";
      mode.textContent = departure.modeLabel;
      const time = document.createElement("span");
      time.className = "departure-time";
      time.textContent = `Departs at ${formatTime(departure.timestamp)}`;
      copy.append(mode, route, time);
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
      setStatus("No upcoming bus or metro departures found. Try refreshing in a moment.", false);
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
      setStatus("No upcoming bus or metro departures found. Try refreshing in a moment.", false);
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

    const direction = isReverseJourney ? "toFrom" : "fromTo";
    const fixedStops = Array.isArray(config.fixedStops)
      ? config.fixedStops.filter(stop =>
          stop?.direction === direction &&
          typeof stop?.gtfsId === "string" &&
          stop.gtfsId.length > 0 &&
          stop.gtfsId.length <= 100
        )
      : [];

    if (fixedStops.length === 0) {
      setStatus(`Add fixed stops for the selected direction (${from?.name || "origin"} to ${to?.name || "destination"}) in config.js.`, false);
      return;
    }

    const requestController = new AbortController();
    activeRequestController = requestController;
    refreshButton.disabled = true;
    refreshButton.setAttribute("aria-busy", "true");
    setStatus("Finding the next bus and metro departures…", false);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stops: fixedStops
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
      const upcomingDepartures = getFixedStopDepartures(result)
        .filter(item => item && Number.isFinite(item.timestamp) && item.timestamp > Date.now())
        .sort((a, b) => a.timestamp - b.timestamp)
        .filter(item => {
          const key = `${item.stopId}:${item.modeLabel}:${item.line}:${item.timestamp}`;
          if (seenDepartures.has(key)) return false;
          seenDepartures.add(key);
          return true;
        });
      const selectedDepartures = [
        ...selectByStop(upcomingDepartures.filter(item => item.modeLabel === "BUS"), 6),
        ...selectByStop(upcomingDepartures.filter(item => item.modeLabel === "METRO"), 6)
      ];
      departures = [
        ...selectedDepartures,
        ...upcomingDepartures
          .filter(item => !selectedDepartures.includes(item))
          .slice(0, 12 - selectedDepartures.length)
      ].sort((a, b) => a.timestamp - b.timestamp);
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
    isReverseJourney = !isReverseJourney;
    updateJourneyLabels();
    loadDepartures(true);
  });
  refreshButton.addEventListener("click", () => loadDepartures());
  loadDepartures();
  window.setInterval(updateCountdowns, 1000);
  window.setInterval(loadDepartures, 30000);
})();
