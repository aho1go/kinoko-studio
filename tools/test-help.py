#!/usr/bin/env python3
"""Keep docs/help in step with the app (#114). Python stdlib only.

- Every **bold** term and every first-column entry of a settings table must be text the app shows
  (web/index.in.html or a string in web/app.js), unless listed in NOT_UI below.
- Every link between help pages must point to an existing page and heading id.
- Every page builds with tools/pages-site.py (escaping, unique ids).
"""
import importlib.util
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HELP = ROOT / "docs/help"
spec = importlib.util.spec_from_file_location("pages_site", ROOT / "tools/pages-site.py")
site = importlib.util.module_from_spec(spec)
spec.loader.exec_module(site)

# Bold words in the help that are explanations, not on-screen labels.
NOT_UI = {
    "読み込んだ音声ファイルの中身は、JSON に入りません。",
    "最後の強打",           # also a label; kept for clarity
    "指定した拍の強打",
    "B → A",                # built at run time from the selected slot ("A → B" / "B → A")
}


def ui_text():
    page = (ROOT / "web/index.in.html").read_text(encoding="utf-8")
    app = (ROOT / "web/app.js").read_text(encoding="utf-8")
    return re.sub(r"<[^>]+>", " ", page) + "\n" + app


def pages():
    return {p.stem: p.read_text(encoding="utf-8") for p in sorted(HELP.glob("*.md"))}


class Help(unittest.TestCase):
    def test_pages_exist(self):
        for name in ("index", "basics", "settings", "sources", "analysis", "export", "presets", "engine", "faq", "license"):
            self.assertIn(name, pages(), f"docs/help/{name}.md")

    def test_terms_are_on_screen(self):
        ui = ui_text()
        missing = []
        for name, text in pages().items():
            terms = re.findall(r"\*\*(.+?)\*\*", text)
            if name == "settings":
                terms += [row.split("|")[1].strip() for row in text.splitlines()
                          if row.startswith("| ") and not row.startswith("| 項目") and not row.startswith("| ---")]
            for term in terms:
                bare = re.sub(r"（[^）]*）$", "", term).strip()
                # A bold lead-in ending with a colon is a list heading, not a label.
                if term in NOT_UI or term.endswith(':') or bare in ui or term in ui:
                    continue
                missing.append(f"{name}.md: {term}")
        self.assertEqual(missing, [], "help mentions labels the app does not show")

    def test_links_and_ids(self):
        ids = {}
        for name, text in pages().items():
            ids[name] = set(re.findall(r"\{#([a-z0-9-]+)\}", text))
            self.assertIn("top", ids[name], f"{name}.md needs a top heading id")
        broken = []
        for name, text in pages().items():
            for target, anchor in re.findall(r"\]\(([a-z0-9-]*)(?:\.md)?(?:#([a-z0-9-]+))?\)", text):
                page = target or name
                if page not in ids or (anchor and anchor not in ids[page]):
                    broken.append(f"{name}.md -> {target or '(same)'}#{anchor}")
        self.assertEqual(broken, [])

    def test_pages_build(self):
        for name, text in pages().items():
            html = site.markdown(text)
            self.assertNotIn("<script", html, name)
            self.assertIn('id="top"', html, name)


if __name__ == "__main__":
    unittest.main()
