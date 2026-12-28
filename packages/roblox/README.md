# The control tower in Roblox

The same game in three dimensions: the player walks around in the control tower at Jakarta, Dubai or Los Angeles, sits down at the radar, tower or ground desk, and plays on its screen, alone or with everyone else in the tower. The traffic is outside the windows as well: aircraft land, taxi, are pushed back by a tug, and take off as the shift has them.

It is two places of one experience. Players arrive in the lobby, a hall of the terminal at Jakarta, and form crews there. Each crew then works in a control tower of its own and comes back afterwards. The tower also works by itself, without a lobby.

Shifts, rules, scores, lessons and replays are those of the web version. The simulation is not written again: it is turned into Luau from `packages/sim`, and the same messages at the same moments give the same shift, to the point and to the foot.

## Play

    npm run roblox

This writes `dist/roblox/atc-tower.rbxlx` and `dist/roblox/atc-lobby.rbxlx`. Open the tower in Roblox Studio and press Play. The tower and the airports are built when the game starts. The lobby can be opened in the same way, but its crews only get to a tower once both are [in one experience](#publish).

| | Keys | On a phone |
| --- | --- | --- |
| Sit down, or work standing where someone already sits | E at a desk | Tap the prompt |
| Look outside, and back to the screen | Tab, or Look outside | Look outside |
| Turn and zoom outside | Drag, mouse wheel | Drag |
| Binoculars, names over the aircraft | C, L | Buttons |
| Pause, send, clear | Space, Enter, Backspace | Buttons |
| Type a command | Just type | Tap the line |
| Earlier commands | Up and Down | |

While nobody works, a recorded shift runs, so that the airport is never empty. Standing up does not stop a shift: it goes on, by itself if nobody is left at a desk, and the bar at the bottom shows how it is going. When it is over, all three screens show how it went until the next shift begins, whether anyone sits there or not.

On a phone the screens are as wide as the phone and have larger text. The side view and the list of flights are left out there, and the radio is written over the map.

### Together

Everyone in the tower can work one shift together. Sit down at a desk and pick one under **Together**, and so do the others. It begins once everyone at a desk has picked, or 30 seconds after the first pick, and the most picks win. Someone who is alone begins at once. Others can join at any time: they sit down.

- **Radar** brings the arrivals onto final, sends each one to Tower, and climbs the departures out.
- **Tower** clears landings, take-offs and crossings.
- **Ground** pushes the departures back and gives everyone a route, to the runway or to a gate.

The same aircraft go from desk to desk, and each desk has a frequency of its own. A desk without a player runs by itself, for no points; so does one whose player has not touched anything for three minutes. Several players can share a desk.

| | |
| --- | --- |
| Points | Each aircraft is worth 100 at every desk it passes. Being late, a go-around or a broken rule costs the desk that could have prevented it. The total belongs to everyone |
| Pace | The slowest that anyone at a desk asks for, eight times at most. Only someone alone can pause |
| Mistakes | In relaxed mode they only cost points. In realistic mode three at one desk, or a collision, end the shift for everyone. Most of those who picked the shift decide the mode |
| Another shift | While one goes on, more than half of those at the desks have to pick another |
| Talking | **Intercom** has short phrases for the other desks, also about the selected aircraft. What others write in the chat appears on the screen too |

These are the eight radar shifts of each airport, with the same arrivals. `crew.json` in `data/scenarios`, `data/scenarios/dxb` and `data/scenarios/lax` says what the other two desks need besides: departures where the radar shift has none, how many aircraft are at the runway or on final when it begins, and a line about the shift for each desk.

### The lobby

The hall looks like the real Terminal 3 from the inside: an arch of silver triangles for a ceiling, thick columns with yellow numbers and lamps, a floor of polished stone, a gallery below slanted windows, and a wall of plants behind those who arrive. The number on a column is that of the next crew room. Through the window one sees the control tower.

**Quick join**, or Q, is the short way: pick a desk or leave it at any, and it takes you

1. into an open crew room here that has nobody at that desk,
2. or into a tower where a shift is going on without anyone there, the one that has begun last first,
3. or into a crew room of your own, which waits half a minute for others and then leaves by itself. It has the first shift that you have not finished with a crew yet.

A Roblox party goes together, and only where all of it fits. Someone who is new gets the first two shifts of an airport, by the relaxed rules. Nobody is taken back to a crew that has voted them out.

Friends who want to stay among themselves use the crew rooms. There are eight on both sides of the hall. Whoever walks into one belongs to its crew, and the first one there is the host. The sign over the door and the board in the hall say which shift it is, which desks are taken, who can come in, and when the crew leaves.

| | |
| --- | --- |
| A desk | Stand in its ring: radar, tower or ground. Several can share one. A desk that nobody claims runs by itself |
| The shift | The host chooses the airport, the shift and the rules, or lets the crew vote for the shift |
| Who can come in | Everyone, only friends of the host, or nobody. A crew has six players at most |
| Leaving for the tower | **Ready**, or R. Once one is ready, the others have 30 seconds. When everyone is ready, it takes three. After somebody has come in, or the host has changed something, there are at least ten |
| In the tower | Everyone sits at the desk they claimed, and the shift begins once all of them have arrived |
| Joining later | If the crew room was open, others can also join the shift from the lobby, once the whole crew has arrived and until three quarters of the traffic is done. Under **Crew** the host can lock the tower, or open it |
| Back | **Back to the lobby** in the summary or under **Crew** at the top. The others have ten seconds to come along, so that everyone arrives in the same lobby. In the middle of a shift one goes alone |
| Removing someone | **Vote to remove**, next to each name, in the room and in the tower. Everyone else has to agree within 30 seconds, so it takes a crew of three. After a vote that fails, one waits two minutes before starting another one |

If the host leaves, it is whoever has been there longest.

Someone who has not finished a lesson or a shift yet is offered the three lessons on arrival, one for each desk. **Start** takes them to a tower of their own, where the lesson begins at once, and its last card has the way back to the lobby. After **Not now**, or once they are in a crew room, the offer does not come up again on that visit.

### The airports

They look like the real ones, and the control tower stands where the real one does.

- **Jakarta:** Terminals 1 and 2 are two halves of a ring with tiled roofs. Gardens reach out from them, with a pavilion for every gate. Terminal 3 is one long wave of a roof. The Skytrain runs between them, and there are the hangars and the cargo halls, the wood and the golf course, villages and rice fields. On the horizon are the towers of the city and the volcanoes south of it.
- **Dubai:** the tower stands between Concourses B and C, so aircraft park right below it. Around it are Terminals 1, 2 and 3, Concourses A and D, the hangars with their folded roofs, and the metro with its golden stations. Beyond are the town, the creek, and the Burj Khalifa in the distance.
- **Los Angeles:** the tower stands in the horseshoe of terminals, beside the white arches of the Theme Building. The road runs round on two levels, with bridges for those on foot and the people mover above it. Tom Bradley's roofs follow each other like waves, Terminal 5 is a building site, and at the gate a ring of glass pylons glows at night. Beyond are El Segundo and Westchester, the beach and the ocean, and on the horizon Downtown and the mountains.

After dark the taxiways, streets, windows and light masts are lit. The aircraft by the hangars and cargo halls are only there to be looked at.

### Points and ranks

When a shift is finished, the points of your desk count for your career. On your own a shift counts once, with your best score. From the points comes the rank over your head: Trainee, Junior controller from 1,000, Controller from 5,000, Senior controller from 15,000, Supervisor from 40,000, and Tower chief from 100,000.

The board behind those who arrive in the lobby shows the best crew at each shift in the last seven days. What there is to beat stands on the wall of each crew room as well.

### On your own

The lessons and the shifts for one position work as in the web version, also while others work together. The simulation runs on the player's computer. The server does not take a score on trust: it flies the shift again from the player's messages and keeps what comes out.

## Publish

The two files are two places of one experience:

1. The lobby is the start place, where everyone arrives. Set its server size to 30.
2. The tower is the second place, with a server size of 6. It needs the word *tower* in its name if there are more places than these two; otherwise the lobby takes the only other one there is. No numbers of places have to be written down anywhere.
3. Towers are only reached from the lobby: under **Audience → Access Settings**, set **Access Control for Places** to **Secure within universe only**.

To put a file into the experience, open it in Studio and choose **File → Save to Roblox As**: the tower as a new place, the lobby over the start place. That is enough for a test. Players get it once you have also chosen **File → Publish**, in both places.

A file on its own cannot reach the other place, and the crew room says so. Once both are in the experience, a test in Studio [follows the players](https://create.roblox.com/docs/projects/teleport#test-teleports-in-studio) from one to the other, depending on the testing mode at the top left:

| Mode | Who plays | To the tower and back |
| --- | --- | --- |
| **Test** | You alone, on this computer | Yes |
| **New Team Test** | Everyone who can edit the experience, on Roblox's servers | Yes, and closest to the published game |
| **Server & Clients** | Several players, on this computer | No, Studio does not teleport there. The crew stays in its room and reads that the trip did not work. Good for everything else |

Best scores, finished lessons and career points are kept in data stores, which both places share. That only works in a published game; everywhere else they last for one visit. To try it in Studio, publish first, then turn on **File → Experience Settings → Security → Enable Studio Access to API Services**.

Two things to turn on in the [Creator Hub](https://create.roblox.com/dashboard/creations) once the game is published:

- **Leaderboard:** register the ordered data store `Points`, with the keys `User_{UserId}`, and make it the active one. Roblox's list of players then shows who has the most points, of all and among one's friends.
- **Data Stores Manager → RTBF Deletion:** add the template `User_{UserId}`, so that Roblox deletes what is kept for a player by itself when they ask for it.

## Change something

    npm run roblox -- --serve

hands the scripts to an open Studio, but only on this computer. Paste this into Studio's command bar and click **Run** there to bring the place up to date. Enter only begins a new line, unless **Execute command with Return** is on in Studio's settings:

    if _G.atcSync then return print("Still at it, one moment") end _G.atcSync = true print("Bringing the place up to date, this takes a few seconds") local H = game:GetService("HttpService") local on = H.HttpEnabled H.HttpEnabled = true local ok, err = pcall(function() loadstring(H:GetAsync("http://localhost:8765/sync/tower"))() end) H.HttpEnabled = on _G.atcSync = nil if not ok then warn(err) end

For the lobby, write `sync/lobby` instead. The Output window says when it starts and when it is done, and running it again in between does nothing. The sync replaces the folders called `ATC`, the tower or the terminal, and the airport, and leaves everything else in the place alone. Edit the files here, not the scripts in Studio, or the next time overwrites them.

| Folder | What | In Roblox |
| --- | --- | --- |
| `packages/sim/src`, `packages/app/src/lessons.ts` and `chips.ts` | The simulation, the lessons, and where the taxiway buttons go, turned into Luau by `tools/roblox/to-luau.mjs` | `ReplicatedStorage/ATC/Sim` |
| `data/` | Maps, shifts, aircraft, and what stands around the airports, from `tools/roblox/data.mjs` | `ReplicatedStorage/ATC/Data` |
| `src/sim` | `rt.luau`: what JavaScript has and Luau does not. `maths.luau`: sine and the like, the same on every device. `fast.luau`: quicker versions of the few slow functions. `fastchips.luau`: the same for the buttons on the map of the taxiways | `ReplicatedStorage/ATC/Sim` |
| `src/shared` | The three airports, how a shift is started, the ranks, and the words of the intercom | `ReplicatedStorage/ATC` |
| `src/world` | The tower, the terminal, the airports, the aircraft and the sky, all made of parts. `AirportModel.luau` has the runways, taxiways and stands, `Scenery.luau` what is on the map around them, `Jakarta.luau`, `Dubai.luau` and `LosAngeles.luau` what each airport is known for, and `Trains.luau` the trains | `ReplicatedStorage/ATC/World` |
| `src/client` | The screens, walking and sitting, the traffic outside, sound. `Game.luau` is a shift of one's own, `Team.luau` the one that everyone works together | `StarterPlayerScripts/ATC` |
| `src/server` | Chairs and scores. `Team.luau` keeps the time of the shift that everyone works together, `Check.luau` looks at everything players send, `Crew.luau` is for a crew that comes from the lobby, and `Offer.luau` tells the lobby which desk is free | `ServerScriptService/ATC` |
| `src/lobby` | What only the lobby has: `Rooms.luau` on the server decides who is in which crew and when it leaves, `Quick.luau` is Quick join, and `Lessons.luau` knows who is new. Of the two folders above it takes the scripts named in `tools/build-roblox.mjs` | The same two places, in the lobby |
| `data/demo-*.json` in this folder | The recorded shifts for when nobody works | |

A few things to know:

- Working together, only messages travel. The server puts them in order and says how far the shift has got; every device then works out the same shift from them (`packages/sim/src/crew.ts`). So nothing in the simulation may depend on the device: no clock, no chance but the seeded one, and no `math.sin`, whose last digit differs from system to system.
- For each crew the lobby reserves a tower server and writes down under its number who is in the crew, which shift they fly and who sits where (`Record.luau`, in a memory store). The tower reads it when it starts. What players bring along on the way decides nothing, since they could have changed it. Only in a test, where a server does not know the number that was reserved, it says which record to look at, and that one has to name the player who brought it.
- In the lobby the server never moves a player itself. It tells their device where to (`Take` in `Rooms.luau`) and waits until it sees them there. If the server did it, a slow device would go on reporting the old place for some seconds, and the player would drop out of the room.
- Towers that are open to others keep an entry in a list that all servers share (`Running.luau`, in a memory store): the shift, how many are at each desk, and who was voted out. It is gone after 45 seconds unless the tower renews it. When Quick join sends someone there, it holds the desk in that entry for a minute, so that two do not get the same one. If the crew has left in the meantime, Roblox starts the tower again, and whoever arrives has the same shift to themselves.
- Screens, signs and name tags are put straight into the `PlayerGui`, each with `ResetOnSpawn = false`. In a folder that does not help: Roblox deletes the folder when a player starts again, with everything in it.
- The best crews are in another memory store (`Best.luau`), where an entry disappears by itself after a week.
- The automatic radar (`packages/sim/src/auto-radar.ts`) plans far ahead and takes its time, so only the server runs it, a little in every frame. Tower and Ground without a player are part of the simulation.
- North is −Z, east is +X, half a stud is a metre, and the tower always stands at 0, 0, 0. The airports are brought to it, and only the one outside and the one before that are kept in memory. Where the tower is on the map, and all colours, are in `Places.luau`.
- On the maps of the screens the runways are dark, so that aircraft and their names stand out on them. Whatever is drawn over a map also gets a dark edge: `halo` in `Canvas.new` for words, `edge` in `Canvas:plane` for aircraft.
- What stands around an airport is in `data/airports/*/scenery.json`. `tools/build-scenery.mjs` makes it from OpenStreetMap and leaves out or shortens whatever the wing of an aircraft could touch on a taxiway, or what would stand on a road; `packages/sim/test/scenery.test.ts` checks both.
- An airport may be saved with the place, as the command above does it. Raise `EDITION` in `AirportModel.luau` when you change how airports are built: one that was saved before is then built anew when the game starts.
- Jakarta has about 16,700 parts, Dubai 21,500 and Los Angeles 23,900. From the tower that is up to 320,000 triangles and 275 draw calls; Roblox names about 800,000 and 600 as what most devices can show at 60 frames a second. It has not been tried on a phone yet. Woods cost the most, since a ball has far more triangles than a box.
- The converter handles the TypeScript that is used here and stops with the file and line at anything it does not know.
- `rt.breathe()` in a long calculation lets the frame go on. But the screens are not drawn while a step of the simulation is half done, so each step has to stay short as well: a landing at Dubai used to stop them for a third of a second on a computer, and longer on a phone. What the player asks for by tapping (the next taxiways, and the places for their buttons) is worked out in slices of 4 ms in `FieldDesk.luau` and `Field.luau`, and dropped when they tap on.
- `fast.luau` takes the place of `search`, `back` and `build` in `ground.ts`, and `fastchips.luau` that of `Scene` in `chips.ts`. Whoever changes one of these has to change the other too, or Roblox quietly goes on with the old one: compare both in Studio.

The aircraft are not painted like real airlines. The sounds come with Roblox, apart from the hum of the room, which is by Pro Sound Effects from Roblox's audio library. Maps © OpenStreetMap contributors, Open Database Licence.
