"use strict";
/* Tradio admin page. Only the account that owns Tradio can sign in here. */
const API = "https://ebzplisxjcomirbkwnpe.supabase.co/rest/v1/rpc/";
const FUNCS = "https://ebzplisxjcomirbkwnpe.supabase.co/functions/v1/";
const PUB = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVienBsaXN4amNvbWlyYmt3bnBlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg0MTg3OTQsImV4cCI6MjExMzk5NDc5NH0.4u7ZA7aSN76TKR2OGVYMKwZ-DPJLi0oQ8sHg5AyuWS0"; // public key, safe to ship
const PRICE = 40, PAYOUT = 30, KEEP = PRICE - PAYOUT;
const KEY = "tradio-admin-v1";
let token = null, D = null, tab = "overview", note = "";
const links = {};          // one-time reset links made in this visit, by account id
let asksReset = [];        // people who used "Forgot your password?"
let timed = false;         // call rooms open only near the booked time
let inbox = [];            // open messages from the Contact page
let confirmClose = "";     // account id waiting for a second tap
try { token = localStorage.getItem(KEY); } catch (e) { /* no storage: sign in each visit */ }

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
const starText = (n) => "\u2605".repeat(n) + "\u2606".repeat(5 - n);
const pill = (text, hot) => el("span", { class: "pill" + (hot ? " hot" : ""), text });
const dur = (s) => Math.floor(s / 60) + " min " + (s % 60) + " sec";
const money = (n) => "$" + Number(n).toLocaleString();
const btn = (text, fn, cls) => el("button", { type: "button", class: cls || "btn", text, on: { click: fn } });
const meta = (text) => el("span", { class: "meta", text });
function fmtSlot(iso) {
  const t = new Date(iso);
  return t.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) + ", " + t.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
function statusPill(r) {
  const label = { Unpaid: "Waiting for payment", Booked: "Booked", Awaiting: "Waiting for the homeowner's answer", Review: "Refund under review", Completed: "Completed", Refunded: "Refunded" }[r.status] || r.status;
  return pill(label, r.status === "Completed");
}
function moneyLine(r) {
  if (!r.paid) return "Not paid";
  if (r.status === "Refunded") return r.refundSent ? "Paid $" + PRICE + ", refunded on Stripe" : "Paid $" + PRICE + ", refund on its way";
  if (r.payout) return "Paid $" + PRICE + ". $" + PAYOUT + " sent to " + r.proName + ". Tradio keeps $" + KEEP;
  if (r.status === "Completed") return "Paid $" + PRICE + ". Payout of $" + PAYOUT + " on its way";
  return "Paid $" + PRICE + ", held by Tradio";
}

