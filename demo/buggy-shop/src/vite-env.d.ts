/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Always set: vite.config.ts fills in the demo default. */
  readonly VITE_FAULTKEEPER_DSN: string;
  readonly VITE_API_URL?: string;
}
