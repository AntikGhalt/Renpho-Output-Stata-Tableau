/* Phone view or computer view, on a phone. Runs before the page is drawn.
   A phone opens the phone view, unless its owner chose the other one with the button at the top right.
   When Chrome's setting "Desktop site" is on, Chrome ignores the width that the page asks for and gives it about 980 pixels.
   The phone view is then this same page in a frame as wide as the phone, enlarged to fill the screen. */
(() => {
  const root = document.documentElement, framed = top !== self && new URLSearchParams(location.search).get("view") === "phone";
  const short = Math.min(screen.width, screen.height), touch = matchMedia("(pointer: coarse)").matches;
  let chosen = null;
  try { chosen = localStorage.getItem("view"); } catch { /* storage is off: the phone view */ }
  const computer = !framed && chosen === "computer";
  // 980 is the width of Chrome's computer page: with it, a phone is recognised even if the browser hides the size of its screen.
  if (!framed && !(touch && (short < 600 || root.clientWidth === 980 || computer))) return;
  addEventListener("DOMContentLoaded", () => {
    const b = document.getElementById("viewswitch");
    if (!b) return;
    b.hidden = false;
    b.lastElementChild.textContent = computer ? "Phone view" : "Computer view";
    b.querySelector("path").setAttribute("d", computer ? "M5 1.5h6a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM7.3 12.3h1.4" : "M2 2.5h12v8.5H2zM8 11v3M5 14h6");
    b.onclick = () => {
      try { localStorage.setItem("view", computer ? "phone" : "computer"); } catch { return; }
      top.location.replace(top.location.pathname);      // not reload(): it would keep the old zoom
    };
  });
  if (framed) return;
  const width = () => { const [a, b] = short < 600 ? [short, Math.max(screen.width, screen.height)] : [412, 892]; return matchMedia("(orientation: landscape)").matches ? b : a; };
  if (computer) {
    root.classList.add("computer");
    if (root.clientWidth < 900) document.querySelector("meta[name=viewport]").content = `width=980, initial-scale=${(width() / 980).toFixed(3)}`;      // the whole width is on the screen
    return;
  }
  if (root.clientWidth < width() * 1.1) return;      // the usual case: the page is as wide as the phone
  root.classList.add("shell");
  const frame = document.createElement("iframe");
  frame.title = document.title; frame.allow = "fullscreen"; frame.src = "./?view=phone";
  const fit = () => {
    const w = width(), scale = root.clientWidth / w;
    frame.style.cssText = `width:${w}px;height:${innerHeight / scale}px;transform:scale(${scale})`;
  };
  fit(); addEventListener("resize", fit);
  addEventListener("DOMContentLoaded", () => document.body.replaceChildren(frame));
})();
