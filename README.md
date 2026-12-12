<h1 align="center">
  <img src="artwork/kinoko/readme-banner-light.svg#gh-light-mode-only" width="1280" alt="Kinoko Studio: Suspended Cymbal Roll Designer, Office A.H.O。金色のシンバルをかぶり、両手にマレットを持ったキノコのマスコット。">
  <img src="artwork/kinoko/readme-banner-dark.svg#gh-dark-mode-only" width="1280" alt="Kinoko Studio: Suspended Cymbal Roll Designer, Office A.H.O。金色のシンバルをかぶり、両手にマレットを持ったキノコのマスコット。">
</h1>

<p align="center"><strong>日本語</strong> · <a href="README.en.md">English</a></p>

<p align="center">
  <a href="https://aho1go.github.io/kinoko-studio/">ティーザー</a>
  · <a href="https://aho1go.github.io/kinoko-studio/beta/"><strong>ブラウザでベータ版を試す</strong></a>
  · <a href="https://github.com/aho1go/kinoko-studio/releases/download/v0.2.79/Kinoko-Studio.zip">オフライン用α版（ZIP）</a>
  · <a href="#使い方">使い方</a>
  · <a href="#開発">開発</a>
</p>

サスペンデッド・シンバルのロールを、打ち始めから打ち止め、そのあとの余韻まで作るオフライン音源です。シンバルの録音を素材に、マレットの当たり方や左右の打点、板の共鳴を変えながら、耳とグラフで確かめられます。

