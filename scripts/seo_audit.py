#!/usr/bin/env python3
"""Technical SEO checks for PusoAI's static pages, generated photo pages and sitemaps."""
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse
import json
import os
import re
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://pusoai.online"
SITEMAP_NS = "http://www.sitemaps.org/schemas/sitemap/0.9"
IMAGE_NS = "http://www.google.com/schemas/sitemap-image/1.1"
SITEMAPS = ("sitemap.xml", "image-sitemap.xml")
CANONICAL_REDIRECTS = {
    "ai-prompt-guide.html": SITE + "/how-to-write-better-ai-image-prompts.html",
}


class SEOParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title_parts = []
        self.in_title = False
        self.meta = {}
        self.canonicals = []
        self.h1_count = 0
        self.missing_alt = 0
        self.has_viewport = False
        self.html_lang = ""
        self.json_ld = []
        self._in_json_ld = False
        self._json_ld_buffer = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        tag = tag.lower()

        if tag == "html":
            self.html_lang = (attrs.get("lang") or "").strip()

        if tag == "title":
            self.in_title = True

        if tag == "h1":
            self.h1_count += 1

        if tag == "img" and "alt" not in attrs:
            self.missing_alt += 1

        if tag == "meta":
            key = (attrs.get("name") or attrs.get("property") or "").strip().lower()
            if key:
                self.meta.setdefault(key, []).append((attrs.get("content") or "").strip())
            if key == "viewport":
                self.has_viewport = bool(attrs.get("content"))

        if tag == "link" and "canonical" in (attrs.get("rel") or "").lower().split():
            self.canonicals.append((attrs.get("href") or "").strip())

        if tag == "script" and (attrs.get("type") or "").lower() == "application/ld+json":
            self._in_json_ld = True
            self._json_ld_buffer = []

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag == "title":
            self.in_title = False
        if tag == "script" and self._in_json_ld:
            self.json_ld.append("".join(self._json_ld_buffer).strip())
            self._in_json_ld = False
            self._json_ld_buffer = []

    def handle_data(self, data):
        if self.in_title:
            self.title_parts.append(data)
        if self._in_json_ld:
            self._json_ld_buffer.append(data)

    @property
    def title(self):
        return re.sub(r"\s+", " ", " ".join(self.title_parts)).strip()

    def first_meta(self, name):
        values = self.meta.get(name.lower(), [])
        return values[0] if values else ""


def expected_canonical(path):
    relative = path.relative_to(ROOT).as_posix()
    if relative == "index.html":
        return SITE + "/"
    if relative in CANONICAL_REDIRECTS:
        return CANONICAL_REDIRECTS[relative]
    if relative.startswith("photos/") and relative.endswith("/index.html"):
        return SITE + "/" + relative[:-len("/index.html")] + "/"
    return SITE + "/" + relative


def robots_group_blocks_gptbot(robots_text):
    for block in re.split(r"\n\s*\n", robots_text):
        agents = re.findall(r"(?im)^\s*user-agent\s*:\s*([^\s#]+)", block)
        if any(agent.lower() == "gptbot" for agent in agents):
            return bool(re.search(r"(?im)^\s*disallow\s*:\s*/\s*(?:#.*)?$", block))
    return False


