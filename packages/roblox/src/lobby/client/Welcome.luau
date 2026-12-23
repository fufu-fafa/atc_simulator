--!nocheck
-- What comes up for someone who is new: the lessons, one for each desk. They are in the tower, so picking one means to go there. Whoever would
-- rather look round first, or walks into a crew room, is not asked again.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local Places = require(ATC.Places)
local Crew = require(script.Parent.Crew)
local Ui = require(script.Parent.Ui)

local C = Ui.C
local me = Players.LocalPlayer
local Welcome = {}
Welcome.__index = Welcome

--- The card, what is left free around its edge, and the lessons on it, with the gap between two of them. On a phone it says less.
local WIDE, EDGE, ROW, GAP = 620, 22, 74, 8
if Ui.compact then
	WIDE, EDGE, ROW, GAP = 560, 14, 60, 6
end

--- on: start(id) goes to a lesson, later() is called when the player does not want one now.
function Welcome.new(parent: Instance, on)
	local self = setmetatable({ on = on, open = false, done = false, rows = {} }, Welcome)
	-- The hall stays in sight, but nothing there can be pressed by mistake, nor the stick and the button to jump on a phone.
	local gui = Ui.make("ScreenGui", { Name = "Welcome", ResetOnSpawn = false, Enabled = false, DisplayOrder = 8, ZIndexBehavior = Enum.ZIndexBehavior.Sibling }, parent)
	self.gui = gui
	Ui.make("Frame", { Position = UDim2.fromOffset(0, -80), Size = UDim2.new(1, 0, 1, 80), BackgroundColor3 = C.deep, BackgroundTransparency = 0.4, Active = true }, gui)
	local card = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(0.5, 0.5), BackgroundColor3 = C.paper, Active = true, ZIndex = 2 }, gui)
	Ui.corner(card, 12)
	Ui.stroke(card, C.line)
	local inside, y = WIDE - 2 * EDGE, EDGE - 4
	self.title = Ui.label(card, EDGE, y, inside - 110, 34, { FontFace = Ui.bold, TextWrapped = true })
	self.later = Ui.button(card, "Not now", { Position = UDim2.fromOffset(WIDE - EDGE - 96, y), Size = UDim2.fromOffset(96, 34), TextSize = 15 }, function()
		self.done = true
		self:show(false)
		on.later()
	end)
	y += 36
	if not Ui.compact then
		Ui.label(card, EDGE, y, inside, 22, { Text = "Each one shows you a desk step by step. Time stands still while you read.", TextSize = 16, TextColor3 = C.soft })
		y += 22 + 14
	else
		y += 6
	end
	for _, place in Places.list do
		for _, l in place.lessons do
			local desk = Places.shift(place, l.id)
			local g = Ui.frame(card, EDGE, y, inside, ROW, { BackgroundColor3 = C.deep })
			Ui.corner(g, 8)
			Ui.frame(g, 0, 8, 5, ROW - 16, { BackgroundColor3 = Crew.COLORS[desk] })
			Ui.label(g, 20, if Ui.compact then 3 else 8, inside - 20 - 128, 22, { Text = `{l.name}  <font size="{if Ui.compact then 13 else 14}" weight="500" color="#{C.soft:ToHex()}">about {l.minutes} minutes</font>`, RichText = true, TextSize = if Ui.compact then 16 else 18, FontFace = Ui.bold })
			Ui.label(g, 20, if Ui.compact then 25 else 31, inside - 20 - 128, 34, { Text = l.about, TextSize = if Ui.compact then 13 else 15, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Top })
			local b = Ui.button(g, "Start", { AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -12, 0.5, 0), Size = UDim2.fromOffset(104, 40), TextSize = 16 }, function()
				self.problem = nil
				on.start(l.id)
			end)
			-- Most begin with the first one.
			b:style(if #self.rows == 0 then "main" else "plain")
			table.insert(self.rows, { id = l.id, button = b })
			y += ROW + GAP
		end
	end
	y += EDGE - GAP
	if not Ui.compact then
		Ui.label(card, EDGE, y - 10, inside, 20, { Text = "You find them later as well: in the tower, under Shifts and then On your own.", TextSize = 14, TextColor3 = C.soft })
		y += 26
	end
	card.Size = UDim2.fromOffset(WIDE, y)
	local scale = Ui.make("UIScale", {}, card)
	local function fit()
		scale.Scale = math.max(0.3, math.min(1, (gui.AbsoluteSize.X - 16) / WIDE, (gui.AbsoluteSize.Y - 16) / y))
	end
	gui:GetPropertyChangedSignal("AbsoluteSize"):Connect(fit)
	fit()
	return self
end

function Welcome:show(open: boolean)
	self.open = open
	Ui.set(self.gui, { Enabled = open })
end
--- Why it did not work, until the next try.
function Welcome:say(words: string)
	self.problem = words
end
--- A few times a second. sees: the hall is there to be seen. found: the player is in a crew room.
function Welcome:update(sees: boolean, found: boolean)
	self.done = self.done or found
	self:show(sees and not self.done and me:GetAttribute("New") == true)
	if self.open then
		local to, why = me:GetAttribute("Lesson"), self.problem
		Ui.set(self.title, { Text = why or "New here? Start with a lesson", TextColor3 = if why then C.red else C.ink, TextSize = if why then 15 elseif Ui.compact then 20 else 25 })
		self.later:enable(to == nil)
		for _, r in self.rows do
			r.button:text(if r.id == to then "On the way…" else "Start")
			r.button:enable(to == nil)
		end
	end
end

return Welcome
