# ATC simulator: Jakarta, Dubai and Los Angeles

Phase 3. Choose an airport at the top of the menu: Jakarta (CGK), Dubai (DXB) or Los Angeles (LAX). Each has its own map, traffic, rules and seventeen shifts, and keeps its own best scores. At each there are three places to work, in a relaxed or a realistic mode:

- **Radar (shifts 1 to 8):** you are Arrival and, in shifts 4, 6, 7 and 8 (at Los Angeles in 5 as well), Departure too. Guide airliners onto the runways, climb departures out through them, steer around storms, and keep everyone apart.
- **Tower (shifts T1 to T5):** clear landings, fit take-offs between them, and let aircraft cross the take-off runway to reach their gates. Everyone taxies by themselves. T5 is the busiest hour, as in radar shift 8: the Mudik peak at Jakarta, with all three runways at about 76 movements an hour, the midnight wave at Dubai, and Thanksgiving Sunday at Los Angeles, on four runways.
- **Ground (shifts G1 to G4):** approve pushbacks, choose taxi routes, and keep aircraft from meeting nose to nose. Tower runs by itself. G4 is the same traffic as T5 on the taxiways.

New players start with the [tutorial](#tutorial): three short lessons at Jakarta, one for each place to work.

The rules below are written for Jakarta's runways. What is different at [Dubai](#dubai) and at [Los Angeles](#los-angeles) has its own section.

For entertainment only, not for navigation.

## Run it

    npm install
    npm run dev      # opens a local version that reloads as you edit
    npm test         # flight, commands, separation, traffic, taxiing, and bots that play every shift
    npm run check    # type check
    npm run build    # writes dist/index.html, the whole game as one page
    npm run roblox   # writes dist/roblox/atc-tower.rbxlx, the same game in a 3D control tower for Roblox, and atc-lobby.rbxlx, where crews meet
    npm run android  # writes dist/atc-simulator.apk, the same game as an Android app

Every push to `main` also builds the game and publishes it on GitHub Pages (`.github/workflows/pages.yml`). This needs **Settings → Pages → Source** set to **GitHub Actions** once.

The Android app (`packages/android`) shows the built page in a WebView, always on its side and over the whole screen: the map on the left and the desk on the right, like the screens in the Roblox tower. The page has the same layout in a browser on a phone held sideways. It needs no internet and asks for no permissions; Android 8 or later, with an up-to-date Android System WebView. Building it needs the Android SDK, and Android Studio or Java 17 to 25. Without a `packages/android/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`) the APK is signed with this computer's debug key: fine to install by hand, not to publish. Raise `versionCode` in `app/build.gradle.kts` for each release.

In the Roblox version the player walks around in the tower and sits down at a screen for each position, alone or as a crew that works radar, tower and ground in one shift. Crews meet in a lobby first, a hall of the terminal. It uses the same simulation and data; see [its README](packages/roblox/README.md).

## Tutorial

The menu for Jakarta opens with three lessons. Each is a real shift with a few fixed flights, always in relaxed mode. First every step is guided, and time stands still until it is done, so nobody can be too late. Then the player handles the rest alone, with a tip on the card that follows the traffic.

| Lesson | Guided | Alone |
| --- | --- | --- |
| 1. Radar, about 7 minutes | Bring one aircraft onto 25L: heading, altitude, speed, approach clearance, Tower | A second one, from the south |
| 2. Tower, about 6 minutes | A landing on 24, a take-off from 25R, a crossing between them | One more of each |
| 3. Ground, about 4 minutes | A route, a pushback, and a landing's way to its gate | One departure and one arrival |

A card on the map says what to do, and an amber ring shows where. A message that does not fit the step is held back, and the card says what to send instead. Enter goes on from a step that is only to be read. Lessons have no best score, only a mark when they are done.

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

At Dubai and Los Angeles most of the main taxiways have a usual direction. Small arrows on the map show it wherever all the runways in use agree, and turn round with them. A button that leads against it, for the runway of the aircraft you selected, is amber and has a warning sign. That is only a warning: you may still send it there.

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

## Dubai

