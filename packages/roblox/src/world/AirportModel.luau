--!nocheck
-- Builds an airport in three dimensions from the same map the simulation taxies on: runways with their markings and lights, taxiways,
-- aprons, terminals, jet bridges, and some land around it. The tower stands in the middle of the world, so everything is measured from there.

local Kit = require(script.Parent.Kit)
local rt = require(script.Parent.Parent.Sim.rt)

local S = Kit.SCALE
local NM_M = 1852
local AirportModel = {}

local ASPHALT, TAXI, APRON = Color3.fromRGB(52, 55, 60), Color3.fromRGB(84, 87, 91), Color3.fromRGB(150, 151, 148)
local WHITE, YELLOW = Color3.fromRGB(236, 238, 236), Color3.fromRGB(226, 178, 44)
local GLASS, ROOF, WALL = Color3.fromRGB(58, 84, 104), Color3.fromRGB(222, 226, 228), Color3.fromRGB(176, 180, 182)
local DOT = "rbxasset://textures/particles/sparkles_main.dds" -- comes with Roblox
local LAMP = {
	warm = ColorSequence.new(Color3.fromRGB(255, 236, 190)), white = ColorSequence.new(Color3.fromRGB(255, 250, 235)), green = ColorSequence.new(Color3.fromRGB(80, 255, 150)),
	path = ColorSequence.new({ ColorSequenceKeypoint.new(0, Color3.fromRGB(255, 60, 50)), ColorSequenceKeypoint.new(0.49, Color3.fromRGB(255, 60, 50)), ColorSequenceKeypoint.new(0.51, Color3.fromRGB(255, 250, 235)), ColorSequenceKeypoint.new(1, Color3.fromRGB(255, 250, 235)) }),
}
--- Heights of what lies flat, one above the other, so that none of it flickers.
local ON = { patch = 0.05, road = 0.12, shoulder = 0.1, apron = 0.18, taxi = 0.26, line = 0.32, runway = 0.36, paint = 0.42 }

--- Turns metres on the map into a place in the world, seen from above.
function AirportModel.flat(place, x: number, y: number): Vector2
	return Vector2.new((x - place.tower.x) * S, -(y - place.tower.y) * S)
end
--- The same with a height, in studs.
function AirportModel.at(place, x: number, y: number, up: number?): Vector3
	return Vector3.new((x - place.tower.x) * S, up or 0, -(y - place.tower.y) * S)
end

local function outline(place, v: { number }, off: number): { Vector2 }
	local p = {}
	for i = 1, #v, 2 do
		table.insert(p, AirportModel.flat(place, v[i], v[i + 1]))
	end
	table.insert(p, p[1])
	p = Kit.thin(p, off)
	table.remove(p)
	return p
end

--- Which squares of 24 studs have something on them, so that no tree grows on a taxiway.
local function newGrid()
	local used = {}
	local function key(p: Vector2)
		return math.floor(p.X / 24) * 4096 + math.floor(p.Y / 24)
	end
	return {
		mark = function(a: Vector2, b: Vector2, wide: number)
			local long, side = (b - a).Magnitude, math.ceil(wide / 24)
			for d = 0, long, 12 do
				local p = a:Lerp(b, if long > 0 then d / long else 0)
				for dx = -side, side do
					for dy = -side, side do
						used[key(p + Vector2.new(dx, dy) * 24)] = true
					end
				end
			end
		end,
		free = function(p: Vector2)
			return not used[key(p)]
		end,
	}
end

