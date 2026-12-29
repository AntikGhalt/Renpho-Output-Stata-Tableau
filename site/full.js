/* Full screen: one dashboard at a time, with buttons to the ones before and after. */
import { $, el, s } from "./lib.js";

const CARDS = [["weightcard", true], ["bulkcard", true], ["tapecard", false], ["comparecard", false]];   // true: keep the period slider
let now = -1, redraw = () => {}, back = null;

/* On a wide screen the body stands beside its controls. */
export const beside = () => now >= 0 && matchMedia("(min-width: 900px)").matches;
/* Height for a chart: what is left on the screen in full screen, its normal height otherwise. */
export function room(host, normal) {
  const card = host.closest(".full");
  if (!card) return normal;
  if (host.id === "figure" && beside()) return card.clientHeight - 24;   // the controls are next to the body, not above it
  host.style.display = "none";
  const used = Math.max(...[...card.children].map(c => c.getBoundingClientRect().bottom)) - card.getBoundingClientRect().top + card.scrollTop;
  host.style.display = "";
  return Math.max(Math.min(normal, 240), Math.floor(card.clientHeight - used - 26));
}
export const icon = d => s("svg", { viewBox: "0 0 16 16", width: 16, height: 16, "aria-hidden": true }, s("path", { d, fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round" }));
const cards = () => CARDS.filter(([id]) => $(id).offsetParent || $(id).classList.contains("full") || !$(id).closest("[hidden]"));

function show(i) {
  const list = cards(), first = now < 0;
  for (const node of document.querySelectorAll(".full, .fullperiod")) node.classList.remove("full", "fullperiod");
  now = (i + list.length) % list.length;
  const [id, period] = list[now], card = $(id);
  document.body.classList.add("isfull");
  $("fullbar").hidden = false;
  $("fullname").textContent = `${now + 1} of ${list.length}`;
  if (period) $("periodcard").classList.add("fullperiod");
  card.classList.add("full");
  const fit = () => { card.style.bottom = `${$("fullbar").offsetHeight + (period ? $("periodcard").offsetHeight : 0)}px`; $("periodcard").style.bottom = `${$("fullbar").offsetHeight}px`; };
  fit();
  if (first) {                                      // where the browser can, hide its own bars too
    document.documentElement.requestFullscreen?.().catch(() => {});
    $("fullnext").focus({ focusVisible: false });
  }
  redraw(); fit();
  card.scrollTop = id === "weightcard" ? card.scrollHeight : 0;   // on a phone the chart is under the buttons
}
function leave() {
  if (now < 0) return;
  const card = $(cards()[now][0]);
  now = -1;
  for (const node of document.querySelectorAll(".full, .fullperiod")) { node.classList.remove("full", "fullperiod"); node.style.bottom = ""; }
  for (const id of ["periodcard", ...CARDS.map(c => c[0])]) $(id).style.bottom = "";
  document.body.classList.remove("isfull");
  $("fullbar").hidden = true;
  if (document.fullscreenElement) document.exitFullscreen();
  redraw();
  card.scrollIntoView({ block: "center" });
  back?.focus({ preventScroll: true, focusVisible: false });
}

export function makeFull(draw) {
  redraw = draw;
  for (const [id] of CARDS) {
    const b = el("button", { type: "button", class: "expand", title: "Full screen", "aria-label": "Full screen" }, icon("M6 2H2v4M10 2h4v4M6 14H2v-4M10 14h4v-4"));
    b.onclick = () => { back = b; show(cards().findIndex(c => c[0] === id)); };
    $(id).append(b);
  }
  $("fullprev").onclick = () => show(now - 1);
  $("fullnext").onclick = () => show(now + 1);
  $("fullexit").replaceChildren(icon("M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4"));
  $("fullexit").onclick = leave;
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) leave(); });
  addEventListener("keydown", e => { if (e.key === "Escape" && now >= 0) leave(); });
}
