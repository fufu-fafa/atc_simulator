--!nocheck
-- What makes Dubai's airport look like itself: Concourses A, B and C, three long shells of silver and green glass between the runways and the road;
-- the tower that stands where B and C meet; the metro on its pillars, with stations like golden mussels; and on the horizon the Burj Khalifa.
-- Places are in metres east and north of the airport's reference point, measured on the map.

local Kit = require(script.Parent.Kit)
local Jakarta = require(script.Parent.Jakarta)
local Scenery = require(script.Parent.Scenery)
local rt = require(script.Parent.Parent.Sim.rt)

local S = Kit.SCALE
local Dubai = {}

local rgb = Color3.fromRGB
local SILVER, TEAL, WHITE, SAND, GOLD = rgb(214, 212, 204), rgb(64, 100, 98), rgb(238, 232, 218), rgb(212, 190, 152), rgb(196, 152, 82)
--- As far as one sees: what is further away stands here, as small as it looks. The tool that made the map does the same with the skyline.
local HORIZON = 9700

--- A concourse: half an ellipse all along, widest and highest in the middle. a and b: the middles of its two ends. high: in studs. fins: how many
--- windows there are on each side, each like the fin of a shark: broad at the foot, with a point that leans over at the top.
local function shell(site, outline, a: Vector2, b: Vector2, high: number, pieces: number, skin: Color3, fins: number)
	local to, list, side = site.group("Terminals"), Jakarta.cuts(outline, a, b, pieces)
	--- A place on the shell: so far along (0 to 1), and so far round (0 is the foot on the left, 1 the foot on the right).
	local function at(t: number, turn: number, out: number?): Vector3
		local k = math.clamp(t, 0, 1) * pieces
		local c, d = list[math.floor(k) + 1], list[math.min(pieces, math.floor(k) + 1) + 1]
		local f = k - math.floor(k)
		local low, right = c.low + (d.low - c.low) * f, c.high + (d.high - c.high) * f
		local p = c.p:Lerp(d.p, f) + side * ((low + right) / 2 - math.cos(turn * math.pi) * ((right - low) / 2 + (out or 0)))
		return Vector3.new(p.X, math.sin(turn * math.pi) * (high * (0.62 + 0.38 * math.sin(math.pi * math.clamp(t, 0, 1))) + (out or 0)), p.Y)
	end
	local ROUND = 12
	local glass = { color = TEAL, material = Enum.Material.Glass, shine = 0.2, name = "Windows", shadow = true }
	local metal = { color = skin, shine = 0.04, name = "Roof", shadow = true }
	for i = 0, pieces - 1 do
		for j = 0, ROUND - 1 do
			local low = math.min(j, ROUND - 1 - j)
			local t, u, v, w = i / pieces, (i + 1) / pieces, j / ROUND, (j + 1) / ROUND
			Kit.panel(to, at(t, v), at(u, v), at(u, w), at(t, w), 0.6, if fins == 0 and low < 2 then glass else metal, 0.35)
		end
		-- The dark line along the crest.
		if fins > 0 then
			Kit.panel(to, at(i / pieces, 0.488, 0.12), at((i + 1) / pieces, 0.488, 0.12), at((i + 1) / pieces, 0.512, 0.12), at(i / pieces, 0.512, 0.12), 0.2, { color = rgb(70, 104, 112), name = "Roof" }, 0.1)
		end
	end
	-- WIDTH: how much of its bay a fin fills at the foot of each panel of the shell, going up. One side of it is straight. The other falls back, and
	-- that takes a wedge beside the box.
	local WIDTH = { 0.8, 0.66, 0.42, 0 }
	for i = 0, fins - 1 do
		for _, left in { true, false } do
			local function edge(j: number, k: number): Vector3
				return at((i + 0.1 + k) / fins, if left then (j - 1) / ROUND else 1 - (j - 1) / ROUND, 0.12)
			end
			for j = 1, 3 do
				local foot, top = WIDTH[j], WIDTH[j + 1]
				local p, q, r, s = edge(j, 0), edge(j, top), edge(j + 1, top), edge(j + 1, 0)
				if top > 0 then
					if left then
						Kit.panel(to, p, q, r, s, 0.3, glass, 0.05)
					else
						Kit.panel(to, s, r, q, p, 0.3, glass, 0.05)
					end
				end
				local f = edge(j, foot)
				local up, back = (r - q).Unit, (q - f).Unit
				back = (back - up * back:Dot(up)).Unit
				Kit.wedge(to, Vector3.new(0.3, (r - q).Magnitude, (f - q).Magnitude), CFrame.fromMatrix((r + f) / 2, up:Cross(back), up, back), glass)
			end
		end
	end
	if fins == 0 then
		for i = 1, 26 do
			for _, v in { 0.4, 0.6 } do
				local p, q = at((i - 0.72) / 26, v, 0.1), at((i - 0.28) / 26, v, 0.1)
				local r = at((i - 0.5) / 26, v + (if v < 0.5 then 0.05 else -0.05), 0.1)
				local across = r - (p + q) / 2
				if v < 0.5 then
					Kit.panel(to, p, q, q + across, p + across, 0.2, { color = rgb(86, 100, 108), name = "Roof" })
				else
					Kit.panel(to, p + across, q + across, q, p, 0.2, { color = rgb(86, 100, 108), name = "Roof" })
				end
			end
		end
	end
	rt.breathe()
	-- Both ends are glass from the ground up: a disc, of which the lower half is out of sight.
	for _, t in { 0, 1 } do
		local left, right, top = at(t, 0), at(t, 1), at(t, 0.5)
		local c = (left + right) / 2
		local face = Kit.box(to, Vector3.new(0.5, top.Y * 1.97, (right - left).Magnitude * 0.985), CFrame.lookAt(c, right) + (at(0.5, 0.5) * Vector3.new(1, 0, 1) - c).Unit * 0.6, { color = TEAL, name = "Windows" })
		local round = Instance.new("SpecialMesh")
		round.MeshType = Enum.MeshType.Cylinder
		round.Parent = face
	end
