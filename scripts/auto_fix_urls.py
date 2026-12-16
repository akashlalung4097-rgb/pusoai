#!/usr/bin/env python3
"""Safely normalize PusoAI sitemap URLs and internal links."""
# Uses only Python standard-library modules so GitHub Actions needs no package install.
from __future__ import annotations
import argparse
import concurrent.futures
import html
from html.parser import HTMLParser
import json
import os
from pathlib import Path, PurePosixPath
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlsplit, urlunsplit, unquote
from urllib.request import Request, build_opener, HTTPRedirectHandler
import xml.etree.ElementTree as ET

SITE = "https://pusoai.online"
HOSTS = {"pusoai.online", "www.pusoai.online"}
NS = "http://www.sitemaps.org/schemas/sitemap/0.9"
REDIRECT_CODES = {301, 302, 303, 307, 308}
TIMEOUT = 15
MAX_REDIRECTS = 8
MAX_BYTES = 96000
ET.register_namespace("", NS)

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

OPENER = build_opener(NoRedirect())

class HrefParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.hrefs = []
    def handle_starttag(self, tag, attrs):
        if tag.lower() in {"a", "link", "area"}:
            for key, value in attrs:
                if key.lower() == "href" and value:
                    self.hrefs.append(value)

class CanonicalParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.values = []
    def handle_starttag(self, tag, attrs):
        if tag.lower() == "link":
            data = {key.lower(): value for key, value in attrs}
            if "canonical" in (data.get("rel") or "").lower().split() and data.get("href"):
                self.values.append(data["href"])

def norm(url):
    p = urlsplit(url.strip())
    return urlunsplit((p.scheme.lower(), p.netloc.lower(), p.path or "/", p.query, ""))

def is_site(url):
    try:
        p = urlsplit(url)
        return p.scheme.lower() in {"http", "https"} and (p.hostname or "").lower() in HOSTS
    except ValueError:
        return False

def page_url(file, root):
    rel = file.relative_to(root).as_posix()
    if rel == "index.html":
        return SITE + "/"
    if rel.startswith("photos/") and rel.endswith("/index.html"):
        return SITE + "/" + rel[:-10]
    return SITE + "/" + rel

def local_page(url, root):
    try:
        path = unquote(urlsplit(url).path or "/")
        parts = PurePosixPath(path.lstrip("/")).parts
        if any(part in {".", ".."} for part in parts):
            return None
        if not parts:
            target = root / "index.html"
        elif path.endswith("/"):
            target = root.joinpath(*parts) / "index.html"
        else:
            target = root.joinpath(*parts)
            if not target.suffix:
                target = target / "index.html"
        target = target.resolve()
        base = root.resolve()
        if target != base and base not in target.parents:
            return None
        return target if target.is_file() else None
    except (ValueError, OSError):
        return None

def request_once(url):
    req = Request(url, headers={"User-Agent": "PusoAI-URLHealthBot/1.0", "Accept": "text/html,*/*"})
    try:
        response = OPENER.open(req, timeout=TIMEOUT)
        with response:
            ctype = response.headers.get("Content-Type", "")
            body = response.read(MAX_BYTES) if "html" in ctype.lower() else b""
            return response.getcode(), response.headers, body, ""
    except HTTPError as error:
        try:
            ctype = error.headers.get("Content-Type", "")
            body = error.read(MAX_BYTES) if "html" in ctype.lower() else b""
            return error.code, error.headers, body, ""
        finally:
            error.close()
    except (URLError, TimeoutError, OSError) as error:
        return 0, {}, b"", str(error)

def canonical_from(body, base):
    if not body:
        return ""
    try:
        parser = CanonicalParser()
        parser.feed(body.decode("utf-8", errors="replace"))
        return urljoin(base, html.unescape(parser.values[0]).strip()) if parser.values else ""
    except Exception:
        return ""

