const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../theme/assets/bs-generator.js"), "utf8");
const GENERATOR = "https://frontend-sigma-sable-22.vercel.app";
const PREFIX = "beyondstyle:embed:";
const localeFiles = Object.fromEntries(["en", "ar"].map((lang) => [
  lang, JSON.parse(fs.readFileSync(path.join(__dirname, `../locales/${lang}.runtime.json`), "utf8")),
]));
const copy = localeFiles.en.bs_generator;

// Only browser scheduling and DOM primitives are substituted. Every state
// transition and message check below executes the shipped theme asset.
class Clock {
  now = 0;
  nextId = 1;
  jobs = new Map();

  schedule(kind, callback, delay) {
    const id = this.nextId++;
    this.jobs.set(id, { kind, callback, delay, due: this.now + delay });
    return id;
  }

  clear(id) { this.jobs.delete(id); }

  count(kind) { return [...this.jobs.values()].filter((job) => job.kind === kind).length; }

  advance(milliseconds) {
    const target = this.now + milliseconds;
    let calls = 0;
    while (true) {
      const next = [...this.jobs.entries()].filter(([, job]) => job.due <= target)
        .sort((a, b) => a[1].due - b[1].due || a[0] - b[0])[0];
      if (!next) break;
      assert.ok(++calls < 10_000, "timer loop must remain bounded");
      const [id, job] = next;
      this.now = job.due;
      if (job.kind === "interval") job.due += job.delay;
      else this.jobs.delete(id);
      job.callback();
    }
    this.now = target;
  }
}

class EventTargetStub {
  listeners = new Map();

  addEventListener(type, callback, options = {}) {
    if (options.signal?.aborted) return;
    const callbacks = this.listeners.get(type) || new Set();
    callbacks.add(callback);
    this.listeners.set(type, callbacks);
    options.signal?.addEventListener("abort", () => callbacks.delete(callback), { once: true });
  }

  emit(type, event = {}) {
    for (const callback of [...(this.listeners.get(type) || [])]) callback(event);
  }

  listenerCount(type) { return this.listeners.get(type)?.size || 0; }
}

class ElementStub extends EventTargetStub {
  dataset = {};
  attributes = new Map();
  nodes = new Map();
  children = [];
  hidden = false;
  disabled = false;
  textContent = "";
  isConnected = true;
  parentNode = null;

  querySelector(selector) { return this.nodes.get(selector) || null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  set href(value) { this.setAttribute("href", value); }
  get href() { return this.getAttribute("href") || ""; }

  append(element) {
    element.parentNode = this;
    element.isConnected = this.isConnected;
    this.children.push(element);
  }

  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter((child) => child !== this);
    }
    this.parentNode = null;
    this.isConnected = false;
  }

  click() { if (!this.disabled && !this.hidden) this.emit("click"); }
}

