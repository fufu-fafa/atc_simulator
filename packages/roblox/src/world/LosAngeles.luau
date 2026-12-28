--!nocheck
-- What makes Los Angeles' airport look like itself: a horseshoe of terminals round a road on two levels; in the middle of it the white arches of the
-- Theme Building, and beside them the control tower; Tom Bradley, whose roofs come one behind the other like waves on a beach; the people mover that
-- runs through it all on its bridge; and at the gate a ring of glass pylons, which glow at night.
-- Places are in metres east and north of the airport's reference point, measured on the map.

local Kit = require(script.Parent.Kit)
local Scenery = require(script.Parent.Scenery)
local rt = require(script.Parent.Parent.Sim.rt)

local S = Kit.SCALE
local LosAngeles = {}

local rgb = Color3.fromRGB
local WHITE, PALE, STONE, STEEL, GREEN = rgb(244, 244, 240), rgb(222, 221, 214), rgb(196, 192, 182), rgb(150, 156, 160), rgb(116, 150, 148)
local SKYLIGHT = rgb(120, 146, 160)
--- The runways, the terminals and the roads between them are all turned a little from the compass: this is the way they run.
local ALONG = 83
--- As far as one sees: what is further away stands here, as small as it looks. The tool that made the map does the same with the skyline.
local HORIZON = 9700

local function glass(more)
	local look = { color = Kit.GLASS, material = Enum.Material.Glass, shine = 0.05, name = "Windows" }
	for k, v in more or {} do
		look[k] = v
	end
	return look
end
--- A place on the ground that looks the way of this heading.
local function facing(site, x: number, y: number, heading: number): CFrame
	return CFrame.new(site.at(x, y)) * CFrame.Angles(0, -math.rad(heading), 0)
end
--- A box: its middle, how wide and how long it is and the heading of its length, in metres, and from where to where it reaches up, in studs.
local function block(site, x: number, y: number, wide: number, long: number, heading: number, low: number, high: number, look)
	return Kit.box(site.group("Terminals"), Vector3.new(wide * S, high - low, long * S), facing(site, x, y, heading) + Vector3.new(0, (low + high) / 2, 0), look)
end

--- Across a roof from its left edge to its right one: how far out, and how high. A wave leans over to one side, a vault is the same on both.
local WAVE = { { -1.07, 0 }, { -0.74, 0.66 }, { -0.28, 1 }, { 0.22, 0.94 }, { 0.66, 0.56 }, { 1.07, 0.1 } }
local VAULT = { { -1.03, 0 }, { -0.84, 0.52 }, { -0.42, 0.91 }, { 0, 1 }, { 0.42, 0.91 }, { 0.84, 0.52 }, { 1.03, 0 } }
--- A row of roofs along a concourse, from one end to the other. wide: in metres. foot: where the walls of glass begin; low, high: the edge and the top of
--- the roofs, all in studs. Every other one is lower, so that the next looks out over it.
local function roofs(site, x1: number, y1: number, x2: number, y2: number, bays: number, wide: number, foot: number, low: number, high: number, shape, step: number)
	local to, a, b = site.group("Terminals"), site.flat(x1, y1), site.flat(x2, y2)
	local along = (b - a).Unit
	local side = Vector2.new(-along.Y, along.X)
	local each, half = (b - a).Magnitude / bays, wide * S / 2
	local skin = { color = WHITE, name = "Roof", shadow = true }
	for k = 0, bays - 1 do
		local p, q = a + along * each * k, a + along * each * (k + 1)
		local rise = (high - low) * (if k % 2 == 0 then 1 else step)
		local function at(r: Vector2, v, more: number): Vector3
			local g = r + side * half * v[1] * more
			return Vector3.new(g.X, low + rise * v[2], g.Y)
		end
		for i = 2, #shape do
			local v, w = shape[i - 1], shape[i]
			-- Each is a little narrower at its far end, like a shell.
			Kit.panel(to, at(p, v, 1.02), at(q, v, 0.94), at(q, w, 0.94), at(p, w, 1.02), 0.5, skin, 0.3)
		end
		for _, s in { -0.95, 0.95 } do
			Kit.strip(to, p + side * half * s, q + side * half * s, 0.4, low + 0.3, low + 0.3 - foot, glass())
		end
		for _, r in if k == 0 then { p, q } else { q } do -- a gable, in two steps that stay below the roof
			Kit.strip(to, r - side * half * 0.86, r + side * half * 0.8, 0.4, low + rise * 0.28, low + rise * 0.28 - foot, glass())
			Kit.strip(to, r - side * half * 0.55, r + side * half * 0.42, 0.4, low + rise * 0.74, rise * 0.46, glass())
		end
	end
