#!/usr/bin/env python3
"""Assemble the GitHub Pages site for Kinoko Studio (#109). Python stdlib only.

  /                 release (stable): the HTML from a verified Release ZIP (pages/stable.txt)
  /beta/            beta: the HTML built from main with --channel beta
  /help/            help for the release, from docs/help at the release tag (when it has one)
  /beta/help/       help for beta, from docs/help on main
  /share-card.png   the link-preview image (#125), from pages/share-card.png on main
  /kinoko-icon.png  the mascot in the help and credits header (#128), from pages/ on main
  /v/<major.minor>/ every minor version with its help: the release's own minor, and the archived ones
                    (pages/archive.txt). A release's Help link points here (#111), so it never breaks.

Only files on the allowlist may enter the site; anything else stops the build. Nothing here
publishes: the workflow deploys the assembled directory only when the owner enables it.
"""
import argparse
import hashlib
import html
import io
import json
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HTML_NAME = "Kinoko-Studio.html"
PAGES_URL = "https://aho1go.github.io/kinoko-studio/"   # the same constant as web/build.py
SHARE_CARD = "share-card.png"
ICON = "kinoko-icon.png"   # the mascot in the help header (#128), from pages/
SHARE_DESCRIPTION = ("サスペンデッド・シンバルのロールを、打ち始めから余韻まで作るブラウザの音源です。"
                     "インストール不要で、オフラインでも使えます。WAV と MIDI を書き出せます。")
NOTICE_FILES = ("LICENSE", "ASSET-LICENSES.md", "CC-BY-4.0.txt", "VCSL-CC0-LICENSE.txt",
                "VCSL-Cym1.json", "VCSL-Cym2.json")
CHANNEL_PREFIX = r"(?:beta/|v/(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)/)?"
TAG = re.compile(r"v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")
ALLOWED = [
    re.compile(p) for p in (
        r"\.nojekyll",
        re.escape(SHARE_CARD),
        re.escape(ICON),
        CHANNEL_PREFIX + r"(?:index\.html|Kinoko-Studio\.html|credits\.html)",
        CHANNEL_PREFIX + r"help/[a-z0-9-]+\.html",
        CHANNEL_PREFIX + "(?:" + "|".join(map(re.escape, NOTICE_FILES)) + ")",
    )
]


class SiteError(Exception):
    pass


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def read_stable(path):
    """pages/stable.txt: one Release tag (vX.Y.Z) or `none` before launch. Comments start with #."""
    lines = [l for l in map(str.strip, path.read_text(encoding="utf-8").splitlines())
             if l and not l.startswith("#")]
    if len(lines) != 1 or not (lines[0] == "none" or TAG.fullmatch(lines[0])):
        raise SiteError(f"{path}: expected one line with a tag like v0.2.60, or none")
    return None if lines[0] == "none" else lines[0]


def beta_version(tags):
    """The X.Y.Z shown on the beta (#139): the one release tag on the commit being built, or None.

    The preview workflow tags each tested main commit before this site is built; a commit
    without a tag (a manual run, a failed release) keeps the plain "Beta" label."""
    found = sorted({t.strip()[1:] for t in tags if TAG.fullmatch(t.strip())})
    if len(found) > 1:
        raise SiteError(f"more than one release tag on the beta commit: {', '.join(found)}")
    return found[0] if found else None


def read_archive(path):
    """pages/archive.txt: lines `<major.minor> <tag>`; the tag must belong to that minor version."""
    rows = []
    if not path.exists():
        return rows
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split()
        m = TAG.fullmatch(parts[1]) if len(parts) == 2 else None
        if not m or parts[0] != f"{m[1]}.{m[2]}":
            raise SiteError(f"{path}: bad line {line!r}; expected e.g. `0.2 v0.2.60`")
        if any(r[0] == parts[0] for r in rows):
            raise SiteError(f"{path}: {parts[0]} listed twice")
        rows.append((parts[0], parts[1]))
    return rows


def read_notices(read, source):
    notices = {}
    for name in NOTICE_FILES:
        try:
            content = read(name)
        except (KeyError, FileNotFoundError) as e:
            raise SiteError(f"{source}: missing required distribution notice {name}") from e
        if not content.strip():
            raise SiteError(f"{source}: empty required distribution notice {name}")
        notices[name] = content
    return notices


