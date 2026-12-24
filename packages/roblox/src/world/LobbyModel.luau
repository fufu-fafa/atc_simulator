--!nocheck
-- The lobby: a hall of the terminal at Jakarta with the crew rooms on both sides. It looks like the real Terminal 3: a wide arch of silver
-- triangles for a ceiling, thick columns with yellow numbers and lamps, a floor of polished stone, a gallery below slanted windows, and a wall of
-- plants behind those who arrive. Through the window at its end one sees the control tower that the crews go to. The floor is marked like an
-- apron: yellow lines lead from the middle into each room, as they lead aircraft to their gates.

local Kit = require(script.Parent.Kit)
local TowerModel = require(script.Parent.TowerModel)

local LobbyModel = {}
--- How many crew rooms there are, half of them on each side, and the height of the floor over the airport.
LobbyModel.ROOMS, LobbyModel.FLOOR = 8, 36
--- The hall: half its width and half its length. The window is at its north end, as the plan has it before it is turned.
local HALF, LONG = 27, 47
--- Its ceiling is an arch, which goes on over a gallery on each side: how high it is in the middle, how high at its edges, and how far those are
--- from the middle.
local CROWN, EAVES, WING = 31, 21, 36
local ROUND = (WING ^ 2 + (CROWN - EAVES) ^ 2) / (2 * (CROWN - EAVES))
--- A crew room: along the hall, away from it, and up. FIRST: where the first ones begin, counted from the middle of the hall.
local WIDE, DEEP, TALL, FIRST = 20, 22, 12, 41
--- How wide and high the doors are.
local DOOR, LINTEL = 6.4, 9
--- Where one stands to claim a desk: so far to the side, so far into the room, and how near is near enough.
local SIDE, SPOT, NEAR = { radar = -6.4, tower = 0, ground = 6.4 }, 12.4, 3
--- It stands beside Terminal 3, in the wood on the other side of the road, and looks straight at the control tower, which is the middle of the world.
local PLACE = Vector3.new(363, LobbyModel.FLOOR, -238)
local AT = CFrame.lookAt(PLACE, Vector3.new(0, PLACE.Y, 0))

local DARK, MID, LIGHT = Color3.fromRGB(38, 42, 48), Color3.fromRGB(74, 80, 88), Color3.fromRGB(158, 160, 158)
local METAL, WOOD, SCREEN = Color3.fromRGB(120, 126, 132), Color3.fromRGB(128, 92, 62), Color3.fromRGB(8, 12, 15)
local WHITE, STONE, BROWN = Color3.fromRGB(196, 194, 188), Color3.fromRGB(160, 159, 154), Color3.fromRGB(70, 44, 34)
local YELLOW, SIGNAL, WARM = Color3.fromRGB(226, 178, 44), Color3.fromRGB(255, 200, 24), Color3.fromRGB(255, 236, 200)
--- The four sides of a pyramid of the ceiling, from the one in the light to the one in the shade.
local SILVER = { Color3.fromRGB(184, 181, 171), Color3.fromRGB(142, 140, 132), Color3.fromRGB(106, 104, 98), Color3.fromRGB(76, 75, 71) }
--- Not the material called glass: Roblox does not show labels through that.
local PANE = { color = Color3.fromRGB(172, 204, 210), clear = 0.94, shine = 0.03, solid = true, name = "Glass" }

--- A place in the hall: to the right of its middle line, up, and back from its middle, looking at the window.
local function at(x: number, y: number, z: number): CFrame
	return AT * CFrame.new(x, y, z)
end
--- How high the ceiling is, so far from the middle of the hall.
local function ceiling(x: number): number
	return CROWN - ROUND + math.sqrt(ROUND ^ 2 - x ^ 2)
end
--- Does the building stand here? Then nothing from the map is put in its place (see AirportModel.build). across: how far around it to stay clear.
function LobbyModel.covers(p: Vector3, across: number): boolean
	local here = AT:PointToObjectSpace(p)
	return math.abs(here.X) < HALF + DEEP + 5 + across and math.abs(here.Z) < LONG + 5 + across
end
--- The middle of a room's door, on the floor, looking into the room. The first four are on the left, with 1 and 5 nearest to where people arrive.
function LobbyModel.room(n: number): CFrame
	local left = n <= LobbyModel.ROOMS / 2
	local z = FIRST - WIDE * ((n - 1) % (LobbyModel.ROOMS / 2) + 0.5)
	return at(if left then -HALF else HALF, 0, z) * CFrame.Angles(0, if left then math.pi / 2 else -math.pi / 2, 0)
end
--- Where someone stands who is shown out of a room: before its door, looking into the hall.
function LobbyModel.before(n: number): CFrame
	return LobbyModel.room(n) * CFrame.new(0, 3, 5) * CFrame.Angles(0, math.pi, 0)
