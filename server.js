"use strict";

const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");

const apiKey = process.env.DIGITRANSIT_API_KEY;
const port = Number(process.env.PORT) || 8765;
const projectDirectory = __dirname;
const digitransitEndpoint = "https://api.digitransit.fi/routing/v2/hsl/gtfs/v1";
const allowedFiles = new Set([
  "index.html",
  "styles.css",
  "app.js",
  "config.js"
]);
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8"
};
const requestCounts = new Map();
const maxBodyBytes = 16 * 1024;
const maxRequestsPerMinute = 30;

const query = `query NextBusDepartures($origin: PlanLabeledLocationInput!, $destination: PlanLabeledLocationInput!, $dateTime: PlanDateTimeInput!, $first: Int!) {
  planConnection(
    origin: $origin
    destination: $destination
    dateTime: $dateTime
    first: $first
    modes: { transitOnly: true, transit: { transit: [{ mode: BUS }] } }
  ) {
    edges {
      node {
        legs {
          mode
          start { scheduledTime }
          headsign
          route { shortName longName }
          to { name }
        }
      }
    }
  }
}`;

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(value));
}

function isValidPlace(place) {
  return place &&
    typeof place.name === "string" &&
    place.name.length > 0 &&
    place.name.length <= 120 &&
    Number.isFinite(place.lat) &&
    Number.isFinite(place.lon) &&
    place.lat >= -90 && place.lat <= 90 &&
    place.lon >= -180 && place.lon <= 180;
}

async function readJson(request) {
  let body = "";
  let byteLength = 0;

  for await (const chunk of request) {
    byteLength += chunk.length;
    if (byteLength > maxBodyBytes) {
      const error = new Error("Request body is too large.");
      error.status = 413;
      throw error;
    }
    body += chunk;
  }

  try {
    return JSON.parse(body);
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.status = 400;
    throw error;
  }
}

function isRateLimited(request) {
  const now = Date.now();
  const address = request.socket.remoteAddress || "unknown";
  const entry = requestCounts.get(address);

  if (!entry || now - entry.startedAt >= 60_000) {
    requestCounts.set(address, { startedAt: now, count: 1 });
    return false;
  }
  if (entry.count >= maxRequestsPerMinute) return true;

  entry.count++;
  return false;
}

async function handleDepartures(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    sendJson(response, 405, { errors: [{ message: "Use POST for departure requests." }] });
    return;
  }
  if (isRateLimited(request)) {
    sendJson(response, 429, { errors: [{ message: "Too many requests. Please try again shortly." }] });
    return;
  }

  const input = await readJson(request);
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      !isValidPlace(input.from) || !isValidPlace(input.to)) {
    sendJson(response, 400, { errors: [{ message: "Provide valid origin and destination names and coordinates." }] });
    return;
  }

  const upstream = await fetch(digitransitEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "digitransit-subscription-key": apiKey
    },
    body: JSON.stringify({
      query,
      variables: {
        origin: {
          label: input.from.name,
          location: { coordinate: { latitude: input.from.lat, longitude: input.from.lon } }
        },
        destination: {
          label: input.to.name,
          location: { coordinate: { latitude: input.to.lat, longitude: input.to.lon } }
        },
        dateTime: { earliestDeparture: new Date().toISOString() },
        first: 10
      }
    }),
    signal: AbortSignal.timeout(15_000)
  });

  if (!upstream.ok) {
    sendJson(response, 502, { errors: [{ message: `Digitransit returned HTTP ${upstream.status}.` }] });
    return;
  }

  const result = await upstream.json();
  if (result.errors?.length) {
    sendJson(response, 502, { errors: result.errors.map(error => ({ message: error.message })) });
    return;
  }
  sendJson(response, 200, result);
}

async function handleStaticFile(urlPath, request, response) {
  let fileName;
  try {
    fileName = decodeURIComponent(urlPath === "/" ? "/index.html" : urlPath).slice(1);
  } catch {
    sendJson(response, 400, { error: "Invalid URL path." });
    return;
  }
  if (!allowedFiles.has(fileName)) {
    sendJson(response, 404, { error: "Not found." });
    return;
  }

  const filePath = path.join(projectDirectory, fileName);
  try {
    const content = await fs.readFile(filePath);
    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath)],
      "Cache-Control": fileName === "config.js" ? "no-store" : "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    });
    response.end(request.method === "HEAD" ? undefined : content);
  } catch (error) {
    if (error.code === "ENOENT") {
      sendJson(response, 404, { error: "Not found. Copy config.example.js to config.js and configure your locations." });
      return;
    }
    throw error;
  }
}

async function handleRequest(request, response) {
  const url = new URL(request.url, "http://localhost");
  if (url.pathname === "/api/departures") {
    await handleDepartures(request, response);
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    sendJson(response, 405, { error: "Method not allowed." });
    return;
  }
  await handleStaticFile(url.pathname, request, response);
}

if (!apiKey) {
  console.error("Missing DIGITRANSIT_API_KEY. Copy .env.example to .env and set your key.");
  process.exit(1);
}

const server = http.createServer((request, response) => {
  handleRequest(request, response).catch(error => {
    if (response.headersSent) {
      response.destroy(error);
      return;
    }
    sendJson(response, error.status || 502, {
      errors: [{ message: error.status ? error.message : "The departure service could not complete the request." }]
    });
  });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`HSL Next Bus is running on http://localhost:${port}`);
});
