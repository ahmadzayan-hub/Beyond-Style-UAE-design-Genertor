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


function backendOrigin(value, name) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash ||
      (process.env.VERCEL && url.protocol !== "https:")) {
    throw new Error(`${name} must be an origin, without credentials, path, query or fragment`);
  }
  return url.origin;
}

const publicBackend = process.env.NEXT_PUBLIC_API_URL?.trim() ||
  (process.env.VERCEL ? PRODUCTION_BACKEND : "");
const publicOrigin = publicBackend ? backendOrigin(publicBackend, "NEXT_PUBLIC_API_URL") : "";
const proxyOrigin = !publicOrigin
  ? backendOrigin(process.env.BACKEND_URL || "http://localhost:8000", "BACKEND_URL")
  : "";
const targetOrigin = publicOrigin || proxyOrigin;

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  ["connect-src 'self'", publicOrigin].filter(Boolean).join(" "),
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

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
    return [{ source: "/(.*)", headers: SECURITY_HEADERS }];
  },
  env: { NEXT_PUBLIC_API_URL: publicOrigin },
  async rewrites() {
    const diagnostics = [
      { source: "/__diag/backend-health", destination: `${targetOrigin}/health` },
    ];
    if (!proxyOrigin) return diagnostics;
    return [
      ...diagnostics,
      { source: "/api/:path*", destination: `${proxyOrigin}/api/:path*` },
      { source: "/health", destination: `${proxyOrigin}/health` },
      { source: "/ready", destination: `${proxyOrigin}/ready` },
    ];
  },
};

export default nextConfig;
