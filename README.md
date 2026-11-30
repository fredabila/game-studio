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
| `assets/favicon.svg` | Brand mark |

### Highlights
- **Live, procedurally generated world in the hero**: a raymarched, erosion-style terrain with snow, water, clouds, stars, soft shadows and atmospheric fog, written as a single WebGL fragment shader (no libraries).
- **Time-of-day scrubber**: drag the sun from dawn to midnight, or press *Sync to my clock* to match the sky to your real local time.
- **Adaptive quality**: render resolution scales to hold frame rate, and rendering pauses when the hero is offscreen.
- Preloader, custom cursor, word-by-word manifesto reveal, sticky horizontal "World Systems" scroller with six live canvas simulations (wind, terrain, flocking, markets, physics, social network), counters, roadmap and alpha sign-up.
- Respects `prefers-reduced-motion`; mobile layout with a menu overlay.

## To do before launch
- Connect the alpha sign-up form (`#joinForm` in `script.js`) to a mailing list or backend. Right now it only validates and shows a confirmation.
- Replace placeholder footer links (Press kit, Careers, Contact, Privacy).
- Review the stats and roadmap copy so they match the studio's actual plans.