def resolve(url, allow_canonical=True):
    original = norm(url)
    current = original
    visited = set()
    chain = []
    for _ in range(MAX_REDIRECTS + 1):
        if current in visited:
            return {"status": 0, "final": "", "chain": chain, "note": "redirect loop"}
        visited.add(current)
        if not is_site(current) or urlsplit(current).scheme.lower() != "https":
            return {"status": 0, "final": "", "chain": chain, "note": "not same-site HTTPS"}
        status, headers, body, error = request_once(current)
        if status in REDIRECT_CODES:
            location = headers.get("Location")
            if not location:
                return {"status": status, "final": "", "chain": chain, "note": "redirect has no Location"}
            target = norm(urljoin(current, location))
            if not is_site(target) or urlsplit(target).scheme.lower() != "https":
                return {"status": status, "final": "", "chain": chain, "note": "redirect leaves PusoAI HTTPS host"}
            chain.append((current, target, status))
            current = target
            continue
        if status == 200:
            final = current
            canonical = canonical_from(body, current)
            if allow_canonical and canonical and is_site(canonical):
                canonical = norm(canonical)
                if canonical != final and urlsplit(canonical).scheme.lower() == "https":
                    checked = resolve(canonical, allow_canonical=False)
                    if checked["status"] == 200 and checked["final"]:
                        final = checked["final"]
                    else:
                        return {"status": 200, "final": current, "chain": chain, "note": "canonical target not verified"}
            return {"status": 200, "final": final, "chain": chain, "note": ""}
        return {"status": status, "final": "", "chain": chain, "note": error or ("not found" if status == 404 else "HTTP check failed")}
    return {"status": 0, "final": "", "chain": chain, "note": "too many redirects"}

def collect_internal_links(root):
    links = {}
    for file in root.rglob("*.html"):
        if ".git" in file.parts:
            continue
        try:
            source = file.read_text(encoding="utf-8", errors="replace")
            parser = HrefParser()
            parser.feed(source)
        except Exception:
            continue
        base = page_url(file, root)
        for href in parser.hrefs:
            href = href.strip()
            if not href or href.startswith(("#", "mailto:", "tel:", "javascript:", "data:")):
                continue
            target = norm(urljoin(base, href))
            if is_site(target) and urlsplit(target).scheme.lower() == "https":
                links.setdefault(target, set()).add(file.relative_to(root).as_posix())
    return links

def rewrite_hrefs(source, base, replacements):
    pattern = re.compile(r"(?P<prefix>\bhref\s*=\s*)(?P<quote>['\"])(?P<value>.*?)(?P=quote)", re.I | re.S)
    changed = 0
    def replace(match):
        nonlocal changed
        raw = html.unescape(match.group("value")).strip()
        if not raw or raw.startswith(("#", "mailto:", "tel:", "javascript:", "data:")):
            return match.group(0)
        resolved = norm(urljoin(base, raw))
        target = replacements.get(resolved)
        if not target:
            return match.group(0)
        p = urlsplit(target)
        value = p.path or "/"
        if p.query:
            value += "?" + p.query
        fragment = urlsplit(urljoin(base, raw)).fragment
        if fragment:
            value += "#" + fragment
        if value == raw:
            return match.group(0)
        changed += 1
        quote = match.group("quote")
        return match.group("prefix") + quote + html.escape(value, quote=True) + quote
    return pattern.sub(replace, source), changed

def load_rules(root):
    path = root / "url-fix-map.json"
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    redirects = data.get("redirects", {})
    if not isinstance(redirects, dict):
        raise ValueError("url-fix-map.json: redirects must be an object")
    for old, new in redirects.items():
        if not is_site(old) or not is_site(new):
            raise ValueError("url-fix-map.json: mappings must use the PusoAI host")
    return redirects

def make_summary(report):
    lines = [
        "## PusoAI automatic URL health check",
        "",
        "- URLs checked: " + str(report["checked"]),
        "- Redirect/canonical mappings found: " + str(len(report["mappings"])),
        "- Internal href attributes repaired: " + str(report["href_count"]),
        "- Missing pages removed from sitemap: " + str(len(report["removed"])),
        "- Unresolved 404s: " + str(len(report["unresolved"])),
        "- Temporary/blocked checks: " + str(len(report["temporary"])),
        ""
    ]
    if report["mappings"]:
        lines += ["### Verified URL mappings"]
        lines += ["- " + old + " -> " + new for old, new in report["mappings"]]
        lines.append("")
    if report["removed"]:
        lines += ["### Removed from sitemap (404 and no matching repository file)"]
        lines += ["- " + url for url in report["removed"]]
        lines.append("")
    if report["unresolved"]:
        lines += ["### Manual destination or hosting check needed"]
        lines += ["- " + url for url in report["unresolved"]]
        lines.append("")
    if report["temporary"]:
        lines += ["### Not changed (temporary or blocked response)"]
        lines += ["- " + url for url in report["temporary"]]
        lines.append("")
    return "\n".join(lines) + "\n"

