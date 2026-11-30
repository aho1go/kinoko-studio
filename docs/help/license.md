# ライセンスとクレジット {#top}

## 書き出した WAV・MIDI {#output}

Kinoko Studio から書き出した WAV・MIDI は、当プロジェクトが許諾できる範囲で、楽曲・映像などの制作物にクレジット表記なしで使用・公開できます。商用利用もできます。

ご自身で読み込んだ素材を使った場合は、その素材の利用条件が適用されます（[素材の権利](sources.md#rights)）。

## Kinoko Studio のライセンス {#license}

| 対象 | ライセンス |
| --- | --- |
| ソースコード | Apache License 2.0 |
| 内蔵の録音（VCSL） | CC0 1.0 |
| キノコのマスコットのイラストと、その部品 | CC BY 4.0（クレジット：Office A.H.O） |
| Office A.H.O の公式ロゴ | © Office A.H.O。上のライセンスの対象外です |

公式ロゴは公式Releaseと公式Pagesの安定版にだけ含め、ベータ版には入りません。第三者の配布用ロゴとしての利用は許諾していません。改変した版や第三者が配布する版を、公式のものと誤解させる用途には使わないでください。

## 内蔵の録音の出典 {#credits}

内蔵の素材 VCSL-Cym1 と VCSL-Cym2 は、Versilian Studios の [Versilian Community Sample Library（VCSL）](https://github.com/sgossner/VCSL) の録音を使っています（CC0 1.0）。

| 内蔵の素材 | 元の録音 |
| --- | --- |
| VCSL-Cym1 | Suspended Cymbal 1：`susCymb1_hit_mp1.wav`（ロール）、`susCymb1_hit_fff1.wav`（強打） |
| VCSL-Cym2 | Suspended Cymbal 2：`susCymb2_hit_mp1.wav`（ロール）、`susCymb2_hit_fff1.wav`（強打） |

元の WAV をそのまま格納し、アプリの中で 48 kHz に変換して使います。CC0 はこれらの録音についての表示です。

## 配布物の構成 {#sbom}

公式の配布 ZIP には、`README.md` と `bom.json`（CycloneDX 形式の部品表）が入っています。その版に含まれるコード・画像・音源とハッシュを確かめられます。
