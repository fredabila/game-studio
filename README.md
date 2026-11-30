# Buzz Innovations — Game Studio

Landing page for **Buzz Innovations Ltd**, a game studio building games out of the real world. The studio's current featured game is **YOLO**, a free life simulation set in real cities built from OpenStreetMap and running on the real clock (<https://yologame.site>). YOLO facts and copy come from that site (home, About, Help, Developers and Support pages). The visual theme follows BuzzChat's (navy, gold, Plus Jakarta Sans, Cormorant Garamond).

Page order: studio hero → the studio → featured game (YOLO) → YOLO features, cities and FAQ → platform (developer SDK) → how we work → play YOLO.

## Run it

No build step. Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8080
```

Three.js r128 loads from cdnjs; everything else is in the repo.

## What's inside

| Path | Purpose |
| --- | --- |
| `index.html` | Page structure and copy |
| `styles.css` | Design system, layout, animation, responsive rules |
| `script.js` | 3D city hero, sun position, interactions, card animations, world clocks |
| `data/osu.js`, `data/yaba.js`, `data/nairobi.js` | Building footprints and streets for Osu (Accra), Yaba (Lagos) and Nairobi CBD, about 1.3 km across, from OpenStreetMap |
| `assets/logo.png` | Buzz Innovations logo |
| `assets/favicon-64.png`, `assets/apple-touch-icon.png` | Browser and home-screen icons |
| `assets/og-image.jpg` | 1200×630 link-preview image (Open Graph / Twitter) |

### The hero
The background is a live scene from YOLO.
- **Real neighbourhoods in 3D.** Buildings are extruded from OpenStreetMap footprints. Heights use `height` or `building:levels` where mapped, otherwise an estimate. Places of worship glow purple; coloured dots are players moving along the real street network.
- **Real sun.** The sun's position is calculated from the city's latitude, longitude, time zone and today's date. Drag the time of day, or press **Use the real clock** to show the city as it is right now. After dark, windows light up and streets glow.
- Switch between Osu, Yaba and Nairobi CBD. Rendering pauses offscreen and lowers its resolution on slow devices.

### Refreshing the map data
The files in `data/` were built from the OpenStreetMap API (`/api/0.6/map` for a ~1.3 km box around each centre) and kept within 640 m of the centre. Map data © OpenStreetMap contributors, ODbL; the footer and data files carry the attribution.

## Before launch
- Once this page has a domain, change `og:image` and `twitter:image` in `index.html` to absolute URLs and add `og:url`.
- The "Your life" card animations are illustrations (example pay, sales and vote counts), not live game data.