async function post(url, body) {
  let r;
  try { r = await fetch(url, { method: "POST", headers: { apikey: PUB, Authorization: "Bearer " + PUB, "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch (e) { throw new Error("Can't reach Tradio right now. Check your connection and try again."); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error((j && j.message) || "Something went wrong. Try again.");
  return j;
}
const rpc = (fn, args) => post(API + fn, args || {});
const pay = (action) => post(FUNCS + "pay", { action, token });
function setToken(t) { token = t; try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch (e) { /* ignore */ } }
async function load() {
  if (!token) { D = null; draw(); return; }
  try {
    const j = await rpc("state", { p_token: token });
    if (!j.me || !j.me.owner) { setToken(null); D = null; } else { D = j; asksReset = await rpc("admin_reset_requests", { p_token: token }).catch(() => asksReset); timed = await rpc("admin_settings", { p_token: token }).then((s) => !!s.timed).catch(() => timed); inbox = await rpc("admin_messages", { p_token: token }).catch(() => inbox); }
    $("net").textContent = "";
  } catch (e) { $("net").textContent = e.message; }
  draw();
}
async function settle() {
  note = "Working\u2026"; draw();
  try { const j = await pay("settle"); note = "Done. Payments confirmed: " + j.confirmed + ". Payouts sent: " + j.paidOut + ". Refunds sent: " + j.refunded + ". Waiting on tradesperson setup: " + j.waiting + ". Errors: " + j.errors + "."; }
  catch (e) { note = e.message; }
  await load();
}
async function decide(r, approve) {
  note = "Working\u2026"; draw();
  try { await rpc("owner_refund", { p_token: token, p_id: r.id, p_approve: approve }); note = approve ? "Refund approved. It is being sent to the homeowner's card." : "Refund denied. " + r.proName + " will be paid."; await pay("settle").catch(() => {}); }
  catch (e) { note = e.message; }
  await load();
}

async function makeLink(u) {
  note = "Working\u2026"; draw();
  try {
    const j = await rpc("admin_reset_code", { p_token: token, p_user: u.id });
    links[u.id] = new URL("./?reset=" + j.code + "#account", location.href).href;
    note = "Reset link made for " + u.name + ". Send it to them yourself. It works once and expires in 24 hours.";
    asksReset = asksReset.filter((x) => x.userId !== u.id);
  } catch (e) { note = e.message; }
  draw();
}
async function setClosed(u, closed) {
  confirmClose = ""; note = "Working\u2026"; draw();
  try {
    await rpc("admin_close_account", { p_token: token, p_user: u.id, p_closed: closed });
    note = closed ? u.name + "'s account is closed. Any upcoming calls were cancelled and paid ones are being refunded." : u.name + "'s account is open again.";
    if (closed) await pay("settle").catch(() => {});
  } catch (e) { note = e.message; }
  await load();
}
function personItem(u) {
  const li = el("li", {}, [el("span", { class: "who", text: u.name }),
    el("div", {}, [pill(u.role === "pro" ? "Tradesperson" : "Homeowner"), u.owner ? pill("Admin", true) : null, u.closed ? pill("Account closed", true) : null, u.trade ? pill(u.trade) : null, u.status ? pill(u.status) : null, u.role === "pro" ? pill(u.verified ? "Verified by Stripe" : "Not verified yet", !!u.verified) : null]),
    meta([u.email, u.phone, u.years ? u.years + " years" : "", u.cred, u.area, "joined " + u.joined].filter(Boolean).join(" \u00b7 "))]);
  if (links[u.id]) {
    const box = el("input", { id: "link-" + u.id, readonly: "", "aria-label": "Reset link for " + u.name }); box.value = links[u.id];
    const copied = el("span", { class: "meta" });
    li.append(el("div", { class: "callout" }, [el("p", { text: "One-time reset link. Anyone with this link can set the password, so send it only to " + u.name + "." }), box,
      el("div", { class: "row" }, [btn("Copy link", async () => { try { await navigator.clipboard.writeText(links[u.id]); copied.textContent = "Copied."; } catch (e) { box.select(); copied.textContent = "Select the link and copy it."; } }, "btn small"), copied])]));
  }
  const row = el("div", { class: "row" }, [btn(links[u.id] ? "Make a new reset link" : "Make a password reset link", () => makeLink(u), "btn alt small")]);
  if (!u.owner) {
    if (u.closed) row.append(btn("Reopen account", () => setClosed(u, false), "btn alt small"));
    else if (confirmClose === u.id) row.append(btn("Tap again to close " + u.name + "'s account", () => setClosed(u, true), "btn small"), btn("Keep it open", () => { confirmClose = ""; draw(); }, "btn alt small"));
    else row.append(btn("Close account", () => { confirmClose = u.id; draw(); }, "btn alt small"));
  }
  li.append(row);
  return li;
}

async function removeReview(r) {
  note = "Working\u2026"; draw();
  try { await rpc("admin_remove_review", { p_token: token, p_id: r.id }); note = "Review removed."; } catch (e) { note = e.message; }
  await load();
}
function fileLink(r) {
  const slot = el("div", { class: "row" });
  slot.append(btn("View attached quote", async () => {
    try { const j = await post(FUNCS + "files", { action: "link", token, booking_id: r.id }); slot.textContent = ""; slot.append(el("a", { class: "btn small", href: j.url, target: "_blank", rel: "noopener", text: "Open " + (j.name || "the quote") })); }
    catch (e) { note = e.message; draw(); }
  }, "btn alt small"));
  return slot;
}
function bookingItem(r) {
  return el("li", {}, [el("span", { class: "who", text: r.homeName + " with " + r.proName }), el("div", {}, [statusPill(r), pill(r.kind), pill(r.trade)]),
    meta(fmtSlot(r.slot) + " \u00b7 " + r.homeContact), r.what && r.what.trim() ? meta(r.what.trim()) : null,
    meta("Money: " + moneyLine(r)), r.settleError ? meta("Payment note: " + r.settleError) : null,
    r.callSecs ? meta("Call length " + dur(r.callSecs) + (r.video ? " \u00b7 video connected" : " \u00b7 video did not connect") + (r.auto ? " \u00b7 completed after 24 hours with no answer" : "")) : null,
    r.why === "pro-noshow" ? meta("The tradesperson did not join. Refunded automatically.") : null,
    r.why === "home-noshow" ? meta("The homeowner did not join. Not refunded.") : null,
    r.why === "account-closed" ? meta("Cancelled because an account on this call was closed.") : null,
    r.why === "home-cancel" ? meta("The homeowner cancelled 24 hours or more ahead. Refunded.") : null,
    r.why === "pro-cancel" ? meta("The tradesperson cancelled. Homeowner refunded.") : null,
    r.why === "late-cancel" ? meta("The homeowner cancelled less than 24 hours ahead. Not refunded, tradesperson paid.") : null,
    r.denied ? meta("You denied a refund request on this call.") : null,
    r.status === "Refunded" && r.why === "unsatisfied" ? meta("You approved a refund on this call.") : null,
    r.rating ? meta("Review: " + starText(r.rating) + (r.review ? " " + r.review : "")) : r.reviewRemoved ? meta("You removed the review on this call.") : null,
    r.quote ? meta("Quote " + money(r.quote.amount) + ", " + r.quote.state.toLowerCase()) : r.quoteAsked ? meta("Homeowner asked for a quote") : null,
    r.file ? meta("Attached: " + r.file) : null, r.file ? fileLink(r) : null,
    r.rating ? el("div", { class: "row" }, [btn("Remove this review", () => removeReview(r), "btn alt small")]) : null]);
}

function draw() {
  const body = $("admin-body"), bar = $("bar-actions");
  body.textContent = ""; bar.textContent = "";
  if (!D) {
    const email = el("input", { id: "ad-email", type: "email", autocomplete: "username" }), pass = el("input", { id: "ad-pass", type: "password", autocomplete: "current-password" });
    const le = el("label", { for: "ad-email", text: "Email" }); le.append(email);
    const lp = el("label", { for: "ad-pass", text: "Password" }); lp.append(pass);
    const msg = el("p", { class: "msg", role: "status" });
    const form = el("form", { class: "panel", novalidate: "", style: "max-width:460px" }, [le, lp, el("div", { class: "row" }, [el("button", { type: "submit", class: "btn", text: "Sign in" })]), msg]);
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); msg.textContent = "Working\u2026";
      try { const j = await rpc("admin_signin", { p_email: email.value, p_pass: pass.value }); if (j.error) throw new Error(j.error); setToken(j.token); await load(); }
      catch (err) { msg.textContent = err.message; }
    });
    body.append(el("h1", { text: "Admin sign-in" }), el("p", { class: "sub", style: "margin:0", text: "Use the email and password of the account that owns Tradio." }), form);
    return;
  }
  bar.append(meta(D.me.name), btn("Refresh", load, "btn alt small"),
    btn("Sign out", async () => { const t = token; setToken(null); D = null; note = ""; draw(); try { await rpc("signout", { p_token: t }); } catch (e) { /* signed out here anyway */ } }, "btn alt small"));

  const all = D.owner.bookings.slice().reverse(), people = D.owner.people.slice().reverse();
  const paid = all.filter((r) => r.paid), done = all.filter((r) => r.status === "Completed" && r.paid), refunded = all.filter((r) => r.status === "Refunded" && r.paid);
  const asks = all.filter((r) => r.status === "Review"), pros = people.filter((u) => u.role === "pro"), homes = people.filter((u) => u.role === "home");
  const upcoming = all.filter((r) => r.status === "Booked"), stuck = all.filter((r) => r.settleError);
  const tabs = el("div", { class: "chips" });
  [["overview", "Overview", asksReset.length], ["refunds", "Refund requests", asks.length], ["messages", "Messages", inbox.length], ["bookings", "Bookings", all.length], ["people", "People", people.length]].forEach((t) =>
    tabs.append(el("button", { type: "button", class: "chip", "aria-pressed": String(tab === t[0]), text: t[1] + (t[2] ? " (" + t[2] + ")" : ""), on: { click: () => { tab = t[0]; note = ""; draw(); } } })));
  body.append(el("h1", { text: "Tradio admin" }), tabs, el("p", { class: "msg", role: "status", style: "min-height:0", text: note }));

  if (tab === "overview") {
    const tot = el("div", { class: "totals" });
    [[money(paid.length * PRICE), "Collected from homeowners"], [money(done.length * PAYOUT), "Paid or owed to tradespeople"], [money(done.length * KEEP), "Tradio keeps, before card fees"], [money(refunded.length * PRICE), "Refunded"],
      [String(upcoming.length), "Upcoming calls"], [String(done.length), "Completed calls"], [String(asks.length), "Refund requests waiting"], [String(pros.filter((u) => u.verified).length) + " of " + pros.length, "Tradespeople verified"], [String(homes.length), "Homeowners"]]
      .forEach((t) => tot.append(el("div", {}, [el("b", { text: t[0] }), el("span", { text: t[1] })])));
    body.append(tot, el("p", { class: "meta", style: "margin:0", text: "Stripe test mode. No real money moves. Payouts and refunds run by themselves every 5 minutes." }),
      el("div", { class: "row" }, [btn("Run payouts and refunds now", settle, "btn alt small")]));
    body.append(el("h2", { text: "Call room timing" }), el("div", { class: "callout" }, [
      el("p", { text: timed ? "On. A call room opens 10 minutes before the booked time, and a no-show can be reported 10 minutes after it." : "Off, for testing. Anyone on a booking can join its room at any time, and a no-show can be reported 2 minutes after joining." }),
      btn(timed ? "Turn off for testing" : "Turn on for launch", async () => { note = "Working\u2026"; draw(); try { const s = await rpc("admin_settings", { p_token: token, p_timed: !timed }); timed = !!s.timed; note = ""; } catch (e) { note = e.message; } draw(); }, "btn alt small")]));
    body.append(el("h2", { text: "Needs your attention" }));
    const wantReset = asksReset.map((x) => Object.assign({ asked: x.asked }, people.find((u) => u.id === x.userId) || {})).filter((u) => u.id);
    const linked = people.filter((u) => links[u.id] && !wantReset.some((w) => w.id === u.id));
    if (!asks.length && !stuck.length && !wantReset.length && !linked.length && !inbox.length) body.append(el("p", { class: "empty", style: "margin:0", text: "Nothing right now." }));
    if (wantReset.length || linked.length) body.append(el("h2", { style: "font-size:20px", text: "Password reset requests" }),
      el("p", { class: "meta", style: "margin:0", text: "These people tapped \u201cForgot your password?\u201d on the site. Make a link and send it to the email shown." }),
      el("ul", { class: "list" }, wantReset.concat(linked).map((u) => { const li = personItem(u); if (u.asked) li.insertBefore(meta("Asked " + u.asked), li.children[2]); return li; })));
    if (inbox.length) body.append(el("div", { class: "callout" }, [el("p", { text: inbox.length + (inbox.length === 1 ? " message is" : " messages are") + " waiting for a reply." }), btn("Read messages", () => { tab = "messages"; draw(); }, "btn small")]));
    if (asks.length) body.append(el("div", { class: "callout" }, [el("p", { text: asks.length + (asks.length === 1 ? " refund request is" : " refund requests are") + " waiting for your decision." }), btn("Review refund requests", () => { tab = "refunds"; draw(); }, "btn small")]));
    if (stuck.length) body.append(el("ul", { class: "list" }, stuck.map((r) => el("li", {}, [el("span", { class: "who", text: r.homeName + " with " + r.proName }), meta("Payment note: " + r.settleError)]))));
    const jobs = all.filter((r) => r.quote && r.quote.state === "Accepted");
    body.append(el("h2", { text: "Jobs hired through Tradio" }), el("p", { class: "empty", style: "margin:0", text: jobs.length ? jobs.length + (jobs.length === 1 ? " accepted quote" : " accepted quotes") + " worth " + money(jobs.reduce((t, r) => t + Number(r.quote.amount), 0)) + ". Your fee on hired jobs has not been set yet." : "No accepted quotes yet. Your fee on hired jobs has not been set yet." }));
  } else if (tab === "refunds") {
    body.append(el("p", { class: "sub", style: "margin:0", text: "A homeowner who wasn't satisfied asks here. Approve to send $" + PRICE + " back to their card, or deny to pay the tradesperson." }));
    if (!asks.length) body.append(el("p", { class: "empty", style: "margin:0", text: "No refund requests waiting." }));
    else body.append(el("ul", { class: "list" }, asks.map((r) => el("li", {}, [el("span", { class: "who", text: r.homeName + " with " + r.proName }), el("div", {}, [pill("Not satisfied", true), pill(r.kind)]),
      meta("Both joined. Call length " + dur(r.callSecs) + ". " + (r.video ? "Video connected." : "Video did not connect.")), r.reason ? meta("Homeowner's reason: " + r.reason) : meta("No reason given."), meta("Money: " + moneyLine(r)),
      el("div", { class: "row" }, [btn("Approve refund of $" + PRICE, () => decide(r, true), "btn small"), btn("Deny and pay " + r.proName, () => decide(r, false), "btn alt small")])]))));
  } else if (tab === "messages") {
    body.append(el("p", { class: "sub", style: "margin:0", text: "Sent from the Contact page. Reply from your own email, then mark the message done." }));
    if (!inbox.length) body.append(el("p", { class: "empty", style: "margin:0", text: "No messages waiting." }));
    else body.append(el("ul", { class: "list" }, inbox.map((m) => el("li", {}, [el("span", { class: "who", text: m.name }),
      el("div", {}, [pill(m.member === "pro" ? "Tradesperson" : m.member === "home" ? "Homeowner" : "Not signed in")]), meta(m.email + " \u00b7 " + m.sent), el("span", { style: "white-space:pre-wrap;overflow-wrap:anywhere", text: m.body }),
      el("div", { class: "row" }, [el("a", { class: "btn small", href: "mailto:" + encodeURIComponent(m.email) + "?subject=" + encodeURIComponent("Your message to Tradio"), text: "Reply by email" }),
        btn("Mark done", async () => { note = "Working\u2026"; draw(); try { inbox = await rpc("admin_messages", { p_token: token, p_done: m.id }); note = ""; } catch (e) { note = e.message; } draw(); }, "btn alt small")])]))));
  } else if (tab === "bookings") {
    if (!all.length) body.append(el("p", { class: "empty", style: "margin:0", text: "No bookings yet." }));
    else body.append(el("ul", { class: "list" }, all.map(bookingItem)));
  } else {
    if (!people.length) body.append(el("p", { class: "empty", style: "margin:0", text: "Nobody has signed up yet." }));
    else body.append(el("p", { class: "sub", style: "margin:0", text: "Closing an account blocks sign-in and hides the profile. Records are kept for payments and taxes, and you can reopen it." }), el("ul", { class: "list" }, people.map(personItem)));
  }
}

load();
setInterval(() => { if (D && !document.querySelector("input:focus")) load(); }, 30000);