end

--- A row of boxes along the roof of a pier: skylights, or what cools the building.
local function spine(site, x1: number, y1: number, x2: number, y2: number, n: number, wide: number, long: number, roof: number, look)
	for k = 0, n - 1 do
		local t = (k + 0.5) / n
		block(site, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, wide, long, ALONG - 90, roof, roof + (if look.name == "Windows" then 0.7 else 1.3), look)
	end
end

--- The Tom Bradley terminal: two concourses and the great hall between them, and in front of it the older building, whose roof is a chessboard.
local function tomBradley(site)
	roofs(site, -203, 4, -222, 198, 4, 92, 6.2, 9, 18.5, WAVE, 0.88)
	roofs(site, -213, -6, -178, -336, 9, 40, 6.2, 7.4, 13, WAVE, 0.8)
	roofs(site, -241, 204, -255, 344, 4, 42, 6.2, 7.4, 13, WAVE, 0.8)
	roofs(site, -223, 354, -212, 432, 2, 24, 6.2, 7, 10, WAVE, 0.86)
	rt.breathe()
	local x, y = -86, 107
	block(site, x, y, 112, 142, ALONG - 90, 6, 12.6, { color = PALE, name = "Terminal", shadow = true })
	block(site, x, y, 112.6, 142.6, ALONG - 90, 7.6, 10.8, glass())
	block(site, x, y, 106, 136, ALONG - 90, 12.6, 13, { color = rgb(112, 114, 114), name = "Roof" })
	local at = facing(site, x, y, ALONG - 90)
	for i = 0, 5 do
		for j = 0, 6 do
			if (i + j) % 2 == 0 then
				Kit.box(site.group("Terminals"), Vector3.new(8, 1.6, 8.6), at * CFrame.new((i - 2.5) * 8.6, 13.6, (j - 3) * 9.4), { color = WHITE, name = "Roof" })
			end
		end
	end
	-- The West Gates, a building of its own out on the field: vaults, and a higher one over the hall in its middle.
	roofs(site, -683, 367, -650, 34, 8, 40, 5.4, 7, 10.6, VAULT, 0.9)
	roofs(site, -639, 30, -626, -64, 1, 78, 5.4, 8.6, 14, VAULT, 1)
	roofs(site, -629, -66, -621, -131, 2, 38, 5.4, 7, 10.2, VAULT, 0.9)
end

--- The Theme Building: two arches that cross high over a round house, and between them the restaurant, like a saucer that has just landed.
local function theme(site)
	local to, middle = site.group("Terminals"), site.at(512.5, 183.5)
	local R, H = 26.4, 22
	local white = { color = WHITE, name = "Arch", shadow = true }
	Kit.post(site.group("Greens"), 88 * S, 0.26, middle, { color = site.look.lawn, material = Enum.Material.Grass, name = "Garden" })
	for k = 0, 15 do
		local turn = (k + 0.5) / 16 * 2 * math.pi
		Scenery.palm(site.group("Greens"), Vector2.new(middle.X + math.cos(turn) * 19, middle.Z + math.sin(turn) * 19), k)
	end
	local function ring(across: number, low: number, high: number, look)
		Kit.post(to, across, high - low, middle + Vector3.new(0, low, 0), look)
	end
	ring(31, 0, 2.9, { color = PALE, name = "Terminal", shadow = true })
	ring(31.3, 0.9, 2.1, glass())
	ring(26, 2.9, 3.05, { color = rgb(178, 180, 174), name = "Roof" })
	ring(5.6, 3, 10, { color = STONE, name = "Terminal" })
	ring(11, 8.6, 9.6, white)
	ring(18.4, 9.5, 10.4, white)
	ring(17.8, 10.4, 12, glass())
	ring(19, 12, 12.7, white)
	ring(8, 12.7, 13.4, { color = PALE, name = "Roof" })
	for q = 0, 3 do
		local out = CFrame.Angles(0, -math.rad(ALONG + q * 90), 0).LookVector
		local function at(t: number): Vector3 -- 0 is where the arches cross, 1 where this one stands on the ground
			return middle + out * R * t + Vector3.new(0, H * (1 - t ^ 2.2), 0)
		end
		for k = 0, 8 do
			local a, b = at(k / 9), at((k + 1) / 9)
			Kit.box(to, Vector3.new(0.9 + 5.4 * (1 - (k + 0.5) / 9) ^ 0.85, 0.85, (b - a).Magnitude + 0.5), CFrame.lookAt((a + b) / 2, b), white)
		end
	end
