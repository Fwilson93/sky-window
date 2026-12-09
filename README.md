# Sky Window

Hold your iPad up to the sky and it labels what's behind it: stars, planets, the Moon, constellations and bright satellites (ISS, Hubble, Tiangong…).

The screen works like a real window. The app works out how far your eyes are from the glass using the front camera, and draws everything at the size and spacing it really has in the sky. Bring the iPad closer to your face and you see a wider patch of sky, just like a window.

## Files
- `index.html`: the page and its layout
- `app.js`: sensors, face distance, drawing and the controls
- `astro.js`: sidereal time, precession, refraction, and Sun/Moon/planet positions (Schlyter's method, accurate to about 1–2 arcminutes)
- `data.js`: 6,317 naked-eye stars from HYG v4.1 (CC BY-SA 4.0) and constellation lines from d3-celestial (BSD)
- Satellite orbits are downloaded from CelesTrak when the app runs, cached for 12 hours, and calculated with satellite.js.

## Hosting
iPad Safari only gives a page access to the motion sensors, GPS and camera over **HTTPS**, so these files have to be hosted somewhere before they'll work. Any static host will do (GitHub Pages, Netlify, Cloudflare Pages). On the iPad, open the URL in Safari, tap Share → **Add to Home Screen**, and it opens full-screen like an app.

## Using it
- **Tap Start**, then allow Motion, Location and Camera.
- **Point the iPad** at the sky. The circle in the middle names what you're aiming at.
- **Tap anything** to get a card with its distance, brightness and other facts.
- **Pinch** to zoom (double-click on a desktop resets it).
- **Buttons:** constellations · face tracking · align · red night mode · settings.
- **Align:** if labels sit sideways from the real sky (iPad compasses are often 5–15° out, worse near metal), tap the align button, pick a bright object you can see, put it in the circle and tap Lock.
- **Calibrate face distance:** in Settings, hold the iPad at a distance you've measured (40 cm, say) and tap Calibrate. Until you do, it assumes an average gap between the eyes.
