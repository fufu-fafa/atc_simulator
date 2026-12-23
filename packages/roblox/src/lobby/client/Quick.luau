--!nocheck
-- Quick join, at the bottom of the picture while the player is in the hall: one button, and the desk they would like.

local Players = game:GetService("Players")
local UserInputService = game:GetService("UserInputService")
local Ui = require(script.Parent.Ui)

local C = Ui.C
local me = Players.LocalPlayer
local Quick = {}
Quick.__index = Quick

local DESKS = { { "any", "Any desk" }, { "radar", "Radar" }, { "tower", "Tower" }, { "ground", "Ground" } }
--- How wide a choice is, how high, and how wide the button. On a phone the button has a row of its own, between the stick and the button to jump.
local EACH, HIGH, WIDE, GAP, EDGE = 92, 40, 204, 6, 10
if Ui.compact then
	EACH, HIGH, WIDE, EDGE = 80, 30, 4 * 80 + 3 * 6, 8
end

--- press(desk): the desk is nil if the player does not mind.
function Quick.new(parent: ScreenGui, press: (string?) -> ())
	local self = setmetatable({ want = "any", rows = {} }, Quick)
	local choices = 4 * EACH + 3 * GAP
	local size = if Ui.compact then Vector2.new(choices + 2 * EDGE, HIGH + 40 + GAP + 2 * EDGE) else Vector2.new(choices + 2 * GAP + WIDE + 2 * EDGE, HIGH + 2 * EDGE)
	local box = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 1), Position = UDim2.new(0.5, 0, 1, -12), Size = UDim2.fromOffset(size.X, size.Y), BackgroundColor3 = C.paper, BackgroundTransparency = 0.04, Active = true, Visible = false }, parent)
	Ui.corner(box, 10)
	Ui.stroke(box, C.line)
	self.box = box
	self.choices = {}
	for i, d in DESKS do
		self.choices[d[1]] = Ui.button(box, d[2], { Position = UDim2.fromOffset(EDGE + (i - 1) * (EACH + GAP), EDGE), Size = UDim2.fromOffset(EACH, HIGH), TextSize = if Ui.compact then 14 else 16 }, function()
			self.want = d[1]
			self:draw()
		end)
	end
	self.button = Ui.button(box, "", { Position = if Ui.compact then UDim2.fromOffset(EDGE, EDGE + HIGH + GAP) else UDim2.fromOffset(EDGE + choices + 2 * GAP, EDGE), Size = UDim2.fromOffset(WIDE, 40), TextSize = 17 }, function()
		self:go()
	end)
	self.button:style("main")
	self.press = press
	self:draw()
	return self
end

function Quick:go()
	if self.box.Visible and not me:GetAttribute("Quick") then
		self.press(if self.want == "any" then nil else self.want)
	end
end
function Quick:draw()
	local busy = me:GetAttribute("Quick") == true
	for desk, b in self.choices do
		b:style(if desk == self.want then "on" else "plain")
		b:enable(not busy)
	end
	self.button:text(if busy then "Looking for a crew…" else "Quick join" .. (if UserInputService.PreferredInput == Enum.PreferredInput.KeyboardAndMouse then "  Q" else ""))
	self.button:enable(not busy)
end
--- A few times a second. on: the player is in the hall, and nothing else is in front of them.
function Quick:update(on: boolean)
	Ui.set(self.box, { Visible = on })
	if on then
		self:draw()
	end
end

return Quick
