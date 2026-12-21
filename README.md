# CGK ATC simulator

Phase 3. There are three places to work, each in a relaxed or a realistic mode:

- **Radar (shifts 1 to 8):** you are Jakarta Arrival and, in shifts 4, 6, 7 and 8, Jakarta Departure too. Guide airliners onto runways 24, 25L and 25R, or 06 and 07R once the wind turns, climb departures out through them, steer around storms, and keep everyone apart.
- **Tower (shifts T1 to T5):** you are Soekarno Tower. Clear landings on 24 and 25L, fit take-offs between them, and let aircraft cross 25R to reach their gates. Everyone taxies by themselves. T5, the Mudik peak, runs all three runways at about 76 movements an hour, as radar shift 8 does.
- **Ground (shifts G1 to G4):** you are Soekarno Ground. Approve pushbacks, choose taxi routes, and keep aircraft from meeting nose to nose. Tower runs by itself. G4, the Mudik peak, is the same traffic as T5 on the taxiways.

For entertainment only, not for navigation.

## Run it

    npm install
    npm run dev      # opens a local version that reloads as you edit
    npm test         # flight, commands, separation, traffic, taxiing, and bots that play every shift
    npm run check    # type check
    npm run build    # writes dist/index.html, the whole game as one page

Every push to `main` also builds the game and publishes it on GitHub Pages (`.github/workflows/pages.yml`). This needs **Settings → Pages → Source** set to **GitHub Actions** once.

## Radar commands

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

## Tower commands

Every flight has a strip with buttons for what you can say to it now. The same buttons appear on the map beside the aircraft you select.

| Action | Typed |
| --- | --- |
| Clear to land | `GIA412 LAND` |
| Cross the runway | `GIA412 X25R` |
| Line up and wait | `LNI620 LU` |
| Clear for take-off | `LNI620 TO` |
| Take back a clearance that has not been used | `LNI620 HOLD` |
| Go around | `GIA412 GA` |

## Tower rules

- **Landing:** clear each one before 1.5 NM, and keep its runway free by 1 NM, or the crew goes around. Arrival brings it back a few minutes later.
- **Take-off:** the next landing must be at least 3 NM away when the roll starts. On 25R that means landings on 24, since the two runways are only 500 m apart, and the last one there must have slowed to 60 kt.
- **Wake:** 90 seconds between take-offs, 120 behind a heavy and 180 behind an A380. Departures wait at two holding points (N1 and N2, or S1 and S2), so you can choose who goes first.
- **Crossing 25R:** only while no one is taking off or cleared to.
- **Relaxed mode:** a clearance that would break a rule is held back, and the strip says why. **Realistic mode:** it goes out, and breaking the rule costs 500 points. The third time, or a collision, ends the shift.
- **Score:** as on the radar. Late means more than 2½ minutes over the normal taxi time to the gate, or more than 4 minutes from reaching the runway to passing 1,500 ft. A departure's clock is paused while the rules block its take-off, so only time when you could have cleared it counts. The strip shows the time each flight is due, or that its clock is paused.

## Ground commands

Every flight has a strip with buttons, as in the tower. You build every route yourself: press the next taxiway on the map or in the list, one after another, up to the ringed gate or holding point, then press Taxi. Back undoes one step. New route does the same for an aircraft under way.

| Action | Typed |
| --- | --- |
| Approve the pushback | `GIA412 PUSH` |
| Taxi, naming every taxiway in order | `GIA412 TAXI NP2 N1` |
| Taxi, if it was pushed back with a route | `GIA412 TAXI` |
| Stop, and go on | `GIA412 HOLD`, `GIA412 GO` |

## Ground rules

- **Departures** ask for a pushback, then for a route to their runway. Build the route before the pushback to choose which way the aircraft will face. You are done with them when they reach the line at the holding point.
- **Arrivals** ask for a route as they leave the runway, and stop clear of it until they have one. Left there, they block that exit for the next landing.
- **Crossing 25R:** you choose where, with N6M, N7M or N8M in the route. Tower decides when.
- **Relaxed mode:** crews let each other pass, so nobody gets stuck. A pushback into someone, or a new route that would lock someone in, is held back.
- **Realistic mode:** crews follow their route as long as the way is free. An amber ring warns up to 90 seconds before two of them meet nose to nose. If they do, a tug takes one away after a minute, for 500 points. The third time ends the shift.
- **Score:** +100 for each arrival at its gate and each departure at its runway. Late means more than 2 minutes over the normal time.

