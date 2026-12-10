# Aperture Story

A photographic lens floats in the dark. Scroll, and it comes apart into its front glass, its seven-blade iris and its sensor. Halve the hole and watch the light drop to a quarter. Then fly through the glass until the sensor becomes Istanbul. [Try the live site](https://hasancelikcom.github.io/aperture-story/).

## Try it locally

[Try the free two-click experiment](https://hasancelikcom.github.io/aperture-story/?f=2.8#experiment). It starts at ƒ/2.8. Press **Stop down** twice to reach ƒ/5.6. With shutter speed and ISO fixed, the opening admits one quarter of the starting light. The on-screen light meter moves from ×4 to ×1 because its reference is ƒ/5.6.

The 3D lens is an ES module, so serve the folder over HTTP. Run this from the project folder and open [127.0.0.1:8000](http://127.0.0.1:8000/):

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Opening `index.html` straight from disk also works. Browsers block modules on `file://`, so you get the flat version: the same chapters, the aperture experiment drawn as a to-scale diagram with an upside-down sensor preview, and the Istanbul photograph at the end. The same version appears when WebGL2 is unavailable.

## Five chapters

1. **The object.** The assembled lens turns slowly under a studio light. Its coating throws violet-green glints.
2. **Taken apart.** The barrel is cut away. The front group, iris, rear group and sensor slide apart along the optical axis. Drag sideways to turn the lens.
3. **The experiment.** Shutter 1/125 s and ISO 100 stay fixed. Step the ƒ-number with **Open up** and **Stop down**, or drag the slider (arrow keys, Home and End also work). The iris, the light beam, the diagram and the sensor all follow. Go from ƒ/2.8 to ƒ/5.6 and the page explains what you just saw: the hole is half as wide and lets in a quarter of the light.
4. **Through the glass.** The camera flies down the axis through the hole you chose. The upside-down image on the sensor turns upright.
5. **Istanbul.** The sensor hands over to the full-resolution photograph, exposed at your ƒ-number. Open **Exposure and credits** to re-expose it.

**Play the 9-second tour** runs the whole story in one take, including the ƒ/2.8 → ƒ/5.6 step, and holds the last three seconds on the city. Scrolling, touching or pressing a key stops it. The dock numbers jump to chapters. When the browser asks for reduced motion, the camera cuts between still poses, the idle turn and the tour animation are off, and the button steps through chapters instead.

## The optics, and where it simplifies

- Full stops are N = √2ᵏ: ƒ/1.4, 2, 2.8, 4, 5.6, 8, 11, 16. The focal length is 50 mm, so the hole's diameter is 50 mm ÷ N, from 35.4 mm down to 3.1 mm.
- The rendered iris uses that diameter exactly. Its seven-sided opening has the same area as the circle of diameter 50/N, and the diagram in chapter 3 draws the circle to scale.
- Relative light is (5.6 ÷ N)², measured against ƒ/5.6, where the frame appears as generated. That gives ×16 at ƒ/1.4 and ×⅛ at ƒ/16.
- Brightness is scaled by that ratio raised to 1/2.2. This is a gamma approximation of linear light. The 3D sensor and the final photograph use the same formula, so they match at the hand-over.
- The depth-of-field blur on the sensor is an approximation. One flat generated frame has no depth data, so the blur grows with distance from the ferry's row and with the width of the hole.
- The lens is an illustration, not a real optical prescription.

## Files

- `index.html`: the chapters, controls and credits.
- `story.js`: a classic script that runs everywhere. It maps scroll to story progress, owns the aperture experiment and the tour, and exposes `window.ApertureStory` for the 3D layer.
- `lens.js`: the Three.js scene. It imports `./vendor/three/three.module.min.js`, builds the barrel, glass, iris blades and sensor, and follows the shared state. It renders only when something changes, caps the pixel ratio at 1.5, or 1.25 on small screens, and stops drawing once the photograph takes over.
- `style.css`: layout, the fallback and the reduced-motion rules.
- `vendor/three/`: the Three.js runtime and its licence.

## Make it your own

Replace `media/istanbul.webp` with a 16:9 image and keep the subject near the centre so it survives a phone crop. Update the alt text and the credits in `index.html`. To focus the depth-of-field approximation on your subject, set `FOCUS_ROW` in `lens.js` to the subject's height in the image, from 0 at the bottom to 1 at the top.

## Credits

Design, code and optics study by [Hasan Çelik](https://hasancelik.com). The Istanbul scene was generated with Nano Banana 3 in Google Gemini. It depicts a ferry on the Golden Horn at dusk, with Galata Tower above the waterfront. The lens is rendered in the browser with [Three.js](https://threejs.org) (MIT licence).