def release_html(zip_path, tag, verify):
    """Get the exact HTML and notices from a verified official Release ZIP."""
    with zipfile.ZipFile(zip_path) as z:
        names = set(z.namelist())
        if HTML_NAME not in names or "VERSION.json" not in names:
            raise SiteError(f"{zip_path}: not a Kinoko Studio release ZIP")
        meta = json.loads(z.read("VERSION.json"))
        page = z.read(HTML_NAME)
        if meta.get("version") != tag[1:]:
            raise SiteError(f"{zip_path}: VERSION.json is {meta.get('version')}, expected {tag[1:]}")
        recorded = meta.get("html_sha256")
        if recorded != sha256(page):
            raise SiteError(f"{zip_path}: the HTML does not match the SHA-256 in VERSION.json")
        notices = read_notices(z.read, zip_path)
        if verify:
            # Same check as the release gate: CC0 VCSL banks, licence copies and BOM provenance (#96, #115).
            with tempfile.TemporaryDirectory(prefix="kinoko-release-verify-") as tmp:
                out = Path(tmp)
                for name, data in {**notices, HTML_NAME: page, "bom.json": z.read("bom.json")}.items():
                    (out / name).write_bytes(data)
                subprocess.run(["node", str(ROOT / "tools/test-vcsl-bundle.cjs"), str(out)], check=True)
    return page, notices


# ---- Help: a small, escaped Markdown subset (headings with {#id}, paragraphs, lists, tables,
#      fenced code, links, images, `code`, **bold**). No raw HTML is passed through.
def inline(text):
    out, parts = [], re.split(r"(`[^`]+`)", text)
    for part in parts:
        if part.startswith("`") and part.endswith("`") and len(part) > 1:
            out.append(f"<code>{html.escape(part[1:-1])}</code>")
            continue
        s = html.escape(part, quote=False)
        s = re.sub(r"!\[([^\]]*)\]\(([^)\s]+)\)", lambda m: f'<img src="{html.escape(m[2])}" alt="{m[1]}">', s)
        s = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", lambda m: f'<a href="{html.escape(m[2])}">{m[1]}</a>', s)
        s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
        out.append(s)
    return "".join(out)


def markdown(text):
    out, lines, i, ids = [], text.replace("\r\n", "\n").split("\n"), 0, set()
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        if line.startswith("```"):
            j = i + 1
            while j < len(lines) and not lines[j].startswith("```"):
                j += 1
            out.append("<pre><code>" + html.escape("\n".join(lines[i + 1:j])) + "</code></pre>")
            i = j + 1
            continue
        m = re.match(r"(#{1,4})\s+(.*?)(?:\s+\{#([a-z0-9-]+)\})?\s*$", line)
        if m:
            level, title, anchor = len(m[1]), m[2], m[3]
            if anchor:
                if anchor in ids:
                    raise SiteError(f"duplicate heading id #{anchor}")
                ids.add(anchor)
            attr = f' id="{anchor}"' if anchor else ""
            out.append(f"<h{level}{attr}>{inline(title)}</h{level}>")
            i += 1
            continue
        if line.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")])
                i += 1
            head, body = rows[0], [r for r in rows[1:] if not all(re.fullmatch(r":?-+:?", c) for c in r)]
            out.append("<table><thead><tr>" + "".join(f"<th>{inline(c)}</th>" for c in head) + "</tr></thead><tbody>"
                       + "".join("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>" for r in body) + "</tbody></table>")
            continue
        m = re.match(r"(\s*)([-*]|\d+\.)\s+", line)
        if m:
            tag = "ol" if m[2][0].isdigit() else "ul"
            items = []
            while i < len(lines) and re.match(r"\s*([-*]|\d+\.)\s+", lines[i]):
                items.append(re.sub(r"^\s*([-*]|\d+\.)\s+", "", lines[i]))
                i += 1
            out.append(f"<{tag}>" + "".join(f"<li>{inline(x)}</li>" for x in items) + f"</{tag}>")
            continue
        para = []
        while i < len(lines) and lines[i].strip() and not re.match(r"(#{1,4}\s|```|\||\s*([-*]|\d+\.)\s)", lines[i]):
            para.append(lines[i].strip())
            i += 1
        out.append("<p>" + inline(" ".join(para)) + "</p>")
    return "\n".join(out)


