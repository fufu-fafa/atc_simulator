--!nocheck
-- The part of a map that does not move: coast, runways, taxiways, buildings. It is drawn once, inside one large frame that stands for the
-- whole world; going to another place or zooming only moves that frame and changes its size.

local Ui = require(script.Parent.Ui)

local MapLayer = {}
MapLayer.__index = MapLayer

--- span: how much of the world the frame stands for, in the units of the map. The middle of the frame is the middle of the world.
function MapLayer.new(parent: GuiObject, span: number, z: number)
	local root = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), BackgroundTransparency = 1, ZIndex = z, Active = false }, parent)
	return setmetatable({ root = root, span = span, sized = {}, names = {}, marks = {}, scale = 0 }, MapLayer)
end

function MapLayer:clear()
	self.root:ClearAllChildren()
	self.sized, self.names, self.marks, self.scale = {}, {}, {}, 0
end

function MapLayer:place(x: number, y: number): UDim2
	return UDim2.fromScale(0.5 + x / self.span, 0.5 - y / self.span)
end

--- A line through these points ({ {x, y}, ... }). wide: in pixels, or with `real` in the units of the map, but at least `least` pixels. more: so many
--- pixels on top of that. from: hidden while it is narrower than this.
function MapLayer:path(points, color: Color3, wide: number, options)
	options = options or {}
	local n = #points
	for from = 1, n - 1, 99 do
		local g = Instance.new("Path2D")
		g.Color3, g.Thickness, g.ZIndex = color, wide, options.z or 1
		g.Parent = options.into or self.root
		local dots = {}
		for i = from, math.min(n, from + 99) do
			local p = points[i]
			table.insert(dots, Path2DControlPoint.new(self:place(p[1] or p.x, p[2] or p.y)))
		end
		g:SetControlPoints(dots)
		if options.real then
			table.insert(self.sized, { g = g, wide = wide, least = options.least or 1, more = options.more or 0, from = options.from })
		end
	end
end

--- A circle, as four curves.
function MapLayer:circle(x: number, y: number, r: number, color: Color3, wide: number, z: number?)
	local g = Instance.new("Path2D")
	g.Color3, g.Thickness, g.ZIndex, g.Closed = color, wide, z or 1, true
	g.Parent = self.root
	local k, s = 0.5522847 * r / self.span, r / self.span
	local dots = {}
	for _, d in { { 1, 0 }, { 0, 1 }, { -1, 0 }, { 0, -1 } } do
		local tangent = UDim2.fromScale(-d[2] * k, d[1] * k)
		table.insert(dots, Path2DControlPoint.new(self:place(x, y) + UDim2.fromScale(d[1] * s, d[2] * s), UDim2.fromScale(d[2] * k, -d[1] * k), tangent))
	end
	g:SetControlPoints(dots)
	return g
end

