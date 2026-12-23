--!nocheck
-- The panel at the side while the player is in a crew room: which shift it is, who is there, when they leave, and what the player can do. The
-- host also says who can come in.

local Players = game:GetService("Players")
local StarterGui = game:GetService("StarterGui")
local UserInputService = game:GetService("UserInputService")
local Crew = require(script.Parent.Crew)
local Rooms = require(script.Parent.Rooms)
local Ui = require(script.Parent.Ui)

local C = Ui.C
local me = Players.LocalPlayer
local Panel = {}
Panel.__index = Panel

local WIDE = if Ui.compact then 300 else 340
local IN = WIDE - 32
--- The strip with the room's number, and the part at the bottom with the buttons.
local HEAD, FOOT = if Ui.compact then 40 else 46, 116

--- on: tell(what, v) to the server, and choose() opens the list of shifts.
function Panel.new(parent: ScreenGui, on)
	local self = setmetatable({ on = on }, Panel)
	local box = Ui.make("Frame", { AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, -12, 0, 12), Size = UDim2.fromOffset(WIDE, 400), BackgroundColor3 = C.paper, BackgroundTransparency = 0.04, Active = true, Visible = false }, parent)
	Ui.corner(box, 10)
	Ui.stroke(box, C.line)
	self.box = box
	self.title = Ui.label(box, 16, HEAD / 2 - 15, 130, 30, { TextSize = 20, FontFace = Ui.bold })
	self.status = Ui.label(box, WIDE - 176, HEAD / 2 - 15, 160, 30, { TextSize = 15, FontFace = Ui.bold, TextXAlignment = Enum.TextXAlignment.Right })
	Ui.frame(box, 0, HEAD - 1, WIDE, 1, { BackgroundColor3 = C.line })

	local list = Ui.scroll(box, 16, HEAD + 10, IN + 10, 100, 10, { ScrollBarThickness = 5 })
	self.scroll = list
	self.layout = list:FindFirstChildOfClass("UIListLayout")
	local function words(parent_: Instance, size: number, color: Color3, order: number, bold: boolean?)
		return Ui.make("TextLabel", { Size = UDim2.new(1, 0, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, TextWrapped = true, TextSize = size, TextColor3 = color, FontFace = if bold then Ui.bold else Ui.plain, LayoutOrder = order }, parent_)
	end
	-- The shift, and what it asks of the desk that the player has claimed. On a phone the button stands beside it, to leave room for the names.
	local shift = Ui.make("Frame", { Size = UDim2.fromOffset(IN, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundColor3 = C.deep, LayoutOrder = 1 }, list)
	Ui.corner(shift, 8)
	Ui.pad(shift, 12, 10)
	local about = Ui.make("Frame", { Size = UDim2.new(1, if Ui.compact then -84 else 0, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 1 }, shift)
	Ui.list(about, if Ui.compact then 2 else 6)
	self.name, self.where, self.brief = words(about, 17, C.ink, 1, true), words(about, 14, C.soft, 2), words(about, 14, C.ink, 3)
	self.choose = Ui.button(if Ui.compact then shift else about, "", if Ui.compact then { AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.fromScale(1, 0.5), Size = UDim2.fromOffset(78, 34), TextSize = 15 } else { Size = UDim2.new(1, 0, 0, 34), TextSize = 15, LayoutOrder = 4 }, on.choose)

	self.many = words(list, 14, C.soft, 2)
	self.crew = Crew.list(list, IN, {
		board = function()
			return Rooms.board(Rooms.mine())
		end,
		members = function()
			return Rooms.crew(Rooms.mine())
		end,
		about = function(p: Player): string
			local desk = Crew.NAMES[p:GetAttribute("Desk")]
			return if desk then desk .. (if p:GetAttribute("Ready") then ", ready" else "") else "No desk yet"
		end,
		remove = function(p: Player)
			on.tell("remove", p)
		end,
	})
	for _, v in list:GetChildren() do
		if v:IsA("Frame") and v ~= shift then
			v.LayoutOrder = 3
		end
	end
	-- Who can come in.
	self.access = Ui.make("Frame", { Size = UDim2.fromOffset(IN, 34), BackgroundTransparency = 1, LayoutOrder = 4 }, list)
	self.doors = {}
	local each = (IN - 12) / 3
	for i, v in { "open", "friends", "locked" } do
		self.doors[v] = Ui.button(self.access, Rooms.ACCESS[v], { Position = UDim2.fromOffset((i - 1) * (each + 6), 0), Size = UDim2.fromOffset(each, 34), TextSize = 14 }, function()
			on.tell("access", v)
		end)
	end

	local foot = Ui.make("Frame", { AnchorPoint = Vector2.new(0, 1), Position = UDim2.new(0, 16, 1, -12), Size = UDim2.fromOffset(IN, FOOT - 22), BackgroundTransparency = 1 }, box)
	self.next = Ui.label(foot, 0, 0, IN, 44, { TextSize = 15, TextWrapped = true })
	self.ready = Ui.button(foot, "", { Position = UDim2.fromOffset(0, 52), Size = UDim2.fromOffset(IN - 116, 42), TextSize = 17 }, function()
		self:toggle()
	end)
	self.leave = Ui.button(foot, "Leave", { Position = UDim2.fromOffset(IN - 108, 52), Size = UDim2.fromOffset(108, 42), TextSize = 16 }, function()
		on.tell("leave")
	end)
	return self
end
--- Ready, or not ready after all.
function Panel:toggle()
	if me:GetAttribute("Desk") then
		self.on.tell("ready", not me:GetAttribute("Ready"))
	end
end

--- What stands above the buttons: what the player should do next, or what everyone is waiting for.
local function next_(room, desk: string?, ready: boolean): (string, Color3)
	local late = {}
	for _, p in room.crew do
		if not p:GetAttribute("Ready") and p ~= me then
			table.insert(late, p.DisplayName)
		end
	end
	local time = room.left and Ui.clock(room.left)
	if room.leaving then
		return "Off to the tower…", C.good
	elseif room.note then
		return room.note, C.red
	elseif room.seeks and time and #room.crew == 1 and not ready then
		return `Waiting for others. You leave in {time}, or at once if you press Ready.`, C.ink
	elseif not desk then
		return if time then `Your crew leaves in {time}. Stand at the desk you want to work at.` else "Stand at the desk you want to work at.", C.amber
	elseif not ready then
		return if time then `Your crew leaves in {time}, whether you are ready or not.` elseif #late > 0 then "Press Ready. The others then have 30 seconds." else "Press Ready to go. A desk without a player runs by itself.", C.ink
	elseif #late > 0 then
		return `Off to the tower in {time or "a moment"}, or when {Ui.both(late)} {if #late > 1 then "are" else "is"} ready.`, C.ink
	end
	return `Off to the tower in {time or "a moment"}.`, C.good
end
--- A few times a second. room: the one the player is in, nil for none.
function Panel:update(room)
	if self.box.Visible ~= (room ~= nil) then
		self.box.Visible = room ~= nil
		-- Roblox has its list of players in the same corner, and on a phone the button to jump. The panel has the names that matter here.
		pcall(StarterGui.SetCoreGuiEnabled, StarterGui, Enum.CoreGuiType.PlayerList, room == nil)
		local human = me.Character and me.Character:FindFirstChildOfClass("Humanoid")
		if human and UserInputService.PreferredInput == Enum.PreferredInput.Touch then
			human:SetStateEnabled(Enum.HumanoidStateType.Jumping, room == nil)
		end
	end
	if not room then
		return
	end
	local desk, ready = me:GetAttribute("Desk"), me:GetAttribute("Ready") == true
	Ui.set(self.title, { Text = `Crew room {room.n}` })
	Ui.set(self.status, { Text = if Ui.compact then `{room.status}, {#room.crew} of {Rooms.MOST}` else room.status, TextColor3 = Rooms.COLORS[room.state] })
	Ui.set(self.name, { Text = `{room.id}. {room.data.name}` })
	Ui.set(self.where, { Text = `{room.place.airport.data.city}, {if room.realistic then "realistic" else "relaxed"}` .. (if Ui.compact then "" else `. {room.data.teaches}.`) })
	-- On a phone there is no room for this. It stands on the wall as well.
	local at = if Ui.compact then nil else table.find({ "radar", "tower", "ground" }, desk)
	Ui.set(self.brief, { Visible = at ~= nil, Text = if at then `{Crew.NAMES[desk]}: {room.data.brief[at]}` else "", TextColor3 = if at then Crew.COLORS[desk] else C.ink })
	self.choose:show(room.mine or room.votes)
	self.choose:text(if Ui.compact then (if room.votes then "Vote" else "Change") elseif room.votes then "Vote for a shift" else "Choose another shift")
	Ui.set(self.many, { Visible = not Ui.compact, Text = `{#room.crew} of {Rooms.MOST} in the crew` .. (if room.mine then "" elseif room.votes then ", which votes for the shift" else "") })
	self.crew()
	Ui.set(self.access, { Visible = room.mine })
	for v, b in self.doors do
		b:style(if v == room.access then "on" else "plain")
	end
	local words, color = next_(room, desk, ready)
	Ui.set(self.next, { Text = words, TextColor3 = color })
	local key = if UserInputService.PreferredInput == Enum.PreferredInput.KeyboardAndMouse then "  R" else ""
	self.ready:text(if ready then `Not ready{key}` else `Ready{key}`)
	self.ready:style(if ready then "plain" else "main")
	self.ready:enable(desk ~= nil and not room.leaving)
	self.leave:enable(not room.leaving)
	-- As high as it has to be, and as there is room for.
	local room_ = self.box.Parent.AbsoluteSize.Y - 24 - HEAD - 10 - FOOT
	local high = math.max(60, math.min(self.layout.AbsoluteContentSize.Y, room_))
	Ui.set(self.scroll, { Size = UDim2.fromOffset(IN + 10, high) })
	Ui.set(self.box, { Size = UDim2.fromOffset(WIDE, HEAD + 10 + high + FOOT) })
end

return Panel