end
--- Where one stands to claim a desk, looking at it. k: how many are there already, so that nobody stands in someone else.
function LobbyModel.spot(n: number, desk: string, k: number): CFrame
	local far = if k == 0 then 0 else 1.8
	return LobbyModel.room(n) * CFrame.new(SIDE[desk] + far * math.sin(k * 2.4), 3.2, -SPOT + far * math.cos(k * 2.4))
end
--- Which crew room this place is in, and which desk one claims there. was: the room one has been in, so that nobody drops in and out of it on
--- the doorstep.
function LobbyModel.where(p: Vector3, was: number?): (number?, string?)
	local here = AT:PointToObjectSpace(p)
	local deep, along = math.abs(here.X) - HALF, FIRST - here.Z
	if here.Y < -3 or here.Y > TALL or deep > DEEP or along < 0 or along >= WIDE * LobbyModel.ROOMS / 2 then
		return nil
	end
	local n = along // WIDE + 1 + (if here.X > 0 then LobbyModel.ROOMS / 2 else 0)
	if deep < (if was == n then 0 else 1.6) then
		return nil
	end
	local off = LobbyModel.room(n):PointToObjectSpace(p)
	for id, x in SIDE do
		if (off.X - x) ^ 2 + (off.Z + SPOT) ^ 2 < NEAR ^ 2 then
			return n, id
		end
	end
	return n, nil
end

local function model(name: string, parent: Instance): Model
	local m = Instance.new("Model")
	m.Name = name
	m.Parent = parent
	return m
end
local function light(part: BasePart, color: Color3, bright: number, far: number)
	local l = Instance.new("PointLight")
	l.Color, l.Brightness, l.Range, l.Shadows = color, bright, far, false
	l.Parent = part
end

--- A box in the hall: its size, and where its middle is (see `at`).
local function boxes(m: Model)
	return function(w: number, h: number, d: number, x: number, y: number, z: number, look): Part
		return Kit.box(m, Vector3.new(w, h, d), at(x, y, z), look)
	end
end

--- Slabs of polished stone, some lighter and some darker than the rest, and the lines on them.
local function ground(parent: Instance)
	local m = model("Ground", parent)
	local box, dice = boxes(m), Random.new(5)
	box(2 * HALF, 1, 2 * LONG, 0, -0.5, 0, { color = Color3.fromRGB(146, 135, 119), shine = 0.08, solid = true, name = "Floor" })
	local wide, long = 2 * HALF / 12, 2 * LONG / 16
	for i = 0, 11 do
		for j = 0, 15 do
			local n = dice:NextNumber()
			if n < 0.52 then
				local color = if n < 0.2 then Color3.fromRGB(178, 168, 151) elseif n < 0.38 then Color3.fromRGB(112, 102, 89) else Color3.fromRGB(161, 150, 133)
				local slab = Vector2.new(wide * (if dice:NextNumber() < 0.3 then 0.5 else 1), long * (if dice:NextNumber() < 0.4 then 0.5 else 1))
				box(slab.X, 0.04, slab.Y, -HALF + (i + 0.5) * wide - (wide - slab.X) / 2, -0.005, -LONG + (j + 0.5) * long - (long - slab.Y) / 2, { color = color, shine = 0.08, name = "Slab" })
			end
		end
	end
	local function line(points: { { number } })
		local out = {}
		for i, p in points do
			local w = at(p[1], 0, p[2]).Position
			out[i] = Vector2.new(w.X, w.Z)
		end
		Kit.line(m, out, 0.45, LobbyModel.FLOOR + 0.03, 0.06, { color = YELLOW, name = "Line" })
	end
	line({ { 0, LONG - 2 }, { 0, -LONG + 5 } })
	for n = 1, LobbyModel.ROOMS do
		local s, z = if n <= LobbyModel.ROOMS / 2 then -1 else 1, FIRST - WIDE * ((n - 1) % (LobbyModel.ROOMS / 2) + 0.5)
		local bend = {}
		for i = 0, 8 do
			local a = i / 8 * math.pi / 2
			table.insert(bend, { s * 12 * (1 - math.cos(a)), z + 12 * (1 - math.sin(a)) })
		end
		table.insert(bend, { s * (HALF + 7), z })
		line(bend)
		line({ { s * (HALF + 7), z - 2 }, { s * (HALF + 7), z + 2 } })
	end
end