end

--- Something far away, where it is seen from the tower. Gives the place on the ground and how much smaller it has to be.
local function horizon(site, x: number, y: number): (Vector3, number)
	local t = site.place.tower
	local far = math.sqrt((x - t.x) ^ 2 + (y - t.y) ^ 2)
	local k = math.min(1, HORIZON / far)
	return site.at(t.x + (x - t.x) * k, t.y + (y - t.y) * k), k
end

local function skyline(site)
	local to = site.group("Town")
	-- The Burj Khalifa: 828 m, in steps that turn round it. How high each one reaches, and how wide it is.
	local foot, k = horizon(site, -9050, -6176)
	local low = 0
	for _, v in { { 0.13, 104 }, { 0.25, 92 }, { 0.37, 80 }, { 0.48, 68 }, { 0.58, 56 }, { 0.67, 43 }, { 0.745, 32 }, { 0.805, 22 }, { 0.87, 13 }, { 0.94, 7 }, { 1, 3.4 } } do
		local top = v[1] * 828 * k * S
		Kit.post(to, v[2] * k * S, top - low, foot + Vector3.new(0, low, 0), { color = rgb(150, 163, 178), name = if v[1] < 0.8 then "Windows" else "House" })
		low = top
	end
	-- The Dubai Frame, a picture frame of 150 m on the other side of the creek.
	local at = CFrame.new((horizon(site, -6476, -1920))) * CFrame.Angles(0, math.rad(62), 0)
	local gold = { color = GOLD, name = "House" }
	for _, s in { -1, 1 } do
		Kit.box(to, Vector3.new(8, 75, 8), at * CFrame.new(s * 21, 37.5, 0), gold)
	end
	Kit.box(to, Vector3.new(50, 8, 8), at * CFrame.new(0, 71, 0), gold)
	Kit.box(to, Vector3.new(50, 5, 9), at * CFrame.new(0, 2.5, 0), gold)
end

