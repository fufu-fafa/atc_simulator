--!nocheck
-- Builds an airport in three dimensions from the same map the simulation taxies on: runways with their markings and lights, taxiways, aprons,
-- and the stands with everything on them. What stands around is in Scenery.luau, and what each airport is known for in Jakarta.luau, Dubai.luau and
-- LosAngeles.luau.
-- The tower stands in the middle of the world, so everything is measured from there.

local Kit = require(script.Parent.Kit)
local PlaneModel = require(script.Parent.PlaneModel)
local Scenery = require(script.Parent.Scenery)
local TowerModel = require(script.Parent.TowerModel)
local Trains = require(script.Parent.Trains)
local rt = require(script.Parent.Parent.Sim.rt)
local Data = script.Parent.Parent.Data

local S = Kit.SCALE
local NM_M = 1852
local AirportModel = {}
--- Raise this whenever the airports are built differently. A place may come with an airport in it, to be seen while editing; one that was saved before
--- the change is not used, or the traffic would taxi through buildings that are no longer there.
AirportModel.EDITION = 2

local ASPHALT, RUBBER = Color3.fromRGB(74, 71, 67), Color3.fromRGB(56, 54, 52)
local WHITE, YELLOW = Color3.fromRGB(236, 238, 236), Color3.fromRGB(226, 178, 44)
local GLASS, WALL = Kit.GLASS, Color3.fromRGB(206, 200, 186)
local DOT = "rbxasset://textures/particles/sparkles_main.dds" -- comes with Roblox
local LAMP = {
	street = ColorSequence.new(Color3.fromRGB(255, 206, 140)), blue = ColorSequence.new(Color3.fromRGB(70, 120, 255)),
	warm = ColorSequence.new(Color3.fromRGB(255, 236, 190)), white = ColorSequence.new(Color3.fromRGB(255, 250, 235)), green = ColorSequence.new(Color3.fromRGB(80, 255, 150)),
	path = ColorSequence.new({ ColorSequenceKeypoint.new(0, Color3.fromRGB(255, 60, 50)), ColorSequenceKeypoint.new(0.49, Color3.fromRGB(255, 60, 50)), ColorSequenceKeypoint.new(0.51, Color3.fromRGB(255, 250, 235)), ColorSequenceKeypoint.new(1, Color3.fromRGB(255, 250, 235)) }),
}
--- Heights of what lies flat, one above the other, so that none of it flickers.
local ON = { shoulder = 0.1, apron = 0.18, taxi = 0.26, line = 0.32, runway = 0.36, rubber = 0.39, paint = 0.42 }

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

--- A row of lights, one every so many studs: a single glowing band with dots on it. As parts they would be too small and too many, and Roblox
--- leaves out small parts far away when it saves on detail. kind: "runway" for those that burn all day, any other for those of the night.
local function glow(lamps: BasePart, from: Vector2, to: Vector2, up: number, each: number, size: number, color: ColorSequence, kind: string)
	local p, q = Instance.new("Attachment"), Instance.new("Attachment")
	p.Position, q.Position = Vector3.new(from.X, up, from.Y), Vector3.new(to.X, up, to.Y)
	p.Parent, q.Parent = lamps, lamps
	local band = Instance.new("Beam")
	band.Name = kind
	band.Attachment0, band.Attachment1 = p, q
	band.Width0, band.Width1, band.FaceCamera = size, size, true
	band.Segments = math.clamp(math.ceil((to - from).Magnitude / 90), 1, 30)
	band.Texture, band.TextureMode, band.TextureLength, band.TextureSpeed = DOT, Enum.TextureMode.Wrap, each, 0
	band.LightEmission, band.LightInfluence, band.Brightness = 1, 0, 0.08
	band.Transparency, band.Color, band.Enabled = NumberSequence.new(0), color, kind == "runway"
	band.Parent = lamps
end

