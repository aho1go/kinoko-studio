#!/usr/bin/env python3
"""Tests for tools/pages-site.py (#109) with synthetic pages and ZIPs; no network, no recordings."""
import hashlib
import importlib.util
import json
import re
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

spec = importlib.util.spec_from_file_location("pages_site", Path(__file__).with_name("pages-site.py"))
site = importlib.util.module_from_spec(spec)
spec.loader.exec_module(site)

BETA = b'<!doctype html><meta name="robots" content="noindex"><main><p class="channel-banner" role="note">beta</p></main>'
STABLE = b"<!doctype html><title>Kinoko Studio v0.2.60</title><main>release</main>"


def release_zip(path, version="0.2.60", page=STABLE, sha=None, *, omit=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("Kinoko-Studio.html", page)
        for name in site.NOTICE_FILES:
            if name != omit:
                z.writestr(name, f"{version}/{name}")
        z.writestr("private-note.txt", "must not be copied")
        z.writestr("VERSION.json", json.dumps({"version": version, "engine": "1.0",
                                               "html_sha256": sha or hashlib.sha256(page).hexdigest()}))
    return path


class Config(unittest.TestCase):
    def file(self, text):
        f = Path(self.tmp.name) / "f.txt"
        f.write_text(text, encoding="utf-8")
        return f

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def test_stable(self):
        self.assertIsNone(site.read_stable(self.file("  # before launch\n\n  none  \n")))
        self.assertEqual(site.read_stable(self.file("  v0.2.60  \n\n")), "v0.2.60")
        for bad in ("", "latest\n", "0.2.60\n", "v0.2.60\nv0.2.61\n", "v01.2.3\n"):
            with self.assertRaises(site.SiteError, msg=bad):
                site.read_stable(self.file(bad))

    def test_beta_version(self):
        self.assertEqual(site.beta_version([]), None, "no tag: plain Beta")
        self.assertEqual(site.beta_version(["v0.2.61"]), "0.2.61")
        self.assertEqual(site.beta_version(["notes", "v0.2.61", "v0.2.61-rc", "0.2.62", "v02.1.1"]), "0.2.61",
                         "only release-shaped tags count")
        with self.assertRaises(site.SiteError):
            site.beta_version(["v0.2.61", "v0.2.62"])

    def test_archive(self):
        self.assertEqual(site.read_archive(self.file("# c\n0.2 v0.2.60\n0.3 v0.3.71\n")), [("0.2", "v0.2.60"), ("0.3", "v0.3.71")])
        self.assertEqual(site.read_archive(Path(self.tmp.name) / "missing.txt"), [])
        for bad in ("0.3 v0.2.60\n", "0.2\n", "0.2 v0.2.60\n0.2 v0.2.61\n"):
            with self.assertRaises(site.SiteError, msg=bad):
                site.read_archive(self.file(bad))


class Markdown(unittest.TestCase):
    def test_subset_and_escaping(self):
        out = site.markdown("# 見出し {#top}\n\n本文 <script>alert(1)</script> と `a<b` と **強調**。\n\n"
                            "- [使い方](usage.md#mallet)\n- 二つ目\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```\n<x>\n```\n")
        self.assertIn('<h1 id="top">見出し</h1>', out)
        self.assertIn("&lt;script&gt;", out)
        self.assertNotIn("<script>", out)
        self.assertIn("<code>a&lt;b</code>", out)
        self.assertIn("<strong>強調</strong>", out)
        self.assertIn('<a href="usage.md#mallet">使い方</a>', out)
        self.assertIn("<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>", out)
        self.assertIn("<pre><code>&lt;x&gt;</code></pre>", out)
        with self.assertRaises(site.SiteError):
            site.markdown("# a {#x}\n## b {#x}\n")

    def test_help_pages(self):
        with tempfile.TemporaryDirectory() as t:
            src, dest = Path(t) / "src", Path(t) / "out"
            src.mkdir()
            self.assertEqual(site.help_pages(src, dest, beta=False), [])
            (src / "usage.md").write_text("# 使い方\n[top](index.md#top)\n", encoding="utf-8")
            with self.assertRaises(site.SiteError):
                site.help_pages(src, dest, beta=False)   # index.md is required
            (src / "index.md").write_text("# ヘルプ {#top}\n", encoding="utf-8")
            self.assertEqual(site.help_pages(src, dest, beta=True), ["index.html", "usage.html"])
            usage = (dest / "usage.html").read_text(encoding="utf-8")
            self.assertIn('href="index.html#top"', usage)
            self.assertIn('content="noindex"', usage)
            self.assertNotIn("og:url", usage, "no preview tags without a site URL")
            shared = Path(t) / "shared"
            site.help_pages(src, shared, beta=False, url=site.PAGES_URL + "help/")
            self.assertIn(f'<meta property="og:url" content="{site.PAGES_URL}help/usage.html">',
                          (shared / "usage.html").read_text(encoding="utf-8"))
            self.assertIn(f'<meta property="og:url" content="{site.PAGES_URL}help/">',
                          (shared / "index.html").read_text(encoding="utf-8"))
            self.assertIn('<title>使い方 · Kinoko Studio ヘルプ（ベータ版）</title>', usage)
            self.assertIn('<title>ヘルプ · Kinoko Studio ヘルプ（ベータ版）</title>', (dest / 'index.html').read_text(encoding='utf-8'))
            self.assertNotIn('content="noindex"', site.PAGE.format(title="", suffix="", body="", robots="", app="", beta_note="", credits_link="", icon="", section=""))
            (src / "Bad Name.md").write_text("# x\n", encoding="utf-8")
            with self.assertRaises(site.SiteError):
                site.help_pages(src, dest, beta=False)


class Share(unittest.TestCase):
    """Link previews (#125): absolute URLs, the shared card, and escaping."""

    def test_tags(self):
        self.assertEqual(site.share_tags("t", "d", None, beta=False), "")
        tags = site.share_tags('A "b" <c>', "説明 & more", site.PAGES_URL + "help/faq.html", beta=True)
        self.assertIn('<meta property="og:title" content="A &quot;b&quot; &lt;c&gt;（ベータ版）">', tags)
        self.assertIn('<meta name="description" content="説明 &amp; more">', tags)
        self.assertIn(f'<meta property="og:url" content="{site.PAGES_URL}help/faq.html">', tags)
        self.assertIn(f'<meta property="og:image" content="{site.PAGES_URL}share-card.png">', tags)
        self.assertIn('<meta name="twitter:card" content="summary_large_image">', tags)

    def test_same_site_url_as_the_build(self):
        build = (site.ROOT / "web/build.py").read_text(encoding="utf-8")
        self.assertIn(f"PAGES_URL = '{site.PAGES_URL}'", build)
        # The description in the app is checked against SHARE_DESCRIPTION in tools/test-build-channels.py.

    def test_card(self):
        data = (site.ROOT / "pages" / site.SHARE_CARD).read_bytes()
        self.assertEqual(data[:8], b"\x89PNG\r\n\x1a\n")
        self.assertEqual((int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")), (1200, 630))
        self.assertLess(len(data), 1_000_000, "keep the card small for link previews")


class Assemble(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.beta = self.root / "beta.html"
        self.beta.write_bytes(BETA)
        for name in site.NOTICE_FILES:
            (self.root / name).write_text(f"beta/{name}", encoding="utf-8")
        self.help = self.root / "help"
        self.help.mkdir()
        (self.help / "index.md").write_text("# ヘルプ {#top}\n", encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def run_site(self, stable=None, stable_zip=None, archives=()):
        return site.assemble(self.root / "site", self.beta, stable, stable_zip, list(archives), self.help, verify=False)

    def test_before_launch_only_beta(self):
        files = self.run_site()
        self.assertEqual(files, sorted([".nojekyll", "beta/Kinoko-Studio.html", "beta/help/index.html",
                                        "beta/index.html", "beta/credits.html", site.SHARE_CARD, site.ICON,
                                        *(f"beta/{name}" for name in site.NOTICE_FILES)]))
        credits = (self.root / "site/beta/credits.html").read_text(encoding="utf-8")
        self.assertIn('content="noindex"', credits)
        for name in site.NOTICE_FILES:
            self.assertIn(f'href="{name}"', credits)
            self.assertEqual((self.root / "site/beta" / name).read_text(encoding="utf-8"), f"beta/{name}")
        self.assertIn('href="../credits.html"', (self.root / "site/beta/help/index.html").read_text(encoding="utf-8"))
        self.assertEqual((self.root / "site/beta/index.html").read_bytes(), BETA)

    def test_release_and_archive(self):
        z = release_zip(self.root / "rel/v0.2.60/Kinoko-Studio.zip")
        old = release_zip(self.root / "rel/v0.1.51/Kinoko-Studio.zip", "0.1.51", b"<!doctype html>old")
        files = self.run_site("v0.2.60", z, [("0.1", "v0.1.51", old)])
        for f in ("index.html", "Kinoko-Studio.html", "v/0.1/index.html", "v/0.1/Kinoko-Studio.html",
                  "v/0.2/index.html", "v/0.2/Kinoko-Studio.html"):
            self.assertIn(f, files)
        self.assertEqual((self.root / "site/v/0.2/index.html").read_bytes(), STABLE, "the release is also at its own minor (#111)")
        self.assertEqual((self.root / "site/index.html").read_bytes(), STABLE)
        credits = (self.root / "site/credits.html").read_text(encoding="utf-8")
        self.assertIn(f'<meta property="og:url" content="{site.PAGES_URL}credits.html">', credits)
        self.assertIn(f'<meta property="og:url" content="{site.PAGES_URL}v/0.1/credits.html">',
                      (self.root / "site/v/0.1/credits.html").read_text(encoding="utf-8"))
        self.assertEqual((self.root / "site/share-card.png").read_bytes()[:4], b"\x89PNG")
        # The header mascot resolves from every depth (#128).
        for page, src in (("site/credits.html", "kinoko-icon.png"), ("site/v/0.1/credits.html", "../../kinoko-icon.png"),
                          ("site/beta/credits.html", "../kinoko-icon.png")):
            self.assertIn(f'<img src="{src}" width="44" height="44" alt="">', (self.root / page).read_text(encoding="utf-8"))
            self.assertTrue((self.root / page).parent.joinpath(src).resolve() == (self.root / "site/kinoko-icon.png").resolve())
        self.assertEqual((self.root / "site/v/0.1/index.html").read_bytes(), b"<!doctype html>old")
        for prefix, version in (("", "0.2.60"), ("v/0.1/", "0.1.51")):
            self.assertIn(prefix + "credits.html", files)
            self.assertNotIn(prefix + "private-note.txt", files)
            self.assertNotIn(prefix + "VERSION.json", files)
            credits = (self.root / "site" / prefix / "credits.html").read_text(encoding="utf-8")
            self.assertNotIn('content="noindex"', credits)
            for name in site.NOTICE_FILES:
                self.assertIn(f'href="{name}"', credits)
                self.assertEqual((self.root / "site" / prefix / name).read_text(encoding="utf-8"), f"{version}/{name}")

    def test_help_of_the_current_release_leads_back_to_the_top(self):
        z = release_zip(self.root / "rel/v0.2.60/Kinoko-Studio.zip")
        old = release_zip(self.root / "rel/v0.1.51/Kinoko-Studio.zip", "0.1.51", b"<!doctype html>old")
        (self.help / "basics.md").write_text("# 基本 {#top}\n", encoding="utf-8")
        real, site.git_help = site.git_help, lambda tag, out: self.help   # the help of every tag: this folder
        try:
            self.run_site("v0.2.60", z, [("0.1", "v0.1.51", old)])
        finally:
            site.git_help = real
        def back(page):
            text = (self.root / "site" / page).read_text(encoding="utf-8")
            link = re.search(r'<a href="([^"]*)">Kinoko Studio を開く</a>', text)[1]
            logo = re.search(r'<a class="help-head" href="([^"]*)">', text)[1]
            self.assertEqual(logo, link, f"{page}: the logo and the text link lead to the same place")
            return link
        for name in ("index.html", "basics.html"):
            # The top page links to /v/0.2/help/ (the release HTML names its own minor); from
            # there the way back is the top page, by the text link and by the logo.
            self.assertEqual(back(f"v/0.2/help/{name}"), "../../../", name)
            self.assertEqual(back(f"v/0.1/help/{name}"), "../", "an archived minor leads back to its own app")
            self.assertEqual(back(f"help/{name}"), "../", "/help/ is already next to the top page")
            self.assertEqual(back(f"beta/help/{name}"), "../", "the beta help leads back to the beta")
        top = (self.root / "site").resolve()
        self.assertEqual((self.root / "site/v/0.2/help" / back("v/0.2/help/index.html")).resolve(), top)
        self.assertEqual((self.root / "site/v/0.1/help" / back("v/0.1/help/index.html")).resolve(), top / "v/0.1")
        # Only the way back changes: the other links of that help page stay inside its own minor.
        page = (self.root / "site/v/0.2/help/index.html").read_text(encoding="utf-8")
        self.assertIn('href="../credits.html"', page)
        self.assertIn(f'<meta property="og:url" content="{site.PAGES_URL}v/0.2/help/">', page)
        self.assertEqual((self.root / "site/index.html").read_bytes(), (self.root / "site/v/0.2/index.html").read_bytes(),
                         "the app pages are untouched")

    def test_release_only_for_publishing(self):
        z = release_zip(self.root / "rel/v0.2.60/Kinoko-Studio.zip")
        old = release_zip(self.root / "rel/v0.1.51/Kinoko-Studio.zip", "0.1.51", b"<!doctype html>old")
        files = site.assemble(self.root / "site", None, "v0.2.60", z, [("0.1", "v0.1.51", old)], self.help, verify=False)
        self.assertFalse([f for f in files if f.startswith("beta/")], "no /beta/ in a release-only site")
        for f in ("index.html", "Kinoko-Studio.html", "credits.html", "v/0.1/index.html", "v/0.2/index.html", ".nojekyll"):
            self.assertIn(f, files)
        self.assertEqual((self.root / "site/index.html").read_bytes(), STABLE)

    def test_stable_override_on_the_command_line(self):
        tool = [sys.executable, str(Path(__file__).with_name("pages-site.py"))]
        run = lambda *args: subprocess.run([*tool, *args], capture_output=True, text=True)
        listed = run("--stable", "v9.8.7", "--list-tags")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertIn("v9.8.7", listed.stdout.split(), "the chosen release replaces pages/stable.txt")
        self.assertEqual(run("--stable", "v9.8.7", "--stable-status").stdout.strip(), "v9.8.7")
        for args, message in ((("--stable", "9.8.7", "--list-tags"), "expected a tag like"),
                              (("--release-only", "--site", str(self.root / "s")), "--release-only needs --stable"),
                              (("--stable", "v9.8.7", "--release-only", "--site", str(self.root / "s"),
                                "--beta-html", str(self.beta)), "--release-only needs --stable and no --beta-html")):
            r = run(*args)
            self.assertNotEqual(r.returncode, 0)
            self.assertIn(message, r.stderr)

    def test_missing_notices_fail_closed(self):
        missing = "ASSET-LICENSES.md"
        incomplete = release_zip(self.root / "a/Kinoko-Studio.zip", omit=missing)
        with self.assertRaisesRegex(site.SiteError, f"missing required distribution notice {missing}"):
            self.run_site("v0.2.60", incomplete)
        (self.root / missing).unlink()
        with self.assertRaisesRegex(site.SiteError, f"missing required distribution notice {missing}"):
            self.run_site()

    def test_refusals(self):
        with self.assertRaisesRegex(site.SiteError, "VERSION.json is 0.2.61"):
            self.run_site("v0.2.60", release_zip(self.root / "a/Kinoko-Studio.zip", "0.2.61"))
        with self.assertRaisesRegex(site.SiteError, "SHA-256"):
            self.run_site("v0.2.60", release_zip(self.root / "b/Kinoko-Studio.zip", sha="0" * 64))
        with self.assertRaisesRegex(site.SiteError, "own minor"):
            z = release_zip(self.root / "d/Kinoko-Studio.zip")
            self.run_site("v0.2.60", z, [("0.2", "v0.2.59", release_zip(self.root / "e/Kinoko-Studio.zip", "0.2.59"))])
        with self.assertRaisesRegex(site.SiteError, "noindex"):
            self.run_site("v0.2.60", release_zip(self.root / "c/Kinoko-Studio.zip", page=BETA))
        self.beta.write_bytes(STABLE)
        with self.assertRaisesRegex(site.SiteError, "not a beta-channel build"):
            self.run_site()

    def test_allowlist(self):
        self.beta.write_bytes(BETA)
        self.run_site()
        for extra in ("beta/bom.json", "VERSION.json", "beta/help/notes.txt", "v/latest/index.html", "beta/../x.html", "beta/other-license.txt"):
            path = self.root / "site" / extra
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("x")
            with self.assertRaises(site.SiteError, msg=extra):
                site.check_allowlist(self.root / "site")
            path.unlink()
        site.check_allowlist(self.root / "site")


if __name__ == "__main__":
    unittest.main()
