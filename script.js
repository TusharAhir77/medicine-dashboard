// =====================================================
//  SETTINGS
// =====================================================
const DEMO_MODE    = false;   // true = fake data (no device needed), false = real Blynk data
const BLYNK_TOKEN  = "hiL_W8GAHhmAr-5htPbnuiSw7zX9PmWq";   // regenerate the old one in the Blynk console
const BLYNK_SERVER = "https://blynk.cloud";
const REFRESH_MS   = 3000;    // update every 3 seconds

// =====================================================
//  HELPERS
// =====================================================
const el = (id) => document.getElementById(id);

// What the dashboard is currently using
let currentSchedule = ["08:00", "14:00", "21:00"];
let currentTablets  = 1;

// Show the current "tablets per dose" on its card
function updateTabletViews() {
  el("tabletsCard").textContent = currentTablets;
}

function setOnline(isOnline, label) {
  el("statusDot").className = "dot " + (isOnline ? "online" : "offline");
  el("statusText").textContent = label || (isOnline ? "Online" : "Offline");
}

// Blynk may return keys as "v0" or "V0", so check both
function pick(data, pin) {
  const value = data[pin.toLowerCase()] ?? data[pin.toUpperCase()];
  return value === undefined || value === null || value === "" ? "--" : value;
}

// Put the values on the cards
function showValues(data) {
  el("doseStatus").textContent  = pick(data, "v0");
  el("nextDose").textContent    = pick(data, "v2");
  el("takenToday").textContent  = pick(data, "v3");
  el("missedToday").textContent = pick(data, "v4");
}

// =====================================================
//  DEMO MODE (fake data that changes over time)
// =====================================================
const demoEvents = [
  { status: "Device online" },
  { status: "Dose due" },
  { status: "Dose TAKEN on time", taken: 1 },
  { status: "Device online" },
  { status: "Dose due" },
  { status: "Dose MISSED - not taken", missed: 1 },
  { status: "Device online" }
];
let demoStep = 0, demoTaken = 0, demoMissed = 0;

function demoValues() {
  const ev = demoEvents[demoStep];
  demoTaken  += ev.taken  || 0;
  demoMissed += ev.missed || 0;

  const done = demoTaken + demoMissed;
  const next = done < currentSchedule.length
    ? currentSchedule[done]
    : "Tomorrow " + currentSchedule[0];

  let status = ev.status;
  if (status === "Dose due") {
    status = currentTablets > 1
      ? "Dose due - take " + currentTablets + " tablets"
      : "Dose due - take your medicine";
  }

  const result = { v0: status, v2: next, v3: demoTaken, v4: demoMissed };

  demoStep++;
  if (demoStep >= demoEvents.length) {   // start the demo day again
    demoStep = 0; demoTaken = 0; demoMissed = 0;
  }
  return result;
}

// Demo mode remembers the settings in the browser
function saveDemoSettings(times, tablets) {
  try {
    localStorage.setItem("demoSchedule", times.join(","));
    localStorage.setItem("demoTablets", String(tablets));
  } catch (e) {}
}
function readDemoSchedule() {
  try {
    const text = localStorage.getItem("demoSchedule");
    return text ? text.split(",") : null;
  } catch (e) { return null; }
}
function readDemoTablets() {
  try {
    return parseInt(localStorage.getItem("demoTablets"), 10) || 1;
  } catch (e) { return 1; }
}

// =====================================================
//  REAL DATA FROM BLYNK
// =====================================================
async function readValues() {
  const url = `${BLYNK_SERVER}/external/api/get?token=${BLYNK_TOKEN}&v0&v1&v2&v3&v4`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Blynk returned HTTP " + res.status);
  return res.json();
}

async function readOnline() {
  const url = `${BLYNK_SERVER}/external/api/isHardwareConnected?token=${BLYNK_TOKEN}`;
  const res = await fetch(url);
  const text = (await res.text()).trim();
  return text === "true";
}

// Read ONE datastream and return its value as text
async function getPin(pin) {
  const res = await fetch(`${BLYNK_SERVER}/external/api/get?token=${BLYNK_TOKEN}&${pin}`);
  if (!res.ok) throw new Error("HTTP " + res.status);
  const text = (await res.text()).trim();
  try {                                    // Blynk may send JSON or plain text
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return String(parsed[0] ?? "");
    if (parsed && typeof parsed === "object") {
      return String(parsed[pin] ?? parsed[pin.toUpperCase()] ?? "");
    }
    return String(parsed);
  } catch (e) {
    return text;
  }
}

// =====================================================
//  REFRESH THE CARDS
// =====================================================
async function refresh() {
  if (DEMO_MODE) {
    setOnline(true, "Demo mode");
    showValues(demoValues());
    return;
  }

  try {
    const [data, online] = await Promise.all([readValues(), readOnline()]);
    setOnline(online);
    showValues(data);
  } catch (err) {
    console.error("Dashboard error:", err);
    setOnline(false);
    el("doseStatus").textContent = "Cannot reach Blynk";
  }
}

