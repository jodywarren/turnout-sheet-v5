/* Turnout Sheet: Cloudflare Turnstile client. Public site key only.
   Supabase Auth must validate every token server-side. */
(() => {
  "use strict";
  const SITE_KEY = "0x4AAAAAAHNxXHQVuaIxqjP3";
  const API = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  let loading = null;
  function load() {
    if (typeof window.turnstile?.render === "function") return Promise.resolve(window.turnstile);
    if (loading) return loading;
    loading = new Promise((resolve,reject) => {
      const script = document.createElement("script");
      script.src = API;
      script.async = true;
      let finished = false;
      const done = (ok) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        script.onload = script.onerror = null;
        if (ok && typeof window.turnstile?.render === "function") resolve(window.turnstile);
        else { script.remove(); reject(new Error("Security check unavailable")); }
      };
      const timer = setTimeout(() => done(false),20000);
      script.onload = () => done(true);
      script.onerror = () => done(false);
      document.head.append(script);
    }).catch(e => { loading = null; throw e; });
    return loading;
  }
  function create(root) {
    const widget = root.querySelector("[data-captcha-widget]");
    const status = root.querySelector("[data-captcha-status]");
    const retry = root.querySelector("[data-captcha-retry]");
    let visible = false, epoch = 0, widgetId = null, api = null;
    let token = "", issuedAt = 0;
    const clear = () => { token = ""; issuedAt = 0; };
    function say(message, error=false, pending=false) {
      status.textContent = message;
      status.className = pending ? "muted" : error ? "notice error" : "notice";
      retry.hidden = !error;
    }
    function remove() {
      ++epoch; clear();
      if (api && widgetId !== null) {
        try { api.remove(widgetId); } catch {}
      }
      widgetId = null;
      widget.replaceChildren();
    }
    async function mount() {
      const version = ++epoch;
      clear(); say("Checking that you are human…",false,true);
      retry.hidden = true;
      try {
        api = await load();
        if (!visible || version !== epoch) return;
        const live = () => visible && version === epoch;
        widgetId = api.render(widget,{
          sitekey:SITE_KEY,
          theme:"auto",
          size:"flexible",
          appearance:"always",
          "response-field":false,
          retry:"auto",
          "refresh-expired":"auto",
          callback:value => {
            if (!live()) return;
            if (typeof value !== "string" || !value || value.length > 2048) {
              clear(); say("Security check failed. Try again.",true); return;
            }
            token = value; issuedAt = Date.now();
            say("Security check complete.");
          },
          "expired-callback":() => {
            if (!live()) return;
            clear(); say("Security check expired. Complete it again.",true);
          },
          "error-callback":() => {
            if (live()) { clear(); say("Security check unavailable. Check your connection and try again.",true); }
          },
          "timeout-callback":() => {
            if (live()) { clear(); say("Security check timed out. Try again.",true); }
          },
          "unsupported-callback":() => {
            if (live()) { clear(); say("This browser cannot run the security check. Use an updated browser.",true); }
          }
        });
        if (typeof widgetId !== "string" || !widgetId) throw new Error("Widget unavailable");
      } catch {
        if (visible && version === epoch) {
          remove(); say("Security check unavailable. Check your connection and try again.",true);
        }
      }
    }
    function show() {
      if (visible) return;
      visible = true; root.hidden = false; void mount();
    }
    function hide() {
      if (!visible) return;
      visible = false; root.hidden = true; remove();
    }
    function reset() {
      if (!visible) return;
      remove(); void mount();
    }
    function take() {
      if (!visible || !token) return null;
      if (Date.now()-issuedAt >= 290000 || Date.now()<issuedAt) {
        reset(); return null;
      }
      const value = token;
      clear(); say("Checking sign-in…",false,true); retry.hidden = true;
      return value;
    }
    retry.addEventListener("click",reset);
    return {show,hide,reset,take};
  }
  window.TurnoutCaptcha = {create};
})();
