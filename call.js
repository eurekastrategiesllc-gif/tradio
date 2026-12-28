"use strict";
/* Browser-to-browser video for one booking.
   The two phones find each other by swapping connection details through the database:
   the homeowner's phone makes an offer, the tradesperson's phone answers it.
   env: { PC, role: "home" | "pro", local: MediaStream | null, send(fn, args) -> Promise, onState(state), onRemote(stream, track) } */
function createCall(env) {
  const ICE = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };
  const C = { pc: null, gen: 0, handled: -1, wantSeen: -1, tries: 0, busy: false, timer: 0, watchdog: 0, stopped: false, state: "starting" };

  function set(s) { if (C.stopped) return; C.state = s; env.onState(s); }
  function closePc() {
    clearTimeout(C.watchdog);
    if (!C.pc) return;
    const old = C.pc; C.pc = null;
    old.ontrack = null; old.onconnectionstatechange = null;
    try { old.close(); } catch (e) { /* already closed */ }
  }
  function newPc() {
    closePc();
    const pc = new env.PC(ICE);
    C.pc = pc;
    if (env.local) env.local.getTracks().forEach((t) => pc.addTrack(t, env.local));
    else { pc.addTransceiver("audio", { direction: "recvonly" }); pc.addTransceiver("video", { direction: "recvonly" }); }
    pc.ontrack = (e) => { if (pc === C.pc) env.onRemote(e.streams && e.streams[0] ? e.streams[0] : null, e.track); };
    pc.onconnectionstatechange = () => {
      if (pc !== C.pc) return;
      const s = pc.connectionState;
      if (s === "connected") { clearTimeout(C.watchdog); C.tries = 0; set("connected"); env.send("call_connected", {}).catch(() => {}); }
      else if (s === "failed") again();
      else if (s === "disconnected") {
        set("reconnecting");
        clearTimeout(C.watchdog);
        C.watchdog = setTimeout(() => { if (pc === C.pc && pc.connectionState !== "connected") again(); }, 7000);
      }
    };
    C.watchdog = setTimeout(() => { if (pc === C.pc && pc.connectionState !== "connected") again(); }, 25000);
    return pc;
  }
  /* Wait until the phone has listed the ways it can be reached, or 4 seconds, whichever is first. */
  function gathered(pc) {
    return new Promise((res) => {
      if (pc.iceGatheringState === "complete") { res(); return; }
      const t = setTimeout(done, 4000);
      function check() { if (pc.iceGatheringState === "complete") done(); }
      function done() { clearTimeout(t); pc.removeEventListener("icegatheringstatechange", check); res(); }
      pc.addEventListener("icegatheringstatechange", check);
    });
  }
  async function offer() {
    if (C.stopped) return;
    set("connecting");
    const pc = newPc();
    try {
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      if (pc !== C.pc || C.stopped) return;
      const r = await env.send("signal_set", { p_kind: "offer", p_sdp: pc.localDescription.sdp, p_gen: 0 });
      C.gen = r.gen;
    } catch (e) { if (pc === C.pc) again(); }
  }
  function again() {
    if (C.stopped) return;
    C.tries++;
    if (C.tries > 4) { closePc(); set("failed"); return; }
    if (env.role === "home") offer();
    else { closePc(); set("connecting"); env.send("signal_set", { p_kind: "want", p_sdp: "", p_gen: 0 }).catch(() => {}); }
  }
  async function poll() {
    if (C.stopped || C.busy) return;
    C.busy = true;
    try {
      const s = await env.send("signal_get", {});
      if (C.stopped) { C.busy = false; return; }
      if (env.role === "home") {
        if (C.wantSeen < 0) C.wantSeen = s.want;
        if (s.want > C.wantSeen) { C.wantSeen = s.want; C.tries = 0; await offer(); }
        else if (s.answer && s.gen === C.gen && C.pc && C.pc.signalingState === "have-local-offer") await C.pc.setRemoteDescription({ type: "answer", sdp: s.answer });
      } else if (C.handled < 0) {
        // Just arrived (or reloaded): ignore anything older and ask the homeowner's phone for a fresh offer.
        C.handled = s.gen;
        set("connecting");
        await env.send("signal_set", { p_kind: "want", p_sdp: "", p_gen: 0 });
      } else if (s.offer && s.gen > C.handled) {
        C.handled = s.gen;
        set("connecting");
        const pc = newPc();
        await pc.setRemoteDescription({ type: "offer", sdp: s.offer });
        await pc.setLocalDescription(await pc.createAnswer());
        await gathered(pc);
        if (pc === C.pc && !C.stopped) await env.send("signal_set", { p_kind: "answer", p_sdp: pc.localDescription.sdp, p_gen: s.gen });
      }
    } catch (e) { /* network hiccup: the next tick tries again */ }
    C.busy = false;
  }
  return {
    start() { C.timer = setInterval(poll, 1500); if (env.role === "home") offer(); else poll(); },
    stop() { C.stopped = true; clearInterval(C.timer); closePc(); },
    retry() { C.tries = 0; if (env.role === "home") offer(); else { C.tries = -1; again(); } },
    get state() { return C.state; }
  };
}
if (typeof module !== "undefined") module.exports = { createCall };
