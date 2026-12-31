# Travel Distance Video

Turn your Google Maps Timeline into an animated map video, with every trip, town and country you reached.

**[Open the app](https://yasserkhan070-droid.github.io/travel-distance-video/)**. It is free, with no account and nothing to install.

![A frame from a video made with the built-in demo traveller](docs/preview.jpg)

## Make your own video

1. **Export your Timeline from your phone.**
   - Android: phone Settings, Location, Location services, Timeline, **Export Timeline data**
   - iPhone: Google Maps, profile picture, Settings, Personal content, **Export Timeline data**
2. **Open the app** in Chrome or Edge on a computer, and choose the file (usually `Timeline.json`).
3. **Pick a year, title, shape and length**, then press **Make video** and save the MP4.

If Timeline was switched off on your phone, there is no history to export.

## What the video shows

- Your running total in kilometres or miles, month by month
- Each country lights up in its own colour, with its name, when you arrive
- The towns you stayed in
- An icon that rides along each long trip: plane, ship, boat, train, metro, tram, bus, car, rickshaw, motorbike, bike, walking, running
- Satellite imagery with roads in amber, railways dashed and rivers in blue
- A closing card with totals for each transport

Tall (9:16) for Reels, Shorts and TikTok, or wide (16:9) for YouTube. Use the built-in music, your own file, or none.

## Privacy

- Your Timeline file is read inside your browser. It is **never uploaded**, and this project has no server.
- To draw the map, your browser asks public map services for tiles of the areas you travelled in. They can see which areas were loaded, but not your routes, dates or file.
- **Hide my routes near home and work** is on by default. It removes GPS points in a circle around those places. Towns and the rest of your routes still show, so watch the video before you post it.

**Do not add your own Timeline file to a public copy of this repository.** The `.gitignore` blocks the usual file names, but check before you commit.

## Good to know

- Distances and transport types are Google's estimates. Days your phone did not record are missing.
- Google has no rickshaw type. An optional setting shows short, slow car rides as rickshaw, marked as an estimate.
- Google often records slow runs as walking.
- Ferry trips of 40 km or more show as a ship, shorter ones as a boat.
- Town names come from a public list and can be corrected in the app.
- Making the video needs a browser with WebCodecs. Chrome and Edge on a computer work best.

Supported files: the Android phone export, the iPhone export, and older Google Takeout "Semantic Location History" files (choose all the months at once). `Records.json` has no trips in it and does not work.

## Run it yourself

There is no build step. Any static web server works:

```
git clone https://github.com/yasserkhan070-droid/travel-distance-video.git
cd travel-distance-video
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

| File | What it does |
| --- | --- |
| `js/parse.js` | Reads the Timeline formats and cleans GPS jumps |
| `js/story.js` | Works out stays, trips, countries, timing and camera moves |
| `js/draw.js` | Draws a frame: map, routes, labels, totals |
| `js/export.js` | Records the frames and music into an MP4 |
| `js/demo.js` | The made-up traveller shown at the start |

## Licence and credits

The code and the built-in music are under the [MIT licence](LICENSE). Map data, libraries, icons and fonts have their own licences, listed in [THIRD_PARTY.md](THIRD_PARTY.md). Videos show the map credits in small print. Please leave them in, because the map providers require it.

This project is not connected to Google.