--- The ceiling: rows of pyramids along the hall, each two triangles of a different shade, with a dark slot between one row and the next.
local function roof(parent: Instance)
	local m = model("Roof", parent)
	local rows, cells, half = 16, 20, math.asin(WING / ROUND)
	local wide, long = 2 * half * ROUND / rows, 2 * LONG / cells
	for i = 0, rows - 1 do
		local a = half * ((i + 0.5) / rows * 2 - 1)
		local out, across = Vector3.new(math.sin(a), math.cos(a), 0), Vector3.new(math.cos(a), -math.sin(a), 0)
		local mid = Vector3.new(0, CROWN - ROUND, 0) + out * ROUND
		Kit.box(m, Vector3.new(wide + 0.1, 0.3, 2 * LONG + 1), AT * CFrame.fromMatrix(mid + out * 0.4, across, out), { color = Color3.fromRGB(34, 35, 36), shadow = true, name = "Roof" })
		-- The white edge of the arch, over the window.
		Kit.box(m, Vector3.new(wide + 0.15, 1.2, 1.6), AT * CFrame.fromMatrix(mid - out * 0.45 - Vector3.new(0, 0, LONG), across, out), { color = WHITE, name = "Rim" })
		for j = 0, cells - 1 do
			local p, s = mid + Vector3.new(0, 0, (j + 0.5) * long - LONG), if (i + j) % 2 == 0 then 1 else -1
			for _, t in { 1, -1 } do
				-- The right angle of each triangle is in one corner of its square, and the shade tells which one it is.
				local up, back = across * -s * t, Vector3.new(0, 0, t)
				Kit.wedge(m, Vector3.new(0.12, wide - 0.34, long - 0.07), AT * CFrame.fromMatrix(p, up:Cross(back), up, back), { color = SILVER[(if t == 1 then 1 else 4) + (if s == 1 then 0 else t)], shine = 0.05, name = "Ceiling" })
			end
		end
	end
end

--- The columns between the rooms. Each has the number of the next room on it, for those who come and for those who go back, and lamps.
local function columns(parent: Instance)
	local m = model("Columns", parent)
	local box, rooms = boxes(m), LobbyModel.ROOMS / 2
	local lamp, steel = { color = WARM, material = Enum.Material.Neon, name = "Lamp" }, { color = MID, name = "Bracket" }
	for _, s in { -1, 1 } do
		for k = 0, rooms do
			local x, z = s * (HALF - 2), FIRST - WIDE * k
			local top = ceiling(x)
			box(2.4, top, 2.6, x, top / 2, z, { color = STONE, solid = true, shadow = true, name = "Column" })
			box(2.7, 0.6, 2.9, x, 0.3, z, { color = METAL, material = Enum.Material.Metal, solid = true, name = "Foot" })
			for _, to in { 1, -1 } do -- towards those who arrive, and towards the window
				local n = if to == 1 then k + 1 else k
				box(1.6, 9.4, 0.12, x, 19, z + to * 1.3, { color = Color3.fromRGB(104, 103, 98), name = "Slot" })
				if n >= 1 and n <= rooms then
					local plate = Kit.box(m, Vector3.new(2.6, 3.4, 0.04), at(x, 20.4, z + to * 1.38) * CFrame.Angles(0, if to == 1 then math.pi else 0, 0), { color = SIGNAL, clear = 1, name = "Number" })
					TowerModel.words(plate, Enum.NormalId.Front, tostring(if s < 0 then n else n + rooms), SIGNAL, 130, 170, true)
				end
				box(2.2, 0.3, 0.5, x, 12.2, z + to * 1.5, steel)
				for _, e in { -0.65, 0.65 } do
					box(0.8, 0.8, 0.3, x + e, 12.9, z + to * 1.6, lamp)
				end
			end
			local arm = box(0.5, 0.3, 2.2, x - s * 1.4, 12.2, z, steel)
			for _, e in { -0.65, 0.65 } do
				box(0.3, 0.8, 0.8, x - s * 1.5, 12.9, z + e, lamp)
			end
			if k % 2 == 0 then
				light(arm, Color3.fromRGB(255, 238, 208), 0.45, 40)
			end
		end
	end
end

