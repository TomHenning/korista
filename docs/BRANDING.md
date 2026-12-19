# Branding

The app ships with neutral default images in `public/`. To use your own logo and icons, make image files with the same names and copy them over `public/` before you build.

The app shows the logo on the login and home pages and the mark in the page header. It uses the icons for the installed app (PWA), the browser tab and the iPhone home screen.

## Files

| File | Size | Used for |
|------|------|----------|
| logo.png | about 512 px wide, transparent PNG | full logo, light mode (login page and the sidebar on wide screens) |
| logo-dark.png | about 512 px wide, transparent PNG | full logo, dark mode |
| mark.png | about 256 px tall, transparent PNG | small mark in page headers, light mode |
| mark-dark.png | about 256 px tall, transparent PNG | small mark in page headers, dark mode |
| icon-192.png | 192 x 192 PNG | app icon (PWA) |
| icon-512.png | 512 x 512 PNG | app icon (PWA) |
| icon-maskable-512.png | 512 x 512 PNG | app icon that Android crops to a shape; keep the mark inside the central 80% of the image |
| apple-touch-icon.png | 180 x 180 PNG | iPhone home screen icon |
| favicon-48.png | 48 x 48 PNG | browser tab icon |

## Recommended setup

Keep your files in your own installation repository, not in this repository. The
[korista-choir](https://github.com/TomHenning/korista-choir) template has a `branding/` folder for
them (docs/GETTING-STARTED.md). Your repository's deploy workflow runs Korista's deploy action (`deploy/action.yml`, see `docs/RELEASES.md`), which copies your files over `public/` and then builds.

This keeps logos that are not MIT-licensed out of the shared code.

Point `scripts/deploy.sh` at your folder with the `BRANDING_DIR` variable. It is a folder whose `*.png` files are copied over `public/` before the build. With the deploy action, give an absolute path such as `${{ github.workspace }}/branding`.

See the "Deploying your own copy" section of `README.md` for the full steps.

## Notes

- The choir name comes from the `VITE_CHOIR_NAME` variable (see `.env.example`), not from the logo files.
- Use the same file names. The app needs no other sizes. The deploy fails if the folder has no `.png` files.
- Test the icons after deploy. Install the app on a phone and check the home screen icon.