end

--- A stop of the people mover: a hall on legs over the track, with round skylights in its roof.
local function stop(site, x: number, y: number, long: number, wide: number, heading: number, up: number)
	local to, at, w, l = site.group("Rails"), facing(site, x, y, heading), wide * S, long * S
	Kit.box(to, Vector3.new(w, 1, l), at + Vector3.new(0, up - 1.2, 0), { color = PALE, name = "Station", shadow = true })
	Kit.box(to, Vector3.new(w + 1.2, 0.9, l + 2), at + Vector3.new(0, up + 5.2, 0), { color = WHITE, name = "Station", shadow = true })
	for _, s in { -1, 1 } do
		Kit.box(to, Vector3.new(0.4, 3.4, l - 2), at * CFrame.new(s * (w / 2 - 0.3), up + 3, 0), { color = Kit.GLASS, name = "Windows" })
		for k = -2, 2 do
			Kit.box(to, Vector3.new(1, up + 5, 1), at * CFrame.new(s * (w / 2 - 0.9), (up + 5) / 2, k * l / 4.6), { color = PALE, name = "Station" })
		end
	end
	for k = 0, 5 do
		Kit.post(to, 3.4, 0.16, (at * CFrame.new(0, up + 5.65, (k - 2.5) * l / 7.4)).Position, { color = rgb(166, 184, 192), name = "Station" })
	end
end

--- A bridge for those on foot, from the terminals over the road to the garages and the people mover.
local function footbridge(site, points, wide: number)
	local to, p = site.group("Terminals"), {}
	for _, v in points do
		table.insert(p, site.flat(v[1], v[2]))
	end
	Kit.line(to, p, wide * S, 4.3, 0.5, { color = PALE, name = "Corridor" })
	Kit.line(to, p, wide * S - 0.4, 6, 1.7, glass())
	Kit.line(to, p, wide * S, 6.4, 0.45, { color = WHITE, name = "Corridor", shadow = true })
	for i = 2, #p do
		local long = (p[i] - p[i - 1]).Magnitude
		for d = 8, long - 5, 15 do
			local q = p[i - 1]:Lerp(p[i], d / long)
			Kit.post(to, 1.2, 4, Vector3.new(q.X, 0, q.Y), { color = PALE, name = "Corridor" })
		end
	end
end

--- A tower crane: how high, and which way its arm looks.
local function crane(site, x: number, y: number, tall: number, heading: number, color: Color3)
	local to, at, look = site.group("Terminals"), facing(site, x, y, heading), { color = color, name = "Crane" }
	Kit.box(to, Vector3.new(1.1, tall, 1.1), at + Vector3.new(0, tall / 2, 0), look)
	Kit.box(to, Vector3.new(0.8, 0.8, 32), at * CFrame.new(0, tall, -9), look)
	Kit.box(to, Vector3.new(2, 1.8, 2.2), at * CFrame.new(0, tall - 0.4, 5.6), { color = STONE, name = "Crane" })
	Kit.box(to, Vector3.new(1.3, 1.6, 1.4), at * CFrame.new(1, tall - 1.3, -0.4), { color = rgb(226, 230, 232), name = "Crane" })
	local top = (at * CFrame.new(0, tall + 4.6, 0)).Position
	Kit.box(to, Vector3.new(0.5, 4.6, 0.5), at * CFrame.new(0, tall + 2.3, 0), look)
	for _, z in { -20, 6 } do
		Kit.rod(to, 0.14, top, (at * CFrame.new(0, tall + 0.4, z)).Position, { color = STEEL, name = "Crane" })
	end
