<p align="center">
  <img src="assets/banner.svg" alt="TripTrail: cinematic travel map animations" width="100%"/>
</p>

<h1 align="center">TripTrail</h1>

<p align="center">
  Turn any trip into a cinematic animated map video, right in your browser.<br/>
  Free, no watermark, no account, no API key.
</p>

<p align="center">
  <a href="https://travel-map-animator.vercel.app"><b>Open the studio at travel-map-animator.vercel.app</b></a>
</p>

<p align="center">
  <a href="https://travel-map-animator.vercel.app"><img alt="deploy" src="https://img.shields.io/badge/deployed%20on-Vercel-000?logo=vercel"/></a>
  <a href="https://github.com/Fangyuan025/triptrail/actions/workflows/test.yml"><img alt="tests" src="https://github.com/Fangyuan025/triptrail/actions/workflows/test.yml/badge.svg"/></a>
  <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript"><img alt="stack" src="https://img.shields.io/badge/vanilla%20JS-zero%20build-f7df1e?logo=javascript&logoColor=000"/></a>
  <a href="https://maplibre.org"><img alt="maplibre" src="https://img.shields.io/badge/MapLibre%20GL-v5-396CB2"/></a>
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-green"/></a>
</p>

<p align="center">
  <img src="assets/studio.jpg" alt="The TripTrail studio: a chase camera follows a car through the Alps on 3D satellite terrain" width="100%"/>
</p>

## Demo

<p align="center">
  <img src="assets/demo.gif" alt="A ferry follows real shipping lanes from Venice to Athens on a satellite map" width="720"/>
</p>

<p align="center">
  <a href="https://github.com/Fangyuan025/triptrail/releases/download/v1.0.0/triptrail-demo-1080p60.mp4"><b>Watch the full demo video (1080p60)</b></a><br/>
  A 17-stop round-the-world trip, rendered in the browser with TripTrail 1.0.
</p>

## What it does

**Start from what you have**
- Search for places, click the map, or type a sentence: "Lisbon to Madrid by train, then Barcelona by car".
- Drop in your **photos**. TripTrail reads their GPS and time on your device, groups them into stops, and puts them in order.
- Open GPX, KML or GeoJSON files.

**Routes that make sense**
- Cars, buses and trains follow real roads and ground corridors; bikes and walks use cycling and walking routes.
- Boats keep to the global shipping network, through the Strait of Hormuz and not across it.
- Long flights curve along great circles and cross the date line the short way.
- Ten ways to travel, each with its own hand-drawn icon.

**A look of its own**
- Twelve map styles: satellite, six drawn for TripTrail (Paper, Sage, Terracotta, Lagoon, Midnight, Eclipse) and five classics.
- Four cameras: **Follow**, **Tilt**, **Chase** from behind the vehicle, and **Overview**.
- 3D terrain, a globe among the stars, and visited countries that light up as you arrive.
- Stop names keep clear of the route, and the map's own labels make room for them.
- Three typefaces, any accent color, title card, captions, distance counter and a closing card with your totals.

**Photos, notes and music**
- Up to eight photos per stop, dealt onto the map like prints, plus a note and a date.
- Four built-in soundtracks, composed to the exact length of your film and free to use anywhere, or your own file.

**A real export**
- Every frame is rendered, not recorded, so the video is smooth on any machine.
- 720p, 1080p or 4K at 30 or 60 fps, in 16:9, 9:16, 1:1 or 4:5, as MP4 or WebM.

**Yours to keep**
- Change colors, lettering, camera or frame while the film plays; it does not stop.
- A library of trips saved on your device, with undo and redo for everything.
- Share a trip as a link. The whole trip (without photos and music) is inside the link itself; nothing is uploaded.
- Save a trip as a file, photos included, and open it anywhere.

## Privacy

There is no server and no tracking. Trips, photos and music stay in your browser. The only things sent out are requests to the open map services listed below: map tiles, the places you search for, and the coordinates of your stops when a route is worked out.

## Run it locally

It is a static site with no build step and no dependencies to install. Any web server will do:

