--!nocheck
-- A crew from the lobby, as its players see it in the tower: a button in the bar at the top, whatever they look at, that opens the list of the crew
-- and the way back to the lobby. Below it stands what concerns all of them: a vote to remove someone, and who is about to go back.

local Players = game:GetService("Players")
local Crew = require(script.Parent.Crew)
local Ui = require(script.Parent.Ui)

local C = Ui.C
local me = Players.LocalPlayer
local CrewBar = {}
CrewBar.__index = CrewBar

local WIDE = 348
--- How long one has to confirm that one leaves in the middle of a shift.
local SURE_S = 4

--- board: ATC.Crew. act: the remote that Crew.luau on the server listens to.
function CrewBar.new(board: Configuration, act: RemoteEvent)
	local self = setmetatable({ board = board, act = act, open = false, sure = 0, rest = 1 }, CrewBar)
	local playerGui = me:WaitForChild("PlayerGui")
	-- The bar at the top belongs to Roblox. This is the part of it that is free.
	local bar = Ui.make("ScreenGui", { Name = "CrewButton", ResetOnSpawn = false, ScreenInsets = Enum.ScreenInsets.TopbarSafeInsets, DisplayOrder = 6 }, playerGui)
	self.button = Ui.button(bar, "Crew", { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(0.5, 0.5), Size = UDim2.fromOffset(112, 34), TextSize = 15 }, function()
		self.open = not self.open
		self:draw()
	end)
	local gui = Ui.make("ScreenGui", { Name = "Crew", ResetOnSpawn = false, DisplayOrder = 6, ZIndexBehavior = Enum.ZIndexBehavior.Sibling }, playerGui)
	local column = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0), Size = UDim2.fromOffset(WIDE, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 1 }, gui)
	Ui.list(column, 8).HorizontalAlignment = Enum.HorizontalAlignment.Center
	self.gui, self.column = gui, column

	local function members(): { Player }
		return Players:GetPlayers()
	end
	local on = {
		board = function()
			return board
		end,
		members = members,
		about = function(p: Player): string
			local desk = Crew.NAMES[p:GetAttribute("Desk")]
			return (desk or "At no desk") .. (if p:GetAttribute("Home") then ", goes back to the lobby" elseif p:GetAttribute("Away") then ", away" elseif p:GetAttribute("Solo") then ", in a shift alone" else "")
		end,
		remove = function(p: Player)
			act:FireServer("remove", p)
		end,
		ballot = function(yes: boolean)
			act:FireServer("ballot", yes)
		end,
	}
	self.ballot = Crew.ballot(column, on)
	self.going = Crew.card(column, C.line, 2, { { "Come along", 112, function()
		self:home(not me:GetAttribute("Home"))
	end } })
	local panel = Ui.make("Frame", { Size = UDim2.fromOffset(WIDE, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundColor3 = C.paper, Active = true, Visible = false, LayoutOrder = 3 }, column)
	Ui.corner(panel, 10)
	Ui.stroke(panel, C.line)
	Ui.pad(panel, 16, 14)
	Ui.list(panel, 8)
	self.panel = panel
	Ui.make("TextLabel", { Size = UDim2.new(1, 0, 0, 24), Text = "Your crew", TextSize = 19, FontFace = Ui.bold }, panel)
	self.scroll = Ui.scroll(panel, 0, 0, WIDE - 32, 0, 0)
	self.list, self.names = Crew.list(self.scroll, WIDE - 44, on)
	-- Whether others can join from the lobby. The host decides, as in the crew room.
	self.door = Ui.make("Frame", { Size = UDim2.new(1, 0, 0, 34), BackgroundTransparency = 1, LayoutOrder = 8 }, panel)
	self.doorWords = Ui.label(self.door, 0, 0, WIDE - 32, 34, { TextSize = 14, TextColor3 = C.soft })
	self.doors = {}
	for i, v in { { "open", "Open" }, { "locked", "Locked" } } do
		self.doors[v[1]] = Ui.button(self.door, v[2], { AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, (i - 2) * 86, 0, 0), Size = UDim2.fromOffset(80, 34), TextSize = 14 }, function()
			act:FireServer("access", v[1])
		end)
	end
	self.back = Ui.button(panel, "", { Size = UDim2.new(1, 0, 0, 38), TextSize = 15, LayoutOrder = 9 }, function()
		if me:GetAttribute("Home") then
			self:home(false)
		elseif self:working() and os.clock() > self.sure then
			self.sure = os.clock() + SURE_S
			self:draw()
		else
			self:home(true)
		end
	end)
	return self
end
--- Is a shift going on?
function CrewBar:working(): boolean
	return self.board:GetAttribute("Shift") ~= nil and not self.board:GetAttribute("Over")
end
--- Says that this player wants to go back to the lobby, or stays after all.
function CrewBar:home(on: boolean)
	self.sure = 0
	self.act:FireServer("home", on)
end

function CrewBar:draw()
	local list, going, mine = Players:GetPlayers(), {}, me:GetAttribute("Home") == true
	for _, p in list do
		if p:GetAttribute("Home") and p ~= me then
			table.insert(going, p.DisplayName)
		end
	end
	local leaves = self.board:GetAttribute("Leaves")
	self.button:text(`Crew  {#list}`)
	self.button:style(if self.open then "on" elseif self.board:GetAttribute("Vote") then "due" else "plain")
	self.ballot()
	-- Those who go back wait a moment for the others.
	Ui.set(self.going.frame, { Visible = leaves ~= nil and (mine or #going > 0) })
	if leaves then
		local s = math.ceil(Crew.left(leaves))
		Ui.set(self.going.title, { Text = if mine then "You go back to the lobby." else `{Ui.both(going)} {if #going > 1 then "go" else "goes"} back to the lobby.` })
		Ui.set(self.going.words, { Text = if mine and #going > 0 then `With {Ui.both(going)}, in {s} s` else `In {s} s` })
		self.going.buttons[1]:text(if mine then "Stay" else "Come along")
	end
	Ui.set(self.panel, { Visible = self.open })
	-- Below the button. What comes up by itself leaves the head of a desk's screen free, where the time is set.
	local b = self.button.gui
	Ui.set(self.column, { Position = UDim2.fromOffset(b.AbsolutePosition.X + b.AbsoluteSize.X / 2, if self.open then 8 else math.max(78, self.gui.AbsoluteSize.Y * 0.06 + 14)) })
	if self.open then
		self.list()
		-- On a phone there is not room for all of them at once.
		Ui.set(self.scroll, { Size = UDim2.fromOffset(WIDE - 32, math.min(self.names.AbsoluteSize.Y, math.max(100, workspace.CurrentCamera.ViewportSize.Y - 220))) })
		local open, host = self.board:GetAttribute("Access") == "open", self.board:GetAttribute("Host") == me.UserId
		Ui.set(self.door, { Visible = self.board:GetAttribute("Lesson") == nil })
		Ui.set(self.doorWords, { Text = if host then "Others can join" elseif open then "Others can join from the lobby." else "Nobody else can join." })
		for v, b in self.doors do
			b:show(host)
			b:style(if (v == "open") == open then "on" else "plain")
		end
		local sure = os.clock() < self.sure
		self.back:text(if mine then "Stay here" elseif sure then "Leave the shift? Press again" else "Back to the lobby")
		self.back:style(if sure then "danger" else "plain")
	end
end
--- Once a frame. Four times a second is enough.
function CrewBar:update(dt: number)
	self.rest += dt
	if self.rest >= 0.25 then
		self.rest = 0
		self:draw()
	end
end

return CrewBar
