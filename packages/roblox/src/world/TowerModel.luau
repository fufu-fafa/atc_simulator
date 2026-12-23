--!nocheck
-- The control tower: a shaft, a balcony, and the room at the top with a desk for each position, radar, tower and ground.
-- It stands at the middle of the world. North is away from the players when they come in, and so are the desks.

local Kit = require(script.Parent.Kit)

local TowerModel = {}
--- Height of the floor, how far the windows are from the middle, and how high the room is.
TowerModel.FLOOR, TowerModel.RADIUS, TowerModel.HEIGHT = 84, 22, 11.6
local F, R, H = TowerModel.FLOOR, TowerModel.RADIUS, TowerModel.HEIGHT
local SIDES = 12
local LEAN = 1.9 -- the windows lean outwards, against reflections

local DARK, MID, LIGHT = Color3.fromRGB(38, 42, 48), Color3.fromRGB(74, 80, 88), Color3.fromRGB(206, 210, 212)
local CONCRETE, METAL = Color3.fromRGB(186, 188, 186), Color3.fromRGB(120, 126, 132)
local GLASS = Color3.fromRGB(172, 204, 210)

--- Where each position sits: its angle from north, its colour, and what stands on the sign.
TowerModel.DESKS = {
	{ id = "radar", angle = -64, color = Color3.fromRGB(94, 214, 176), title = "RADAR" },
	{ id = "tower", angle = 0, color = Color3.fromRGB(255, 194, 71), title = "TOWER" },
	{ id = "ground", angle = 64, color = Color3.fromRGB(122, 184, 255), title = "GROUND" },
}

local function out(degrees: number): Vector3
	local a = math.rad(degrees)
	return Vector3.new(math.sin(a), 0, -math.cos(a))
end
--- A place in the room: so far from the middle in this direction, so high above the floor, looking outwards.
local function spot(degrees: number, far: number, up: number): CFrame
	local d = out(degrees)
	local p = d * far + Vector3.new(0, F + up, 0)
	return CFrame.lookAt(p, p + d)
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

local function shaft(parent: Instance)
	local m = model("Shaft", parent)
	Kit.post(m, 19, F - 13, Vector3.zero, { color = CONCRETE, material = Enum.Material.Concrete, shadow = true })
	for k = 0, 5 do
		local d = out(k * 60 + 30)
		Kit.box(m, Vector3.new(1.6, F - 12, 2.4), CFrame.lookAt(d * 9.6, d * 20) + Vector3.new(0, (F - 12) / 2, 0), { color = LIGHT, shadow = true })
	end
	for k = 0, 7 do
		local across = 19 + (k / 7) ^ 1.6 * 32
		Kit.post(m, across, 1.75, Vector3.new(0, F - 14.4 + k * 1.7, 0), { color = if k % 2 == 0 then CONCRETE else LIGHT, shadow = k == 7 })
	end
	-- The building at its foot.
	Kit.box(m, Vector3.new(66, 9, 34), CFrame.new(0, 4.5, 4), { color = LIGHT, shadow = true, solid = true })
	Kit.box(m, Vector3.new(66.6, 3.2, 34.6), CFrame.new(0, 5.6, 4), { color = Color3.fromRGB(58, 84, 104), material = Enum.Material.Glass, shine = 0.1 })
	Kit.box(m, Vector3.new(70, 0.8, 38), CFrame.new(0, 9.4, 4), { color = MID, shadow = true })
end

