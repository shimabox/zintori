# ZINTORI（ジントリ）

[English](README.en.md) | 日本語

[![PLAY NOW](https://img.shields.io/badge/%E2%96%B6_PLAY_NOW-zintori.orukubami.sh-blue?style=flat-square)](https://zintori.orukubami.sh/)
[![X @shimabox](https://img.shields.io/badge/%40shimabox-000000?style=flat-square&logo=x&logoColor=white)](https://x.com/shimabox)

線を引いて陣地を切り取る、陣取りアクションゲームです。1 人プレイは 3 分の時間制限つきで、占有率が目標に届けばステージクリアです。  
1981 年のアーケードゲーム QIX へのオマージュとして、メカニクスは原作準拠・名称やビジュアルはオリジナルで作られています。

![プレイ画面。左の青が高速ライン、右の赤が低速ライン（高得点）で取った陣地。中央の黄色が引き途中のライン。その左の紫がウィスプ、枠の上のオレンジの点（上辺の青い陣地の右端と、赤い陣地の左の縁）がエンバー。](docs/images/readme-playing.png)

## 見どころ

- **低速ラインは得点 2 倍。** ゆっくり引くぶん危ないですが、取った陣地の得点が 2 倍になります。一度に陣地を大きく取ると、さらに点が増えます。
- **分断で一発クリア。** ラインでウィスプ同士を切り離せば、占有率に関係なくその場でステージクリアです。
- **ステージごとに違う顔。** 15 のステージそれぞれに名前と性格があり、NORMAL のステージ 6 からは陣地を取るほどウィスプが速くなります。
- **取った瞬間の手応え。** 確定の一瞬の止め、線の光と火花、効果音と BGM が、切り取った気持ちよさを返します。
- **TOP 10 を競う。** NORMAL のスコアでオンラインランキングの TOP 10 を競えます。上位のプレイはリプレイで見られ、X へのシェアはスコア入りのカード画像付きです。
- **コンピューターと 1 対 1。** タイトルの `VS CPU` では、1 つの盤面をコンピューターと 60 秒で奪い合います。先に半分を取ったほうの勝ちで、強さは 3 つから選べます（[くわしいルール](docs/how-to-play.md#13-vs-cpuコンピューター対戦)）。
- **すぐ遊べる。** インストール不要で、スマホでも遊べます。1 人プレイには、ウィスプが遅くライフの多い `MODE: EASY` もあります。

**➡️ 詳しいルールと遊び方: [遊び方ガイド](docs/how-to-play.md)**

![タイトル画面。後ろでランキング上位のお手本リプレイ（左下に DEMO）が流れ、中央の ZINTORI、HI SCORE: 18349、PRESS ANY KEY OR TAP TO START の下に HOW TO PLAY・RANKING・MODE: NORMAL のボタンが 1 行に並び、その下に枠つきの VS CPU ボタンがある。](docs/images/readme-title.png)

![VS CPU の対戦中の画面。青が自分、赤がコンピューターの陣地で、どちらも線を引いている途中。自分の線のすぐ右の紫がウィスプ。上に YOU 32%、CPU 18%、TIME 0:36.5 と、左右から伸びる青と赤の棒。](docs/images/versus-playing.png)

![X シェア時に生成されるスコアカード](docs/images/readme-share-card.png)

## 遊ぶ

**🎮 ブラウザですぐ遊べます: https://zintori.orukubami.sh/**

ローカルで動かす場合:

```bash
npm install
npm run dev
```

表示された URL（例: `http://localhost:5173/`）を開き、キーを押すか盤面をタップするとゲームが始まります。
音は初回 `SOUND: OFF` で、画面右上のボタンで `SOUND: ON` に切り替えると、効果音とプレイ中の BGM が鳴ります。

### 基本操作

| 操作 | キー |
|---|---|
| 移動 | 矢印キー / `H` `J` `K` `L`（Vim 風） |
| 高速ライン（1 人プレイ） | `X` / `Space` を押しながら移動 |
| 低速ライン（1 人プレイ、得点 2 倍） | `Shift` / `Z` を押しながら移動 |
| 一時停止 / 再開 | `P` / `Esc` |
| 途中でタイトルに戻る | 画面右上の `TITLE` ボタン（確認が出ます） |

スマホでは仮想十字キーと `FAST` / `SLOW` ボタン（1 人プレイだけ）で操作し、`PAUSE` ボタンで一時停止します。画面が狭いときは、`TITLE` ボタンは一時停止の画面に出ます。

文字キーが効かないときは、ブラウザ拡張か日本語入力（IME）がキーを横取りしている可能性があります（対処は[遊び方ガイドの「一時停止」の節の注意](docs/how-to-play.md#一時停止)）。

## 開発

- TypeScript (strict) + Canvas 2D — フレームワーク・ゲームエンジン不使用
- Vite（開発・ビルド） / Vitest（ユニットテスト） / Playwright（E2E スモーク）
- 効果音と BGM は Web Audio API による実行時生成（音源アセットなし）
- Cloudflare Pages + Pages Functions + D1・Workers KV（ホスティング、ランキング、X シェアのカード）

```bash
npm run dev        # 開発サーバ起動
npm run build      # プロダクションビルド（dist/）
npm test           # ユニットテスト（Vitest）
npm run e2e        # E2E スモークテスト（Playwright）
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit
npm run docs:shots # 文書用スクリーンショット（docs/images/）と共有時の画像（public/og-image.png）の撮り直し
```

デバッグパネル、画面写真の撮り直し、ディレクトリ構成は [開発ガイド](docs/development.md) にあります。  
ゲーム投稿サイト向けの ZIP の作り方は [投稿サイト向けビルド](docs/portal-build.md) にあります。

## ライセンス

[MIT](LICENSE)

演出の文字に使う書体 Orbitron（`public/fonts/Orbitron-wght.ttf`）を同梱しています。この書体のライセンスは SIL Open Font License 1.1 で、全文は [`public/fonts/Orbitron-OFL.txt`](public/fonts/Orbitron-OFL.txt) にあります。
