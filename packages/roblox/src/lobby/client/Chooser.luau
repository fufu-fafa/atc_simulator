--!nocheck
-- Choosing a shift in a crew room, over the whole window: the airport, the rules, and the shifts there are for a crew. The host chooses, or
-- lets everyone vote.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local Places = require(ATC.Places)
local Cards = require(script.Parent.Cards)
local Crew = require(script.Parent.Crew)
local Rooms = require(script.Parent.Rooms)
local Ui = require(script.Parent.Ui)

local C = Ui.C
local W, H = Ui.W, Ui.H
local DESKS = { "radar", "tower", "ground" }
local me = Players.LocalPlayer
local Chooser = {}
Chooser.__index = Chooser

--- tell(what, v): to the server.
function Chooser.new(parent: Instance, tell: (string, any) -> ())
	local self = setmetatable({ tell = tell, open = false, place = Places.list[1], shown = nil }, Chooser)
	local gui = Ui.make("ScreenGui", { Name = "Chooser", ResetOnSpawn = false, Enabled = false, DisplayOrder = 8, IgnoreGuiInset = false, ZIndexBehavior = Enum.ZIndexBehavior.Sibling }, parent)
	self.gui = gui
	Ui.make("Frame", { Position = UDim2.fromOffset(0, -80), Size = UDim2.new(1, 0, 1, 80), BackgroundColor3 = C.paper, Active = true }, gui)
	local g = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0), Position = UDim2.fromScale(0.5, 0), Size = UDim2.fromOffset(W, H), BackgroundColor3 = C.paper, ClipsDescendants = true }, gui)
	local scale = Ui.make("UIScale", { Scale = 1 }, g)
	local function fit()
		local s = gui.AbsoluteSize
		scale.Scale = math.max(0.1, math.min(s.X / W, s.Y / H))
	end
	gui:GetPropertyChangedSignal("AbsoluteSize"):Connect(fit)
	fit()

	-- Who chooses. Only the host can say so.
	self.who = {}
	for i, v in { { false, "I choose" }, { true, "The crew votes" } } do
		self.who[v[1]] = Ui.button(g, v[2], { Position = UDim2.fromOffset(36 + (i - 1) * 172, 24), Size = UDim2.fromOffset(164, 42), TextSize = 18 }, function()
			tell("votes", v[1])
		end)
	end
	self.title = Ui.label(g, 398, 18, W - 398 - 180, 28, { TextSize = 22, FontFace = Ui.bold, TextTruncate = Enum.TextTruncate.AtEnd })
	self.words = Ui.label(g, 398, 46, W - 398 - 180, 36, { TextSize = 14, TextColor3 = C.soft, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Top, Visible = not Ui.compact })
	Ui.button(g, "Close", { Position = UDim2.fromOffset(W - 156, 24), Size = UDim2.fromOffset(120, 42), TextSize = 17 }, function()
		self:show(false)
	end)
	self.light = Cards.airports(g, 36, 98, function(place)
		self.place = place
		self:update()
	end)
	local x = 36 + 430 * 2 + 10
	self.rules = {}
	for i, v in { { false, "Relaxed" }, { true, "Realistic" } } do
		self.rules[v[1]] = Ui.button(g, v[2], { Position = UDim2.fromOffset(x + (i - 1) * 118, 98), Size = UDim2.fromOffset(112, 38), TextSize = 16 }, function()
			tell("rules", v[1])
		end)
	end
	self.mistakes = Ui.label(g, x, 142, W - x - 36, 44, { TextSize = 13, TextColor3 = C.soft, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Top })
	self.cards = Ui.make("ScrollingFrame", { Position = UDim2.fromOffset(36, 200), Size = UDim2.fromOffset(W - 60, H - 214), BackgroundTransparency = 1, CanvasSize = UDim2.new(), ScrollBarThickness = 8, ScrollBarImageColor3 = C.soft, ScrollingDirection = Enum.ScrollingDirection.Y }, g)
	return self
end

function Chooser:show(on: boolean)
	self.open = on
	self.gui.Enabled = on
	if on then
		self.place = Rooms.look(Rooms.mine()).place
		self.shown = nil
		self:update()
	end
end
--- Brings it up to date. The cards are only made again when something on them is different.
function Chooser:update()
	if not self.open then
		return
	end
	local n = Rooms.mine()
	local room = n and Rooms.look(n)
	if not room or room.leaving or not (room.mine or room.votes) then
		self:show(false)
		return
	end
	for votes, b in self.who do
		b:show(room.mine)
		b:style(if votes == room.votes then "on" else "plain")
	end
	Ui.set(self.title, { Text = if room.votes then "Vote for a shift" else "Choose a shift for your crew" })
	Ui.set(self.words, { Text = "Radar brings the aircraft in, Tower lands them, Ground takes them to their gates, and the same the other way round." .. (if room.votes then " The shift with the most votes is flown." else "") })
	for realistic, b in self.rules do
		b:style(if realistic == room.realistic then "on" else "plain")
		b:enable(room.mine)
	end
	Ui.set(self.mistakes, { Text = if room.realistic then "Three mistakes at one desk, or a collision, end the shift for everyone." else "Mistakes only cost points." })
	self.light(self.place)

	local picks, now = {}, `{room.place.id}|{room.id}`
	for _, p in room.crew do
		local pick = p:GetAttribute("Pick")
		if pick then
			picks[pick] = picks[pick] or {}
			table.insert(picks[pick], if p == me then "You" else p.DisplayName)
		end
	end
	local key = `{self.place.id} {now} {room.votes} {me:GetAttribute("Pick")}`
	for name, who in picks do
		key ..= ` {name}: {table.concat(who, ", ")}`
	end
	if key == self.shown then
		return
	end
	self.shown = key
	local at = self.cards.CanvasPosition
	self.cards:ClearAllChildren()
	Cards.deal(self.cards, W - 72, H - 218, Places.crews(self.place), 0, function(card, add, s, cw, ch)
		add(s.teaches, C.soft)
		for i, desk in DESKS do
			add(`{Crew.NAMES[desk]}: {s.brief[i]}`, C.ink)
		end
		local name = `{self.place.id}|{s.id}`
		local mine = if room.votes then me:GetAttribute("Pick") == name else now == name
		if mine then
			card.UIStroke.Color, card.UIStroke.Thickness = C.mag, 2
		end
		Ui.button(card, if room.votes then (if mine then "Your vote" else `Vote for {s.id}`) elseif mine then "Chosen" else `Choose {s.id}`, { Position = UDim2.fromOffset(16, ch - 48), Size = UDim2.fromOffset(112, 36), TextSize = 16 }, function()
			if room.votes then
				self.tell("pick", if mine then nil else name)
			else
				self.tell("pick", name)
				self:show(false)
			end
		end):style(if mine then "on" else "main")
		local who = picks[name]
		if who then
			Ui.label(card, 142, ch - 48, cw - 156, 36, { Text = table.concat(who, ", "), TextSize = 14, TextColor3 = C.amber, FontFace = Ui.bold, TextTruncate = Enum.TextTruncate.AtEnd })
		end
	end)
	self.cards.CanvasPosition = at
end

return Chooser
