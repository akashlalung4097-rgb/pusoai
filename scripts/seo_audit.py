#!/usr/bin/env python3
"""Lightweight technical SEO checks for the public PusoAI site.

This script checks repository files only. It does not submit URLs to Google,
change rankings, or guarantee indexing.
"""
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
from html.parser import HTMLParser

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://pusoai.online"
SITEMAPS = ("sitemap.xml", "image-sitemap.xml")

class MetaParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.title = False
        self.title_text = []
        self.description = ""
        self.canonical = ""
        self.robots = ""
        self.in_title = False
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag.lower() == "title":
            self.in_title = True
        if tag.lower() == "meta":
            if attrs.get("name", "").lower() == "description":
                self.description = attrs.get("content", "").strip()
            if attrs.get("name", "").lower() == "robots":
                self.robots = attrs.get("content", "").strip().lower()
        if tag.lower() == "link" and "canonical" in attrs.get("rel", "").lower().split():
            self.canonical = attrs.get("href", "").strip()
    def handle_endtag(self, tag):
        if tag.lower() == "title":
            self.in_title = False
            self.title = True
    def handle_data(self, data):
        if self.in_title:
            self.title_text.append(data.strip())

def main():
    errors, warnings = [], []
    robots = ROOT / "robots.txt"
    if not robots.exists():
        errors.append("robots.txt is missing")
    else:
        robots_text = robots.read_text(encoding="utf-8", errors="replace")
        for sitemap in SITEMAPS:
            expected = f"{SITE}/{sitemap}"
            if expected not in robots_text:
                warnings.append(f"robots.txt does not reference {expected}")

    for sitemap_name in SITEMAPS:
        path = ROOT / sitemap_name
        if not path.exists():
            warnings.append(f"{sitemap_name} is missing")
            continue
        try:
            tree = ET.parse(path)
            root = tree.getroot()
            locs = [node.text.strip() for node in root.iter() if node.tag.endswith("}loc") and node.text]
            if not locs:
                warnings.append(f"{sitemap_name} contains no loc entries")
            for url in locs:
                if not url.startswith(SITE + "/"):
                    warnings.append(f"{sitemap_name}: non-canonical host or URL: {url}")
        except ET.ParseError as exc:
            errors.append(f"{sitemap_name} is invalid XML: {exc}")

    html_files = sorted(ROOT.glob("*.html"))
    if not html_files:
        warnings.append("No root-level HTML pages found")
    for path in html_files:
        parser = MetaParser()
        try:
            parser.feed(path.read_text(encoding="utf-8", errors="replace"))
        except Exception as exc:
            warnings.append(f"{path.name}: could not parse HTML: {exc}")
            continue
        title = " ".join(parser.title_text).strip()
        if not title:
            warnings.append(f"{path.name}: missing title")
        elif len(title) > 60:
            warnings.append(f"{path.name}: title is {len(title)} characters (review for truncation)")
        if not parser.description:
            warnings.append(f"{path.name}: missing meta description")
        elif len(parser.description) > 160:
            warnings.append(f"{path.name}: description is {len(parser.description)} characters (review for truncation)")
        if not parser.canonical:
            warnings.append(f"{path.name}: missing canonical link")
        elif not parser.canonical.startswith(SITE + "/"):
            warnings.append(f"{path.name}: canonical is not on {SITE}: {parser.canonical}")
        if "noindex" in parser.robots:
            warnings.append(f"{path.name}: robots meta contains noindex")

    summary = ["## PusoAI technical SEO audit", "", f"- HTML pages checked: {len(html_files)}",
               f"- Sitemap files checked: {len(SITEMAPS)}", f"- Errors: {len(errors)}",
               f"- Warnings: {len(warnings)}", ""]
    summary += [f"### Errors\n- {x}" for x in errors]
    if warnings:
        summary += ["### Review recommended"] + [f"- {x}" for x in warnings]
    else:
        summary += ["No metadata or sitemap warnings found."]
    report = "\n".join(summary) + "\n"
    print(report)
    summary_path = Path(__import__("os").environ.get("GITHUB_STEP_SUMMARY", ""))
    if str(summary_path) and summary_path.exists():
        with summary_path.open("a", encoding="utf-8") as f:
            f.write(report)
    return 1 if errors else 0

if __name__ == "__main__":
    sys.exit(main())
