// Runs before TradingView's own scripts (document_start), so this listener sees events first.
// TradingView listens to every key press on the page for its shortcuts (typing a letter opens its
// symbol search) and handles mouse presses itself, which kept text boxes in the Zone Agent panel
// from receiving typing or focus. Events coming from the panel are stopped here, before
// TradingView sees them; the panel handles the few it needs through window.__zaEvent.
(() => {
  if (window.__zaGuard) return;
  window.__zaGuard = true;
  const mine = (e) => e.target && e.target.id === "zone-agent-host";
  const TYPES = ["keydown", "keyup", "keypress", "mousedown", "pointerdown", "touchstart", "wheel", "paste", "copy", "cut", "contextmenu"];
  for (const t of TYPES) {
    window.addEventListener(t, (e) => {
      if (!mine(e)) return;
      e.stopImmediatePropagation();
      if (window.__zaEvent) window.__zaEvent(e);
    }, { capture: true, passive: t === "wheel" || t === "touchstart" });
  }
})();
