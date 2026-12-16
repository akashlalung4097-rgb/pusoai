#!/usr/bin/env python3
"""Audit local HTML/CSS resource references and duplicate HTML IDs."""
from __future__ import annotations

from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
SKIP_DIRS = {".git", "node_modules"}
RESOURCE_ATTRS = {
    "script": ("src",),
    "img": ("src",),
    "source": ("src",),
    "video": ("src", "poster"),
    "audio": ("src",),
    "iframe": ("src",),
    "input": ("src",),
}
STYLE_LINK_RELS = {"stylesheet", "icon", "shortcut", "apple-touch-icon", "manifest"}


def local_target_exists(raw: str, source: Path) -> bool:
    value = (raw or "").strip()
    if not value or value.startswith("#"):
        return True
    parsed = urlsplit(value)
    if parsed.scheme or parsed.netloc:
        return True
    path_text = unquote(parsed.path)
    if not path_text:
        return True
    base = ROOT if path_text.startswith("/") else source.parent
    target = (base / path_text.lstrip("/")).resolve()
    try:
        target.relative_to(ROOT.resolve())
    except ValueError:
        return False
    candidates = [target]
    if target.suffix == "":
        candidates.extend((target.with_suffix(".html"), target / "index.html"))
    return any(candidate.is_file() for candidate in candidates)


class PageAudit(HTMLParser):
    def __init__(self, path: Path):
        super().__init__(convert_charrefs=True)
        self.path = path
        self.ids: list[str] = []
        self.references: list[tuple[str, str]] = []

    def handle_starttag(self, tag: str, attrs):
        values = {key.lower(): (value or "") for key, value in attrs if key}
        if values.get("id"):
            self.ids.append(values["id"])
        for attr in RESOURCE_ATTRS.get(tag.lower(), ()):
            value = values.get(attr, "").strip()
            if value:
                self.references.append((value, f"<{tag} {attr}>"))
        if tag.lower() == "link":
            rels = set(values.get("rel", "").lower().split())
            href = values.get("href", "").strip()
            if href and rels & STYLE_LINK_RELS:
                self.references.append((href, "<link href>"))
        if tag.lower() == "a":
            href = values.get("href", "").strip()
            path = urlsplit(href).path
            if href and not urlsplit(href).scheme and not urlsplit(href).netloc and (
                path.endswith(".html") or path.endswith("/")
            ):
                self.references.append((href, "<a href>"))


def main() -> int:
    errors: list[str] = []
    html_files = sorted(
        path for path in ROOT.rglob("*.html")
        if not (set(path.relative_to(ROOT).parts) & SKIP_DIRS)
    )
    css_files = sorted(
        path for path in ROOT.rglob("*.css")
        if not (set(path.relative_to(ROOT).parts) & SKIP_DIRS)
    )

    for path in html_files:
        audit = PageAudit(path)
        relative = path.relative_to(ROOT).as_posix()
        try:
            audit.feed(path.read_text(encoding="utf-8", errors="replace"))
            audit.close()
        except Exception as error:
            errors.append(f"{relative}: HTML parsing failed: {error}")
            continue

        duplicates = [value for value, count in Counter(audit.ids).items() if count > 1]
        if duplicates:
            errors.append(f"{relative}: duplicate id attribute(s): {', '.join(duplicates[:8])}")

        for reference, context in audit.references:
            if not local_target_exists(reference, path):
                errors.append(f"{relative}: missing local resource {reference!r} ({context})")

    css_url_re = re.compile(r"url\(\s*(['\"]?)(.*?)\1\s*\)", re.IGNORECASE | re.DOTALL)
    for path in css_files:
        relative = path.relative_to(ROOT).as_posix()
        source = path.read_text(encoding="utf-8", errors="replace")
        for match in css_url_re.finditer(source):
            reference = match.group(2).strip()
            if reference and not local_target_exists(reference, path):
                errors.append(f"{relative}: missing local CSS resource {reference!r}")

    print(f"HTML files checked: {len(html_files)}")
    print(f"CSS files checked: {len(css_files)}")
    if errors:
        print("Site integrity audit failed:")
        for error in errors:
            print(" - " + error)
        return 1
    print("Site integrity audit passed: no duplicate HTML IDs or broken local resources.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