--- How far the nearest taxiway is from here, if it is not further than `most`, and which way it goes there.
local function nearest(ways, p: Vector2, most: number): (number, Vector2?)
	local best, dir = most, nil
	for _, way in ways do
		for i = 2, #way do
			local a, ab = way[i - 1], way[i] - way[i - 1]
			local t = math.clamp((p - a):Dot(ab) / math.max(0.001, ab:Dot(ab)), 0, 1)
			local off = (a + ab * t - p).Magnitude
			if off < best and ab.Magnitude > 0.5 then
				best, dir = off, ab.Unit
			end
		end
	end
	return best, dir
end

local function runway(place, r, model, lamps: BasePart, ways)
	local a = AirportModel.flat(place, place.airport.ends[r.ends[1].id].start.x * NM_M, place.airport.ends[r.ends[1].id].start.y * NM_M)
	local b = AirportModel.flat(place, place.airport.ends[r.ends[2].id].start.x * NM_M, place.airport.ends[r.ends[2].id].start.y * NM_M)
	local along, long, wide = (b - a).Unit, (b - a).Magnitude, r.widthM * S
	local side = Vector2.new(-along.Y, along.X)
	local function spot(d: number, off: number): Vector2
		return a + along * d + side * off
	end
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
	local function row(from: Vector2, to: Vector2, each: number, size: number, color: ColorSequence)
		glow(lamps, from, to, 1, each, size, color, "runway")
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
		-- Rubber, where thousands of wheels have touched down.
		for i, off in { -0.13, -0.09, 0.09, 0.13 } do
			Kit.strip(model, spot(from(120 + i * 14), off * wide), spot(from(430 + i * 31), off * wide), 1.9, ON.rubber, 0.1, { color = RUBBER, name = "Rubber" })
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
		-- Beyond the end, the red frame of the localizer; beside the touchdown, the mast of the glide path and a windsock. Where a taxiway is in
		-- the way, there is none.
		local signal = Color3.fromRGB(214, 78, 44)
		local function aid(d: number, off: number, room: number, things)
			if nearest(ways, spot(from(d), off), room) < room then
				return
			end
			for _, v in things do
				local p = spot(from(d + (v[3] or 0)), off)
				Kit.box(model, v[1], CFrame.lookAt(Vector3.new(p.X, v[2], p.Y), Vector3.new(p.X + along.X, v[2], p.Y + along.Y)), { color = v[4] or signal, name = "Aid" })
			end
		end
		aid(-moved[k] - 150, 0, 34, { { Vector3.new(22, 0.5, 0.4), 1.7 }, { Vector3.new(22, 0.3, 0.3), 0.7, 0, WHITE } })
		aid(150, -beside * (wide / 2 + 44), 26, { { Vector3.new(0.4, 8, 0.4), 4 }, { Vector3.new(2.6, 1.6, 2), 0.8, 4, WHITE } })
		aid(190, beside * (wide / 2 + 40), 24, { { Vector3.new(0.22, 4.4, 0.22), 2.2, 0, WHITE }, { Vector3.new(0.85, 0.85, 1.3), 4.2, 1 }, { Vector3.new(0.6, 0.6, 1.3), 4.1, 2.3, WHITE } })
	end
	for _, s in { -1, 1 } do
		row(spot(0, s * (wide / 2 + 1.4)), spot(long, s * (wide / 2 + 1.4)), 20, 5, LAMP.warm)
	end
	rt.breathe()
end