local function runway(place, r, model, lamps: BasePart, grid)
	local a = AirportModel.flat(place, place.airport.ends[r.ends[1].id].start.x * NM_M, place.airport.ends[r.ends[1].id].start.y * NM_M)
	local b = AirportModel.flat(place, place.airport.ends[r.ends[2].id].start.x * NM_M, place.airport.ends[r.ends[2].id].start.y * NM_M)
	local along, long, wide = (b - a).Unit, (b - a).Magnitude, r.widthM * S
	local side = Vector2.new(-along.Y, along.X)
	local function spot(d: number, off: number): Vector2
		return a + along * d + side * off
	end
	grid.mark(a - along * 120, b + along * 120, 60)
	-- A part can be 2,048 studs long at most, and Dubai's runways are longer.
	for k = 0, 1 do
		Kit.strip(model, a:Lerp(b, k / 2), a:Lerp(b, (k + 1) / 2), wide + 16, ON.shoulder, 0.2, { color = Color3.fromRGB(94, 97, 98), name = "Shoulder" })
		Kit.strip(model, a:Lerp(b, k / 2), a:Lerp(b, (k + 1) / 2), wide, ON.runway, 0.3, { color = ASPHALT, material = Enum.Material.Asphalt, name = "Runway" })
	end
	local function mark(d0: number, d1: number, off: number, w: number)
		Kit.strip(model, spot(d0, off), spot(d1, off), w, ON.paint, 0.08, { color = WHITE, name = "Marking" })
	end
	for _, s in { -1, 1 } do
		mark(2, long - 2, s * (wide / 2 - 0.8), 0.7)
	end
	local moved = { (r.ends[1].displacedM or 0) * S, (r.ends[2].displacedM or 0) * S }
	for d = moved[1] + 70, long - moved[2] - 84, 30 do
		mark(d, d + 15, 0, 0.7)
	end
	--- A row of lights, one every so many studs: a single glowing band with dots on it. As parts they would be too small and too many, and
	--- Roblox leaves out small parts far away when it saves on detail.
	local function row(from: Vector2, to: Vector2, each: number, size: number, color: ColorSequence)
		local p, q = Instance.new("Attachment"), Instance.new("Attachment")
		p.Position, q.Position = Vector3.new(from.X, 1, from.Y), Vector3.new(to.X, 1, to.Y)
		p.Parent, q.Parent = lamps, lamps
		local band = Instance.new("Beam")
		band.Attachment0, band.Attachment1 = p, q
		band.Width0, band.Width1, band.FaceCamera = size, size, true
		band.Segments = math.clamp(math.ceil((to - from).Magnitude / 90), 1, 30)
		band.Texture, band.TextureMode, band.TextureLength, band.TextureSpeed = DOT, Enum.TextureMode.Wrap, each, 0
		band.LightEmission, band.LightInfluence, band.Brightness = 1, 0, 0.08
		band.Transparency, band.Color = NumberSequence.new(0), color
		band.Parent = lamps
	end
	for k, e in r.ends do
		-- From this end: `d` studs past the threshold.
		local function from(d: number): number
			return if k == 1 then moved[1] + d else long - moved[2] - d
		end
		for i = -6, 6 do
			if i ~= 0 then
				mark(from(3), from(18), i * wide / 14.5, 1.1)
			end
		end
		for _, s in { -1, 1 } do
			mark(from(200), from(230), s * wide * 0.2, 4)
			for n, d in { 75, 150, 300, 375 } do
				for i = 0, (if n == 1 then 2 elseif n == 2 then 1 else 0) do
					mark(from(d), from(d + 11), s * (wide * 0.17 + i * 2.2), 1.3)
				end
			end
		end
		-- The number, and below it the letter, for someone coming in to land.
		local look = if k == 1 then along else -along
		local digits, letter = string.match(e.id, "^(%d+)(%a?)$")
		local function paint(words: string, d: number)
			local p = spot(from(d), 0)
			local at = Vector3.new(p.X, ON.paint, p.Y)
			Kit.paint(model, words, 13, 18, CFrame.lookAt(at, at + Vector3.new(look.X, 0, look.Y)), WHITE)
		end
		if letter ~= "" then
			paint(letter, 30)
			paint(digits, 50)
		else
			paint(digits, 34)
		end
		-- Lights: green where landings begin, a line of them with a bar across on the way in, and the four that show the glide path.
		row(spot(from(-1.5), -wide / 2), spot(from(-1.5), wide / 2), wide / 9, 5, LAMP.green)
		row(spot(from(-math.max(12, moved[k] + 4)), 0), spot(from(-222), 0), 15, 7, LAMP.white)
		row(spot(from(-150), -10), spot(from(-150), 10), 4, 5, LAMP.white)
		local beside = if k == 1 then -1 else 1
		row(spot(from(170), beside * (wide / 2 + 7)), spot(from(170), beside * (wide / 2 + 27)), 5, 5, LAMP.path)
	end
	for _, s in { -1, 1 } do
		row(spot(0, s * (wide / 2 + 1.4)), spot(long, s * (wide / 2 + 1.4)), 20, 5, LAMP.warm)
	end
	rt.breathe()
end

