--!strict
-- Small helpers to build things out of parts: boxes, discs, flat shapes of any outline, and strips along a line.
-- Lengths are in studs. Everything built here stands still and is only looked at, unless `solid` is set.

local Kit = {}

--- One metre of the airport is half a stud, so the longest runway is about 2,000 studs. The room at the top of the tower has the size of the players instead.
Kit.SCALE = 0.5
--- What a window looks like by day. Parts called Windows are lit when it is dark (see AirportModel.light); one of another colour remembers it.
Kit.GLASS = Color3.fromRGB(80, 88, 90)

export type Look = { color: Color3, material: Enum.Material?, solid: boolean?, clear: number?, shine: number?, shadow: boolean?, name: string? }

local function dress(p: BasePart, look: Look, parent: Instance)
	p.Anchored = true
	p.Color = look.color
	p.Material = look.material or Enum.Material.SmoothPlastic
	p.CanCollide = look.solid == true
	p.CanTouch = false
	p.CanQuery = look.solid == true
	p.CastShadow = look.shadow == true
	p.Transparency = look.clear or 0
	p.Reflectance = look.shine or 0
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	if look.name then
		p.Name = look.name
		if look.name == "Windows" and look.color ~= Kit.GLASS then
			p:SetAttribute("Day", look.color)
		end
	end
	p.Parent = parent
end

function Kit.box(parent: Instance, size: Vector3, at: CFrame, look: Look): Part
	local p = Instance.new("Part")
	p.Size = size
	p.CFrame = at
	dress(p, look, parent)
	return p
end

function Kit.wedge(parent: Instance, size: Vector3, at: CFrame, look: Look): WedgePart
	local p = Instance.new("WedgePart")
	p.Size = size
	p.CFrame = at
	dress(p, look, parent)
	return p
end

--- A quarter of a pyramid: its highest corner is the one at +X and -Z.
function Kit.corner(parent: Instance, size: Vector3, at: CFrame, look: Look): CornerWedgePart
	local p = Instance.new("CornerWedgePart")
	p.Size = size
	p.CFrame = at
	dress(p, look, parent)
	return p
end

--- A roof with two slopes that stands on `at`. The ridge runs the way `at` looks.
function Kit.gable(parent: Instance, wide: number, high: number, long: number, at: CFrame, look: Look)
	local half = Vector3.new(long, high, wide / 2)
	Kit.wedge(parent, half, at * CFrame.new(-wide / 4, high / 2, 0) * CFrame.Angles(0, math.pi / 2, 0), look)
	Kit.wedge(parent, half, at * CFrame.new(wide / 4, high / 2, 0) * CFrame.Angles(0, -math.pi / 2, 0), look)
end

--- A roof with four slopes that stands on `at`. ridge: how long its top is, along the way `at` looks; without one it is a pyramid.
function Kit.hip(parent: Instance, wide: number, high: number, long: number, at: CFrame, look: Look, ridge: number?)
	local top = ridge or 0
	if top > 0.05 then
		Kit.gable(parent, wide, high, top, at, look)
	end
	for k = 0, 3 do
		local across = k % 2 == 0
		local end_ = (long - top) / 2
		local size = Vector3.new(if across then wide / 2 else end_, high, if across then end_ else wide / 2)
		-- Two of the quarters are at the far end of the ridge, and two at the near one.
		local moved = at * CFrame.new(0, 0, if k < 2 then top / 2 else -top / 2)
		Kit.corner(parent, size, moved * CFrame.Angles(0, k * math.pi / 2, 0) * CFrame.new(-size.X / 2, high / 2, size.Z / 2), look)
	end
end

--- A flat panel between two edges, a to b and d to c, with its outside on these four points. `more` makes it larger all round, to close the gaps
--- between panels that stand at an angle to each other.
function Kit.panel(parent: Instance, a: Vector3, b: Vector3, c: Vector3, d: Vector3, thick: number, look: Look, more: number?): Part?
	local along, across = ((b + c) - (a + d)) / 2, ((d + c) - (a + b)) / 2
	if along.Magnitude < 0.02 or across.Magnitude < 0.02 then
		return nil
	end
	local out = across:Cross(along).Unit
	local at = CFrame.fromMatrix((a + b + c + d) / 4 - out * thick / 2, along.Unit, out)
	return Kit.box(parent, Vector3.new(along.Magnitude + (more or 0), thick, across.Magnitude + (more or 0)), at, look)