## Radar rules

- **Separation:** 3 NM or 1,000 ft, and the ICAO wake gaps behind heavier aircraft. 24 and 25L, and 25R and 25L, count as independent once both aircraft are on final; while one of them is still joining, 3 NM or 1,000 ft is enough between them, with no wake gap, since the runways are too far apart for wake to cross. An amber dashed circle means a conflict within 60 seconds; a red square means separation is lost. The third loss ends the shift.
- **Realistic mode:** aircraft pick up final only within 25 NM and the glide path within 10 NM, join at 30° or less, and need 2 NM level first. Relaxed mode has no range limit and allows 45°.
- **Runway 24 is visual:** it has no ILS, in either mode. The crew must be within 10 NM and see the runway before you clear it; they report it in sight. They then choose their own turn onto final, speed and descent. They refuse if they are too high, and a new heading or altitude cancels the approach. On their own side of 24 they keep clear of 25L traffic by eye.
- **Departures (shift 4):** Tower clears each take-off from 25R by itself, once the next landing on 24 is at least 4 NM out, the aircraft before has 90 seconds and enough distance (120 seconds behind a heavy), and no arrival is in the climb-out. The strip under the map shows who is waiting and why. Departures climb to 5,000 ft straight ahead until you steer them. Control takes them beyond 25 NM, at 10,000 ft or more, flying within 30° of their exit and with no conflict.
- **Low visibility (shift 6):** 24 is closed, so arrivals land on 25R (from the north) and 25L (the rest), and departures leave from the same two runways: Lion, Citilink and Wings Air from 25L, next to Terminal 1, everyone else from 25R. 25R and 25L are independent once both aircraft are on final. On each runway Tower lines a departure up a minute before it goes, one runway at a time, but only when no landing still in the air will need the runway first, and clears it once the next landing is at least 4 NM out and the last one has been down for 67 seconds. While one is lined up, the other runway's departures wait for it. Take-offs from one runway stay 90 seconds apart (120 behind a heavy, 180 behind an A380), and keep 4 NM behind the one before; take-offs from the other runway follow a minute later, two when the second climbs faster than the first, and as on one runway behind a heavy or an A380. Each runway's departures go in the order they are ready. A landing that finds a departure still on its runway at 1 NM goes around.
- **Wind shift (shift 7):** the wind turns from the west to the east, through calm. Until 25:00, arrivals land on 24 and 25L and departures leave from 25R, as in shift 4. From 25:00, 06 and 07R take landings and 07L take-offs, linked to 06 as 25R is to 24, and 24 and 25L take no new approach clearances. Crews already cleared for them may land until 33:00; after that the tailwind is too strong, and they go around or give up the approach. 06 and 24 are one runway, and so are 07R and 25L: a landing still on it sends one at the other end around. Tower holds a take-off while a landing the other way is cleared for its approach, or after the change on its way to a new runway, within 15 NM. Departures ready from four minutes before the change wait for 07L, and their clock starts at 33:00. Arrivals from the north land on 06 after the change, the rest on 07R.
- **Mudik peak (shift 8):** all three runways, as CGK uses them: 24 for landings, 25R for take-offs, linked to 24 as in shift 4, and 25L for both, as in shift 6. Arrivals from the north land on 24, the rest on 25L; Lion, Citilink and Wings Air leave from 25L, everyone else from 25R. Thirty arrivals and twenty-six departures in about 45 minutes, twelve free messages each, and 1 point lost every 20 seconds late.
- **Storms (shift 5):** cells drift with the wind, grow and fade. The hatched part is where crews will not go, and the dashed outline shows the cell ten minutes from now. A crew asks for a heading about 100 seconds before a storm, refuses one that leads into a storm within 40 seconds, and turns away by itself at 25 seconds, which costs 50 points and cancels its approach. Storms stay at least 10 NM from the airport, and never cover the last 15 NM of a final or the places where arrivals appear, and every arrival gets 10 minutes more.
- **Go-arounds:** too high at 4 NM, unstable, runway occupied at 1 NM, no Tower clearance by 1.5 NM, or on your instruction.
- **Score:** landing or departure +100, a gap within 0.5 NM of the minimum up to +50, every 10 seconds after the flight's "Land by" or "Due" time −1 (every 20 seconds in shifts 3, 5, 7 and 8; shifts 3 and 7 give every arrival 2 minutes more, shift 8 three), each message beyond six per flight (twelve in shifts 3, 5, 7 and 8) −5, go-around −150, flight leaving the airspace −150, storm dealt with too late −50, separation lost −500.