end
--- Terminal 5 has been torn down and is being built again: bare ground, the first floors, and cranes over them.
local function rebuilding(site)
	local to = site.group("Terminals")
	local ground = { 274, -27, 188, -38, 186, 0, 255, 9, 301, 12, 422, 29, 427, -16, 353, -25, 347, -84, 361, -159, 366, -200, 374, -267, 320, -273, 313, -198, 305, -139, 300, -71 }
	Kit.solid(site.group("Aprons"), Kit.triangles(Scenery.points(site, ground)), 0, 0.22, { color = rgb(184, 160, 124), material = Enum.Material.Ground, name = "Site" })
	local floor = { color = rgb(178, 176, 168), material = Enum.Material.Concrete, name = "Terminal", shadow = true }
	for k, v in { { 262, 128, 2.6 }, { 238, 78, 5.4 }, { 384, 66, 2.6 } } do
		block(site, v[1], if k == 3 then 5 else -12, 30, v[2], ALONG, v[3], v[3] + 0.5, floor)
	end
	for k = 0, 10 do
		for _, s in { -12, 0, 12 } do
			local x = 200 + k * 21
			if k < 6 or k > 7 then
				block(site, x, -20 + (x - 200) * 0.123 + s, 1.6, 1.6, ALONG, 0, if k < 3 then 7.4 else 4.6, floor)
			end
		end
	end
	for k, v in { { 330, -210, 12, 5, rgb(204, 208, 210) }, { 348, -196, 12, 5, rgb(204, 208, 210) }, { 322, -104, 6, 3, rgb(222, 160, 48) }, { 338, -140, 5, 3, rgb(222, 160, 48) }, { 334, -236, 14, 6, rgb(176, 92, 60) } } do
		block(site, v[1], v[2], v[4], v[3], ALONG + k * 23, 0.2, 1.6, { color = v[5], name = "Terminal" })
	end
	crane(site, 236, -46, 32, 60, rgb(232, 178, 44))
	crane(site, 392, -34, 36, 205, rgb(232, 178, 44))
	crane(site, 322, -170, 29, 320, rgb(214, 84, 52))
end

