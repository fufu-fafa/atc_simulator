# CGK ATC simulator

Phase 0: one A320 flies in from 45 NM and lands itself on runway 25L at Jakarta Soekarno-Hatta. The player can take over with heading, altitude and speed instructions.

For entertainment only, not for navigation.

## Run it

    npm install
    npm run dev      # opens a local version that reloads as you edit
    npm test         # 32 tests of the map, movement, approach and landing
    npm run check    # type check
    npm run build    # writes dist/index.html, the whole game as one page

## Folders

- `packages/sim`: the simulation. It never touches the screen, and the same inputs always give the same flight.
- `packages/app`: the radar map, side view and controls, drawn on canvas.
- `data`: airport, aircraft and scenario files.
- `tools`: `build.mjs` makes the page. `build-data.mjs` rebuilds the airport and coastline files from the OurAirports CSV files.

## Where the data comes from

| Data | Source | Notes |
| --- | --- | --- |
| Runway ends, lengths, elevations | SkyVector, cross-checked with OurAirports | The two agree within 40 m |
| Radio beacons, Halim runway | OurAirports | Public domain |
| Coastline | Natural Earth 1:10m | Public domain, simplified |
| A320 speeds and rates | OpenAP kinematic set (LGPL) | Rounded; measured from real flights |
| Turning points on each route | Invented | Replace with published arrival fixes from the AIP |
| Minimum altitudes over terrain | Not modelled yet | |
