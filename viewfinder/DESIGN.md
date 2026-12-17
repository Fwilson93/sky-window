# Sky Viewfinder: design notes

The Sky Viewfinder is a handheld sighting tube with no magnification. You look through it at the real sky, and a heads-up display adds labels for the stars, planets, satellites and comets near the middle of the view. Inside, a small computer works out where the tube is pointing: a wide camera, plate solving, a gyro and GPS. It then draws only the labels that belong in the central focus circle.

The display software is already done. It's Sky Window in HUD mode (`hud.js`), the same code as the iPad app. You can try it on the iPad now (the camera-shaped button, or Settings → Viewfinder), and it runs unchanged on the device.

---

## 1. The one thing to get right: put the labels at infinity

If you project labels onto a film or screen close to your eye, two things go wrong:

- **Focus:** your eye can't focus on the film and the stars at the same time. Either the labels or the stars will be blurred.
- **Parallax:** if you move your eye a few millimetres, the labels slide relative to the stars.

The fix is the same as in a fighter-jet HUD or a red-dot gun sight. Put the display at the focal plane of a lens or concave mirror, the **collimator**. The display's light then leaves as parallel rays, so its image sits at infinity, the same "distance" as the stars. The labels are sharp along with the stars and stay locked to them wherever your eye is in the eyebox. A Telrad finder works the same way for its rings.

```
                       real sky (straight through)
                                 │
              ┌──────────────────┼──────────────────┐
   eye  ◄─────┼──────────────────╳──────────────────┼────  objective end (open, or plain glass)
              │                 ╱ combiner: glass plate at 45°,
              │                ╱  reflects a little display light toward the eye
              └───────────────┼─────────────────────┘
                              │  collimated light
                         ┌────┴────┐
                         │  lens   │  collimator, focal length f
                         └────┬────┘
                              │  f
                         ┌────┴────┐
                         │ micro-  │  display at the lens's focal plane
                         │  OLED   │
                         └─────────┘
       camera (looks along the tube, 20–30° field) is mounted beside or under the tube
```

### How big the labelled field is
The HUD covers about `display width ÷ focal length` radians:

| Display | Width | Collimator f | HUD field |
|---|---|---|---|
| 0.39″ micro-OLED | ~8.6 mm | 50 mm | ~10° |
| 0.7″ micro-OLED | ~15.5 mm | 75 mm | ~12° |
| 0.96″ OLED (128×64) | ~22 mm | 100 mm | ~12.5° |

- **Field:** 10–15° is a good finder field. Orion's Belt is about 3° long and the Plough about 25°. The app's default of 12° wide with a 3° focus circle matches this.
- **Eyebox:** how far you can move your eye and still see the whole HUD is set by the collimator's diameter. A 25–30 mm lens is comfortable for a 1× sight.

### Choosing the parts
- **Display:** it must be OLED. An LCD's backlight glows grey across the whole field and ruins dark adaptation, whereas OLED black is truly off, so only the labels show. Micro-OLEDs sold with HDMI driver boards (for FPV goggles and DIY AR) plug straight into a Raspberry Pi.
- **Brightness:** even at its lowest setting an OLED is far brighter than the night sky. Plan on a neutral-density filter over the display and a low-reflection combiner.
- **Combiner:** plain glass or a 10–30% reflective plate is better than a 50/50 beamsplitter. You keep 70–90% of the starlight, and the weak reflection dims the HUD to the right level anyway.
  - Plain glass reflects from both faces and gives a faint double image. Use glass with an anti-reflection coating on the back face, or a slightly wedged plate.
- **Colour:** red keeps your night vision. Green is easiest to read. Both are options (`color=red|green|amber|white`).
- **Mirroring:** one reflection mirrors the image, so the display has to be drawn flipped. Use `flip=y` for the layout above, where the display is below and the image is reflected up into the tube.

---

## 2. Working out where the tube points

| Job | Part | Why |
|---|---|---|
| **Absolute pointing** | camera + plate solving | Solving the star pattern in a frame gives RA/Dec and roll to about an arcminute, with no compass error. This is the key upgrade over the iPad. |
| **Fast tracking** | gyro/IMU (e.g. BNO085) at 100+ Hz | Plate solving runs a few times a second at most and fails while the tube is moving (stars streak). The gyro carries the pose forward between solves, and each solve corrects the gyro's drift. |
| **Coarse fallback** | magnetometer + accelerometer | Gives a rough direction (5–15°, like the iPad) in twilight or cloud when there aren't enough stars to solve. |
| **Time and place** | GPS (u-blox M8/M10 class) | Time matters because the Pi has no clock battery. Location to within a kilometre is plenty for stars and planets, and matters more for satellites and the Moon. |
| **Compute** | Raspberry Pi 5 (or Zero 2 W for size and power) | Runs the solver and drives the micro-OLED over HDMI. |