Dubai has two runways, 12L/30R and 12R/30L, only 385 m apart, and the second threshold of each pair lies 1.9 km further on. The shifts teach the same things in the same order as Jakarta's, but the way DXB works. The rules are Jakarta's, except for these:

- **Traffic:** about as many flights as at Jakarta in the early shifts and fewer at the peaks, but nearly half of them are heavy, against one in eight at Jakarta, and one in ten is an A380.
- **One stream for two runways (shifts 2, 3, 5 and 8):** landings on 30L and 30R count as one final, with 3 NM between any two. Wake gaps are those of ICAO's enhanced wake separation: behind an A380, 5 NM for a smaller jet and 4 NM for a heavy; behind another heavy, 4 NM for a smaller jet. Traffic for 30R needs only 3 NM behind traffic for 30L, since it comes in above its wake, but not the other way round. That is Dubai's Approach Peak Offload. The strip under the map shows both finals as one row.
- **Departures (shift 4):** they leave from 30R while arrivals land on 30L, or from 12R beside 12L. Tower clears a take-off while the next landing beside it is at least 2 NM out, or 4 NM on the same runway. Behind an A380 a smaller jet waits 140 seconds and a heavy 100; behind a heavy, a smaller jet waits 100. They climb to 4,000 ft until you steer them.
- **Storms over the Gulf (shift 5):** as at Jakarta, on 30L and 30R.
- **Morning fog (shift 6):** arrivals land on 12L, departures leave from 12R. A landing takes more than two minutes to report the runway clear, so leave 6 NM between landings, or the next one goes around at 1 NM. Tower holds take-offs until the next landing is at least 4 NM out.
- **Sea breeze (shift 7):** at 25:00 the airport turns round, from 12L and 12R to 30L and 30R. Crews already cleared for 12L may land until 33:00. Tower keeps landings and take-offs in opposite directions apart as in Jakarta's shift 7.
- **Midnight wave (shift 8):** twenty-four arrivals and twenty departures in about fifty minutes. 30R takes all take-offs, and landings too if you send them there, each of which costs Tower two or three take-offs.
- **Burj Khalifa:** nobody goes below 4,000 ft within 3 NM of it.
- **Tower:** a take-off from 30R needs the next landing on 30L at least 2 NM out, and the next one on 30R at least 3 NM. Only flydubai, at Terminal 2, crosses 30R; when landings are on 12L (T4), nearly everyone crosses 12R. In T2 the northern runway is being resurfaced, as in 2022, and in G1 the southern one, as in 2019.
- **Ground:** Emirates uses Terminal 3, flydubai Terminal 2, everyone else Terminal 1. Departures from Terminals 1 and 3 go round the end of 12R/30L to reach 30R: west along Z or K, up L3 or L4, and back east along M. The suggested routes follow the one-way flow of Dubai's own taxi charts, which the arrows on the map show: K, Z, J and U run west whichever way the wind blows, and M runs towards the end where take-offs begin. Flydubai arrivals cross 30R at M10A, M5A or M2, where you say.

## Los Angeles

LAX has four runways in two pairs, 24R and 24L north of the terminals, 25R and 25L south of them. On each side the outer runway takes landings and the inner one take-offs, so every arrival has to cross a take-off runway to reach its gate. The rules are Jakarta's, except for these:

