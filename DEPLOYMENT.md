# Deployment

Cloudflare Pages project: `enerwattlab`
Production branch: `main`
Build command: none (static HTML)
Build output directory: `.`

The project is connected to the GitHub repository. Commits pushed to `main` should trigger production deployments.

Before attaching a custom domain or applying for advertising:
- Replace draft legal pages with verified operator details and jurisdiction-specific notices.
- Confirm the privacy policy against actual analytics, hosting and advertising services.
- Test every calculator against independently checked examples.
- Verify canonical URLs, language alternates, sitemap and redirects on the deployed host.

## PVGIS battery simulation

The Balkonkraftwerk storage calculator uses a Cloudflare Pages Function:
- Route: `GET /api/pvgis`
- Handler: `functions/api/pvgis.js`
- `_routes.json` restricts Functions execution to `/api/*`; other pages and assets remain static.
- The handler validates German coordinates and system inputs, then calls the European Commission JRC PVGIS v6 battery endpoints.
- `mode=summary` uses the 2014–2025 historical period; `mode=hourly` returns a selected historical day.
- PVGIS results are cached at Cloudflare edge for up to 12 hours. Browser responses use `Cache-Control: no-store`.
- If PVGIS is unavailable, the page clearly labels and displays a simplified fallback estimate; it must not be described as a PVGIS simulation.
- The calculator forwards coordinates and system settings to PVGIS. The German and English privacy notices disclose this transfer and the temporary edge cache.

Useful smoke tests after deployment:

```sh
curl -i "https://enerwattlab.pages.dev/api/pvgis?mode=summary&lat=52.52&lon=13.405&orientation=180&tilt=30&pv=0.8&battery=1.2&cutoff=10&usage=2500"
curl -i "https://enerwattlab.pages.dev/api/pvgis?mode=hourly&date=2025-06-21&lat=52.52&lon=13.405&orientation=180&tilt=30&pv=0.8&battery=1.2&cutoff=10&usage=2500"
```

PVGIS v6 currently covers historical data from 2014 through 2025. The PVGIS service has announced a scheduled interruption from 23 December 2026 through 3 January 2027; the fallback estimate keeps the calculator usable during service interruptions.
