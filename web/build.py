"""Bundle Kinoko Studio offline. Supply locally licensed recordings or generate test tones."""
from argparse import ArgumentParser
from base64 import b64encode
from hashlib import sha256
import json
from os import environ
from pathlib import Path
import re
import struct

here = Path(__file__).resolve().parent
parser = ArgumentParser(description=__doc__)
parser.add_argument('--base', type=Path, help='deprecated compatibility flag; only the CWB1 bank is needed')
parser.add_argument('--bank', type=Path, required=True, help='three-layer CWB1 sample bank')
parser.add_argument('--output', type=Path, default=here / 'out' / 'Kinoko-Studio.html')
parser.add_argument('--version', default=environ.get('KINOKO_RELEASE_VERSION'),
                    help='release version X.Y.Z (or KINOKO_RELEASE_VERSION); omit for Preview')
parser.add_argument('--bom', type=Path, help='also write a CycloneDX 1.7 inventory of this HTML build')
parser.add_argument('--asset-kind', choices=('recorded', 'synthetic', 'vcsl-cc0'),
                    help='classify the supplied bank when writing a BOM')
parser.add_argument('--vcsl-cym2', type=Path, help='directory of the verified second VCSL bank')
parser.add_argument('--official-logo', type=Path, help='official Office A.H.O data supplied outside the source tree')
parser.add_argument('--help-link', dest='help_link', action='store_true', default=environ.get('KINOKO_PAGES_HELP') == '1',
                    help='show a Help link to the Pages help (#111): beta -> /beta/help/, '
                         'release X.Y.Z -> /v/X.Y/help/ (or KINOKO_PAGES_HELP=1); omit until Pages is live')
parser.add_argument('--share-meta', dest='share_meta', action='store_true', default=environ.get('KINOKO_PAGES_HELP') == '1',
                    help='add a description and link-preview (OGP) tags for the Pages site (#125): beta -> /beta/, '
                         'release -> / (or KINOKO_PAGES_HELP=1, like --help-link); omit for every other build')
parser.add_argument('--channel', choices=('beta',),
                    help='Pages channel (#109): beta adds a banner, noindex and a Beta label; omit for every other build')
args = parser.parse_args()
if bool(args.vcsl_cym2) != (args.asset_kind == 'vcsl-cc0'):
    parser.error('the CC0 build requires both VCSL banks and a BOM')
if bool(args.bom) != bool(args.asset_kind):
    parser.error('--bom and --asset-kind must be supplied together')
if args.bom and args.bom.resolve() == args.output.resolve():
    parser.error('--bom and --output must be different paths')

# Record each actual input at the point of consumption, not from a file glob.
# Different DSP versions may include the exact same source file.
inputs = {}
provenance = {}

def read_input(path, role, *, label=None):
    name = label or f'web/{path.relative_to(here).as_posix()}'
    if name not in inputs:
        inputs[name] = (role, path.read_bytes())
    return inputs[name][1]

def read_source(name, role, encoding='utf-8'):
    # Match pathlib.read_text()'s universal newline handling.
    return read_input(here / name, role).decode(encoding).replace('\r\n', '\n').replace('\r', '\n')

def add(s, key, value):
    token = f'%%{key}%%'
    if token not in s:
        parser.error(f'HTML template is missing {token}')
    return s.replace(token, value)

def hashes(data):
    return [{'alg': 'SHA-256', 'content': sha256(data).hexdigest()}]

def prop(name, value):
    return {'name': f'kinoko:{name}', 'value': value}

def make_bom(page, version, default_engine, engines, kind):
    # No timestamp or random serial: rebuilding the same release must give
    # identical ZIP bytes so interrupted uploads can resume without rewriting.
    return {
        '$schema': 'https://cyclonedx.org/schema/bom-1.7.schema.json',
        'bomFormat': 'CycloneDX',
        'specVersion': '1.7',
        'version': 1,
        'metadata': {
            'component': {
                'type': 'application', 'bom-ref': 'kinoko-studio-html',
                'name': 'Kinoko-Studio.html', 'version': version or 'preview',
                'hashes': hashes(page),
            },
            'properties': [
                prop('asset-kind', kind), prop('dsp-default', default_engine),
                prop('source-code-license', 'Apache-2.0'),
                *(prop('dsp-version', v) for v in sorted(engines)),
            ],
        },
        'components': [
            {
                'type': 'file', 'bom-ref': f'input:{name}', 'name': name,
                'hashes': hashes(data), 'properties': [prop('input-role', role)],
                **provenance.get(name, {}),
            }
            for name, (role, data) in sorted(inputs.items())
        ],
    }