- **Traffic:** about as many flights as at Jakarta, up to 32 arrivals and 28 departures in shift 8. Most are 737s, A321s and regional jets, with a 757 now and then. In shifts 3 and 6 nearly half are long-haul heavies, and A380s come in shifts 3 and 5.
- **Two sides (shifts 2, 3, 5, 7 and 8):** the finals of 24R and 25L are one mile apart, and independent once both aircraft are on them. While one is still joining, 3 NM or 1,000 ft is needed, so bring traffic for 24R in 1,000 ft higher. Traffic from the north-east, the north-west and the ocean goes to 24R, the rest to 25L.
- **Wake gaps:** the FAA's. Behind an A380, 7 NM for a smaller jet and 5 for a heavy; behind another heavy, 5 for a smaller jet and 3 for a heavy.
- **Departures:** with both sides open, Southwest, JetBlue and Delta leave from 24L, and so do the A380s, which 25R cannot take. Everyone else leaves from 25R. Tower clears a take-off while the next landing beside it is at least 2 NM out, 75 seconds after the one before, or 120 behind a heavy and 180 behind an A380. The two sides do not wait for each other: 24L climbs straight ahead and 25R turns 35° left over the bay by itself. Such a pair needs no other separation for the first two minutes, unless one of them is turned towards the other.
- **Marine layer (shift 5):** LAX has fog where the others have storms. Leave 6 NM between landings on each final. Tower holds take-offs until the next landing beside them is at least 4 NM out.
- **Over the ocean (shift 6):** between midnight and 6:30 aircraft land on 06R, coming in from the sea, and take off from 25R, out towards it. Tower lets a departure go only while the next landing is at least 10 NM out.
- **Santa Ana (shift 7):** at 25:00 the airport turns round, from 24R, 24L, 25R and 25L to 06L, 06R, 07L and 07R, which are the same runways from the other end. Crews already cleared for the old ones may land until 33:00.
- **Thanksgiving Sunday (shift 8):** all four runways, 24R and 25L for landings, 24L and 25R for take-offs.
- **High ground:** 3,000 ft over Palos Verdes, 7,000 around Mt Wilson and Santiago Peak, 11,000 over the San Gabriel Mountains.
- **Tower:** from 24R each exit leads straight to a crossing of its own, V, W, Y or Z, with room for one aircraft between the runways. From 25L arrivals queue on taxiway H and cross at J, L or Q. In T2, 25L is closed and 25R takes everything; in T4 the Santa Ana blows.
- **Ground:** Southwest and JetBlue use Terminal 1, Delta 2 and 3, American 4, Alaska 6, United 7 and 8, SkyWest American's regional gates, everyone else the Tom Bradley terminal and its West Gates. Terminal 5 is being rebuilt, and has no gates. Between the southern terminals lie alleys with one lane and one way out, so look who is on the way in before you push anyone back. B and E are one-way towards the start of the take-off runway, K and L lead north, P and Y south. Heavy aircraft need E6 or E7 on 24L.

## Replay

At the end of every shift, radar, Tower or Ground, the summary lists up to five moments to watch again: everything that cost points, worst first, then, if there are fewer than three of those, the closest calls.

| Position | Moments that cost points | Close calls |
| --- | --- | --- |
| Radar | Separation lost, go-arounds, flights that left the airspace, storms entered, late flights | Two aircraft within 1 NM of their minimum without the height to be apart; two in line on one final do not count, since a tight gap there is the aim |
| Tower | Runway rules broken, runway incursions, go-arounds, late flights | Take-offs started with the next landing less than 1 NM outside the rule: 3 NM, or 2 NM for the runway beside it at Dubai and Los Angeles |
| Ground | Nose-to-nose meetings that needed a tug, late flights | Warnings of a nose-to-nose meeting that never became one |

A late flight's moment is when its clock ran out, so the replay shows where it was stuck. Watch plays the shift again from its start with your own messages, fast up to 45 seconds before the moment, then at 2× until the moment itself, where it pauses. The map keeps the aircraft in view and rings them; a pair is joined by a line with the distance between them, and on the radar the height too. A box under the map, in place of the final approach strip and side view or the runway board, says what happened, how close it was and your last message to them before it. Press a speed to see what happened next. Nothing can be sent during a replay.

## Folders

