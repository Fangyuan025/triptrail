# Bundled third-party code and data

Everything the page needs is served from this repository, so the app has no CDN dependency.

| File | What | License |
|---|---|---|
| `vendor/maplibre-gl.js`, `.css` | [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) 5.24.2 | BSD-3-Clause, see `maplibre-gl.LICENSE.txt` |
| `vendor/mp4-muxer.mjs` | [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) | MIT, Copyright (c) 2023 Vanilagy |
| `vendor/webm-muxer.mjs` | [webm-muxer](https://github.com/Vanilagy/webm-muxer) | MIT, Copyright (c) 2022 Vanilagy |
| `data/marnet.json` | Shipping lanes from [Eurostat SeaRoute](https://github.com/eurostat/searoute) | EUPL-1.2 |
| `data/countries-50m.json` | [Natural Earth](https://www.naturalearthdata.com) borders as TopoJSON, from [world-atlas](https://github.com/topojson/world-atlas) | Public domain data, ISC packaging |
| `fonts/` | Barlow, Barlow Condensed, Bricolage Grotesque, Instrument Sans, Instrument Serif, Spline Sans Mono | SIL Open Font License 1.1 |

## MIT License (mp4-muxer, webm-muxer)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
