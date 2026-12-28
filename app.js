"use strict";
/* Tradio test site. All data lives in the Supabase project; this file only draws pages and calls its functions. */
const API = "https://ebzplisxjcomirbkwnpe.supabase.co/rest/v1/rpc/";
const PUB = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVienBsaXN4amNvbWlyYmt3bnBlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg0MTg3OTQsImV4cCI6MjExMzk5NDc5NH0.4u7ZA7aSN76TKR2OGVYMKwZ-DPJLi0oQ8sHg5AyuWS0"; // public key, safe to ship

const FUNCS = "https://ebzplisxjcomirbkwnpe.supabase.co/functions/v1/";
const TRADES = ["Plumbing", "Heating and cooling", "Electrical", "Appliances"];
const KINDS = [
  { id: "Quote check", note: "I have an estimate and want it looked over" },
  { id: "Problem call", note: "Something is wrong and I want to know what" }
];
const PRICE = 40, PAYOUT = 30, KEEP = PRICE - PAYOUT;
const BLOCKS = { morning: [[9, 0], [10, 30]], midday: [[12, 30]], evening: [[17, 30], [19, 0]] };
const BLOCK_LABEL = { morning: "Mornings", midday: "Lunchtime", evening: "Evenings" };
const BRANDS = [["green", "Green", "#0a7d50"], ["blue", "Blue", "#1a5fd6"], ["orange", "Orange", "#d9480f"]];
const KEY = "tradio-site-v1";

const blankB = () => ({ step: 1, trade: "", kind: "", what: "", pro: "", slot: "", last: "" });
const blankA = () => ({ name: "", email: "", phone: "", trade: "Plumbing", status: "Working", years: "", lic: "", area: "", bio: "", agree: false });
const blankSign = () => ({ name: "", email: "", zip: "", agree: false });
const freshU = () => ({ v: 1, token: null, brand: "green", viewPro: "", callId: "", filter: "", tab: "calls", b: blankB(), a: blankA(), sign: blankSign(), si: { email: "", role: "home" }, rate: {}, qd: {}, rf: {} });

let U = freshU();                       // this browser's own state. Never holds a password.
let D = { now: Date.now(), me: null, hasOwner: false, pros: [], bookings: [], owner: null }; // what the server says
let skew = 0, lastSig = "", loaded = false, pending = false, tick = 0, poll = 0;
let resetCode = "", resetDone = false;   // from a one-time reset link; never saved
let forgot = false, forgotSent = false, cancelAsk = "", contactSent = false;

/* ---------- helpers ---------- */
const $ = (id) => document.getElementById(id);
function el(tag, props, kids) {
  const n = document.createElement(tag);
  for (const k in (props || {})) {
    if (k === "text") n.textContent = props[k];
    else if (k === "on") for (const ev in props.on) n.addEventListener(ev, props.on[ev]);
    else n.setAttribute(k, props[k]);
  }
  for (const c of (kids || [])) if (c) n.append(c);
  return n;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(U)); } catch (e) { /* private mode: works for this visit only */ } }
function load() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
const proById = (id) => D.pros.find((p) => p.id === id);
const bookingById = (id) => D.bookings.find((r) => r.id === id);
const isHome = () => !!(D.me && D.me.role === "home");
const isPro = () => !!(D.me && D.me.role === "pro");
const first = (name) => String(name || "").trim().split(" ")[0];
const starText = (n) => "\u2605".repeat(n) + "\u2606".repeat(5 - n);
const pill = (text, hot) => el("span", { class: "pill" + (hot ? " hot" : ""), text });
const dur = (s) => Math.floor(s / 60) + " min " + (s % 60) + " sec";
const money = (n) => "$" + Number(n).toLocaleString();
function btn(text, fn, cls) { return el("button", { type: "button", class: cls || "btn", text, on: { click: fn } }); }
function ratingLine(p) {
  const rs = p.reviews || [];
  if (!rs.length) return "No reviews yet";
  const avg = rs.reduce((t, r) => t + r.rating, 0) / rs.length;
  return avg.toFixed(1) + " out of 5 (" + rs.length + (rs.length === 1 ? " review)" : " reviews)");
}
function slotsFor(pro) {
  const taken = new Set(pro.taken || []);
  const out = [];
  for (let d = 1; d <= 3; d++) {
    for (const k of ["morning", "midday", "evening"]) {
      if (!pro.blocks[k]) continue;
      for (const hm of BLOCKS[k]) {
        const t = new Date();
        t.setDate(t.getDate() + d);
        t.setHours(hm[0], hm[1], 0, 0);
        if (!taken.has(t.getTime())) out.push(t.toISOString());
      }
    }
  }
  return out;
}
function fmtSlot(iso) {
  const t = new Date(iso);
  return t.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) + ", " +
    t.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
function statusPill(r) {
  const label = { Unpaid: "Waiting for payment", Booked: "Booked", Awaiting: "Waiting for the homeowner's answer", Review: "Refund under review", Completed: "Completed", Refunded: "Refunded" }[r.status] || r.status;
  return pill(label, r.status === "Completed");
}
function input(id, labelText, obj, key, attrs, area) {
  const f = el(area ? "textarea" : "input", Object.assign({ id }, attrs || {}));
  f.value = obj[key] == null ? "" : obj[key];
  f.addEventListener("input", () => { obj[key] = f.value; save(); });
  const l = el("label", { for: id, text: labelText });
  l.append(f);
  return l;
}
function passField(id, labelText, auto) {
  const f = el("input", { id, type: "password", autocomplete: auto });
  const l = el("label", { for: id, text: labelText });
  l.append(f);
  return l;
}
function agreeBox(id, obj, text) {
  const c = el("input", { id, type: "checkbox" });
  c.checked = !!obj.agree;
  c.addEventListener("change", () => { obj.agree = c.checked; save(); });
  return el("label", { class: "check", for: id }, [c, el("span", {}, [document.createTextNode(text + " "), el("a", { href: "#terms", text: "Terms" }), document.createTextNode(" and "), el("a", { href: "#privacy", text: "privacy policy" }), document.createTextNode(".")])]);
}