local function windows(parent: Instance)
	local m = model("Windows", parent)
	local wide = 2 * R * math.tan(math.pi / SIDES)
	local corner, corner2 = R / math.cos(math.pi / SIDES), (R + LEAN) / math.cos(math.pi / SIDES)
	local sill, top = 2.5, H - 0.4
	local lean = math.atan(LEAN / (top - sill))
	for k = 0, SIDES - 1 do
		local a = k * 360 / SIDES
		local door = k == SIDES / 2
		local function pane(x: number, w: number, low: number, high: number)
			local at = spot(a, R + LEAN * ((low + high) / 2 - sill) / (top - sill), (low + high) / 2) * CFrame.new(x, 0, 0) * CFrame.Angles(-lean, 0, 0)
			-- Not the material called glass: Roblox does not show labels and smoke through that.
			Kit.box(m, Vector3.new(w, (high - low) / math.cos(lean), 0.16), at, { color = GLASS, material = Enum.Material.SmoothPlastic, clear = 0.94, shine = 0.03, solid = true, name = "Glass" })
		end
		if door then
			-- The way out to the balcony.
			for _, s in { -1, 1 } do
				Kit.box(m, Vector3.new(wide / 2 - 3, sill, 0.5), spot(a, R, sill / 2) * CFrame.new(s * (wide / 4 + 1.5), 0, 0), { color = DARK, solid = true })
				pane(s * (wide / 4 + 1.6), wide / 2 - 2.9, sill, top)
				Kit.box(m, Vector3.new(0.45, 8.6, 0.7), spot(a, R + 0.3, 4.3) * CFrame.new(s * 3, 0, 0), { color = METAL, material = Enum.Material.Metal, solid = true })
			end
			Kit.box(m, Vector3.new(6.4, 0.5, 0.9), spot(a, R + 0.3, 8.6), { color = METAL, material = Enum.Material.Metal, solid = true })
			pane(0, 6, 8.8, top)
			local sign = Kit.box(m, Vector3.new(3.4, 0.8, 0.2), spot(a, R - 0.35, 9.6), { color = Color3.fromRGB(34, 120, 78), name = "Sign" })
			TowerModel.words(sign, Enum.NormalId.Back, "BALCONY", Color3.new(1, 1, 1), 260, 60)
			TowerModel.words(sign, Enum.NormalId.Front, "CONTROL ROOM", Color3.new(1, 1, 1), 260, 60)
		else
			Kit.box(m, Vector3.new(wide + 0.3, sill, 0.5), spot(a, R, sill / 2), { color = DARK, solid = true })
			Kit.box(m, Vector3.new(wide + 0.1, 0.18, 1.5), spot(a, R - 0.5, sill + 0.05), { color = MID, solid = true, name = "Sill" })
			pane(0, wide + LEAN * 0.27, sill, top)
		end
		-- The posts between the windows, and rails above and below them.
		local c, c2 = out(a + 180 / SIDES) * corner, out(a + 180 / SIDES) * corner2
		Kit.rod(m, 0.42, c + Vector3.new(0, F, 0), c2 + Vector3.new(0, F + H, 0), { color = LIGHT, material = Enum.Material.Metal, solid = true })
		Kit.box(m, Vector3.new(2 * corner2 * math.sin(math.pi / SIDES) + 0.4, 0.9, 0.7), spot(a, R + LEAN, H - 0.1), { color = LIGHT })
	end
end

local function balcony(parent: Instance)
	local m = model("Balcony", parent)
	local far = 30
	for k = 0, SIDES - 1 do
		local a = k * 360 / SIDES
		local wide = 2 * far * math.tan(math.pi / SIDES)
		Kit.box(m, Vector3.new(wide, 0.7, far - R + 1.4), spot(a, (far + R) / 2 - 0.6, -0.36 - (k % 2) * 0.015), { color = CONCRETE, material = Enum.Material.Concrete, solid = true, shadow = true, name = "Deck" })
		local rail = spot(a, far - 0.4, 0)
		for _, y in { 1.2, 2.3, 3.5 } do
			Kit.box(m, Vector3.new(wide, if y > 3 then 0.28 else 0.14, if y > 3 then 0.34 else 0.14), rail * CFrame.new(0, y, 0), { color = LIGHT, material = Enum.Material.Metal, name = "Rail" })
		end
		for x = -1, 1 do
			Kit.box(m, Vector3.new(0.2, 3.5, 0.2), rail * CFrame.new(x * wide / 3, 1.75, 0), { color = METAL, material = Enum.Material.Metal, name = "Rail" })
		end
		-- Nobody falls off, however high they jump.
		local wall = Kit.box(m, Vector3.new(wide, 26, 0.4), rail * CFrame.new(0, 13, 0), { color = LIGHT, clear = 1, solid = true, name = "Fence" })
		wall.CanQuery = false
	end
end

