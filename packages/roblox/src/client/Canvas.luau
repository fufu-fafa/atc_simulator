--!nocheck
-- Drawing by hand, a little like the canvas in a browser: between begin() and finish() everything is drawn anew, but what was there
-- before is used again and only what has changed is touched. Texts are placed by their baseline, as on a canvas.

local Ui = require(script.Parent.Ui)
local C = Ui.C

local Canvas = {}
Canvas.__index = Canvas

--- halo: goes round every word, for a canvas that lies over a map. Without it words are lost on whatever is as light as they are.
function Canvas.new(parent: GuiObject, z: number, halo: Color3?)
	local root = Ui.make("Frame", { Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, ZIndex = z, Active = false }, parent)
	return setmetatable({ root = root, halo = halo, pools = {}, used = {} }, Canvas)
end

function Canvas:begin()
	for k in self.pools do
		self.used[k] = 0
	end
end
function Canvas:finish()
	for k, pool in self.pools do
		for i = self.used[k] + 1, #pool do
			local e = pool[i]
			if e.on then
				e.on = false
				e.g.Visible = false
			end
		end
	end
end

--- The next free one of a kind, made if there is none.
local function take(self, kind: string, build: (GuiObject) -> any)
	local pool = self.pools[kind]
	if not pool then
		pool = {}
		self.pools[kind], self.used[kind] = pool, 0
	end
	local n = self.used[kind] + 1
	self.used[kind] = n
	local e = pool[n]
	if not e then
		e = build(self.root)
		e.on = true
		pool[n] = e
	elseif not e.on then
		e.on = true
		e.g.Visible = true
	end
	return e
end

local function near(a: number?, b: number, by: number): boolean
	return a ~= nil and math.abs(a - b) < by
end

function Canvas:line(x0: number, y0: number, x1: number, y1: number, color: Color3, wide: number?, clear: number?, z: number?)
	local e = take(self, "line", function(root)
		return { g = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5) }, root) }
	end)
	local g = e.g
	wide, clear, z = wide or 1, clear or 0, z or 1
	if not (near(e.x0, x0, 0.2) and near(e.y0, y0, 0.2) and near(e.x1, x1, 0.2) and near(e.y1, y1, 0.2) and e.w == wide) then
		e.x0, e.y0, e.x1, e.y1, e.w = x0, y0, x1, y1, wide
		local dx, dy = x1 - x0, y1 - y0
		g.Position = UDim2.fromOffset((x0 + x1) / 2, (y0 + y1) / 2)
		g.Size = UDim2.fromOffset(math.sqrt(dx * dx + dy * dy), wide)
		g.Rotation = math.deg(math.atan2(dy, dx))
	end
	if e.c ~= color then
		e.c = color
		g.BackgroundColor3 = color
	end
	if e.a ~= clear then
		e.a = clear
		g.BackgroundTransparency = clear
	end
	if e.z ~= z then
		e.z = z
		g.ZIndex = z
	end
end

--- A dashed line: `on` pixels drawn, `off` left out. Only the part inside the canvas is drawn.
function Canvas:dash(x0: number, y0: number, x1: number, y1: number, color: Color3, wide: number, on: number, off: number, clear: number?, z: number?)
	local size = self.root.AbsoluteSize
	local dx, dy = x1 - x0, y1 - y0
	local long = math.sqrt(dx * dx + dy * dy)
	if long < 1 then
		return
	end
	-- Where the line enters and leaves the canvas (Liang and Barsky).
	local t0, t1 = 0, 1
	for _, v in { { -dx, x0 + 20 }, { dx, size.X + 20 - x0 }, { -dy, y0 + 20 }, { dy, size.Y + 20 - y0 } } do
		if v[1] == 0 then
			if v[2] < 0 then
				return
			end
		else
			local t = v[2] / v[1]
			if v[1] < 0 then
				t0 = math.max(t0, t)
			else
				t1 = math.min(t1, t)
			end
		end
	end
	if t0 >= t1 then
		return
	end
	local step = on + off
	local count = math.floor((t1 - t0) * long / step)
	if count > 70 then -- so many small ones would be slow, and look like a line anyway
		self:line(x0 + dx * t0, y0 + dy * t0, x0 + dx * t1, y0 + dy * t1, color, wide, 1 - (1 - (clear or 0)) * 0.6, z)
		return
	end
	for d = math.ceil(t0 * long / step) * step, t1 * long, step do
		local a, b = d / long, math.min(t1, (d + on) / long)
		self:line(x0 + dx * a, y0 + dy * a, x0 + dx * b, y0 + dy * b, color, wide, clear, z)
	end
end

