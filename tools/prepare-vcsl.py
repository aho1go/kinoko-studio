#!/usr/bin/env python3
"""Build a CWB2 bank from two exact CC0 VCSL recordings (Python stdlib only)."""
import argparse
import hashlib
from io import BytesIO
import json
from pathlib import Path
import struct
from urllib.parse import quote
from urllib.request import urlopen
import wave

COMMIT = "c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e"
REPO = "https://github.com/sgossner/VCSL"
RAW = f"https://raw.githubusercontent.com/sgossner/VCSL/{COMMIT}/"
DIR = "Idiophones/Struck Idiophones/Suspended Cymbal {}/"
INPUT_RATE = 44100
LICENSE_SHA = "a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499"
SAMPLES = (
    ("roll", "susCymb1_hit_mp1.wav", "426238ad2bfadab07895c7b8f89204fed623d865693cc02d72c68627a86df75e"),
    ("accent", "susCymb1_hit_fff1.wav", "993ceb041adaad19c88042e9d6e66707c30eda6e44a5a263d68bb4a3cdb2ca02"),
)
CYM2_SAMPLES = (
    ("roll", "susCymb2_hit_mp1.wav", "94e7485a7bc9c52a960aae558a88a0ecdadd4d53af2c22dc97fa4ce1c0e968d7"),
    ("accent", "susCymb2_hit_fff1.wav", "715edddcffc1e5aa7395c9ebe91b6396aa7665fa854b26d37e20953f046ac6f1"),
)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def verified(source_dir, name, url, expected_sha, fetch):
    p = source_dir / name
    if fetch and not p.exists():
        with urlopen(url, timeout=30) as r:
            data = r.read(8 * 1024 * 1024 + 1)
        if sha(data) != expected_sha:
            raise ValueError(f"unexpected upstream digest for {name}")
        p.write_bytes(data)
    data = p.read_bytes()
    if sha(data) != expected_sha:
        raise ValueError(f"unexpected local digest for {name}")
    return data


def validate_wav(data):
    with wave.open(BytesIO(data), "rb") as wav:
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (INPUT_RATE, 2, 2):
            raise ValueError("expected 44.1 kHz stereo PCM16")
        n = wav.getnframes()
        if not INPUT_RATE < n <= 30 * INPUT_RATE:
            raise ValueError("expected 1–30 sec recording")
        if len(wav.readframes(n)) != n * 4:
            raise ValueError("short WAV data")
    return n


def build(source_dir, output, fetch=False, sample_set="cym1"):
    if sample_set not in {"cym1", "cym2"}:
        raise ValueError("unsupported VCSL sample set")
    instrument = 1 if sample_set == "cym1" else 2
    directory = DIR.format(instrument)
    if source_dir.resolve() == output.resolve():
        raise ValueError("source and output directories must differ")
    if fetch:
        source_dir.mkdir(parents=True, exist_ok=True)
    license_url = RAW + "LICENSE"
    license_data = verified(source_dir, "LICENSE", license_url, LICENSE_SHA, fetch)
    # A bank stores the original clips verbatim; deployment can decode
    # them through the same player paths as manually imported WAVs.
    parts = [b"CWB2"]
    records = []
    for role, filename, digest in (SAMPLES if instrument == 1 else CYM2_SAMPLES):
        url = RAW + quote(directory + filename)
        wav = verified(source_dir, filename, url, digest, fetch)
        frames = validate_wav(wav)
        parts.extend((struct.pack("<I", len(wav)), wav))
        records.append(dict(role=role, recorded_dynamic=filename.rsplit("_", 1)[1][:-5],
                            filename=filename, url=url, sha256=digest,
                            input_frames=frames, frames=frames, bytes=len(wav)))
    bank = b"".join(parts)
    manifest = {
        "schema": 1,
        "license": {"id": "CC0-1.0", "url": "https://creativecommons.org/publicdomain/zero/1.0/",
                    "source_url": license_url, "sha256": LICENSE_SHA},
        "source": {"name": "Versilian Community Sample Library", "commit": COMMIT,
                   "set": f"VCSL-Cym{instrument}", "instrument": f"Suspended Cymbal {instrument}",
                   "url": f"{REPO}/tree/{COMMIT}/{quote(directory.rstrip('/'))}"},
        "format": {"magic": "CWB2", "sample_rate_hz": INPUT_RATE, "channels": 2, "encoding": "wav_pcm_s16le"},
        "bank": {"filename": "PlatePCM.bin", "sha256": sha(bank)},
        "samples": records,
        "processing": {"resampler": "none", "trim": "none", "normalization": "none"},
    }
    output.mkdir(parents=True, exist_ok=True)
    (output / "PlatePCM.bin").write_bytes(bank)
    (output / "VCSL-CC0-LICENSE.txt").write_bytes(license_data)
    (output / "SOURCE.json").write_bytes((json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode())
    return manifest


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source-dir", type=Path, required=True,
                   help="directory containing the pinned original WAVs and upstream LICENSE")
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--set", dest="sample_set", choices=("cym1", "cym2"), default="cym1",
                   help="Cymbal 1 (default) or Cymbal 2; both use mp1 roll and fff1 accent")
    p.add_argument("--fetch", action="store_true", help="fetch only missing, pinned originals from GitHub")
    args = p.parse_args()
    try:
        manifest = build(args.source_dir, args.output, args.fetch, args.sample_set)
    except (OSError, EOFError, ValueError, wave.Error) as e:
        p.exit(1, f"{p.prog}: {e}\n")
    print(manifest["bank"]["sha256"])


if __name__ == "__main__":
    main()
