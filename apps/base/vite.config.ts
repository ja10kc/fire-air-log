import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Tauri はビルド結果（dist）をアプリ内から読み込むため、相対パスで出力する
export default defineConfig({
  base: './',
  plugins: [react()],
  clearScreen: false,
  server: { port: 5174, strictPort: true },
});