PAGE = """<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">{robots}
<title>{title}{suffix}</title>
<style>
:root{{color-scheme:light dark;--bg:#f4f3ef;--panel:#fff;--text:#24211d;--muted:#6a655d;--edge:#dcd8cf;--link:#006569;
 --accent:#795700;--kinoko:#805400;--studio:#755044;--code:#ebe7de}}
@media (prefers-color-scheme:dark){{:root{{--bg:#101114;--panel:#1a1b1f;--text:#f2f0ea;--muted:#b6b8be;--edge:#34363d;--link:#8ce1e2;
 --accent:#fed452;--kinoko:#fed452;--studio:#f4e0d4;--code:#26282e}}}}
body{{margin:0;background:var(--bg);color:var(--text);font:16px/1.7 system-ui,sans-serif}}
main{{max-width:46rem;margin:0 auto;padding:20px 16px 64px}}a{{color:var(--link)}}
.help-head{{display:flex;align-items:center;gap:12px;color:inherit;text-decoration:none;width:fit-content}}
.help-head img{{width:44px;height:44px;border-radius:10px;flex:none}}
.wordmark{{font-weight:800;font-size:1.35rem;letter-spacing:-.03em;line-height:1.15}}
.wordmark .k{{color:var(--kinoko)}}.wordmark .s{{color:var(--studio)}}
.wordmark small{{display:block;font-size:.74rem;font-weight:650;letter-spacing:.1em;color:var(--muted)}}
nav{{color:var(--muted);font-size:.9rem;margin:.9rem 0 1.4rem;padding-bottom:.8rem;border-bottom:1px solid var(--edge)}}
h1,h2,h3{{line-height:1.35}}h1{{font-size:1.65rem;margin:.4em 0 .5em}}
h2{{color:var(--accent);font-size:1.2rem;margin:2em 0 .6em;padding-bottom:.25em;border-bottom:1px solid var(--edge)}}
h3{{font-size:1.02rem;margin:1.6em 0 .4em}}
table{{border-collapse:collapse;width:100%;background:var(--panel);font-size:.94rem}}
th,td{{border:1px solid var(--edge);padding:.35em .6em;text-align:left;vertical-align:top}}th{{color:var(--muted);font-weight:650}}
code{{font:.92em ui-monospace,monospace;background:var(--code);padding:.08em .3em;border-radius:4px}}
pre{{overflow:auto;padding:.8em;background:var(--code);border-radius:6px}}pre code{{padding:0;background:none}}
img{{max-width:100%;height:auto}}
</style>
<main>
<a class="help-head" href="{app}">{icon}<span class="wordmark"><span class="k">Kinoko</span> <span class="s">Studio</span><small>{section}</small></span></a>
<nav><a href="{app}">Kinoko Studio を開く</a>{beta_note}{credits_link}</nav>
{body}
</main>
"""


def icon_tag(root):
    """The mascot in the page header, relative to the site root; none when the root is unknown."""
    return "" if root is None else f'<img src="{root}{ICON}" width="44" height="44" alt="">'


def share_tags(title, description, url, *, beta):
    """Description and link-preview (OGP) tags for a generated page; none without a URL (#125)."""
    if not url:
        return ""
    e = lambda v: html.escape(v, quote=True)
    return "".join([
        f'\n<meta name="description" content="{e(description)}">',
        '\n<meta property="og:type" content="article">',
        '\n<meta property="og:site_name" content="Kinoko Studio">',
        '\n<meta property="og:locale" content="ja_JP">',
        f'\n<meta property="og:title" content="{e(title)}{"（ベータ版）" if beta else ""}">',
        f'\n<meta property="og:description" content="{e(description)}">',
        f'\n<meta property="og:url" content="{e(url)}">',
        f'\n<meta property="og:image" content="{PAGES_URL}{SHARE_CARD}">',
        '\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">',
        '\n<meta name="twitter:card" content="summary_large_image">',
    ])


def write_distribution(dest, page, notices, *, beta, url=None, root=None):
    dest.mkdir(parents=True, exist_ok=True)
    for name in ("index.html", HTML_NAME):
        (dest / name).write_bytes(page)
    for name, data in notices.items():
        (dest / name).write_bytes(data)
    notice_links = "".join(f'<li><a href="{name}">{name}</a></li>' for name in NOTICE_FILES)
    body = ("<h1>ライセンスとクレジット</h1><p>ソースコードは Apache-2.0、内蔵録音は Versilian Community Sample Library（CC0 1.0）、"
            "キノコのマスコットイラストは Office A.H.O（CC BY 4.0）です。"
            "収録素材の出典は各音源のマニフェストを参照してください。</p><ul>" + notice_links + "</ul>")
    credits = PAGE.format(title="ライセンスとクレジット · Kinoko Studio",
                          suffix="（ベータ版）" if beta else "", body=body,
                          robots=('\n<meta name="robots" content="noindex">' if beta else "")
                          + share_tags("ライセンスとクレジット · Kinoko Studio",
                                       "Kinoko Studio のソースコード、内蔵録音、イラストのライセンスと出典です。",
                                       url and url + "credits.html", beta=beta),
                          app="./", beta_note="", credits_link="", icon=icon_tag(root),
                          section="ライセンスとクレジット")
    (dest / "credits.html").write_text(credits, encoding="utf-8")