--- Fills an outline with bars that lie along `angle`, degrees clockwise from east on the screen: airports are laid out along their runways, so few are needed.
function MapLayer:fill(points: { Vector2 }, color: Color3, angle: number, thick: number, z: number?)
	local a = math.rad(angle)
	local c, s = math.cos(a), math.sin(a)
	-- Turned so that the bars are level. On the screen y goes down, so the map's y is turned over first.
	local q = {}
	for i, p in points do
		local x, y = p.X, -p.Y
		q[i] = Vector2.new(x * c + y * s, y * c - x * s)
	end
	local levels, low, high = {}, math.huge, -math.huge
	for _, p in q do
		low, high = math.min(low, p.Y), math.max(high, p.Y)
		table.insert(levels, p.Y)
	end
	for y = low, high, thick do
		table.insert(levels, y)
	end
	table.sort(levels)
	-- Corners that are nearly level would only give bars as thin as a hair.
	local cuts = { low }
	for _, y in levels do
		if y - cuts[#cuts] > thick * 0.3 and high - y > thick * 0.3 then
			table.insert(cuts, y)
		end
	end
	table.insert(cuts, high)
	for i = 1, #cuts - 1 do
		local y0, y1 = cuts[i], cuts[i + 1]
		local y = (y0 + y1) / 2
		local at = {}
		for k, p in q do
			local r = q[k % #q + 1]
			if (p.Y <= y) ~= (r.Y <= y) then
				table.insert(at, p.X + (r.X - p.X) * (y - p.Y) / (r.Y - p.Y))
			end
		end
		table.sort(at)
		for k = 1, #at - 1, 2 do
			local x = (at[k] + at[k + 1]) / 2
			local mx, my = x * c - y * s, x * s + y * c
			local g = Instance.new("Frame")
			g.AnchorPoint = Vector2.new(0.5, 0.5)
			g.BorderSizePixel = 0
			g.BackgroundColor3 = color
			g.Position = self:place(mx, -my)
			g.Size = UDim2.fromScale((at[k + 1] - at[k]) / self.span, (y1 - y0) * 1.03 / self.span)
			g.Rotation = angle
			g.ZIndex = z or 1
			g.Parent = self.root
		end
	end
end

--- A name that is shown from one scale on, up to another.
function MapLayer:name(text: string, x: number, y: number, color: Color3, size: number, options)
	options = options or {}
	local g = Ui.make("TextLabel", { AnchorPoint = Vector2.new(0.5, 0.5), Position = self:place(x, y) + UDim2.fromOffset(options.dx or 0, options.dy or 0), Size = UDim2.fromOffset(200, 20), Text = text, TextColor3 = color, TextSize = size, TextXAlignment = options.align or Enum.TextXAlignment.Center, ZIndex = options.z or 5, FontFace = if options.bold then Ui.bold else Ui.plain, Visible = false }, self.root)
	table.insert(self.names, { g = g, from = options.from or 0, to = options.to or math.huge })
	return g
end

--- Small arrows for a direction, in place of those that were there. list: where, which way (`heading`), and `from`, the scale from which there is room.
function MapLayer:arrows(list, color: Color3, z: number)
	for _, m in self.marks do
		m.g:Destroy()
	end
	self.marks = {}
	for i, a in list do
		local g = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Position = self:place(a.at.x, a.at.y), Size = UDim2.fromOffset(10, 10), Rotation = a.heading, BackgroundTransparency = 1, ZIndex = z, Visible = self.scale >= a.from }, nil)
		for _, side in { -1, 1 } do
			Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(0.5 + side * 0.19, 0.5), Size = UDim2.fromScale(0.62, 0.15), Rotation = side * 48, BackgroundColor3 = color }, g)
		end
		g.Parent = self.root
		self.marks[i] = { g = g, from = a.from, to = math.huge }
	end
end

--- Moves the world: `x`, `y` is where its middle comes on the parent, in pixels, and `scale` the pixels for each unit of the map.
function MapLayer:show(x: number, y: number, scale: number)
	if not (self.x and math.abs(self.x - x) < 0.1 and math.abs(self.y - y) < 0.1) then
		self.x, self.y = x, y
		self.root.Position = UDim2.fromOffset(x, y)
	end
	if math.abs(scale / math.max(1e-9, self.drawn or 0) - 1) > 1e-4 then
		self.drawn = scale
		self.root.Size = UDim2.fromOffset(self.span * scale, self.span * scale)
	end
	-- Lines with a real width follow in steps: there are hundreds of them.
	if self.scale == 0 or math.abs(scale / self.scale - 1) > 0.03 then
		self.scale = scale
		for _, l in self.sized do
			l.g.Thickness = math.clamp(l.wide * scale + l.more, l.least, 97 + l.more)
			if l.from then
				l.g.Visible = l.wide * scale >= l.from
			end
		end
		for _, l in { self.names, self.marks } do
			for _, n in l do
				local on = scale >= n.from and scale < n.to
				if n.g.Visible ~= on then
					n.g.Visible = on
				end
			end
		end
	end
end

return MapLayer