/* ---------- talking to the server ---------- */
async function rpc(fn, args) {
  let r;
  try {
    r = await fetch(API + fn, { method: "POST", headers: { apikey: PUB, Authorization: "Bearer " + PUB, "Content-Type": "application/json" }, body: JSON.stringify(args || {}) });
  } catch (e) { throw new Error("Can't reach Tradio right now. Check your connection and try again."); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error((j && j.message) || "Something went wrong. Try again.");
  return j;
}
/* Payments live in a server function that talks to Stripe. */
async function pay(action, extra) {
  let r;
  try {
    r = await fetch(FUNCS + "pay", { method: "POST", headers: { apikey: PUB, Authorization: "Bearer " + PUB, "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ action, token: U.token }, extra || {})) });
  } catch (e) { throw new Error("Can't reach the payments server right now. Try again."); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error((j && j.message) || "The payments server had a problem. Try again.");
  return j;
}
async function files(action, extra) {
  let r;
  try {
    r = await fetch(FUNCS + "files", { method: "POST", headers: { apikey: PUB, Authorization: "Bearer " + PUB, "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ action, token: U.token }, extra || {})) });
  } catch (e) { throw new Error("Can't reach Tradio right now. Try again."); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error((j && j.message) || "Something went wrong with the file. Try again.");
  return j;
}
function readAsDataURL(blob) {
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = () => rej(new Error("That file could not be read.")); fr.readAsDataURL(blob); });
}
/* Photos are shrunk in the browser first, so a phone picture uploads quickly. */
async function prepFile(file) {
  if (file.type === "application/pdf") {
    if (file.size > 5.5e6) throw new Error("That PDF is too large. The limit is 5 MB.");
    return { name: file.name, type: file.type, data: (await readAsDataURL(file)).split(",")[1] };
  }
  if (!/^image\//.test(file.type)) throw new Error("Use a photo or a PDF.");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That photo could not be opened. Try a JPG or PNG.")); i.src = url; });
    const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return { name: file.name.replace(/\.[^.]+$/, "") + ".jpg", type: "image/jpeg", data: c.toDataURL("image/jpeg", 0.82).split(",")[1] };
  } finally { URL.revokeObjectURL(url); }
}
/* The quote a homeowner attached to a booking: view it, and (for the homeowner, before the call) add or replace it. */
function fileBlock(r, canAdd, who) {
  const box = el("div", { class: "callout file" }), msg = el("p", { class: "msg", role: "status", style: "min-height:0" });
  if (r.file) {
    const slot = el("div", { class: "row" });
    slot.append(btn("View the quote", async () => {
      msg.textContent = "Opening\u2026";
      try { const j = await files("link", { booking_id: r.id }); msg.textContent = ""; slot.textContent = ""; slot.append(el("a", { class: "btn small", href: j.url, target: "_blank", rel: "noopener", text: "Open " + (j.name || "the quote") })); }
      catch (e) { msg.textContent = e.message; }
    }, "btn alt small"));
    box.append(el("p", { text: (who === "pro" ? "The homeowner attached their quote: " : "Quote attached: ") + r.file }), slot);
  } else if (!canAdd) return null;
  if (canAdd) {
    const inp = el("input", { id: "file-" + r.id, type: "file", accept: "image/*,application/pdf" });
    const lab = el("label", { for: "file-" + r.id, text: r.file ? "Replace it with another photo or PDF" : "Add a photo or PDF of your quote, so your tradesperson can read it before the call" });
    lab.append(inp);
    inp.addEventListener("change", async () => {
      const f = inp.files && inp.files[0];
      if (!f || pending) return;
      pending = true; msg.textContent = "Uploading\u2026";
      try { const p = await prepFile(f); await files("upload", Object.assign({ booking_id: r.id }, p)); pending = false; await refresh(true); }
      catch (e) { pending = false; msg.textContent = e.message; inp.value = ""; }
    });
    box.append(lab);
  }
  box.append(msg);
  return box;
}
/* Cancel a paid call, with a second tap that spells out what happens to the money. */
function cancelBlock(r, asHome, msg) {
  const early = new Date(r.slot).getTime() - (Date.now() + skew) >= 24 * 3600 * 1000;
  if (cancelAsk !== r.id) return el("div", {}, [btn("Cancel this call", () => { cancelAsk = r.id; draw(); }, "btn alt small")]);
  const what = !asHome ? "If you cancel, " + first(r.homeName) + " is refunded in full and you are not paid for this call."
    : early ? "The call is more than 24 hours away, so you get a full refund of $" + PRICE + "."
    : "The call is less than 24 hours away, so you will not be refunded and " + r.proName + " is still paid.";
  return el("div", { class: "callout" }, [el("p", { text: what }), el("div", { class: "row" }, [
    btn(asHome && !early ? "Cancel anyway, no refund" : "Yes, cancel this call", async () => { cancelAsk = ""; if (await act("cancel_booking", { p_id: r.id }, msg)) settleSoon(); }, "btn small"),
    btn("Keep the call", () => { cancelAsk = ""; draw(); }, "btn alt small")])]);
}
function passwordPanel() {
  const p0 = passField("cp-old", "Current password", "current-password"), p1 = passField("cp-new", "New password, at least 8 characters", "new-password"), msg = el("p", { class: "msg", role: "status", style: "min-height:0" });
  const form = el("form", { class: "panel", novalidate: "" }, [p0, p1, el("div", { class: "row" }, [el("button", { type: "submit", class: "btn small", text: "Change password" })]), msg]);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (pending) return;
    pending = true; msg.textContent = "Working\u2026";
    try {
      const j = await rpc("change_password", { p_token: U.token, p_old: p0.querySelector("input").value, p_new: p1.querySelector("input").value });
      pending = false;
      if (j.error) { msg.textContent = j.error; return; }
      p0.querySelector("input").value = ""; p1.querySelector("input").value = ""; msg.textContent = "Password changed. Other devices were signed out.";
    } catch (err) { pending = false; msg.textContent = err.message; }
  });
  return form;
}
function settleSoon() { pay("settle").then(() => refresh()).catch(() => {}); }
async function goPay(bookingId, msg) {
  if (pending) return;
  pending = true; msg.textContent = "Opening Stripe\u2026";
  try { const j = await pay("checkout", { booking_id: bookingId }); save(); pending = false; location.href = j.url; }
  catch (e) { pending = false; msg.textContent = e.message; }
}
function take(j) {
  D = j; skew = j.now - Date.now(); loaded = true;
  if (U.token && !D.me) U.token = null;
  const sig = JSON.stringify(Object.assign({}, j, { now: 0 }));
  const changed = sig !== lastSig;
  lastSig = sig;
  return changed;
}
async function refresh(force) {
  try {
    const changed = take(await rpc("state", { p_token: U.token }));
    $("net").textContent = "";
    if (changed || force) draw();
  } catch (e) { $("net").textContent = e.message; }
}
/* Run one action. The server answers with the fresh state. Returns it, or null after showing the error. */
async function act(fn, args, msg) {
  if (pending) return null;
  pending = true;
  if (msg) msg.textContent = "Working\u2026";
  try {
    const j = await rpc(fn, Object.assign({ p_token: U.token }, args || {}));
    take(j);
    pending = false;
    draw();
    return j;
  } catch (e) {
    pending = false;
    (msg || $("net")).textContent = e.message;
    return null;
  }
}

/* ---------- live video ---------- */
const Live = { call: null, id: null, local: null, ready: false, note: "", state: "", lv: null, rv: null, status: null };
const LIVE_TEXT = { "": "", starting: "Starting video\u2026", connecting: "Connecting video\u2026", connected: "Video connected.", reconnecting: "The connection dropped. Reconnecting\u2026",
  failed: "Video couldn't connect. This can happen on some networks. Switch one phone between Wi-Fi and mobile data, then tap Reconnect video." };
function liveNodes() {
  if (Live.lv) return;
  Live.lv = el("video", { class: "self", playsinline: "", autoplay: "" }); Live.lv.muted = true;
  Live.rv = el("video", { playsinline: "", autoplay: "" });
  Live.status = el("p", { class: "meta", role: "status", style: "margin:0" });
}
function liveStatus() { if (Live.status) Live.status.textContent = [LIVE_TEXT[Live.state] || "", Live.note].filter(Boolean).join(" "); }
async function liveMedia() {
  liveNodes(); Live.note = "";
  const md = navigator.mediaDevices;
  if (!md || !md.getUserMedia || !window.RTCPeerConnection) { Live.note = "This browser can't do video calls. Try Safari on iPhone or Chrome on Android."; Live.ready = true; return; }
  try { Live.local = await md.getUserMedia({ video: { facingMode: "user" }, audio: true }); }
  catch (e) {
    try { Live.local = await md.getUserMedia({ audio: true }); Live.note = "Your camera isn't available, so you are on audio only."; }
    catch (e2) { Live.local = null; Live.note = "Your camera and microphone are blocked, so the other person can't see or hear you. Allow them in your browser settings and reload."; }
  }
  if (Live.local) Live.lv.srcObject = Live.local;
  Live.ready = true;
}
function liveStart(r, role) {
  if (Live.call && Live.id === r.id) return;
  if (Live.call) Live.call.stop();
  if (!window.RTCPeerConnection) return;
  Live.id = r.id; Live.state = "starting";
  Live.call = createCall({ PC: window.RTCPeerConnection, role, local: Live.local,
    send: (fn, args) => rpc(fn, Object.assign({ p_token: U.token, p_id: r.id }, args)),
    onState: (s) => { Live.state = s; liveStatus(); if (s === "failed" || s === "connected") { if (current() === "call" && !pending) draw(); } },
    onRemote: (stream, track) => {
      if (stream) Live.rv.srcObject = stream;
      else { const ms = Live.rv.srcObject || new MediaStream(); ms.addTrack(track); Live.rv.srcObject = ms; }
      Live.rv.play().catch(() => {});
    } });
  Live.call.start();
}
function liveStop() {
  if (Live.call) { Live.call.stop(); Live.call = null; }
  if (Live.local) { Live.local.getTracks().forEach((t) => t.stop()); Live.local = null; }
  if (Live.lv) { Live.lv.srcObject = null; Live.rv.srcObject = null; }
  Live.id = null; Live.ready = false; Live.state = ""; Live.note = "";
}

/* ---------- routing ---------- */
const VIEWS = ["home", "tradespeople", "profile", "book", "call", "join-as-pro", "account", "terms", "privacy", "contact"];
const RENDER = { tradespeople: renderPros, profile: renderProfile, book: renderBook, call: renderCall, account: renderAccount, contact: renderContact };
function current() { const h = location.hash.replace("#", ""); return VIEWS.includes(h) ? h : "home"; }
function draw() {
  clearInterval(tick); clearInterval(poll);
  const v = current();
  if (v !== "call") liveStop();
  for (const name of VIEWS) $("view-" + name).hidden = name !== v;
  const navKey = v === "profile" ? "tradespeople" : v === "call" ? "account" : v;
  document.querySelectorAll("nav a").forEach((a) => {
    if (a.dataset.nav === navKey) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  $("whoami").textContent = D.me ? "Signed in as " + D.me.name + (D.me.role === "home" ? " (homeowner)" : " (tradesperson)") : "Not signed in";
  if (RENDER[v]) RENDER[v]();
  save();
}
function goTo(v) { if (current() === v) { draw(); window.scrollTo(0, 0); } else location.hash = v; }
addEventListener("hashchange", () => { draw(); window.scrollTo(0, 0); refresh(); });

/* ---------- tradespeople list and profile ---------- */
function renderPros() {
  const f = $("pros-filter"), list = $("pros-list");
  f.textContent = ""; list.textContent = "";
  [""].concat(TRADES).forEach((t) => f.append(el("button", { type: "button", class: "chip", "aria-pressed": String(U.filter === t), text: t || "All trades", on: { click: () => { U.filter = t; draw(); } } })));
  const shown = D.pros.filter((p) => !U.filter || p.trade === U.filter);
  if (!shown.length) {
    list.append(el("p", { class: "empty", style: "margin:0", text: !loaded ? "Loading tradespeople\u2026" : D.pros.length ? "No one in this trade yet." : "No tradespeople have joined yet. Be the first, or ask someone in the trades to sign up." }));
    if (loaded && !D.pros.length) list.append(el("div", {}, [el("a", { class: "btn", href: "#join-as-pro", text: "Join as a pro" })]));
    return;
  }
  shown.forEach((p) => list.append(el("button", { type: "button", class: "card", on: { click: () => { U.viewPro = p.id; goTo("profile"); } } }, [
    el("span", { class: "who", text: p.name }), el("span", { text: p.trade + " \u00b7 " + p.cred }),
    el("span", { class: "meta", text: p.years + " years \u00b7 " + p.status + " \u00b7 " + p.area }), el("span", { class: "meta", text: ratingLine(p) })])));
}
function renderProfile() {
  const body = $("profile-body"), p = proById(U.viewPro);
  body.textContent = "";
  if (!p) { body.append(el("p", { class: "empty", text: loaded ? "Pick a tradesperson from the list first." : "Loading\u2026" }), el("a", { class: "btn", href: "#tradespeople", text: "See tradespeople" })); return; }
  const left = el("div"), right = el("div");
  const sec = (title, kids) => el("section", {}, [el("h2", { text: title })].concat(kids));
  left.append(sec("About", [el("p", { text: p.bio || "No description yet." })]));
  if (p.specs && p.specs.length) left.append(sec("What I can help with", [el("ul", {}, p.specs.map((s) => el("li", { text: s })))]));
  left.append(sec("Credentials", [el("p", { text: p.cred + ". " + p.years + " years in the trade. " + (p.status === "Retired" ? "Retired." : "Currently working.") }),
    el("p", { style: "margin-top:8px", text: "On this test site, credentials are as the tradesperson entered them and have not been checked." })]));
  const rs = p.reviews || [];
  left.append(sec("Reviews", rs.length ? rs.map((r) => el("div", { class: "review" }, [el("div", { class: "rated", text: starText(r.rating) }), r.review ? el("p", { text: r.review }) : null,
    el("p", { class: "meta", text: r.by + " \u00b7 " + r.kind })])) : [el("p", { text: "No reviews yet. Reviews appear after a completed call." })]));
  const slots = slotsFor(p), times = el("div", { class: "choices" });
  slots.forEach((iso) => times.append(btn(fmtSlot(iso), () => { U.b = Object.assign(blankB(), { trade: p.trade, pro: p.id, slot: iso }); goTo("book"); }, "choice")));
  right.append(sec("Open times", slots.length ? [el("p", { style: "margin-bottom:12px", text: "Tap a time to start booking. 20 minutes, $" + PRICE + "." }), times] : [el("p", { text: "No open times in the next three days." })]));
  body.append(el("a", { href: "#tradespeople", text: "All tradespeople" }),
    el("div", { style: "display:grid;gap:6px;margin-top:14px" }, [el("h1", { text: p.name }),
      el("p", { class: "sub", style: "margin:0", text: p.trade + " \u00b7 " + p.cred + " \u00b7 " + p.area }), el("p", { class: "meta", style: "margin:0", text: ratingLine(p) })]),
    el("div", { class: "prof" }, [left, right]));
}

/* ---------- booking ---------- */
function choice(label, note, pressed, onPick) {
  const b = el("button", { type: "button", class: "choice", "aria-pressed": String(pressed), on: { click: onPick } });
  if (label) b.append(el("span", { text: label }));
  if (note) b.append(el("small", { text: note }));
  return b;
}
function summary(kind, trade, proName, slot, what) {
  const dl = el("dl", { class: "summary" });
  const rows = [["Call", kind + ", " + trade.toLowerCase()], ["With", proName], ["When", fmtSlot(slot)], ["Price", "$" + PRICE]];
  if (what && what.trim()) rows.push(["Problem", what.trim()]);
  rows.forEach((x) => dl.append(el("dt", { text: x[0] }), el("dd", { text: x[1] })));
  return dl;
}
function renderBook() {
  const b = U.b, body = $("book-body");
  body.textContent = "";
  document.querySelectorAll("#progress li").forEach((li, i) => li.classList.toggle("done", i < b.step));
  const msg = el("p", { class: "msg", role: "status" });
  const step = (n) => { b.step = n; draw(); $("view-book").scrollIntoView(); };
  if (b.step > 1 && b.step < 4 && loaded && b.pro && !proById(b.pro)) { b.pro = ""; b.slot = ""; b.step = Math.min(b.step, 2); }

  if (b.step === 1) {
    const trades = el("div", { class: "choices" });
    TRADES.forEach((t) => trades.append(choice(t, "", b.trade === t, () => { if (b.trade !== t) { b.pro = ""; b.slot = ""; } b.trade = t; draw(); })));
    const kinds = el("div", { class: "choices" });
    KINDS.forEach((k) => kinds.append(choice(k.id, k.note, b.kind === k.id, () => { b.kind = k.id; draw(); })));
    body.append(el("h2", { text: "What do you need help with?" }), trades, el("h2", { text: "Which kind of call?" }), kinds,
      input("b-what", "What's going on? A sentence or two is enough.", b, "what", { placeholder: "Got a quote for a new water heater and it seems high." }, true),
      el("div", { class: "row" }, [btn("Next: pick a tradesperson", () => { if (!b.trade || !b.kind) { msg.textContent = "Pick a trade and a kind of call first."; return; } step(2); })]), msg);
  } else if (b.step === 2) {
    const list = el("div", { class: "choices" });
    const options = D.pros.filter((p) => p.trade === b.trade);
    options.forEach((p) => {
      const c = choice("", "", b.pro === p.id, () => { if (b.pro !== p.id) b.slot = ""; b.pro = p.id; draw(); });
      c.append(el("span", { text: p.name }), el("small", { text: p.cred + ", " + p.years + " years" }), el("small", { text: p.status + " \u00b7 " + p.area }), el("small", { text: ratingLine(p) }));
      list.append(c);
    });
    body.append(el("h2", { text: "Pick a tradesperson for " + b.trade.toLowerCase() }));
    if (options.length) body.append(list); else body.append(el("p", { class: "empty", style: "margin:0", text: loaded ? "No one has joined for " + b.trade.toLowerCase() + " yet. Try another trade, or ask a tradesperson to sign up." : "Loading\u2026" }));
    const p = proById(b.pro);
    if (p) {
      const times = el("div", { class: "choices" }), slots = slotsFor(p);
      slots.forEach((iso) => times.append(choice(fmtSlot(iso), "20 minutes", b.slot === iso, () => { b.slot = iso; draw(); })));
      body.append(el("div", { class: "row" }, [btn("Read " + p.name + "'s full profile", () => { U.viewPro = p.id; goTo("profile"); }, "btn alt small")]), el("h2", { text: "Pick a time" }),
        slots.length ? times : el("p", { class: "empty", style: "margin:0", text: "No open times in the next three days." }));
    }
    body.append(el("div", { class: "row" }, [btn("Back", () => step(1), "btn alt"),
      btn("Next: your details", () => { if (!b.pro || !b.slot) { msg.textContent = "Pick a tradesperson and a time first."; return; } step(3); })]), msg);
  } else if (b.step === 3) {
    const p = proById(b.pro);
    if (!p) { b.step = 2; draw(); return; }
    const signedIn = isHome();
    body.append(el("h2", { text: signedIn ? "Booking as " + D.me.name : "Create your account" }));
    let pass = null;
    if (!signedIn) {
      const pf = passField("s-pass", "Choose a password, at least 8 characters", "new-password");
      pass = pf.querySelector("input");
      body.append(el("p", { class: "sub", style: "margin:0" }, [document.createTextNode("Your account keeps your calls, reviews and quotes in one place. Already have one? "), el("a", { href: "#account", text: "Sign in" }), document.createTextNode(" and come back.")]),
        input("s-name", "Your name", U.sign, "name", { autocomplete: "name" }), input("s-email", "Email", U.sign, "email", { type: "email", autocomplete: "email" }), pf,
        input("s-zip", "ZIP code", U.sign, "zip", { inputmode: "numeric", autocomplete: "postal-code" }),
        agreeBox("s-agree", U.sign, "I agree to Tradio's terms and privacy policy. Advice on a call is information only. A call I miss, or cancel less than 24 hours ahead, is not refunded."));
      if (isPro()) body.append(el("p", { class: "meta", style: "margin:0", text: "You are signed in as a tradesperson. Booking creates a separate homeowner account and switches you to it." }));
    }
    body.append(summary(b.kind, b.trade, p.name, b.slot, b.what), el("div", { class: "callout" }, [el("p", { text: "Next you pay $" + PRICE + " on Stripe's secure page. Tradio holds it until the call is done." })]),
      el("div", { class: "row" }, [btn("Back", () => step(2), "btn alt"),
        btn("Continue to payment", async () => {
          if (pending) return;
          if (!signedIn) {
            if (!U.sign.agree) { msg.textContent = "Tick the box to agree to the Tradio terms."; return; }
            pending = true; msg.textContent = "Working\u2026";
            try { const res = await rpc("signup", { p_role: "home", p_name: U.sign.name, p_email: U.sign.email, p_pass: pass.value, p_zip: U.sign.zip }); U.token = res.token; U.sign = blankSign(); save(); }
            catch (e) { pending = false; msg.textContent = e.message; return; }
            pending = false;
          }
          const j = await act("book", { p_pro: b.pro, p_kind: b.kind, p_what: b.what, p_slot: b.slot }, msg);
          if (!j) { if (!signedIn) refresh(true); return; }
          U.b = blankB(); save();
          const m2 = $("net"); await goPay(j.newId, m2);
          if (m2.textContent) goTo("account");
        })]), msg);
  } else {
    const rec = bookingById(b.last);
    if (!rec || rec.status !== "Booked") { U.b = blankB(); draw(); return; }
    body.append(el("h2", { text: "You're booked with " + rec.proName }), summary(rec.kind, rec.trade, rec.proName, rec.slot, rec.what),
      el("div", { class: "callout" }, [el("p", { text: "Payment received. Texts and emails are not connected on the test site, so tell " + rec.proName + " yourself. At the call time, each of you signs in, opens My account, taps Join the call, and allows the camera and microphone. If you have a written quote, add a photo of it in My account so " + rec.proName + " can read it first." })]),
      el("div", { class: "row" }, [btn("Open the call room", () => { U.callId = rec.id; goTo("call"); }), el("a", { class: "btn alt", href: "#account", text: "Go to my calls" }), btn("Book another call", () => { U.b = blankB(); draw(); }, "btn alt")]));
  }
}

/* ---------- call room ---------- */
function renderCall() {
  const body = $("call-body"), r = bookingById(U.callId);
  body.textContent = "";
  const back = el("div", {}, [el("a", { class: "btn", href: "#account", text: "Go to my account" })]);
  if (!D.me) { liveStop(); body.append(el("h1", { text: "Call room" }), el("p", { class: "empty", text: loaded ? "Sign in to join your call." : "Loading\u2026" }), back); return; }
  if (!r) { liveStop(); body.append(el("h1", { text: "Call room" }), el("p", { class: "empty", text: "There is no open call here. Open one from your account." }), back); return; }
  if (r.status !== "Booked") { liveStop(); body.append(el("h1", { text: "This call has ended" }), el("p", { class: "empty", text: "Go to your account for the next step." }), back); return; }
  const asHome = D.me.id === r.home;
  const mine = asHome ? r.jh : r.jp, theirs = asHome ? r.jp : r.jh;
  const other = asHome ? r.proName : first(r.homeName);
  const msg = el("p", { class: "msg", role: "status" });
  liveNodes();
  const both = mine && theirs && Live.ready;
  const cap = el("div", { class: "cap", text: !Live.ready ? "" : !theirs ? "Waiting for " + other + "\u2026" : Live.state === "connected" ? other : "" });
  const stage = el("div", { class: "stage" }, [Live.rv, Live.lv, cap]);
  Live.lv.hidden = !Live.local;
  body.append(el("h1", { text: r.kind + " with " + other }), el("p", { class: "sub", style: "margin:0", text: fmtSlot(r.slot) + ". The video connects your two phones directly and is not recorded." }), stage, Live.status);
  if (Live.local) Live.lv.play().catch(() => {});
  if (Live.rv.srcObject) Live.rv.play().catch(() => {});
  const box = el("div", { class: "callout" });
  if (!Live.ready) {
    box.append(el("p", { text: "Tradio needs your camera and microphone for the call. Your phone will ask you to allow them." }),
      btn(mine ? "Turn on camera and microphone" : "Join with camera and microphone", async () => {
        if (pending) return;
        msg.textContent = "Waiting for your camera\u2026";
        await liveMedia();
        if (current() !== "call") { liveStop(); return; }
        if (!mine) { if (!(await act("call_join", { p_id: r.id }, msg))) draw(); } else draw();
      }));
  } else if (!theirs) {
    box.append(el("p", { text: asHome ? "You're in. Waiting for " + other + " to join. If they don't, report it and you are refunded automatically." : "You're in. Waiting for " + other + " to join. If they don't, report it. You are still paid and they are not refunded." }),
      btn("Report that " + other + " didn't join", async () => { if (await act("call_noshow", { p_id: r.id }, msg)) { settleSoon(); U.tab = "calls"; goTo("account"); } }, "btn alt"),
      el("p", { class: "meta", text: "This page checks every few seconds. On the test site you can report a no-show 2 minutes after you joined." }));
  } else {
    liveStart(r, asHome ? "home" : "pro");
    const clock = el("p", { class: "clock" });
    const secs = () => Math.max(0, Math.floor((Date.now() + skew - r.t0) / 1000));
    const show = () => { const s = secs(); clock.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
    show(); tick = setInterval(show, 1000);
    const row = el("div", { class: "row" });
    if (Live.local) {
      const at = Live.local.getAudioTracks()[0], vt = Live.local.getVideoTracks()[0];
      if (at) row.append(btn(at.enabled ? "Mute" : "Unmute", () => { at.enabled = !at.enabled; draw(); }, "btn alt small"));
      if (vt) row.append(btn(vt.enabled ? "Camera off" : "Camera on", () => { vt.enabled = !vt.enabled; draw(); }, "btn alt small"));
    }
    if (Live.state === "failed" && Live.call) row.append(btn("Reconnect video", () => { Live.call.retry(); }, "btn alt small"));
    row.append(btn("End call", async () => { if (await act("call_end", { p_id: r.id }, msg)) { liveStop(); U.tab = "calls"; goTo("account"); } }));
    box.append(clock, row, el("p", { class: "meta", text: "There is no minimum length. When the call ends, the homeowner is asked if they were satisfied." }));
  }
  liveStatus();
  body.append(box, msg);
  const cf = fileBlock(r, false, asHome ? "home" : "pro");
  if (cf) body.append(cf);
  poll = setInterval(() => { if (!pending) refresh(); }, 3000);
}

/* ---------- tradesperson sign-up ---------- */
function fillProForm() { document.querySelectorAll("#pro-form [data-k]").forEach((f) => { f.value = U.a[f.dataset.k] == null ? "" : U.a[f.dataset.k]; }); $("a-agree").checked = !!U.a.agree; }
document.querySelectorAll("#pro-form [data-k]").forEach((f) => f.addEventListener("input", () => { U.a[f.dataset.k] = f.value; save(); }));
$("a-agree").addEventListener("change", () => { U.a.agree = $("a-agree").checked; save(); });
$("pro-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("pro-msg");
  if (pending) return;
  if (!$("a-agree").checked) { msg.textContent = "Tick the box to agree to the Tradio terms."; return; }
  pending = true; msg.textContent = "Working\u2026";
  try {
    const a = U.a;
    const res = await rpc("signup", { p_role: "pro", p_name: a.name, p_email: a.email, p_pass: $("a-pass").value, p_zip: "",
      p_pro: { phone: a.phone, trade: a.trade, status: a.status, years: a.years, lic: a.lic, area: a.area, bio: a.bio } });
    U.token = res.token; U.a = blankA(); U.tab = "profile"; $("a-pass").value = ""; fillProForm(); save();
    pending = false; msg.textContent = "";
    await refresh(true);
    goTo("account");
  } catch (err) { pending = false; msg.textContent = err.message; }
});

/* ---------- contact ---------- */
function renderContact() {
  const body = $("contact-body");
  body.textContent = "";
  body.append(el("h1", { text: "Contact Tradio" }));
  if (contactSent) {
    body.append(el("div", { class: "callout" }, [el("p", { text: "Message sent. We reply by email, usually within a day." })]), el("div", {}, [btn("Send another message", () => { contactSent = false; draw(); }, "btn alt small")]));
    return;
  }
  if (!U.ct) U.ct = { name: "", email: "", body: "" };
  if (D.me && !U.ct.name) U.ct.name = D.me.name;
  if (D.me && !U.ct.email) U.ct.email = D.me.email;
  const msg = el("p", { class: "msg", role: "status" });
  const form = el("form", { class: "panel", novalidate: "" }, [input("ct-name", "Your name", U.ct, "name", { autocomplete: "name" }), input("ct-email", "Your email, so we can reply", U.ct, "email", { type: "email", autocomplete: "email" }),
    input("ct-body", "How can we help?", U.ct, "body", {}, true), el("div", { class: "row" }, [el("button", { type: "submit", class: "btn", text: "Send message" })]), msg]);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (pending) return;
    pending = true; msg.textContent = "Working\u2026";
    try {
      const j = await rpc("contact", { p_name: U.ct.name, p_email: U.ct.email, p_body: U.ct.body, p_token: U.token });
      pending = false;
      if (j.error) { msg.textContent = j.error; return; }
      U.ct.body = ""; contactSent = true; draw();
    } catch (err) { pending = false; msg.textContent = err.message; }
  });
  body.append(el("p", { class: "sub", style: "margin:0", text: "Questions, problems with a call, or a request about your account. If it's an emergency such as a gas smell, leave and call 911 or your utility." }), form);
}

/* ---------- accounts ---------- */
function renderAccount() {
  const body = $("acct-body");
  body.textContent = "";
  if (resetCode) {
    const p1 = passField("rs-pass", "New password, at least 8 characters", "new-password"), p2 = passField("rs-pass2", "Type it again", "new-password"), msg = el("p", { class: "msg", role: "status" });
    const form = el("form", { class: "panel", novalidate: "" }, [p1, p2, el("div", { class: "row" }, [el("button", { type: "submit", class: "btn", text: "Save new password" })]), msg]);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const a1 = p1.querySelector("input").value, a2 = p2.querySelector("input").value;
      if (a1 !== a2) { msg.textContent = "The two passwords don't match."; return; }
      if (pending) return;
      pending = true; msg.textContent = "Working\u2026";
      try { const j = await rpc("reset_password", { p_code: resetCode, p_pass: a1 }); resetCode = ""; resetDone = true; U.si = { email: j.email || "", role: j.role || "home" }; pending = false; draw(); }
      catch (err) { pending = false; msg.textContent = err.message; }
    });
    body.append(el("h1", { text: "Choose a new password" }), el("p", { class: "sub", style: "margin:0", text: "This link works once and expires 24 hours after it was made." }), form,
      el("div", {}, [btn("Cancel", () => { resetCode = ""; draw(); }, "btn alt small")]));
    return;
  }
  if (!D.me && forgot) {
    const role = el("select", { id: "fg-role" }, [el("option", { value: "home", text: "A homeowner" }), el("option", { value: "pro", text: "A tradesperson" })]);
    role.value = U.si.role; role.addEventListener("change", () => { U.si.role = role.value; save(); });
    const rl = el("label", { for: "fg-role", text: "I am" }); rl.append(role);
    const msg = el("p", { class: "msg", role: "status" });
    body.append(el("h1", { text: "Reset your password" }));
    if (forgotSent) {
      body.append(el("div", { class: "callout" }, [el("p", { text: "Request received. If that email has a Tradio account, we will send it a link to choose a new password. A person at Tradio sends these, so it can take up to a day." })]),
        el("div", {}, [btn("Back to sign in", () => { forgot = false; forgotSent = false; draw(); }, "btn alt small")]));
      return;
    }
    const form = el("form", { class: "panel", novalidate: "" }, [el("p", { class: "meta", style: "margin:0", text: "Enter the email you signed up with and we will send you a link to choose a new password." }), rl,
      input("fg-email", "Email", U.si, "email", { type: "email", autocomplete: "email" }), el("div", { class: "row" }, [el("button", { type: "submit", class: "btn", text: "Send me a reset link" })]), msg]);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(U.si.email).trim())) { msg.textContent = "Enter your email address."; return; }
      if (pending) return;
      pending = true; msg.textContent = "Working\u2026";
      try { await rpc("request_reset", { p_email: U.si.email, p_role: U.si.role }); pending = false; forgotSent = true; draw(); }
      catch (err) { pending = false; msg.textContent = err.message; }
    });
    body.append(form, el("div", {}, [btn("Back to sign in", () => { forgot = false; draw(); }, "btn alt small")]));
    return;
  }
  if (!D.me) {
    const role = el("select", { id: "si-role" }, [el("option", { value: "home", text: "A homeowner" }), el("option", { value: "pro", text: "A tradesperson" })]);
    role.value = U.si.role; role.addEventListener("change", () => { U.si.role = role.value; save(); });
    const rl = el("label", { for: "si-role", text: "I am" }); rl.append(role);
    const pf = passField("si-pass", "Password", "current-password"), msg = el("p", { class: "msg", role: "status" });
    const form = el("form", { class: "panel", novalidate: "" }, [rl, input("si-email", "Email", U.si, "email", { type: "email", autocomplete: "email" }), pf,
      el("div", { class: "row" }, [el("button", { type: "submit", class: "btn", text: "Sign in" })]), msg]);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (pending) return;
      pending = true; msg.textContent = "Working\u2026";
      try { const res = await rpc("signin", { p_email: U.si.email, p_pass: pf.querySelector("input").value, p_role: U.si.role }); if (res.error) throw new Error(res.error); U.token = res.token; U.tab = "calls"; save(); pending = false; await refresh(true); }
      catch (err) { pending = false; msg.textContent = err.message; }
    });
    body.append(el("h1", { text: "My account" }), el("p", { class: "sub", style: "margin:0", text: resetDone ? "Your password is changed. Sign in with the new one." : "Sign in to see your calls, reviews and quotes." }), form,
      el("div", {}, [btn("Forgot your password?", () => { forgot = true; forgotSent = false; draw(); }, "btn alt small")]),
      el("p", { class: "meta", style: "margin:0" }, [document.createTextNode("New homeowner? "), el("a", { href: "#book", text: "Book a call" }), document.createTextNode(" to create your account. In the trades? "), el("a", { href: "#join-as-pro", text: "Join as a pro" }), document.createTextNode(".")]));
    return;
  }
  const out = el("div", { class: "row" }, [btn("Refresh", () => refresh(true), "btn alt small"), btn("Sign out", async () => { const t = U.token; U.token = null; save(); try { await rpc("signout", { p_token: t }); } catch (e) { /* signed out locally anyway */ } await refresh(true); }, "btn alt small")]);
  if (isHome()) homeAccount(body, out); else proAccount(body, out);
}
function homeAccount(body, out) {
  const me = D.me;
  body.append(el("div", { class: "row", style: "justify-content:space-between" }, [el("h1", { text: "Hi, " + first(me.name) }), out]), el("h2", { text: "My calls" }));
  if (!D.bookings.length) body.append(el("p", { class: "empty", text: "No calls yet." }));
  else {
    const ul = el("ul", { class: "list" });
    D.bookings.slice().reverse().forEach((r) => {
      const name = r.proName, msg = el("p", { class: "msg", role: "status", style: "min-height:0" });
      const li = el("li", {}, [el("span", { class: "who", text: r.kind + " with " + name }), el("div", {}, [statusPill(r), pill(r.trade)]), el("span", { class: "meta", text: fmtSlot(r.slot) + " \u00b7 $" + PRICE })]);
      if (r.status === "Unpaid") li.append(el("span", { class: "meta", text: "Payment isn't finished. This time is held for you for 30 minutes." }),
        el("div", { class: "row" }, [btn("Pay $" + PRICE, () => goPay(r.id, msg), "btn small"), btn("Cancel booking", () => act("cancel_unpaid", { p_id: r.id }, msg), "btn alt small")]));
      if (r.status === "Booked") li.append(el("div", {}, [btn("Join the call", () => { U.callId = r.id; goTo("call"); }, "btn small")]));
      if (r.status === "Booked" && !r.t0) li.append(cancelBlock(r, true, msg));
      const fb = fileBlock(r, r.status === "Booked" || r.status === "Unpaid", "home");
      if (fb && (r.status === "Booked" || r.status === "Unpaid" || r.file)) li.append(fb);
      if (r.status === "Awaiting") {
        const d = U.rf[r.id] || (U.rf[r.id] = { reason: "" });
        li.append(el("div", { class: "callout" }, [el("p", { text: "Were you satisfied with your call with " + name + "? Yes pays " + name + ". With no answer, payment goes through after 24 hours." }),
          btn("Yes, I was satisfied", async () => { if (await act("satisfied", { p_id: r.id }, msg)) settleSoon(); }, "btn small"),
          input("rf-" + r.id, "Not satisfied? Tell us what went wrong", d, "reason", {}, true),
          btn("Request a refund", async () => { if (await act("request_refund", { p_id: r.id, p_reason: d.reason }, msg)) { delete U.rf[r.id]; save(); } }, "btn alt small")]));
      }
      if (r.status === "Review") li.append(el("span", { class: "meta", text: "You asked for a refund. Tradio is reviewing it." }));
      if (r.status === "Refunded") li.append(el("span", { class: "meta", text: ({ "pro-noshow": name + " did not join. You are refunded $" + PRICE + " automatically.", "account-closed": "This call was cancelled by Tradio.",
        "home-cancel": "You cancelled more than 24 hours ahead, so you are refunded $" + PRICE + ".", "pro-cancel": name + " cancelled this call. You are refunded $" + PRICE + "." })[r.why] || "Refund of $" + PRICE + " approved." }),
        r.paid ? el("span", { class: "meta", text: r.refundSent ? "The refund has been sent to your card." : "The refund is being sent to your card." }) : null);
      if (r.status === "Completed" && r.why === "late-cancel") li.append(el("span", { class: "meta", text: "You cancelled less than 24 hours before the call. Under the terms, it is not refunded." }));
      if (r.status === "Completed" && r.why === "home-noshow") li.append(el("span", { class: "meta", text: "You did not join this call. Under the terms, a missed call is not refunded." }));
      if (r.status === "Completed" && r.denied) li.append(el("span", { class: "meta", text: "Your refund request was reviewed and not approved." }));
      if (r.status === "Completed" && r.why !== "home-noshow" && r.why !== "late-cancel") { li.append(rateBlock(r, msg)); li.append(quoteBlockHome(r, msg)); }
      li.append(msg);
      ul.append(li);
    });
    body.append(ul);
  }
  const d = { name: me.name, zip: me.zip }, dmsg = el("p", { class: "msg", role: "status", style: "min-height:0" });
  body.append(el("div", { class: "row" }, [el("a", { class: "btn", href: "#book", text: "Book a call" })]), el("h2", { text: "My details" }),
    el("div", { class: "panel" }, [input("h-name", "Name", d, "name"), input("h-zip", "ZIP code", d, "zip", { inputmode: "numeric" }),
      el("p", { class: "meta", style: "margin:0", text: "Email: " + me.email + ". Tradespeople can't see it until you ask one for a quote." }),
      el("div", { class: "row" }, [btn("Save my details", () => act("save_details", { p_name: d.name, p_zip: d.zip }, dmsg), "btn small")]), dmsg,
      el("p", { class: "meta", style: "margin:0" }, [document.createTextNode("You agreed to the Tradio terms on " + me.agreed + ". "), el("a", { href: "#terms", text: "Read the terms" })])]),
    el("h2", { text: "Password" }), passwordPanel());
}
function rateBlock(r, msg) {
  const box = el("div", { class: "callout" });
  if (r.rating) { box.append(el("p", { text: "Your review" }), el("p", { class: "rated", text: starText(r.rating) })); if (r.review) box.append(el("p", { text: r.review })); return box; }
  const d = U.rate[r.id] || (U.rate[r.id] = { stars: 0, review: "" });
  const stars = el("div", { class: "stars", role: "group", "aria-label": "Rating" });
  for (let n = 1; n <= 5; n++) stars.append(el("button", { type: "button", class: "star", "aria-pressed": String(n <= d.stars), "aria-label": n + (n === 1 ? " star" : " stars"), text: "\u2605", on: { click: () => { d.stars = n; draw(); } } }));
  box.append(el("p", { text: "Rate your call with " + r.proName }), stars, input("rv-" + r.id, "Your review (optional)", d, "review", { placeholder: "Was the advice useful?" }, true),
    btn("Post review", async () => { if (!d.stars) { msg.textContent = "Tap a star rating first."; return; } if (await act("rate", { p_id: r.id, p_stars: d.stars, p_review: d.review }, msg)) { delete U.rate[r.id]; save(); } }, "btn small"));
  return box;
}
function quoteBlockHome(r, msg) {
  const box = el("div", { class: "callout" }), name = r.proName;
  if (!r.quoteAsked) box.append(el("p", { text: "Want " + name + " to do the job? Ask for a written quote. Until you ask, they can't see your contact details." }), btn("Ask " + name + " for a quote", () => act("ask_quote", { p_id: r.id }, msg), "btn small"));
  else if (!r.quote) box.append(el("p", { text: "Quote requested. " + name + " can now see your name and email and send you a quote." }));
  else {
    box.append(el("p", { text: "Quote from " + name + ": " + money(r.quote.amount) }), r.quote.note ? el("p", { class: "meta", text: r.quote.note }) : null);
    if (r.quote.state === "Sent") box.append(el("div", { class: "row" }, [btn("Accept quote", () => act("answer_quote", { p_id: r.id, p_accept: true }, msg), "btn small"), btn("No thanks", () => act("answer_quote", { p_id: r.id, p_accept: false }, msg), "btn alt small")]));
    else box.append(el("p", { text: r.quote.state === "Accepted" ? "You accepted this quote. " + name + " will contact you to schedule the work." : "You declined this quote." }));
  }
  return box;
}
function proAccount(body, out) {
  const p = proById(D.me.id);
  body.append(el("div", { class: "row", style: "justify-content:space-between" }, [el("h1", { text: D.me.name }), out]));
  if (!p) { body.append(el("p", { class: "empty", text: "Your profile could not be loaded. Tap Refresh." })); return; }
  if (!p.ready) {
    const vmsg = el("p", { class: "msg", role: "status", style: "min-height:0" });
    body.append(el("div", { class: "callout" }, [el("p", { style: "font-weight:600", text: "One step before homeowners can book you" }),
      el("p", { text: "Stripe verifies your identity and sets up your payouts. Stripe asks for your SSN and bank details on its own secure pages, and Tradio never sees them. On this test site, use Stripe's test values, not your real details." }),
      el("div", { class: "row" }, [btn("Verify with Stripe", async () => {
        if (pending) return; pending = true; vmsg.textContent = "Opening Stripe\u2026";
        try { const j = await pay("onboard"); pending = false; location.href = j.url; } catch (e) { pending = false; vmsg.textContent = e.message; }
      }, "btn small"), btn("I finished. Check again", async () => {
        vmsg.textContent = "Checking\u2026";
        try { const j = await pay("onboard_check"); await refresh(true); if (!j.ready) $("net").textContent = j.started ? "Stripe still needs more from you. Tap Verify with Stripe to continue." : "You haven't started yet. Tap Verify with Stripe."; } catch (e) { vmsg.textContent = e.message; }
      }, "btn alt small")]), vmsg]));
  }
  const tabs = el("div", { class: "chips" });
  [["calls", "Calls"], ["profile", "Profile"], ["times", "Availability"], ["money", "Earnings and reviews"]].forEach((t) =>
    tabs.append(el("button", { type: "button", class: "chip", "aria-pressed": String(U.tab === t[0]), text: t[1], on: { click: () => { U.tab = t[0]; draw(); } } })));
  body.append(tabs);
  const mine = D.bookings;
  if (U.tab === "calls") {
    if (!mine.length) { body.append(el("p", { class: "empty", text: "No calls booked with you yet. Homeowners can find you on the Tradespeople page." })); return; }
    const ul = el("ul", { class: "list" });
    mine.slice().reverse().forEach((r) => {
      const msg = el("p", { class: "msg", role: "status", style: "min-height:0" });
      const li = el("li", {}, [el("span", { class: "who", text: r.kind + " for " + first(r.homeName) }), el("div", {}, [statusPill(r), r.quoteAsked && !r.quote ? pill("Wants a quote", true) : null]),
        el("span", { class: "meta", text: fmtSlot(r.slot) }), r.what && r.what.trim() ? el("span", { class: "meta", text: r.what.trim() }) : null,
        el("span", { class: "meta", text: r.quoteAsked ? "Contact: " + r.homeName + ", " + r.homeContact : "Contact details stay hidden unless the homeowner asks you for a quote." })]);
      if (r.status === "Booked") li.append(el("div", {}, [btn("Join the call", () => { U.callId = r.id; goTo("call"); }, "btn small")]));
      if (r.status === "Booked" && !r.t0) li.append(cancelBlock(r, false, msg));
      const fb = fileBlock(r, false, "pro");
      if (fb) li.append(fb);
      if (r.status === "Awaiting") li.append(el("span", { class: "meta", text: "Call done. You are paid when the homeowner confirms, or automatically after 24 hours." }));
      if (r.status === "Completed") li.append(el("span", { class: "meta", text: (r.why === "home-noshow" ? "The homeowner did not join" : r.why === "late-cancel" ? "The homeowner cancelled less than 24 hours ahead" : "Call length " + dur(r.callSecs)) + " \u00b7 you earn $" + PAYOUT + (r.payout ? " \u00b7 sent to your Stripe account" : r.paid ? " \u00b7 payout on its way" : "") }));
      if (r.status === "Review") li.append(el("span", { class: "meta", text: "The homeowner asked for a refund. Tradio is reviewing it. You are paid if it is not approved." }));
      if (r.status === "Refunded") li.append(el("span", { class: "meta", text: ({ "pro-noshow": "You did not join this call. The homeowner was refunded automatically and it is not paid.", "account-closed": "This call was cancelled by Tradio.",
        "home-cancel": "The homeowner cancelled more than 24 hours ahead. They were refunded and this call is not paid.", "pro-cancel": "You cancelled this call. The homeowner was refunded." })[r.why] || "Tradio approved a refund for this call, so it is not paid." }));
      if (r.quoteAsked && !r.quote) {
        const d = U.qd[r.id] || (U.qd[r.id] = { amount: "", note: "" });
        li.append(el("div", { class: "callout" }, [el("p", { text: first(r.homeName) + " asked you for a quote." }), input("qa-" + r.id, "Your price for the job, in dollars", d, "amount", { inputmode: "decimal" }), input("qn-" + r.id, "What's included", d, "note", {}, true),
          btn("Send quote", async () => { const n = Number(String(d.amount).replace(/[^0-9.]/g, "")); if (!n) { msg.textContent = "Enter a price."; return; } if (await act("send_quote", { p_id: r.id, p_amount: n, p_note: d.note }, msg)) { delete U.qd[r.id]; save(); } }, "btn small")]));
      } else if (r.quote) li.append(el("span", { class: "meta", text: "Your quote: " + money(r.quote.amount) + " \u00b7 " + (r.quote.state === "Sent" ? "waiting for an answer" : r.quote.state.toLowerCase()) }));
      li.append(msg);
      ul.append(li);
    });
    body.append(ul);
  } else if (U.tab === "profile") {
    const d = { bio: p.bio, specs: (p.specs || []).join(", "), area: p.area }, msg = el("p", { class: "msg", role: "status", style: "min-height:0" });
    body.append(el("div", { class: "panel" }, [el("p", { class: "meta", style: "margin:0", text: "This is what homeowners read before they book you." }),
      input("pp-bio", "About you", d, "bio", {}, true), input("pp-specs", "What you can help with, separated by commas", d, "specs"), input("pp-area", "Neighborhood or town", d, "area"),
      el("div", { class: "row" }, [btn("Save profile", async () => { if (await act("save_profile", { p_bio: d.bio, p_specs: d.specs.split(",").map((s) => s.trim()).filter(Boolean), p_area: d.area }, msg)) $("net").textContent = ""; }, "btn small"),
        btn("See my public profile", () => { U.viewPro = p.id; goTo("profile"); }, "btn alt small")]), msg]),
      el("h2", { text: "Password" }), passwordPanel());
  } else if (U.tab === "times") {
    const row = el("div", { class: "choices" }), msg = el("p", { class: "msg", role: "status", style: "min-height:0" });
    Object.keys(BLOCK_LABEL).forEach((k) => row.append(choice(BLOCK_LABEL[k], p.blocks[k] ? "Taking calls" : "Off", p.blocks[k], () => {
      const nb = Object.assign({}, p.blocks); nb[k] = !nb[k];
      act("set_blocks", { p_morning: nb.morning, p_midday: nb.midday, p_evening: nb.evening }, msg);
    })));
    body.append(el("div", { class: "panel" }, [el("h2", { text: "When do you take calls?" }), row, el("p", { class: "meta", style: "margin:0", text: slotsFor(p).length + " open times in the next three days." }), msg]));
  } else {
    const done = mine.filter((r) => r.status === "Completed").length, jobs = mine.filter((r) => r.quote && r.quote.state === "Accepted").length;
    const tot = el("div", { class: "totals" });
    [[String(done), "Completed calls"], ["$" + done * PAYOUT, "Earned from calls"], [String(jobs), "Jobs won from quotes"], [ratingLine(p), "Rating", true]]
      .forEach((t) => tot.append(el("div", {}, [el("b", t[2] ? { class: "words", text: t[0] } : { text: t[0] }), el("span", { text: t[1] })])));
    const pmsg = el("p", { class: "msg", role: "status", style: "min-height:0" });
    body.append(tot, el("p", { class: "meta", style: "margin:0", text: "Test money only. Payouts go to your Stripe account." }),
      p.ready ? el("div", { class: "row" }, [btn("Open my Stripe payouts page", async () => { pmsg.textContent = "Opening Stripe\u2026"; try { const j = await pay("dashboard"); location.href = j.url; } catch (e) { pmsg.textContent = e.message; } }, "btn alt small")]) : null, pmsg,
      el("h2", { text: "Reviews" }));
    const rs = p.reviews || [];
    if (!rs.length) body.append(el("p", { class: "empty", text: "No reviews yet." }));
    else body.append(el("ul", { class: "list" }, rs.map((r) => el("li", {}, [el("span", { class: "rated", text: starText(r.rating) }), r.review ? el("span", { text: r.review }) : null, el("span", { class: "meta", text: r.by + " \u00b7 " + r.kind })]))));
  }
}