--- Over the rooms on both sides: a gallery with a white front, a railing of glass and plants, and behind it windows that lean outwards.
local function galleries(parent: Instance)
	local m = model("Galleries", parent)
	local box, dice = boxes(m), Random.new(8)
	local foot, low, bays = HALF + 6.2, TALL + 0.9, 10
	local high, lean = math.sqrt((WING - foot) ^ 2 + (EAVES - low) ^ 2), math.atan2(WING - foot, EAVES - low)
	local steel, gap = { color = Color3.fromRGB(178, 188, 194), material = Enum.Material.Metal, name = "Brace" }, LONG - (WIDE * LobbyModel.ROOMS / 2 - FIRST)
	for _, s in { -1, 1 } do
		box(0.8, 2.6, 2 * LONG, s * (HALF + 0.1), TALL + 1.1, 0, { color = WHITE, solid = true, name = "Front" })
		box(0.12, 1.8, 2 * LONG, s * (HALF + 0.1), TALL + 3.3, 0, { color = PANE.color, clear = 0.8, shine = 0.03, name = "Railing" })
		Kit.rod(m, 0.2, at(s * (HALF + 0.1), TALL + 4.3, -LONG).Position, at(s * (HALF + 0.1), TALL + 4.3, LONG).Position, { color = LIGHT, material = Enum.Material.Metal, name = "Rail" })
		box(6.4, 0.4, 2 * LONG, s * (HALF + 3.4), TALL + 0.7, 0, { color = STONE, name = "Gallery" })
		box(1.3, 2.5, 2 * LONG - 1, s * (HALF + 1.7), TALL + 2.1, 0, { color = Color3.fromRGB(66, 104, 52), material = Enum.Material.LeafyGrass, name = "Hedge" })
		for i = 0, 27 do
			local size = Vector3.new(1.1 + dice:NextNumber(), 0.9 + dice:NextNumber() * 1.3, 1.2 + dice:NextNumber() * 1.2)
			Kit.box(m, size, at(s * (HALF + 1.6 + dice:NextNumber() * 0.6), TALL + 3.3, -LONG + 2 + i * 3.35 + dice:NextNumber()) * CFrame.Angles(dice:NextNumber(-0.4, 0.4), dice:NextNumber(0, 3), dice:NextNumber(-0.4, 0.4)), { color = Color3.fromRGB(56 + dice:NextInteger(0, 44), 104 + dice:NextInteger(0, 32), 48), material = Enum.Material.LeafyGrass, name = "Bush" })
		end
		local pane = at(s * (foot + WING) / 2, (low + EAVES) / 2, 0) * CFrame.Angles(0, 0, -s * lean)
		local long = 2 * LONG / bays
		for i = 0, bays do
			local z = -LONG + i * long
			Kit.box(m, Vector3.new(0.3, high, 0.35), pane + (at(0, 0, z).Position - at(0, 0, 0).Position), { color = WHITE, name = "Post" })
			if i < bays then
				Kit.box(m, Vector3.new(0.14, high, long), pane + (at(0, 0, z + long / 2).Position - at(0, 0, 0).Position), PANE)
				local a, b = if i % 2 == 0 then z else z + long, if i % 2 == 0 then z + long else z
				Kit.rod(m, 0.16, at(s * foot, low, a).Position, at(s * WING, EAVES, b).Position, steel)
			end
		end
		for _, k in { -1 / 6, 1 / 6 } do
			Kit.box(m, Vector3.new(0.2, 0.2, 2 * LONG), pane * CFrame.new(0, k * high, 0), { color = WHITE, name = "Post" })
		end
		-- The strip of light below the edge of the ceiling.
		box(0.6, 0.3, 2 * LONG, s * (WING - 0.9), EAVES - 0.25, 0, { color = Color3.fromRGB(176, 168, 152), material = Enum.Material.Neon, name = "Lamp" })
		-- The roof over the rooms, and the ends of the hall that have none.
		box(DEEP - 5, 0.4, 2 * LONG, s * (HALF + DEEP / 2 + 3.5), TALL + 1.1, 0, { color = LIGHT, shadow = true, name = "Flat" })
		box(0.16, TALL, gap, s * HALF, TALL / 2, -LONG + gap / 2, PANE)
		box(0.9, 0.5, gap, s * HALF, 0.25, -LONG + gap / 2, { color = DARK, solid = true, name = "Sill" })
		Kit.rod(m, 0.22, at(s * (HALF - 0.8), 3.4, -LONG).Position, at(s * (HALF - 0.8), 3.4, -LONG + gap).Position, { color = LIGHT, material = Enum.Material.Metal, name = "Rail" })
		box(0.7, TALL, LONG - FIRST, s * HALF, TALL / 2, (LONG + FIRST) / 2, { color = WHITE, solid = true, name = "Wall" })
	end
end

--- The window at the end, as high as the arch. Nothing stands in the middle of it, where the control tower is.
local function window(parent: Instance)
	local m = model("Window", parent)
	local box = boxes(m)
	local edges = { -WING, -HALF, -22.5, -13.5, -4.5, 4.5, 13.5, 22.5, HALF, WING }
	for i = 1, #edges - 1 do
		local a, b = edges[i], edges[i + 1]
		local low, top = if math.abs(a + b) / 2 > HALF then TALL else 0, if a * b < 0 then CROWN else ceiling(math.min(math.abs(a), math.abs(b)))
		box(b - a, top - low, 0.16, (a + b) / 2, (top + low) / 2, -LONG, PANE)
		if i > 1 then
			box(0.36, ceiling(a), 0.7, a, ceiling(a) / 2, -LONG, { color = WHITE, solid = math.abs(a) == HALF, name = "Post" })
		end
	end
	box(2 * HALF, 0.25, 0.5, 0, 7.5, -LONG, { color = WHITE, name = "Post" })
	box(66, 0.25, 0.5, 0, 22.4, -LONG, { color = WHITE, name = "Post" })
	box(2 * HALF, 0.5, 0.9, 0, 0.25, -LONG, { color = DARK, solid = true, name = "Sill" })
	Kit.rod(m, 0.22, at(-HALF, 3.4, -LONG + 0.8).Position, at(HALF, 3.4, -LONG + 0.8).Position, { color = LIGHT, material = Enum.Material.Metal, name = "Rail" })
