// Firebase の接続設定（Firebase コンソール → プロジェクトの設定 → マイアプリ → Config）
// この値は秘密情報ではありません。データはログインとセキュリティルールで守られます。
export const firebaseConfig = {
  apiKey: 'AIzaSyBBSSD7W9uKS7Sqj8604F2F0XbIMkC0Ogk',
  authDomain: 'fire-air-log.firebaseapp.com',
  projectId: 'fire-air-log',
  storageBucket: 'fire-air-log.firebasestorage.app',
  messagingSenderId: '749508324522',
  appId: '1:749508324522:web:f1692d5b44478eef68b4d3',
};

export const APP_VERSION = '0.2.5';

/** iPad アプリの公開URL（基地PCの接続用QRコードに使う） */
export const AIR_APP_URL = 'https://ja10kc.github.io/fire-air-log/';
/** モニター用iPad（基地PCと同じ画面を見るだけ）のページ */
export const MONITOR_URL = `${AIR_APP_URL}monitor/`;