local function room(parent: Instance)
	local m = model("Room", parent)
	local floor = Kit.post(m, 2 * R / math.cos(math.pi / SIDES), 1, Vector3.new(0, F - 1, 0), { color = Color3.fromRGB(66, 72, 80), material = Enum.Material.Fabric, solid = true, name = "Floor" })
	floor.CastShadow = true
	Kit.post(m, 17, 0.06, Vector3.new(0, F, 0), { color = Color3.fromRGB(52, 58, 68), material = Enum.Material.Fabric, name = "Carpet" })
	Kit.post(m, 14, 0.09, Vector3.new(0, F, 0), { color = Color3.fromRGB(74, 86, 100), material = Enum.Material.Fabric, name = "Carpet" })
	Kit.post(m, 2 * (R + LEAN) / math.cos(math.pi / SIDES), 0.5, Vector3.new(0, F + H, 0), { color = Color3.fromRGB(58, 62, 68), solid = true, name = "Ceiling" })
	-- The roof, wider than the room, with a rim.
	Kit.post(m, 56, 1.3, Vector3.new(0, F + H + 0.5, 0), { color = LIGHT, shadow = true, name = "Roof" })
	Kit.post(m, 50, 0.7, Vector3.new(0, F + H + 1.8, 0), { color = MID, name = "Roof" })
	for k = 0, 5 do
		local lamp = Kit.box(m, Vector3.new(5.4, 0.12, 0.7), spot(k * 60 + 30, 12.5, H - 0.06), { color = Color3.fromRGB(255, 246, 228), material = Enum.Material.Neon, name = "Lamp" })
		light(lamp, Color3.fromRGB(255, 240, 214), 0.55, 22)
	end
	-- On the roof: a mast with a red light, and the radar that turns.
	local top = F + H + 2.5
	Kit.post(m, 0.5, 17, Vector3.new(9, top, 6), { color = LIGHT, material = Enum.Material.Metal })
	Kit.post(m, 0.25, 9, Vector3.new(-10, top, 9), { color = LIGHT, material = Enum.Material.Metal })
	Kit.post(m, 0.25, 7, Vector3.new(-12.5, top, 6), { color = LIGHT, material = Enum.Material.Metal })
	local beacon = Kit.ball(m, 1, Vector3.new(9, top + 17.4, 6), { color = Color3.fromRGB(255, 60, 50), material = Enum.Material.Neon, name = "Beacon" })
	light(beacon, Color3.fromRGB(255, 60, 50), 2, 26)
	Kit.post(m, 4.6, 2.4, Vector3.new(0, top, 0), { color = MID })
	Kit.post(m, 1.2, 3, Vector3.new(0, top + 2.4, 0), { color = LIGHT })
	local radar = model("Rotor", m)
	local hub = Kit.box(radar, Vector3.new(1.4, 1, 1.4), CFrame.new(0, top + 5.6, 0), { color = MID, name = "Hub" })
	Kit.box(radar, Vector3.new(11, 2.8, 0.5), CFrame.new(0, top + 6.6, -1.2) * CFrame.Angles(0.25, 0, 0), { color = Color3.fromRGB(214, 96, 60) })
	Kit.box(radar, Vector3.new(10.4, 0.4, 1.4), CFrame.new(0, top + 5.4, -0.6), { color = LIGHT })
	radar.PrimaryPart = hub

	-- Boards over the windows, for the time, the wind and the runways in use.
	for i, a in { 0, -90, 90 } do
		local b = Kit.box(m, Vector3.new(9.6, 1.5, 0.3), spot(a, R + 0.35, H - 1.35) * CFrame.Angles(math.rad(12), math.pi, 0), { color = Color3.fromRGB(16, 20, 24), solid = true, name = "Board" })
		b:SetAttribute("Board", i)
	end
end

--- Words on one side of a part.
function TowerModel.words(part: BasePart, face: Enum.NormalId, text: string, color: Color3, w: number, h: number, glow: boolean?)
	local g = Instance.new("SurfaceGui")
	g.Face = face
	g.SizingMode = Enum.SurfaceGuiSizingMode.FixedSize
	g.CanvasSize = Vector2.new(w, h)
	g.LightInfluence = if glow then 0 else 0.6
	g.Parent = part
	local t = Instance.new("TextLabel")
	t.Size = UDim2.fromScale(1, 1)
	t.BackgroundTransparency = 1
	t.FontFace = Font.fromEnum(Enum.Font.GothamBold)
	t.TextColor3 = color
	t.TextScaled = true
	t.Text = text
	t.Parent = g
	local pad = Instance.new("UIPadding")
	pad.PaddingTop, pad.PaddingBottom = UDim.new(0.14, 0), UDim.new(0.14, 0)
	pad.Parent = t
	return t
end