--- The gate of the airport: fifteen pylons of glass in a ring, five more along the road to the city, and three letters as high as a house.
local function gateway(site)
	local to = site.group("Terminals")
	local NIGHT = { rgb(64, 196, 255), rgb(120, 110, 255), rgb(214, 84, 232), rgb(255, 92, 150), rgb(64, 224, 200) }
	local function pylon(x: number, y: number, tall: number, n: number)
		local p = Kit.post(to, 1.7, tall, site.at(x, y), { color = rgb(196, 218, 222), name = "Glow", shadow = true })
		p:SetAttribute("Day", p.Color)
		p:SetAttribute("Night", NIGHT[n % #NIGHT + 1])
		Kit.post(to, 2.2, 0.5, site.at(x, y, tall), { color = PALE, name = "Terminal" })
	end
	for k = 0, 14 do
		local turn = math.rad(15 + k * 24)
		pylon(1091.4 + 83.8 * math.cos(turn), 221.7 + 83.8 * math.sin(turn), 19, k)
	end
	for k = 1, 5 do
		pylon(1250 + k * 118, 346, 15.5 - k * 1.7, k)
	end
	-- The letters look at the tower, although the real ones look at those who arrive by car.
	local at = facing(site, 1150, 232, ALONG) + Vector3.new(0, 0.2, 0)
	local letter = { color = WHITE, name = "Terminal", shadow = true }
	local function stroke(x1: number, y1: number, x2: number, y2: number)
		local a, b = at * CFrame.new(x1, y1, 0), at * CFrame.new(x2, y2, 0)
		local d = b.Position - a.Position
		Kit.box(to, Vector3.new(1.7, d.Magnitude + 1.2, 1.7), CFrame.fromMatrix((a.Position + b.Position) / 2, d.Unit:Cross(at.LookVector), d.Unit), letter)
	end
	for _, v in { { -10.6, 0.6, -10.6, 9.4 }, { -10, 0.6, -6.2, 0.6 }, { -3.6, 0.6, 0, 9.4 }, { 0, 9.4, 3.6, 0.6 }, { -1.8, 3.6, 1.8, 3.6 }, { 6, 0.6, 11.4, 9.4 }, { 6, 9.4, 11.4, 0.6 } } do
		stroke(v[1], v[2], v[3], v[4])
	end
end

--- Something far away, where it is seen from the tower. Gives the place on the ground and how much smaller it has to be.
local function horizon(site, x: number, y: number): (Vector3, number)
	local t = site.place.tower
	local far = math.sqrt((x - t.x) ^ 2 + (y - t.y) ^ 2)
	local k = math.min(1, HORIZON / far)
	return site.at(t.x + (x - t.x) * k, t.y + (y - t.y) * k), k
end
--- What everyone knows on the horizon: the two highest towers of Downtown, the stadiums of Inglewood under the approach, and ships off the coast.
local function distance(site)
	local to = site.group("Town")
	local foot, k = horizon(site, 13676, 11957)
	Kit.box(to, Vector3.new(44, 300, 44) * k * S, CFrame.new(foot + Vector3.new(0, 150 * k * S, 0)), { color = rgb(128, 150, 164), name = "Windows" })
	Kit.post(to, 5 * k * S, 335 * k * S, foot, { color = STEEL, name = "House" })
	foot, k = horizon(site, 14164, 12057)
	for i, v in { { 58, 235 }, { 50, 280 }, { 38, 310 } } do
		Kit.post(to, v[1] * k * S, v[2] * k * S, foot, { color = rgb(214, 208, 196), name = if i == 2 then "Windows" else "House" })
	end
	local function dome(x: number, y: number, long: number, tall: number, wide: number, heading: number, color: Color3)
		local p = Kit.box(to, Vector3.new(wide * S, tall * 2 * S, long * S), facing(site, x, y, heading), { color = color, name = "House" })
		local m = Instance.new("SpecialMesh")
		m.MeshType = Enum.MeshType.Sphere
		m.Parent = p
	end
	dome(6347, 1223, 310, 48, 250, 20, rgb(226, 230, 232)) -- SoFi Stadium
	dome(6117, 233, 170, 42, 150, 0, rgb(176, 184, 192)) -- Intuit Dome
	Kit.post(to, 62, 12, site.at(6099, 1756), { color = rgb(168, 60, 52), name = "House" }) -- the Forum
	for _, v in { { -5150, -2650, 230, 35, rgb(96, 44, 40) }, { -5900, -1500, 180, 10, rgb(40, 56, 78) }, { -7400, 1500, 290, 80, rgb(52, 60, 66) } } do
		local at, long = facing(site, v[1], v[2], v[4]), v[3] * S
		Kit.box(to, Vector3.new(17, 6, long), at + Vector3.new(0, 2.6, 0), { color = v[5], name = "House" })
		Kit.box(to, Vector3.new(13, 9, 10), at * CFrame.new(0, 9, long / 2 - 12), { color = rgb(232, 232, 226), name = "House" })
		Kit.post(to, 3.4, 5, (at * CFrame.new(0, 13, long / 2 - 9)).Position, { color = v[5], name = "House" })
	end
end

function LosAngeles.build(site)
	local terminals = site.place.ground.terminals
	-- What the map leaves out: the concrete between the piers in the south, and the pavement between the roads in the middle.
	Kit.solid(site.group("Aprons"), Kit.triangles(Scenery.points(site, { -130, 20, -18, 33, 6, 2, 188, -44, 440, -10, 905, 40, 1034, 62, 1042, -226, 484, -300, -28, -366, -140, -380 })), 0, 0.15, { color = site.look.apron, material = Enum.Material.Concrete, name = "Apron" })
	Kit.solid(site.group("Aprons"), Kit.triangles(Scenery.points(site, { -8, 40, -30, 215, 60, 268, 540, 330, 760, 352, 770, 700, 1080, 700, 1090, 320, 1010, 20, 880, 84, 250, 8, 40, 4 })), -0.6, 0.62, { color = rgb(176, 172, 160), material = Enum.Material.Concrete, name = "Pavement" })
	-- How high each building of the terminals is, in the order of the map.
	local TALL = { [1] = 4.4, [2] = 6.8, [10] = 6.2, [11] = 5.4, [12] = 6.4, [13] = 7.4, [14] = 8.4, [15] = 8.4, [16] = 8.8, [17] = 6.8, [18] = 8.2, [19] = 8.2, [20] = 5.8, [21] = 8.8, [22] = 8.4, [23] = 7.8, [24] = 4 }
	for n, v in terminals do
		site.extrude(v, TALL[n] or 4.6, if n == 13 or n == 24 then PALE else WHITE, 1.4)
	end
	tomBradley(site)
	rt.breathe()
	local light, cooling = { color = SKYLIGHT, name = "Windows" }, { color = rgb(186, 188, 184), name = "Terminal" }
	spine(site, 623, 556, 648, 392, 6, 9, 15, 8.4, light) -- Terminal 1
	spine(site, 361, 488, 383, 338, 7, 9, 13, 8.2, light) -- Terminal 2
	block(site, 63, 449, 44, 98, ALONG, 8.8, 11, { color = WHITE, name = "Terminal", shadow = true }) -- Terminal 3
	spine(site, 74, 420, 90, 322, 3, 16, 16, 8.8, cooling)
	spine(site, 96, -46, 112, -150, 4, 9, 14, 8.4, cooling) -- Terminal 4
	spine(site, 556, 14, 564, -172, 6, 8, 16, 8.4, light) -- Terminal 6
	spine(site, 752, 18, 782, -166, 6, 8, 16, 8.8, light) -- Terminal 7
	spine(site, 971, 52, 995, -150, 6, 6, 14, 8.2, cooling) -- Terminal 8
	for _, v in { { 566, -214, 25, 8.4 }, { 787, -188, 25, 8.8 }, { 122, -266, 17, 7.4 } } do -- the round ends of the southern piers
		Kit.post(site.group("Terminals"), v[3], 1.5, site.at(v[1], v[2], v[4]), { color = WHITE, name = "Roof", shadow = true })
		Kit.post(site.group("Terminals"), v[3] * 0.5, 1, site.at(v[1], v[2], v[4] + 1.5), { color = SKYLIGHT, name = "Windows" })
	end
	theme(site)
	rebuilding(site)
	gateway(site)
	rt.breathe()
	for _, v in { { { { 277, 300 }, { 295, 256 }, { 298, 218 } }, 8 }, { { { 195, 2 }, { 169, 38 }, { 165, 56 }, { 149, 174 }, { 144, 239 }, { 122, 280 } }, 9 }, { { { 467, 36 }, { 482, 73 }, { 475, 131 }, { 447, 163 }, { 442, 198 }, { 460, 222 }, { 452, 278 }, { 458, 319 } }, 8 }, { { { -19, 117 }, { 14, 121 } }, 7 }, { { { 694, 300 }, { 688, 352 } }, 6 } } do
		footbridge(site, v[1], v[2])
	end
	local track = Scenery.viaduct(site, "skylink", 6, rgb(208, 206, 198))
	for _, v in { { 77.5, 146.5, 137, 31, ALONG }, { 372.5, 207.7, 115, 25, ALONG }, { 708, 205, 115, 25, ALONG }, { 1738, 774.5, 115, 25, 90 }, { 2795, 795, 114, 24, 90 }, { 3094, 800, 60, 24, 90 } } do
		stop(site, v[1], v[2], v[3], v[4], v[5], track.up)
	end
	Scenery.viaduct(site, "north", 5, STONE)
	Scenery.viaduct(site, "south", 5, STONE)
	-- The station where the metro meets the people mover.
	Kit.box(site.group("Rails"), Vector3.new(34, 1, 70), facing(site, 2722, 822, 0) + Vector3.new(0, 9, 0), { color = WHITE, name = "Station", shadow = true })
	distance(site)
end

--- The nearest place on a building for a bridge to this stand: the outlines on the map are good enough here.
function LosAngeles.door(): Vector2?
	return nil
end

--- The control tower below its room: a slim shaft of glass between four white blades that bend outwards under the room like the leaves of a palm.
--- At its foot is a white house, and one with a round roof beside it.
function LosAngeles.shaft(site, floor: number, high: number)
	local to = site.group("Tower")
	local skin = { color = rgb(238, 238, 232), name = "Shaft", shadow = true }
	--- How far from the middle the blades are at this height.
	local function wide(up: number, most: number): number
		local k = up / floor
		return if k < 0.6 then 4.9 else 4.9 + (most - 4.9) * ((k - 0.6) / 0.4) ^ 2.1
	end
	local turn = CFrame.Angles(0, -math.rad(ALONG), 0)
	Kit.box(to, Vector3.new(6.6, floor - 3, 6.6), turn + Vector3.new(0, (floor - 3) / 2, 0), { color = GREEN, name = "Windows" })
	for k = 0, 8 do -- its floors
		Kit.box(to, Vector3.new(7.6, 0.7, 7.6), turn + Vector3.new(0, 5 + k * 8.6, 0), skin)
	end
	for r = 0, 7 do
		local big = r % 2 == 0
		local out = (turn * CFrame.Angles(0, (r + 1) / 8 * 2 * math.pi, 0)).LookVector
		local first, most = if big then 0 else 6, if big then 27.5 else 23
		for k = first, 11 do
			local low, top = k / 12 * (floor - 1.6), (k + 1) / 12 * (floor - 1.6)
			local a, b = out * wide(low, most) + Vector3.new(0, low, 0), out * wide(top, most) + Vector3.new(0, top, 0)
			Kit.box(to, Vector3.new(if big then 1.5 else 0.9, (b - a).Magnitude + 0.3, if big then 2.2 else 1.3), CFrame.fromMatrix((a + b) / 2, (b - a).Unit:Cross(out).Unit, (b - a).Unit), skin)
		end
		if big then -- above the room each goes on for a little
			for k = 0, 2 do
				local a, b = out * (27.4 + k * 1.1 + k * k * 0.5) + Vector3.new(0, floor + high + 0.6 + k * 2.6, 0), out * (28.5 + k * 1.1 + (k + 1) ^ 2 * 0.5) + Vector3.new(0, floor + high + 3.2 + k * 2.6, 0)
				Kit.box(to, Vector3.new(5.2 - k * 1.5, (b - a).Magnitude + 0.3, 0.5), CFrame.fromMatrix((a + b) / 2, (b - a).Unit:Cross(out).Unit, (b - a).Unit), { color = skin.color, name = "Crown" })
			end
		end
	end
	Kit.post(to, 26, 1.2, Vector3.new(0, floor - 5.4, 0), skin)
	Kit.post(to, 40, 1.2, Vector3.new(0, floor - 3.6, 0), skin)
	Kit.post(to, 50, 1.4, Vector3.new(0, floor - 2, 0), skin)
	Kit.box(to, Vector3.new(9.6, 4.6, 12), turn * CFrame.new(1.4, 2.3, 4), { color = WHITE, name = "Building", shadow = true })
	Kit.box(to, Vector3.new(9.8, 1.3, 12.2), turn * CFrame.new(1.4, 2.6, 4), { color = Kit.GLASS, name = "Windows" })
	local hall = turn * CFrame.new(0, 0, -8.4)
	Kit.box(to, Vector3.new(15, 4, 8), hall * CFrame.new(0, 2, 0), { color = WHITE, name = "Building", shadow = true })
	local vault = Kit.box(to, Vector3.new(15.4, 4.4, 8.6), hall * CFrame.new(0, 4, 0), { color = rgb(168, 176, 182), name = "Roof", shadow = true })
	local round = Instance.new("SpecialMesh")
	round.MeshType = Enum.MeshType.Cylinder
	round.Parent = vault
end

--- Is this place taken by something above, so that nothing from the map is put there?
function LosAngeles.taken(site, p: Vector3, across: number): boolean
	local c = site.at(512.5, 183.5)
	return Vector2.new(p.X, p.Z).Magnitude < 13 + across or Vector2.new(p.X - c.X, p.Z - c.Z).Magnitude < 20 + across
end

--- Trains: see Jakarta.luau.
LosAngeles.TRAINS = {
	{ line = "skylink", cars = 4, long = 6, wide = 1.7, tall = 1.9, paint = rgb(238, 240, 242), stripe = rgb(38, 104, 178), fast = 9, side = 1.5 },
	{ line = "skylink", cars = 4, long = 6, wide = 1.7, tall = 1.9, paint = rgb(238, 240, 242), stripe = rgb(38, 104, 178), fast = 9, side = -1.5, lag = 0.5 },
	{ line = "north", cars = 3, long = 12.4, wide = 1.7, tall = 1.9, paint = rgb(216, 220, 222), stripe = rgb(232, 172, 48), fast = 14, side = 0 },
	{ line = "south", cars = 3, long = 12.4, wide = 1.7, tall = 1.9, paint = rgb(216, 220, 222), stripe = rgb(232, 172, 48), fast = 14, side = 0, lag = 0.4 },
}

return LosAngeles
