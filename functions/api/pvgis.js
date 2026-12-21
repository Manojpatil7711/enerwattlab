const PVGIS_API = "https://photovoltaic-geographic-information-system.ec.europa.eu/api/v6";

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      ...headers
    }
  });
}

function numberParam(params, name, fallback, min, max) {
  const raw = params.get(name);
  const value = raw === null || raw.trim() === "" ? fallback : Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error("Invalid " + name + ". Expected a value from " + min + " to " + max + ".");
  }
  return value;
}

export async function onRequestGet(context) {
  const { request } = context;
  const requestUrl = new URL(request.url);
  const query = requestUrl.searchParams;
  const mode = query.get("mode") || "summary";
  if (mode !== "summary" && mode !== "hourly") {
    return json({ error: "Unsupported PVGIS mode." }, 400);
  }

  let latitude, longitude, tilt, orientation, pvPower, batteryKwh, cutoff, annualUsage;
  try {
    latitude = numberParam(query, "lat", 52.52, 47, 55.5);
    longitude = numberParam(query, "lon", 13.405, 5.5, 15.5);
    tilt = numberParam(query, "tilt", 30, 0, 180);
    orientation = numberParam(query, "orientation", 180, 0, 360);
    pvPower = numberParam(query, "pv", 0.8, 0.1, 2);
    batteryKwh = numberParam(query, "battery", 1.2, 0.1, 10);
    cutoff = numberParam(query, "cutoff", 10, 0, 90);
    annualUsage = numberParam(query, "usage", 2500, 100, 30000);
  } catch (error) {
    return json({ error: error.message }, 400);
  }

  const params = new URLSearchParams();
  params.set("latitude", String(latitude));
  params.set("longitude", String(longitude));
  params.set("surface_tilt", String(tilt));
  params.set("surface_orientation", String(orientation));
  params.set("peak-power", String(pvPower));
  params.set("battery_size", String(Math.round(batteryKwh * 1000)));
  params.set("battery_cutoff", String(cutoff));
  params.set("consumption", String(Math.round(annualUsage * 1000 / 365.25)));
  params.set("consumption_alignment", "timezone");
  params.set("timezone", "UTC");
  params.set("frequency", "Hourly");

  if (mode === "summary") {
    params.set("start_time", "2014-01-01T00:00:00");
    params.set("end_time", "2025-12-31T23:59:59");
  } else {
    const date = query.get("date") || "2025-06-21";
    const parsedDate = new Date(date + "T00:00:00Z");
    if (!/^20(?:1[4-9]|2[0-5])-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      return json({ error: "Choose an hourly reference date between 2014 and 2025." }, 400);
    }
    const utcNoon = new Date(date + "T12:00:00Z");
    const berlinHour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hourCycle: "h23" }).format(utcNoon));
    const offsetHours = berlinHour - 12;
    const startUtc = new Date(Date.parse(date + "T00:00:00Z") - offsetHours * 3600000);
    const endUtc = new Date(Date.parse(date + "T23:59:59Z") - offsetHours * 3600000);
    params.set("start_time", startUtc.toISOString().slice(0, 19));
    params.set("end_time", endUtc.toISOString().slice(0, 19));
    params.set("verbose", "1");
  }

  const endpoint = mode === "summary" ? "energy/summary/battery" : "power/series/battery";
  const upstreamUrl = new URL(PVGIS_API + "/" + endpoint);
  upstreamUrl.search = params.toString();

  const cache = caches.default;
  const cacheKey = new Request(
    new URL("/__pvgis_cache/" + mode + "?" + params.toString(), requestUrl.origin),
    { method: "GET" }
  );
  try {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const response = new Response(cached.body, cached);
      response.headers.set("Cache-Control", "no-store");
      response.headers.set("X-PVGIS-Cache", "HIT");
      return response;
    }
  } catch (_) {
    // Cache is an optimization; the calculation can continue without it.
  }

  try {
    const upstream = await fetch(upstreamUrl.toString(), {
      headers: { "Accept": "application/json" }
    });
    const body = await upstream.text();
    if (!upstream.ok) {
      let details = body.slice(0, 600);
      let requestId = upstream.headers.get("X-Request-ID") || upstream.headers.get("x-request-id") || "";
      try {
        const parsed = JSON.parse(body);
        const detail = parsed.detail || parsed.error || details;
        details = typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 600);
        requestId = parsed.request_id || requestId;
      } catch (_) {}
      return json(
        { error: "The PVGIS service could not complete this calculation.", details, upstreamStatus: upstream.status, requestId },
        upstream.status === 429 ? 503 : 502,
        { "Retry-After": upstream.headers.get("Retry-After") || "900", ...(requestId ? { "X-PVGIS-Request-ID": requestId } : {}) }
      );
    }

    let data;
    try {
      data = JSON.parse(body);
    } catch (_) {
      return json({ error: "PVGIS returned an unexpected response format." }, 502);
    }

    const cacheResponse = json(data, 200, {
      "Cache-Control": "public, max-age=43200",
      "X-PVGIS-Source": "European Commission JRC PVGIS v6"
    });
    try {
      const cacheWrite = cache.put(cacheKey, cacheResponse.clone());
      if (typeof context.waitUntil === "function") context.waitUntil(cacheWrite);
      else await cacheWrite;
    } catch (_) {}
    return json(data, 200, {
      "Cache-Control": "no-store",
      "X-PVGIS-Cache": "MISS",
      "X-PVGIS-Source": "European Commission JRC PVGIS v6"
    });
  } catch (_) {
    return json(
      { error: "PVGIS is temporarily unreachable. The simplified fallback estimate is still available." },
      503,
      { "Retry-After": "900" }
    );
  }
}
