"""Offline tests using synthetic WAVs, no network or upstream recordings."""
import importlib.util
from io import BytesIO
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
import wave

spec = importlib.util.spec_from_file_location("prepare_vcsl", Path(__file__).with_name("prepare-vcsl.py"))
tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tool)


def clip(frames, value, channels=2):
    with BytesIO() as buffer:
        with wave.open(buffer, "wb") as out:
            out.setparams((channels, 2, tool.INPUT_RATE, frames, "NONE", "not compressed"))
            out.writeframes(struct.pack("<h", value) * channels * frames)
        return buffer.getvalue()


class PrepareTest(unittest.TestCase):
    def test_manifest_and_verbatim_banks(self):
        for sample_set, table in (("cym1", tool.SAMPLES), ("cym2", tool.CYM2_SAMPLES)):
            with self.subTest(sample_set=sample_set), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                source = root / "in"
                source.mkdir()
                license_data = b"not a license: unit test only"
                (source / "LICENSE").write_bytes(license_data)
                originals = (clip(44105, 570), clip(48005, 1500))
                samples = []
                for (role, name, _), wav in zip(table, originals):
                    (source / name).write_bytes(wav)
                    samples.append((role, name, tool.sha(wav)))
                table_name = "SAMPLES" if sample_set == "cym1" else "CYM2_SAMPLES"
                with patch.object(tool, table_name, samples), patch.object(tool, "LICENSE_SHA", tool.sha(license_data)), patch.object(tool, "urlopen", side_effect=AssertionError("must not go online")):
                    out = root / "out"
                    m = tool.build(source, out, sample_set=sample_set)
                    manifest_data = (out / "SOURCE.json").read_bytes()
                    bank = (out / "PlatePCM.bin").read_bytes()
                    self.assertEqual(json.loads(manifest_data), m)
                    self.assertEqual(m["source"]["set"], "VCSL-Cym" + sample_set[-1])
                    self.assertEqual(m["format"]["sample_rate_hz"], 44100)
                    self.assertNotIn(str(root).encode(), manifest_data)
                    self.assertEqual(m["bank"]["sha256"], tool.sha(bank))
                    self.assertEqual((out / "VCSL-CC0-LICENSE.txt").read_bytes(), license_data)
                    self.assertEqual(bank[:4], b"CWB2")
                    self.assertEqual(len(m["samples"]), 2)
                    pos = 4
                    for r, original, frames, role, dynamic in zip(
                        m["samples"], originals, (44105, 48005), ("roll", "accent"), ("mp", "fff")
                    ):
                        self.assertEqual(r["role"], role)
                        self.assertEqual(r["recorded_dynamic"], dynamic)
                        self.assertEqual(r["input_frames"], frames)
                        self.assertEqual(r["frames"], frames)
                        self.assertEqual(r["bytes"], len(original))
                        self.assertEqual(r["sha256"], tool.sha(original))
                        length, = struct.unpack_from("<I", bank, pos)
                        self.assertEqual(length, len(original))
                        self.assertEqual(bank[pos+4:pos+4+length], original)
                        pos += 4 + length
                    self.assertEqual(pos, len(bank))
                    tool.build(source, root / "repeat", sample_set=sample_set)
                    self.assertEqual((root / "repeat" / "PlatePCM.bin").read_bytes(), bank)
                    self.assertEqual((root / "repeat" / "SOURCE.json").read_bytes(), manifest_data)
                    (source / samples[-1][1]).write_bytes(b"modified")
                    with self.assertRaisesRegex(ValueError, "unexpected local digest"):
                        tool.build(source, root / "reject", sample_set=sample_set)
                    self.assertFalse((root / "reject").exists())

    def test_rejects_wrong_or_truncated_wav_layout(self):
        with self.assertRaisesRegex(ValueError, "stereo PCM16"):
            tool.validate_wav(clip(44105, 5, channels=1))
        with self.assertRaisesRegex(ValueError, "short WAV"):
            tool.validate_wav(clip(44105, 5)[:-4])
        with self.assertRaisesRegex(ValueError, "1–30 sec"):
            tool.validate_wav(clip(44100, 5))


if __name__ == "__main__":
    unittest.main()