def help_pages(source, dest, *, beta, url=None, root=None, app="../"):
    """docs/help/*.md -> dest/*.html; returns the written names. index.md is required.
    `app` is where "Kinoko Studio を開く" leads: the app one level up, unless told otherwise."""
    files = sorted(source.glob("*.md")) if source.is_dir() else []
    if not files:
        return []
    if not (source / "index.md").exists():
        raise SiteError(f"{source}: index.md is required")
    dest.mkdir(parents=True, exist_ok=True)
    written = []
    for f in files:
        if not re.fullmatch(r"[a-z0-9-]+\.md", f.name):
            raise SiteError(f"{f}: help file names must be lowercase letters, digits and hyphens")
        text = f.read_text(encoding="utf-8")
        first = next((l for l in text.splitlines() if l.startswith("# ")), "# ヘルプ")
        title = re.sub(r"\s+\{#[a-z0-9-]+\}$", "", first[2:]).strip()
        body = markdown(re.sub(r"\.md(#[a-z0-9-]+)?\)", r".html\1)", text))
        full = title if title.startswith("Kinoko Studio") else f"{title} · Kinoko Studio ヘルプ"
        if f.stem == "index":
            description = "Kinoko Studio の使い方、設定、素材、書き出しをまとめたヘルプです。" + SHARE_DESCRIPTION
            page_url = url
        else:
            description = f"Kinoko Studio のヘルプ「{title}」のページです。" + SHARE_DESCRIPTION
            page_url = url and url + f.stem + ".html"
        page = PAGE.format(title=html.escape(full), suffix="（ベータ版）" if beta else "", body=body,
                           robots=('\n<meta name="robots" content="noindex">' if beta else "")
                           + share_tags(full, description, page_url, beta=beta),
                           app=app, beta_note="　・　ベータ版のヘルプです" if beta else "",
                           credits_link='　・　<a href="../credits.html">ライセンスとクレジット</a>',
                           icon=icon_tag(None if root is None else "../" + root),
                           section="ヘルプ（ベータ版）" if beta else "ヘルプ")
        (dest / (f.stem + ".html")).write_text(page, encoding="utf-8")
        written.append(f.stem + ".html")
    return written


def git_help(tag, out):
    """docs/help as it was at a release tag, or None if the tag has no help yet."""
    listing = subprocess.run(["git", "-C", str(ROOT), "ls-tree", "--name-only", f"{tag}:docs/help"],
                             capture_output=True, text=True)
    if listing.returncode != 0:
        return None
    out.mkdir(parents=True, exist_ok=True)
    for name in listing.stdout.split():
        if name.endswith(".md"):
            data = subprocess.run(["git", "-C", str(ROOT), "show", f"{tag}:docs/help/{name}"], capture_output=True, check=True).stdout
            (out / name).write_bytes(data)
    return out


def check_allowlist(site):
    found = sorted(p.relative_to(site).as_posix() for p in site.rglob("*") if p.is_file())
    bad = [f for f in found if not any(r.fullmatch(f) for r in ALLOWED)]
    if bad:
        raise SiteError("not on the Pages allowlist: " + ", ".join(bad))
    return found


