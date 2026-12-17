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
  - Plain glass reflects from both faces. Because the display light is collimated, the two reflections leave parallel and land on the same point at infinity, so there's no double image, **as long as the plate's faces are parallel**. Do **not** use a wedged plate here; a wedge is what would split the image.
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

---

## 6. Component specs

These are worked back from what the HUD needs:
- **Field:** about 12° across.
- **Accuracy:** labels on their stars to well within the 9-pixel ring, about 0.1°.
- **Lag:** under about 20 ms from a movement to the updated display.

### Compute
| Need | Minimum | Recommended | Why |
|---|---|---|---|
| CPU | 4× Cortex-A53 at 1 GHz (Pi Zero 2 W) | 4× Cortex-A76 (Pi 5) or A72 (Pi 4) | Star detection and plate solving on 1–2 MP frames several times a second, plus 60 fps rendering |
| RAM | 1 GB, with a native renderer | 2–4 GB | Chromium kiosk needs about 0.5–1 GB, and the solver's pattern database is tens to a few hundred MB |
| GPU | OpenGL ES 2 | VideoCore VI/VII (Pi 4/5) | 60 fps canvas at the display's native resolution |
| Camera input | MIPI CSI-2 with **libcamera** support for your sensor | same | This is what ties you to the Raspberry Pi family, because sensor drivers are the hard part on other boards |
| Display output | HDMI or MIPI-DSI at native resolution, 60 Hz | same, with no scaling | Scaling and extra buffering add lag |
| I/O | SPI (IMU), UART + 1 GPIO (GPS + PPS), I²C, 2–3 GPIO buttons, 1 MOSFET/PWM pin (dew heater) | same | PPS gives the solver accurate time. The ISS moves up to about 1°/s, so satellite labels need the time to within about 0.1 s. |
| Power | ≤ 2 W (Zero 2 W) | 4–7 W (Pi 5) | About 3–6 h from a 10,000 mAh bank on a Pi 5 |
| Storage | 16 GB microSD | 32 GB A2 microSD or NVMe | |
| Clock | GPS | GPS | No real-time clock battery is needed when the GPS has a fix |

- **Pick a Pi 5 (2 GB is enough) or a Pi 4.** Either runs the existing HUD page in Chromium alongside the solver.
- **A Zero 2 W or CM5** only makes sense for a smaller, lower-power build. The Zero 2 W also needs a lightweight native renderer instead of Chromium. The current HUD page still draws the full sky every frame before blanking it, which is fine on a Pi 5 but wasteful on a Zero.

