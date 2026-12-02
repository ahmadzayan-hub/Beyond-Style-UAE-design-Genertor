"use client";

import { createContext } from "react";

/** Presentation only. No identity, token or design is accepted from Shopify. */
export const EmbedContext = createContext<{
  embedded: boolean;
  initialLang: "ar" | "en";
}>({ embedded: false, initialLang: "ar" });
