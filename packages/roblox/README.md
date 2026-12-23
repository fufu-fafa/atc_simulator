# The control tower in Roblox

The same game in three dimensions: the player walks around in the control tower at Jakarta or Dubai, sits down at the radar, tower or ground desk, and plays on its screen, alone or with everyone else in the tower. The traffic is outside the windows as well: aircraft land, taxi, are pushed back by a tug, and take off as the shift has them.

Shifts, rules, scores, lessons and replays are those of the web version. The simulation is not written again: it is turned into Luau from `packages/sim`, and the same messages at the same moments give the same shift, to the point and to the foot.

## Play

    npm run roblox

This writes `dist/roblox/atc-tower.rbxlx`. Open it in Roblox Studio and press Play. The tower and the airports are built when the game starts.

| | Keys | On a phone |
| --- | --- | --- |
| Sit down, or work standing where someone already sits | E at a desk | Tap the prompt |
| Look outside, and back to the screen | Tab, or Look outside | Look outside |
| Turn and zoom outside | Drag, mouse wheel | Drag |
| Binoculars, names over the aircraft | C, L | Buttons |
| Pause, send, clear | Space, Enter, Backspace | Buttons |
| Type a command | Just type | Tap the line |
| Earlier commands | Up and Down | |

While nobody works, a recorded shift runs, so that the airport is never empty. Standing up does not stop a shift: it goes on, and the bar at the bottom shows how it is going.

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

These are the eight radar shifts of each airport, with the same arrivals. `data/scenarios/crew.json` and `data/scenarios/dxb/crew.json` say what the other two desks need besides: departures where the radar shift has none, how many aircraft are at the runway or on final when it begins, and a line about the shift for each desk.

### On your own

The lessons and the shifts for one position work as in the web version, also while others work together. The simulation runs on the player's computer. The server does not take a score on trust: it flies the shift again from the player's messages and keeps what comes out.

## Publish

Best scores and finished lessons are kept in a data store. That only works in a published game; everywhere else they last for one visit. To try it in Studio, publish first, then turn on **File → Experience Settings → Security → Enable Studio Access to API Services**.

## Change something

    npm run roblox -- --serve

hands the scripts to an open Studio, but only on this computer. Paste this into Studio's command bar to bring the place up to date:

    local H = game:GetService("HttpService") local on = H.HttpEnabled H.HttpEnabled = true loadstring(H:GetAsync("http://localhost:8765/sync"))() H.HttpEnabled = on

It replaces the folders called `ATC`, the tower and the airport, and leaves everything else in the place alone. Edit the files here, not the scripts in Studio, or the next time overwrites them.

| Folder | What | In Roblox |
| --- | --- | --- |
| `packages/sim/src`, `packages/app/src/lessons.ts` and `chips.ts` | The simulation, the lessons, and where the taxiway buttons go, turned into Luau by `tools/roblox/to-luau.mjs` | `ReplicatedStorage/ATC/Sim` |
| `data/` | Maps, shifts and aircraft, from `tools/roblox/data.mjs` | `ReplicatedStorage/ATC/Data` |
| `src/sim` | `rt.luau`: what JavaScript has and Luau does not. `maths.luau`: sine and the like, the same on every device. `fast.luau`: quicker versions of the few slow functions | `ReplicatedStorage/ATC/Sim` |
| `src/shared` | The two airports, how a shift is started, and the words of the intercom | `ReplicatedStorage/ATC` |
| `src/world` | The tower, the airports, the aircraft and the sky, all made of parts | `ReplicatedStorage/ATC/World` |
| `src/client` | The screens, walking and sitting, the traffic outside, sound. `Game.luau` is a shift of one's own, `Team.luau` the one that everyone works together | `StarterPlayerScripts/ATC` |
| `src/server` | Chairs and scores. `Team.luau` keeps the time of the shift that everyone works together, `Check.luau` looks at everything players send | `ServerScriptService/ATC` |
| `data/demo-*.json` in this folder | The recorded shifts for when nobody works | |

A few things to know:

- Working together, only messages travel. The server puts them in order and says how far the shift has got; every device then works out the same shift from them (`packages/sim/src/crew.ts`). So nothing in the simulation may depend on the device: no clock, no chance but the seeded one, and no `math.sin`, whose last digit differs from system to system.
- The automatic radar (`packages/sim/src/auto-radar.ts`) plans far ahead and takes its time, so only the server runs it, a little in every frame. Tower and Ground without a player are part of the simulation.
- North is −Z, east is +X, half a stud is a metre, and the tower always stands at 0, 0, 0. The other airport is brought to it.
- The converter handles the TypeScript that is used here and stops with the file and line at anything it does not know.
- `rt.breathe()` in a long calculation lets the frame go on. Without it, finding the way to a gate at Dubai takes up to a third of a second at once.

The aircraft are not painted like real airlines. The sounds come with Roblox, apart from the hum of the room, which is by Pro Sound Effects from Roblox's audio library. Maps © OpenStreetMap contributors, Open Database Licence.