### HUD display (OLED)
| Spec | Requirement |
|---|---|
| Technology | OLED, so black pixels are fully off. Not LCD. |
| Resolution across the HUD field | **≥ 640 px recommended** (1.1 arcmin per pixel at 12°, about the eye's limit). **320 px minimum** (2.25′ per pixel: readable, but blocky). More than 1280 px gains nothing. |
| Size | 0.39–0.7″ micro-OLED is ideal. Bigger panels need a longer collimator (table below). |
| Dimming | Must reach very low brightness. Plan on a total reduction of about 1000–10,000× from display to eye, from display dimming × combiner reflectance (about 10%) × an ND filter (OD 1–2). |
| Colour | Monochrome red or green is enough. Full colour is optional. |
| Interface | HDMI driver board or MIPI-DSI, 60 Hz, run at native resolution |
| Prototype stand-in | A 0.96″ 128×64 SSD1306 on I²C (5.6′ per pixel) is fine for proving the optics |

### Collimator lens
**Focal length** sets the field: f = display width ÷ (2 × tan(field ÷ 2)), or about **4.8 × display width** for a 12° field.

| Display (active width) | f for 10° | **f for 12°** | f for 15° |
|---|---|---|---|
| 0.39″ 4:3 (7.9 mm) | 45 mm | **38 mm** | 30 mm |
| 0.39″ 16:9 (8.6 mm) | 49 mm | **41 mm** | 33 mm |
| 0.7″ 16:9 (15.5 mm) | 89 mm | **74 mm** | 59 mm |
| 0.96″ 128×64 (21.7 mm) | 124 mm | **103 mm** | 82 mm |

**Diameter** sets the eyebox, the area your eye can move in and still see the whole HUD. It's roughly D − L × field (in radians), where L is the light path from the lens to your eye. At 12°:

| Lens diameter D | Light path L = 80 mm | L = 120 mm |
|---|---|---|
| 25 mm | 8 mm | ~0 mm |
| 30 mm | 13 mm | 5 mm |
| 40 mm | 23 mm | 15 mm |

So aim for **D = 30–40 mm and keep the lens-to-eye path under about 100 mm.** A dark-adapted pupil is about 7 mm, and you want room to move your head.

Other lens requirements:
- **Lens type:**
  - A full-colour display needs an achromatic doublet.
  - A single-colour display can use a plano-convex or (better) aspheric singlet, curved side toward the parallel light, i.e. toward the combiner.
- **Speed:** f/1.5–f/2.5, which is fast, so an aspheric or doublet keeps the edges sharp.
- **Sharpness target:** blur of 1 arcminute or less across the field. That's 22 µm at f = 74 mm, about 3 pixels of a 0.7″ 1080p micro-OLED.
- **Distortion:** under about 2%, or calibrate it out in software.
- **Coating:** anti-reflection coating for the display's colour.
- **Focus:** mount the display on a ±3 mm focus adjustment.
  - **Set it at night:** focus until the labels don't move relative to a star when you shift your eye. That means the display is exactly at infinity.

### Combiner glass
| Spec | Requirement |
|---|---|
| Type | Plane-parallel plate. **Not wedged** (see section 1). |
| Material and thickness | B270, BK7 or good float glass, 1–2 mm |
| Parallelism | Better than about 1 arcminute, so the front and back reflections overlap |
| Flatness | About 1λ per 25 mm is fine for a 1× sight. Microscope-slide or optical-float quality. Ordinary window glass can ripple the reflected image. |
| Reflectance | Uncoated glass reflects about 4–5% per face at 45° (unpolarised), about 10% total, and passes about 90% of the sky. That's usually ideal. Add a 20–30% partial-reflection coating only if the display can't get bright enough. |
| Size | At least D × 1.41D at 45°, plus margin. **About 35 × 50 mm for a 30 mm lens.** |
| Dew | Needs a small heater strip. This is the first thing to fog. |

### ND filter
OD 1.0–2.0 (10%–1% transmission), between the display and the collimator. Carry two strengths, or use a variable ND (two polarisers) if the display can't dim far enough.

### IMU
**Requirements:**
- **Accuracy between solves:** between plate solves (0.2–1 s apart) the gyro alone must hold the pose to about 0.05°. In practice:
  - gyro noise ≤ about 0.005 °/s/√Hz
  - bias stable enough to be re-estimated from each solve
  - output rate ≥ 400 Hz, timestamped, over SPI
- **Magnetometer:** only needed for a rough fallback direction when there aren't enough stars to solve.
- **Mounting:** the IMU must be **rigidly mounted to the same piece as the camera and optics.**

| Choice | Why |
|---|---|
| **TDK ICM-42688-P** (recommended) | Very low gyro noise, SPI, high output rate. You do the fusion yourself, which suits this design because the plate solve is the absolute reference. |
| ST LSM6DSV16X / Bosch BMI088 | Good alternatives. The BMI088 copes well with vibration. |
| Bosch/CEVA **BNO085** (easiest) | Does the fusion on-chip and outputs a "game rotation vector", with a magnetometer included. Simpler to start with, but adds a little lag and you can't tune the filter. |
| + MMC5983MA or LIS3MDL magnetometer | Optional, alongside the ICM-42688-P, for the no-stars fallback |

### GPS
Any u-blox M8 or M10 class module **with a PPS output**. It needs about 1 km location accuracy and time to within about 0.1 s, which you get from gpsd + PPS. Add a coin-cell backup (or a module with one) so it gets a fix quickly when switched on.

### Camera (for plate solving)
| Spec | Requirement | Why |
|---|---|---|
| Field of view | **20–30°** on the long side, and ≥ the HUD field | A 20° × 15° field has about 20 stars brighter than mag 5.5 and about 36 brighter than mag 6. Solvers want 10–20+. |
| Reach | Mag 5.5–6 in ≤ 0.2–0.5 s | Keeps solves frequent, with suburban skies in mind |
| Sensor | Back-side-illuminated low-light sensor, 1–2 MP, pixels ≥ 2.9 µm (Sony STARVIS class). A mono sensor is better if you can get one. | Sensitivity matters more than resolution |
| Pixel scale | 20–90 arcsec per pixel | Star centroiding reaches arcminute accuracy easily at this scale |
| Lens | f/1.2–f/1.6, ~8–12 mm entrance pupil, fixed focus at infinity, low distortion (or calibrated) | Light grasp; distortion goes into the solver's model |
| Shutter | Rolling is fine | Solves happen when the tube is steady. The gyro covers movement. |
| Control | Manual exposure and gain, raw or mono output, 5–10 fps | |
| Interface | CSI-2 with libcamera support | |

**Worked examples:**

| Sensor | Lens | Field | Scale |
|---|---|---|---|
| IMX462 (1920×1080, 2.9 µm) | 12 mm | 26° × 15° | 50″/px |
| IMX296 (1456×1088, 3.45 µm; Pi Global Shutter Camera) | 12 mm | 24° × 18° | 59″/px |
| IMX477 (Pi HQ, 4056×3040, 1.55 µm, bin 2×2) | 16 mm | 22° × 17° | 20″/px (40″ binned) |

---

## 7. Option: let the camera look through its own combiner plate

**Yes, and it's a good idea.** Put a second 45° plate in the tube, on the sky side of the HUD combiner. It reflects part of the incoming light sideways or up into the camera. The camera then looks along exactly the same line as your eye.

```
 eye ◄──────────── HUD combiner ╲ ──────── camera plate ╱ ◄──── sky
                         ▲                      │
                  collimator + OLED              ▼ camera (looks along the eye's line)
```

**Why it's worth it:**
- **Boresight stays put.** Your eye and the camera share one optical line, so there's no separate bracket to bend, and the camera-to-HUD alignment barely drifts. You still calibrate once.
- **No parallax.** Nearby landmarks line up too.
- **Cleaner build.** The camera sits inside the tube rather than strapped to the side.

**The catch is light.** A plain glass plate sends only about 10% to the camera. That costs it about 2.5 magnitudes and would badly hurt plate solving. A 50/50 plate fixes the camera but halves the brightness of the sky you see.

**The fix is a dichroic "hot mirror" made for 45°.** It reflects near-infrared (about 700–1000 nm) to the camera and passes visible light to your eye. You lose essentially nothing, because the dark-adapted eye is almost blind beyond about 650 nm.

For this to work:
- **Camera:** it must have **no IR-cut filter** and good near-infrared response. The IMX462 is strong here, and mono sensors are better than colour.
- **Stars are bright enough in near-IR.** Cool red stars are brighter there, and sun-like stars are roughly as bright as in visible light.
- **Bonus: darker background.** White LED street lighting emits little beyond 700 nm, so the background sky in near-IR is often darker than in visible light.
- **Solver catalogue:** star brightnesses don't match visual magnitudes in near-IR, and the solvers partly rely on brightness order. Test this. If it struggles, rebuild the solver's database from a red band, such as Gaia RP magnitudes.
- **Software flip:** the reflection mirrors the camera image, so flip it in software before solving.
- **Plate quality:**
  - **Flatness:** the camera has far finer resolution (20–60″ per pixel) than the eye at 1×, so this plate needs to be flatter, about λ/4 over the beam. A 25 mm hot mirror from an optics supplier meets that.
  - **Size:** at least about 25 × 35 mm for a camera with a 10 mm pupil and 25° field placed about 30 mm from the plate.
- **Tube aperture:** the tube's front opening must pass the camera's whole field. For example, a 40 mm opening 60 mm in front of the camera allows up to about 37°.

**Why not use the HUD combiner itself?** It would work optically, because sky light reflects off the HUD glass on the side opposite the display. But the camera would then also see the display shining straight through that glass, so every frame would contain your own labels. A separate plate on the sky side avoids that.