## Replay

At the end of every shift, radar, Tower or Ground, the summary lists up to five moments to watch again: everything that cost points, worst first, then, if there are fewer than three of those, the closest calls.

| Position | Moments that cost points | Close calls |
| --- | --- | --- |
| Radar | Separation lost, go-arounds, flights that left the airspace, storms entered, late flights | Two aircraft within 1 NM of their minimum without the height to be apart; two in line on one final do not count, since a tight gap there is the aim |
| Tower | Runway rules broken, runway incursions, go-arounds, late flights | Take-offs started with the next landing less than 1 NM outside the 3 NM rule |
| Ground | Nose-to-nose meetings that needed a tug, late flights | Warnings of a nose-to-nose meeting that never became one |

A late flight's moment is when its clock ran out, so the replay shows where it was stuck. Watch plays the shift again from its start with your own messages, fast up to 45 seconds before the moment, then at 2× until the moment itself, where it pauses. The map keeps the aircraft in view and rings them; a pair is joined by a line with the distance between them, and on the radar the height too. A box under the map, in place of the final approach strip and side view or the runway board, says what happened, how close it was and your last message to them before it. Press a speed to see what happened next. Nothing can be sent during a replay.

## Folders

- `packages/sim`: the simulation. `shift.ts` runs a radar shift, `tower.ts` a Tower shift, and `ground-control.ts` a Ground shift. `storm.ts` places the storms. `radar-ground.ts` lets aircraft taxi in a radar shift; it follows the shift and never changes it. `ground.ts` is the taxiing itself: an aircraft gets the next piece of taxiway only if everyone could still finish their route afterwards, which is what rules out a deadlock. Realistic Ground shifts switch that off. `sim.ts` is phase 0's single scripted flight, kept for its tests. Each position keeps the moments for the replay as it goes; `session.ts` picks which to show. It never touches the screen, and the same inputs always give the same flight.
- `packages/app`: the screens, drawn on canvas. `scope.ts` is the radar, which shows taxiways, terminals and taxiing aircraft once you zoom in close, `field.ts` the airport map, `desk.ts` the Tower and Ground strips and the runway board.
- `data`: airport, aircraft and scenario files.
- `tools`: `build.mjs` makes the page. `build-data.mjs` rebuilds the airport and coastline files from the OurAirports CSV files, and `build-ground.mjs` the taxiways and gates from OpenStreetMap.

## Where the data comes from

| Data | Source | Notes |
| --- | --- | --- |
| Runway ends, lengths, elevations | SkyVector, cross-checked with OurAirports | The two agree within 40 m |
| Radio beacons, Halim runway | OurAirports | Public domain |
| Coastline | Natural Earth 1:10m | Public domain, simplified |
| Taxiways, aprons, terminals, gates, holding points | © OpenStreetMap contributors | Open Database Licence: keep the credit on the map, and share changes to `ground.json` under the same licence. 61 of 78 numbered gates are used; the rest have no usable line on the map |
| Which airline uses which terminal | Game values | Approximate, since airlines move often |
| Tower distances, times and crossings | Game plan and game values | In `tower.json` |
| A320 speeds and rates | OpenAP kinematic set (LGPL) | Rounded; measured from real flights |
| Turning points on each route | Invented | Replace with published arrival fixes from the AIP |
| Other aircraft types | Game plan | Approximate; not yet checked against a published set |
| Minimum altitudes over terrain | Simplified for the game | Two circles, around Mt Pangrango and Mt Salak |
| Departure exits, climb and handoff limits, the 4 NM link between 25R and 24 (07L and 06 the other way), the 4 NM a landing on the same runway must be out | Game values, using the real beacons | Replace the exits with published departure routes from the AIP |
| Shift 7's wind change: when it comes, how long crews may still land with a tailwind, the 15 NM Tower keeps between a take-off and a landing the other way | Game values | |
| 25R approach | Game plan: ILS, as on 25L; missed approach straight ahead | Check against the AIP |
| 45 NM entry points, missed approach turns | Invented | Replace from the AIP |
| Runway 24 and 06 approaches | Game plan: no ILS on 06/24 | Flown visually; the 10 NM sighting distance is a game value |
| 07R approach | Game plan: ILS, as on 25L; missed approach turns right, away from 06 | Check against the AIP |