def assemble(site, beta_html, stable, stable_zip, archives, help_src, *, verify=True, work=None):
    if site.exists():
        shutil.rmtree(site)
    site.mkdir(parents=True)
    work = work or site.parent / (site.name + "-work")
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    (site / ".nojekyll").write_bytes(b"")
    card = ROOT / "pages" / SHARE_CARD
    if card.exists():
        shutil.copyfile(card, site / SHARE_CARD)
    if (ROOT / "pages" / ICON).exists():
        shutil.copyfile(ROOT / "pages" / ICON, site / ICON)
    if beta_html:   # None: the release only, for publishing a stable version (#136)
        beta = beta_html.read_bytes()
        if b'<meta name="robots" content="noindex">' not in beta or b'class="channel-banner"' not in beta:
            raise SiteError(f"{beta_html}: not a beta-channel build (web/build.py --channel beta)")
        beta_notices = read_notices(lambda name: (beta_html.parent / name).read_bytes(), beta_html.parent)
        write_distribution(site / "beta", beta, beta_notices, beta=True, url=PAGES_URL + "beta/", root="../")
        help_pages(help_src, site / "beta" / "help", beta=True, url=PAGES_URL + "beta/help/", root="../")
    if stable:
        page, notices = release_html(stable_zip, stable, verify)
        if b'content="noindex"' in page:
            raise SiteError(f"{stable}: a release page must not carry noindex")
        write_distribution(site, page, notices, beta=False, url=PAGES_URL, root="")
        src = git_help(stable, work / "stable-help")
        if src:
            help_pages(src, site / "help", beta=False, url=PAGES_URL + "help/", root="")
        m = TAG.fullmatch(stable)
        minor = f"{m[1]}.{m[2]}"
        if any(a[0] == minor for a in archives):
            raise SiteError(f"pages/archive.txt lists {minor}, which is the release's own minor; remove that line")
        archives = [(minor, stable, stable_zip), *archives]
    for minor, tag, zip_path in archives:
        page, notices = release_html(zip_path, tag, verify)
        if b'content="noindex"' in page:
            raise SiteError(f"{tag}: an archived release page must not carry noindex")
        dest = site / "v" / minor
        write_distribution(dest, page, notices, beta=False, url=f"{PAGES_URL}v/{minor}/", root="../../")
        src = git_help(tag, work / f"help-{minor}")
        if src:
            # The release HTML links to the help of its own minor by absolute address, so the
            # link keeps working in a downloaded copy and after the minor is archived. The top
            # page is that same HTML, so its Help link opens /v/<minor>/help/ too. While the
            # minor is the current release, that help leads back to the top page, where the
            # reader came from, not to /v/<minor>/. An archived minor leads back to its own app.
            help_pages(src, dest / "help", beta=False, url=f"{PAGES_URL}v/{minor}/help/", root="../../",
                       app="../../../" if stable and tag == stable else "../")
    shutil.rmtree(work, ignore_errors=True)
    return check_allowlist(site)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--stable-status", action="store_true", help="print the validated stable Release tag or none")
    p.add_argument("--list-tags", action="store_true", help="print the Release tags the site needs, one per line, and exit")
    p.add_argument("--beta-version", action="store_true",
                   help="print X.Y.Z of the release tag on HEAD for the beta label, or nothing, and exit (#139)")
    p.add_argument("--site", type=Path, help="output directory (replaced)")
    p.add_argument("--beta-html", type=Path, help="HTML built from main with --channel beta, alongside its release notices")
    p.add_argument("--releases", type=Path, help="directory with <tag>/Kinoko-Studio.zip for the stable and archived tags")
    p.add_argument("--stable", metavar="TAG",
                   help="use this Release tag as the stable release instead of pages/stable.txt (publishing, #136)")
    p.add_argument("--release-only", action="store_true",
                   help="assemble the release and the archives without /beta/; needs --stable")
    p.add_argument("--require-stable", action="store_true", help="fail when pages/stable.txt is `none` (deployment)")
    p.add_argument("--no-verify", action="store_true", help="skip the VCSL bundle check (tests only)")
    a = p.parse_args()
    try:
        if a.stable is not None and not TAG.fullmatch(a.stable):
            raise SiteError(f"--stable {a.stable}: expected a tag like v0.2.60")
        stable = a.stable or read_stable(ROOT / "pages/stable.txt")
        if a.stable_status:
            print(stable or "none")
            return
        if a.beta_version:
            tags = subprocess.run(["git", "-C", str(ROOT), "tag", "--points-at", "HEAD"],
                                  capture_output=True, text=True, check=True).stdout.split()
            print(beta_version(tags) or "")
            return
        if a.list_tags:
            for tag in sorted({*([stable] if stable else []), *(t for _, t in read_archive(ROOT / "pages/archive.txt"))}):
                print(tag)
            return
        if a.release_only and (not a.stable or a.beta_html):
            raise SiteError("--release-only needs --stable and no --beta-html")
        if not a.site or not (a.beta_html or a.release_only):
            raise SiteError("--site and --beta-html are required")
        if a.require_stable and not stable:
            raise SiteError("pages/stable.txt is `none`: nothing to deploy before launch")
        zip_for = lambda tag: (a.releases / tag / "Kinoko-Studio.zip") if a.releases else None
        archives = [(m, t, zip_for(t)) for m, t in read_archive(ROOT / "pages/archive.txt")]
        files = assemble(a.site, a.beta_html, stable, zip_for(stable) if stable else None, archives,
                         ROOT / "docs/help", verify=not a.no_verify)
    except (SiteError, subprocess.CalledProcessError, OSError, ValueError) as e:
        sys.exit(f"pages-site: {e}")
    print(f"Pages site: {len(files)} files, stable={stable or 'none'}, archives={len(archives)}")
    for f in files:
        print("  " + f)


if __name__ == "__main__":
    main()
