/* Full screen: one dashboard at a time, with buttons to the ones before and after. */
import { $, el, s } from "./lib.js";

const CARDS = [["weightcard", true], ["bulkcard", true], ["tapecard", false], ["comparecard", false]];   // true: keep the period slider
const CHARTS = { weightcard: "weight", bulkcard: "periods", tapecard: "part", comparecard: "years" };
const outer = top !== self && new URLSearchParams(location.search).get("view") === "phone" ? parent.document : document;   // in the framed phone view (view.js) the page around it goes full screen
let now = -1, redraw = () => {}, back = null, lying = false, entered = 0;

/* A phone lying down, and any phone. There the chart gets the screen, and everything else scrolls with it. */
export const short = () => matchMedia("(max-height: 520px) and (min-width: 600px)").matches;
const small = () => short() || matchMedia("(max-width: 640px)").matches;
/* On a wide screen the body stands beside its controls. */
export const beside = () => now >= 0 && (short() || matchMedia("(min-width: 900px)").matches);
/* Height for a chart: what is left on the screen in full screen, its normal height otherwise. */
export function room(host, normal) {
  const card = host.closest(".full");
  if (!card) return short() ? Math.min(normal, Math.max(220, document.documentElement.clientHeight - 24)) : normal;
  if (host.id === "figure" && beside()) return card.clientHeight - (short() ? 8 : 24);   // the controls are next to the body, not above it
  if (small() && host.id !== "figure") return short() ? card.clientHeight - 8 : Math.max(280, Math.min(host.clientWidth, card.clientHeight - (card.contains($("periodcard")) ? $("periodcard").offsetHeight : 90) - 12));   // upright: no higher than wide
  const seen = card.scrollTop;                      // hiding the chart to measure must not move the screen
  host.style.display = "none";
  const used = Math.max(...[...card.children].map(c => c.getBoundingClientRect().bottom)) - card.getBoundingClientRect().top + card.scrollTop;
  host.style.display = ""; card.scrollTop = seen;
  return Math.max(host.id === "figure" ? small() ? 400 : 0 : Math.min(normal, 240), Math.floor(card.clientHeight - used - 26));
}
export const icon = d => s("svg", { viewBox: "0 0 16 16", width: 16, height: 16, "aria-hidden": true }, s("path", { d, fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round" }));
const cards = () => CARDS.filter(([id]) => $(id).offsetParent || $(id).classList.contains("full") || !$(id).closest("[hidden]"));

function show(i) {
  const list = cards(), first = now < 0;
  for (const node of document.querySelectorAll(".full, .fullperiod")) node.classList.remove("full", "fullperiod");
  now = (i + list.length) % list.length;
  const [id] = list[now], card = $(id);
  document.body.classList.add("isfull");
  $("fullbar").hidden = false;
  $("fullname").textContent = `${now + 1} of ${list.length}`;
  card.classList.add("full");
  fit();
  if (first) {                                      // where the browser can, hide its own bars too
    // Where it cannot, full screen stays in the page and the back button leaves it.
    const inPage = () => { if (now >= 0) { history.scrollRestoration = "manual"; history.pushState({ full: true }, ""); } };
    if (outer.documentElement.requestFullscreen) outer.documentElement.requestFullscreen().catch(inPage); else inPage();
    $("fullnext").focus({ preventScroll: true, focusVisible: false });
  }
  redraw(); fit();
  aim(); lying = short();
}
/* The period slider stands under the chart: fixed on a large screen, part of the page on a phone. */
function fit() {
  const [id, period] = cards()[now], card = $(id), slider = $("periodcard"), bar = $("fullbar"), fixed = period && !small();
  slider.classList.toggle("fullperiod", fixed); slider.classList.toggle("inside", period && !fixed);
  if (period && !fixed) { if (slider.parentNode !== card) card.append(slider); } else home();
  card.style.right = short() ? `${bar.offsetWidth}px` : "";
  card.style.bottom = short() ? "0px" : `${bar.offsetHeight + (fixed ? slider.offsetHeight : 0)}px`;
  slider.style.bottom = fixed ? `${bar.offsetHeight}px` : "";
}
const home = () => { if ($("periodcard").previousElementSibling !== $("weightcard")) $("weightcard").after($("periodcard")); };
/* On a phone the chart is under the buttons, so go to it. */
function aim() {
  const id = cards()[now][0], card = $(id), chart = $(CHARTS[id]);
  card.scrollTop = small() && chart.getClientRects().length ? chart.getBoundingClientRect().top - card.getBoundingClientRect().top + card.scrollTop - 4 : 0;
}
function leave() {
  if (now < 0) return;
  const card = $(cards()[now][0]);
  now = -1;
  for (const node of document.querySelectorAll(".full, .fullperiod")) { node.classList.remove("full", "fullperiod"); node.style.bottom = ""; }
  for (const id of ["periodcard", ...CARDS.map(c => c[0])]) $(id).style.bottom = $(id).style.right = "";
  $("periodcard").classList.remove("inside"); home();
  document.body.classList.remove("isfull");
  $("fullbar").hidden = true;
  if (outer.fullscreenElement) outer.exitFullscreen();
  if (history.state?.full) history.back();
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
  const name = (id, text, d) => $(id).replaceChildren(icon(d), el("span", {}, text));
  name("fullprev", "Previous", "M10 3L5 8l5 5"); name("fullnext", "Next", "M6 3l5 5-5 5");
  $("fullprev").onclick = () => show(now - 1);
  $("fullnext").onclick = () => show(now + 1);
  $("fullexit").replaceChildren(icon("M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4"));
  $("fullexit").onclick = leave;
  outer.addEventListener("fullscreenchange", () => { if (!outer.fullscreenElement) leave(); else entered = performance.now(); });
  addEventListener("popstate", () => { leave(); history.scrollRestoration = "auto"; });
  if (history.state?.full) history.replaceState(null, "");      // the page was loaded again
  addEventListener("resize", () => { if (now >= 0) { fit(); requestAnimationFrame(() => { if (now >= 0 && small() && (short() !== lying || performance.now() - entered < 1000)) aim(); lying = short(); }); } });
  addEventListener("keydown", e => { if (e.key === "Escape" && now >= 0) leave(); });
}
