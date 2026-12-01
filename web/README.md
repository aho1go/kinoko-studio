# Kinoko Studio · HTML 開発

録音がなくても、合成素材で単体HTMLのビルドとテストができます。Python 3 と Node.js を用意し、リポジトリのルートから実行してください。

```sh
python3 tools/fixture.py
python3 web/build.py --bank assets-local/PlatePCM.bin
node web/test.cjs
```

生成先は `web/out/Kinoko-Studio.html` です。ブラウザで開きます。このビルドの内蔵素材は動作確認用の合成音です。操作や書き出しは[公開ヘルプ](https://aho1go.github.io/kinoko-studio/help/)を参照してください。

## 追加のテスト

```sh
node web/test-sample-tail.cjs
node web/test-kinoko.cjs
node web/test-manual.cjs --worker
node web/test-manual.cjs  # Worker が使えない場合の模擬検証
node web/test-manual.cjs --worker --accent-source
node web/test-manual.cjs --accent-source
node web/test-output-protection.cjs
node web/test-manual.cjs --worker --output-protection
node web/test-manual.cjs --output-protection
```

Node.js のテストに加えて、実際のブラウザでの再生や保存は別途確認してください。`弱音比較-A.json` と `弱音比較-B.json` は、押し込みの設定を聴き比べるためのサンプルです。
