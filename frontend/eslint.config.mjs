import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: import.meta.dirname });

// Apply Next's complete Core Web Vitals preset without rule overrides.
export default [...compat.extends("next/core-web-vitals")];
