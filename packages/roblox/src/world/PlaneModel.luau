--!nocheck
-- The aircraft, made of parts. Their outlines from above are the ones the web version draws (planes.ts), which were measured from the
-- makers' airport planning documents; the heights are approximate. The colours are made up: no airline looks like this.

local Kit = require(script.Parent.Kit)

local S = Kit.SCALE
local PlaneModel = {}

--- In metres. wing and tail: the outline of the right half, out from the middle and back from the nose. engine: middle, front, back, radius.
--- sit: from the ground to the middle of the fuselage. fin: front and back at its foot, front and back at its tip, height. hump: the upper deck of a
--- 747: where it begins, from where to where it is full, where it ends, half its width, and how far above the middle of the fuselage it lies.
local LOOKS = {
	A320 = { long = 37.6, wide = 1.97, nose = 5.6, back = 11, wing = { { 1.8, 11.5 }, { 16.4, 20.47 }, { 17.9, 23 }, { 16.4, 21.95 }, { 6.5, 18.94 }, { 1.8, 18.9 } }, tail = { { 0.6, 31.9 }, { 5.75, 35.2 }, { 6.23, 36.72 }, { 0.6, 35.75 } }, engines = { { 5.75, 11.2, 16, 1.08 } }, sit = 3.7, fin = { 28.6, 35.4, 34.2, 37, 6 }, tip = 2.2 },
	A21N = { long = 44.5, wide = 1.97, nose = 5.4, back = 11, wing = { { 1.8, 15.75 }, { 16.4, 24.6 }, { 17.9, 27.1 }, { 16.4, 26.22 }, { 6.3, 23.35 }, { 1.8, 23.35 } }, tail = { { 0.6, 38.6 }, { 5.75, 42.15 }, { 6.23, 43.66 }, { 0.6, 42.5 } }, engines = { { 5.7, 15.42, 20.8, 1.38 } }, sit = 3.85, fin = { 35.5, 42.3, 41.1, 43.9, 6 }, tip = 2.4 },
	B738 = { long = 39.5, wide = 1.88, nose = 6.4, back = 10.6, wing = { { 1.7, 14.4 }, { 5.67, 17.6 }, { 17, 23.5 }, { 17.9, 26 }, { 17, 24.7 }, { 5.6, 21.4 }, { 1.7, 21.4 } }, tail = { { 0.6, 33.6 }, { 6.5, 37.5 }, { 7.18, 39.5 }, { 0.6, 37.3 } }, engines = { { 4.83, 13.36, 18.6, 1.15 } }, sit = 3.35, fin = { 28.4, 36.6, 36.4, 39, 6.8 }, tip = 2.6 },
	AT76 = { long = 27.2, wide = 1.43, nose = 3.6, back = 9.6, wing = { { 0, 11.13 }, { 4.7, 11.13 }, { 13.53, 11.9 }, { 13.53, 13.37 }, { 5, 13.8 }, { 0, 13.8 } }, tail = { { 0, 24.7 }, { 3.6, 25.5 }, { 3.65, 26.6 }, { 0, 26.85 } }, engines = { { 4.05, 8.7, 13.6, 0.62 } }, prop = 1.97, sit = 2.15, fin = { 20.6, 26.4, 24.8, 27, 4.7 }, high = true },
	B752 = { long = 47.3, wide = 1.88, nose = 6.6, back = 11.4, wing = { { 1.7, 18.07 }, { 19.3, 27.75 }, { 20.54, 31 }, { 18.4, 29.15 }, { 7.6, 26.58 }, { 1.7, 26.58 } }, tail = { { 0.7, 40 }, { 7.4, 44.85 }, { 7.62, 46.88 }, { 0.7, 44.65 } }, engines = { { 6.45, 16.68, 22.4, 1.23 } }, sit = 4.4, fin = { 35.8, 45, 44.6, 47.2, 7.3 }, tip = 2.5 },
	E75L = { long = 31.7, wide = 1.5, nose = 5, back = 9.6, wing = { { 1.35, 11.5 }, { 13.1, 17.95 }, { 14.35, 21.1 }, { 12, 18.76 }, { 4.55, 16.65 }, { 1.35, 16.65 } }, tail = { { 0.5, 26.4 }, { 4.75, 29.7 }, { 5, 31.3 }, { 0.5, 29.95 } }, engines = { { 4.02, 10.45, 14, 0.78 } }, sit = 2.9, fin = { 22.6, 29.6, 29, 31.6, 5.4 }, tip = 1.7 },
	A333 = { long = 63.7, wide = 2.82, nose = 8.6, back = 19, wing = { { 2.6, 21.4 }, { 28.87, 39.1 }, { 30.15, 42 }, { 28.9, 41.5 }, { 8.57, 34.1 }, { 2.6, 33.3 } }, tail = { { 0.9, 55.6 }, { 9, 61.3 }, { 9.7, 63.7 }, { 0.9, 60.95 } }, engines = { { 9.37, 21.2, 28.6, 1.52 } }, sit = 5.1, fin = { 50, 60.6, 60, 63.4, 8.6 }, tip = 2.6 },
	A359 = { long = 66.8, wide = 2.98, nose = 9.4, back = 17, wing = { { 2.8, 21.7 }, { 29.06, 41.34 }, { 32.4, 46.4 }, { 29.12, 43.62 }, { 13.8, 37 }, { 2.8, 35.8 } }, tail = { { 0.9, 58 }, { 8.5, 63.8 }, { 9.4, 66.8 }, { 0.9, 63.8 } }, engines = { { 10.5, 21.97, 29.6, 2 } }, sit = 5.35, fin = { 52.8, 63, 63, 66.4, 8.8 }, tip = 2.4 },
	B77W = { long = 73.9, wide = 3.1, nose = 9.2, back = 17.6, wing = { { 2.9, 26.75 }, { 31.35, 46.15 }, { 32.4, 49.3 }, { 30, 47.3 }, { 11.2, 40.5 }, { 2.9, 40.06 } }, tail = { { 1.2, 63.9 }, { 10.4, 71.3 }, { 10.75, 73.9 }, { 1.2, 70.3 } }, engines = { { 9.61, 25.76, 32.8, 1.98 } }, sit = 5.6, fin = { 57.4, 69.4, 69.4, 73, 9.6 } },
	B789 = { long = 62.8, wide = 2.96, nose = 9.2, back = 16.5, wing = { { 2.8, 21.4 }, { 26.5, 38.15 }, { 29, 40.9 }, { 30.05, 43.45 }, { 26, 40.6 }, { 12, 34.67 }, { 2.8, 33.75 } }, tail = { { 0.9, 53.4 }, { 9.2, 60.4 }, { 9.9, 62.75 }, { 0.9, 59.6 } }, engines = { { 9.85, 20.8, 27.8, 1.9 } }, sit = 5.2, fin = { 49, 59.6, 59.2, 62.4, 8.7 } },
	B748 = { long = 76.3, wide = 3.25, nose = 10.6, back = 21, wing = { { 3, 23.2 }, { 31, 49.26 }, { 34.2, 54.2 }, { 34.2, 55.35 }, { 31, 53.14 }, { 13, 42.84 }, { 3, 39.25 } }, tail = { { 1.2, 63.6 }, { 11, 72.95 }, { 11, 75.55 }, { 1.2, 72.8 } }, engines = { { 12.05, 27.15, 34, 1.72 }, { 21.15, 35.25, 42.1, 1.72 } }, sit = 5.9, fin = { 59, 72.4, 72.6, 76.2, 10.2 }, hump = { 3.4, 9.6, 23, 36, 2.4, 2.2 } },
	A388 = { long = 72.7, wide = 3.57, tall = 4.25, nose = 9.6, back = 20, wing = { { 3.3, 18.1 }, { 38.63, 46 }, { 39.9, 51.6 }, { 39.2, 50.6 }, { 11.65, 39.05 }, { 3.3, 36.9 } }, tail = { { 1.4, 58.4 }, { 14.1, 67.9 }, { 15.2, 72.6 }, { 1.4, 67.5 } }, engines = { { 14.8, 22.23, 30, 1.92 }, { 25.65, 29.94, 37.6, 1.92 } }, sit = 6.8, fin = { 51.6, 65, 66, 71.6, 11.2 }, tip = 1.8 },
}

