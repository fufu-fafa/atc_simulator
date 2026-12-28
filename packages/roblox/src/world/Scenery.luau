--!nocheck
-- What stands around the runways: the town, its roads and rails, water, fields and trees, as they are on the map of the real place. The list of it
-- all is made by tools/build-scenery.mjs; the terminals and other landmarks are in Jakarta.luau, Dubai.luau and LosAngeles.luau.
-- `site` is what AirportModel.luau works with: the place, its scenery, the folders of the model, and `flat`, which turns metres on the map into studs.

local Kit = require(script.Parent.Kit)
local rt = require(script.Parent.Parent.Sim.rt)

local S = Kit.SCALE
local Scenery = {}

local rgb = Color3.fromRGB
--- Heights of what lies flat outside the taxiways, one above the other. The airfield itself is at 0.
Scenery.ON = { land = -0.6, fields = -0.35, airfield = 0, paving = 0.17, green = 0.05, beach = 0.1, islands = 0.06, fairways = 0.1, parking = 0.13, water = 0.15, isle = 0.22, road = 0.22 }
local ON = Scenery.ON
local GLASS = Kit.GLASS
local PAINTS = { rgb(232, 234, 236), rgb(236, 236, 232), rgb(44, 48, 54), rgb(150, 30, 34), rgb(46, 84, 140), rgb(160, 164, 168), rgb(196, 198, 200), rgb(92, 96, 102) }
--- The kinds of buildings, as numbered by the tool.
local KINDS = { [0] = "house", "block", "hall", "tower", "hangar", "tiled", "canopy", "tank", "deck", "mosque" }

--- A number from 0 to 1 that is always the same for the same thing.
local function dice(n: number, k: number?): number
	return math.sin(n * 12.9898 + (k or 0) * 78.233 + 4.1) * 43758.5453 % 1
