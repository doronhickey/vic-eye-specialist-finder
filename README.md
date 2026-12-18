# Victorian eye specialist finder (demo)

Static site in `public/`, email function in `netlify/functions/`. Deployed by Netlify on every push to `main`.
Data: `public/data/data.json` (compiled from practice websites; confirm details with the practice).
Secrets (e.g. RESEND_API_KEY) belong in Netlify environment variables, never in this repository.

## GitHub Pages
`docs/` is a copy of `public/` for GitHub Pages (Settings > Pages > Deploy from a branch > `main` / `/docs`).
After rebuilding the site, copy `public/.` into `docs/` as well and push once.
The email-to-patient function only works on Netlify; on Pages the button falls back to the user's mail app.
