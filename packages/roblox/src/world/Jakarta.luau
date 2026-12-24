--!nocheck
-- What makes Jakarta's airport look like itself. Terminals 1 and 2 are two halves of a ring, facing each other, with tiled roofs like those of the
-- villages on Java; from each half three gardens reach out to the aircraft, with a pavilion for every gate. Terminal 3 is one long wave of a roof.
-- The Skytrain links them all, and the tower stands in the middle, on a round building.
-- Places are in metres east and north of the airport's reference point, measured on the map.

local Kit = require(script.Parent.Kit)
local Scenery = require(script.Parent.Scenery)
local rt = require(script.Parent.Parent.Sim.rt)

local S = Kit.SCALE
local Jakarta = {}

local rgb = Color3.fromRGB
local GLASS, WHITE, CREAM, PLINTH = Kit.GLASS, rgb(240, 235, 220), rgb(222, 210, 188), rgb(178, 168, 148)
local TILES = { color = rgb(234, 128, 84), material = Enum.Material.ClayRoofTiles, name = "Roof", shadow = true }
local PALE = { color = rgb(210, 206, 194), name = "Roof", shadow = true } -- part of Terminal 1 has been given a new roof
local CONCRETE = rgb(196, 180, 154)

--- The two rings: their middle, from where to where they go round it (degrees, from east against the clock), and how far out each part is.
--- axes: which way the three gardens reach, and front: how far out the gate at the end of each is.
local RINGS = {
	{ x = -858.4, y = -62.5, from = 20, to = 188, pieces = 28, wall = { 262, 303 }, roof = { 258, 309 }, deep = { 197, 262 }, rows = { { 235, 257 }, { 207, 230 } }, canopy = { 184, 197 }, road = { 171, 186 }, front = 500, axes = { D = 166.7, E = 111.7, F = 56.7 } },
	{ x = -676.7, y = -517.4, from = -155, to = 19, pieces = 30, wall = { 350, 376 }, roof = { 347, 382 }, deep = { 334, 351 }, rows = { { 332, 349 } }, canopy = { 311, 329 }, road = { 296, 311 }, front = 533, axes = { A = -8.2, B = -68.4, C = -128.5 }, pale = -107 },
}
--- The seven gates of a garden, from the first to the last: how far behind the front one, how far to the left, and how far to the left it looks.
local GATES = { { 133, 99, 52 }, { 76, 86, 35 }, { 34, 61, 14 }, { 0, 0, 0 }, { 34, -61, -14 }, { 76, -86, -35 }, { 133, -99, -52 } }

local function glass(more)
	local look = { color = GLASS, material = Enum.Material.Glass, shine = 0.05, name = "Windows" }
	for k, v in more or {} do
		look[k] = v
	end
	return look
end

--- Goes round a ring in straight pieces. f gets a function that says where a piece is at some distance from the middle, on the ground and looking
--- outwards, and how wide it is there.
local function around(site, ring, f)
	local step = (ring.to - ring.from) / ring.pieces
	for k = 0, ring.pieces - 1 do
		local angle = ring.from + (k + 0.5) * step
		local x, y = math.cos(math.rad(angle)), math.sin(math.rad(angle))
		f(function(far: number): (CFrame, number)
			local p = site.at(ring.x + x * far, ring.y + y * far)
			return CFrame.lookAt(p, p + Vector3.new(x, 0, -y)), 2 * far * S * math.tan(math.rad(step) / 2)
		end, angle)
	end
end
--- A box over this part of a piece, from one distance to another and from one height to another.
local function band(to, piece, r, low: number, high: number, look)
	local at = piece((r[1] + r[2]) / 2)
	local _, wide = piece(r[2])
	Kit.box(to, Vector3.new(wide + 0.05, high - low, (r[2] - r[1]) * S), at + Vector3.new(0, (low + high) / 2, 0), look)
end
--- A roof over a piece whose ridge goes round the ring.
local function ridge(to, piece, r, low: number, high: number, look)
	local mid = (r[1] + r[2]) / 2
	for i, side in { { r[1], mid }, { mid, r[2] } } do
		local at = piece((side[1] + side[2]) / 2)
		local _, wide = piece(side[2])
		Kit.wedge(to, Vector3.new(wide + 0.1, high, (side[2] - side[1]) * S), (at + Vector3.new(0, low + high / 2, 0)) * CFrame.Angles(0, if i == 1 then math.pi else 0, 0), look)
	end