end

function Kit.ball(parent: Instance, across: number, at: Vector3, look: Look): Part
	local p = Instance.new("Part")
	p.Shape = Enum.PartType.Ball
	p.Size = Vector3.one * across
	p.Position = at
	dress(p, look, parent)
	return p
end

--- A cylinder standing upright, with its foot at `at`.
function Kit.post(parent: Instance, across: number, tall: number, at: Vector3, look: Look): Part
	local p = Instance.new("Part")
	p.Shape = Enum.PartType.Cylinder
	p.Size = Vector3.new(tall, across, across)
	p.CFrame = CFrame.new(at + Vector3.new(0, tall / 2, 0)) * CFrame.Angles(0, 0, math.pi / 2)
	dress(p, look, parent)
	return p
end

--- A cylinder from one point to another.
function Kit.rod(parent: Instance, across: number, a: Vector3, b: Vector3, look: Look): Part
	local p = Instance.new("Part")
	p.Shape = Enum.PartType.Cylinder
	p.Size = Vector3.new((b - a).Magnitude, across, across)
	p.CFrame = CFrame.lookAt((a + b) / 2, b) * CFrame.Angles(0, math.pi / 2, 0)
	dress(p, look, parent)
	return p
end

--- A flat box along a line on the ground, `wide` across, with its top at `top`. `more` makes it longer at both ends, to close the gap in a bend.
function Kit.strip(parent: Instance, a: Vector2, b: Vector2, wide: number, top: number, thick: number, look: Look, more: number?): Part?
	local long = (b - a).Magnitude
	if long < 0.01 then
		return nil
	end
	local from, to = Vector3.new(a.X, top - thick / 2, a.Y), Vector3.new(b.X, top - thick / 2, b.Y)
	return Kit.box(parent, Vector3.new(wide, thick, long + 2 * (more or 0)), CFrame.lookAt((from + to) / 2, to), look)
end

--- A line of strips. Each is made a little longer where the line bends, so that no gap shows on the outside.
function Kit.line(parent: Instance, points: { Vector2 }, wide: number, top: number, thick: number, look: Look)
	for i = 1, #points - 1 do
		local a, b = points[i], points[i + 1]
		local bend = 0
		for _, k in { i - 1, i + 1 } do
			local p, q = points[k], points[k + 1]
			if p and q and (q - p).Magnitude > 0.01 and (b - a).Magnitude > 0.01 then
				bend = math.max(bend, math.acos(math.clamp((q - p).Unit:Dot((b - a).Unit), -1, 1)))
			end
		end
		Kit.strip(parent, a, b, wide, top, thick, look, if bend < 1.2 then wide / 2 * math.tan(bend / 2) else wide / 3)
	end
end

