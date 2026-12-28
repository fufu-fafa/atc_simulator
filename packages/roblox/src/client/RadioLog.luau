--!nocheck
-- What has been said on the radio, the newest line at the bottom.

local Ui = require(script.Parent.Ui)
local C = Ui.C

local RadioLog = {}
RadioLog.__index = RadioLog
local KEEP = 60

function RadioLog.new(parent: Instance, x: number, y: number, w: number, h: number)
	Ui.make("Frame", { Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, 1), BackgroundColor3 = C.line, ZIndex = 5 }, parent)
	local box = Ui.scroll(parent, x + 12, y + 4, w - 18, h - 6, 3)
	return setmetatable({ box = box, w = w - 34, written = 0, lines = {} }, RadioLog)
end

--- The same over the bottom of a map, where there is no room beside it: the last lines, a little see-through.
function RadioLog.over(map: Instance, w: number)
	local back = Ui.make("Frame", { AnchorPoint = Vector2.new(0, 1), Position = UDim2.new(0, 8, 1, -42), Size = UDim2.fromOffset(w, 60), BackgroundColor3 = C.paper, BackgroundTransparency = 0.3, ZIndex = 6 }, map)
	Ui.corner(back, 6)
	local self = RadioLog.new(back, 0, 0, w, 60)
	self.back = back
	return self
end

function RadioLog:clear()
	for _, l in self.lines do
		l:Destroy()
	end
	self.lines, self.written, self.of = {}, 0, nil
end

--- log: the lines of a session. tower: whether Tower is someone else, whose name then goes before what it says.
function RadioLog:draw(log, tower: boolean)
	if self.of ~= log then
		self:clear()
		self.of = log
	end
	if self.written == #log then
		return
	end
	local box = self.box
	local stick = box.CanvasPosition.Y + box.AbsoluteWindowSize.Y > box.AbsoluteCanvasSize.Y - 40
	for i = math.max(self.written + 1, #log - KEEP + 1), #log do
		local l = log[i]
		local color = if l.from == "pilot" then C.mag elseif l.from == "alert" then C.red elseif l.from == "note" then C.amber else C.ink
		local row = Ui.make("Frame", { Size = UDim2.new(1, -10, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 1, LayoutOrder = i }, box)
		Ui.make("TextLabel", { Size = UDim2.fromOffset(42, 16), Text = Ui.clock(math.max(0, l.time)), TextColor3 = C.soft, TextSize = 13 }, row)
		Ui.make("TextLabel", { Position = UDim2.fromOffset(44, 0), Size = UDim2.fromOffset(self.w - 44, 0), AutomaticSize = Enum.AutomaticSize.Y, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Top, Text = if l.from == "Tower" and tower then `Tower: {l.text}` else l.text, TextColor3 = color, TextSize = 13.5, FontFace = if l.from == "alert" then Ui.bold else Ui.plain }, row)
		table.insert(self.lines, row)
	end
	while #self.lines > KEEP do
		table.remove(self.lines, 1):Destroy()
	end
	self.written = #log
	if stick then
		task.defer(function()
			box.CanvasPosition = Vector2.new(0, 1e6)
		end)
	end
end

return RadioLog