local function chair(parent: Instance, at: CFrame, id: string)
	local m = model("Chair", parent)
	local black, grey = { color = Color3.fromRGB(34, 36, 40), material = Enum.Material.Fabric, solid = true }, { color = METAL, material = Enum.Material.Metal }
	for k = 0, 4 do
		Kit.box(m, Vector3.new(0.22, 0.16, 1.3), at * CFrame.Angles(0, k * 2 * math.pi / 5, 0) * CFrame.new(0, 0.2, 0.6), grey)
	end
	Kit.post(m, 0.24, 1.6, (at * CFrame.new(0, 0.2, 0)).Position, grey)
	Kit.box(m, Vector3.new(2.2, 0.42, 2.1), at * CFrame.new(0, 1.9, 0), black)
	Kit.box(m, Vector3.new(2.1, 2.9, 0.34), at * CFrame.new(0, 3.5, 1.08) * CFrame.Angles(math.rad(8), 0, 0), black)
	Kit.box(m, Vector3.new(1.3, 0.7, 0.3), at * CFrame.new(0, 5.2, 1.34) * CFrame.Angles(math.rad(8), 0, 0), black)
	for _, s in { -1, 1 } do
		Kit.box(m, Vector3.new(0.24, 0.18, 1.4), at * CFrame.new(s * 1.2, 2.9, 0.1), { color = DARK })
		Kit.box(m, Vector3.new(0.16, 0.9, 0.2), at * CFrame.new(s * 1.2, 2.4, 0.5), { color = DARK })
	end
	local seat = Instance.new("Seat")
	seat.Name = "Seat"
	seat.Size = Vector3.new(2, 0.3, 2)
	seat.CFrame = at * CFrame.new(0, 2.1, 0)
	seat.Transparency = 1
	seat.Anchored = true
	seat.CanTouch = false -- nobody sits down by walking into it: the prompt does that
	seat:SetAttribute("Position", id)
	seat.Parent = m
	return seat
end