function fixture({
  enabled = true, url = `${GENERATOR}/embed`, language = "ar",
  documentLanguage = language, translated = false,
} = {}) {
  const clock = new Clock();
  const window = new EventTargetStub();
  const registry = new Map();
  const frames = [];
  let nonceNumber = 0;
  window.crypto = {
    randomUUID: () => `00000000-0000-4000-8000-${String(++nonceNumber).padStart(12, "0")}`,
  };
  const forbidden = () => { throw new Error("The theme parent must not access storage or make API/cart requests"); };
  window.fetch = forbidden;
  Object.defineProperty(window, "sessionStorage", { get: forbidden });
  Object.defineProperty(window, "localStorage", { get: forbidden });
  const document = new EventTargetStub();
  document.documentElement = { lang: documentLanguage };
  document.createElement = (tag) => {
      assert.equal(tag, "iframe", "the parent creates only its customer frame");
      const frame = new ElementStub();
      frame.sent = [];
      frame.contentWindow = {
        postMessage(message, targetOrigin) {
          frame.sent.push({ data: JSON.parse(JSON.stringify(message)), targetOrigin });
        },
      };
      frames.push(frame);
      return frame;
  };
  Object.defineProperty(document, "cookie", { get: forbidden, set: forbidden });
  const context = vm.createContext({
    window, document, URL, AbortController, HTMLElement: ElementStub,
    customElements: { get: (name) => registry.get(name), define: (name, klass) => registry.set(name, klass) },
    setInterval: (callback, delay) => clock.schedule("interval", callback, delay),
    clearInterval: (id) => clock.clear(id),
    setTimeout: (callback, delay) => clock.schedule("timeout", callback, delay),
    clearTimeout: (id) => clock.clear(id),
    requestAnimationFrame: (callback) => clock.schedule("animation", callback, 16),
    cancelAnimationFrame: (id) => clock.clear(id),
    fetch: forbidden,
  });
  vm.runInContext(source, context, { filename: "bs-generator.js" });
  const Widget = registry.get("bs-generator");
  assert.equal(typeof Widget, "function");
  const widget = new Widget();
  Object.assign(widget.dataset, {
    enabled: String(enabled), generatorUrl: url, language,
    startLabel: "Start designing", checking: "Checking service", ready: "Ready",
    unavailable: "Unavailable", retry: "Try again", frameTitle: "Design studio",
  });
  if (translated) {
    for (const [language, suffix] of [["en", "En"], ["ar", "Ar"]]) {
      for (const [key, localeKey] of Object.entries({
        checking: "checking", ready: "ready", unavailable: "unavailable",
        frameTitle: "frame_title", startLabel: "start", retry: "retry",
      })) widget.dataset[key + suffix] = copy[language][localeKey];
    }
  }
  const button = new ElementStub();
  button.textContent = "Start designing";
  const status = new ElementStub();
  const mount = new ElementStub();
  mount.hidden = true;
  const standalone = new ElementStub();
  standalone.hidden = true;
  widget.nodes = new Map([
    ["[data-start]", button], ["[data-status]", status],
    ["[data-frame-mount]", mount], ["[data-standalone]", standalone],
  ]);
  widget.connectedCallback();
  clock.advance(16);
  function message(type, fields = {}, overrides = {}) {
    window.emit("message", {
      origin: GENERATOR, source: widget.frame?.contentWindow,
      data: { type: PREFIX + type, version: 1, channel: widget.channel, ...fields },
      ...overrides,
    });
    clock.advance(16);
  }
  function changeLanguage(language) {
    document.documentElement.lang = language;
    document.emit("bs-locale-changed");
    clock.advance(16);
  }
  return { widget, button, status, mount, standalone, frames, window, document, clock, message, changeLanguage };
}

test("off by default creates no frame, listeners or network work", () => {
  const f = fixture({ enabled: false });
  f.button.click();
  f.clock.advance(60_000);
  assert.equal(f.frames.length, 0);
  assert.equal(f.window.listenerCount("message"), 0);
  assert.equal(f.document.listenerCount("bs-locale-changed"), 0);
  assert.equal(f.clock.jobs.size, 0);
  assert.equal(f.mount.hidden, true);
  assert.equal(f.standalone.hidden, true);
  assert.equal(f.standalone.href, "");
});

test("unapproved destinations cannot create a frame or a standalone escape link", () => {
  for (const url of [
    "https://evil.test/embed", `${GENERATOR}.evil.test/embed`,
    "http://frontend-sigma-sable-22.vercel.app/embed", `${GENERATOR}:444/embed`,
    "https://someone:secret@frontend-sigma-sable-22.vercel.app/embed",
    `${GENERATOR}/workshop`, `${GENERATOR}/embed?token=private`, `${GENERATOR}/embed#private`,
  ]) {
    const f = fixture({ url });
    f.button.click();
    assert.equal(f.frames.length, 0, url);
    assert.equal(f.button.disabled, true, url);
    assert.equal(f.status.textContent, "Unavailable", url);
    assert.equal(f.standalone.hidden, true, url);
    assert.equal(f.standalone.href, "", url);
  }
});