function Dubai.build(site)
	local to, terminals = site.group("Terminals"), site.place.ground.terminals
	local function outline(n: number): { Vector2 }
		return Scenery.points(site, terminals[n])
	end
	shell(site, outline(2), site.flat(-665, -248.5), site.flat(119, -728.5), 23.5, 14, SILVER, 32)
	shell(site, outline(11), site.flat(517.5, -896.5), site.flat(1073, -1239.5), 20, 12, SILVER, 23)
	shell(site, outline(5), site.flat(-1388, 193), site.flat(-713, -222.5), 14.5, 12, rgb(206, 202, 190), 0)

	-- The buildings with flat roofs.
	site.extrude(terminals[1], 11, rgb(232, 222, 202)) -- Terminal 1
	site.extrude(terminals[6], 12.5, WHITE) -- Concourse D
	site.extrude(terminals[8], 9.5, rgb(226, 218, 200)) -- Terminal 2
	site.extrude(terminals[4], 9, WHITE) -- Terminal 3, most of which is under the ground
	for _, n in { 7, 9, 10 } do
		site.extrude(terminals[n], if n == 9 then 9 else 6.5, SAND)
	end
	--- A box on a roof or between two buildings: its middle, size and heading in metres, and from where to where it reaches up in studs.
	local function block(x: number, y: number, wide: number, long: number, heading: number, low: number, high: number, look)
		Kit.box(to, Vector3.new(wide * S, high - low, long * S), CFrame.new(site.at(x, y, (low + high) / 2)) * CFrame.Angles(0, -math.rad(heading), 0), look)
	end
	local dark = { color = rgb(44, 62, 92), shine = 0.1, name = "Roof" }
	block(-650, 1418, 66, 470, 121.3, 9.5, 9.9, dark) -- the solar panels on Terminal 2
	block(-2040, 575, 62, 96, 121, 12.5, 15.6, { color = WHITE, name = "Terminal", shadow = true })
	block(-2040, 575, 63, 97, 121, 13, 14.8, { color = TEAL, name = "Windows" })
	for _, s in { -1, 1 } do
		block(-2040 + s * 118, 575 - s * 71, 26, 120, 121, 12.5, 13.4, { color = TEAL, name = "Windows" })
	end
	for i = 0, 7 do -- skylights on Terminal 1
		block(-1310 + i * 52, -335 - i * 32, 44, 16, 121, 11, 11.8, { color = rgb(120, 146, 160), name = "Windows" })
	end
	-- Where the train from Concourse A stops. A little narrower than on the map, for the wing of an A380 on the next stand.
	block(-349, -558, 42, 88, 32, 0, 6.5, { color = SAND, name = "Terminal", shadow = true })
	block(-349, -558, 42.4, 88.4, 32, 2.4, 5.4, { color = TEAL, name = "Windows" })
	block(-690, -236, 62, 74, 121, 0, 8, { color = SAND, name = "Terminal", shadow = true }) -- between B and C, below the tower
	block(-690, -236, 62.4, 74.4, 121, 3.4, 6, { color = TEAL, name = "Windows" })

	-- The metro, and the train between Terminal 1 and Concourse D.
	local pale = rgb(206, 200, 188)
	local lines = { Scenery.viaduct(site, "metro", 5, pale), Scenery.viaduct(site, "green", 5, pale) }
	Scenery.viaduct(site, "shuttle", 4.4, rgb(188, 188, 184))
	for _, station in site.data.stations do
		local p = site.flat(station.at[1], station.at[2])
		for _, track in lines do
			local d, off = Scenery.nearest(track, p)
			if off < 40 and p.Magnitude < 2300 and d > 20 then
				local q, along = Scenery.along(track, d)
				local c = CFrame.lookAt(Vector3.new(q.X, track.up, q.Y), Vector3.new(q.X + along.X, track.up, q.Y + along.Y))
				local roof = Kit.box(site.group("Rails"), Vector3.new(17, 17, 66), c + Vector3.new(0, 0.6, 0), { color = GOLD, shine = 0.08, name = "Station", shadow = true })
				local round = Instance.new("SpecialMesh")
				round.MeshType = Enum.MeshType.Sphere
				round.Parent = roof
				Kit.box(site.group("Rails"), Vector3.new(13, 4.2, 50), c - Vector3.new(0, 2.6, 0), { color = pale, name = "Station", shadow = true })
				Kit.box(site.group("Rails"), Vector3.new(17.4, 1.5, 40), c + Vector3.new(0, 2.6, 0), { color = TEAL, name = "Windows" })
				break
			end
		end
	end
	skyline(site)