--- The taxiways as lines of points, each with its name. On the map they are cut at every junction. joined: pieces that go straight on from each other
--- under the same name become one again, which takes fewer parts and lights. Closed ones stay by themselves.
local function taxiways(place, joined: boolean?)
	local g, all, at = place.ground, {}, {}
	for _, e in g.edges do
		if not e.runway then
			local p = { AirportModel.flat(place, g.nodes[e.a + 1][1], g.nodes[e.a + 1][2]) }
			for i = 1, #e.pts, 2 do
				table.insert(p, AirportModel.flat(place, e.pts[i], e.pts[i + 1]))
			end
			table.insert(p, AirportModel.flat(place, g.nodes[e.b + 1][1], g.nodes[e.b + 1][2]))
			local w = { name = e.name, closed = e.closed, p = p, a = e.a, b = e.b }
			table.insert(all, w)
			for _, n in { e.a, e.b } do
				at[n] = at[n] or {}
				table.insert(at[n], w)
			end
		end
	end
	if not joined then
		return all
	end
	--- Which way a line leaves its end `n`.
	local function out(w, n: number): Vector2
		local p = w.p
		return if n == w.b then (p[#p] - p[#p - 1]).Unit else (p[1] - p[2]).Unit
	end
	local list = {}
	for _, w in all do
		if w.gone then
			continue
		end
		local long = 0
		for i = 2, #w.p do
			long += (w.p[i] - w.p[i - 1]).Magnitude
		end
		for _, last in { true, false } do
			while true do
				local n = if last then w.b else w.a
				local next = nil
				for _, o in at[n] do
					if o ~= w and not o.gone and o.a ~= o.b and w.a ~= w.b and o.name == w.name and o.closed == w.closed and out(w, n):Dot(out(o, n)) < -0.9985 then
						next = o
						break
					end
				end
				if not next or long > 1500 then -- a part can be 2,048 studs long at most
					break
				end
				next.gone = true
				local far = if next.a == n then next.b else next.a
				local q = next.p
				for i = 2, #q do
					local v = if next.a == n then q[i] else q[#q + 1 - i]
					long += (q[i] - q[i - 1]).Magnitude
					table.insert(w.p, if last then #w.p + 1 else 1, v)
				end
				if last then
					w.b = far
				else
					w.a = far
				end
				table.insert(at[far], w)
			end
		end
		table.insert(list, w)
	end
	return list
end

--- Where every stand is: the nose and the tail of the line that leads in, and from there the way it looks and what is to its right.
local function lines(place)
	local list = {}
	for n, s in place.ground.stands do
		local lane = place.ground.nodes[s.node + 1]
		local nose, tail = AirportModel.flat(place, s["end"][1], s["end"][2]), AirportModel.flat(place, lane[1], lane[2])
		local dir = (nose - tail).Unit
		list[n] = { nose = nose, tail = tail, dir = dir, side = Vector2.new(-dir.Y, dir.X) }
	end
	return list
end
--- Is this place less than `room` studs away from the line of a stand, other than number `own`? Some stands lie across each other, since only one of them
--- is used at a time. What belongs to one of those must not be in the way of an aircraft on the other.
local function taken(list, p: Vector2, room: number, own: number?): boolean
	for n, l in list do
		if n ~= own then
			local t = math.clamp((p - l.nose):Dot(-l.dir), 0, (l.nose - l.tail).Magnitude)
			if (l.nose - l.dir * t - p).Magnitude < room then
				return true
			end
		end
	end
	return false
end
--- The bridge reaches the door behind the nose, on the left. It hangs on a round tower, and a passage leads from there to the building. Gives both places.
local function bridge(l, gatehouses: boolean?): (Vector2, Vector2)
	return l.nose - l.dir * 2.6 - l.side * 3.4, if gatehouses then l.nose + l.dir * 8.4 - l.side * 5 else l.nose + l.dir * 6.5 - l.side * 7
end

--- A stand: the line that leads in, its number, the bridge to the door, and what is needed to turn an aircraft round. wall: the nearest place on a
--- building, if there is one near enough. all: the lines of all stands.
local function stand(site, s, model, wall: Vector2?, n: number, all)
	local dice, look = Scenery.dice, site.look
	local nose, tail, dir, side = all[n].nose, all[n].tail, all[n].dir, all[n].side
	Kit.strip(model, tail, nose, 0.5, ON.line, 0.08, { color = YELLOW, name = "Lead-in" })
	Kit.strip(model, nose - side * 5, nose + side * 5, 0.4, ON.line, 0.08, { color = WHITE, name = "Stop" })
	--- A box on the stand: so far ahead of the nose, so far to the right of it, and with its middle so high.
	local function box(size: Vector3, ahead: number, right: number, up: number, color: Color3, name: string, turn: number?)
		local p = nose + dir * ahead + side * right
		return Kit.box(model, size, CFrame.lookAt(Vector3.new(p.X, up, p.Y), Vector3.new(p.X + dir.X, up, p.Y + dir.Y)) * CFrame.Angles(0, turn or 0, 0), { color = color, name = name })
	end
	local start = tail + dir * 9
	local words = Kit.paint(model, s.id, 5.4, 4.4, CFrame.lookAt(Vector3.new(start.X, ON.line, start.Y) + Vector3.new(side.X, 0, side.Y) * 4.6, Vector3.new(start.X + dir.X, ON.line, start.Y + dir.Y) + Vector3.new(side.X, 0, side.Y) * 4.6), YELLOW)
	words:FindFirstChildOfClass("SurfaceGui").MaxDistance = 900
	-- Carts for the luggage, and a lorry, on the side away from the bridge.
	local white, amber, dark = Color3.fromRGB(224, 226, 226), Color3.fromRGB(232, 172, 48), Color3.fromRGB(70, 76, 82)
	if dice(n) < 0.7 then
		local ahead, right = 1.5 + dice(n, 1) * 3, 8 + dice(n, 2) * 3
		box(Vector3.new(0.9, 0.9, 1.5), ahead, right, 0.7, amber, "Cart")
		for k = 1, 3 do
			box(Vector3.new(0.85, 0.8, 1.3), ahead - k * 1.7, right, 0.65, if dice(n + k, 3) < 0.5 then dark else Color3.fromRGB(150, 160, 170), "Cart")
		end
	end
	if dice(n, 4) < 0.55 and not taken(all, nose - dir * (4 + dice(n, 5) * 6) + side * 10.5, 4.5, n) then
		local ahead, right = -4 - dice(n, 5) * 6, 10.5
		box(Vector3.new(1.3, 1.9, 3.2), ahead, right, 1.3, white, "Lorry")
		box(Vector3.new(1.25, 1.2, 1), ahead + 2.2, right, 0.9, if dice(n, 6) < 0.5 then amber else Color3.fromRGB(70, 110, 160), "Lorry")
	end
	if not wall then
		if look.steps[s.terminal] and dice(n, 7) < 0.6 then -- a bus, where there is no building to walk to
			box(Vector3.new(1.5, 1.6, 6.5), 4, 0.5 + dice(n, 8) * 4, 1.1, white, "Bus", math.pi / 2)
			box(Vector3.new(1.54, 0.7, 6), 4, 0.5 + dice(n, 8) * 4, 1.35, Color3.fromRGB(44, 54, 64), "Bus", math.pi / 2)
		end
		return
	end
	local door, root = bridge(all[n], look.gatehouses)
	if look.gatehouses then
		-- At Dubai a house of green glass stands at each gate, with the number on its roof. It is on legs, since the road along the building goes under it.
		box(Vector3.new(9.6, 4.2, 6), 9.6, -3.4, 4.5, look.gate, "Windows")
		for _, x in { -4.4, 4.4 } do
			for _, z in { -2.6, 2.6 } do
				box(Vector3.new(0.6, 2.4, 0.6), 9.6 + z, x - 3.4, 1.2, WALL, "Gate")
			end
		end
		box(Vector3.new(9.8, 0.4, 6.2), 9.6, -3.4, 6.7, WALL, "Gate")
		local sign = box(Vector3.new(3.4, 1.9, 0.3), 6.9, -3.4, 8, YELLOW, "Sign")
		local g = Instance.new("SurfaceGui")
		g.Face, g.SizingMode, g.CanvasSize, g.LightInfluence, g.MaxDistance = Enum.NormalId.Back, Enum.SurfaceGuiSizingMode.FixedSize, Vector2.new(170, 95), 0.8, 700
		local t = Instance.new("TextLabel")
		t.Size, t.BackgroundTransparency, t.TextScaled, t.Text, t.TextColor3, t.FontFace = UDim2.fromScale(1, 1), 1, true, s.id, Color3.fromRGB(24, 26, 28), Font.fromEnum(Enum.Font.GothamBlack)
		t.Parent, g.Parent = g, sign
	else
		Kit.post(model, 2.6, 5.4, Vector3.new(root.X, 0.2, root.Y), { color = WALL, name = "Bridge" })
	end
	for i, way in { { wall, root }, { root, door } } do
		local a, b, wide = way[1], way[2], if i == 1 then 2.1 else 1.7
		Kit.strip(model, a, b, wide, 4.9, 1.9, { color = Color3.fromRGB(214, 216, 214), name = "Bridge" })
		Kit.strip(model, a, b, wide + 0.05, 4.4, 0.7, { color = GLASS, name = "Windows" })
	end
	local wheel = root:Lerp(door, 0.82)
	Kit.box(model, Vector3.new(0.5, 3, 0.5), CFrame.new(wheel.X, 1.6, wheel.Y), { color = Color3.fromRGB(70, 74, 78), name = "Bridge" })
end

--- Where crews have to stop before a runway: two yellow lines across the taxiway, and a red sign on each side.
local function hold(site, h, ways, model)
	local p = site.flat(h[1], h[2])
	local _, dir = nearest(ways, p, 6)
	if not dir then
		return
	end
	local side = Vector2.new(-dir.Y, dir.X)
	for _, d in { -0.6, 0.6 } do
		Kit.strip(model, p + dir * d - side * 5.6, p + dir * d + side * 5.6, 0.45, ON.line, 0.08, { color = YELLOW, name = "Hold" })
	end
	for _, s in { -1, 1 } do
		local q = p + side * s * 8.6
		local at = CFrame.lookAt(Vector3.new(q.X, 0.9, q.Y), Vector3.new(q.X + dir.X, 0.9, q.Y + dir.Y))
		Kit.box(model, Vector3.new(2.6, 1, 0.3), at, { color = Color3.fromRGB(196, 34, 34), name = "Sign" })
		Kit.box(model, Vector3.new(1.2, 1, 0.3), at * CFrame.new(1.95, 0, 0), { color = Color3.fromRGB(28, 30, 32), name = "Sign" })
	end
end

--- An aircraft that stays where it is: in for maintenance, or a freighter, on an apron that nobody taxies over.
local function park(site, kind: string, code: string, x: number, y: number, heading: number)
	local plane = PlaneModel.new(kind, code)
	local root = plane.PrimaryPart
	root.CFrame = CFrame.new(site.at(x, y, 0.2)) * CFrame.Angles(0, -math.rad(heading), 0)
	for _, p in plane:GetChildren() do
		local weld = p:FindFirstChildOfClass("Weld")
		if p.Name == "Beacon" or p.Name == "Strobe" or p.Name == "Landing" then
			p:Destroy()
		elseif weld then -- it never moves, so nothing has to hold it together
			p.CFrame, p.Anchored = root.CFrame * weld.C0, true
			weld:Destroy()
		end
	end
	root:Destroy()
	plane.Parent = site.group("Parked")
end

--- What the parts of the model are put together with. keep: is this place needed for something else, so that nothing from the map goes there?
local function siteOf(place, model: Model?, keep: ((Vector3, number) -> boolean)?)
	local folders = {}
	local site = { place = place, look = place.look, data = require(Data[`{place.id}_scenery`]), own = require(script.Parent[place.look.own]) }
	function site.flat(x: number, y: number): Vector2
		return AirportModel.flat(place, x, y)
	end
	function site.at(x: number, y: number, up: number?): Vector3
		return AirportModel.at(place, x, y, up)
	end
	function site.group(name: string): Folder
		if not folders[name] then
			local f = Instance.new("Folder")
			f.Name = name
			f.Parent = model
			folders[name] = f
		end
		return folders[name]
	end
	function site.taken(p: Vector3, across: number): boolean
		return site.own.taken(site, p, across) or keep ~= nil and keep(p, across)
	end
	--- A building with a flat roof and walls of glass, from its outline on the map.
	--- off: how far a corner may lie beside the line between its neighbours, in studs, before it counts.
	function site.extrude(v: { number }, tall: number, roof: Color3, off: number?)
		local to, triangles = site.group("Terminals"), Kit.triangles(outline(place, v, off or 1))
		Kit.solid(to, triangles, 0, 2.2, { color = WALL, name = "Terminal", shadow = true })
		Kit.solid(to, triangles, 2.2, tall - 3, { color = GLASS, material = Enum.Material.Glass, shine = 0.05, name = "Windows", shadow = true })
		Kit.solid(to, triangles, tall - 0.8, 0.8, { color = roof, name = "Terminal", shadow = true })
		rt.breathe()
	end
	--- Lamps along a road.
	function site.glow(a: Vector2, b: Vector2, up: number, each: number, size: number, kind: string)
		glow(site.lamps, a, b, up, each, size, LAMP[kind], kind)
	end
	return site
end

--- The whole airport, as a model that is not in the world yet. keep: see siteOf.
function AirportModel.build(place, keep: ((Vector3, number) -> boolean)?): Model
	local model = Instance.new("Model")
	model.Name = "Airport"
	model:SetAttribute("Place", place.id)
	model:SetAttribute("Edition", AirportModel.EDITION)
	local site, g, look = siteOf(place, model, keep), place.ground, place.look
	-- These exist even if nothing is in them, since the light goes through them all.
	for _, name in { "Land", "Aprons", "Taxiways", "Runways", "Lights", "Terminals", "Stands", "Town", "Tower", "Rails", "Trains" } do
		site.group(name)
	end
	local lamps = Kit.box(site.group("Lights"), Vector3.one, CFrame.new(), { color = WHITE, clear = 1, name = "Lamps" })
	site.lamps = lamps
	Scenery.land(site)

	for _, v in g.aprons do
		if #v / 2 <= look.corners then -- the others are part of the concrete that Scenery.land has put there
			Kit.solid(site.group("Aprons"), Kit.triangles(outline(place, v, 1.6)), 0, ON.apron, { color = look.apron, material = Enum.Material.Concrete, name = "Apron" })
			rt.breathe()
		end
	end
	rt.breathe()

	-- Taxiways in one plain colour, since the pieces overlap: with a pattern on them they would flicker.
	local folder, ways = site.group("Taxiways"), {}
	for n, e in taxiways(place, look.joined) do
		if n % 40 == 0 then
			rt.breathe()
		end
		local p = e.p
		table.insert(ways, p)
		if e.name ~= "" and look.shoulder then
			Kit.line(folder, Kit.thin(p, 1.5), 18.5, ON.shoulder, 0.3, { color = look.shoulder, name = "Shoulder" })
		end
		Kit.line(folder, Kit.thin(p, 0.9), 11.5, ON.taxi, 0.24, { color = look.taxi, name = e.name })
		p = Kit.thin(p, 0.4)
		if not e.closed then
			Kit.line(folder, p, 0.42, ON.line, 0.08, { color = YELLOW, name = "Centreline" })
		end
		-- At night: blue lights along both edges, or green ones down the middle.
		for i = 2, #p do
			local a, b = p[i - 1], p[i]
			if e.name ~= "" and (b - a).Magnitude > look.lights.from then
				local side = Vector2.new(-(b - a).Unit.Y, (b - a).Unit.X) * look.lights.off
				for _, s in if look.lights.off > 0 then { -1, 1 } else { 0 } do
					glow(lamps, a + side * s, b + side * s, 0.8, look.lights.each, 2.6, LAMP[look.lights.color], look.lights.color)
				end
			end
		end
	end
	rt.breathe()
	for _, r in place.airport.data.runways do
		runway(place, r, site.group("Runways"), lamps, ways)
	end
	for i, h in g.holds do
		hold(site, h, ways, site.group("Runways"))
		if i % 12 == 0 then
			rt.breathe()
		end
	end
	rt.breathe()

	-- What the airport is known for, and the stands around it.
	site.own.build(site)
	rt.breathe()
	local shapes = {}
	for _, v in g.terminals do
		table.insert(shapes, outline(place, v, 1))
	end
	--- The nearest place on a building, and how far it is.
	local function near(p: Vector2): (Vector2, number)
		local best, off = p, math.huge
		for _, o in shapes do
			for i, a in o do
				local ab = o[i % #o + 1] - a
				local q = a + ab * math.clamp((p - a):Dot(ab) / math.max(0.001, ab:Dot(ab)), 0, 1)
				if (q - p).Magnitude < off then
					best, off = q, (q - p).Magnitude
				end
			end
		end
		return best, off
	end
	local last
	local all = lines(place)
	--- Would the bridge from this wall cross the place of another aircraft?
	local function crosses(n: number, wall: Vector2): boolean
		local door, root = bridge(all[n], look.gatehouses)
		for _, v in { { wall, root }, { root, door } } do
			for k = 0, 8 do
				if taken(all, v[1]:Lerp(v[2], k / 8), 3, n) then
					return true
				end
			end
		end
		return false
	end
	for n, s in g.stands do
		if n % 8 == 0 then
			rt.breathe()
		end
		local nose = AirportModel.flat(place, s["end"][1], s["end"][2])
		local wall = site.own.door(site, s.id)
		if not wall and not look.steps[s.terminal] then
			local q, off = near(nose)
			wall = if off < 45 then q else nil
		end
		stand(site, s, site.group("Stands"), if wall and crosses(n, wall) then nil else wall, n, all)
		-- Light masts between every other pair of stands.
		if n % 2 == 0 and last and (last - nose).Magnitude < 60 then
			local p = (last + nose) / 2 + all[n].dir * 5
			if not taken(all, p, 4) then
				Scenery.mast(site.group("Stands"), p, 17)
			end
		end
		last = nose
	end
	for _, v in look.parked do
		park(site, table.unpack(v))
		rt.breathe()
	end

	Scenery.roads(site)
	Scenery.town(site)
	Scenery.greens(site)
	Trains.build(site, site.own.TRAINS)
	site.own.shaft(site, TowerModel.FLOOR, TowerModel.HEIGHT)
	return model
end

--- The airport that came with the place, if it did and is still as it would be built now.
function AirportModel.saved(): Model?
	local model = workspace:FindFirstChild("Airport")
	if model and model:GetAttribute("Edition") ~= AirportModel.EDITION then
		model:Destroy()
		return nil
	end
	return model
end

local lines = setmetatable({}, { __mode = "k" })
--- Moves the trains. Call it in every frame, with a time in seconds.
function AirportModel.move(place, model: Model, now: number)
	local own = require(script.Parent[place.look.own])
	if not lines[model] then
		lines[model] = Trains.lines(siteOf(place), own.TRAINS)
	end
	Trains.move(model, own.TRAINS, lines[model], now)
end

--- How bright the runway lights are, and the light behind the windows, if there is any. Where it is dark, streets, taxiways and masts are lit too.
function AirportModel.light(model: Instance, lamps: number, windows: Color3?)
	for _, b in model.Lights.Lamps:GetChildren() do
		if b:IsA("Beam") then
			b.Brightness = lamps
			b.Enabled = lamps > 1 or b.Name == "runway"
		end
	end
	for _, group in { model.Terminals, model.Stands, model.Town, model.Tower, model.Rails } do
		local day = if group == model.Terminals then Enum.Material.Glass else Enum.Material.SmoothPlastic
		for _, p in group:GetChildren() do
			if p.Name == "Windows" then
				p.Material = if windows then Enum.Material.Neon else day
				p.Color = windows or p:GetAttribute("Day") or GLASS
			elseif p.Name == "Glow" then
				p.Material = if lamps > 1 then Enum.Material.Neon else Enum.Material.SmoothPlastic
				p.Color = if lamps > 1 then p:GetAttribute("Night") or Color3.fromRGB(255, 240, 206) else p:GetAttribute("Day") or Color3.fromRGB(196, 200, 200)
			end
		end
	end
end

return AirportModel
