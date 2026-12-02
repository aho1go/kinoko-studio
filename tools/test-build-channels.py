#!/usr/bin/env python3
"""web/build.py: the beta channel (#109), the Help link (#111) and link previews (#125), on the synthetic fixture."""
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BANK = ROOT / "assets-local/PlatePCM.bin"
SITE = "https://aho1go.github.io/kinoko-studio/"


def load_site():
    import importlib.util
    spec = importlib.util.spec_from_file_location("pages_site", ROOT / "tools/pages-site.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def build(*args, env=None):
    with tempfile.TemporaryDirectory() as t:
        out = Path(t) / "k.html"
        e = {k: v for k, v in os.environ.items() if k not in ("KINOKO_PAGES_HELP", "KINOKO_RELEASE_VERSION")}
        e.update(env or {})
        r = subprocess.run([sys.executable, str(ROOT / "web/build.py"), "--bank", str(BANK), "--output", str(out), *args],
                           capture_output=True, text=True, env=e)
        return r, (out.read_text(encoding="utf-8") if out.exists() else "")


class Channels(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not BANK.exists():
            subprocess.run([sys.executable, str(ROOT / "tools/fixture.py")], check=True, capture_output=True)

    def links(self, page):
        """Help links: the icon link in the header (#133) and the text link in the footer (#111)."""
        header = re.findall(r'<a class="help-link" href="([^"]+)" target="_blank" rel="noopener"><svg [^>]*aria-hidden="true">.*?</svg>'
                            r'<span>ヘルプ</span><span class="sr-only">（新しいタブで開きます）</span></a>', page)
        footer = re.findall(r'<a class="help-link" href="([^"]+)" target="_blank" rel="noopener">ヘルプ'
                            r'<span aria-hidden="true">↗</span><span class="sr-only">（新しいタブで開きます）</span></a>', page)
        return header + footer

    def test_project_links(self):
        r, page = build("--version", "0.2.60", "--help-link")
        self.assertEqual(r.returncode, 0, r.stderr)
        nav = re.search(r'<nav class="project-links" aria-label="関連リンク">.*?</nav>', page).group(0)
        for url, name in (("https://x.com/aho1go", "X（@aho1go）"), ("https://github.com/aho1go/kinoko-studio", "GitHub のリポジトリ")):
            self.assertIn(f'href="{url}" target="_blank" rel="noopener"', nav)
            self.assertIn(f'<span class="sr-only">{name}</span>', nav, "icon links have a spoken name")
        self.assertNotIn("<img", nav, "inline icons only, nothing fetched")
        r, page = build("--channel", "beta")
        self.assertNotIn("project-links", page.split("</style>")[-1], "no links unless asked for")

    def test_default_has_neither(self):
        r, page = build()
        self.assertEqual(r.returncode, 0, r.stderr)
        for marker in ("help-link", "channel-banner", "noindex", "og:", 'name="description"', "canonical", "%%"):
            self.assertNotIn(marker, page)
        self.assertIn("· Preview</title>", page)

    def test_release_help_is_versioned(self):
        r, page = build("--version", "0.2.60", "--help-link")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.links(page), [SITE + "v/0.2/help/"] * 2, "header and footer")
        self.assertNotIn("noindex", page)
        r, page = build("--version", "1.10.3", env={"KINOKO_PAGES_HELP": "1"})
        self.assertEqual(self.links(page), [SITE + "v/1.10/help/"] * 2, "the release job sets the variable")

    def test_beta(self):
        r, page = build("--channel", "beta", "--help-link")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.links(page), [SITE + "beta/help/"] * 2)
        self.assertIn('<meta name="robots" content="noindex">', page)
        self.assertIn(f'<a href="{SITE}">リリース版はこちら</a>', page)
        self.assertIn("· Beta</title>", page)
        r, page = build("--channel", "beta")
        self.assertEqual(self.links(page), [], "no Help link unless asked for")
        # #139: the Pages job passes the release number of the beta commit.
        r, page = build("--channel", "beta", "--version", "0.2.61", "--help-link", "--share-meta")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn('<span class="build-version">v0.2.61 Beta</span>', page)
        self.assertIn("· v0.2.61 Beta</title>", page)
        self.assertEqual(self.links(page), [SITE + "beta/help/"] * 2, "still the beta help, not /v/0.2/")
        self.assertIn('<meta name="robots" content="noindex">', page)
        self.assertEqual(self.share(page)["og:url"], SITE + "beta/")
        self.assertNotIn("canonical", page)

    def share(self, page):
        return dict(re.findall(r'<meta (?:property|name)="((?:og|twitter):[a-z:_]+|description)" content="([^"]*)">', page))

    def test_share_meta(self):
        site = load_site()
        r, page = build("--version", "0.2.60", "--share-meta")
        self.assertEqual(r.returncode, 0, r.stderr)
        tags = self.share(page)
        self.assertEqual(tags["description"], site.SHARE_DESCRIPTION)
        self.assertEqual(tags["og:url"], SITE)
        self.assertEqual(tags["og:image"], SITE + "share-card.png")
        self.assertEqual(tags["twitter:card"], "summary_large_image")
        self.assertIn(f'<link rel="canonical" href="{SITE}">', page)
        self.assertLess(page.index("og:image"), page.index("<title>"), "in <head>")
        r, page = build("--version", "0.2.60", env={"KINOKO_PAGES_HELP": "1"})
        self.assertEqual(self.share(page)["og:url"], SITE, "the release job turns it on with the Help link")
        r, page = build("--channel", "beta", "--share-meta")
        tags = self.share(page)
        self.assertEqual(tags["og:url"], SITE + "beta/")
        self.assertTrue(tags["description"].startswith("開発中のベータ版です。"))
        self.assertIn("ベータ版", tags["og:title"])
        self.assertNotIn("canonical", page, "beta is noindex and has no canonical URL")
        r, page = build("--channel", "beta")
        self.assertEqual(self.share(page), {}, "no preview tags unless asked for")
        r, _ = build("--share-meta")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("--share-meta needs --channel beta or --version", r.stderr)

    def test_help_needs_a_target(self):
        r, _ = build("--help-link")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("--help-link needs --channel beta or --version", r.stderr)


if __name__ == "__main__":
    unittest.main()