--- A stand: the lead-in line, a gate house where there is no terminal behind it, and the bridge to the door.
local function stand(place, s, model, near)
	local lane = place.ground.nodes[s.node + 1]
	local nose, tail = AirportModel.flat(place, s["end"][1], s["end"][2]), AirportModel.flat(place, lane[1], lane[2])
	local dir = (nose - tail).Unit
	local side = Vector2.new(-dir.Y, dir.X)
	Kit.strip(model, tail, nose, 0.5, ON.line, 0.08, { color = YELLOW, name = "Lead-in" })
	Kit.strip(model, nose - side * 5, nose + side * 5, 0.4, ON.line, 0.08, { color = WHITE, name = "Stop" })
	local pier = place.piers[s.terminal]
	if not pier and not near(nose, 45) then
		return nil
	end
	local house = nose + dir * (if pier then 15 else 7)
	if pier then
		local at = CFrame.lookAt(Vector3.new(house.X, 0, house.Y), Vector3.new(house.X + dir.X, 0, house.Y + dir.Y))
		Kit.box(model, Vector3.new(15, 2.6, 12), at + Vector3.new(0, 1.3, 0), { color = WALL, name = "Gate" })
		Kit.box(model, Vector3.new(15, 3.6, 12), at + Vector3.new(0, 4.4, 0), { color = GLASS, material = Enum.Material.Glass, shine = 0.12, name = "Windows" })
		Kit.box(model, Vector3.new(16.4, 0.7, 13.4), at + Vector3.new(0, 6.5, 0), { color = Color3.fromRGB(170, 92, 70), name = "Gate" })
	end
	-- The bridge reaches the door behind the nose, on the left.
	local door = nose - dir * 2.6 - side * 3.4
	local root = nose + dir * (if pier then 9 else 7) - side * 7
	Kit.post(model, 2.6, 5.4, Vector3.new(root.X, 0.2, root.Y), { color = WALL, name = "Bridge" })
	Kit.strip(model, root, door, 1.7, 4.9, 1.9, { color = Color3.fromRGB(198, 203, 206), name = "Bridge" })
	Kit.strip(model, root, door, 1.75, 4.4, 0.7, { color = GLASS, material = Enum.Material.Glass, name = "Windows" })
	local wheel = root:Lerp(door, 0.82)
	Kit.box(model, Vector3.new(0.5, 3, 0.5), CFrame.new(wheel.X, 1.6, wheel.Y), { color = Color3.fromRGB(70, 74, 78), name = "Bridge" })
	return house
end

