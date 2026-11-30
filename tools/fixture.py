"""Build deterministic synthetic fixture assets. No recorded audio is used."""
from argparse import ArgumentParser
from array import array
from math import exp, pi, sin
from pathlib import Path
import struct
import sys
import wave

parser = ArgumentParser(description=__doc__)
parser.add_argument('--output', type=Path, default=Path('assets-local'))
d = parser.parse_args().output
d.mkdir(parents=True, exist_ok=True)
rate = 48000
n = 2 * rate
tones = (515, 753, 1249, 1913, 2749, 4123, 5393, 7311)
with (d / 'PlatePCM.bin').open('wb') as f:
    f.write(b'CWB1')
    for layer in range(3):
        a = array('h')
        for i in range(n):
            t = i / rate
            g = 1900 * (1 + .6 * layer) * (1 - exp(-t * (250 + 180 * layer)))
            modes = [sin(2 * pi * hz * t) * exp(-t * (1.85 + k * .38)) / (1 + .4 * k)
                     for k, hz in enumerate(tones)]
            mono = sum(modes)
            side = .16 * (modes[1] - modes[2] + modes[5])
            a.extend((round(g * (mono + side)), round(g * (mono - side))))
        if sys.byteorder != 'little':
            a.byteswap()
        f.write(struct.pack('<I', n))
        f.write(a.tobytes())
with wave.open(str(d / 'Reference.wav'), 'wb') as f:
    f.setparams((2, 2, rate, 0, 'NONE', 'not compressed'))
    f.writeframes(b'\0' * (4 * n))
