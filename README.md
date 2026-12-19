# CGK ATC simulator

Phase 2: you are Jakarta Arrival and, in shift 4, Jakarta Departure too. Guide airliners onto runways 24 and 25L, climb departures from 25R out through them, keep everyone apart, and finish the shift with a score. There are four shifts, each in a relaxed or a realistic mode.

For entertainment only, not for navigation.

## Run it

    npm install
    npm run dev      # opens a local version that reloads as you edit
    npm test         # flight, commands, separation, traffic, and a bot that plays every shift
    npm run check    # type check
    npm run build    # writes dist/index.html, the whole game as one page

## Commands

Select an aircraft, then use the gauges, the map or the command line. Several typed commands can share one line.

| Action | Typed | On screen |
| --- | --- | --- |
| Heading | `GIA412 H230` | Drag a line from the aircraft, or turn the dial |
| Altitude, hundreds of feet | `GIA412 A30` | Altitude gauge |
| Speed, knots | `GIA412 S180` | Speed gauge |
| Fly to a fix | `GIA412 D DKI` | Tap the fix |
| Hold | `GIA412 HOLD DKI`, or `HOLD` for here | Press and hold the fix, or Hold here |
| Clear the approach | `GIA412 APP 25L` | Clear 25L, or tap the final line |
| Hand to Tower | `GIA412 TWR` | To Tower, or drag the label sideways |
| Hand to Control (departures) | `LNI620 CTL` | To Control, or drag the label sideways |
| Go around | `GIA412 GA` | Go around |

The callsign can be left out for the selected aircraft, or shortened to its number. Space pauses, Enter sends, Escape clears.

## Rules

- **Separation:** 3 NM or 1,000 ft, and the ICAO wake gaps behind heavier aircraft. 24 and 25L count as independent once both aircraft are on final. An amber dashed circle means a conflict within 60 seconds; a red square means separation is lost. The third loss ends the shift.
- **Realistic mode:** aircraft pick up final only within 25 NM and the glide path within 10 NM, join at 30° or less, and need 2 NM level first. Relaxed mode has no range limit and allows 45°.
- **Runway 24 is visual:** it has no ILS, in either mode. The crew must be within 10 NM and see the runway before you clear it; they report it in sight. They then choose their own turn onto final, speed and descent. They refuse if they are too high, and a new heading or altitude cancels the approach. On their own side of 24 they keep clear of 25L traffic by eye.
- **Departures (shift 4):** Tower clears each take-off from 25R by itself, once the next landing on 24 is at least 4 NM out, the aircraft before has 90 seconds and enough distance (120 seconds behind a heavy), and no arrival is in the climb-out. The strip under the map shows who is waiting and why. Departures climb to 5,000 ft straight ahead until you steer them. Control takes them beyond 25 NM, at 10,000 ft or more, flying within 30° of their exit and with no conflict.
- **Go-arounds:** too high at 4 NM, unstable, runway occupied at 1 NM, no Tower clearance by 1.5 NM, or on your instruction.
- **Score:** landing or departure +100, a gap within 0.5 NM of the minimum up to +50, every 10 seconds after the flight's "Land by" or "Due" time −1, each message beyond six per flight −5, go-around −150, flight leaving the airspace −150, separation lost −500.

## Folders

- `packages/sim`: the simulation. `shift.ts` runs a whole shift; `sim.ts` is phase 0's single scripted flight, kept for its tests. It never touches the screen, and the same inputs always give the same flight.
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
| Other aircraft types | Game plan | Approximate; not yet checked against a published set |
| Minimum altitudes over terrain | Simplified for the game | Two circles, around Mt Pangrango and Mt Salak |
| Departure exits, climb and handoff limits, the 4 NM link between 25R and 24 | Game values, using the real beacons | Replace the exits with published departure routes from the AIP |
| 45 NM entry points, missed approach turns | Invented | Replace from the AIP |
| Runway 24 approach | Game plan: no ILS on 24 | Flown visually; the 10 NM sighting distance is a game value |
