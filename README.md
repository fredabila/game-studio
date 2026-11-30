# YOLO — Buzz Innovations Ltd

Landing page for **YOLO**, a digital adaptation of the real world with a focus on realism, by Buzz Innovations Ltd.

## Run it

No build step and no dependencies. Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8080
```

## What's inside

| File | Purpose |
| --- | --- |
| `index.html` | Page structure and copy |
| `styles.css` | Design system, layout, animation, responsive rules |
| `script.js` | Real-time WebGL world, interactions, scroll effects, system visualisations |
| `assets/logo.png` | Buzz Innovations logo (nav) |
| `assets/favicon-64.png`, `assets/apple-touch-icon.png` | Browser and home-screen icons |
| `assets/og-image.jpg` | 1200×630 link-preview image (Open Graph / Twitter) |

### Highlights
- **Live, procedurally generated world in the hero**: a raymarched, erosion-style terrain with snow, water, clouds, stars, soft shadows and atmospheric fog, written as a single WebGL fragment shader (no libraries).
- **Time-of-day scrubber**: drag the sun from dawn to midnight, or press *Sync to my clock* to match the sky to your real local time.
- **Adaptive quality**: render resolution scales to hold frame rate, and rendering pauses when the hero is offscreen.
- Preloader, custom cursor, word-by-word manifesto reveal, sticky horizontal "World Systems" scroller with six live canvas simulations (wind, terrain, flocking, markets, physics, social network), counters, roadmap and alpha sign-up.
- Respects `prefers-reduced-motion`; mobile layout with a menu overlay.

## To do before launch
- Once the site has a domain, change `og:image` and `twitter:image` in `index.html` to absolute URLs (most link-preview crawlers ignore relative ones) and add an `og:url`.
- Connect the alpha sign-up form (`#joinForm` in `script.js`) to a mailing list or backend. Right now it only validates and shows a confirmation.
- Replace placeholder footer links (Press kit, Careers, Contact, Privacy).
- Review the stats and roadmap copy so they match the studio's actual plans.
