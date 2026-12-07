import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages では https://<ユーザー名>.github.io/<リポジトリ名>/ で公開されるため、
// ビルド時に BASE_PATH=/<リポジトリ名>/ を渡す（GitHub Actions が自動で設定）。
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      // 新しい版は自動では適用しない（飛行中に画面が再読み込みされないように）
      registerType: 'prompt',
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: '空中消火ログ',
        short_name: '消火ログ',
        lang: 'ja',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0E1116',
        theme_color: '#0E1116',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,woff2,mp4}'],
        // モニター用ページ（/monitor/）は別のアプリなので、iPadアプリの画面に置き換えない
        globIgnores: ['monitor/**'],
        navigateFallbackDenylist: [/\/monitor\//],
        navigateFallback: 'index.html',
      },
    }),
  ],
});