end

--- A gate's pavilion: a glass room under a roof in two steps, the way the great houses of Java are built.
local function pavilion(to, at: CFrame)
	Kit.box(to, Vector3.new(12.6, 2.3, 12.6), at + Vector3.new(0, 1.15, 0), { color = PLINTH, name = "Pavilion" })
	Kit.box(to, Vector3.new(13.2, 2.3, 13.2), at + Vector3.new(0, 3.4, 0), glass())
	Kit.hip(to, 17.6, 2.7, 17.6, at + Vector3.new(0, 4.5, 0), TILES)
	Kit.hip(to, 8.4, 3.6, 8.4, at + Vector3.new(0, 5.9, 0), TILES)
end
local function corridor(to, a: Vector2, b: Vector2, wide: number)
	Kit.strip(to, a, b, wide, 4.4, 4.4, { color = CREAM, name = "Corridor" })
	Kit.strip(to, a, b, wide + 0.12, 3.9, 1.7, glass())
	Kit.strip(to, a, b, wide + 1.2, 4.9, 0.5, { color = rgb(188, 98, 66), name = "Roof", shadow = true }, 0.6)
end

--- Where a gate is, and which way it looks, in metres and degrees on the map. nil if it is not in one of the gardens.
local function gate(id: string): (number?, number?, number?)
	local letter, n = string.match(id, "^(%a)(%d)$")
	for _, ring in RINGS do
		local axis = letter and ring.axes[letter]
		if axis then
			local g, a = GATES[tonumber(n)], math.rad(axis)
			local out, left = ring.front - g[1], g[2]
			return ring.x + out * math.cos(a) - left * math.sin(a), ring.y + out * math.sin(a) + left * math.cos(a), axis + g[3]
		end
	end
	return nil
end

--- A garden with its gates: a broad roof leads out from the ring, and corridors go round to the pavilions.
local function garden(site, ring, letter: string, axis: number)
	local to, a = site.group("Terminals"), math.rad(axis)
	local function spot(out: number, left: number): Vector2
		return site.flat(ring.x + out * math.cos(a) - left * math.sin(a), ring.y + out * math.sin(a) + left * math.cos(a))
	end
	local rooms = {}
	for n = 1, 7 do
		local x, y, turn = gate(letter .. n)
		local out = Vector3.new(math.cos(math.rad(turn)), 0, -math.sin(math.rad(turn)))
		local p = site.at(x, y) - out * 7.6
		rooms[n] = Vector2.new(p.X, p.Z)
		pavilion(to, CFrame.lookAt(p, p + out))
	end
	local edge = ring.roof[2] - 6
	-- The lawn, with trees between the corridors.
	local lawn = { spot(edge, 34) }
	table.move(rooms, 1, 7, 2, lawn)
	table.insert(lawn, spot(edge, -34))
	Kit.solid(site.group("Greens"), Kit.triangles(lawn), 0, 0.3, { color = site.look.lawn, material = Enum.Material.Grass, name = "Garden" })
	for n = 1, 6 do
		corridor(to, rooms[n], rooms[n + 1], 4)
		local p = rooms[n]:Lerp(rooms[n + 1], 0.5):Lerp(spot(ring.front - 95, 0), 0.42)
		Scenery.tree(site.group("Greens"), p, 5.4, n + axis, site.look.leaves)
		Scenery.tree(site.group("Greens"), p + Vector2.new(4.6, 2.4), 4.2, n + axis + 9, site.look.leaves)
		Scenery.palm(site.group("Greens"), p + Vector2.new(-3.4, 4), n + axis)
	end
	local tip = spot(ring.front - 74, 0)
	for n, back in { 150, 112, 76, 40, 76, 112, 150 } do
		if n ~= 4 then
			corridor(to, spot(ring.front - back, 0), rooms[n], 3.4)
		end
	end
	corridor(to, tip, rooms[4], 5)
	local root = spot(edge - 20, 0)
	local mid, long = (root + tip) / 2, (tip - root).Magnitude
	local at = CFrame.lookAt(Vector3.new(mid.X, 0, mid.Y), Vector3.new(tip.X, 0, tip.Y))
	Kit.box(to, Vector3.new(11.6, 2.3, long), at + Vector3.new(0, 1.15, 0), { color = PLINTH, name = "Terminal", shadow = true })
	Kit.box(to, Vector3.new(12, 2.7, long), at + Vector3.new(0, 3.6, 0), glass({ shadow = true }))
	Kit.hip(to, 16, 3.9, long + 4, at + Vector3.new(0, 4.9, 0), TILES, long - 8)