/* ---------- brand colors ---------- */
function drawBrand() {
  if (!BRANDS.some((b) => b[0] === U.brand)) U.brand = "green";
  document.documentElement.setAttribute("data-brand", U.brand);
  const c = $("brand-chips"); c.textContent = "";
  BRANDS.forEach((b) => c.append(el("button", { type: "button", class: "chip", "aria-pressed": String(U.brand === b[0]), on: { click: () => { U.brand = b[0]; drawBrand(); save(); } } }, [el("span", { class: "swatch", style: "background:" + b[2] }), document.createTextNode(b[1])])));
}

/* ---------- boot ---------- */
(function start() {
  const saved = load();
  if (saved && saved.v === 1) U = Object.assign(freshU(), saved);
  fillProForm(); drawBrand(); draw();
  const q = new URLSearchParams(location.search);
  const clean = () => { try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) { /* keep the address as it is */ } };
  if (q.get("reset")) {
    resetCode = q.get("reset"); U.token = null; save(); clean();
    if (current() === "account") draw(); else location.hash = "account";
    refresh(true);
  } else if (q.get("paid")) {
    const bid = q.get("paid");
    $("net").textContent = "Confirming your payment\u2026";
    pay("confirm", { booking_id: bid }).then((j) => { $("net").textContent = j.paid ? "" : "Stripe hasn't confirmed the payment yet. Tap Refresh in a moment."; if (j.paid) U.b = Object.assign(blankB(), { step: 4, last: bid }); })
      .catch((e) => { $("net").textContent = e.message; }).then(() => { clean(); return refresh(true); }).then(() => { if (U.b.step === 4) goTo("book"); });
  } else if (q.get("onboarded")) {
    U.tab = "calls";
    pay("onboard_check").catch(() => {}).then(() => { clean(); refresh(true); });
  } else { if (q.get("unpaid")) clean(); refresh(true); }
})();