if args.version is not None and not re.fullmatch(r'(?:0|[1-9][0-9]*)[.](?:0|[1-9][0-9]*)[.](?:0|[1-9][0-9]*)', args.version):
    parser.error('--version must be X.Y.Z, with no v prefix or leading zeroes')
build_label = 'Preview' if args.version is None else f'v{args.version}'
# The released site URL is fixed by the repository name (#109); a downloaded beta still links to it.
PAGES_URL = 'https://aho1go.github.io/kinoko-studio/'
if args.channel == 'beta':
    build_label = 'Beta' if args.version is None else f'v{args.version} Beta'
    channel_head = ('\n<meta name="robots" content="noindex">'
                    '\n<style>.channel-banner{margin:0 0 12px;padding:.5em .8em;border:1px solid var(--badge-edge);border-radius:8px;'
                    'color:var(--badge-ink);background:var(--badge);font-size:.88rem}.channel-banner a{color:inherit;font-weight:650}</style>')
    channel_banner = ('\n<p class="channel-banner" role="note">ベータ版（開発中）です。動作や音が予告なく変わることがあります。'
                      f'<a href="{PAGES_URL}">リリース版はこちら</a></p>')
else:
    channel_head = channel_banner = ''
# Help link (#111): an absolute URL, so a downloaded HTML still reaches the help; versioned for
# releases, so an archived minor keeps pointing at its own help. No link unless asked for.
help_url = None
if args.help_link:
    if args.channel == 'beta':
        help_url = PAGES_URL + 'beta/help/'
    elif args.version is not None:
        help_url = PAGES_URL + 'v/' + '.'.join(args.version.split('.')[:2]) + '/help/'
    else:
        parser.error('--help-link needs --channel beta or --version X.Y.Z')
# Project links (#111, #133): Help, X and GitHub as small icon links, shown with the Help link.
X_URL = 'https://x.com/aho1go'
REPO_URL = 'https://github.com/aho1go/kinoko-studio'
ICON_HELP = ('<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" stroke-width="1.5"/>'
             '<path d="M6.1 6.2a1.95 1.95 0 1 1 2.7 1.8c-.5.2-.8.6-.8 1.1v.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>'
             '<circle cx="8" cy="11.6" r=".9" fill="currentColor"/></svg>')
ICON_X = ('<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17'
          'l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>')
ICON_GITHUB = ('<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59'
               '.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53'
               '.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15'
               '-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92'
               '.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38'
               'A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>')
NEW_TAB = '<span class="sr-only">（新しいタブで開きます）</span>'
if help_url:
    link = (f'<a class="help-link" href="{help_url}" target="_blank" rel="noopener">ヘルプ'
            '<span aria-hidden="true">↗</span>' + NEW_TAB + '</a>')
    header_links = ('<nav class="project-links" aria-label="関連リンク">'
                    f'<a class="help-link" href="{help_url}" target="_blank" rel="noopener">{ICON_HELP}<span>ヘルプ</span>{NEW_TAB}</a>'
                    f'<a class="icon-link" href="{X_URL}" target="_blank" rel="noopener" title="X（@aho1go）">{ICON_X}'
                    f'<span class="sr-only">X（@aho1go）</span>{NEW_TAB}</a>'
                    f'<a class="icon-link" href="{REPO_URL}" target="_blank" rel="noopener" title="GitHub のリポジトリ">{ICON_GITHUB}'
                    f'<span class="sr-only">GitHub のリポジトリ</span>{NEW_TAB}</a></nav>')
    help_head = ('\n<style>.help-link{color:var(--muted);font-size:.77rem;white-space:nowrap}'
                 '.help-link span[aria-hidden]{margin-inline-start:.15em}'
                 '.project-links{display:flex;align-items:center;gap:.2rem}'
                 '.project-links a{display:inline-flex;align-items:center;gap:.3em;min-height:1.9rem;padding:0 .4rem;border-radius:6px;'
                 'color:var(--muted);text-decoration:none}'
                 '.project-links a:hover{color:var(--text);background:var(--button)}'
                 '.project-links a:focus-visible{outline:2px solid var(--accent);outline-offset:1px}'
                 '.project-links svg{width:1rem;height:1rem;flex:none}.project-links .icon-link svg{width:.95rem;height:.95rem}</style>')
    help_header, help_footer = header_links, ' ' + link