end
Scenery.dice = dice
local function pick(list, n: number, k: number?)
	return list[math.floor(dice(n, k) * #list) + 1]
end

--- Where a box of the list stands: it begins at `i` with east, north, length, width and the heading of the length.
local function stand(site, v, i: number): (CFrame, number, number)
	local p = site.flat(v[i], v[i + 1])
	return CFrame.new(p.X, 0, p.Y) * CFrame.Angles(0, -math.rad(v[i + 4]), 0), v[i + 3] * S, v[i + 2] * S
end

--- What the ground is made of where it is not the soil of the place.
local MATERIALS = { Apron = Enum.Material.Concrete, ["Car park"] = Enum.Material.Asphalt, Water = Enum.Material.SmoothPlastic, Park = Enum.Material.Grass, Fairway = Enum.Material.Grass, Beach = Enum.Material.Sand }
--- The ground: land as far as one sees, the sea, and everything flat that has another colour.
function Scenery.land(site)
	local look, data, to = site.look, site.data, site.group("Land")
	for x = -2, 2 do
		for z = -2, 2 do
			Kit.box(to, Vector3.new(2048, 4, 2048), CFrame.new(x * 2048, ON.land - 2, z * 2048), { color = look.land, material = look.soil, name = "Land" })
		end
	end
	local function flat(list, top: number, colors, thick: number, grow: number?, name: string)
		for i = 1, #list, 5 do
			if i % 300 == 1 then
				rt.breathe()
			end
			local at, wide, long = stand(site, list, i)
			-- A part can be 2,048 studs long at most.
			local n = math.ceil(long / 2000)
			for k = 1, n do
				Kit.box(to, Vector3.new(wide + (grow or 0), thick, long / n + (grow or 0)), at * CFrame.new(0, top - thick / 2, long * ((k - 0.5) / n - 0.5)), { color = pick(colors, i, 3), material = MATERIALS[name] or look.soil, name = name })
			end
		end
	end
	local pads = data.pads
	flat(pads.fields, ON.fields, look.fields or { look.land }, 0.4, 0, "Field")
	MATERIALS.Airfield = look.ground
	flat(pads.airfield, ON.airfield, { look.airfield }, 1, 2, "Airfield")
	flat(pads.paving, ON.paving, { look.apron }, 0.3, 0.6, "Apron")
	flat(pads.islands, ON.islands, look.islands, 0.3, 0, "Island")
	flat(pads.green, ON.green, { look.green }, 1, 0, "Park")
	flat(pads.fairways, ON.fairways, { look.fairway }, 0.4, 0, "Fairway")
	flat(pads.dunes or {}, ON.fields, { look.dunes }, 0.4, 0, "Dunes")
	flat(pads.streets or {}, ON.fields + 0.1, { look.road:Lerp(look.land, 0.35) }, 0.4, 0, "Street")
	flat(pads.beach or {}, ON.beach, { look.beach }, 0.4, 0, "Beach")
	flat(pads.parking, ON.parking, { look.parking }, 1, 0, "Car park")
	rt.breathe()
	local wet = { color = look.water, shine = 0.12, name = "Water" }
	flat(data.sea, ON.water, { look.water }, 1, 1, "Water")
	for _, q in data.water do
		Kit.solid(to, Kit.triangles(Scenery.points(site, q)), ON.water - 0.9, 0.9, wet)
		rt.breathe()
	end
	for _, q in data.isles do
		Kit.solid(to, Kit.triangles(Scenery.points(site, q)), ON.isle - 0.9, 0.9, { color = look.land, name = "Island" })
	end
	-- Mountains on the horizon: the direction in degrees, how high and how wide, and how much further away than the others. Those are paler.
	for _, v in look.mountains or {} do
		local turn = math.rad(v[1])
		local at = CFrame.lookAt(Vector3.new(math.sin(turn), 0, -math.cos(turn)) * (4950 + (v[4] or 0)) + Vector3.new(0, ON.land, 0), Vector3.new(0, ON.land, 0))
		Kit.gable(to, v[3], v[2], 40, at, { color = if v[4] then Color3.fromRGB(134, 152, 162) else Color3.fromRGB(104, 126, 136), name = "Mountain" })
	end
	-- Beyond the edge of the land, where the real coast is further away than the land reaches.
	for _, d in look.beyond or {} do
		for k = -3, 3 do
			local p = if d == "north" then Vector3.new(k * 2048, ON.land - 0.5, -6144) else Vector3.new(-6144, ON.land - 0.5, k * 2048)
			Kit.box(to, Vector3.new(2048, 1, 2048), CFrame.new(p), wet)
		end
	end
	rt.breathe()
end

function Scenery.points(site, v: { number }): { Vector2 }
	local p = {}
	for i = 1, #v, 2 do
		table.insert(p, site.flat(v[i], v[i + 1]))
	end
	return p
end

--- Calls f with those parts of a line that nothing else stands on, each as a list of points.
local function open(site, p: { Vector2 }, f: ({ Vector2 }) -> ())
	local run = { p[1] }
	for i = 2, #p do
		local a, b = p[i - 1], p[i]
		local n = math.max(1, math.ceil((b - a).Magnitude / 8))
		local cut = false
		for k = 0, n do
			local q = a:Lerp(b, k / n)
			cut = cut or site.taken(Vector3.new(q.X, 0, q.Y), 0)
		end
		if not cut then
			table.insert(run, b)
			continue
		end
		for k = 1, n do
			local q, r = a:Lerp(b, (k - 1) / n), a:Lerp(b, k / n)
			if site.taken(Vector3.new(q.X, 0, q.Y), 0) or site.taken(Vector3.new(r.X, 0, r.Y), 0) then
				if #run > 1 then
					f(run)
				end
				run = { r }
			else
				table.insert(run, r)
			end
		end
	end
	if #run > 1 then
		f(run)
	end
end

--- A road on pillars, with a low wall on each side. down: at its first end (1), its last end (2) or at both (3) it comes down to the ground.
local function raised(site, p: { Vector2 }, r)
	local to, look, up, wide = site.group("Roads"), site.look, r.up * S, r.w * S
	local wall = { color = Color3.fromRGB(196, 193, 184), name = "Bridge" }
	Kit.line(to, p, wide + 0.9, up + 0.25, 1, { color = wall.color, name = "Bridge", shadow = true })
	Kit.line(to, p, wide, up + 0.3, 0.4, { color = look.road, name = "Road" })
	for i = 2, #p do
		local long = (p[i] - p[i - 1]).Magnitude
		for d = 6, long, 14 do
			local q = p[i - 1]:Lerp(p[i], d / long)
			if q.Magnitude < 900 then
				Kit.post(to, 1.4, up, Vector3.new(q.X, -0.4, q.Y), wall)
			end
		end
	end
	for _, last in { false, true } do
		if r.down == 3 or r.down == (if last then 2 else 1) then
			local a, b = p[if last then #p else 1], p[if last then #p - 1 else 2]
			local out = (a - b).Unit
			local side = Vector2.new(-out.Y, out.X) * wide / 2
			local function at(q: Vector2, high: number): Vector3
				return Vector3.new(q.X, high, q.Y)
			end
			local foot = a + out * up * 9
			Kit.panel(to, at(a - side, up + 0.3), at(foot - side, ON.road), at(foot + side, ON.road), at(a + side, up + 0.3), 0.9, { color = look.road, name = "Road" }, 0.3)
		end
	end
end

--- Roads, what drives on them, the fence, and at night the lamps along the big ones.
function Scenery.roads(site)
	local look, data, to = site.look, site.data, site.group("Roads")
	for n, r in data.roads do
		local p = Scenery.points(site, r.p)
		if r.up then
			raised(site, p, r)
			continue
		end
		open(site, p, function(run)
			Kit.line(to, Kit.thin(run, 0.05), r.w * S, ON.road, 0.5, { color = look.road, name = "Road" })
		end)
		if r.w >= 10 then
			for i = 2, #p do
				local a, b = p[i - 1], p[i]
				if (b - a).Magnitude > 45 and math.min(a.Magnitude, b.Magnitude) < 2000 then
					site.glow(a, b, 2.4, 17, 4.5, "street")
				end
			end
		end
		if n % 60 == 0 then
			rt.breathe()
		end
	end
	--- each: how many numbers there are for each car. up: how high it stands, or else the last of its numbers says so, in metres.
	local function cars(list, seed: number, each: number, up: number?)
		for i = 1, #list, each do
			local p, long = site.flat(list[i], list[i + 1]), 2.3 + dice(i, seed) * 0.5
			if site.taken(Vector3.new(p.X, 0, p.Y), 2) then
				continue
			end
			local tall = if dice(i, seed + 4) > 0.9 and up then 1.5 else 0.75
			Kit.box(to, Vector3.new(0.98, tall, if tall > 1 then long + 2.4 else long), CFrame.new(p.X, (up or list[i + 3] * S + 0.3) + tall / 2 + 0.1, p.Y) * CFrame.Angles(0, -math.rad(list[i + 2]), 0), { color = pick(PAINTS, i, seed), name = "Car" })
		end
	end
	cars(data.cars, 1, 3, ON.road)
	cars(data.driving, 2, 3, ON.road)
	for _, r in data.roads do
		if r.up then
			cars(data.above or {}, 3, 3, r.up * S)
			break
		end
	end
	cars(data.roofs or {}, 4, 4)
	for _, line in data.fence do
		local p = Scenery.points(site, line)
		for i = 2, #p do
			Kit.strip(to, p[i - 1], p[i], 0.16, 1.2, 1.8, { color = look.fence, name = "Fence" })
		end
	end
	rt.breathe()
end

--- One building nearby, or one wing of it. at: the middle of its floor, looking along its length.
local MAKE = {}
--- Rows of windows round a building.
local function bands(to, at: CFrame, wide: number, tall: number, long: number, most: number, from: number?)
	local rows = math.clamp(math.floor(tall / 3.4), 1, most)
	local low = from or 0
	local each = (tall - low) / rows
	for k = 0, rows - 1 do
		Kit.box(to, Vector3.new(wide + 0.14, each * 0.42, long + 0.14), at + Vector3.new(0, low + each * (k + 0.55), 0), { color = GLASS, name = "Windows" })
	end
end
function MAKE.house(to, look, at, wide, tall, long, id)
	local wall = pick(look.houses, id)
	if look.tiles then
		Kit.box(to, Vector3.new(wide, tall * 0.62 + 0.6, long), at + Vector3.new(0, tall * 0.31 - 0.3, 0), { color = look.plaster, name = "House" })
		Kit.gable(to, wide + 0.9, tall * 0.5, long + 0.7, at + Vector3.new(0, tall * 0.6, 0), { color = look.tiles, material = Enum.Material.ClayRoofTiles, name = "Roof" })
	else
		Kit.box(to, Vector3.new(wide, tall + 0.6, long), at + Vector3.new(0, tall / 2 - 0.3, 0), { color = wall, name = "House" })
	end
end
function MAKE.block(to, look, at, wide, tall, long, id)
	Kit.box(to, Vector3.new(wide, tall + 0.6, long), at + Vector3.new(0, tall / 2 - 0.3, 0), { color = pick(look.blocks, id), shadow = tall > 7, name = "Building" })
	local close = at.Position.Magnitude < 800
	bands(to, at, wide, tall, long, if close then 4 else 2)
	if close and math.min(wide, long) > 6 then -- what stands on every flat roof: a hut for the lift, the cooling
		Kit.box(to, Vector3.new(wide * 0.34, 1.1, long * 0.3), at * CFrame.new(wide * (dice(id, 5) - 0.5) * 0.4, tall + 0.55, long * (dice(id, 6) - 0.5) * 0.5), { color = rgb(168, 168, 164), name = "Building" })
	end
end
function MAKE.hall(to, look, at, wide, tall, long, id)
	Kit.box(to, Vector3.new(wide, tall * 0.86 + 0.6, long), at + Vector3.new(0, tall * 0.43 - 0.3, 0), { color = pick(look.walls, id), shadow = true, name = "Hall" })
	Kit.gable(to, wide + 0.6, math.clamp(wide * 0.07, 0.6, 2.6), long + 0.6, at + Vector3.new(0, tall * 0.86, 0), { color = pick(look.halls, id, 1), name = "Roof" })
end
function MAKE.tower(to, look, at, wide, tall, long, id)
	Kit.box(to, Vector3.new(wide, tall + 0.6, long), at + Vector3.new(0, tall / 2 - 0.3, 0), { color = pick(look.towers, id), shadow = true, name = "Tower" })
	Kit.box(to, Vector3.new(wide + 0.2, tall * 0.94, long * 0.56), at + Vector3.new(0, tall * 0.49, 0), { color = GLASS, name = "Windows" })
	Kit.box(to, Vector3.new(wide * 0.56, tall * 0.94, long + 0.2), at + Vector3.new(0, tall * 0.49, 0), { color = GLASS, name = "Windows" })
	Kit.box(to, Vector3.new(wide * 0.5, 2, long * 0.5), at + Vector3.new(0, tall + 1, 0), { color = rgb(170, 172, 172), name = "Tower" })
end
function MAKE.hangar(to, look, at, wide, tall, long, id)
	local eaves = tall * 0.74
	Kit.box(to, Vector3.new(wide, eaves + 0.6, long), at + Vector3.new(0, eaves / 2 - 0.3, 0), { color = look.hangar, shadow = true, name = "Hangar" })
	-- Doors as high as a tailplane, all along the sides.
	Kit.box(to, Vector3.new(wide + 0.3, eaves * 0.78, long * 0.88), at + Vector3.new(0, eaves * 0.39, 0), { color = look.doors, name = "Hangar" })
	Kit.box(to, Vector3.new(wide * 0.88, eaves * 0.78, long + 0.3), at + Vector3.new(0, eaves * 0.39, 0), { color = look.doors, name = "Hangar" })
	local roof = { color = look.hangarRoof, shadow = true, name = "Roof" }
	if look.folded then -- Dubai's hangars have a roof like a tent over each bay
		Kit.hip(to, wide + 1, tall - eaves, long + 1, at + Vector3.new(0, eaves, 0), roof)
	else
		Kit.gable(to, wide + 1, tall - eaves, long + 1, at + Vector3.new(0, eaves, 0), roof)
	end
end
function MAKE.tiled(to, look, at, wide, tall, long, id)
	Kit.box(to, Vector3.new(wide, tall + 0.6, long), at + Vector3.new(0, tall / 2 - 0.3, 0), { color = look.plaster, shadow = true, name = "Building" })
	bands(to, at, wide, tall, long, 3)
	Kit.hip(to, wide + 1.8, math.clamp(wide * 0.26, 1.2, 4.2), long + 1.8, at + Vector3.new(0, tall, 0), { color = look.tiles, material = Enum.Material.ClayRoofTiles, shadow = true, name = "Roof" }, math.max(0, long - wide))
end
function MAKE.canopy(to, look, at, wide, tall, long, id)
	Kit.box(to, Vector3.new(wide, 0.25, long), at + Vector3.new(0, 2.2, 0), { color = look.canopy, name = "Canopy" })
end
function MAKE.tank(to, look, at, wide, tall, long, id)
	Kit.post(to, wide, tall + 0.5, at.Position - Vector3.new(0, 0.5, 0), { color = rgb(226, 228, 226), name = "Tank" })
	Kit.post(to, wide * 0.6, 0.5, at.Position + Vector3.new(0, tall, 0), { color = rgb(196, 198, 198), name = "Tank" })
end
function MAKE.deck(to, look, at, wide, tall, long, id)
	Kit.box(to, Vector3.new(wide, tall + 0.6, long), at + Vector3.new(0, tall / 2 - 0.3, 0), { color = rgb(196, 194, 188), shadow = true, name = "Building" })
	Kit.box(to, Vector3.new(wide - 0.8, 0.3, long - 0.8), at + Vector3.new(0, tall + 0.15, 0), { color = rgb(138, 138, 136), name = "Building" }) -- cars stand on the roof too
	local rows = math.max(2, math.floor(tall / 1.7))
	for k = 0, rows - 1 do
		Kit.box(to, Vector3.new(wide + 0.1, tall / rows * 0.45, long + 0.1), at + Vector3.new(0, tall / rows * (k + 0.62), 0), { color = rgb(62, 64, 66), name = "Building" })
	end
end
function MAKE.mosque(to, look, at, wide, tall, long, id)
	Kit.box(to, Vector3.new(wide, tall + 0.6, long), at + Vector3.new(0, tall / 2 - 0.3, 0), { color = look.plaster, shadow = true, name = "Mosque" })
	bands(to, at, wide, tall, long, 1)
	local across = math.min(wide, long)
	if look.tiles then -- as on Java: one roof above the other, and no dome
		Kit.hip(to, wide + 2, across * 0.24, long + 2, at + Vector3.new(0, tall, 0), { color = look.tiles, material = Enum.Material.ClayRoofTiles, shadow = true, name = "Roof" })
		Kit.hip(to, across * 0.5, across * 0.3, across * 0.5, at + Vector3.new(0, tall + across * 0.14, 0), { color = look.tiles, material = Enum.Material.ClayRoofTiles, name = "Roof" })
	else
		Kit.ball(to, across * 0.62, (at + Vector3.new(0, tall, 0)).Position, { color = rgb(214, 206, 186), name = "Mosque" })
		Kit.post(to, 0.9, tall * 2.6 + 6, (at * CFrame.new(wide / 2, -0.3, long / 2)).Position, { color = rgb(226, 220, 206), name = "Mosque" })
	end
end

--- The town: buildings nearby with windows and roofs, plain ones further out, and the towers on the horizon.
function Scenery.town(site)
	local look, data, to = site.look, site.data, site.group("Town")
	local near = data.near
	for i = 1, #near, 8 do
		local at, wide, long = stand(site, near, i)
		if not site.taken(at.Position, math.max(wide, long) / 2) then
			MAKE[KINDS[near[i + 6]]](to, look, at, wide, near[i + 5] * S, long, near[i + 7])
		end
		if i % 400 == 1 then
			rt.breathe()
		end
	end
	local far = data.far
	for i = 1, #far, 6 do
		local at, wide, long = stand(site, far, i)
		local tall = far[i + 5] * S
		if site.taken(at.Position, math.max(wide, long) / 2) then
			continue
		elseif tall > 20 and at.Position.Magnitude < 1900 then
			MAKE.tower(to, look, at, wide, tall, long, i)
		else -- some of them have light at night
			Kit.box(to, Vector3.new(wide, tall + 0.6, long), at + Vector3.new(0, tall / 2 - 0.3, 0), { color = pick(if tall > 20 then look.towers else look.houses, i), name = if dice(i, 7) < 0.14 then "Windows" else "House" })
		end
		if i % 1200 == 1 then
			rt.breathe()
		end
	end
	for v, list in { data.skyline } do
		for i = 1, #list, 6 do
			local at, wide, long = stand(site, list, i)
			local tall = list[i + 5] * S
			-- Half of them have light in their windows at night. By day they keep this colour.
			local day = pick(if tall > 12 then look.towers else look.houses, i)
			Kit.box(to, Vector3.new(wide, tall + 0.6, long), at + Vector3.new(0, tall / 2 - 0.3, 0), { color = day, name = if tall > 12 and i % 2 == 0 then "Windows" else "House" })
		end
	end
	rt.breathe()
end

--- One palm: a trunk and a star of leaves.
function Scenery.palm(to, p: Vector2, n: number)
	local tall = 4.6 + dice(n) * 2
	Kit.post(to, 0.38, tall + 0.2, Vector3.new(p.X, -0.2, p.Y), { color = rgb(132, 112, 86), name = "Palm" })
	local green = rgb(74, 104, 52):Lerp(rgb(104, 124, 66), dice(n, 1))
	for k = 0, 2 do
		Kit.box(to, Vector3.new(0.62, 0.12, 5), CFrame.new(p.X, tall - 0.1 + k * 0.16, p.Y) * CFrame.Angles(0, dice(n, 2) + k * math.pi / 3, 0) * CFrame.Angles(math.rad(k * 9 - 9), 0, 0), { color = green, name = "Palm" })
	end
end
--- One tree, so many studs across. A big one stands in a wood, where nobody sees its trunk.
function Scenery.tree(to, p: Vector2, across: number, n: number, greens)
	local green = greens[1]:Lerp(greens[2], dice(n, 1))
	if across < 5.2 then
		Kit.post(to, 0.5, across * 0.6, Vector3.new(p.X, -0.2, p.Y), { color = rgb(104, 82, 60), name = "Tree" })
	end
	Kit.ball(to, across, Vector3.new(p.X, across * (if across < 5.2 then 0.8 else 0.42), p.Y), { color = green, material = Enum.Material.Grass, name = "Tree" })
end
function Scenery.greens(site)
	local look, data, to = site.look, site.data, site.group("Greens")
	for i = 1, #data.trees, 3 do
		local p = site.flat(data.trees[i], data.trees[i + 1])
		if not site.taken(Vector3.new(p.X, 0, p.Y), 5) then
			Scenery.tree(to, p, data.trees[i + 2] * S, i, look.leaves)
		end
	end
	rt.breathe()
	for i = 1, #data.palms, 2 do
		local p = site.flat(data.palms[i], data.palms[i + 1])
		if not site.taken(Vector3.new(p.X, 0, p.Y), 4) then
			Scenery.palm(to, p, i)
		end
	end
	rt.breathe()
end

--- The points of a railway line, in studs, and how far each is along it.
function Scenery.track(site, name: string)
	local r = site.data.rails[name]
	local p, way = Scenery.points(site, r.p), { 0 }
	for i = 2, #p do
		way[i] = way[i - 1] + (p[i] - p[i - 1]).Magnitude
	end
	return { p = p, way = way, long = way[#p], up = r.up * S }
end
--- Where one is so far along it, and which way the line goes there.
function Scenery.along(track, d: number): (Vector2, Vector2)
	d = math.clamp(d, 0, track.long)
	local i = 2
	while i < #track.p and track.way[i] < d do
		i += 1
	end
	local a, b = track.p[i - 1], track.p[i]
	return a:Lerp(b, (d - track.way[i - 1]) / math.max(1e-3, track.way[i] - track.way[i - 1])), (b - a).Unit
end
--- A line on pillars, or on the ground if it has no height. Pillars only stand where one can see them.
function Scenery.viaduct(site, name: string, wide: number, color: Color3)
	local track, to = Scenery.track(site, name), site.group("Rails")
	if track.up == 0 then
		Kit.line(to, track.p, wide, ON.road + 0.06, 0.6, { color = rgb(112, 104, 94), name = "Rails" })
		Kit.line(to, track.p, wide * 0.4, ON.road + 0.14, 0.3, { color = rgb(66, 62, 60), name = "Rails" })
		return track
	end
	Kit.line(to, track.p, wide, track.up, 1, { color = color, name = "Viaduct" })
	Kit.line(to, track.p, wide * 0.34, track.up + 0.12, 0.3, { color = color:Lerp(Color3.new(), 0.45), name = "Viaduct" })
	for d = 7, track.long, 15 do
		local p = Scenery.along(track, d)
		if p.Magnitude < 1100 and not site.taken(Vector3.new(p.X, 0, p.Y), 1) then
			Kit.post(to, 1.3, track.up - 0.6, Vector3.new(p.X, -0.4, p.Y), { color = color:Lerp(Color3.new(), 0.12), name = "Viaduct" })
		end
	end
	rt.breathe()
	return track
end
--- The place on a line that is nearest to here: how far along it is, and how far away.
function Scenery.nearest(track, p: Vector2): (number, number)
	local best, off = 0, math.huge
	for i = 2, #track.p do
		local a, ab = track.p[i - 1], track.p[i] - track.p[i - 1]
		local t = math.clamp((p - a):Dot(ab) / math.max(1e-3, ab:Dot(ab)), 0, 1)
		local d = (a + ab * t - p).Magnitude
		if d < off then
			best, off = track.way[i - 1] + t * ab.Magnitude, d
		end
	end
	return best, off
end

--- A light mast, as they stand along every apron. Its lamps burn when it is dark.
function Scenery.mast(to, p: Vector2, tall: number)
	Kit.post(to, 0.42, tall, Vector3.new(p.X, 0, p.Y), { color = rgb(150, 154, 156), name = "Mast" })
	Kit.post(to, 2.6, 0.5, Vector3.new(p.X, tall, p.Y), { color = rgb(196, 200, 200), name = "Glow" })
end

return Scenery
