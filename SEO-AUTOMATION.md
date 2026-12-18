# PusoAI SEO automation

This repository includes a lightweight technical SEO audit.

## What runs automatically

- On relevant pushes to `main` and relevant pull requests.
- Every day at 06:17 UTC.
- On demand from GitHub Actions → **PusoAI Technical SEO Audit** → **Run workflow**.

The workflow checks:
- XML syntax, duplicate URLs, canonical hosts and page coverage in `sitemap.xml`.
- Image sitemap structure, supported image fields, URL validity and external image hosts.
- Sitemap declarations and the explicit GPTBot crawler policy in `robots.txt`.
- Root and generated photo-page titles, descriptions, canonical URLs and indexability.
- Duplicate canonical URLs, image alt attributes, responsive viewport and H1 presence.
- Open Graph / Twitter metadata and JSON-LD JSON syntax.
- Noindex photo pages are excluded from the main sitemap.
- The retired short prompt-guide URL is a noindex redirect alias to the complete beginner guide and is excluded from the sitemap.

The report appears in the GitHub Actions run summary. Warnings need human review; the audit deliberately does not rewrite page content or publish low-quality SEO text automatically.

## Important limits

No script can guarantee Google indexing, a first-page result or a #1 ranking. Google decides crawling, indexing and ranking using many signals, including useful original content, page experience, links and competition.

This workflow does **not** use Google's Indexing API (which is not a general-purpose URL submission API), does not fabricate backlinks or traffic, and does not change Search Console settings. Keep Search Console ownership verified and submit the sitemap there. Review the Page indexing and Core Web Vitals reports regularly.

## Local run

```bash
python scripts/seo_audit.py
```
