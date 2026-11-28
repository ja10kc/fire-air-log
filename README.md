# 空中消火ログ（fire-air-log）

消防航空隊の空中消火活動で、機上の iPad 2台（散水入力・位置送信）と基地の Windows PC を、Firebase を介してリアルタイムにつなぐアプリです。

| フォルダ | 中身 |
| --- | --- |
| `apps/air` | iPad 用アプリ（役割選択・散水入力・位置送信）。GitHub Pages で公開 |
| `apps/base` | 基地 PC 用アプリ（地図・ログ確認・CSV 出力）。USB から起動する exe |
| `packages/shared` | 両アプリ共通の部品（Firebase 接続設定・型・ログイン画面） |
| `firebase` | Firestore のセキュリティルール |
| `.github/workflows` | 自動公開・自動ビルドの設定 |

Firebase の接続設定は `packages/shared/src/config.ts` に入っています（秘密情報ではありません）。

---

## 導入手順（初めての方向け）

### 1. GitHub アカウントを作る

1. [github.com/signup](https://github.com/signup) で、隊の共用 Google アカウントのメールアドレスを使って登録します。
2. ユーザー名は公開 URL の一部になります（例：`xx-fire` → `https://xx-fire.github.io/fire-air-log/`）。

### 2. リポジトリ（ファイルの置き場所）を作る

1. 右上の「＋」→「New repository」を押します。
2. Repository name に `fire-air-log` と入力します。
3. 「Public」を選びます（無料で GitHub Pages を使うため）。
4. 「Add a README file」にはチェックを入れずに「Create repository」を押します。

### 3. ファイルをアップロードする

1. 受け取った ZIP を展開します。`fire-air-log` フォルダの中に `apps`、`packages` などが入っています。
2. リポジトリの画面で「uploading an existing file」のリンク（または「Add file」→「Upload files」）を押します。
3. `fire-air-log` フォルダの**中身をすべて**選び、ブラウザの画面にドラッグ＆ドロップします。
   - `.github` フォルダ、`.npmrc`、`.gitignore`（名前が「.」で始まるもの）も必ず含めてください。Mac では「⌘＋Shift＋.（ピリオド）」で隠しフォルダが表示されます。
4. 下の「Commit changes」を押します。

### 4. GitHub Pages を有効にする

1. リポジトリの「Settings」→ 左メニュー「Pages」を開きます。
2. 「Source」で「**GitHub Actions**」を選びます。
3. 「Actions」タブを開き、「iPadアプリを公開」が緑のチェックになるまで待ちます（数分）。
   - 赤い × になった場合は、手順4-2の後に「Actions」→「iPadアプリを公開」→「Run workflow」で再実行します。
4. 公開 URL は `https://<ユーザー名>.github.io/fire-air-log/` です。

### 5. Firebase に公開 URL を登録する

1. Firebase コンソール →「Authentication」→「設定」タブ →「承認済みドメイン」を開きます。
2. 「ドメインの追加」で `<ユーザー名>.github.io` を追加します（`https://` や `/fire-air-log/` は付けません）。

### 6. iPad に入れる（2台それぞれ）

1. Safari で公開 URL を開き、共有ボタン →「ホーム画面に追加」を押します。
2. 以降はホーム画面のアイコンから起動します（Safari のタブから開くと別のデータ扱いになります）。
3. 端末アカウント（iPad-01 / iPad-02 用）でログインします。
4. 位置送信に使う iPad では、位置情報の利用を「許可」します。
5. 設定アプリで「画面表示と明るさ」→「自動ロック」を「なし」にし、「アクセシビリティ」→「アクセスガイド」をオンにします。

### 7. 基地 PC 用の exe を作って USB に入れる

1. 「Actions」タブ →「基地PCアプリのビルド」→「Run workflow」を押します（10〜20分ほどかかります）。
2. 完了したら実行結果を開き、下の「Artifacts」にある `fire-air-base-windows` をダウンロードします。
3. ZIP を展開して出てくる `fire-air-base.exe` を USB メモリにコピーします。
4. USB 内の exe をダブルクリックで起動し、基地 PC 用のアカウントでログインします。ログイン状態などは USB 内の `data` フォルダに保存されます。
   - 初回に「Windows によって PC が保護されました」と出た場合は、「詳細情報」→「実行」を押します（署名していない自作アプリのため表示されます）。
   - Windows 10 の PC で起動しない場合は、Microsoft の「WebView2 ランタイム」をインストールしてください（Windows 11 には標準で入っています）。

---

## 使い方（出動時）

1. 1台目の iPad で「新しい出動を作成」→ 役割「散水入力端末」を選びます。
2. 2台目の iPad で同じ出動を一覧から選び → 役割「位置送信端末」を選びます。
3. 基地 PC には、活動中の出動が自動でタブ表示されます。
4. 活動が終わったら、基地 PC で「CSVで出力」→「この出動を活動終了にする」を押します。

## 開発者向け

```bash
npm install
npm run dev:air    # iPad アプリ（http://localhost:5173）
npm run dev:base   # 基地 PC 画面をブラウザで確認（http://localhost:5174）
npm run typecheck
```

セキュリティルールを変更したら、Firebase コンソールの Firestore →「ルール」に `firebase/firestore.rules` の内容を貼り付けて「公開」します。