--- Everything around it that nobody works with: trees, roads, houses, the sea.
local function around(place, model, grid)
	local look, rnd = place.look, Random.new(7)
	for x = -2, 2 do
		for z = -2, 2 do
			Kit.box(model, Vector3.new(2048, 4, 2048), CFrame.new(x * 2048, -2, z * 2048), { color = look.land, material = Enum.Material.Grass, name = "Land" })
		end
	end
	for _ = 1, 46 do
		local p = Vector2.new(rnd:NextNumber(-1500, 1500), rnd:NextNumber(-1500, 1500))
		Kit.post(model, rnd:NextNumber(120, 420), 0.1, Vector3.new(p.X, ON.patch - 0.1 + rnd:NextNumber(0, 0.03), p.Y), { color = look.patch:Lerp(look.land, rnd:NextNumber(0, 0.6)), material = Enum.Material.Grass, name = "Patch" })
	end
	if look.sea then
		Kit.box(model, Vector3.new(2048, 1, 2048), CFrame.new(-2048, -0.3, -3900), { color = Color3.fromRGB(74, 118, 138), material = Enum.Material.Glass, name = "Sea", shine = 0.1 })
		for x = -1, 2 do
			Kit.box(model, Vector3.new(2048, 1, 2048), CFrame.new(x * 2048, -0.3, -3900), { color = Color3.fromRGB(74, 118, 138), material = Enum.Material.Glass, name = "Sea", shine = 0.1 })
		end
	end
	-- A ring road round the tower, with a car park.
	local ring = {}
	for k = 0, 24 do
		local a = k / 24 * 2 * math.pi
		table.insert(ring, Vector2.new(math.cos(a) * 118, math.sin(a) * 92))
	end
	for i = 1, #ring - 1 do
		grid.mark(ring[i], ring[i + 1], 12)
	end
	grid.mark(Vector2.new(-60, 0), Vector2.new(60, 0), 60)
	Kit.line(model, ring, 11, ON.road, 0.14, { color = Color3.fromRGB(70, 72, 76), name = "Road" })
	Kit.box(model, Vector3.new(74, 0.14, 44), CFrame.new(58, ON.road - 0.06, 34), { color = Color3.fromRGB(78, 80, 84), name = "Car park" })
	local paints = { Color3.fromRGB(228, 230, 232), Color3.fromRGB(60, 64, 70), Color3.fromRGB(168, 40, 44), Color3.fromRGB(46, 84, 140), Color3.fromRGB(160, 164, 168) }
	for row = 0, 2 do
		for k = 0, 15 do
			if rnd:NextNumber() < 0.7 then
				local at = CFrame.new(26 + k * 4.3, 0.75, 20 + row * 14)
				Kit.box(model, Vector3.new(1.7, 0.8, 3.6), at, { color = paints[rnd:NextInteger(1, #paints)], name = "Car" })
				Kit.box(model, Vector3.new(1.5, 0.6, 1.9), at + Vector3.new(0, 0.65, 0.2), { color = Color3.fromRGB(40, 46, 52), name = "Car" })
			end
		end
	end
	rt.breathe()
	local planted, tries = 0, 0
	while planted < look.trees and tries < look.trees * 12 do
		tries += 1
		local far = if planted < look.trees * 0.45 then rnd:NextNumber(70, 420) else rnd:NextNumber(300, 1700)
		local a = rnd:NextNumber(0, 2 * math.pi)
		local p = Vector2.new(math.cos(a) * far, math.sin(a) * far)
		if grid.free(p) then
			planted += 1
			local tall = rnd:NextNumber(5, 9)
			local foot = Vector3.new(p.X, 0, p.Y)
			Kit.post(model, 0.8, tall * 0.6, foot, { color = Color3.fromRGB(104, 82, 60), name = "Tree" })
			local green = Color3.fromRGB(62, 96, 52):Lerp(Color3.fromRGB(96, 124, 64), rnd:NextNumber())
			Kit.ball(model, tall * 0.9, foot + Vector3.new(0, tall * 0.8, 0), { color = green, material = Enum.Material.Grass, name = "Tree" })
			if look.trees > 100 then
				Kit.ball(model, tall * 0.6, foot + Vector3.new(tall * 0.28, tall * 0.6, tall * 0.16), { color = green, material = Enum.Material.Grass, name = "Tree" })
			end
		end
	end
	rt.breathe()
	-- The town, further out than any runway and never under a final.
	for _ = 1, 340 do
		local a, far = rnd:NextNumber(0, 2 * math.pi), rnd:NextNumber(1500, 3300)
		local p = Vector2.new(math.cos(a) * far, math.sin(a) * far)
		local clear = not look.sea or p.Y > -2700
		for _, e in place.airport.ends do
			local t = AirportModel.flat(place, e.threshold.x * NM_M, e.threshold.y * NM_M)
			local d = Vector2.new(math.sin(math.rad(e.course)), -math.cos(math.rad(e.course)))
			if math.abs((p - t):Cross(d)) < 230 then
				clear = false
			end
		end
		if clear and grid.free(p) then
			local tall = rnd:NextNumber(6, 20)
			if look.tall and p.X < -200 and p.Y > 600 and rnd:NextNumber() < 0.5 then -- a skyline to the south-west
				tall = rnd:NextNumber(60, 210)
			end
			local size = Vector3.new(rnd:NextNumber(18, 52), tall, rnd:NextNumber(18, 52))
			if tall > 40 then
				size = Vector3.new(rnd:NextNumber(18, 30), tall, rnd:NextNumber(18, 30))
			end
			local tone = look.city:Lerp(if tall > 40 then Color3.fromRGB(120, 146, 164) else Color3.fromRGB(150, 140, 130), rnd:NextNumber(0, 0.7))
			Kit.box(model, size, CFrame.new(p.X, tall / 2, p.Y) * CFrame.Angles(0, rnd:NextNumber(0, math.pi), 0), { color = tone, name = "House" })
		end
	end
	rt.breathe()
end

--- The whole airport, as a model that is not in the world yet.
function AirportModel.build(place): Model
	local model = Instance.new("Model")
	model.Name = "Airport"
	model:SetAttribute("Place", place.id)
	local function group(name: string): Folder
		local f = Instance.new("Folder")
		f.Name = name
		f.Parent = model
		return f
	end
	local land, aprons, taxiways, runways, lights, buildings, stands = group("Land"), group("Aprons"), group("Taxiways"), group("Runways"), group("Lights"), group("Terminals"), group("Stands")
	local g, grid = place.ground, newGrid()

	for _, v in g.aprons do
		local p = outline(place, v, 1.6)
		for i, q in p do
			grid.mark(q, p[i % #p + 1], 24)
		end
		Kit.solid(aprons, Kit.triangles(p), 0, ON.apron, { color = APRON, name = "Apron" })
	end
	rt.breathe()

	-- Taxiways in one plain colour, since the pieces overlap: with a pattern on them they would flicker.
	for _, e in g.edges do
		local p = { AirportModel.flat(place, g.nodes[e.a + 1][1], g.nodes[e.a + 1][2]) }
		for i = 1, #e.pts, 2 do
			table.insert(p, AirportModel.flat(place, e.pts[i], e.pts[i + 1]))
		end
		table.insert(p, AirportModel.flat(place, g.nodes[e.b + 1][1], g.nodes[e.b + 1][2]))
		if e.runway then
			continue
		end
		p = Kit.thin(p, 0.35)
		Kit.line(taxiways, p, 11.5, ON.taxi, 0.24, { color = TAXI, name = e.name })
		if not e.closed then
			Kit.line(taxiways, p, 0.42, ON.line, 0.08, { color = YELLOW, name = "Centreline" })
		end
		for i = 1, #p - 1 do
			grid.mark(p[i], p[i + 1], 24)
		end
	end
	rt.breathe()
	local lamps = Kit.box(lights, Vector3.one, CFrame.new(), { color = WHITE, clear = 1, name = "Lamps" })
	for _, r in place.airport.data.runways do
		runway(place, r, runways, lamps, grid)
	end

	-- Terminals: a plinth, a band of glass and a roof, all with the same outline.
	local shapes = {}
	for _, v in g.terminals do
		local p = outline(place, v, 1)
		local triangles = Kit.triangles(p)
		table.insert(shapes, p)
		local area = 0
		for _, t in triangles do
			area += math.abs((t[2] - t[1]):Cross(t[3] - t[1])) / 2
		end
		local tall = if area > 9000 then 15 elseif area > 1500 then 11 else 7
		Kit.solid(buildings, triangles, 0, 2.4, { color = WALL, name = "Terminal", shadow = true })
		Kit.solid(buildings, triangles, 2.4, tall - 3.2, { color = GLASS, material = Enum.Material.Glass, shine = 0.14, name = "Windows", shadow = true })
		Kit.solid(buildings, triangles, tall - 0.8, 0.8, { color = ROOF, name = "Terminal", shadow = true })
		for i, q in p do
			grid.mark(q, p[i % #p + 1], 24)
		end
		rt.breathe()
	end
	--- Is there a terminal within so many studs of this place?
	local function near(p: Vector2, far: number): boolean
		for _, o in shapes do
			for i, a in o do
				local b = o[i % #o + 1]
				local ab = b - a
				local t = math.clamp((p - a):Dot(ab) / math.max(0.001, ab:Dot(ab)), 0, 1)
				if (a + ab * t - p).Magnitude < far then
					return true
				end
			end
		end
		return false
	end
	-- Where the map has gates but no building, a pier links their gate houses.
	local last, lastName = nil, nil
	for _, s in g.stands do
		local house = stand(place, s, stands, near)
		local letter = string.match(s.id, "^%a")
		if house and place.piers[s.terminal] then
			if last and lastName == letter and (house - last).Magnitude < 130 then
				Kit.strip(buildings, last, house, 9, 2.6, 2.6, { color = WALL, name = "Pier", shadow = true }, 2)
				Kit.strip(buildings, last, house, 9, 6, 3.4, { color = GLASS, material = Enum.Material.Glass, shine = 0.12, name = "Windows", shadow = true }, 2)
				Kit.strip(buildings, last, house, 11, 6.9, 0.9, { color = Color3.fromRGB(170, 92, 70), name = "Pier", shadow = true }, 3)
				grid.mark(last, house, 24)
			end
			last, lastName = house, letter
		end
	end
	rt.breathe()
	around(place, land, grid)
	return model
end

--- How bright the runway lights are, and the light behind the windows, if there is any.
function AirportModel.light(model: Instance, lamps: number, windows: Color3?)
	for _, b in model.Lights.Lamps:GetChildren() do
		if b:IsA("Beam") then
			b.Brightness = lamps
		end
	end
	for _, group in { model.Terminals, model.Stands } do
		for _, p in group:GetChildren() do
			if p.Name == "Windows" then
				p.Material = if windows then Enum.Material.Neon else Enum.Material.Glass
				p.Color = windows or GLASS
			end
		end
	end
end

return AirportModel