test("only a click opens the sandboxed frame and init contains no customer or design data", () => {
  const f = fixture({ language: "en" });
  assert.equal(f.frames.length, 0);
  f.button.click();
  const frame = f.widget.frame;
  assert.equal(frame.src, `${GENERATOR}/embed?lang=en`);
  assert.equal(frame.title, "Design studio");
  assert.equal(frame.getAttribute("referrerpolicy"), "strict-origin");
  const sandbox = frame.getAttribute("sandbox").split(" ");
  assert.ok(sandbox.includes("allow-scripts"));
  assert.ok(!sandbox.includes("allow-top-navigation"));
  assert.ok(!sandbox.includes("allow-popups"));
  assert.equal(f.mount.hidden, true);
  assert.equal(f.widget.getAttribute("aria-busy"), "true");
  frame.emit("load");
  assert.deepEqual(frame.sent[0], {
    data: { type: PREFIX + "init", version: 1, channel: f.widget.channel }, targetOrigin: GENERATOR,
  });
  f.clock.advance(800);
  assert.ok(frame.sent.length >= 2);
  assert.ok(frame.sent.every(({ data, targetOrigin }) =>
    targetOrigin === GENERATOR && Object.keys(data).sort().join(",") === "channel,type,version"));
});

test("ready requires the exact frame source, origin, channel and version", () => {
  const f = fixture();
  f.button.click();
  for (const origin of ["null", "https://www.beyondstyle.ae", `${GENERATOR}.evil.test`, `${GENERATOR}:444`]) {
    f.message("ready", {}, { origin });
  }
  f.message("ready", {}, { source: {} });
  f.message("ready", { channel: "another-session-channel" });
  f.message("ready", { version: "1" });
  f.message("ready", { version: 2 });
  f.message("unexpected");
  f.message("ready", {}, { data: null });
  assert.equal(f.widget.accepted, false);
  assert.equal(f.mount.hidden, true);
  assert.equal(f.button.disabled, true);
  f.message("ready");
  assert.equal(f.widget.accepted, true);
  assert.equal(f.mount.hidden, false);
  assert.equal(f.button.hidden, true);
  assert.equal(f.widget.getAttribute("aria-busy"), null);
  assert.equal(f.status.textContent, "Ready");
  assert.equal(f.clock.count("interval"), 0);
  assert.equal(f.clock.count("timeout"), 0);
});

test("height accepts only bounded integers and does not grant readiness", () => {
  const f = fixture();
  f.button.click();
  for (const height of [0, 479, 2401, -1, 600.5, "600", NaN, Infinity]) {
    f.message("height", { height });
    assert.equal(f.widget.frame.height, "900", String(height));
  }
  for (const height of [480, 2400, 768]) {
    f.message("height", { height });
    assert.equal(f.widget.frame.height, String(height));
  }
  assert.equal(f.mount.hidden, true);
  assert.equal(f.widget.accepted, false);
});

test("timeout and unavailable remove the old frame; retry rejects stale ready messages", () => {
  for (const outcome of ["timeout", "unavailable"]) {
    const f = fixture();
    f.button.click();
    const oldFrame = f.widget.frame;
    const oldChannel = f.widget.channel;
    if (outcome === "timeout") f.clock.advance(30_016);
    else f.message("unavailable");
    assert.equal(f.widget.frame, null, outcome);
    assert.equal(f.widget.channel, null, outcome);
    assert.equal(oldFrame.isConnected, false, outcome);
    assert.equal(f.mount.children.length, 0, outcome);
    assert.equal(f.mount.hidden, true, outcome);
    assert.equal(f.button.hidden, false, outcome);
    assert.equal(f.button.disabled, false, outcome);
    assert.equal(f.button.textContent, "Try again", outcome);
    assert.equal(f.status.textContent, "Unavailable", outcome);
    assert.equal(f.widget.getAttribute("aria-busy"), null, outcome);
    assert.equal(f.clock.count("interval") + f.clock.count("timeout"), 0, outcome);
    f.button.click();
    assert.notEqual(f.widget.frame, oldFrame);
    assert.notEqual(f.widget.channel, oldChannel);
    f.message("ready", { channel: oldChannel }, { source: oldFrame.contentWindow });
    f.message("ready", { channel: oldChannel });
    assert.equal(f.widget.accepted, false);
    f.message("ready");
    assert.equal(f.widget.accepted, true);
  }
});