function Canvas:text(s: string, x: number, y: number, color: Color3, size: number?, align: string?, bold: boolean?, z: number?, mono: boolean?)
	local e = take(self, "text", function(root)
		local g = Ui.make("TextLabel", { Size = UDim2.fromOffset(420, 20), AnchorPoint = Vector2.new(0, 0.5) }, root)
		if self.halo then
			Ui.make("UIStroke", { Color = self.halo, Thickness = 1.8, Transparency = 0.1 }, g)
		end
		return { g = g }
	end)
	local g = e.g
	size, align, z = size or 13, align or "left", z or 3
	if e.s ~= s then
		e.s = s
		g.Text = s
	end
	if e.size ~= size then
		e.size = size
		g.TextSize = size
	end
	if e.align ~= align then
		e.align = align
		g.AnchorPoint = Vector2.new(if align == "left" then 0 elseif align == "right" then 1 else 0.5, 0.5)
		g.TextXAlignment = if align == "left" then Enum.TextXAlignment.Left elseif align == "right" then Enum.TextXAlignment.Right else Enum.TextXAlignment.Center
	end
	local px, py = math.floor(x + 0.5), math.floor(y - size * 0.34 + 0.5)
	if e.x ~= px or e.y ~= py then
		e.x, e.y = px, py
		g.Position = UDim2.fromOffset(px, py)
	end
	if e.c ~= color then
		e.c = color
		g.TextColor3 = color
	end
	local font = if mono then (if bold then Ui.monoBold else Ui.mono) else if bold then Ui.bold else Ui.plain
	if e.font ~= font then
		e.font = font
		g.FontFace = font
	end
	if e.z ~= z then
		e.z = z
		g.ZIndex = z
	end
end

--- A filled disc.
function Canvas:dot(x: number, y: number, r: number, color: Color3, clear: number?, z: number?)
	local e = take(self, "dot", function(root)
		local g = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5) }, root)
		Ui.make("UICorner", { CornerRadius = UDim.new(1, 0) }, g)
		return { g = g }
	end)
	local g = e.g
	clear, z = clear or 0, z or 2
	if not (near(e.x, x, 0.2) and near(e.y, y, 0.2)) then
		e.x, e.y = x, y
		g.Position = UDim2.fromOffset(x, y)
	end
	if e.r ~= r then
		e.r = r
		g.Size = UDim2.fromOffset(r * 2, r * 2)
	end
	if e.c ~= color then
		e.c = color
		g.BackgroundColor3 = color
	end
	if e.a ~= clear then
		e.a = clear
		g.BackgroundTransparency = clear
	end
	if e.z ~= z then
		e.z = z
		g.ZIndex = z
	end
end

--- The outline of a circle, or of a square.
function Canvas:ring(x: number, y: number, r: number, color: Color3, wide: number, square: boolean?, z: number?)
	local e = take(self, if square then "square" else "ring", function(root)
		local g = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), BackgroundTransparency = 1 }, root)
		if not square then
			Ui.make("UICorner", { CornerRadius = UDim.new(1, 0) }, g)
		end
		return { g = g, edge = Ui.stroke(g, color, wide) }
	end)
	local g = e.g
	z = z or 2
	if not (near(e.x, x, 0.2) and near(e.y, y, 0.2)) then
		e.x, e.y = x, y
		g.Position = UDim2.fromOffset(x, y)
	end
	if not near(e.r, r, 0.3) then
		e.r = r
		g.Size = UDim2.fromOffset(r * 2, r * 2)
	end
	if e.c ~= color or e.w ~= wide then
		e.c, e.w = color, wide
		e.edge.Color, e.edge.Thickness = color, wide
	end
	if e.z ~= z then
		e.z = z
		g.ZIndex = z
	end
end

function Canvas:dashedRing(x: number, y: number, r: number, color: Color3, wide: number, z: number?)
	local n = math.clamp(math.floor(r * 0.7), 8, 16)
	for k = 0, n - 1 do
		local a, b = k / n * 2 * math.pi, (k + 0.58) / n * 2 * math.pi
		self:line(x + math.cos(a) * r, y + math.sin(a) * r, x + math.cos(b) * r, y + math.sin(b) * r, color, wide, 0, z or 2)
	end
end

function Canvas:box(x: number, y: number, w: number, h: number, color: Color3, clear: number?, z: number?)
	local e = take(self, "box", function(root)
		return { g = Ui.make("Frame", {}, root) }
	end)
	local g = e.g
	clear, z = clear or 0, z or 1
	if not (near(e.x, x, 0.2) and near(e.y, y, 0.2) and near(e.w, w, 0.2) and near(e.h, h, 0.2)) then
		e.x, e.y, e.w, e.h = x, y, w, h
		g.Position, g.Size = UDim2.fromOffset(x, y), UDim2.fromOffset(w, h)
	end
	if e.c ~= color then
		e.c = color
		g.BackgroundColor3 = color
	end
	if e.a ~= clear then
		e.a = clear
		g.BackgroundTransparency = clear
	end
	if e.z ~= z then
		e.z = z
		g.ZIndex = z
	end
end

