/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional API base URL, e.g. https://tajir-com.vercel.app. Empty = same-origin. */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