def main():
    parser = argparse.ArgumentParser(description="Safely repair PusoAI sitemap URLs and internal links.")
    parser.add_argument("--root", default=".")
    parser.add_argument("--fix", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        assert norm("HTTPS://PUSOAI.ONLINE/demo/#section") == "https://pusoai.online/demo/"
        assert is_site("https://www.pusoai.online/demo/")
        assert not is_site("https://example.com/")
        print("URL fixer self-test passed.")
        return 0

    root = Path(args.root).resolve()
    sitemap = root / "sitemap.xml"
    if not sitemap.is_file():
        print("ERROR: sitemap.xml not found", file=sys.stderr)
        return 2
    try:
        tree = ET.parse(sitemap)
        xml_root = tree.getroot()
        if xml_root.tag != "{" + NS + "}urlset":
            raise ValueError("sitemap.xml is not a standard XML URL set")
        rules = load_rules(root)
    except (ET.ParseError, ValueError, json.JSONDecodeError) as error:
        print("ERROR: " + str(error), file=sys.stderr)
        return 2

    locs = [(node, (node.text or "").strip()) for node in xml_root.findall(".//{" + NS + "}loc")]
    links = collect_internal_links(root)
    all_urls = {url for _, url in locs} | set(links) | set(rules) | set(rules.values())
    results = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
        tasks = {executor.submit(resolve, url): url for url in sorted(all_urls) if is_site(url)}
        for future in concurrent.futures.as_completed(tasks):
            url = tasks[future]
            try:
                results[url] = future.result()
            except Exception as error:
                results[url] = {"status": 0, "final": "", "chain": [], "note": str(error)}

    replacements = {}
    mappings = []
    temporary = []
    unresolved = []
    removed = []
    for old, target in rules.items():
        old_key, target_key = norm(old), norm(target)
        target_result = results.get(target_key, {})
        if target_result.get("status") == 200 and target_result.get("final"):
            replacements[old_key] = target_result["final"]
            if old_key != target_result["final"]:
                mappings.append((old_key, target_result["final"]))
        else:
            temporary.append(old_key + " (configured target did not return HTTP 200)")

    for url, result in results.items():
        if result.get("status") == 200 and result.get("final") and result["final"] != url:
            replacements[url] = result["final"]
            mappings.append((url, result["final"]))

    remove_nodes = []
    for node, url in locs:
        if not url:
            continue
        key = norm(url)
        if key in replacements:
            node.text = replacements[key]
            continue
        result = results.get(key, {})
        if result.get("status") == 404:
            if local_page(key, root) is None:
                remove_nodes.append(node)
                removed.append(key)
            else:
                unresolved.append(key + " (source file exists; check deployment/hosting)")
        elif result.get("status") != 200:
            temporary.append(key + " (HTTP " + str(result.get("status") or "network error") + ")")

    for node in remove_nodes:
        parent = next((item for item in xml_root.findall("{" + NS + "}url") if node in list(item)), None)
        if parent is not None:
            xml_root.remove(parent)

    seen = set()
    for item in list(xml_root.findall("{" + NS + "}url")):
        node = item.find("{" + NS + "}loc")
        if node is None or not (node.text or "").strip():
            xml_root.remove(item)
            continue
        key = norm(node.text)
        if key in seen:
            xml_root.remove(item)
        else:
            seen.add(key)

    href_count = 0
    if args.fix:
        for file in root.rglob("*.html"):
            if ".git" in file.parts:
                continue
            try:
                source = file.read_text(encoding="utf-8")
            except OSError:
                continue
            updated, count = rewrite_hrefs(source, page_url(file, root), replacements)
            if count and updated != source:
                file.write_text(updated, encoding="utf-8")
                href_count += count
        old_urls = [norm(n.text or "") for n in ET.parse(sitemap).getroot().findall(".//{" + NS + "}loc")]
        new_urls = [norm(n.text or "") for n in xml_root.findall(".//{" + NS + "}loc")]
        if old_urls != new_urls:
            from io import BytesIO
            buffer = BytesIO()
            tree.write(buffer, encoding="utf-8", xml_declaration=True)
            sitemap.write_text(buffer.getvalue().decode("utf-8") + "\n", encoding="utf-8")

    report = {
        "checked": len(results),
        "mappings": sorted(set(mappings)),
        "href_count": href_count,
        "removed": sorted(set(removed)),
        "unresolved": sorted(set(unresolved)),
        "temporary": sorted(set(temporary))
    }
    text = make_summary(report)
    print(text)
    print("Mode: " + ("FIX" if args.fix else "CHECK ONLY"))
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with Path(summary).open("a", encoding="utf-8") as output:
            output.write(text)
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