```bash
git clone https://github.com/Fangyuan025/triptrail.git
cd triptrail
npx serve
```

Run the tests with Node 22 or newer:

```bash
node --test
```

TripTrail is developed and tested in Chrome. Other current browsers should work too; where WebCodecs is missing, the film is recorded as it plays instead.

## Trip files

**Save trip file** writes a standard GeoJSON `FeatureCollection` that any GIS tool can open. TripTrail keeps its settings in a `triptrail` member and the details of each stop in its properties.

```jsonc
{
  "type": "FeatureCollection",
  "name": "Mediterranean Spring",
  "triptrail": { "version": 2, "settings": { "style": "satellite", "camera": "chase", "terrain": true, "aspect": "16:9", "...": "..." } },
  "features": [
    { "type": "Feature", "geometry": { "type": "Point", "coordinates": [-9.139, 38.722] },
      "properties": { "name": "Lisbon", "date": "12 May", "note": "Pastéis de nata in Belém", "photos": ["data:image/jpeg;base64,…"] } },
    { "type": "Feature", "geometry": { "type": "Point", "coordinates": [-3.704, 40.417] },
      "properties": { "name": "Madrid", "mode": "train" } }
  ]
}
```

- `mode` is how you travelled **to** that stop: `plane`, `train`, `car`, `bus`, `boat`, `bike`, `walk`, `camper`, `motorcycle` or `tuktuk`.
- Everything is optional. A bare list of named points opens fine, and every value is checked on the way in.
- Files and trips from TripTrail 1.x open as they are. Try the bundled [`demo-journey.geojson`](demo-journey.geojson).

## How it works

The film is a pure function of time. `buildTimeline()` turns stops, routes and settings into a list of segments, and `frameAt(ms)` answers what the camera, vehicle, trail and captions are doing at that moment. Preview, scrubbing and export all ask the same question, so what you see is what you get.

The stage has a fixed size for each aspect ratio and is only scaled to fit the window. Export draws the same stage at a higher pixel ratio, one frame at a time: wait for the tiles, draw the map, draw the captions, hand the frame to `VideoEncoder`. The map's own clock is tied to film time, so even label fades are identical in every render.

| Module | Role |
|---|---|
| `model.js`, `store.js`, `db.js` | Trip data, undo history, on-device library |
| `routing.js`, `geo.js` | Roads, sea lanes, great circles and the geometry behind them |
| `timeline.js` | The film as a function of time, and its four cameras |
| `map.js`, `styles.js`, `countries.js` | Map, map styles, terrain, visited countries |
| `scene.js`, `text.js`, `icons.js` | Everything drawn over the map |
| `player.js`, `exporter.js`, `audio.js` | Playback, offline rendering, soundtracks |
| `importers.js`, `photos.js`, `places.js` | Photo locations, GPX and KML, place search |
| `main.js`, `trip-panel.js`, `controls.js`, `dock.js`, `menu.js`, `color.js`, `motion.js` | The studio around it, and how it moves |

## Free data and tools

| What | Source |
|---|---|
| Satellite imagery | [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9) |
| Vector maps | [OpenFreeMap](https://openfreemap.org), [CARTO](https://carto.com) |
| Terrain | [Mapzen Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) |
| Place search | [Photon](https://photon.komoot.io), [Nominatim](https://nominatim.org) |
| Routing | [OSRM](https://project-osrm.org), [FOSSGIS](https://routing.openstreetmap.de) |
| Shipping lanes | [Eurostat SeaRoute](https://github.com/eurostat/searoute) |
| Country borders | [Natural Earth](https://www.naturalearthdata.com) |
| Rendering and muxing | [MapLibre GL JS](https://maplibre.org), [mp4-muxer](https://github.com/Vanilagy/mp4-muxer), [webm-muxer](https://github.com/Vanilagy/webm-muxer) |

Map data © OpenStreetMap contributors. Satellite imagery © Esri, Maxar, Earthstar Geographics. Licenses of bundled code, data and fonts are in [`vendor/README.md`](vendor/README.md).

## License

[MIT](LICENSE) © 2026 Fangyuan Lin
