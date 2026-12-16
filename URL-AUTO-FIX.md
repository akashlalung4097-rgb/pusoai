# PusoAI automatic URL fixer

The workflow in .github/workflows/url-auto-fix.yml runs on relevant page changes, daily, and when started manually.

## Automatic repairs
- Checks sitemap URLs and internal links in HTML pages.
- Follows same-site HTTPS redirects and rewrites internal links to verified final/canonical URLs.
- Replaces sitemap entries with verified same-site destinations.
- Removes a sitemap URL only when it returns HTTP 404 and its matching page file is also absent from the repository.
- Removes duplicate sitemap entries created by URL normalization.
- Adds a GitHub Actions summary with repaired URLs, removed 404 URLs, and unresolved problems.

## Safety rules
- A 404 is never redirected to the homepage or to a guessed destination.
- If the source file exists but the live URL returns 404, the URL is retained and reported as a deployment/hosting issue.
- Cross-domain redirects, blocked requests, server errors, and timeouts are not rewritten.
- This tool updates the sitemap and internal links. It does not create server-side 301 redirects.

## Add a confirmed destination
Edit url-fix-map.json and add the exact old URL and its real replacement under redirects. The target is used only if it returns HTTP 200.

## Run manually
GitHub -> Actions -> PusoAI Automatic URL Fixer -> Run workflow. Review the run summary.

The tool improves URL consistency and sitemap hygiene; it cannot guarantee Google crawling or indexing.
