# Sticker bleed maker

**[Open the live site](https://phi1618033.github.io/sticker-bleed-maker/)**

Adds a multicolored bleed around a transparent image by extending the artwork's own edge colors outward, so a slightly misaligned cut shows no white slivers.

- Set the size by width in mm or by DPI
- Adjustable bleed, cut line offset, smoothing, color blending and hole handling
- Cut test: drag the sticker to simulate blade drift and see whether white shows
- Saves an RGB or CMYK (FOGRA39 coated) PDF with a spot-color cut line, an SVG with the bleed artwork embedded as a bitmap and the cut line on its own layer, a PNG with bleed, and a cut line SVG, all on the same page size
- Export resolution: the image's own, 150, 300 or 600 dpi, or a custom value
- Runs entirely in the browser. Images are never uploaded.

## Run it

Use the [live site](https://phi1618033.github.io/sticker-bleed-maker/), or download the repository and open `index.html` in a browser. There is no build step and nothing to install.

## Files

- `index.html`: page and styles
- `app.js`: interface, preview and settings
- `engine.js`: bleed and cut line calculation, run in a Web Worker
- `export.js`: PDF, PNG and SVG writers
- `cmyk.js`: sRGB to CMYK conversion table, sampled from the FOGRA39L Coated ICC profile
- `sample.js`: the example artwork shown on load

## License

[MIT](LICENSE)