else:
    help_head = help_header = help_footer = ''
# Link previews (#125): absolute URLs, one shared card with no official logo (pages/share-card.png).
SHARE_DESCRIPTION = ('サスペンデッド・シンバルのロールを、打ち始めから余韻まで作るブラウザの音源です。'
                     'インストール不要で、オフラインでも使えます。WAV と MIDI を書き出せます。')
share_head = ''
if args.share_meta:
    if args.channel == 'beta':
        share_url, share_title = PAGES_URL + 'beta/', 'Kinoko Studio（ベータ版）'
        description = '開発中のベータ版です。' + SHARE_DESCRIPTION
    elif args.version is not None:
        share_url, share_title, description = PAGES_URL, 'Kinoko Studio', SHARE_DESCRIPTION
    else:
        parser.error('--share-meta needs --channel beta or --version X.Y.Z')
    share_head = ''.join([
        f'\n<meta name="description" content="{description}">',
        '' if args.channel == 'beta' else f'\n<link rel="canonical" href="{share_url}">',
        '\n<meta property="og:type" content="website">',
        '\n<meta property="og:site_name" content="Kinoko Studio">',
        '\n<meta property="og:locale" content="ja_JP">',
        f'\n<meta property="og:title" content="{share_title} · Suspended Cymbal Roll Designer">',
        f'\n<meta property="og:description" content="{description}">',
        f'\n<meta property="og:url" content="{share_url}">',
        f'\n<meta property="og:image" content="{PAGES_URL}share-card.png">',
        '\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">',
        '\n<meta property="og:image:alt" content="金色のシンバルをかぶり、マレットを2本持ったキノコのキャラクターと、Kinoko Studio の文字">',
        '\n<meta name="twitter:card" content="summary_large_image">',
    ])
engine_version = read_source('engine-version.txt', 'dsp-selection', 'ascii').strip()
if not re.fullmatch(r'(?:0|[1-9][0-9]*)[.](?:0|[1-9][0-9]*)', engine_version):
    parser.error('engine-version.txt must contain a version X.Y')
files = {'WORKER':'render-worker.js','SPECTRO_UI':'spectrogram-ui.js','KINOKO_PLAYER':'kinoko-player.js','APP':'app.js'}
s = add(add(read_source('index.in.html', 'html-template'), 'BUILD_LABEL', build_label), 'ENGINE_VERSION', engine_version)
s = add(add(s, 'CHANNEL_HEAD', channel_head + share_head + help_head), 'CHANNEL_BANNER', channel_banner)
s = add(add(s, 'HELP_HEADER', help_header), 'HELP_FOOTER', help_footer)
for key, name in files.items():
    s = add(s, key, read_source(name, 'bundled-javascript'))
# Each engine's implementation has a private lexical scope. The same registry
# is embedded once and reused by the page and offline Worker.
# One engine for now. A future version that changes the sound bundles a frozen copy of
# this one under its own key (#77); tests register a dummy second version to keep the
# routing exercised.
engine_sources = {
    '1.0': ('factory-modes.js', 'resonance.js', 'plate.js', 'sample.js', 'spectrogram.js', 'midi.js'),
}
engine_api = (
    'RATE START defaults limit filterCoefficients loadPlate externalWav '
    'isSingle accentFrames linkedFinish stopTime beatSec blendBounds handPositions '
    'rollSpeedTarget forceAt blendAtTime auditionRenderer strikeTrace spectrogram '
    'fftMarkers spreadBands midiPerformance bandSpectralSpread inspectRender'
).split()
if engine_version not in engine_sources:
    parser.error('default DSP version is not registered')
engines = []
for version, modules in engine_sources.items():
    source = '\n'.join(read_source(name, 'bundled-javascript') for name in modules)
    api = ','.join(engine_api)
    engines.append(f'"{version}":(()=>{{\n{source}\nreturn Object.freeze({{version:"{version}",{api}}});\n}})()')