end

local function ringTerminal(site, ring)
	local to = site.group("Terminals")
	around(site, ring, function(piece, angle)
		local roof = if ring.pale and angle < ring.pale then PALE else TILES
		band(to, piece, ring.wall, 0, 1.4, { color = PLINTH, name = "Terminal", shadow = true })
		band(to, piece, ring.wall, 1.4, 4.6, glass({ shadow = true }))
		band(to, piece, { ring.wall[1], ring.wall[2] + 2 }, 4.6, 5.2, { color = CREAM, name = "Terminal" })
		ridge(to, piece, ring.roof, 5.2, 3.6, roof)
		-- Towards the road the halls have many small roofs side by side.
		band(to, piece, ring.deep, 0, 4.8, { color = CREAM, name = "Terminal" })
		band(to, piece, { ring.deep[1] - 0.6, ring.deep[1] + 1 }, 1, 4.2, glass())
		for _, r in ring.rows do
			local at, wide = piece((r[1] + r[2]) / 2)
			local n = math.max(1, math.round(wide / 7))
			for i = 1, n do
				Kit.gable(to, wide / n * 0.96, 2, (r[2] - r[1]) * S, at * CFrame.new((i - 0.5 - n / 2) * wide / n, 4.8, 0), roof)
			end
		end
		band(to, piece, ring.canopy, 3.5, 3.8, { color = WHITE, name = "Canopy", shadow = true })
		band(to, piece, ring.road, 1.7, 2.1, { color = site.look.road, name = "Road" })
	end)
	for letter, axis in ring.axes do
		rt.breathe()
		garden(site, ring, letter, axis)
	end
end