for (const state of ["checking", "ready"]) {
  test(`disconnect and reconnect during ${state} restores a usable start control`, () => {
    const f = fixture();
    f.button.click();
    if (state === "ready") f.message("ready");
    const oldFrame = f.widget.frame;
    f.widget.isConnected = false;
    f.widget.disconnectedCallback();
    assert.equal(f.widget.frame, null);
    assert.equal(oldFrame.isConnected, false);
    assert.equal(f.window.listenerCount("message"), 0);
    assert.equal(f.document.listenerCount("bs-locale-changed"), 0);
    assert.equal(f.clock.jobs.size, 0);
    f.widget.isConnected = true;
    f.widget.connectedCallback();
    f.clock.advance(16);
    assert.equal(f.frames.length, 1, "reconnect must not start a new session automatically");
    assert.equal(f.mount.hidden, true);
    assert.equal(f.button.hidden, false);
    assert.equal(f.button.disabled, false);
    assert.equal(f.button.textContent, "Start designing");
    assert.equal(f.widget.getAttribute("aria-busy"), null);
    assert.equal(f.status.textContent, "");
    assert.equal(f.window.listenerCount("message"), 1);
    assert.equal(f.document.listenerCount("bs-locale-changed"), 1);
    f.button.click();
    assert.equal(f.frames.length, 2);
    f.message("ready");
    assert.equal(f.mount.hidden, false);
  });
}

test("ready before the initial load stays ready; a subsequent reload needs a new channel", () => {
  const f = fixture();
  f.button.click();
  const frame = f.widget.frame;
  f.clock.advance(400);
  const initialChannel = f.widget.channel;
  f.message("ready");
  frame.emit("load");
  assert.equal(f.widget.channel, initialChannel, "the first load must not invalidate an early ready");
  assert.equal(f.widget.accepted, true);
  assert.equal(f.mount.hidden, false);
  assert.equal(f.clock.count("interval") + f.clock.count("timeout"), 0);
  frame.emit("load");
  assert.notEqual(f.widget.channel, initialChannel);
  assert.equal(f.widget.accepted, false);
  assert.equal(f.mount.hidden, true);
  assert.equal(f.button.disabled, true);
  assert.equal(f.widget.getAttribute("aria-busy"), "true");
  assert.equal(f.clock.count("interval"), 1);
  assert.equal(f.clock.count("timeout"), 1);
  assert.equal(frame.sent.at(-1).data.channel, f.widget.channel);
  f.message("ready", { channel: initialChannel });
  assert.equal(f.widget.accepted, false);
  f.message("ready");
  assert.equal(f.widget.accepted, true);
  assert.equal(f.mount.hidden, false);
  assert.equal(f.clock.count("interval") + f.clock.count("timeout"), 0);
});

test("document language overrides the request fallback only for a supported store language", () => {
  const switched = fixture({ language: "ar", documentLanguage: "en-GB", translated: true });
  assert.equal(switched.button.textContent, copy.en.start);
  assert.equal(switched.widget.getAttribute("lang"), "en");
  assert.equal(switched.widget.getAttribute("dir"), "ltr");
  switched.button.click();
  assert.equal(switched.widget.frame.src, `${GENERATOR}/embed?lang=en`);
  assert.equal(switched.widget.frame.title, copy.en.frame_title);

  const native = fixture({ language: "ar", documentLanguage: "", translated: true });
  assert.equal(native.button.textContent, copy.ar.start);
  assert.equal(native.widget.getAttribute("dir"), "rtl");
  native.button.click();
  assert.equal(native.widget.frame.src, `${GENERATOR}/embed?lang=ar`);
});