registry = read_source('util.js', 'bundled-javascript') + '\n' + 'const kinokoEngines=Object.freeze({' + ',\n'.join(engines) + '});\n'
registry += f'const kinokoDefaultEngineVersion="{engine_version}";'
s = add(s, 'ENGINE', registry)
art = {
    'KINOKO_' + name.upper().replace('-', '_'): here / f'kinoko-{name}.png'
    for name in ('still', 'right-arm', 'left-arm', 'body', 'cymbal')
}
def vcsl_bank(bank_path, label, number):
    data = read_input(bank_path, 'bundled-audio-bank', label=label)
    manifest = json.loads((bank_path.parent / 'SOURCE.json').read_text(encoding='utf-8'))
    upstream = 'c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e'
    prefix = f'https://raw.githubusercontent.com/sgossner/VCSL/{upstream}/Idiophones/Struck%20Idiophones/Suspended%20Cymbal%20{number}/'
    expected = [f'susCymb{number}_hit_{name}.wav' for name in ('mp1', 'fff1')]
    samples = manifest['samples']
    if (manifest.get('schema') != 1 or manifest['source']['commit'] != upstream
            or manifest['license']['id'] != 'CC0-1.0'
            or manifest['bank']['sha256'] != sha256(data).hexdigest()
            or [record['filename'] for record in samples] != expected
            or any(record['url'] != prefix + record['filename'] or not re.fullmatch('[0-9a-f]{64}', record['sha256']) for record in samples)):
        parser.error('VCSL source manifest does not match the requested bank')
    if len(data) < 12 or data[:4] != b'CWB2' or manifest['format']['magic'] != 'CWB2':
        parser.error('expected a VCSL CWB2 bank')
    offset = 4
    for role, row in zip(('roll', 'accent'), samples):
        if offset + 4 > len(data) or row['role'] != role:
            parser.error('incomplete VCSL audio bank')
        count = struct.unpack_from('<I', data, offset)[0]
        offset += 4
        wav = data[offset:offset + count]
        if len(wav) != count or len(wav) < 44 or sha256(wav).hexdigest() != row['sha256']:
            parser.error('embedded VCSL WAV does not match its digest')
        offset += count
    if offset != len(data):
        parser.error('unexpected payload in VCSL bank')
    provenance[label] = {
        'licenses': [{'license': {'id': 'CC0-1.0'}}],
        'externalReferences': [
            {'type': 'other', 'url': row['url'], 'comment': row['filename'],
             'hashes': [{'alg': 'SHA-256', 'content': row['sha256']}]} for row in samples
        ],
    }
    return data

if args.asset_kind == 'vcsl-cc0':
    bank = vcsl_bank(args.bank, 'bundled-plate-bank', 1)
    bright = vcsl_bank(args.vcsl_cym2 / 'PlatePCM.bin', 'bundled-vcsl-cym2-bank', 2)
    factory = json.dumps({'bright': b64encode(bright).decode('ascii')})
else:
    bank = read_input(args.bank, 'bundled-audio-bank', label='bundled-plate-bank')
    factory = 'null'
s = add(s, 'FACTORY_SAMPLES', factory)
s = add(s, 'BANK', b64encode(bank).decode('ascii'))
official_mark = ''
brand = 'Instrument Lab'
if args.official_logo:
    logo = read_input(args.official_logo, 'official-brand', label='official-brand/office-aho-logo.png')
    if sha256(logo).hexdigest() != '71fa9c44dfb9848b6c6c83e5d9ea1d6a2dfa66c68d1a94e9c8abbfe427f083f9':
        parser.error('official Office A.H.O logo is not the expected file')
    encoded = b64encode(logo).decode('ascii')
    official_mark = f'<span class="brand-mark"><img src="data:image/png;base64,{encoded}" alt="" width="21" height="25"></span>'
    brand = 'Office A.H.O / Instrument Lab'
s = add(add(s, 'OFFICIAL_MARK', official_mark), 'BRAND', brand)
for key, path in art.items():
    s = add(s, key, b64encode(read_input(path, 'bundled-image')).decode('ascii'))
    provenance[f'web/{path.name}'] = {'licenses': [{'license': {'id': 'CC-BY-4.0'}}]}
if re.search(r'%%[A-Z_]+%%', s):
    parser.error('unbundled HTML token')
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(s, encoding='utf-8')
if args.bom:
    page = args.output.read_bytes()
    args.bom.parent.mkdir(parents=True, exist_ok=True)
    bom = make_bom(page, args.version, engine_version, engine_sources, args.asset_kind)
    args.bom.write_text(json.dumps(bom, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
