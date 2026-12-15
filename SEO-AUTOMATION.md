# PusoAI SEO automation

This repository includes a lightweight technical SEO audit.

## What runs automatically

- On relevant pushes to `main` and relevant pull requests.
- Every day at 06:17 UTC.
- On demand from GitHub Actions → **PusoAI Technical SEO Audit** → **Run workflow**.

The workflow checks:
- XML syntax and public-host URLs in `sitemap.xml` and `image-sitemap.xml`.
- Sitemap declarations in `robots.txt`.
- Root-level HTML page titles, meta descriptions and canonical URLs.
- Accidental `noindex` directives.

The report appears in the GitHub Actions run summary. Warnings need human review; the audit deliberately does not rewrite page content or publish low-quality SEO text automatically.

## Important limits

No script can guarantee Google indexing, a first-page result or a #1 ranking. Google decides crawling, indexing and ranking using many signals, including useful original content, page experience, links and competition.

This workflow does **not** use Google's Indexing API (which is not a general-purpose URL submission API), does not fabricate backlinks or traffic, and does not change Search Console settings. Keep Search Console ownership verified and submit the sitemap there. Review the Page indexing and Core Web Vitals reports regularly.

## Local run

```bash
python scripts/seo_audit.py
```