**Camera:** aim for a 20–30° field, wider than the HUD so it always sees enough stars. Two good options:
- Raspberry Pi HQ camera (IMX477) with a 16 mm C-mount lens, giving about 22° × 17°.
- A STARVIS low-light module (e.g. IMX462), which is more sensitive and better with short exposures.

**Solvers:**
- **tetra3** (from ESA) and its fork **cedar-solve**, with **cedar-detect** for finding stars, are open-source "lost-in-space" solvers. They typically solve a frame in well under a second on a Pi.
- **PiFinder** is an open-source telescope finder built on the same pieces: Pi, camera, IMU and plate solving, with a small screen rather than a HUD. Its solver and IMU code is a good starting point.

### Boresight calibration (once)
The camera, the IMU and the HUD optics never point in exactly the same direction. Store a fixed rotation from camera to HUD:
1. Put a bright star in the HUD's centre mark and press a button.
2. Repeat with a second star, well away from the first, to fix the roll.

This is the same idea as Align in the iPad app.

Because the camera sits a few centimetres off the eye's line of sight, there's a small parallax offset. It makes no difference for anything in the sky, and only matters for nearby landmarks.

### Latency
If the labels lag, they slide off their stars as you swing the tube. Aim for under about 20 ms from movement to updated display:
- read the gyro at 100–400 Hz
- predict the pose one display frame ahead
- run the display at 60 Hz

---

## 3. Software

```
 camera ──► star detection ──► plate solve ─┐
                                            ├─► pose fusion ──► boresight ──► WebSocket :8899 ──► HUD page
 IMU (gyro) ────────────────────────────────┘   (gyro between solves,        {"ra","dec","roll",   (Chromium kiosk
 GPS ──► lat, lon, time ─────────────────────────  solve corrects drift)      "lat","lon","time"}   on micro-OLED)
```

- **HUD page (done):**
  - Load the app with `?hud=1&kiosk=1&ws=ws://localhost:8899&flip=y&color=red&fov=12&focus=3`.
  - It draws pure black with labels only inside the focus circle, fades labels in and out at the circle's edge, and picks the most interesting objects first: planets, the Moon, comets, lit satellites, meteor radiants, then named stars by brightness.
  - `fov` must equal the real HUD field from the table above. That makes the labels land on their stars.
- **Pose message (done):** documented in `fake_pose.py`, which streams a test pointing so the HUD can be developed without hardware:

  ```bash
  python3 viewfinder/fake_pose.py --ra 83.8 --dec -1.2 --lat 51.5 --lon -0.12
  ```

  Then open `http://localhost:8765/?hud=1&ws=ws://localhost:8899`.
- **Solver service (to write):** a Python program built from picamera2, cedar-detect and cedar-solve (or tetra3), the IMU driver, gpsd, and fusion and boresight code. It publishes the same messages as `fake_pose.py`.
- **Offline use:**
  - The satellite and comet data are cached, so a Pi that syncs on home Wi-Fi works in the field.
  - `satellite.js` currently loads from a CDN and should be copied into the repo for the device.

---

## 4. Rough parts list

Prices are ballpark, in GBP, and vary a lot by supplier.

| Part | Rough cost |
|---|---|
| Raspberry Pi 5 (4 GB), or Zero 2 W | £55 (or £15) |
| Camera: Pi HQ camera + 16 mm lens, or IMX462 module | £75 (or £30) |
| Micro-OLED with HDMI driver board | £50–150 |
| Collimating lens (25–30 mm achromat, f 50–100 mm) | £20–40 |
| Combiner (AR-coated glass or low-reflection beamsplitter plate) + ND filter | £20–40 |
| IMU (BNO085 breakout) | £20–30 |
| GPS module | £15–25 |
| USB-C power bank, cables, buttons, 3D-printed tube | £30–50 |
| **Total** | **roughly £250–450** |

**Power:** a Pi 5 draws roughly 5–8 W, so a 10,000 mAh bank gives a few hours. A Zero 2 W lasts much longer, but solves more slowly.

**Dew:** dew on the combiner is the classic failure. Add a small resistive heater strip.

---

## 5. Suggested build order

1. **Try the experience now.** Use HUD mode on the iPad with "simulated real sky" on, and tune the field width, focus circle and label count.
2. **Bench the solver.** On a laptop, run cedar-detect and cedar-solve on night-sky photos taken with the chosen camera and lens. Feed the results into the HUD with the message format above.
3. **Build the optics mock-up.** Use a cardboard or 3D-printed tube, a lens, a glass plate and any small OLED showing a test grid. Check focus at infinity (no parallax when you move your eye) and brightness through an ND filter.
4. **Integrate.** Put the Pi, camera, IMU and GPS on the tube, write the solver service, and do the boresight calibration.
5. **Refine.** Add the gyro prediction for latency, dew heater, a button to cycle label sets or a "find" mode (arrows at the edge of the HUD pointing to a chosen target), and a battery gauge.
