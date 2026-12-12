<h1 align="center">
  <img src="artwork/kinoko/readme-banner-light.svg#gh-light-mode-only" width="1280" alt="Kinoko Studio: Suspended Cymbal Roll Designer, Office A.H.O. A mushroom mascot wearing a golden cymbal and holding a mallet in each hand.">
  <img src="artwork/kinoko/readme-banner-dark.svg#gh-dark-mode-only" width="1280" alt="Kinoko Studio: Suspended Cymbal Roll Designer, Office A.H.O. A mushroom mascot wearing a golden cymbal and holding a mallet in each hand.">
</h1>

<p align="center"><a href="README.md">日本語</a> · <strong>English</strong></p>

<p align="center">
  <a href="https://aho1go.github.io/kinoko-studio/">Teaser</a>
  · <a href="https://aho1go.github.io/kinoko-studio/beta/"><strong>Try the beta in your browser</strong></a>
  · <a href="https://github.com/aho1go/kinoko-studio/releases/download/v0.2.79/Kinoko-Studio.zip">Offline alpha (ZIP)</a>
  · <a href="#how-to-use">How to use</a>
  · <a href="#development">Development</a>
</p>

Kinoko Studio is an offline instrument for designing suspended cymbal rolls, from the first strokes through the final stroke and the ring that follows. It starts from recordings of a real cymbal, and lets you change how the mallets strike, where the left and right hands hit, and how the plate resonates, checking the result by ear and on graphs.

> **The app and its help are in Japanese for now.** This English page is a guide to what the app does. English UI and help are planned.

![The Kinoko Studio performance screen: the mascot and playback controls at the top left, and the tempo, roll length, mallet and strike position settings below (light)](artwork/kinoko/readme-studio-light.webp#gh-light-mode-only)
![The Kinoko Studio performance screen: the mascot and playback controls at the top left, and the tempo, roll length, mallet and strike position settings below (dark)](artwork/kinoko/readme-studio-dark.webp#gh-dark-mode-only)

[☀️ Light](artwork/kinoko/readme-studio-light.webp) ／ [🌙 Dark](artwork/kinoko/readme-studio-dark.webp)

## How to use

**The first stable release is in preparation.** The home page currently shows a teaser, and the beta is available to try. The app uses the built-in VCSL-Cym1 and VCSL-Cym2 recordings, with a resonance mode table rebuilt from the same recordings. For the controls, sources, analysis and export, see the [help pages](https://aho1go.github.io/kinoko-studio/beta/help/) (in Japanese).

1. Open the [beta](https://aho1go.github.io/kinoko-studio/beta/) to try the app in your browser. For offline testing, download the [older alpha ZIP (v0.2.79)](https://github.com/aho1go/kinoko-studio/releases/download/v0.2.79/Kinoko-Studio.zip), extract it, and open `Kinoko-Studio.html`. The ZIP is not the browser beta.
2. Set the tempo, the roll length, the mallet and the strike positions, then **generate the waveform (波形を生成) → play (再生)**. After you change a setting, generate again to hear it. A/B lets you compare two settings.
3. Save WAV or MIDI from **Export (書き出し)** at the bottom of the page. WAV can be 16-bit PCM, 24-bit PCM or 32-bit float. The monitor volume does not affect the exported level.

| What you can do | What you can adjust or check |
| --- | --- |
| Use a source | The built-in source, or your own WAV/AIFF (compressed audio such as MP3 is not supported) |
| Build the roll | Left and right strike positions, strike strength and speed, softness, the mallet's wrap and core, the cup's tone |
| Shape the ending | A final or mid-roll accent, a filter for the accent, damping, the ring of the accent WAV (up to 30 s for your own files) |
| Inspect the sound | A spectrogram, the internal resonance modes, RMS, strikes and the WAV waveform on one time axis; zoom in and click to check a spot |
| Keep your settings | Save and load preset JSON. Your own WAV/AIFF files are not stored in the JSON, so choose the same file again when you restore |

The roll and the accent can use different sources. To use the same source, choose **Use the roll's source (ロールの素材を使う)** on the accent side.

![Sound over time: a spectrogram overlaid with resonance modes, RMS, left and right strikes and the stereo WAV waveform (light)](artwork/kinoko/readme-analysis-light.webp#gh-light-mode-only)
![Sound over time: a spectrogram overlaid with resonance modes, RMS, left and right strikes and the stereo WAV waveform (dark)](artwork/kinoko/readme-analysis-dark.webp#gh-dark-mode-only)

[☀️ Light](artwork/kinoko/readme-analysis-light.webp) ／ [🌙 Dark](artwork/kinoko/readme-analysis-dark.webp)

*The screenshot is a development build that uses synthetic test material, not the credited recordings.*

## Development

The HTML version is the current focus. You can build and check it with synthetic material, without any recordings.

```sh
python3 tools/fixture.py
python3 web/build.py --bank assets-local/PlatePCM.bin
node web/test.cjs
```

Open the generated `web/out/Kinoko-Studio.html` in a browser. Use the recordings to judge the sound. The mallet and cup models are approximations for musical expression.

## Built-in sources

The factory presets **VCSL-Cym1** (standard) and **VCSL-Cym2** (brighter) use Versilian Studios' [Versilian Community Sample Library](https://github.com/sgossner/VCSL) (CC0 1.0). After applying a preset, you can still choose the roll and accent sources separately.

| Preset | Original recordings (single hits) |
| --- | --- |
| [VCSL-Cym1](https://github.com/sgossner/VCSL/tree/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/Idiophones/Struck%20Idiophones/Suspended%20Cymbal%201) | `susCymb1_hit_mp1.wav`, `susCymb1_hit_fff1.wav` |
| [VCSL-Cym2](https://github.com/sgossner/VCSL/tree/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/Idiophones/Struck%20Idiophones/Suspended%20Cymbal%202) | `susCymb2_hit_mp1.wav`, `susCymb2_hit_fff1.wav` |

In both, the roll uses a single mp hit recording; it does not switch to other recordings by strike strength. The accent uses a separate fff recording. The original WAVs are stored as they are, and the app converts them to 48 kHz. The roll uses the start of the hit, and the accent uses the recorded ring (up to 30 s). CC0 applies to these recordings. The ZIP includes their source, processing and hashes, and the upstream license text. Loading a JSON from an old version that names the old "built-in" source selects the current default source, so the tone will not match the old version.

## License and exported audio

The source code is licensed under [Apache-2.0](LICENSE), the VCSL recordings are CC0 1.0, and the mushroom illustrations and the owner's own recordings, where marked, are CC BY 4.0. The official Office A.H.O logo is handled separately and is not included in the default build from the public source. See [the full scope and credits](ASSET-LICENSES.md) (in Japanese).

To the extent this project can grant it, you may use the exported WAV and MIDI in music and video without credit, including commercial use. Third-party material you load yourself remains under its own terms.

## Contents of the distribution (SBOM)

Get the offline test ZIP from the [v0.2.79 alpha release](https://github.com/aho1go/kinoko-studio/releases/tag/v0.2.79). The end of `README.md` in the ZIP lists the code, images and sound banks of that version with their hashes. For machine checks, use the included `bom.json`.
