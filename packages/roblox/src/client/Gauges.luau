--!nocheck
-- Cockpit-style gauges: white shows the aircraft now, pink shows the instruction. Press or drag one to choose a value. From instruments.ts.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local sim = require(ReplicatedStorage:WaitForChild("ATC").Sim.index)
local Ui = require(script.Parent.Ui)
local Canvas = require(script.Parent.Canvas)

local C = Ui.C
local WHITE = Color3.fromRGB(242, 245, 243)
local Gauges = {}

--- A small arrow made of a turned square, half hidden behind the edge of the scale.
local function pointer(parent: Instance, color: Color3, hollow: boolean?)
	local g = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Size = UDim2.fromOffset(12, 12), Rotation = 45, BackgroundColor3 = color, ZIndex = 5 }, parent)
	local edge = if hollow then Ui.stroke(g, color, 2) else nil
	return g, edge
end

local function setBug(self, set: number?, fresh: boolean, place: (number) -> ())
	self.bug.Visible = set ~= nil
	if set then
		place(set)
		self.bug.BackgroundColor3 = if fresh then C.mag else C.face
	end
end

--- North stays at the top, like the map, and the aircraft turns to point at the heading being flown.
function Gauges.dial(parent: Instance, x: number, y: number, size: number)
	local root = Ui.frame(parent, x, y, size, size, { BackgroundColor3 = C.rim, Active = true })
	Ui.make("UICorner", { CornerRadius = UDim.new(1, 0) }, root)
	local face = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(0.5, 0.5), Size = UDim2.new(1, -12, 1, -12), BackgroundColor3 = C.face }, root)
	Ui.make("UICorner", { CornerRadius = UDim.new(1, 0) }, face)
	local R = size / 2
	local function around(deg: number, far: number): UDim2
		local a = math.rad(deg)
		return UDim2.fromOffset(R + math.sin(a) * far, R - math.cos(a) * far)
	end
	for d = 0, 355, 5 do
		local long = if d % 10 == 0 then R * 0.11 else R * 0.055
		Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Position = around(d, R - 8 - long / 2), Size = UDim2.fromOffset(1.6, long), Rotation = d, BackgroundColor3 = WHITE, ZIndex = 2 }, root)
	end
	for d = 0, 330, 30 do
		Ui.make("TextLabel", { AnchorPoint = Vector2.new(0.5, 0.5), Position = around(d, R * 0.64), Size = UDim2.fromOffset(30, 20), Text = if d == 0 then "N" elseif d == 90 then "E" elseif d == 180 then "S" elseif d == 270 then "W" else tostring(d // 10), TextXAlignment = Enum.TextXAlignment.Center, TextColor3 = if d % 90 == 0 then C.amber else WHITE, FontFace = Ui.bold, TextSize = 15, ZIndex = 2 }, root)
	end
	local bug, edge = pointer(root, C.mag, true)
	local self = { root = root, bug = bug, edge = edge }
	local index = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Size = UDim2.fromOffset(3, R * 0.2), BackgroundColor3 = WHITE, ZIndex = 4 }, root)
	local craft = Canvas.new(root, 4)
	function self:draw(now: number, set: number?, fresh: boolean, kind: string?)
		if self.now ~= math.floor(now * 2) or self.kind ~= kind then
			self.now, self.kind = math.floor(now * 2), kind
			index.Position, index.Rotation = around(now, R - 6 - R * 0.1), now
			craft:begin()
			if kind then
				craft:plane(kind, R, R, now, R * 0.82, WHITE)
			end
			craft:finish()
		end
		setBug(self, set, fresh, function(v)
			self.bug.Position, self.bug.Rotation = around(v, R - 8), v + 45
		end)
	end
	--- The value under a place on it, or nil too close to the middle to mean a direction.
	function self:at(px: number, py: number): number?
		local dx, dy = px - R, py - R
		return if math.sqrt(dx * dx + dy * dy) < size * 0.1 then nil else sim.norm360(math.deg(math.atan2(dx, -dy)))
	end
	return self
end

--- A fixed vertical scale with one pointer on each side.
function Gauges.tape(parent: Instance, x: number, y: number, w: number, h: number, low: number, high: number, minor: number, major: number, first: number, unit: string, label: (number) -> string)
	local root = Ui.frame(parent, x, y, w, h, { BackgroundColor3 = C.rim, Active = true })
	Ui.corner(root, 6)
	local face = Ui.frame(root, 3, 3, w - 6, h - 6, { BackgroundColor3 = C.face })
	Ui.corner(face, 4)
	local top, bottom = 14, h - 26
	local function level(v: number): number
		return bottom - (math.clamp(v, low, high) - low) / (high - low) * (bottom - top)
	end
	for v = low, high, minor do
		local big = (v - first) % major == 0
		local long = if big then 9 else 5
		for _, s in { 0, 1 } do
			Ui.make("Frame", { AnchorPoint = Vector2.new(s, 0.5), Position = UDim2.fromOffset(if s == 0 then 15 else w - 15, level(v)), Size = UDim2.fromOffset(long, 1.4), BackgroundColor3 = WHITE, ZIndex = 2 }, root)
		end
		if big then
			Ui.make("TextLabel", { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromOffset(w / 2, level(v)), Size = UDim2.fromOffset(40, 14), Text = label(v), TextXAlignment = Enum.TextXAlignment.Center, TextColor3 = WHITE, FontFace = Ui.bold, TextSize = 12, ZIndex = 3 }, root)
		end
	end
	Ui.make("TextLabel", { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromOffset(w / 2, h - 12), Size = UDim2.fromOffset(w, 12), Text = unit, TextXAlignment = Enum.TextXAlignment.Center, TextColor3 = C.soft, TextSize = 10, ZIndex = 3 }, root)
	local now = pointer(root, WHITE)
	now.Size = UDim2.fromOffset(9, 9)
	local bug, edge = pointer(root, C.mag, true)
	bug.Size = UDim2.fromOffset(9, 9)
	local self = { root = root, bug = bug, edge = edge }
	function self:draw(v: number, set: number?, fresh: boolean)
		now.Position = UDim2.fromOffset(9, level(v))
		setBug(self, set, fresh, function(s)
			self.bug.Position = UDim2.fromOffset(w - 9, level(s))
		end)
	end
	function self:at(_: number, py: number): number?
		return low + (bottom - math.clamp(py, top, bottom)) / (bottom - top) * (high - low)
	end
	return self
end

return Gauges
