/** @type {import('next').NextConfig} */
// LOCAL DEV / E2E CONVENIENCE ONLY. Production (Vercel) does NOT use
// this rewrite: lib/api.ts fetches the backend directly at
// NEXT_PUBLIC_API_URL (CORS, not a server-side proxy) — see
// docs/DEPLOYMENT.md. When NEXT_PUBLIC_API_URL is unset (local dev),
// lib/api.ts falls back to relative "/api/..." paths, which this
// rewrite then proxies to BACKEND_URL (default http://localhost:8000).
// The published production backend (Replit Deployment). Not a secret:
// NEXT_PUBLIC_* values are baked into client JS by design. A Vercel
// build uses this as the default backend origin so the site works even
// when the dashboard env var is not set; an explicit NEXT_PUBLIC_API_URL
// always wins, and local dev (no VERCEL) keeps the empty base + rewrite.
const PRODUCTION_BACKEND = "https://beyond-style-uae-design-genertor.replit.app";

// Content-Security-Policy for the customer site. Next.js's runtime needs
// inline scripts (no nonce pipeline here), so script-src keeps
// 'unsafe-inline' but is otherwise self-only; the browser may only talk
// to this origin and the production backend. Only the explicit /embed
// customer route may be framed by the connected shop's exact origins.
const EMBED_PARENT_ORIGINS = [
  "https://beyondstyle.ae",
  "https://www.beyondstyle.ae",
  "https://1jd1cv-mr.myshopify.com",
];
const CSP_RULES = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${PRODUCTION_BACKEND} ${process.env.NEXT_PUBLIC_API_URL || ""}`.trim(),
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
];
const CSP = [...CSP_RULES, "frame-ancestors 'none'"].join("; ");
const EMBED_CSP = [...CSP_RULES, `frame-ancestors ${EMBED_PARENT_ORIGINS.join(" ")}`].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig = {
  // Local/CI only: the /api rewrite below proxies through Next, whose
  // default proxy timeout is 30 s — shorter than a multi-name composition
  // run (7 names ≈ 40–80 s depending on CPU). Production never proxies
  // (direct browser→backend fetch via NEXT_PUBLIC_API_URL), so this has
  // no effect there.
  experimental: { proxyTimeout: 300_000 },
  async headers() {
    return [
      // Disjoint rules: X-Frame-Options DENY must never leak onto /embed,
      // and an embed prefix/query must never relax another route's policy.
      { source: "/:path((?!embed/?$).*)", headers: SECURITY_HEADERS },
      {
        source: "/embed",
        headers: SECURITY_HEADERS
          .filter(({ key }) => key !== "X-Frame-Options")
          .map((header) => header.key === "Content-Security-Policy" ? { ...header, value: EMBED_CSP } : header),
      },
    ];
  },
  env: {
    NEXT_PUBLIC_API_URL:
      process.env.NEXT_PUBLIC_API_URL ||
      (process.env.VERCEL ? PRODUCTION_BACKEND : ""),
  },
  async rewrites() {
    // DIAGNOSTIC ONLY — relays the backend's liveness endpoint through
    // Vercel so operators (and remote debugging sessions that cannot
    // reach Replit directly) can check whether the backend is up and
    // which schema version it runs. Never the customer data path: /api/*
    // stays a direct browser→backend fetch in production.
    const diag = [
      {
        source: "/__diag/backend-health",
        destination: `${PRODUCTION_BACKEND}/health`,
      },
    ];
    // Never bake the localhost rewrite into a Vercel build: production must
    // use NEXT_PUBLIC_API_URL (direct browser→backend fetch). With the
    // rewrite baked, /api/* proxied to localhost and Vercel returned
    // DNS_HOSTNAME_RESOLVED_PRIVATE 404s that masqueraded as app errors.
    if (process.env.VERCEL && !process.env.BACKEND_URL) return diag;
    const backend = process.env.BACKEND_URL || "http://localhost:8000";
    return [
      ...diag,
      { source: "/api/:path*", destination: `${backend}/api/:path*` },
      // Local only: the staff dashboard (/admin) reads the public probes.
      { source: "/health", destination: `${backend}/health` },
      { source: "/ready", destination: `${backend}/ready` },
    ];
  },
};

export default nextConfig;
