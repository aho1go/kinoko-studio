# 共鳴モード表の候補（#116）

内蔵素材の VCSL-Cym1／Cym2（CC0）の mp の単打から、`tools/fit-modes.cjs` で作った共鳴モード表です。各行は `[周波数 Hz, 時定数 tau, 励振の重み w, 揺れの向き pull]` で、エンジンの `modes` と同じ形です。

エンジン 1.0 は、この表を `web/factory-modes.js`（`tools/emit-factory-modes.cjs` で生成。手で編集しない）として読み込みます。
- VCSL-Cym1／Cym2 の内蔵素材と、同じ WAV を手元から読み込んだ場合は、それぞれの表をそのまま使います（元の WAV の FNV-1a ハッシュで判定）。
- それ以外の素材（合成素材、利用者の WAV）は Cym1 の表を既定とし、外部 WAV は従来どおりその周波数を近くのピークに寄せます。
- 表の `w` には、表ごとの音量の係数 `level`（Cym1 0.284、Cym2 0.659）を掛けます。表を替える前の既定のロールと、全体の RMS がそろうように一度だけ合わせた値です（他の設定では ±3 dB 程度の差が残ります）。

| ファイル | 元の録音 | SHA-256 |
|---|---|---|
| `vcsl-cym1.fit-v1.json` | `susCymb1_hit_mp1.wav` | `426238ad…` |
| `vcsl-cym2.fit-v1.json` | `susCymb2_hit_mp1.wav` | `94e7485a…` |

## 作り直す・確かめる

```sh
python3 tools/prepare-vcsl.py --set cym1 --source-dir /tmp/vcsl/src-cym1 --output /tmp/vcsl/out-cym1 --fetch
node tools/fit-modes.cjs /tmp/vcsl/src-cym1/susCymb1_hit_mp1.wav --name VCSL-Cym1 --check tools/modes/vcsl-cym1.fit-v1.json
```

CI（`preview.yml`）は、検証済みの VCSL の元 WAV から表を作り直し、ここに置いた表と一致することを毎回確かめます。CPU による `Math.*` の最後の桁の違い（#103）で丸めが変わる場合に備えて、保存した桁の1単位までの差は許容します。

## 作り方（`fit: v1`）

1. 打った瞬間から 0.08 秒後以降のスペクトル（FFT 32768）で、380〜5600 Hz の局所的なピークを探します。周辺 ±1/8 オクターブの中央値より 6 dB 以上高いものが対象です。
2. 0.05 秒ごとのスペクトル（FFT 16384）で各ピークの減衰を追い、dB と時間の直線の傾きから時定数を求めます。12 秒より遅く減るもの（ハムや雑音）は除外します。
3. 1/3 オクターブごとに最も強いピークを1本ずつ取ってから、残りを強い順に取ります。1/3 オクターブあたり3本まで、近すぎる組（0.35% 未満）は除き、28組にします。
4. エンジンのモデルへの換算（定数はすべて JSON の `fit` に記録）:
   - `tau`：測った時定数の中央値を 0.5 秒にそろえ、比の平方根で広げます（0.25〜0.75）。
   - `w`：最初の強さ（dB）を、最大を 0.47 として振幅の平方根で並べます（下限 0.05）。
   - `pull`：録音から測れないので、1.5 kHz 付近で最大になる規則で決め、符号を交互にします。

入力は VCSL の元 WAV（CC0）だけです。換算の定数（`tau` の中央値 0.5、`w` の最大 0.47、`pull` の形）は、今のエンジンの音量と響きの尺度に合わせて選んだ設計上の値です。

## 聴き比べ

```sh
node tools/compare-modes.cjs web/out/Kinoko-Studio.html /tmp/vcsl/out-cym1/PlatePCM.bin tools/modes/vcsl-cym1.fit-v1.json /tmp/listen-cym1
```

今の表（A）と候補（B）で同じ設定の WAV を作ります。音量が大きい方が良く聞こえやすいので、B は A と同じ全体の音量にそろえ、そろえる前の差を `README.txt` に書きます。作った WAV はコミットしないでください。