test("locale changes translate checking and retry without resetting the pending frame", () => {
  const f = fixture({ language: "en", translated: true });
  f.button.click();
  f.clock.advance(16);
  const frame = f.widget.frame;
  const channel = f.widget.channel;
  const deadline = f.widget.deadlineTimer;
  f.changeLanguage("ar");
  assert.equal(f.status.textContent, copy.ar.checking);
  assert.equal(f.button.textContent, copy.ar.start);
  assert.equal(f.widget.getAttribute("dir"), "rtl");
  assert.equal(f.widget.frame, frame);
  assert.equal(frame.src, `${GENERATOR}/embed?lang=en`);
  assert.equal(frame.title, copy.en.frame_title);
  assert.equal(f.widget.channel, channel);
  assert.equal(f.widget.deadlineTimer, deadline);
  assert.equal(f.frames.length, 1);

  f.message("unavailable");
  assert.equal(f.status.textContent, copy.ar.unavailable);
  assert.equal(f.button.textContent, copy.ar.retry);
  // The existing store switcher rewrites static data-en/data-ar text before
  // emitting its event; the component must preserve the Retry state.
  f.button.textContent = copy.en.start;
  f.changeLanguage("en");
  assert.equal(f.button.textContent, copy.en.retry);
  assert.equal(f.status.textContent, copy.en.unavailable);
  f.changeLanguage("ar");
  f.button.click();
  assert.notEqual(f.widget.frame, frame);
  assert.equal(f.widget.frame.src, `${GENERATOR}/embed?lang=ar`);
  assert.equal(f.widget.frame.title, copy.ar.frame_title);
});

test("locale switching preserves a ready design frame and its pinned session channel", () => {
  const f = fixture({ language: "en", translated: true });
  f.button.click();
  f.widget.frame.emit("load");
  f.message("ready");
  const frame = f.widget.frame;
  const channel = f.widget.channel;
  const initialMessages = frame.sent.length;
  f.changeLanguage("ar");
  assert.equal(f.status.textContent, copy.ar.ready);
  assert.equal(f.widget.dataset.frameTitle, copy.ar.frame_title);
  assert.equal(f.widget.embedUrl.searchParams.get("lang"), "ar");
  assert.equal(f.widget.frame, frame);
  assert.equal(frame.src, `${GENERATOR}/embed?lang=en`);
  assert.equal(frame.title, copy.en.frame_title);
  assert.equal(f.widget.channel, channel);
  assert.equal(f.widget.accepted, true);
  assert.equal(f.mount.hidden, false);
  assert.equal(f.button.hidden, true);
  assert.equal(f.frames.length, 1);
  assert.equal(frame.sent.length, initialMessages, "locale changes must not send another handshake");
  assert.equal(f.clock.count("interval") + f.clock.count("timeout"), 0);
});

test("both native locale files contain the bilingual keys used by the static theme markup", () => {
  const liquid = fs.readFileSync(path.join(__dirname, "../theme/sections/bs-generator.liquid"), "utf8");
  const referenced = [...liquid.matchAll(/'(bs_generator\.[^']+)'\s*\|\s*t/g)].map((match) => match[1]);
  for (const [language, file] of Object.entries(localeFiles)) {
    assert.deepEqual(file.bs_generator.en, copy.en);
    assert.deepEqual(file.bs_generator.ar, copy.ar);
    for (const key of referenced) {
      assert.ok(key.split(".").length <= 3, key);
      const value = key.split(".").reduce((object, part) => object?.[part], file);
      assert.equal(typeof value, "string", `${language}: ${key}`);
      assert.ok(value.length > 0, `${language}: ${key}`);
    }
    for (const [key, value] of Object.entries(file.bs_generator[language])) {
      assert.equal(file.bs_generator[key], value, `${language} native fallback: ${key}`);
    }
  }
});
