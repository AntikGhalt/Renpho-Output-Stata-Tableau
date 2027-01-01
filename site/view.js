/* Phone view or computer view, on a phone. Runs first, before the page is drawn, and writes the width that the page asks for.
   The computer view has its own address (?view=computer) and asks for 980 pixels, like any site made for computers: the browser
   then shows the whole width by itself. Its own address matters: on the same address Chrome may bring back the zoom of the other view.
   A phone opens the phone view, unless its owner chose the other one with the button at the top right.
   When Chrome's setting "Desktop site" is on, Chrome makes every page about 980 pixels wide. Only then the phone view is this same
   page in a frame as wide as the phone, drawn as large as the screen. */
(() => {
  const VERSION = 5;
  const root = document.documentElement, framed = top !== self && !!frameElement?.dataset.view, path = top === self || framed ? top.location.pathname : location.pathname;
  const short = Math.min(screen.width, screen.height), touch = navigator.maxTouchPoints > 0 && matchMedia("(any-pointer: coarse)").matches;
  const computer = !framed && touch && new URLSearchParams(location.search).get("view") === "computer";
  const ask = content => document.write(`<meta name="viewport" content="${content}">`);
  ask(computer ? "width=980" : "width=device-width, initial-scale=1");
  // 980 is the width of Chrome's computer page: with it, a phone is recognised even if the browser hides the size of its screen.
  if (!framed && !(touch && (short < 600 || root.clientWidth === 980))) return;
  let chosen = null;
  try { chosen = localStorage.getItem("screenview"); } catch { /* storage is off: the phone view */ }
  if (!framed && !computer && chosen === "computer") { root.classList.add("shell"); location.replace(path + "?view=computer"); return; }

  addEventListener("DOMContentLoaded", () => {
    const b = document.getElementById("viewswitch");
    if (!b) return;
    b.hidden = false;
    b.lastElementChild.textContent = computer ? "Phone" : "Computer";
    b.title = computer ? "Phone view" : "Computer view";
    b.querySelector("path").setAttribute("d", computer ? "M5 1.5h6a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM7.3 12.3h1.4" : "M2 2.5h12v8.5H2zM8 11v3M5 14h6");
    b.onclick = () => {
      try { localStorage.setItem("screenview", computer ? "phone" : "computer"); } catch { /* the address is enough for now */ }
      top.location.replace(computer ? path : path + "?view=computer");
    };
  });
  if (framed) return;
  if (computer) {
    root.classList.add("computer");
    // For now: what this phone does, in one line, to find faults from a screenshot. Remove it when the computer view is confirmed.
    addEventListener("load", () => {
      const line = document.createElement("p"), v = visualViewport, r = Math.round;
      line.id = "viewcheck"; document.querySelector("header").append(line);
      const tell = () => { line.textContent = `Check ${VERSION}: screen ${screen.width}×${screen.height}, page ${root.clientWidth}×${root.clientHeight}, window ${innerWidth}, visible ${r(v.width)}×${r(v.height)}, zoom ${v.scale.toFixed(2)}, dots ${devicePixelRatio}`; };
      tell(); setInterval(tell, 1000);
      setTimeout(() => root.classList.toggle("near", v.width < root.clientWidth * .9), 300);      // opened enlarged: the button goes to the left, where it can be seen
    });
    return;
  }

  const lying = () => matchMedia("(orientation: landscape)").matches;
  const phone = () => { const [a, b] = short < 600 ? [short, Math.max(screen.width, screen.height)] : [412, 892]; return lying() ? b : a; };
  let frame = null, widest = 0, layout = 0, side = null;
  // The frame is as wide as what is seen on the screen, whatever the zoom. Zooming in afterwards does not change it; zooming further out does.
  const fit = () => {
    const seen = visualViewport, now = lying(), all = root.clientWidth, w = phone();
    if (now !== side || all !== layout) { side = now; layout = all; widest = 0; }
    widest = Math.max(widest, seen.width);
    frame.style.cssText = `width:${w}px;height:${w * seen.height / seen.width}px;transform:scale(${widest / w})`;
  };
  const show = () => {
    if (frame || root.clientWidth <= phone() * 1.1) return;      // the usual case: the page is as wide as the phone
    root.classList.add("shell");
    frame = document.createElement("iframe");
    frame.title = document.title; frame.allow = "fullscreen"; frame.dataset.view = "phone"; frame.src = "./?view=frame";
    fit();
    addEventListener("resize", () => { widest = 0; fit(); });
    const check = () => { if (visualViewport.width > widest + 1 || root.clientWidth !== layout || lying() !== side) fit(); };
    visualViewport.addEventListener("resize", check); setInterval(check, 400);      // the timer: a real phone may change the zoom without telling
    const put = () => document.body.replaceChildren(frame);
    if (document.readyState === "loading") addEventListener("DOMContentLoaded", put); else put();
  };
  show();
  addEventListener("load", show);      // again: the browser may settle the width of the page late
})();
