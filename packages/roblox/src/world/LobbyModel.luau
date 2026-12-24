--!nocheck
-- The lobby: a hall of the terminal at Jakarta with the crew rooms on both sides. Through the window at its end one sees the control tower
-- that the crews go to. The floor is marked like an apron: yellow lines lead from the middle into each room, as they lead aircraft to their gates.

local Kit = require(script.Parent.Kit)
local TowerModel = require(script.Parent.TowerModel)

local LobbyModel = {}
--- How many crew rooms there are, half of them on each side, and the height of the floor over the airport.
LobbyModel.ROOMS, LobbyModel.FLOOR = 8, 36
--- The hall: half its width, half its length, and its height. The window is at its north end, as the plan has it before it is turned.
local HALF, LONG, HIGH = 27, 47, 24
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
local YELLOW = Color3.fromRGB(226, 178, 44)
--- Not the material called glass: Roblox does not show labels through that.
local PANE = { color = Color3.fromRGB(172, 204, 210), clear = 0.94, shine = 0.03, solid = true, name = "Glass" }

--- A place in the hall: to the right of its middle line, up, and back from its middle, looking at the window.
local function at(x: number, y: number, z: number): CFrame
	return AT * CFrame.new(x, y, z)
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

local function hall(parent: Instance)
	local m = model("Hall", parent)
	local function box(w: number, h: number, d: number, x: number, y: number, z: number, look): Part
		return Kit.box(m, Vector3.new(w, h, d), at(x, y, z), look)
	end
	box(2 * HALF, 1, 2 * LONG, 0, -0.5, 0, { color = Color3.fromRGB(112, 116, 120), material = Enum.Material.Concrete, solid = true, name = "Floor" })
	box(2 * HALF + 2, 0.8, 2 * LONG + 2, 0, HIGH + 0.4, 0, { color = Color3.fromRGB(96, 98, 100), solid = true, shadow = true, name = "Ceiling" })
	-- Under the ceiling, wood across the hall and lamps between.
	for i = 0, 11 do
		local z = -LONG + 1.5 + i * 8
		box(2 * HALF, 1.1, 0.8, 0, HIGH - 0.55, z, { color = WOOD, material = Enum.Material.Wood, name = "Beam" })
		if i < 11 then
			local lamp = box(30, 0.12, 0.7, 0, HIGH - 0.06, z + 4, { color = Color3.fromRGB(255, 246, 228), material = Enum.Material.Neon, name = "Lamp" })
			if i % 3 == 2 then
				light(lamp, Color3.fromRGB(255, 240, 214), 0.35, 46)
			end
		end
	end
	-- The window, and the glass that goes on round the corner.
	for i = 0, 5 do
		local x = -HALF + 4.5 + i * 9
		Kit.box(m, Vector3.new(9, HIGH, 0.16), at(x, HIGH / 2, -LONG), PANE)
		if i > 0 then
			box(0.4, HIGH, 0.7, x - 4.5, HIGH / 2, -LONG, { color = LIGHT, material = Enum.Material.Metal, name = "Post" })
		end
	end
	box(2 * HALF, 0.5, 0.9, 0, 0.25, -LONG, { color = DARK, solid = true, name = "Sill" })
	local rail = { color = LIGHT, material = Enum.Material.Metal, name = "Rail" }
	Kit.rod(m, 0.22, at(-HALF, 3.4, -LONG + 0.8).Position, at(HALF, 3.4, -LONG + 0.8).Position, rail)
	local gap = LONG - (WIDE * LobbyModel.ROOMS / 2 - FIRST)
	for _, s in { -1, 1 } do
		box(0.16, HIGH, gap, s * HALF, HIGH / 2, -LONG + gap / 2, PANE)
		box(0.9, 0.5, gap, s * HALF, 0.25, -LONG + gap / 2, { color = DARK, solid = true, name = "Sill" })
		box(0.8, HIGH, 0.8, s * HALF, HIGH / 2, -LONG, { color = LIGHT, material = Enum.Material.Metal, solid = true, name = "Post" })
		Kit.rod(m, 0.22, at(s * (HALF - 0.8), 3.4, -LONG).Position, at(s * (HALF - 0.8), 3.4, -LONG + gap).Position, rail)
		-- Over the rooms, where the light comes in, and the rest of the wall behind the last one.
		box(0.16, HIGH - TALL, 2 * LONG - gap, s * HALF, (HIGH + TALL) / 2, gap / 2, PANE)
		for i = 0, 10 do
			box(0.7, HIGH - TALL, 0.4, s * HALF, (HIGH + TALL) / 2, LONG - 5.5 - i * 8, { color = LIGHT, material = Enum.Material.Metal, name = "Post" })
		end
		box(0.7, TALL, LONG - FIRST, s * HALF, TALL / 2, (LONG + FIRST) / 2, { color = LIGHT, solid = true, name = "Wall" })
		box(1, 0.7, 2 * LONG - gap, s * (HALF - 0.1), TALL + 0.35, gap / 2, { color = WOOD, material = Enum.Material.Wood, solid = true, name = "Trim" })
	end
	-- The wall behind those who arrive.
	box(2 * HALF, HIGH, 0.8, 0, HIGH / 2, LONG, { color = MID, solid = true, name = "Wall" })
	for i = -8, 8 do
		box(0.5, HIGH - 1.2, 0.3, i * 3.2, HIGH / 2 - 0.6, LONG - 0.5, { color = WOOD, material = Enum.Material.Wood, name = "Slat" })
	end
	-- On it, the best crews. The words are put on it by Signs.luau, as on the board that hangs in the hall.
	local best = Kit.box(m, Vector3.new(36, 15, 0.3), at(0, 11.4, LONG - 0.95), { color = SCREEN, solid = true, name = "Best" })
	best:SetAttribute("Best", true)
	Kit.box(m, Vector3.new(36.8, 15.8, 0.2), at(0, 11.4, LONG - 0.8), { color = DARK, name = "Frame" })
	-- What the crew rooms are doing, over everyone's heads.
	local hung = at(0, 19.2, 4) * CFrame.Angles(0, math.pi, 0) * CFrame.Angles(math.rad(-8), 0, 0)
	local board = Kit.box(m, Vector3.new(44, 7, 0.4), hung, { color = SCREEN, solid = true, name = "Departures" })
	board:SetAttribute("Board", true)
	Kit.box(m, Vector3.new(44.8, 7.8, 0.3), hung * CFrame.new(0, 0, 0.2), { color = DARK, name = "Frame" })
	for _, x in { -16, 16 } do
		box(0.2, 2.6, 0.2, x, HIGH - 1.2, 4.4, { color = METAL, material = Enum.Material.Metal, name = "Rod" })
	end
	-- The lines on the floor.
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

