# CompanionDesk product identity

The existing teal tile with white C-and-dot in `build/icon.png` is the
canonical product logo. The shared app interface retains its Soft Blush
Minimalism design system in `renderer/styles.css`, including light/dark
tokens; do not recolour the product mark to match a theme.

- Desktop packaging points to `build/icon.png`. The desktop and Android/web
  headers and favicons copy this same official asset without changing the
  user's personalized assistant name.
- Android launcher icons, adaptive icon foregrounds and splash images are
  generated from that asset. The adaptive tile uses the official teal and
  the launch background uses the interface's light blush.
- The website should use the original icon and official interface colour tokens,
  not a new brand illustration. These assets are separate from the user's
  selected companion character and name.

To regenerate the committed platform assets after a deliberate changeset to
the original logo, install Pillow and run:

```sh
python3 scripts/sync_brand_assets.py
python3 scripts/sync_brand_assets.py --check
node --test tests/brand-assets.test.js
```

The asset script is development-only. No new runtime dependency or network
request is introduced. The mobile bundle copies the renderer's exact icon
during the existing `npm run build:web` step.