def main():
    errors, warnings = [], []
    parsed_pages = {}
    indexable_root = set()
    noindex_pages = set()
    title_counts, description_counts = Counter(), Counter()
    html_paths = sorted(path for path in ROOT.rglob("*.html") if ".git" not in path.parts)

    if not html_paths:
        errors.append("No HTML pages found.")

    for path in html_paths:
        relative = path.relative_to(ROOT).as_posix()
        parser = SEOParser()
        try:
            parser.feed(path.read_text(encoding="utf-8", errors="replace"))
            parser.close()
        except Exception as exc:
            errors.append(f"{relative}: HTML parsing failed: {exc}")
            continue

        title = parser.title
        description = parser.first_meta("description")
        robots = parser.first_meta("robots").lower()
        canonical_values = parser.canonicals
        canonical = canonical_values[0] if canonical_values else ""
        is_noindex = "noindex" in robots
        is_photo_page = relative.startswith("photos/")
        is_redirect_alias = relative in CANONICAL_REDIRECTS

        if not parser.html_lang:
            errors.append(f"{relative}: missing html lang attribute.")
        if not parser.has_viewport:
            errors.append(f"{relative}: missing responsive viewport meta tag.")
        if not title:
            errors.append(f"{relative}: missing title.")
        elif not is_photo_page and not (10 <= len(title) <= 60):
            warnings.append(f"{relative}: title length is {len(title)} characters; review for search-result truncation.")
        if not description:
            errors.append(f"{relative}: missing meta description.")
        elif len(description) > 160:
            warnings.append(f"{relative}: meta description exceeds 160 characters.")
        if len(canonical_values) != 1:
            errors.append(f"{relative}: expected exactly one canonical link, found {len(canonical_values)}.")
        expected = expected_canonical(path)
        if canonical and canonical != expected:
            errors.append(f"{relative}: canonical mismatch; expected {expected}, found {canonical}.")
        if parser.h1_count != 1:
            warnings.append(f"{relative}: expected one primary H1, found {parser.h1_count}.")
        if parser.missing_alt:
            warnings.append(f"{relative}: {parser.missing_alt} image(s) are missing alt attributes.")
        if "noindex" in robots and not is_photo_page and not is_redirect_alias:
            errors.append(f"{relative}: a main site page is marked noindex.")
        if is_redirect_alias:
            html_lower = path.read_text(encoding="utf-8", errors="replace").lower()
            target_path = CANONICAL_REDIRECTS[relative].replace(SITE, "")
            if not is_noindex:
                errors.append(f"{relative}: a legacy redirect alias must be noindex.")
            if 'http-equiv="refresh"' not in html_lower or f"url={target_path}" not in html_lower:
                errors.append(f"{relative}: legacy redirect is missing its immediate meta refresh.")
            if f'href="{target_path}"' not in html_lower:
                errors.append(f"{relative}: legacy redirect is missing its fallback link.")

        for meta_key in ("description", "og:title", "og:description", "og:url", "og:image",
                         "twitter:card", "twitter:title", "twitter:description", "twitter:image"):
            if len(parser.meta.get(meta_key, [])) > 1:
                errors.append(f"{relative}: duplicate {meta_key} metadata tags.")

        if not is_photo_page:
            if title:
                title_counts[title.lower()] += 1
            if description:
                description_counts[description.lower()] += 1
            if not parser.first_meta("og:title") or not parser.first_meta("og:description"):
                warnings.append(f"{relative}: Open Graph title or description is missing.")
            if parser.first_meta("og:url") and canonical and parser.first_meta("og:url") != canonical:
                errors.append(f"{relative}: Open Graph URL does not match canonical.")
            if parser.first_meta("twitter:card") != "summary_large_image":
                warnings.append(f"{relative}: Twitter card is missing or is not summary_large_image.")
            if not is_noindex and not is_redirect_alias and canonical:
                indexable_root.add(canonical)
        elif is_noindex and canonical and not is_redirect_alias:
            noindex_pages.add(canonical)

        if canonical and not is_redirect_alias:
            if canonical in parsed_pages:
                errors.append(f"{relative}: duplicate canonical URL also used by {parsed_pages[canonical]}.")
            else:
                parsed_pages[canonical] = relative

        for index, block in enumerate(parser.json_ld, start=1):
            try:
                json.loads(block)
            except json.JSONDecodeError as exc:
                errors.append(f"{relative}: JSON-LD block {index} is invalid JSON: {exc}.")

    for title, count in title_counts.items():
        if count > 1:
            warnings.append(f"Duplicate page title appears {count} times: {title}")
    for description, count in description_counts.items():
        if count > 1:
            warnings.append(f"Duplicate meta description appears {count} times.")

    robots_path = ROOT / "robots.txt"
    robots_text = robots_path.read_text(encoding="utf-8", errors="replace") if robots_path.exists() else ""
    if not robots_path.exists():
        errors.append("robots.txt is missing.")
    else:
        for sitemap_name in SITEMAPS:
            expected = f"{SITE}/{sitemap_name}"
            if expected not in robots_text:
                errors.append(f"robots.txt does not declare {expected}.")
        if not robots_group_blocks_gptbot(robots_text):
            warnings.append("GPTBot is not explicitly blocked; confirm this matches the site owner's crawler preference.")
        if not re.search(r"(?im)^\s*user-agent\s*:\s*OAI-SearchBot\s*$", robots_text):
            warnings.append("OAI-SearchBot has no explicit robots.txt group.")

    sitemap_urls = set()
    sitemap_path = ROOT / "sitemap.xml"
    if not sitemap_path.exists():
        errors.append("sitemap.xml is missing.")
    else:
        try:
            sitemap_root = ET.parse(sitemap_path).getroot()
            loc_nodes = sitemap_root.findall(f".//{{{SITEMAP_NS}}}loc")
            locs = [(node.text or "").strip() for node in loc_nodes]
            duplicates = [url for url, count in Counter(locs).items() if count > 1]
            if duplicates:
                errors.append("sitemap.xml contains duplicate URLs: " + ", ".join(duplicates[:5]))
            for url in locs:
                parsed = urlparse(url)
                if parsed.scheme != "https" or parsed.netloc != "pusoai.online":
                    errors.append(f"sitemap.xml contains a non-canonical URL: {url}")
            sitemap_urls = set(locs)
            for alias_path in CANONICAL_REDIRECTS:
                alias_url = SITE + "/" + alias_path
                if alias_url in sitemap_urls:
                    errors.append(f"Redirect alias must not appear in sitemap.xml: {alias_url}")
            for url in noindex_pages:
                if url in sitemap_urls:
                    errors.append(f"Noindex photo page is listed in sitemap.xml: {url}")
            missing_indexable = sorted(indexable_root - sitemap_urls)
            for url in missing_indexable:
                errors.append(f"Indexable HTML page is missing from sitemap.xml: {url}")
            for url in sitemap_urls:
                if url in parsed_pages and url in noindex_pages:
                    errors.append(f"Sitemap includes noindex page: {url}")
        except ET.ParseError as exc:
            errors.append(f"sitemap.xml is invalid XML: {exc}")

    image_sitemap_path = ROOT / "image-sitemap.xml"
    external_image_hosts = set()
    if not image_sitemap_path.exists():
        errors.append("image-sitemap.xml is missing.")
    else:
        try:
            image_root = ET.parse(image_sitemap_path).getroot()
            seen_images = set()
            for url_node in image_root.findall(f".//{{{SITEMAP_NS}}}url"):
                page_loc_node = url_node.find(f"{{{SITEMAP_NS}}}loc")
                page_url = (page_loc_node.text or "").strip() if page_loc_node is not None else ""
                image_nodes = url_node.findall(f"{{{IMAGE_NS}}}image")
                if len(image_nodes) > 1000:
                    errors.append(f"Image sitemap URL contains more than 1,000 images: {page_url}")
                if image_nodes and page_url not in sitemap_urls:
                    warnings.append(f"Image sitemap page is not in sitemap.xml: {page_url}")
                for image_node in image_nodes:
                    image_loc = image_node.find(f"{{{IMAGE_NS}}}loc")
                    image_url = (image_loc.text or "").strip() if image_loc is not None else ""
                    parsed = urlparse(image_url)
                    if not image_url or parsed.scheme not in ("http", "https") or not parsed.netloc:
                        errors.append(f"Invalid image:loc URL in image-sitemap.xml: {image_url}")
                    elif parsed.netloc != "pusoai.online":
                        external_image_hosts.add(parsed.netloc)
                    if image_url in seen_images:
                        warnings.append(f"Duplicate image URL in image-sitemap.xml: {image_url}")
                    seen_images.add(image_url)
                    for deprecated in ("title", "caption", "geo_location", "license"):
                        if image_node.find(f"{{{IMAGE_NS}}}{deprecated}") is not None:
                            warnings.append(f"Deprecated image:{deprecated} field found in image-sitemap.xml.")
            if external_image_hosts:
                warnings.append(
                    "Image sitemap uses external image host(s): " + ", ".join(sorted(external_image_hosts)) +
                    ". Google says the image host may also need Search Console verification."
                )
        except ET.ParseError as exc:
            errors.append(f"image-sitemap.xml is invalid XML: {exc}")

    summary = [
        "## PusoAI technical SEO audit",
        "",
        f"- HTML pages checked: {len(html_paths)}",
        f"- Main indexable pages: {len(indexable_root)}",
        f"- Generated noindex photo pages: {len(noindex_pages)}",
        f"- Main sitemap URLs: {len(sitemap_urls)}",
        f"- Errors: {len(errors)}",
        f"- Warnings: {len(warnings)}",
        ""
    ]
    if errors:
        summary.append("### Errors")
        summary.extend(f"- {item}" for item in errors)
    if warnings:
        summary.append("### Review recommended")
        summary.extend(f"- {item}" for item in warnings)
    if not errors and not warnings:
        summary.append("No SEO audit issues found.")

    report = "\n".join(summary) + "\n"
    print(report)
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        with Path(summary_path).open("a", encoding="utf-8") as output:
            output.write(report)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
