# Aperture Story

Scroll to open a seven-blade iris onto Istanbul. Watch the first patch of color through the blades, then keep scrolling until the city fills the window. [Try the live site](https://hasancelikcom.github.io/aperture-story/).

## Try it locally

Download or clone this repository and open `index.html` in a browser. To serve it over HTTP using Python, run the following command from the project folder and open [localhost:8000](http://localhost:8000/).

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Scroll or swipe to open and close the iris. Drag the aperture slider for precise control, or focus it and use the arrow keys. Home and End move to either end. **Open the iris** plays the transition. **Replay** returns to the beginning. The button jumps between endpoints when the browser requests reduced motion.

## Make it your own

1. Replace `media/istanbul.webp` with a wide image. Put the subject close to the center so it stays in view through the narrow opening and on phones.
2. In `index.html`, update the scene's alternative text, reveal title and credit. Open the site and check how much of the subject you can see at the beginning, halfway through and at the end.
3. To change the motion, start with `story.js`. It maps scroll distance to a number between zero and one. The slider and buttons drive the same scroll position. `lens.js` uses that value to draw the iris and barrel on a canvas above the still image.

The aperture readout describes the virtual opening. The city keeps the same exposure as the blades move. All rendering happens locally in the browser. The site uses no framework, external fonts or runtime AI service.

## Credits

Design and interactive study by [Hasan Çelik](https://hasancelik.com). The Istanbul scene was generated with Nano Banana 3 in Google Gemini. It depicts a ferry on the Golden Horn at dusk, with Galata Tower above the waterfront. The lens and its seven leaves are drawn by the browser.