local WHITE, BELLY, WING, DARK = Color3.fromRGB(240, 242, 243), Color3.fromRGB(196, 202, 207), Color3.fromRGB(178, 185, 191), Color3.fromRGB(26, 31, 38)

--- A pair of colours for each airline code, picked from this list by its letters, so that the same one always looks the same.
local PAINTS = {
	{ Color3.fromRGB(28, 108, 122), Color3.fromRGB(110, 198, 196) },
	{ Color3.fromRGB(196, 58, 48), Color3.fromRGB(240, 178, 74) },
	{ Color3.fromRGB(66, 142, 74), Color3.fromRGB(170, 210, 88) },
	{ Color3.fromRGB(98, 52, 108), Color3.fromRGB(214, 150, 196) },
	{ Color3.fromRGB(226, 122, 44), Color3.fromRGB(58, 62, 72) },
	{ Color3.fromRGB(34, 58, 112), Color3.fromRGB(226, 184, 88) },
	{ Color3.fromRGB(44, 128, 190), Color3.fromRGB(196, 226, 240) },
	{ Color3.fromRGB(124, 42, 62), Color3.fromRGB(206, 170, 160) },
	{ Color3.fromRGB(52, 64, 74), Color3.fromRGB(94, 214, 176) },
}
function PlaneModel.paint(code: string)
	local n = 0
	for i = 1, #code do
		n = n * 31 + string.byte(code, i)
	end
	return PAINTS[n % #PAINTS + 1]
end

function PlaneModel.look(kind: string)
	return LOOKS[kind] or LOOKS.A320
end

local function make(kind: string, code: string): Model
	local look = PlaneModel.look(kind)
	local model = Instance.new("Model")
	model.Name = kind
	local paint = PlaneModel.paint(code)
	local r, tall, L = look.wide * S, (look.tall or look.wide) * S, look.long * S
	local mid = look.sit * S
	--- Back from the nose, in metres, to a place along the model, which looks along -Z with its middle at 0.
	local function z(back: number): number
		return back * S - L / 2
	end

	local function round(size: Vector3, at: CFrame, color: Color3, name: string?): Part
		local p = Kit.box(model, size, at, { color = color, name = name or "Hull" })
		local m = Instance.new("SpecialMesh")
		m.MeshType = Enum.MeshType.Sphere
		m.Parent = p
		return p
	end
	--- A cylinder along the fuselage. One that is taller than it is wide needs a mesh, since a part of that shape is always round.
	local function tube(wide: number, high: number, from: number, to: number, at: Vector3, color: Color3, name: string?)
		local p = Kit.box(model, Vector3.new(math.abs(to - from), high * 2, wide * 2), CFrame.new(at.X, at.Y, (from + to) / 2) * CFrame.Angles(0, math.pi / 2, 0), { color = color, name = name or "Hull" })
		local m = Instance.new("SpecialMesh")
		m.MeshType = Enum.MeshType.Cylinder
		m.Parent = p
		return p
	end
	--- A flat shape with this outline, moved to its place.
	local function plate(points, thick: number, at: CFrame, color: Color3, mirrored: boolean, name: string?)
		local flat = {}
		for _, p in points do
			table.insert(flat, Vector2.new(p[1] * S * (if mirrored then -1 else 1), z(p[2])))
		end
		local hold = Instance.new("Folder")
		Kit.solid(hold, Kit.triangles(flat), -thick / 2, thick, { color = color, name = name or "Wing" })
		for _, p in hold:GetChildren() do
			p.CFrame = at * p.CFrame
			p.Parent = model
		end
		hold:Destroy()
	end

	-- Fuselage: a tube, a blunt nose, and a tail that rises a little.
	local z0, z1 = z(look.nose), z(look.long - look.back)
	tube(r, tall, z0, z1, Vector3.new(0, mid, 0), WHITE)
	round(Vector3.new(r * 2, tall * 2, look.nose * 2 * S), CFrame.new(0, mid, z0), WHITE)
	local rise = math.rad(4.5)
	round(Vector3.new(r * 1.97, tall * 1.97, look.back * 2 * S), CFrame.new(0, mid, z1) * CFrame.Angles(rise, 0, 0), WHITE)
	tube(r * 0.93, tall * 0.5, z0 + 0.4, z1 - 0.2, Vector3.new(0, mid - tall * 0.52, 0), BELLY)
	-- A row of windows, the cockpit, and a stripe in the airline's colour.
	Kit.box(model, Vector3.new(r * 1.985, 0.22, z1 - z0 - 0.6), CFrame.new(0, mid + tall * 0.24, (z0 + z1) / 2), { color = DARK, name = "Windows" })
	if look.tall then
		Kit.box(model, Vector3.new(r * 1.74, 0.22, z1 - z0 - 2), CFrame.new(0, mid + tall * 0.58, (z0 + z1) / 2), { color = DARK, name = "Windows" })
	end
	Kit.box(model, Vector3.new(r * 2.02, 0.16, z1 - z0 + look.nose * 0.5 * S), CFrame.new(0, mid - tall * 0.1, (z0 + z1) / 2 - look.nose * 0.2 * S), { color = paint[1], name = "Stripe" })
	-- The nose that the cockpit lies on: half its width and height, how long it is, how high up its middle, and where it begins.
	local wideN, highN, longN, midN, zN = r, tall, look.nose * S, mid, z0
	if look.hump then
		local h = look.hump
		wideN, highN, longN, midN, zN = h[5] * S, h[5] * S, (h[2] - h[1]) * S, mid + h[6] * S, z(h[2])
		local back = z(h[3])
		tube(wideN, highN, zN, back, Vector3.new(0, midN, 0), WHITE)
		round(Vector3.new(wideN * 2, highN * 2, longN * 2), CFrame.new(0, midN, zN), WHITE)
		round(Vector3.new(wideN * 2, highN * 2, (h[4] - h[3]) * 2 * S), CFrame.new(0, midN, back), WHITE)
		Kit.box(model, Vector3.new(wideN * 1.93, 0.2, back - zN + 1.4), CFrame.new(0, midN + highN * 0.3, (zN + back) / 2 + 0.7), { color = DARK, name = "Windows" })
	end
	-- The cockpit: four panes that lie on the nose. `turn` is how far round from the top, `ahead` how far along the nose.
	for _, v in { { -58, 0.5, 0.46 }, { -20, 0.56, 0.56 }, { 20, 0.56, 0.56 }, { 58, 0.5, 0.46 } } do
		local turn, ahead = math.rad(v[1]), v[2]
		local s = math.sqrt(1 - ahead * ahead)
		local x, y = wideN * s * math.sin(turn), highN * s * math.cos(turn)
		local out = Vector3.new(x / wideN ^ 2, y / highN ^ 2, -ahead / longN).Unit
		Kit.box(model, Vector3.new(wideN * v[3], longN * 0.2, 0.05), CFrame.lookAlong(Vector3.new(x, midN + y, zN - ahead * longN), out, Vector3.zAxis), { color = DARK, name = "Cockpit" })
	end

	-- Wings with some dihedral, the tailplane and the fin.
	local wingY = if look.high then mid + tall * 0.92 else mid - tall * 0.45
	for _, s in { 1, -1 } do
		local up = CFrame.new(0, wingY, 0) * CFrame.Angles(0, 0, s * math.rad(if look.high then 0.5 else 5.2))
		plate(look.wing, 0.24 * (L / 19) ^ 0.5, up, WING, s < 0)
		local tip = look.wing[#look.wing // 2 + 1]
		if look.tip then
			local p = look.wing[if #look.wing > 6 then 4 else 3]
			local foot = up * CFrame.new(s * p[1] * S, 0, z(p[2]) - 0.35)
			Kit.box(model, Vector3.new(0.12, look.tip * S, 0.95 * (L / 19) ^ 0.5), foot * CFrame.Angles(0, 0, s * math.rad(-14)) * CFrame.new(0, look.tip * S / 2, 0.2), { color = paint[1], name = "Tip" })
		end
		local tailY = if look.high then mid + tall + look.fin[5] * S - 0.1 else mid + tall * 0.42
		plate(look.tail, 0.18, CFrame.new(0, tailY, 0) * CFrame.Angles(0, 0, s * math.rad(if look.high then 0 else 5)), WING, s < 0, "Tail")

		for _, e in look.engines do
			local x, front, back, radius = s * e[1] * S, z(e[2]), z(e[3]), e[4] * S
			if look.prop then
				tube(radius, radius * 1.15, front, back, Vector3.new(x, wingY - radius * 0.5, 0), WHITE, "Engine")
				local disc = Kit.post(model, look.prop * 2 * S, 0.06, Vector3.new(x, wingY - radius * 0.5, front - 0.12), { color = Color3.fromRGB(120, 124, 128), clear = 0.72, name = "Prop" })
				disc.CFrame = CFrame.new(x, wingY - radius * 0.5, front - 0.12) * CFrame.Angles(0, math.pi / 2, 0)
				Kit.ball(model, radius * 1.1, Vector3.new(x, wingY - radius * 0.5, front - 0.1), { color = paint[1], name = "Engine" })
			else
				local y = wingY + math.tan(math.rad(5.2)) * e[1] * S - radius * 1.12
				tube(radius, radius, front, front + (back - front) * 0.72, Vector3.new(x, y, 0), paint[1]:Lerp(WHITE, 0.15), "Engine")
				tube(radius * 0.72, radius * 0.72, front + (back - front) * 0.6, back + 0.3, Vector3.new(x, y, 0), Color3.fromRGB(96, 102, 108), "Engine")
				tube(radius * 1.04, radius * 1.04, front - 0.03, front + 0.22, Vector3.new(x, y, 0), Color3.fromRGB(206, 211, 215), "Engine")
				tube(radius * 0.84, radius * 0.84, front - 0.06, front + 0.1, Vector3.new(x, y, 0), DARK, "Engine")
			end
		end
	end
	local f = look.fin
	local upright = {}
	for _, p in { { 0, f[1] }, { f[5], f[3] }, { f[5], f[4] }, { 0, f[2] } } do
		table.insert(upright, p)
	end
	plate(upright, 0.24, CFrame.new(0, mid + tall * 0.82, 0) * CFrame.Angles(0, 0, math.pi / 2), paint[1], false, "Fin")
	-- A band across the fin in the second colour.
	local band = f[5] * S
	Kit.box(model, Vector3.new(0.27, band * 0.16, (f[4] - f[3] + (f[2] - f[1] - f[4] + f[3]) * 0.45) * S * 0.8), CFrame.new(0, mid + tall * 0.82 + band * 0.52, z((f[1] + f[3]) / 2 * 0.5 + (f[2] + f[4]) / 2 * 0.5) + 0.1), { color = paint[2], name = "Fin" })

	-- The wheels. They are hidden once it has climbed away.
	local function leg(x: number, at: number, wheel: number, wheels: number)
		Kit.box(model, Vector3.new(0.16, mid * 0.7, 0.16), CFrame.new(x, mid * 0.5, at), { color = Color3.fromRGB(150, 155, 160), name = "Gear" })
		for k = 1, wheels do
			local p = Kit.post(model, wheel, 0.5 * (wheel / 0.6), Vector3.zero, { color = Color3.fromRGB(24, 25, 27), name = "Gear" })
			p.CFrame = CFrame.new(x, wheel / 2, at + (k - (wheels + 1) / 2) * wheel * 1.1)
		end
	end
	local big = L / 19
	leg(0, z(look.long * 0.13), 0.42 * big ^ 0.4, 1)
	for _, s in { -1, 1 } do
		leg(s * math.max(look.wide * 1.35, 1.9) * S, z(look.long * 0.52), 0.6 * big ^ 0.4, if big > 1.4 then 2 else 1)
	end

	-- Lights: red left, green right, white at the tail, a red one on top that blinks, and the landing lights.
	local function lamp(name: string, at: Vector3, color: Color3, size: number)
		return Kit.box(model, Vector3.one * size, CFrame.new(at), { color = color, material = Enum.Material.Neon, name = name })
	end
	local w = look.wing[3]
	local lift = math.tan(math.rad(if look.high then 0.5 else 5.2)) * w[1] * S
	lamp("Left", Vector3.new(-w[1] * S, wingY + lift, z(w[2]) - 0.7), Color3.fromRGB(255, 50, 50), 0.2)
	lamp("Right", Vector3.new(w[1] * S, wingY + lift, z(w[2]) - 0.7), Color3.fromRGB(60, 255, 110), 0.2)
	lamp("Strobe", Vector3.new(-w[1] * S, wingY + lift + 0.1, z(w[2]) - 0.3), Color3.new(1, 1, 1), 0.26)
	lamp("Strobe", Vector3.new(w[1] * S, wingY + lift + 0.1, z(w[2]) - 0.3), Color3.new(1, 1, 1), 0.26)
	lamp("Beacon", Vector3.new(0, mid + tall + 0.05, z(look.long * 0.42)), Color3.fromRGB(255, 40, 30), 0.26)
	lamp("Landing", Vector3.new(0.35, mid * 0.62, z(look.long * 0.125)), Color3.fromRGB(255, 250, 230), 0.24)
	lamp("Landing", Vector3.new(-0.35, mid * 0.62, z(look.long * 0.125)), Color3.fromRGB(255, 250, 230), 0.24)

	-- One part leads and the others are fixed to it, so that moving the aircraft is moving one thing.
	local root = Kit.box(model, Vector3.new(0.4, 0.4, 0.4), CFrame.new(), { color = WHITE, clear = 1, name = "Root" })
	for _, p in model:GetChildren() do
		if p ~= root then
			local weld = Instance.new("Weld")
			weld.Part0, weld.Part1, weld.C0 = root, p, root.CFrame:ToObjectSpace(p.CFrame)
			weld.Parent = p
			p.Anchored = false
			p.Massless = true
			p.CastShadow = p.Name == "Hull" or p.Name == "Wing"
		end
	end
	model.PrimaryPart = root
	model:SetAttribute("Long", L)
	model:SetAttribute("Tall", (look.sit + (look.tall or look.wide) + look.fin[5]) * S)
	return model
end

local made = {}
--- A new aircraft of this type in the colours of this airline, standing on the ground at the middle of the world and looking north.
function PlaneModel.new(kind: string, code: string): Model
	local key = `{kind} {code}`
	if not made[key] then
		made[key] = make(kind, code)
	end
	return made[key]:Clone()
end

--- The small tractor that pushes aircraft back.
function PlaneModel.tug(): Model
	local m = Instance.new("Model")
	m.Name = "Tug"
	local yellow = { color = Color3.fromRGB(240, 188, 54), name = "Tug" }
	local root = Kit.box(m, Vector3.new(1.5, 0.6, 2.8), CFrame.new(0, 0.6, 0), yellow)
	Kit.box(m, Vector3.new(1.3, 0.6, 1), CFrame.new(0, 1.15, -0.6), { color = Color3.fromRGB(44, 52, 60) })
	Kit.box(m, Vector3.new(1.4, 0.12, 1.1), CFrame.new(0, 1.5, -0.6), yellow)
	Kit.box(m, Vector3.new(0.12, 0.12, 2.6), CFrame.new(0, 0.5, 2.5), { color = Color3.fromRGB(90, 94, 98) })
	Kit.box(m, Vector3.new(0.24, 0.2, 0.24), CFrame.new(0, 1.66, -0.6), { color = Color3.fromRGB(255, 160, 40), material = Enum.Material.Neon })
	for _, x in { -0.7, 0.7 } do
		for _, z in { -0.9, 0.9 } do
			local w = Kit.post(m, 0.62, 0.3, Vector3.zero, { color = Color3.fromRGB(24, 25, 27) })
			w.CFrame = CFrame.new(x, 0.32, z)
		end
	end
	for _, p in m:GetChildren() do
		if p ~= root then
			local weld = Instance.new("Weld")
			weld.Part0, weld.Part1, weld.C0 = root, p, root.CFrame:ToObjectSpace(p.CFrame)
			weld.Parent = p
			p.Anchored = false
			p.Massless = true
		end
	end
	m.PrimaryPart = root
	return m
end

return PlaneModel