end

--- The wall behind those who arrive: plants from top to bottom, a welcome, and the best crews.
local function arrivals(parent: Instance)
	local m = model("Arrivals", parent)
	local box, dice = boxes(m), Random.new(21)
	box(2 * WING + 2, CROWN + 1.5, 0.8, 0, (CROWN + 1.5) / 2, LONG + 0.4, { color = WHITE, solid = true, shadow = true, name = "Wall" })
	local leafy = Enum.Material.LeafyGrass
	local green = { color = Color3.fromRGB(98, 150, 80), material = leafy, name = "Plants" }
	-- Its top follows the arch: half its width, and from where to where that part goes. What is left at the sides is cut slanting.
	for _, v in { { HALF, 0, 24.6 }, { 18, 24.6, 27.7 }, { 9, 27.7, 29.5 } } do
		box(2 * v[1], v[3] - v[2], 0.4, 0, (v[2] + v[3]) / 2, LONG - 0.2, green)
		for _, s in if v[2] > 0 then { -1, 1 } else {} do
			Kit.wedge(m, Vector3.new(0.4, v[3] - v[2], 9), at(s * (v[1] + 4.5), (v[2] + v[3]) / 2, LONG - 0.2) * CFrame.fromMatrix(Vector3.zero, Vector3.new(0, 0, s), Vector3.yAxis, Vector3.new(-s, 0, 0)), green)
		end
	end
	-- They grow in patches of one kind, with larger plants here and there, and leave out the board and the words.
	local kinds = { Color3.fromRGB(122, 184, 92), Color3.fromRGB(168, 206, 104), Color3.fromRGB(78, 132, 70), Color3.fromRGB(206, 216, 132), Color3.fromRGB(214, 128, 122), Color3.fromRGB(104, 164, 88) }
	local function free(x: number, y: number, more: number): boolean
		return y < ceiling(x) - 1.4 and not (math.abs(x) < 18.6 + more and y > 3.3 - more and y < 19.6 + more) and not (math.abs(x) < 16.6 + more and y >= 19 and y < 24 + more)
	end
	for _ = 1, 230 do
		local x, y = dice:NextNumber(-HALF + 1, HALF - 1), dice:NextNumber(0.8, CROWN - 2)
		if free(x, y, 0.8) then
			local kind, across = math.floor(math.noise(x * 0.17, y * 0.21, 3.7) * 9 + 3.5) % #kinds + 1, 1.3 + dice:NextNumber() * 1.7
			local clump = Kit.post(m, across, 0.5, Vector3.zero, { color = kinds[kind], material = leafy, name = "Plants" })
			clump.CFrame = at(x, y, LONG - 0.4 - dice:NextNumber() * 0.35) * CFrame.Angles(dice:NextNumber(-0.3, 0.3), math.pi / 2 + dice:NextNumber(-0.3, 0.3), 0)
		end
	end
	for _ = 1, 130 do
		local x, y = dice:NextNumber(-HALF + 1.6, HALF - 1.6), dice:NextNumber(1, CROWN - 3)
		if free(x, y, 1.4) then
			local color, turn, long = kinds[dice:NextInteger(1, #kinds)]:Lerp(Color3.fromRGB(30, 60, 30), 0.35), dice:NextNumber(0, 6), 0.9 + dice:NextNumber() * 0.7
			for i = 0, 6 do
				Kit.box(m, Vector3.new(0.3, long, 0.06), at(x, y, LONG - 0.95) * CFrame.Angles(0, 0, turn + i * 2 * math.pi / 7) * CFrame.Angles(0.5, 0, 0) * CFrame.new(0, long / 2, 0), { color = color, name = "Leaf" })
			end
		end
	end
	for _, x in { -15, 15 } do
		light(box(1.6, 0.25, 0.6, x, ceiling(x) - 0.6, LONG - 7, { color = WARM, material = Enum.Material.Neon, name = "Lamp" }), Color3.fromRGB(255, 242, 216), 0.9, 26)
	end
	local words = Kit.box(m, Vector3.new(34, 3.4, 0.1), at(0, 22.2, LONG - 0.9), { color = WHITE, clear = 1, name = "Welcome" })
	TowerModel.words(words, Enum.NormalId.Front, "Welcome to Terminal 3 CGK", Color3.fromRGB(255, 255, 255), 1360, 136, true)
	-- The best crews. What is on the board is put there by Signs.luau, as on the one that hangs in the hall.
	local best = Kit.box(m, Vector3.new(36, 15, 0.3), at(0, 11.4, LONG - 0.95), { color = SCREEN, solid = true, name = "Best" })
	best:SetAttribute("Best", true)
	Kit.box(m, Vector3.new(36.8, 15.8, 0.2), at(0, 11.4, LONG - 0.8), { color = DARK, name = "Frame" })
end

--- What hangs in the hall: what the crew rooms are doing, and a sign that shows the way, yellow on black like all of them at this airport.
local function boards(parent: Instance)
	local m = model("Boards", parent)
	local box = boxes(m)
	local hung = at(0, 19.2, 4) * CFrame.Angles(0, math.pi, 0) * CFrame.Angles(math.rad(-8), 0, 0)
	local board = Kit.box(m, Vector3.new(44, 7, 0.4), hung, { color = SCREEN, solid = true, name = "Departures" })
	board:SetAttribute("Board", true)
	Kit.box(m, Vector3.new(44.8, 7.8, 0.3), hung * CFrame.new(0, 0, 0.2), { color = DARK, name = "Frame" })
	local rod = { color = METAL, material = Enum.Material.Metal, name = "Rod" }
	for _, x in { -16, 16 } do
		box(0.2, ceiling(x) - 22.6, 0.2, x, (ceiling(x) + 22.6) / 2, 4.4, rod)
	end
	local first = LobbyModel.ROOMS / 2
	for _, to in { 1, -1 } do
		-- Whoever walks back has the other rooms on their left.
		local left, right = `1 – {first}`, `{first + 1} – {2 * first}`
		if to == -1 then
			left, right = right, left
		end
		local sign = Kit.box(m, Vector3.new(30, 2.3, 0.2), at(0, 14.15, 4 + to * 0.12) * CFrame.Angles(0, if to == 1 then math.pi else 0, 0), { color = Color3.fromRGB(20, 20, 22), name = "Way" })
		local words = TowerModel.words(sign, Enum.NormalId.Front, `←  {left}      Crew rooms      {right}  →`, SIGNAL, 1200, 100, true)
		words.FontFace = Font.fromEnum(Enum.Font.GothamMedium)
	end
end

--- A palm in a pot.
local function palm(m: Model, foot: Vector3, tall: number, turn: number)
	Kit.post(m, 2.5, 1.7, foot, { color = Color3.fromRGB(150, 84, 58), solid = true, name = "Pot" })
	local top = foot + Vector3.new(math.cos(turn) * 0.7, tall, math.sin(turn) * 0.7)
	Kit.rod(m, 0.4, foot + Vector3.new(0, 1.5, 0), top, { color = Color3.fromRGB(116, 96, 70), name = "Trunk" })
	for i = 0, 8 do
		local look = { color = Color3.fromRGB(60, 112 + i % 3 * 14, 50), name = "Leaf" }
		local from = CFrame.new(top) * CFrame.Angles(0, turn + i / 9 * 2 * math.pi, 0) * CFrame.Angles(0.55 - i % 2 * 0.35, 0, 0)
		Kit.box(m, Vector3.new(0.62, 0.06, 2.1), from * CFrame.new(0, 0, -1), look)
		Kit.box(m, Vector3.new(0.5, 0.06, 2), from * CFrame.new(0, 0, -2.05) * CFrame.Angles(-0.75, 0, 0) * CFrame.new(0, 0, -0.95), look)
	end
end

--- Rows of seats at the window, and palms in the corners.
local function furniture(parent: Instance)
	local m = model("Furniture", parent)
	local steel, seat = { color = METAL, material = Enum.Material.Metal }, { color = Color3.fromRGB(198, 200, 198), shine = 0.08, solid = true }
	for _, x in { -13, 13 } do
		local row = at(x, 0, -LONG + 11)
		Kit.box(m, Vector3.new(12, 0.25, 0.4), row * CFrame.new(0, 1.3, 0), steel)
		for _, s in { -5, 5 } do
			Kit.box(m, Vector3.new(0.3, 1.3, 1.8), row * CFrame.new(s, 0.65, 0), steel)
		end
		for i = -2, 2 do
			Kit.box(m, Vector3.new(2.1, 0.2, 2), row * CFrame.new(i * 2.4, 1.6, 0), seat)
			Kit.box(m, Vector3.new(2.1, 2.2, 0.2), row * CFrame.new(i * 2.4, 2.8, 1) * CFrame.Angles(math.rad(12), 0, 0), seat)
		end
		for i = -3, 2 do
			Kit.box(m, Vector3.new(0.14, 0.9, 1.7), row * CFrame.new(i * 2.4 + 1.2, 2.1, 0.1), steel)
		end
	end
	for i, p in { { -22.4, -LONG + 4 }, { 22.4, -LONG + 4 }, { -22.6, LONG - 2.6 }, { 22.6, LONG - 2.6 } } do
		palm(m, at(p[1], 0, p[2]).Position, 5.4 + i % 2 * 0.8, i * 1.7)
	end
end

--- One of the three spots: where one stands to claim the desk, and the desk itself with its name.
local function spot(m: Model, door: CFrame, d)
	local x, dim = SIDE[d.id], d.color:Lerp(Color3.new(), 0.35)
	local ring = Kit.post(m, 2 * NEAR, 0.05, (door * CFrame.new(x, 0, -SPOT)).Position, { color = dim, material = Enum.Material.Neon, name = "Spot" })
	ring:SetAttribute("Desk", d.id)
	Kit.post(m, 2 * NEAR - 0.7, 0.08, (door * CFrame.new(x, 0, -SPOT)).Position, { color = Color3.fromRGB(46, 52, 60), material = Enum.Material.Fabric, name = "Mat" })
	local desk = door * CFrame.new(x, 0, -SPOT - 5)
	Kit.box(m, Vector3.new(5.2, 0.3, 2.4), desk * CFrame.new(0, 2.95, 0), { color = Color3.fromRGB(56, 62, 70), solid = true, name = "Desk" })
	Kit.box(m, Vector3.new(5, 2.8, 0.4), desk * CFrame.new(0, 1.4, 0.4), { color = DARK, solid = true, name = "Desk" })
	Kit.box(m, Vector3.new(5.22, 0.1, 0.08), desk * CFrame.new(0, 2.92, 1.2), { color = dim, material = Enum.Material.Neon, name = "Strip" })
	Kit.box(m, Vector3.new(0.6, 0.8, 0.3), desk * CFrame.new(0, 3.4, -0.4), { color = METAL, name = "Foot" })
	local face = desk * CFrame.new(0, 4.6, -0.3) * CFrame.Angles(math.rad(-8), 0, 0)
	Kit.box(m, Vector3.new(4, 2, 0.24), face, { color = Color3.fromRGB(22, 24, 28), name = "Case" })
	local screen = Kit.box(m, Vector3.new(3.8, 1.8, 0.06), face * CFrame.new(0, 0, 0.13) * CFrame.Angles(0, math.pi, 0), { color = SCREEN, name = "Screen" })
	TowerModel.words(screen, Enum.NormalId.Front, d.title, d.color, 380, 180, true)
end

--- A panel like the ones over the check-in desks: a pattern from batik cloth, cut into wood with light behind it.
local function batik(m: Model, at: CFrame, w: number, h: number)
	Kit.box(m, Vector3.new(w + 0.3, h + 0.3, 0.08), at, { color = Color3.fromRGB(48, 30, 24), name = "Batik" })
	Kit.box(m, Vector3.new(w, h, 0.06), at * CFrame.new(0, 0, 0.05), { color = Color3.fromRGB(226, 132, 48), material = Enum.Material.Neon, name = "Batik" })
	local bar = { color = Color3.fromRGB(58, 36, 28), name = "Batik" }
	for i = -1, 1 do
		for _, s in { -1, 1 } do
			Kit.box(m, Vector3.new(0.17, h * 1.41, 0.07), at * CFrame.new(i * (w - h) / 2 * 1.5, 0, 0.1) * CFrame.Angles(0, 0, s * math.pi / 4), bar)
		end
	end
	for i = -1, 1, 2 do
		Kit.box(m, Vector3.new(0.17, h, 0.08), at * CFrame.new(i * (w / 2 - 0.08), 0, 0.1), bar)
	end
end

local function crewRoom(parent: Instance, n: number)
	local m = model(`Room {n}`, parent)
	m:SetAttribute("Room", n)
	local door = LobbyModel.room(n)
	--- To the right of the door as one comes in, up, and into the room.
	local function box(w: number, h: number, d: number, x: number, y: number, deep: number, look): Part
		return Kit.box(m, Vector3.new(w, h, d), door * CFrame.new(x, y, -deep), look)
	end
	-- The front: glass on both sides of the door, which is two leaves that slide apart (see Doors.luau).
	local side = (WIDE - DOOR) / 2
	for _, s in { -1, 1 } do
		local x = s * (DOOR + side) / 2
		box(side, 0.8, 0.5, x, 0.4, 0, { color = DARK, solid = true, name = "Sill" })
		box(side, LINTEL - 0.8, 0.16, x, (LINTEL + 0.8) / 2, 0, PANE)
		box(0.4, LINTEL, 0.7, s * (DOOR / 2 + 0.2), LINTEL / 2, 0, { color = METAL, material = Enum.Material.Metal, solid = true, name = "Post" })
		box(0.14, LINTEL, 0.14, s * (DOOR / 2 + 0.2), LINTEL / 2, -0.4, { color = MID, material = Enum.Material.Neon, name = "Light" })
		box(DOOR / 2, LINTEL - 0.1, 0.14, s * DOOR / 4, LINTEL / 2, 0.3, { color = Color3.fromRGB(172, 204, 210), clear = 0.86, shine = 0.05, solid = true, name = "Door" }):SetAttribute("Side", s)
	end
	box(DOOR + 0.54, 0.14, 0.14, 0, LINTEL + 0.05, -0.4, { color = MID, material = Enum.Material.Neon, name = "Light" })
	box(WIDE, TALL - LINTEL, 0.6, 0, (TALL + LINTEL) / 2, 0, { color = BROWN, solid = true, name = "Lintel" })
	batik(m, door * CFrame.new(-7.6, (TALL + LINTEL) / 2 + 0.05, 0.32), 2.9, 2.2)
	batik(m, door * CFrame.new(7.6, (TALL + LINTEL) / 2 + 0.05, 0.32), 2.9, 2.2)
	-- The sign over the door and the board on the far wall. The words are put on them by Signs.luau.
	local sign = Kit.box(m, Vector3.new(11.6, 2.7, 0.2), door * CFrame.new(0, (TALL + LINTEL) / 2 + 0.05, 0.42) * CFrame.Angles(0, math.pi, 0), { color = SCREEN, solid = true, name = "Sign" })
	sign:SetAttribute("Sign", n)
	local board = Kit.box(m, Vector3.new(16, 5, 0.2), door * CFrame.new(0, 8.7, -DEEP + 0.5) * CFrame.Angles(0, math.pi, 0), { color = SCREEN, name = "Board" })
	board:SetAttribute("Brief", n)
	Kit.paint(m, tostring(n), 5, 5, door * CFrame.new(-4.6, 0.04, 4), YELLOW)
	-- Inside.
	box(WIDE, 1, DEEP, 0, -0.5, DEEP / 2, { color = Color3.fromRGB(92, 104, 124), material = Enum.Material.Fabric, solid = true, name = "Floor" })
	box(WIDE, 0.6, DEEP, 0, TALL + 0.3, DEEP / 2, { color = WHITE, solid = true, name = "Ceiling" })
	box(WIDE, TALL, 0.5, 0, TALL / 2, DEEP + 0.25, { color = MID, solid = true, name = "Wall" })
	for _, s in { -1, 1 } do
		box(0.25, TALL, DEEP, s * (WIDE / 2 - 0.12), TALL / 2, DEEP / 2, { color = WHITE, solid = true, name = "Wall" })
		box(0.1, 0.4, DEEP - 0.5, s * (WIDE / 2 - 0.3), 3.2, DEEP / 2, { color = WOOD, material = Enum.Material.Wood, name = "Trim" })
	end
	local lamp = box(13, 0.12, 1, 0, TALL - 0.06, 9, { color = Color3.fromRGB(255, 246, 228), material = Enum.Material.Neon, name = "Lamp" })
	light(lamp, Color3.fromRGB(255, 240, 214), 0.5, 26)
	for _, d in TowerModel.DESKS do
		spot(m, door, d)
	end
end

--- What carries it all, down to the ground.
local function outside(parent: Instance)
	local m = model("Outside", parent)
	local w, d = 2 * (HALF + DEEP) + 2, 2 * LONG
	local function box(size: Vector3, y: number, look)
		return Kit.box(m, size, at(0, y - LobbyModel.FLOOR, 0), look)
	end
	box(Vector3.new(w - 8, LobbyModel.FLOOR - 1, d - 8), (LobbyModel.FLOOR - 1) / 2, { color = Color3.fromRGB(176, 180, 182), shadow = true })
	for k = 0, 2 do
		box(Vector3.new(w - 7.4, 5, d - 7.4), 6 + k * 10, { color = Color3.fromRGB(58, 84, 104), material = Enum.Material.Glass, shine = 0.1 })
	end
end

function LobbyModel.build(): Model
	local all = Instance.new("Model")
	all.Name = "Terminal"
	ground(all)
	roof(all)
	columns(all)
	galleries(all)
	window(all)
	arrivals(all)
	boards(all)
	furniture(all)
	for n = 1, LobbyModel.ROOMS do
		crewRoom(all, n)
	end
	outside(all)
	-- Several places to arrive at, so that nobody lands on someone else's head.
	for i = 0, 9 do
		local spawn = Instance.new("SpawnLocation")
		spawn.Name = "Spawn"
		spawn.Size = Vector3.new(4, 0.2, 4)
		spawn.CFrame = at((i % 5 - 2) * 5, 0.1, if i < 5 then 25 else 31)
		spawn.Transparency = 1
		spawn.Anchored, spawn.CanCollide, spawn.CanTouch, spawn.CanQuery = true, false, false, false
		spawn.Duration, spawn.Neutral = 0, true
		spawn.Parent = all
	end
	return all
end

return LobbyModel
