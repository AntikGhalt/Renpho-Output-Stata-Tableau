/* Phone view or computer view, on a phone. Runs before the page is drawn.
   A phone opens the phone view, unless its owner chose the other one with the button at the top right.
   The browser is never asked for another width or zoom: it may ignore that, or keep an old zoom. Instead the page is shown
   in a frame of the right width, drawn as large as the screen. A frame is needed for the computer view, and for the phone
   view when Chrome's setting "Desktop site" is on, because Chrome then makes every page about 980 pixels wide. */
(() => {
  const root = document.documentElement, framed = frameElement?.dataset.view;      // told by the page around it, not by the address: the browser may bring back an old address
  const short = Math.min(screen.width, screen.height), touch = navigator.maxTouchPoints > 0 && matchMedia("(any-pointer: coarse)").matches;
  let chosen = null;
  try { chosen = localStorage.getItem("screenview"); } catch { /* storage is off: the phone view */ }
  const computer = framed ? framed === "computer" : chosen === "computer";
  // 980 is the width of Chrome's computer page: with it, a phone is recognised even if the browser hides the size of its screen.
  if (!framed && !(touch && (short < 600 || root.clientWidth === 980))) return;
  addEventListener("DOMContentLoaded", () => {
    const b = document.getElementById("viewswitch");
    if (!b) return;
    b.hidden = false;
    b.lastElementChild.textContent = computer ? "Phone" : "Computer";
    b.title = computer ? "Phone view" : "Computer view";
    b.querySelector("path").setAttribute("d", computer ? "M5 1.5h6a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM7.3 12.3h1.4" : "M2 2.5h12v8.5H2zM8 11v3M5 14h6");
    b.onclick = () => {
      try { localStorage.setItem("screenview", computer ? "phone" : "computer"); } catch { return; }
      top.location.replace(top.location.pathname);
    };
  });
  if (framed) { if (computer) root.classList.add("computer"); return; }

  const lying = () => matchMedia("(orientation: landscape)").matches;
  const phone = () => { const [a, b] = short < 600 ? [short, Math.max(screen.width, screen.height)] : [412, 892]; return lying() ? b : a; };
  let frame = null, widest = 0, layout = 0, side = null;
  // The frame is as wide as what is seen on the screen, whatever the zoom. Zooming in afterwards does not change it; zooming further out does.
  const fit = () => {
    const seen = visualViewport, now = lying(), all = root.clientWidth;
    if (now !== side || all !== layout) { side = now; layout = all; widest = 0; }
    widest = Math.max(widest, seen.width);
    const w = computer ? (now ? 1280 : 980) : phone();
    frame.style.cssText = `width:${w}px;height:${w * seen.height / seen.width}px;transform:scale(${widest / w})`;
  };
  const show = () => {
    if (frame || !(computer || root.clientWidth > phone() * 1.1)) return;      // the usual case: the page is as wide as the phone
    root.classList.add("shell");
    frame = document.createElement("iframe");
    frame.title = document.title; frame.allow = "fullscreen"; frame.dataset.view = computer ? "computer" : "phone"; frame.src = "./?view=frame";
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