![Kinoko Studioの演奏画面。左上にマスコットと試聴操作、下にテンポ・ロール長・マレット・打点の設定（ライト）](artwork/kinoko/readme-studio-light.webp#gh-light-mode-only)
![Kinoko Studioの演奏画面。左上にマスコットと試聴操作、下にテンポ・ロール長・マレット・打点の設定（ダーク）](artwork/kinoko/readme-studio-dark.webp#gh-dark-mode-only)

[☀️ Light](artwork/kinoko/readme-studio-light.webp) ／ [🌙 Dark](artwork/kinoko/readme-studio-dark.webp)

## 使い方

**正式版は準備中です。** 現在、トップページはティーザーで、アプリはベータ版を試せます。内蔵の VCSL-Cym1／Cym2 と、同じ録音から作り直した共鳴モード表を使います。操作・素材・解析・書き出しは[ヘルプ](https://aho1go.github.io/kinoko-studio/beta/help/)を参照してください。

1. ブラウザで試すには[ベータ版](https://aho1go.github.io/kinoko-studio/beta/)を開いてください。オフラインで試すには[旧α版のZIP（v0.2.79）](https://github.com/aho1go/kinoko-studio/releases/download/v0.2.79/Kinoko-Studio.zip)を展開し、`Kinoko-Studio.html` を開いてください。ZIPはブラウザで試せるベータ版とは別の版です。
2. テンポ、ロールの長さ、マレットと打点を決めて **波形を生成 → 再生**。設定を変えた音は、もう一度生成してから聴けます。A/B では違う設定を聴き比べられます。
3. ページ最下部の **書き出し** から WAV または MIDI を保存します。WAV は 16-bit PCM / 24-bit PCM / 32-bit float。試聴音量は書き出す音量に影響しません。

| できること | 調整・確認できるもの |
| --- | --- |
| 素材を使う | 内蔵素材、または手元の WAV／AIFF（MP3 などの圧縮音声は不可） |
| ロールを組む | 左右の打点、打撃の強さと速さ、柔らかさ、マレットの巻き材や芯、カップの音色 |
| 打ち止めを作る | 最後や途中の強打、強打用フィルター、消音、強打用 WAV の余韻（外部素材は最大30秒） |
| 音を調べる | スペクトログラム、内部の共鳴モード、RMS、打撃、WAV波形を同じ時間軸に表示。拡大・クリックで特定の箇所を確認 |
| 設定を残す | プリセット JSON を保存・読込。外部素材（WAV／AIFF）の本体は JSON に入らないので、復元時に同じファイルを選び直す |

ロール用と強打用の素材は別に選べます。同じ素材を使いたい場合は、強打側で **ロールの素材を使う** を選びます。

![生成音の時間変化。スペクトログラムに共鳴モード、RMS、左右の打撃列、ステレオWAV波形を重ねた解析画面（ライト）](artwork/kinoko/readme-analysis-light.webp#gh-light-mode-only)
![生成音の時間変化。スペクトログラムに共鳴モード、RMS、左右の打撃列、ステレオWAV波形を重ねた解析画面（ダーク）](artwork/kinoko/readme-analysis-dark.webp#gh-dark-mode-only)

[☀️ Light](artwork/kinoko/readme-analysis-light.webp) ／ [🌙 Dark](artwork/kinoko/readme-analysis-dark.webp)

*画面は開発ビルド。出典サンプルではなく、合成テスト素材を使用しています。*

## 開発

HTML版が現在の開発対象です。実録音なしでも、合成素材でビルドして動作を確認できます。

```sh
python3 tools/fixture.py
python3 web/build.py --bank assets-local/PlatePCM.bin
node web/test.cjs
```

生成した `web/out/Kinoko-Studio.html` をブラウザで開きます。音色の評価には録音素材を使ってください。マレットやカップのモデルは演奏表現のための近似です。

## 内蔵音源の出典

Factory Preset の **VCSL-Cym1**（標準）と **VCSL-Cym2**（明るめ）は、Versilian Studios の [Versilian Community Sample Library](https://github.com/sgossner/VCSL)（CC0 1.0）を使用しています。プリセットを適用したあとでも、ロールと強打の素材は別々に選べます。

| プリセット | 原録音（単打） |
| --- | --- |
| [VCSL-Cym1](https://github.com/sgossner/VCSL/tree/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/Idiophones/Struck%20Idiophones/Suspended%20Cymbal%201) | `susCymb1_hit_mp1.wav`、`susCymb1_hit_fff1.wav` |
| [VCSL-Cym2](https://github.com/sgossner/VCSL/tree/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/Idiophones/Struck%20Idiophones/Suspended%20Cymbal%202) | `susCymb2_hit_mp1.wav`、`susCymb2_hit_fff1.wav` |

両方ともロールはmpの単打録音1本だけを使い、打撃の強さで別録音に切り替えません。強打はfffの別録音です。元WAVをそのまま格納し、アプリが48 kHzに変換します。ロールには先頭付近、強打には録音の余韻（最大30秒）を使います。CC0はこの録音素材についての表示です。ZIPには出典・加工・ハッシュと、上流のライセンス原文を同梱します。旧版の「内蔵」指定を含むJSONを読み込むと現行の既定音源が選ばれ、旧版と音色は一致しません。

## ライセンスと書き出し

ソースコードは [Apache-2.0](LICENSE)、VCSL録音はCC0 1.0、キノコのイラストと該当する自録音源はCC BY 4.0です。Office A.H.Oの公式ロゴは別扱いで、公開ソースの既定ビルドには入りません。[詳しい適用範囲とクレジット](ASSET-LICENSES.md)。

当プロジェクトが許諾できる範囲で、書き出したWAV・MIDIはクレジット表記なしで楽曲や映像に使えます。商用利用も可能です。持ち込んだ第三者素材には、その利用条件が適用されます。

## 配布物の構成（SBOM）

オフライン試用向けのZIPは [v0.2.79 α版のRelease](https://github.com/aho1go/kinoko-studio/releases/tag/v0.2.79) から取得できます。ZIP内の `README.md` の末尾に、その版に含まれるコード・画像・音源バンクとハッシュが表で載っています。機械で照合する場合は同梱の `bom.json` を使ってください。