local function desk(parent: Instance, d)
	local m = model(d.title:sub(1, 1) .. d.title:sub(2):lower(), parent)
	m:SetAttribute("Position", d.id)
	-- Everything on the desk is placed from here: on the floor in front of the player, who looks along -Z.
	local at = spot(d.angle, 15.4, 0)
	local top, wood = 2.95, { color = Color3.fromRGB(56, 62, 70), solid = true, name = "Desk", shadow = true }
	Kit.box(m, Vector3.new(9.4, 0.32, 3.5), at * CFrame.new(0, top, 0), wood)
	Kit.box(m, Vector3.new(9.4, top - 0.2, 0.4), at * CFrame.new(0, (top - 0.2) / 2, -1.5), { color = DARK, solid = true, name = "Desk" })
	Kit.box(m, Vector3.new(9.42, 0.1, 0.08), at * CFrame.new(0, top - 0.06, 1.76), { color = d.color, material = Enum.Material.Neon, name = "Strip" })
	for _, s in { -1, 1 } do
		local wing = at * CFrame.new(s * 4.6, 0, 0.5) * CFrame.Angles(0, -s * math.rad(34), 0) * CFrame.new(s * 1.75, 0, -0.3)
		Kit.box(m, Vector3.new(3.9, 0.31, 3.1), wing * CFrame.new(0, top - 0.01, 0), wood)
		Kit.box(m, Vector3.new(3.7, top - 0.2, 0.4), wing * CFrame.new(0, (top - 0.2) / 2, -1.2), { color = DARK, solid = true, name = "Desk" })
		Kit.box(m, Vector3.new(3.9, 0.1, 0.08), wing * CFrame.new(0, top - 0.06, 1.56), { color = d.color, material = Enum.Material.Neon, name = "Strip" })
		-- A small screen on each side, with the radio and the weather.
		local small = wing * CFrame.new(0, top + 1.6, -0.55) * CFrame.Angles(math.rad(-8), 0, 0)
		Kit.box(m, Vector3.new(3.5, 2.1, 0.22), small * CFrame.new(0, 0, -0.14), { color = Color3.fromRGB(22, 24, 28), name = "Case" })
		Kit.box(m, Vector3.new(0.5, 1.2, 0.3), wing * CFrame.new(0, top + 0.5, -0.75), { color = METAL, name = "Foot" })
		local side = Kit.box(m, Vector3.new(3.3, 1.9, 0.05), small * CFrame.Angles(0, math.pi, 0), { color = Color3.fromRGB(8, 12, 15), solid = true, name = "Side" })
		side:SetAttribute("Side", if s < 0 then "left" else "right")
	end
	-- The big screen: the game is played on it.
	local face = at * CFrame.new(0, top + 2.72, -1.05) * CFrame.Angles(math.rad(-9), 0, 0)
	Kit.box(m, Vector3.new(8.1, 4.75, 0.3), face * CFrame.new(0, 0, -0.2), { color = Color3.fromRGB(22, 24, 28), solid = true, name = "Case", shadow = true })
	Kit.box(m, Vector3.new(1.4, 0.9, 0.4), at * CFrame.new(0, top + 0.4, -1.25), { color = METAL, name = "Foot" })
	local screen = Kit.box(m, Vector3.new(7.68, 4.32, 0.05), face * CFrame.Angles(0, math.pi, 0), { color = Color3.fromRGB(8, 12, 15), solid = true, name = "Screen" })
	screen:SetAttribute("Position", d.id)
	-- The sign over it, seen from the whole room.
	local sign = Kit.box(m, Vector3.new(3.6, 0.72, 0.16), face * CFrame.new(0, 2.86, -0.1), { color = Color3.fromRGB(18, 21, 25), name = "Sign" })
	TowerModel.words(sign, Enum.NormalId.Back, d.title, d.color, 300, 60, true)

	-- What lies about: keyboard, mouse, microphone, a mug, papers. None of it is between the big screen and whoever sits here.
	Kit.box(m, Vector3.new(2.5, 0.12, 0.85), at * CFrame.new(-0.2, top + 0.22, 1), { color = Color3.fromRGB(28, 30, 34) })
	for r = 0, 2 do
		Kit.box(m, Vector3.new(2.3, 0.05, 0.18), at * CFrame.new(-0.2, top + 0.3, 0.76 + r * 0.24), { color = Color3.fromRGB(64, 68, 74) })
	end
	Kit.box(m, Vector3.new(0.34, 0.14, 0.5), at * CFrame.new(1.6, top + 0.23, 1.05), { color = Color3.fromRGB(28, 30, 34) })
	Kit.post(m, 0.8, 0.1, (at * CFrame.new(-4.4, top + 0.16, 1)).Position, { color = DARK })
	Kit.rod(m, 0.09, (at * CFrame.new(-4.4, top + 0.2, 1)).Position, (at * CFrame.new(-3.8, top + 1.2, 1.3)).Position, { color = METAL })
	Kit.ball(m, 0.24, (at * CFrame.new(-3.8, top + 1.2, 1.3)).Position, { color = Color3.fromRGB(28, 30, 34) })
	local mug = (at * CFrame.new(3.2, top + 0.16, 0.7)).Position
	Kit.post(m, 0.44, 0.5, mug, { color = d.color:Lerp(Color3.new(1, 1, 1), 0.3) })
	Kit.post(m, 0.36, 0.02, mug + Vector3.new(0, 0.5, 0), { color = Color3.fromRGB(70, 44, 30) })
	Kit.box(m, Vector3.new(1, 0.04, 1.35), at * CFrame.new(3.9, top + 0.19, 0.2) * CFrame.Angles(0, 0.3, 0), { color = Color3.fromRGB(236, 234, 226) })

	local seat = chair(m, at * CFrame.new(0, 0, 3.6), d.id)
	local prompt = Instance.new("ProximityPrompt")
	prompt.ObjectText = d.title:sub(1, 1) .. d.title:sub(2):lower()
	prompt.ActionText = "Sit down"
	prompt.KeyboardKeyCode = Enum.KeyCode.E
	prompt.HoldDuration = 0
	prompt.MaxActivationDistance = 9
	prompt.RequiresLineOfSight = false
	prompt.Parent = seat
	return m
end

--- Where someone stands who works at a desk whose chair is taken: behind it, each a little to one side.
function TowerModel.behind(seat: Seat, user: number): CFrame
	return seat.CFrame * CFrame.new(user % 5 - 2, 1.2, 4.2)
end