end

--- The nearest place on a building for a bridge to this stand: the outlines on the map are good enough here.
function Dubai.door(): Vector2?
	return nil
end

--- The control tower below its room: a slim column in a cage of ribs that is wide at the foot, narrow at the waist, and opens like a flower below the
--- balcony.
function Dubai.shaft(site, floor: number, high: number)
	local to = site.group("Tower")
	local function wide(up: number): number -- how far from the middle the ribs are at this height
		local k = up / floor
		return if k < 0.62 then 8 + 6.5 * (1 - k / 0.62) ^ 1.7 else 8 + 19 * ((k - 0.62) / 0.38) ^ 2.1
	end
	local skin, core = { color = rgb(222, 226, 228), name = "Shaft", shadow = true }, { color = rgb(176, 184, 190), name = "Shaft", shadow = true }
	Kit.post(to, 11, floor - 4, Vector3.zero, core)
	for k = 0, 10 do
		Kit.post(to, 11.3, 2, Vector3.new(0, 9 + k * 6, 0), { color = TEAL, name = "Windows" })
	end
	for r = 0, 9 do
		local turn = r / 10 * 2 * math.pi
		local out = Vector3.new(math.cos(turn), 0, math.sin(turn))
		for k = 0, 9 do
			local a, b = k / 10 * (floor - 1), (k + 1) / 10 * (floor - 1)
			Kit.rod(to, 1.5, out * wide(a) + Vector3.new(0, a, 0), out * wide(b) + Vector3.new(0, b, 0), skin)
		end
	end
	for _, up in { 0.3, 0.52, 0.72 } do
		Kit.post(to, wide(up * floor) * 2 + 0.8, 0.8, Vector3.new(0, up * floor, 0), skin)
	end
	Kit.post(to, 40, 1.4, Vector3.new(0, floor - 3.4, 0), skin)
	Kit.post(to, 50, 1.4, Vector3.new(0, floor - 2, 0), skin)
	for k = 0, 19 do
		local slab = CFrame.Angles(0, k / 20 * 2 * math.pi, 0) * CFrame.new(0, floor + high + 1.4, -28.8) * CFrame.Angles(math.rad(-30), 0, 0)
		Kit.box(to, Vector3.new(8, 3, 0.4), slab, { color = skin.color, name = "Crown" })
	end
end

function Dubai.taken(site, p: Vector3, across: number): boolean
	return Vector2.new(p.X, p.Z).Magnitude < 24 + across
end

--- Trains: see Jakarta.luau.
Dubai.TRAINS = {
	{ line = "metro", cars = 5, long = 8.6, wide = 1.8, tall = 1.9, paint = rgb(206, 220, 230), stripe = rgb(58, 138, 190), fast = 13, side = 1.15 },
	{ line = "metro", cars = 5, long = 8.6, wide = 1.8, tall = 1.9, paint = rgb(206, 220, 230), stripe = rgb(58, 138, 190), fast = 13, side = -1.15, lag = 0.45 },
	{ line = "green", cars = 5, long = 8.6, wide = 1.8, tall = 1.9, paint = rgb(206, 220, 230), stripe = rgb(58, 138, 190), fast = 13, side = 0, lag = 0.2 },
	{ line = "shuttle", cars = 4, long = 5.8, wide = 1.6, tall = 1.7, paint = rgb(232, 234, 234), stripe = rgb(120, 126, 132), fast = 8, side = 0 },
}

return Dubai