--- A smooth line through many points, in as many pieces as needed: one can have a hundred points at most.
function Canvas:path(points: { Vector2 }, color: Color3, wide: number, z: number?)
	local n = #points
	for from = 1, n - 1, 99 do
		local e = take(self, "path", function(root)
			return { g = Ui.make("Path2D", {}, root) }
		end)
		local g = e.g
		local dots = {}
		for i = from, math.min(n, from + 99) do
			table.insert(dots, Path2DControlPoint.new(UDim2.fromOffset(points[i].X, points[i].Y)))
		end
		g:SetControlPoints(dots)
		if e.c ~= color then
			e.c = color
			g.Color3 = color
		end
		if e.w ~= wide then
			e.w = wide
			g.Thickness = wide
		end
		if e.z ~= (z or 1) then
			e.z = z or 1
			g.ZIndex = z or 1
		end
	end
end

-- An aircraft from above, nose up: fuselage, wings, tail, and engines or propellers. Sizes are parts of its length.
local SHAPES = {
	jet = { body = 0.115, span = 0.95, sweep = 27, chord = 0.17, root = 0.06, tail = 0.36, engines = { 0.17 } },
	wide = { body = 0.105, span = 0.94, sweep = 33, chord = 0.17, root = 0.04, tail = 0.31, engines = { 0.16 } },
	four = { body = 0.115, span = 1.08, sweep = 34, chord = 0.2, root = 0.02, tail = 0.4, engines = { 0.2, 0.35 } },
	prop = { body = 0.115, span = 1, sweep = 3, chord = 0.1, root = -0.06, tail = 0.27, engines = { 0.15 }, prop = true },
}
local KINDS = { A320 = "jet", A21N = "jet", B738 = "jet", B752 = "jet", E75L = "jet", AT76 = "prop", A333 = "wide", A359 = "wide", B789 = "wide", B77W = "wide", B748 = "four", A388 = "four" }

--- more: how many pixels wider each part is, for the edge that lies under an aircraft.
local function plane(root: GuiObject, kind: string, more: number)
	local s = SHAPES[kind]
	local g = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), BackgroundTransparency = 1 }, root)
	local parts = {}
	local function part(x: number, y: number, w: number, h: number, turn: number, round: number)
		local p = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(0.5 + x, 0.5 + y), Size = UDim2.new(w, more, h, more), Rotation = turn }, g)
		Ui.make("UICorner", { CornerRadius = UDim.new(round, 0) }, p)
		table.insert(parts, p)
	end
	-- Wings and tail are bars turned back by their sweep.
	for _, side in { -1, 1 } do
		local half = s.span / 2
		local long = half / math.cos(math.rad(s.sweep))
		part(side * half / 2, s.root + math.tan(math.rad(s.sweep)) * half / 2, long, s.chord * 0.62, side * s.sweep, 0.4)
		local t = s.tail / 2
		part(side * t / 2, 0.42 + math.tan(math.rad(s.sweep)) * t / 2 - (if s.prop then 0 else 0.03), t / math.cos(math.rad(s.sweep)), 0.075, side * s.sweep, 0.4)
		for _, e in s.engines do
			local y = s.root + math.tan(math.rad(s.sweep)) * e - 0.07
			part(side * e, y, if s.prop then 0.05 else 0.075, 0.15, 0, 0.5)
			if s.prop then
				part(side * e, y - 0.08, 0.17, 0.03, 0, 0.5)
			end
		end
	end
	part(0, 0, s.body, 1, 0, 0.5)
	return { g = g, parts = parts }
end

--- An aircraft of this type around a point: `size` pixels long, with its nose to `heading`. edge: goes round it, so that it stands out on
--- whatever it is on.
function Canvas:plane(kind: string, x: number, y: number, heading: number, size: number, color: Color3, clear: number?, z: number?, edge: Color3?)
	clear, z = clear or 0, z or 4
	if edge then
		self:shape("edge ", kind, 5, x, y, heading, size, edge, clear, z - 1)
	end
	self:shape("plane ", kind, 0, x, y, heading, size, color, clear, z)
end
function Canvas:shape(pool: string, kind: string, more: number, x: number, y: number, heading: number, size: number, color: Color3, clear: number, z: number)
	local shape = KINDS[kind] or "jet"
	local e = take(self, pool .. shape, function(root)
		return plane(root, shape, more)
	end)
	local g = e.g
	if not (near(e.x, x, 0.15) and near(e.y, y, 0.15)) then
		e.x, e.y = x, y
		g.Position = UDim2.fromOffset(x, y)
	end
	if not near(e.size, size, 0.3) then
		e.size = size
		g.Size = UDim2.fromOffset(size, size)
	end
	if not near(e.turn, heading, 0.4) then
		e.turn = heading
		g.Rotation = heading
	end
	if e.c ~= color or e.a ~= clear then
		e.c, e.a = color, clear
		for _, p in e.parts do
			p.BackgroundColor3 = color
			p.BackgroundTransparency = clear
		end
	end
	if e.z ~= z then
		e.z = z
		g.ZIndex = z
	end
end

--- How long to draw one, in pixels: true to scale, but never too small to see. How far that reaches from its middle.
function Canvas.sizeOf(perf, perMetre: number, least: number): number
	return math.max(perf.lengthM * perMetre, least * math.sqrt(perf.lengthM / 38.5))
end
function Canvas.reachOf(perf, size: number): number
	return size / 2 * math.max(1, perf.spanM / perf.lengthM)
end

return Canvas
