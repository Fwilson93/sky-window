# Sky Window

Hold your iPad up to the sky and it labels what's behind it: stars, planets, the Moon, constellations and bright satellites (ISS, Hubble, Tiangong…).

The screen works like a real window. The app works out how far your eyes are from the glass using the front camera, and draws everything at the size and spacing it really has in the sky. Bring the iPad closer to your face and you see a wider patch of sky, just like a window.

## Files
- `index.html`: the page and its layout
- `app.js`: sensors, face distance, drawing and the controls
- `astro.js`: sidereal time, precession, refraction, and Sun/Moon/planet positions (Schlyter's method, accurate to about 1–2 arcminutes)
- `data.js`: 6,317 naked-eye stars from HYG v4.1 (CC BY-SA 4.0) and constellation lines from d3-celestial (BSD)
- `hud.js`: viewfinder HUD mode (labels-only display, WebSocket pose feed)
- `extras.js`: horizon towns, light domes and landmarks; comets; meteor showers; the Tonight panel
- Downloaded when the app runs, then cached:
  - **Satellite orbits** from CelesTrak (refreshed every 12 hours), calculated with satellite.js
  - **Comet orbits** from the Minor Planet Center (refreshed every 2 days)
  - **Towns, masts, tall buildings and hills** from OpenStreetMap via a public Overpass server (kept for 30 days per 0.1° area). This sends your rounded location to that server once.

## Hosting
iPad Safari only gives a page access to the motion sensors, GPS and camera over **HTTPS**, so these files have to be hosted somewhere before they'll work. Any static host will do (GitHub Pages, Netlify, Cloudflare Pages). On the iPad, open the URL in Safari, tap Share → **Add to Home Screen**, and it opens full-screen like an app.

## Using it
- **Tap Start**, then allow Motion, Location and Camera.
- **Point the iPad** at the sky. The circle in the middle names what you're aiming at.
- **Tap anything** to get a card with its distance, brightness and other facts.
- **Pinch** to zoom (double-click on a desktop resets it).
- **Buttons:** constellations · face tracking · Tonight · align · red night mode · settings.
- **Tonight panel** lists:
  - when each planet rises and sets
  - active meteor showers
  - comets brighter than magnitude 12
  - visible passes of the ISS, Tiangong and Hubble over the next 3 days, plus other bright satellites over the next 6 hours

  Tap a pass to jump the sky to that moment.
- **Horizon:** orange domes show glow from nearby towns (estimated with Walker's law: population × distance^-2.5). Red markers are tall masts, towers and buildings, and green ones are hills. Tap any of them for distance and height.
- **Satellites** that are lit by the Sun while your sky is dark are drawn bright, with a dashed trail and an arrow showing which way they're moving.
- **Meteor showers** that are active show a pink starburst at their radiant. Tap it for peak date and expected rates.
- **Viewfinder (HUD) mode** (camera-shaped button): previews the planned sighting-tube heads-up display. It labels only what's inside the central circle. See [viewfinder/DESIGN.md](viewfinder/DESIGN.md) for the hardware design and the pose-feed format.
- **Align:** if labels sit sideways from the real sky (iPad compasses are often 5–15° out, worse near metal), tap the align button, pick a bright object you can see, put it in the circle and tap Lock.
- **Calibrate face distance:** in Settings, hold the iPad at a distance you've measured (40 cm, say) and tap Calibrate. Until you do, it assumes an average gap between the eyes.