--- Somewhere to sit when nobody needs you.
local function corner(parent: Instance)
	local m = model("Corner", parent)
	local sofa = { color = Color3.fromRGB(72, 92, 112), material = Enum.Material.Fabric, solid = true, shadow = true }
	local at = spot(-128, 18.4, 0) * CFrame.Angles(0, math.pi, 0)
	Kit.box(m, Vector3.new(8, 1.3, 2.8), at * CFrame.new(0, 0.95, 0), sofa)
	Kit.box(m, Vector3.new(8, 2, 0.8), at * CFrame.new(0, 2.1, 1.3), sofa)
	for _, s in { -1, 1 } do
		Kit.box(m, Vector3.new(0.8, 1.9, 2.8), at * CFrame.new(s * 4.2, 1.2, 0), sofa)
		Kit.box(m, Vector3.new(3.8, 0.4, 2.2), at * CFrame.new(s * 1.95, 1.75, -0.2), { color = Color3.fromRGB(86, 108, 130), material = Enum.Material.Fabric, solid = true })
	end
	local low = at * CFrame.new(0, 0, -4)
	Kit.box(m, Vector3.new(4.6, 0.24, 2), low * CFrame.new(0, 1.35, 0), { color = Color3.fromRGB(148, 112, 78), material = Enum.Material.Wood, solid = true })
	for _, x in { -2, 2 } do
		Kit.box(m, Vector3.new(0.2, 1.3, 1.7), low * CFrame.new(x, 0.65, 0), { color = DARK, solid = true })
	end
	Kit.box(m, Vector3.new(1.2, 0.06, 0.9), low * CFrame.new(-0.8, 1.5, 0.1) * CFrame.Angles(0, 0.4, 0), { color = Color3.fromRGB(226, 120, 60) })
	-- A kitchen along the other side.
	local bar = spot(128, 18.9, 0) * CFrame.Angles(0, math.pi, 0)
	Kit.box(m, Vector3.new(8.6, 3, 2.2), bar * CFrame.new(0, 1.5, 0.2), { color = Color3.fromRGB(212, 214, 212), solid = true, shadow = true })
	Kit.box(m, Vector3.new(8.9, 0.22, 2.4), bar * CFrame.new(0, 3.1, 0.15), { color = Color3.fromRGB(120, 92, 66), material = Enum.Material.Wood, solid = true })
	for x = -1, 1 do
		Kit.box(m, Vector3.new(0.08, 2.5, 0.05), bar * CFrame.new(x * 2.15, 1.5, -0.93), { color = MID })
	end
	Kit.box(m, Vector3.new(1.5, 1.9, 1.3), bar * CFrame.new(-2.8, 4.1, 0.3), { color = Color3.fromRGB(34, 36, 40) })
	Kit.box(m, Vector3.new(0.9, 0.12, 0.05), bar * CFrame.new(-2.8, 4.6, -0.37), { color = Color3.fromRGB(94, 214, 176), material = Enum.Material.Neon })
	for i = 0, 2 do
		Kit.post(m, 0.4, 0.45, (bar * CFrame.new(-1.3 + i * 0.6, 3.21, 0.1)).Position, { color = ({ Color3.fromRGB(236, 236, 232), Color3.fromRGB(196, 74, 60), Color3.fromRGB(70, 110, 160) })[i + 1] })
	end
	Kit.box(m, Vector3.new(2.2, 0.1, 1.2), bar * CFrame.new(2.4, 3.2, 0.1), { color = METAL, material = Enum.Material.Metal })
	-- Plants.
	for _, a in { -152, 100, -100 } do
		local p = spot(a, 20, 0).Position
		Kit.post(m, 1.7, 1.7, p, { color = Color3.fromRGB(220, 218, 210), solid = true })
		for k = 0, 6 do
			local lean = CFrame.new(p + Vector3.new(0, 1.7, 0)) * CFrame.Angles(0, k * 0.9, 0) * CFrame.Angles(0.35 + (k % 3) * 0.16, 0, 0)
			Kit.box(m, Vector3.new(0.7, 2.8 + (k % 2) * 0.7, 0.08), lean * CFrame.new(0, 1.4, 0), { color = Color3.fromRGB(64, 116 + (k % 3) * 12, 66) })
		end
	end
end

--- outside: only what is seen from far away, without the desks and the place to arrive at.
function TowerModel.build(outside: boolean?): Model
	local all = Instance.new("Model")
	all.Name = "ControlTower"
	shaft(all)
	room(all)
	windows(all)
	balcony(all)
	if outside then
		return all
	end
	for _, d in TowerModel.DESKS do
		desk(all, d)
	end
	corner(all)
	local spawn = Instance.new("SpawnLocation")
	spawn.Name = "Spawn"
	spawn.Size = Vector3.new(5, 0.2, 5)
	spawn.CFrame = CFrame.new(0, F + 0.1, 9)
	spawn.Transparency = 1
	spawn.Anchored, spawn.CanCollide, spawn.CanTouch, spawn.CanQuery = true, false, false, false
	spawn.Duration, spawn.Neutral = 0, true
	spawn.Parent = all
	return all
end

return TowerModel