- `packages/sim`: the simulation. `shift.ts` runs a radar shift, `tower.ts` a Tower shift, and `ground-control.ts` a Ground shift. `storm.ts` places the storms. `radar-ground.ts` lets aircraft taxi in a radar shift; it follows the shift and never changes it. `crew.ts` joins radar, tower and ground into one shift for up to three desks, and `auto-radar.ts` is the radar controller for when nobody sits there; both are for the Roblox version. `ground.ts` is the taxiing itself: an aircraft gets the next piece of taxiway only if everyone could still finish their route afterwards, which is what rules out a deadlock. Realistic Ground shifts switch that off. `sim.ts` is phase 0's single scripted flight, kept for its tests. Each position keeps the moments for the replay as it goes; `session.ts` picks which to show. It never touches the screen, and the same inputs always give the same flight.
- `packages/app`: the screens, drawn on canvas. `scope.ts` is the radar, which shows taxiways, terminals and taxiing aircraft once you zoom in close, `field.ts` the airport map, `desk.ts` the Tower and Ground strips and the runway board. `places.ts` lists the airports to choose from, each with its files and shifts. `lessons.ts` holds the tutorial: the steps of each lesson, what each one waits for, and the tips; it never touches the screen, and its test plays every lesson by doing what the card says. `planes.ts` holds the shape of each aircraft type from above: small icons show it with larger engines and propellers, and its flaps, windows and fin come up as you zoom in.
- `data`: airport, aircraft and scenario files. Airports are in folders named after their ICAO codes, `wiii` for Jakarta, `omdb` for Dubai and `klax` for Los Angeles. Jakarta's shifts are in `scenarios`, with the traffic of the lessons in `lesson1.json` to `lesson3.json`, Dubai's in `scenarios/dxb` and Los Angeles' in `scenarios/lax`. What sets an airport apart (runways that depend on each other or work side by side, wake table, callsigns, taxi flow) is in its files, not in the code. `scenery.json` is what stands around the runways, and `crew.json` what a crew's shift needs: only the Roblox version uses them, so Los Angeles has neither yet.
- `tools`: `build.mjs` makes the page. `build-data.mjs` rebuilds the airport and coastline files from the OurAirports CSV files, `build-ground.mjs` the taxiways and gates from OpenStreetMap, and `build-scenery.mjs` the buildings, roads, water and trees around them. They take the airport's folder name, and say at the top how to get their input.

## Where the data comes from