--- Leaves out points that hardly change a line.
function Kit.thin(points: { Vector2 }, off: number): { Vector2 }
	if #points < 3 then
		return points
	end
	local a, b = points[1], points[#points]
	local far, at, along = 0, 0, b - a
	for i = 2, #points - 1 do
		local p = points[i] - a
		local d = if along.Magnitude > 0.001 then math.abs(along:Cross(p)) / along.Magnitude else p.Magnitude
		if d > far then
			far, at = d, i
		end
	end
	if far <= off then
		return { a, b }
	end
	local left, right = Kit.thin(table.move(points, 1, at, 1, {}), off), Kit.thin(table.move(points, at, #points, 1, {}), off)
	table.remove(left)
	return table.move(right, 1, #right, #left + 1, left)
end

local function inside(p: Vector2, a: Vector2, b: Vector2, c: Vector2): boolean
	local d, e, f = (b - a):Cross(p - a), (c - b):Cross(p - b), (a - c):Cross(p - c)
	return d >= 0 and e >= 0 and f >= 0
end

--- Cuts an outline into triangles by taking off one ear after another.
function Kit.triangles(outline: { Vector2 }): { { Vector2 } }
	local q = {}
	for i, p in outline do
		if i == 1 or (p - q[#q]).Magnitude > 0.05 then
			table.insert(q, p)
		end
	end
	if #q > 1 and (q[1] - q[#q]).Magnitude < 0.05 then
		table.remove(q)
	end
	local area = 0
	for i, p in q do
		area += p:Cross(q[i % #q + 1])
	end
	if area < 0 then
		local back = {}
		for i = #q, 1, -1 do
			table.insert(back, q[i])
		end
		q = back
	end
	local out = {}
	local tries = 0
	while #q > 3 and tries < 2000 do
		tries += 1
		local cut = false
		for i = 1, #q do
			local a, b, c = q[(i - 2) % #q + 1], q[i], q[i % #q + 1]
			if (b - a):Cross(c - b) <= 1e-6 then
				if math.abs((b - a):Cross(c - b)) <= 1e-6 then -- straight on: this corner is not needed
					table.remove(q, i)
					cut = true
					break
				end
				continue
			end
			local free = true
			for k, p in q do
				if p ~= a and p ~= b and p ~= c and inside(p, a, b, c) then
					free = false
					break
				end
			end
			if free then
				table.insert(out, { a, b, c })
				table.remove(q, i)
				cut = true
				break
			end
		end
		if not cut then
			break
		end
	end
	if #q == 3 then
		table.insert(out, q)
	end
	return out
end

--- A solid with this outline, standing on `low` and `tall` high: every triangle is two wedges lying on their side.
function Kit.solid(parent: Instance, triangles: { { Vector2 } }, low: number, tall: number, look: Look)
	local y = low + tall / 2
	for _, t in triangles do
		local a, b, c = Vector3.new(t[1].X, y, t[1].Y), Vector3.new(t[2].X, y, t[2].Y), Vector3.new(t[3].X, y, t[3].Y)
		local ab, ac, bc = (b - a).Magnitude, (c - a).Magnitude, (c - b).Magnitude
		-- The longest side has to be the one opposite a.
		if ab > ac and ab > bc then
			a, c = c, a
		elseif ac > bc and ac > ab then
			a, b = b, a
		end
		local right = (c - a):Cross(b - a)
		if right.Magnitude < 1e-3 then
			continue
		end
		right = right.Unit
		local back = (c - b).Unit
		local up = (c - b):Cross(right).Unit
		local high = math.abs((b - a):Dot(up))
		Kit.wedge(parent, Vector3.new(tall, high, math.abs((b - a):Dot(back))), CFrame.fromMatrix((a + b) / 2, right, up, back), look)
		Kit.wedge(parent, Vector3.new(tall, high, math.abs((c - a):Dot(back))), CFrame.fromMatrix((a + c) / 2, -right, up, -back), look)
	end
end

--- Words on the ground, read by someone who looks the way `at` does.
function Kit.paint(parent: Instance, words: string, wide: number, long: number, at: CFrame, color: Color3)
	-- What is written on the top of a part runs along its front, not across it, so the part lies on its side.
	local p = Kit.box(parent, Vector3.new(long, 0.05, wide), at * CFrame.Angles(0, -math.pi / 2, 0), { color = color, clear = 1 })
	local g = Instance.new("SurfaceGui")
	g.Face = Enum.NormalId.Top
	g.SizingMode = Enum.SurfaceGuiSizingMode.FixedSize
	g.CanvasSize = Vector2.new(200, 200 * long / wide)
	g.LightInfluence = 1
	g.MaxDistance = 0
	g.Parent = p
	local t = Instance.new("TextLabel")
	t.Size = UDim2.fromScale(1, 1)
	t.BackgroundTransparency = 1
	t.FontFace = Font.fromEnum(Enum.Font.GothamBlack)
	t.TextScaled = true
	t.TextColor3 = color
	t.Text = words
	t.Parent = g
	return p
end

return Kit
