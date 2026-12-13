"use client";

import { useMemo } from "react";

/**
 * Renders server-generated SVG markup as an <img> instead of injecting it
 * into the DOM. In an image context the browser does not execute SVG
 * scripts, event handlers, or external references, so a markup-escaping
 * miss in generated SVG (e.g. in a customer name) cannot become XSS in
 * this origin — unlike dangerouslySetInnerHTML, which this replaces.
 * No sanitizer dependency is added (none was in package.json); the
 * trade-off is that page fonts/CSS do not reach inside the SVG, so text
 * falls back to the SVG's own font stack.
 */
export default function SvgImage({
  svg,
  alt = "Design preview",
  className = "block h-auto w-full",
  onLoad,
  onError,
}: {
  svg: string;
  alt?: string;
  className?: string;
  onLoad?: () => void;
  onError?: () => void;
}) {
  const src = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    [svg]
  );
  // eslint-disable-next-line @next/next/no-img-element -- data-URI SVG; next/image cannot optimize it
  return <img src={src} alt={alt} className={className} draggable={false} onLoad={onLoad} onError={onError} />;
}