Jakarta:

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
| Aircraft shapes | Top views in the planning documents of [Airbus](https://aircraft.airbus.com/en/customer-care/fleet-wide-care/airport-operations-and-aircraft-characteristics/aircraft-characteristics) and [Boeing](https://www.boeing.com/commercial/airports/plan-manuals), [ATR's fact sheet](https://www.atr-aircraft.com/wp-content/uploads/2020/07/Factsheets_-_ATR_72-600.pdf) and [Embraer's sheet on turning](https://www.pista73.com/media/2014/09/Embraer_E175.pdf) | Measured by hand and simplified. Embraer's shows the E170: the E175 is that, 1.78 m longer, with the wider wing tips of the newer ones |
| Minimum altitudes over terrain | Simplified for the game | Two circles, around Mt Pangrango and Mt Salak |
| Departure exits, climb and handoff limits, the 4 NM link between 25R and 24 (07L and 06 the other way), the 4 NM a landing on the same runway must be out | Game values, using the real beacons | Replace the exits with published departure routes from the AIP |
| Shift 7's wind change: when it comes, how long crews may still land with a tailwind, the 15 NM Tower keeps between a take-off and a landing the other way | Game values | |
| 25R approach | Game plan: ILS, as on 25L; missed approach straight ahead | Check against the AIP |
| 45 NM entry points, missed approach turns | Invented | Replace from the AIP |
| Runway 24 and 06 approaches | Game plan: no ILS on 06/24 | Flown visually; the 10 NM sighting distance is a game value |
| 07R approach | Game plan: ILS, as on 25L; missed approach turns right, away from 06 | Check against the AIP |
| Buildings, roads, rails, water, fields and trees around the airport, and where the control tower stands (Roblox version) | © OpenStreetMap contributors | Open Database Licence, also for `scenery.json`. Small houses far away share one block. The map has few heights, the rest are typical ones |
| Shape of the terminals, the tower and the hall of the lobby (Roblox version) | Measured on the same map; heights, roofs and colours by eye, from photos and satellite pictures | Simplified |
| Skylines and mountains on the horizon, suburbs beyond the map, aircraft that never move (Roblox version) | Real directions, approximate heights | The single buildings are made up |

Dubai:

| Data | Source | Notes |
| --- | --- | --- |
| Runway ends, displaced thresholds, lengths, elevations | UAE AIP, AD 2 OMDB, AIRAC 12/2026 | Cross-checked with OurAirports |
| Fixes where arrivals come in and departures leave, callsigns, missed approach turns, first climb to 4,000 ft | UAE AIP, AD 2 OMDB and ENR | Arrivals appear a little further out than the AIP's own routes begin |
| Wake gaps and seconds between take-offs | UAE AIP: ICAO's enhanced wake separation | Grouped as A380, other heavies and the rest; 90 seconds at least |
| Minimum altitudes over terrain | UAE AIP minimum altitude chart | The circle round the Burj Khalifa is as published, the one for the Hajar Mountains is simplified |
| Usual direction on each taxiway | UAE AIP taxi route charts | |
| Taxiways, aprons, terminals, stands, holding points, coastline | © OpenStreetMap contributors | Open Database Licence, as for Jakarta |
| Surroundings, terminals, tower and skylines (Roblox version) | As for Jakarta | The Burj Khalifa and the Dubai Frame stand in their real direction, as large as they look from the tower |
| Landing on 30R above the wake of 30L | Dubai's Approach Peak Offload | That it takes the wake gap down to 3 NM is a game value |
| 2 NM and 4 NM before a take-off, fog times and gaps, wind change, time allowances | Game values | |
| Flights an hour, aircraft types and airlines | Game values, checked against [the airport's slot coordinator](https://www.acl-uk.org/wp-content/uploads/2025/05/W25ScheduleCoordinationPackV1.0-1.pdf) | The real runways are limited to 40 to 66 movements an hour. In summer 2025, 49% of flights were wide-bodies and 12.5% of the A380's size |
| Which airline uses which terminal | Game values | Approximate |
| A350 | Approximate, as the other types | Not yet checked against a published set |

Los Angeles:

| Data | Source | Notes |
| --- | --- | --- |
| Runway ends, displaced thresholds, lengths, elevations | FAA NASR, 24 December 2026, and the FAA's airport diagram | Cross-checked with OurAirports, within 5 m, and with [AirNav](https://www.airnav.com/airport/KLAX) |
| Fixes where arrivals come in and departures leave | FAA NASR, 24 December 2026 | From its published arrival and departure routes. Aircraft appear on the line from the airport through the fix, 42 to 46 NM out |
| Wake gaps, minutes behind a heavy or an A380, 2 NM between a take-off and a landing beside it | FAA order JO 7110.65, 5-5-4, 3-9-6 and 5-8-4 | Grouped as A380, other heavies and the rest. The 75 seconds behind a smaller jet are a game value |
| Which runways land and take off, operations over the ocean, no A380 on 25R and 07L, usual direction on each taxiway | [Procedures of VATSIM's Los Angeles tower](https://laartcc.org/document/los-angeles-tower-lax), which follow the real ones | |
| Take-offs from both sides at once, and the turn after them | FAA order JO 7110.65, 5-8-3, and the published departure routes | The FAA allows it where the runways are at least 2,500 ft apart and the courses part by 15° or more. The real ones part by about 33° towards the west and 15° towards the east, here always by 35° |
| 10 NM before a take-off towards a landing, fog times and gaps, wind change, time allowances, heights of the entries | Game values | At 10 NM the two pass about 3 NM and 1,000 ft apart even if the player says nothing |
| Taxiways, aprons, terminals, gates, holding points, coastline | © OpenStreetMap contributors | Open Database Licence, as for Jakarta. Where the map draws a junction as a plain cross, `build-ground.mjs` adds the curves that aircraft follow. Cargo ramps, hangars and remote stands are left out |
| Surroundings, terminals, tower and skylines (Roblox version) | As for Jakarta | Most buildings have their real height on this map. The towers of Downtown and the mountains stand in their real direction, as large as they look from the tower. The LAX letters face the tower instead of the road |
| Flights an hour, aircraft types and airlines | Game values | |
| Which airline uses which terminal | Game values | Approximate |
| Minimum altitudes over terrain | Simplified for the game | Four circles |
| A321neo, E175, 757, 787-9 and 747-8 | OpenAP kinematic sets (LGPL), as for the A320 | Rounded. The E175 uses the set for the E190 and the 747-8 the one for the 747-400, as OpenAP itself does |
