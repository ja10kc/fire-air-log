/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" のとき、モニター用iPad（見るだけ）のページとしてビルドする */
  readonly VITE_VIEWER?: string;
}