--- Where an outline is cut by lines across an axis: for each of n + 1 places from a to b how far it reaches to the right and to the left.
local function cuts(outline: { Vector2 }, a: Vector2, b: Vector2, n: number)
	local along, list = (b - a).Unit, {}
	local side = Vector2.new(-along.Y, along.X) -- to the right, looking from a to b, since south is down
	for k = 0, n do
		local p = a:Lerp(b, math.clamp(k / n, 0.002, 0.998))
		local low, high = math.huge, -math.huge
		for i, q in outline do
			local r = outline[i % #outline + 1]
			local d, e = (q - p):Dot(along), (r - p):Dot(along)
			if d * e <= 0 and d ~= e then
				local off = (q:Lerp(r, d / (d - e)) - p):Dot(side)
				low, high = math.min(low, off), math.max(high, off)
			end
		end
		list[k + 1] = { p = a:Lerp(b, k / n), low = low, high = high, t = k / n }
	end
	return list, side
end
Jakarta.cuts = cuts

--- Terminal 3: a roof that rises in a long wave from both ends, and on the side of the road the hall, under three more waves.
local function wave(site, outline)
	local to = site.group("Terminals")
	local list, side = cuts(outline, site.flat(-195, 375), site.flat(1174, 919), 30)
	local roof, seam = { color = rgb(238, 230, 208), name = "Roof", shadow = true }, { color = rgb(210, 202, 182), name = "Roof" }
	local function at(c, off: number, up: number): Vector3
		local p = c.p + side * off
		return Vector3.new(p.X, up, p.Y)
	end
	for k = 1, #list - 1 do
		local c, d = list[k], list[k + 1]
		-- The hall is where the building is much deeper than its long arms.
		local hall = math.min(c.high - c.low, d.high - d.low) > 42
		local function shape(e)
			local lift, wide = math.sin(math.pi * e.t), math.min(e.high - e.low, 27)
			local eaves, top = 6 + 3.6 * lift, 9 + 8.4 * lift
			return { { e.low - 1.6, eaves }, { e.low + wide * 0.3, top }, { e.low + wide * 0.72, top - 0.4 }, { e.low + wide + (if hall then 0 else 1.2), eaves + 1.2 } }
		end
		local p, q = shape(c), shape(d)
		for i = 1, 3 do
			Kit.panel(to, at(c, p[i][1], p[i][2]), at(d, q[i][1], q[i][2]), at(d, q[i + 1][1], q[i + 1][2]), at(c, p[i + 1][1], p[i + 1][2]), 0.5, roof, 0.3)
		end
		local function wall(off: number, off2: number, high: number)
			local a, b = c.p + side * off, d.p + side * off2
			Kit.strip(to, a, b, 0.8, 2, 2, { color = PLINTH, name = "Terminal" }, 0.3)
			Kit.strip(to, a, b, 0.5, high, high - 2, glass(), 0.2)
		end
		wall(c.low, d.low, math.min(p[1][2], q[1][2]))
		for _, e in { { c, list[k - 1] }, { d, list[k + 2] } } do -- where the hall begins and ends it has a wall across
			if hall and e[2] and e[2].high - e[2].low <= 42 then
				Kit.strip(to, e[1].p + side * (e[1].low + 26), e[1].p + side * e[1].high, 0.6, 9.6, 9.6, glass())
			end
		end
		if hall then
			local from, deep = 27, math.min(c.high - c.low, d.high - d.low) - 27
			for i = 0, 2 do
				local near, far = c.low + from + deep * i / 3, c.low + from + deep * (i + 1) / 3 + 1.4
				local high = 11.4 - i * 1.7
				local near2, far2 = near - c.low + d.low, far - c.low + d.low
				Kit.panel(to, at(c, near, high), at(d, near2, high), at(d, far2, high + 1.5), at(c, far, high + 1.5), 0.5, if i == 1 then seam else roof, 0.3)
				Kit.strip(to, c.p + side * (far - 1.4), d.p + side * (far2 - 1.4), 0.4, high + 1.2, if i == 2 then high - 1 else 3.2, glass(), 0.2)
			end
			Kit.strip(to, c.p + side * (c.low + from + deep), d.p + side * (d.low + from + deep), 0.8, 2.2, 2.2, { color = PLINTH, name = "Terminal" }, 0.3)
			-- The roof over the kerb, on slanted posts.
			Kit.panel(to, at(c, c.low + from + deep, 6.4), at(d, d.low + from + deep, 6.4), at(d, d.low + from + deep + 9, 7.6), at(c, c.low + from + deep + 9, 7.6), 0.3, roof, 0.2)
		else
			wall(c.high, d.high, math.min(p[4][2], q[4][2]))
		end
	end
	for _, c in { list[1], list[#list] } do -- its ends are glass as well
		Kit.strip(to, c.p + side * c.low, c.p + side * math.min(c.high, c.low + 27), 0.6, 6, 6, glass())
	end
end

--- The two piers of Terminal 3: white vaults with dark slits, and a face of glass at each end.
local function pier(site, x1: number, y1: number, x2: number, y2: number)
	local to = site.group("Terminals")
	local a, b, wide = site.flat(x1, y1), site.flat(x2, y2), 23.5
	local side = Vector2.new(-(b - a).Unit.Y, (b - a).Unit.X)
	local function at(p: Vector2, turn: number): Vector3
		local q = p - side * math.cos(turn) * wide / 2
		return Vector3.new(q.X, 2.6 + 5.6 * math.sin(turn) ^ 0.8, q.Y)
	end
	for i = 0, 6 do
		local t, u = i / 7 * math.pi, (i + 1) / 7 * math.pi
		Kit.panel(to, at(a, t), at(b, t), at(b, u), at(a, u), 0.5, { color = WHITE, name = "Roof", shadow = true }, 0.25)
	end
	for _, s in { -1, 1 } do
		Kit.strip(to, a + side * s * wide / 2, b + side * s * wide / 2, 0.7, 2.8, 2.8, glass())
	end
	local mid = CFrame.lookAt(Vector3.new(a.X, 0, a.Y), Vector3.new(b.X, 0, b.Y))
	local long = (b - a).Magnitude
	for k = 1, 15 do
		Kit.box(to, Vector3.new(wide * 0.36, 0.3, 1.5), mid * CFrame.new(wide * 0.16, 8, -long * (k - 0.5) / 15) * CFrame.Angles(0, 0, math.rad(-8)), { color = rgb(64, 70, 76), name = "Roof" })
	end
	for _, d in { -0.2, long + 0.2 } do
		local face = Kit.box(to, Vector3.new(0.3, 15, wide - 0.8), mid * CFrame.new(0, 0.6, -d) * CFrame.Angles(0, math.pi / 2, 0), { color = GLASS, name = "Windows" })
		local round = Instance.new("SpecialMesh")
		round.MeshType = Enum.MeshType.Cylinder
		round.Parent = face
	end
end

function Jakarta.build(site)
	local to, terminals = site.group("Terminals"), site.place.ground.terminals
	for _, ring in RINGS do
		ringTerminal(site, ring)
	end
	rt.breathe()
	wave(site, Scenery.points(site, terminals[2]))
	rt.breathe()
	pier(site, -278, 651, -173, 388)
	pier(site, 1035, 1183, 1146, 910)
	-- The long corridor to the gates beside Terminal 2, and the ways to it from the western pier.
	local function way(x1, y1, x2, y2, wide: number)
		local a, b = site.flat(x1, y1), site.flat(x2, y2)
		Kit.strip(to, a, b, wide, 5.4, 5.4, { color = WHITE, name = "Corridor", shadow = true })
		Kit.strip(to, a, b, wide + 0.12, 4.6, 1.9, glass())
	end
	way(-412, 722, -212, 222, 4.4)
	way(-335, 541, -268, 568, 3)
	way(-318, 488, -246, 512, 3)
	-- The house for guests of the state.
	local vip = site.at(1202, 766)
	Kit.box(to, Vector3.new(34, 5, 34), CFrame.new(vip) * CFrame.Angles(0, math.rad(-20), 0) + Vector3.new(0, 2.5, 0), { color = WHITE, name = "Terminal", shadow = true })
	Kit.box(to, Vector3.new(34.2, 1.8, 34.2), CFrame.new(vip) * CFrame.Angles(0, math.rad(-20), 0) + Vector3.new(0, 3, 0), glass())
	Kit.hip(to, 37, 4, 37, CFrame.new(vip) * CFrame.Angles(0, math.rad(-20), 0) + Vector3.new(0, 5, 0), { color = rgb(214, 214, 208), name = "Roof", shadow = true })

	-- The Skytrain and its stations, and the railway to the city.
	local beige = rgb(190, 178, 160)
	local sky = Scenery.viaduct(site, "skytrain", 5.4, beige)
	for _, at in { { -590, -731 }, { -914, -386 }, { -900, 58 }, { 512, 446 } } do
		local d = Scenery.nearest(sky, site.flat(at[1], at[2]))
		local p, along = Scenery.along(sky, d)
		local c = CFrame.lookAt(Vector3.new(p.X, 0, p.Y), Vector3.new(p.X + along.X, 0, p.Y + along.Y))
		Kit.box(site.group("Rails"), Vector3.new(15, 0.8, 36), c + Vector3.new(0, sky.up - 0.2, 0), { color = beige, name = "Station", shadow = true })
		for _, s in { -1, 1 } do
			Kit.box(site.group("Rails"), Vector3.new(0.4, 3, 36), c * CFrame.new(s * 7.2, sky.up + 1.7, 0), glass())
		end
		Kit.gable(site.group("Rails"), 17.4, 2.2, 39, c + Vector3.new(0, sky.up + 3.3, 0), { color = rgb(222, 224, 220), name = "Roof", shadow = true })
	end
	Scenery.viaduct(site, "train", 5, beige)

	-- Fountains on the roundabout, with the lawn round them. The road goes round it 56 metres from the middle.
	local round = site.at(90, 19)
	Kit.post(site.group("Greens"), 49, 0.3, round, { color = site.look.lawn, material = Enum.Material.Grass, name = "Lawn" })
	Kit.post(site.group("Greens"), 24, 0.36, round, { color = site.look.water, shine = 0.12, name = "Water" })
	Kit.post(site.group("Greens"), 5, 0.9, round, { color = WHITE, name = "Fountain" })
end

--- The nearest place on a building for a bridge to this stand, where the building is one of those above.
function Jakarta.door(site, id: string): Vector2?
	local x, y = gate(id)
	return x and site.flat(x, y)
end

--- The control tower below its room: a fluted column on the round building of the air traffic services, with a crown of slabs round the top.
function Jakarta.shaft(site, floor: number, high: number)
	local to = site.group("Tower")
	local stone = { color = CONCRETE, material = Enum.Material.Concrete, shadow = true, name = "Shaft" }
	Kit.post(to, 23, floor - 12, Vector3.zero, stone)
	for k = 0, 15 do
		local turn = CFrame.Angles(0, k / 16 * 2 * math.pi, 0)
		Kit.box(to, Vector3.new(2.6, floor - 13, 1), turn * CFrame.new(0, (floor - 13) / 2, -11.6), { color = CONCRETE:Lerp(Color3.new(1, 1, 1), 0.12), name = "Shaft" })
	end
	for k = 0, 6 do
		Kit.post(to, 24 + (k / 6) ^ 1.5 * 31, 1.75, Vector3.new(0, floor - 13 + k * 1.72, 0), { color = CONCRETE:Lerp(Color3.new(1, 1, 1), k % 2 * 0.1), name = "Shaft", shadow = k == 6 })
	end
	for k = 0, 23 do
		local slab = CFrame.Angles(0, k / 24 * 2 * math.pi, 0) * CFrame.new(0, floor + high + 2.6, -28.6) * CFrame.Angles(math.rad(-17), 0, 0)
		Kit.box(to, Vector3.new(7, 5.4, 0.5), slab, { color = CONCRETE:Lerp(Color3.new(1, 1, 1), k % 2 * 0.1), name = "Crown" })
	end
	-- The building at its foot is a wheel: a ring, and three wings that meet in the middle.
	for k = 0, 23 do
		local turn = CFrame.Angles(0, (k + 0.5) / 24 * 2 * math.pi, 0)
		Kit.box(to, Vector3.new(7.8, 5, 9), turn * CFrame.new(0, 2.5, -25), { color = WHITE, name = "Building", shadow = true })
		Kit.box(to, Vector3.new(7.9, 1.5, 9.2), turn * CFrame.new(0, 3.2, -25), { color = GLASS, name = "Windows" })
		Kit.wedge(to, Vector3.new(7.8, 1.6, 9), turn * CFrame.new(0, 5.8, -25), { color = rgb(210, 212, 210), name = "Roof" })
		Kit.box(to, Vector3.new(0.5, 6.4, 1.6), CFrame.Angles(0, k / 24 * 2 * math.pi, 0) * CFrame.new(0, 3.2, -30) * CFrame.Angles(math.rad(12), 0, 0), { color = WHITE, name = "Rib" })
	end
	for k = 0, 2 do
		Kit.box(to, Vector3.new(9, 4.6, 14), CFrame.Angles(0, k / 3 * 2 * math.pi, 0) * CFrame.new(0, 2.3, -15.5), { color = WHITE, name = "Building", shadow = true })
	end
	Kit.post(to, 60, 0.24, Vector3.zero, { color = site.look.lawn, material = Enum.Material.Grass, name = "Lawn" })
end

--- Is this place taken by something above, so that nothing from the map is put there?
function Jakarta.taken(site, p: Vector3, across: number): boolean
	return Vector2.new(p.X, p.Z).Magnitude < 34 + across
end

--- Trains: the line, how many cars, how long and wide a car is, its colours, and how fast it goes, in studs a second.
Jakarta.TRAINS = {
	{ line = "skytrain", cars = 2, long = 6.4, wide = 1.9, tall = 1.9, paint = rgb(240, 241, 240), stripe = rgb(206, 44, 40), fast = 7, side = 1.2 },
	{ line = "skytrain", cars = 2, long = 6.4, wide = 1.9, tall = 1.9, paint = rgb(240, 241, 240), stripe = rgb(206, 44, 40), fast = 7, side = -1.2, lag = 0.5 },
	{ line = "train", cars = 6, long = 10.4, wide = 1.7, tall = 1.9, paint = rgb(222, 226, 228), stripe = rgb(44, 92, 160), fast = 13, side = 0 },
}

return Jakarta
