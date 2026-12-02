"use client";

import { useEffect, useRef, useState } from "react";
import GoldenPathPage from "@/app/page";
import { Button, Card } from "@/components/ui";
import { EmbedContext } from "./EmbedContext";
import {
  acceptEmbedInit, embedHeightMessage, embedLanguage, embedStatusMessage,
  hasUsableSessionStorage, isReadyResponse, type EmbedChannel, type EmbedStatusType,
} from "@/lib/shopifyEmbed";

type GateState = "checking" | "ready" | "service" | "storage" | "parent";
const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");
const CHECK_TIMEOUT_MS = 12_000;

const COPY = {
  ar: {
    title: "استوديو تصميم Beyond Style",
    checking: "لحظة، نجهز مساحة التصميم",
    checkingBody: "نتحقق من توفر الاستوديو قبل أن تبدأ.",
    service: "الاستوديو غير متاح الآن",
    serviceBody: "لم نتمكن من تجهيز مساحة التصميم. يمكنك إعادة المحاولة بعد قليل.",
    storage: "افتح الاستوديو في صفحة مستقلة",
    storageBody: "إعدادات المتصفح تمنع حفظ جلسة التصميم داخل المتجر. استخدم خيار «فتح الاستوديو في صفحة مستقلة» خارج هذه النافذة.",
    parent: "تعذّر فتح مساحة التصميم هنا",
    parentBody: "استخدم خيار «فتح الاستوديو في صفحة مستقلة» لمتابعة التصميم.",
    retry: "إعادة المحاولة",
    standalone: "فتح الاستوديو في صفحة مستقلة",
  },
  en: {
    title: "Beyond Style design studio",
    checking: "Preparing your design space",
    checkingBody: "We are checking that the studio is available before you start.",
    service: "The studio is unavailable right now",
    serviceBody: "We could not prepare your design space. Please try again shortly.",
    storage: "Open the studio in a separate page",
    storageBody: "Your browser settings prevent this page from saving your design session. Use the “Open the studio in a separate page” option outside this window.",
    parent: "The design space cannot open here",
    parentBody: "Use the “Open the studio in a separate page” option to continue.",
    retry: "Try again",
    standalone: "Open the studio in a separate page",
  },
} as const;

/** The real Golden Path mounts only after a trusted host (when framed), a
 * working session store, and the backend's successful readiness response. */
export default function EmbedGate() {
  const root = useRef<HTMLDivElement>(null);
  const channelRef = useRef<EmbedChannel | null>(null);
  const stateRef = useRef<GateState>("checking");
  const [channel, setChannel] = useState<EmbedChannel | null>(null);
  const [framed, setFramed] = useState<boolean | null>(null);
  const [lang, setLang] = useState<"ar" | "en">("ar");
  const [state, setState] = useState<GateState>("checking");
  const [attempt, setAttempt] = useState(0);
  stateRef.current = state;
  const copy = COPY[lang];

  useEffect(() => {
    const inFrame = window.parent !== window;
    setFramed(inFrame);
    setLang(embedLanguage(window.location.search));
    const hostTimeout = inFrame ? window.setTimeout(() => {
      if (!channelRef.current) setState("parent");
    }, CHECK_TIMEOUT_MS) : undefined;

    function receive(event: MessageEvent) {
      if (!inFrame) return;
      const accepted = acceptEmbedInit(event.data, event.origin, event.source === window.parent, channelRef.current);
      if (!accepted) return;
      if (!channelRef.current) {
        channelRef.current = accepted;
        setChannel(accepted);
        window.clearTimeout(hostTimeout);
      }
      // Init retries acknowledge only the pinned channel. A loading check
      // never becomes a ready message merely because the parent asks again.
      const current = stateRef.current;
      if (current === "ready" || current === "service" || current === "storage") {
        const type: EmbedStatusType = current === "ready" ? "beyondstyle:embed:ready" : "beyondstyle:embed:unavailable";
        window.parent.postMessage(embedStatusMessage(accepted, type), accepted.origin);
      }
      window.parent.postMessage(embedHeightMessage(accepted, root.current?.getBoundingClientRect().height || 0), accepted.origin);
    }
    window.addEventListener("message", receive);
    return () => {
      window.clearTimeout(hostTimeout);
      window.removeEventListener("message", receive);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    if (framed === null || (framed && !channel)) return;
    setState("checking");
    if (!hasUsableSessionStorage(() => window.sessionStorage)) {
      setState("storage");
      return;
    }
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
    (async () => {
      try {
        const response = await fetch(`${API_BASE}/ready`, {
          cache: "no-store", credentials: "omit", redirect: "error",
          headers: { Accept: "application/json" }, signal: controller.signal,
        });
        const body: unknown = await response.json();
        if (active) setState(isReadyResponse(response.status, body) ? "ready" : "service");
      } catch {
        if (active) setState("service");
      } finally {
        window.clearTimeout(timeout);
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [framed, channel, attempt]);

  useEffect(() => {
    if (!channel || state === "checking") return;
    const type: EmbedStatusType = state === "ready" ? "beyondstyle:embed:ready" : "beyondstyle:embed:unavailable";
    window.parent.postMessage(embedStatusMessage(channel, type), channel.origin);
  }, [channel, state]);

  useEffect(() => {
    if (!channel || !root.current) return;
    let lastHeight = 0;
    let frame = 0;
    const element = root.current;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const message = embedHeightMessage(channel, element.getBoundingClientRect().height);
        if (message.height === lastHeight) return;
        lastHeight = message.height;
        window.parent.postMessage(message, channel.origin);
      });
    };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    window.addEventListener("resize", measure);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [channel, state]);

  return (
    <div ref={root} className="w-full min-w-0" data-testid="shopify-embed" data-state={state}>
      {state === "ready" ? (
        <EmbedContext.Provider value={{ embedded: true, initialLang: lang }}>
          <GoldenPathPage />
        </EmbedContext.Provider>
      ) : (
        <main dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} className="mx-auto flex min-h-[480px] max-w-2xl flex-col justify-center px-4 py-8">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-gold-700">{copy.title}</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => setLang(lang === "ar" ? "en" : "ar")}>
              {lang === "ar" ? "English" : "عربي"}
            </Button>
          </div>
          <Card padding="lg">
            <div role={state === "checking" ? "status" : "alert"} aria-live="polite" aria-busy={state === "checking"}>
              <h1 className="font-display text-2xl text-ink-900">{copy[state]}</h1>
              <p className="mt-3 text-sm leading-7 text-ink-600">{copy[`${state}Body`]}</p>
            </div>
            {state !== "checking" && (
              <div className="mt-5 flex flex-wrap items-center gap-4">
                <Button type="button" variant="gold" onClick={() => {
                  if (state === "parent") window.location.reload();
                  else setAttempt((value) => value + 1);
                }}>{copy.retry}</Button>
                {framed === false && (
                  <a href="/" className="text-sm font-semibold text-gold-700 underline underline-offset-4">{copy.standalone}</a>
                )}
              </div>
            )}
          </Card>
        </main>
      )}
    </div>
  );
}
