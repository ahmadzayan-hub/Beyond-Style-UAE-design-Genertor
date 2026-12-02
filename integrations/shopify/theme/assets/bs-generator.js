(() => {
  if (customElements.get("bs-generator")) return;
  const GENERATOR_ORIGINS = new Set(["https://frontend-sigma-sable-22.vercel.app"]);
  const VERSION = 1;
  const PREFIX = "beyondstyle:embed:";
  const MIN_HEIGHT = 480;
  const MAX_HEIGHT = 2400;

  class BeyondStyleGenerator extends HTMLElement {
    connectedCallback() {
      this.disconnectResources();
      this.controller = new AbortController();
      this.startButton = this.querySelector("[data-start]");
      this.status = this.querySelector("[data-status]");
      this.mount = this.querySelector("[data-frame-mount]");
      this.standalone = this.querySelector("[data-standalone]");
      this.messageKey = "";
      this.buttonLabelKey = "startLabel";
      this.removeAttribute("aria-busy");
      if (this.mount) this.mount.hidden = true;
      if (this.standalone) {
        this.standalone.hidden = true;
        this.standalone.removeAttribute("href");
      }
      if (this.startButton) {
        this.startButton.hidden = false;
        this.startButton.disabled = false;
        this.startButton.textContent = this.dataset.startLabel || this.startButton.textContent;
      }
      if (!this.startButton || !this.status || !this.mount || this.dataset.enabled !== "true") return;
      this.syncLanguage();
      document.addEventListener("bs-locale-changed", () => this.syncLanguage(), { signal: this.controller.signal });
      try {
        const candidate = new URL(this.dataset.generatorUrl);
        if (
          !GENERATOR_ORIGINS.has(candidate.origin) ||
          candidate.username || candidate.password ||
          !["/", "/embed", "/embed/"].includes(candidate.pathname) ||
          candidate.search || candidate.hash
        ) throw new Error("Invalid studio destination");
        this.generatorOrigin = candidate.origin;
        this.embedUrl = new URL("/embed", candidate.origin);
        this.embedUrl.searchParams.set("lang", this.dataset.language === "ar" ? "ar" : "en");
        if (this.standalone) {
          this.standalone.href = new URL("/", candidate.origin).href;
          this.standalone.hidden = false;
        }
        this.announce("");
      } catch {
        this.startButton.disabled = true;
        this.announce("unavailable");
        return;
      }
      this.startButton.addEventListener("click", () => this.start(), { signal: this.controller.signal });
      window.addEventListener("message", event => this.receive(event), { signal: this.controller.signal });
    }

    disconnectedCallback() {
      this.disconnectResources();
    }

    disconnectResources() {
      if (this.controller) this.controller.abort();
      this.clearTimers();
      if (this.announcementFrame) cancelAnimationFrame(this.announcementFrame);
      if (this.frame) this.frame.remove();
      this.frame = null;
      this.channel = null;
      this.accepted = false;
    }

    clearTimers() {
      if (this.initTimer) clearInterval(this.initTimer);
      if (this.deadlineTimer) clearTimeout(this.deadlineTimer);
      this.initTimer = null;
      this.deadlineTimer = null;
    }

    syncLanguage() {
      const documentLanguage = (document.documentElement?.lang || "").toLowerCase().split("-")[0];
      const language = ["ar", "en"].includes(documentLanguage)
        ? documentLanguage : this.dataset.language === "ar" ? "ar" : "en";
      this.dataset.language = language;
      this.setAttribute("lang", language);
      this.setAttribute("dir", language === "ar" ? "rtl" : "ltr");
      const suffix = language === "ar" ? "Ar" : "En";
      for (const key of ["checking", "ready", "unavailable", "frameTitle", "startLabel", "retry"]) {
        const translated = this.dataset[key + suffix];
        if (typeof translated === "string") this.dataset[key] = translated;
      }
      if (this.startButton) this.startButton.textContent = this.dataset[this.buttonLabelKey] || "";
      if (this.embedUrl) this.embedUrl.searchParams.set("lang", language);
      this.announce(this.messageKey);
    }

    announce(key) {
      this.messageKey = key;
      if (!this.status) return;
      if (this.announcementFrame) cancelAnimationFrame(this.announcementFrame);
      this.status.textContent = "";
      this.announcementFrame = requestAnimationFrame(() => {
        if (this.status && this.isConnected) this.status.textContent = this.dataset[this.messageKey] || "";
      });
    }

    start() {
      this.clearTimers();
      if (this.frame) this.frame.remove();
      this.frame = null;
      this.accepted = false;
      this.channel = null;
      if (!window.crypto || typeof window.crypto.randomUUID !== "function") {
        this.unavailable();
        return;
      }
      this.channel = window.crypto.randomUUID();
      this.setAttribute("aria-busy", "true");
      this.startButton.disabled = true;
      this.announce("checking");
      this.mount.hidden = true;
      const frame = document.createElement("iframe");
      frame.title = this.dataset.frameTitle || "";
      frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-downloads");
      frame.setAttribute("referrerpolicy", "strict-origin");
      frame.height = "900";
      frame.src = this.embedUrl.href;
      this.frame = frame;
      let loaded = false;
      frame.addEventListener("load", () => {
        if (this.frame !== frame) return;
        if (loaded) {
          this.accepted = false;
          this.channel = window.crypto.randomUUID();
          this.mount.hidden = true;
          this.setAttribute("aria-busy", "true");
          this.startButton.hidden = false;
          this.startButton.disabled = true;
          this.announce("checking");
          this.beginHandshakeTimers();
        }
        loaded = true;
        this.sendInit();
      }, { signal: this.controller.signal });
      this.mount.append(frame);
      this.beginHandshakeTimers();
    }

    beginHandshakeTimers() {
      this.clearTimers();
      this.initTimer = setInterval(() => this.sendInit(), 400);
      this.deadlineTimer = setTimeout(() => this.unavailable(), 30000);
    }

    sendInit() {
      if (!this.frame || !this.frame.contentWindow || !this.channel || this.accepted) return;
      this.frame.contentWindow.postMessage(
        { type: PREFIX + "init", version: VERSION, channel: this.channel },
        this.generatorOrigin
      );
    }

    receive(event) {
      if (!this.frame || event.source !== this.frame.contentWindow || event.origin !== this.generatorOrigin) return;
      const data = event.data;
      if (!data || typeof data !== "object" || data.version !== VERSION || data.channel !== this.channel) return;
      if (data.type === PREFIX + "ready") {
        this.accepted = true;
        this.clearTimers();
        this.mount.hidden = false;
        this.removeAttribute("aria-busy");
        this.startButton.hidden = true;
        this.announce("ready");
      } else if (data.type === PREFIX + "unavailable") {
        this.unavailable();
      } else if (
        data.type === PREFIX + "height" &&
        Number.isInteger(data.height) &&
        data.height >= MIN_HEIGHT &&
        data.height <= MAX_HEIGHT
      ) {
        this.frame.height = String(data.height);
      }
    }

    unavailable() {
      this.clearTimers();
      this.accepted = false;
      this.channel = null;
      if (this.frame) this.frame.remove();
      this.frame = null;
      if (this.mount) this.mount.hidden = true;
      this.removeAttribute("aria-busy");
      if (this.startButton) {
        this.startButton.disabled = false;
        this.startButton.hidden = false;
        this.buttonLabelKey = "retry";
        this.startButton.textContent = this.dataset.retry || "";
      }
      this.announce("unavailable");
    }
  }

  customElements.define("bs-generator", BeyondStyleGenerator);
})();
