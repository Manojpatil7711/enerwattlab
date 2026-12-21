(() => {
  const form = document.getElementById("storage-form");
  if (!form) return;
  const $ = (id) => document.getElementById(id);
  const apiStatus = $("api-status");
  const result = $("result");
  const fallback = $("fallback");
  const fmt = (value, digits = 1) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: digits }).format(Number(value) || 0);
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[character]));
  }
  const months = ["Januar","Februar","März","April","Mai","Juni","Juli","August","September","Oktober","November","Dezember"];

  function valueToKwh(model) {
    if (!model) return 0;
    const raw = Array.isArray(model.value) ? model.value.reduce((sum, value) => sum + Number(value || 0), 0) : Number(model.value || 0);
    const unit = String(model.unit || model.units || "").toLowerCase();
    if (unit.includes("mwh")) return raw * 1000;
    if (unit.includes("kwh")) return raw;
    if (unit.includes("wh")) return raw / 1000;
    return raw;
  }
  function valuesToKwh(model) {
    if (!model || !Array.isArray(model.value)) return [];
    const unit = String(model.unit || model.units || "").toLowerCase();
    const factor = unit.includes("mwh") ? 1000 : unit.includes("kwh") ? 1 : unit.includes("wh") ? 0.001 : 1;
    return model.value.map(value => Number(value || 0) * factor);
  }
  function showStatus(message, kind = "info") {
    apiStatus.hidden = false;
    apiStatus.textContent = message;
    apiStatus.dataset.kind = kind;
  }
  function getInputs() {
    return {
      pv: Number($("pv").value), usage: Number($("usage").value),
      lat: Number($("lat").value), lon: Number($("lon").value),
      orientation: Number($("orientation").value), tilt: Number($("tilt").value),
      battery: Number($("battery").value), cutoff: Number($("cutoff").value),
      direct: Number($("direct").value), price: Number($("price").value),
      cost: Number($("cost").value), date: $("sample-date").value
    };
  }
  function validate(v) {
    return Number.isFinite(v.pv) && v.pv >= 0.1 && v.pv <= 2 &&
      Number.isFinite(v.usage) && v.usage >= 100 && v.usage <= 30000 &&
      Number.isFinite(v.lat) && v.lat >= 47 && v.lat <= 55.5 &&
      Number.isFinite(v.lon) && v.lon >= 5.5 && v.lon <= 15.5 &&
      Number.isFinite(v.orientation) && v.orientation >= 0 && v.orientation <= 360 &&
      Number.isFinite(v.tilt) && v.tilt >= 0 && v.tilt <= 180 &&
      Number.isFinite(v.battery) && v.battery >= 0.1 && v.battery <= 10 &&
      Number.isFinite(v.cutoff) && v.cutoff >= 0 && v.cutoff <= 90 &&
      Number.isFinite(v.direct) && v.direct >= 5 && v.direct <= 90 &&
      Number.isFinite(v.price) && v.price >= 0.05 && v.price <= 2 &&
      Number.isFinite(v.cost) && v.cost >= 0 && v.cost <= 30000 &&
      /^20(?:1[4-9]|2[0-5])-\d{2}-\d{2}$/.test(v.date) && !Number.isNaN(Date.parse(v.date + "T00:00:00Z"));
  }
  async function requestPVGIS(mode, v) {
    const query = new URLSearchParams({
      mode, lat: String(v.lat), lon: String(v.lon), orientation: String(v.orientation),
      tilt: String(v.tilt), pv: String(v.pv), battery: String(v.battery),
      cutoff: String(v.cutoff), usage: String(v.usage), date: v.date
    });
    const response = await fetch("/api/pvgis?" + query.toString(), { headers: { "Accept": "application/json" } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.details || data.error || "PVGIS-Anfrage fehlgeschlagen.");
    return data;
  }
  function renderSummary(data, v) {
    const root = data.outputs || data;
    const battery = root.battery || data.battery;
    const pv = root.photovoltaic_performance || data.photovoltaic_performance;
    if (!battery || !battery.annual || !pv || !pv.energy) throw new Error("PVGIS hat keine vollständige Jahresbilanz zurückgegeben.");
    const annual = battery.annual;
    const years = 12;
    const pvYear = valueToKwh(pv.energy) / years;
    const keptYear = valueToKwh(annual.energy_used) / years;
    const surplusYear = valueToKwh(annual.energy_surplus) / years;
    const deficitYear = valueToKwh(annual.energy_deficit) / years;
    const directBaseline = Math.min(pvYear * v.direct / 100, v.usage);
    const extraSelfUse = Math.min(Math.max(0, keptYear - directBaseline), Math.max(0, v.usage - directBaseline));
    const annualSavings = extraSelfUse * v.price;
    const payback = annualSavings > 0 && v.cost > 0 ? v.cost / annualSavings : null;
    const fullDays = Number(annual.days_full_percentage || 0);
    const emptyDays = Number(annual.days_empty_percentage || 0);
    $("kpis").innerHTML =
      '<div class="pvgis-kpi"><span>PV-Ertrag im Jahresmittel</span><strong>' + fmt(pvYear) + ' kWh</strong><small>Durchschnitt 2014–2025</small></div>' +
      '<div class="pvgis-kpi"><span>PV-Energie genutzt</span><strong>' + fmt(keptYear) + ' kWh</strong><small>Direkt genutzt oder gespeichert</small></div>' +
      '<div class="pvgis-kpi"><span>PV-Überschuss</span><strong>' + fmt(surplusYear) + ' kWh</strong><small>Jahresmittel nach Batteriebilanz</small></div>' +
      '<div class="pvgis-kpi"><span>Nutzbare Batteriekapazität</span><strong>' + fmt(usableCapacity) + ' kWh</strong><small>Nach eingestellter Entladegrenze</small></div>' +
      '<div class="pvgis-kpi"><span>Speicher-Orientierungswert</span><strong>' + fmt(recommendedBattery) + ' kWh</strong><small>HTW-Faustformel, keine Dimensionierung</small></div>' +
      '<div class="pvgis-kpi"><span>Ungedeckter Bedarf</span><strong>' + fmt(deficitYear) + ' kWh</strong><small>PV-/Batteriebedarf, der nicht gedeckt wurde</small></div>' +
      '<div class="pvgis-kpi"><span>Zusätzlicher Eigenverbrauch</span><strong>' + fmt(extraSelfUse) + ' kWh</strong><small>Gegenüber Ihrer Annahme ohne Speicher</small></div>' +
      '<div class="pvgis-kpi"><span>Geschätzte Ersparnis / Jahr</span><strong>' + fmt(annualSavings) + ' €</strong><small>Bei Ihrem eingegebenen Strompreis</small></div>' +
      '<div class="pvgis-kpi"><span>Einfache Amortisation</span><strong>' + (payback === null ? "—" : fmt(payback) + " Jahre") + '</strong><small>Speicherkosten ÷ geschätzte Jahresersparnis</small></div>' +
      '<div class="pvgis-kpi"><span>Akku an Produktionstagen voll</span><strong>' + fmt(fullDays) + ' %</strong><small>PVGIS-Batteriestatistik</small></div>' +
      '<div class="pvgis-kpi"><span>Akku an Produktionstagen leer</span><strong>' + fmt(emptyDays) + ' %</strong><small>PVGIS-Batteriestatistik</small></div>';
    const monthly = battery.monthly || {};
    const monthNumbers = monthly.month || [];
    const produced = valuesToKwh(monthly.energy_produced_per_day);
    const used = valuesToKwh(monthly.energy_used_per_day);
    const surplus = valuesToKwh(monthly.energy_surplus_per_day);
    const empty = monthly.days_empty_percentage || [];
    const body = $("monthly-body");
    body.textContent = "";
    monthNumbers.forEach((month, index) => {
      const tr = document.createElement("tr");
      const cells = [
        months[Number(month) - 1] || String(month),
        fmt(produced[index] || 0) + " kWh",
        fmt(used[index] || 0) + " kWh",
        fmt(surplus[index] || 0) + " kWh",
        fmt(empty[index] || 0) + " %"
      ];
      cells.forEach((value, cellIndex) => {
        const td = document.createElement("td");
        td.textContent = value;
        if (cellIndex === 0) td.style.fontWeight = "700";
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    result.hidden = false;
  }
  function renderHourly(data, v) {
    const root = data.outputs || data;
    const soc = root.state_of_charge_wh || data.state_of_charge_wh || [];
    const produced = root.power || data.power || [];
    const timestamps = root.timestamps || data.timestamps || [];
    if (!Array.isArray(soc) || !soc.length) throw new Error("PVGIS hat keine stündlichen Batteriewerte zurückgegeben.");
    const capacityWh = v.battery * 1000 * (1 - v.cutoff / 100);
    const points = soc.map((value, index) => {
      const x = 42 + (index / Math.max(1, soc.length - 1)) * 538;
      const percent = Math.max(0, Math.min(100, Number(value || 0) / capacityWh * 100));
      const y = 150 - percent * 1.25;
      return x.toFixed(1) + "," + y.toFixed(1);
    }).join(" ");
    $("soc-line").setAttribute("points", points);
    $("hourly-caption").textContent = "Historischer Referenztag " + v.date + " (Berliner Ortszeit) · Ladezustand relativ zur nutzbaren Kapazität nach Entladegrenze.";
    $("hourly-source").textContent = "PVGIS · " + soc.length + " Stunden";
    const body = $("hourly-body");
    body.textContent = "";
    soc.forEach((value, index) => {
      const stamp = String(timestamps[index] || "");
      const utcStamp = stamp.length >= 19 ? stamp.slice(0, 19).replace(" ", "T") + "Z" : "";
      const parsedStamp = utcStamp ? new Date(utcStamp) : null;
      const time = parsedStamp && !Number.isNaN(parsedStamp.getTime())
        ? new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(parsedStamp)
        : (stamp.length >= 16 ? stamp.slice(11, 16) : stamp);
      const tr = document.createElement("tr");
      const values = [
        time || String(index).padStart(2, "0") + ":00",
        fmt(produced[index] || 0, 0) + " W",
        fmt(Number(value || 0) / capacityWh * 100) + " %"
      ];
      values.forEach(valueText => {
        const td = document.createElement("td");
        td.textContent = valueText;
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
  }
  function renderFallback(v, message) {
    const yieldRate = 900;
    const generation = v.pv * yieldRate;
    const direct = Math.min(generation * v.direct / 100, v.usage);
    const surplus = Math.max(0, generation - direct);
    const nightLoad = v.usage / 365 * 0.6;
    const extraPerDay = Math.min(surplus / 365 * 0.9, v.battery * 0.9, nightLoad);
    const extraYear = Math.min(extraPerDay * 250, surplus * 0.9, Math.max(0, v.usage - direct));
    const savings = extraYear * v.price;
    fallback.hidden = false;
    fallback.innerHTML = '<strong>Vereinfachte Ersatzrechnung – keine PVGIS-Simulation</strong><p>' + escapeHtml(message) + '</p><p>Bei einem pauschalen Ersatzwert von 900 kWh/kWp/Jahr ergibt sich ein PV-Ertrag von etwa ' + fmt(generation) + ' kWh/Jahr. Der zusätzliche Speicherbeitrag wird grob auf ' + fmt(extraYear) + ' kWh/Jahr bzw. ' + fmt(savings) + ' €/Jahr geschätzt.</p><p>Die Ersatzrechnung enthält keine Standort-, Monats- oder Stunden-Simulation. Bitte versuchen Sie die PVGIS-Abfrage später erneut.</p>';
  }
  const submitButton = form.querySelector('button[type="submit"]');
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const v = getInputs();
    if (!validate(v)) {
      showStatus("Bitte prüfen Sie alle Eingaben. Der Standort muss innerhalb Deutschlands liegen; PV-Leistung: 0,1–2 kWp.", "error");
      return;
    }
    submitButton.disabled = true;
    result.hidden = true;
    fallback.hidden = true;
    showStatus("PVGIS-Daten werden abgefragt. Die erste Berechnung kann einige Sekunden dauern …");
    const [summaryResult, hourlyResult] = await Promise.allSettled([
      requestPVGIS("summary", v),
      requestPVGIS("hourly", v)
    ]);
    if (summaryResult.status !== "fulfilled") {
      renderFallback(v, summaryResult.reason?.message || "Der PVGIS-Dienst ist vorübergehend nicht erreichbar.");
      showStatus("PVGIS nicht erreichbar. Die vereinfachte Ersatzrechnung wurde angezeigt.", "error");
      submitButton.disabled = false;
      return;
    }
    try {
      renderSummary(summaryResult.value, v);
      showStatus("PVGIS-Simulation erfolgreich · historische Referenzdaten 2014–2025 · Zwölfjahres-Durchschnitt.", "success");
    } catch (error) {
      renderFallback(v, error.message || "Die PVGIS-Antwort konnte nicht ausgewertet werden.");
      showStatus("PVGIS-Antwort unvollständig. Die vereinfachte Ersatzrechnung wurde angezeigt.", "error");
      submitButton.disabled = false;
      return;
    }
    if (hourlyResult.status === "fulfilled") {
      try {
        renderHourly(hourlyResult.value, v);
      } catch (error) {
        $("hourly-caption").textContent = error.message || "Stündliche Daten nicht verfügbar.";
      }
    } else {
      $("hourly-caption").textContent = "Stündliche Daten sind derzeit nicht verfügbar. Die Jahres- und Monatsbilanz bleibt sichtbar.";
    }
    submitButton.disabled = false;
  });
})();