--- Rows of seats at the window, and plants between the doors.
local function furniture(parent: Instance)
	local m = model("Furniture", parent)
	local grey, blue = { color = METAL, material = Enum.Material.Metal }, { color = Color3.fromRGB(58, 82, 106), material = Enum.Material.Fabric, solid = true }
	for _, x in { -13, 13 } do
		local row = at(x, 0, -LONG + 11)
		Kit.box(m, Vector3.new(12, 0.25, 0.4), row * CFrame.new(0, 1.3, 0), grey)
		for _, s in { -5, 5 } do
			Kit.box(m, Vector3.new(0.3, 1.3, 1.8), row * CFrame.new(s, 0.65, 0), grey)
		end
		for i = -2, 2 do
			Kit.box(m, Vector3.new(2.1, 0.3, 2), row * CFrame.new(i * 2.4, 1.6, 0), blue)
			Kit.box(m, Vector3.new(2.1, 2.2, 0.3), row * CFrame.new(i * 2.4, 2.8, 1) * CFrame.Angles(math.rad(12), 0, 0), blue)
		end
	end
	for _, s in { -1, 1 } do
		for k = 0, LobbyModel.ROOMS / 2 do
			local foot = at(s * (HALF - 1.7), 0, FIRST - WIDE * k).Position
			Kit.post(m, 1.8, 1.8, foot, { color = Color3.fromRGB(176, 174, 166), solid = true, name = "Pot" })
			for i = 0, 6 do
				local lean = CFrame.new(foot + Vector3.new(0, 1.8, 0)) * CFrame.Angles(0, i * 0.9 + k, 0) * CFrame.Angles(0.3 + (i % 3) * 0.18, 0, 0)
				Kit.box(m, Vector3.new(0.8, 3.2 + (i % 2) * 0.9, 0.08), lean * CFrame.new(0, 1.6, 0), { color = Color3.fromRGB(38, 74 + (i % 3) * 10, 42), name = "Leaf" })
			end
		end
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
	box(WIDE, TALL - LINTEL, 0.6, 0, (TALL + LINTEL) / 2, 0, { color = DARK, solid = true, name = "Lintel" })
	-- The sign over the door and the board on the far wall. The words are put on them by Signs.luau.
	local sign = Kit.box(m, Vector3.new(11.6, 2.7, 0.2), door * CFrame.new(0, (TALL + LINTEL) / 2 + 0.05, 0.42) * CFrame.Angles(0, math.pi, 0), { color = SCREEN, solid = true, name = "Sign" })
	sign:SetAttribute("Sign", n)
	local board = Kit.box(m, Vector3.new(16, 5, 0.2), door * CFrame.new(0, 8.7, -DEEP + 0.5) * CFrame.Angles(0, math.pi, 0), { color = SCREEN, name = "Board" })
	board:SetAttribute("Brief", n)
	Kit.paint(m, tostring(n), 5, 5, door * CFrame.new(-4.6, 0.04, 4), YELLOW)
	-- Inside.
	box(WIDE, 1, DEEP, 0, -0.5, DEEP / 2, { color = Color3.fromRGB(66, 72, 80), material = Enum.Material.Fabric, solid = true, name = "Floor" })
	box(WIDE, 0.6, DEEP, 0, TALL + 0.3, DEEP / 2, { color = LIGHT, solid = true, name = "Ceiling" })
	box(WIDE, TALL, 0.5, 0, TALL / 2, DEEP + 0.25, { color = MID, solid = true, name = "Wall" })
	for _, s in { -1, 1 } do
		box(0.25, TALL, DEEP, s * (WIDE / 2 - 0.12), TALL / 2, DEEP / 2, { color = LIGHT, solid = true, name = "Wall" })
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
	box(Vector3.new(w + 6, 0.8, d + 6), LobbyModel.FLOOR + HIGH + 1.4, { color = Color3.fromRGB(222, 226, 228), shadow = true })
end

function LobbyModel.build(): Model
	local all = Instance.new("Model")
	all.Name = "Terminal"
	hall(all)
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
