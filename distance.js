// One-way road-distance prototype. No map requests on page load.
// Central browser test configuration. Only an origin-restricted public browser key belongs here.
// Do not put a private or unrestricted key in a public repository.
(() => {
  "use strict";
  const SITE_TEST_KEY = ""; // Administrator configures once after the test key is restricted.
  const keyName = "turnoutDemoDistanceKey";
  const form = document.getElementById("distanceSetupForm");
  const input = document.getElementById("distanceApiKey");
  const status = document.getElementById("distanceSetupStatus");
  const clear = document.getElementById("clearDistanceKey");

  function getKey() {
    if(validKey(SITE_TEST_KEY))return SITE_TEST_KEY;
    try { return sessionStorage.getItem(keyName) || ""; }
    catch { return ""; }
  }
  function validKey(value) { return /^[A-Za-z0-9_-]{12,128}$/.test(value); }
  function refresh() {
    form.hidden=validKey(SITE_TEST_KEY);
    if(validKey(SITE_TEST_KEY)){status.textContent="Centrally configured map test service.";return;}
    status.textContent = getKey()
      ? "Test key configured for this browser session."
      : "No test key configured.";
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    const value = input.value.trim();
    if (!validKey(value)) {
      status.textContent = "Enter a valid restricted Geoapify test key.";
      return;
    }
    try {
      sessionStorage.setItem(keyName, value);
      input.value = "";
      refresh();
      window.dispatchEvent(new Event("distanceSettingsUpdated"));
    } catch { status.textContent = "Unable to save the test key in this browser."; }
  });
  clear.addEventListener("click", () => {
    try {
      sessionStorage.removeItem(keyName);
      input.value = "";
      refresh();
      window.dispatchEvent(new Event("distanceSettingsUpdated"));
    } catch { status.textContent = "Unable to remove the test key."; }
  });
  refresh();

  async function getJson(path, parameters, key) {
    const url = new URL("https://api.geoapify.com/v1/" + path);
    Object.entries({...parameters, apiKey: key}).forEach(([k,v]) => url.searchParams.set(k, v));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      let response;
      try {
        response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
      } catch {
        throw Error("Map service unavailable. Enter the distance manually.");
      }
      if (!response.ok) {
        if ([401,403].includes(response.status)) throw Error("Check the centrally configured map test key.");
        if (response.status === 429) throw Error("Map request limit reached. Enter the distance manually.");
        throw Error("Map service unavailable. Enter the distance manually.");
      }
      try { return await response.json(); }
      catch { throw Error("Map service returned an unreadable result. Enter the distance manually."); }
    } finally { clearTimeout(timer); }
  }

  // A lower-precision result can be useful for a rounded estimate, but
  // never represents a verified incident point. Preserve that distinction.
  async function locate(address, key, label) {
    const text = /\b(?:VIC|Victoria)\b/i.test(address) ? address : address + ", Victoria";
    const data = await getJson("geocode/search", {
      text, filter: "countrycode:au", limit: "1", format: "json", lang: "en"
    }, key);
    const p = data?.results?.[0];
    const confidence = p?.rank?.confidence;
    const streetReliable = Number(p?.rank?.confidence_street_level) >= 0.90 &&
      Number(p?.rank?.confidence_city_level) >= 0.90;
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon) ||
        p.lat < -90 || p.lat > 90 || p.lon < -180 || p.lon > 180 ||
        String(p.country_code || "").toLowerCase() !== "au" ||
        !(/^(VIC|Victoria)$/i.test(String(p.state_code || "")) ||
          /^Victoria$/i.test(String(p.state || ""))) ||
        !["building","amenity","street"].includes(p.result_type) ||
        !(typeof confidence === "number" && confidence >= 0.75 || streetReliable) ||
        !String(p.formatted || "").trim()) {
      throw Error(label + " address could not be matched reliably. Include the suburb and postcode, or enter km manually.");
    }
    const numbered = /^\s*\d/.test(address);
    const requestedNumber = address.match(/^\s*(\d+[A-Za-z]?)(?=\s)/)?.[1];
    const corner = /\b(?:CNR|CORNER|INTERSECTION|JUNCTION)\b/i.test(address) || /\s&\s/.test(address);
    let warning = "";
    if (p.result_type === "street") warning = "Street only; exact point not matched.";
    else if (corner) warning = "Intersection not verified.";
    else if (numbered && (!requestedNumber ||
      String(p.housenumber || "").toLowerCase() !== requestedNumber.toLowerCase())) {
      warning = "Street number not verified.";
    } else if (typeof confidence !== "number" || confidence < 0.75) {
      warning = "Partial address match.";
    }
    return { lat:p.lat, lon:p.lon, formatted:String(p.formatted), warning };
  }

  async function roadKm(station, eventAddress) {
    const key = getKey();
    if (!validKey(key)) throw Error("Set up the map test key centrally first.");
    const origin = String(station || "").trim(), destination = String(eventAddress || "").trim();
    if (!origin || !destination) throw Error("Enter the station and event addresses first.");
    const [a,b] = await Promise.all([locate(origin, key, "Station"), locate(destination, key, "Event")]);
    const data = await getJson("routing", {
      waypoints: a.lat + "," + a.lon + "|" + b.lat + "," + b.lon,
      mode: "drive", units: "metric", format: "geojson"
    }, key);
    const metres = data?.features?.[0]?.properties?.distance;
    if (!Number.isFinite(metres) || metres < 0) {
      throw Error("No usable road route found. Enter the distance manually.");
    }
    return {
      km:Math.round(metres / 1000), metres,
      origin:a.formatted, destination:b.formatted,
      originPoint:{lat:a.lat,lon:a.lon,warning:a.warning},
      destinationPoint:{lat:b.lat,lon:b.lon,warning:b.warning},
      approximate:Boolean(a.warning || b.warning)
    };
  }

  window.TurnoutDistance = Object.freeze({ isConfigured: () => validKey(getKey()), roadKm });
})();