// =====================================================
//  SCHEDULE FORM: doses per day, times, tablets per dose
// =====================================================
const DEFAULT_TIMES = {
  1: ["08:00"],
  2: ["08:00", "20:00"],
  3: ["08:00", "14:00", "21:00"],
  4: ["08:00", "12:00", "16:00", "20:00"],
  5: ["07:00", "11:00", "15:00", "19:00", "22:00"],
  6: ["06:00", "10:00", "14:00", "18:00", "21:00", "23:00"]
};

// Draw one time box per dose
function renderTimeInputs(count, values) {
  const box = el("timeInputs");
  box.innerHTML = "";
  for (let i = 0; i < count; i++) {
    const field = document.createElement("label");
    field.className = "time-field";

    const title = document.createElement("span");
    title.textContent = "Dose " + (i + 1);

    const input = document.createElement("input");
    input.type = "time";
    input.required = true;
    input.value = (values && values[i]) || DEFAULT_TIMES[count][i];

    field.append(title, input);
    box.appendChild(field);
  }
}

function readTimeInputs() {
  return [...document.querySelectorAll("#timeInputs input")].map((i) => i.value);
}

// Redraw the "Today's schedule" list
function renderScheduleList(times) {
  const list = el("scheduleList");
  list.innerHTML = "";
  times.forEach((time, i) => {
    const li = document.createElement("li");
    const a = document.createElement("span");
    const b = document.createElement("span");
    const c = document.createElement("span");
    a.textContent = "Dose " + (i + 1);
    b.textContent = time + "  ·  " + currentTablets + (currentTablets === 1 ? " tablet" : " tablets");
    c.className = "badge pending";
    c.textContent = "Pending";
    li.append(a, b, c);
    list.appendChild(li);
  });
}

function showMsg(text, type) {
  const m = el("saveMsg");
  m.textContent = text;
  m.className = "msg " + type;
}

// Turn "8:0" style text into "08:00" and drop bad entries
function cleanTimes(list) {
  return list
    .map((t) => String(t).trim())
    .filter((t) => /^\d{1,2}:\d{1,2}$/.test(t))
    .map((t) => {
      const [h, m] = t.split(":");
      return h.padStart(2, "0") + ":" + m.padStart(2, "0");
    });
}

// Save the schedule (V5) and tablets per dose (V6) to Blynk
async function saveSchedule() {
  const times = readTimeInputs();
  const tablets = parseInt(el("tabletCount").value, 10) === 2 ? 2 : 1;

  if (times.some((t) => !t)) {
    showMsg("Please fill in every dose time.", "error");
    return;
  }
  if (new Set(times).size !== times.length) {
    showMsg("Two doses have the same time. Please change one.", "error");
    return;
  }

  times.sort();
  const value = times.join(",");
  const btn = el("saveBtn");
  btn.disabled = true;

  try {
    if (DEMO_MODE) {
      saveDemoSettings(times, tablets);
    } else {
      const url = `${BLYNK_SERVER}/external/api/update?token=${BLYNK_TOKEN}` +
                  `&v5=${encodeURIComponent(value)}&v6=${tablets}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("Blynk said: " + (await res.text()));
    }

    currentSchedule = times;
    currentTablets  = tablets;
    el("doseCount").value = times.length;
    el("tabletCount").value = tablets;
    renderTimeInputs(times.length, times);
    renderScheduleList(times);
    updateTabletViews();

    const tabletText = tablets + (tablets === 1 ? " tablet" : " tablets") + " per dose";
    showMsg(
      DEMO_MODE
        ? "Saved: " + value + " | " + tabletText + " (demo mode: not sent to a device)"
        : "Saved: " + value + " | " + tabletText + ". The device updates within a few seconds.",
      "ok"
    );
  } catch (err) {
    console.error("Save error:", err);
    showMsg("Could not save. " + err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

// Load the schedule and tablets per dose when the page opens
async function loadSchedule() {
  let times = [];
  let tablets = 1;

  if (DEMO_MODE) {
    times = cleanTimes(readDemoSchedule() || []).slice(0, 6);
    tablets = readDemoTablets();
  } else {
    try {
      times = cleanTimes((await getPin("v5")).split(",")).slice(0, 6);
    } catch (err) {
      console.error("Load schedule error:", err);
    }
    try {
      tablets = parseInt(await getPin("v6"), 10);
    } catch (err) {
      console.error("Load tablets error:", err);
    }
  }

  if (times.length === 0) times = DEFAULT_TIMES[3];     // fallback
  if (!(tablets >= 1 && tablets <= 2)) tablets = 1;     // fallback

  currentSchedule = times;
  currentTablets  = tablets;
  el("doseCount").value = times.length;
  el("tabletCount").value = tablets;
  renderTimeInputs(times.length, times);
  renderScheduleList(times);
  updateTabletViews();
}

// When the user changes the number of doses, redraw the boxes
el("doseCount").addEventListener("change", () => {
  const count = parseInt(el("doseCount").value, 10);
  renderTimeInputs(count, readTimeInputs());
});

el("saveBtn").addEventListener("click", saveSchedule);

// =====================================================
//  START
// =====================================================
loadSchedule();
refresh();                          // run once now
setInterval(refresh, REFRESH_MS);   // then repeat