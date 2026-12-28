--!nocheck
-- One of the three screens in the tower. While nobody sits in front of it, it shows the traffic as its position sees it, and after a shift
-- how it went, until the next one. For the player
-- in the chair it is the whole game: the menu, the desk, the lesson, the summary and the replay. It shows the shift that the crew works
-- together, or one that the player works alone: `game` is always the one that counts at this desk.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local Ui = require(script.Parent.Ui)
local Pointer = require(script.Parent.Pointer)
local Menu = require(script.Parent.Menu)
local Team = require(script.Parent.Team)
local Words = require(ATC.Words)
local RadarDesk = require(script.Parent.RadarDesk)
local FieldDesk = require(script.Parent.FieldDesk)
local GameModule = require(script.Parent.Game)

local C = Ui.C
local W, H, HEAD = Ui.W, Ui.H, 54
local TALLY, BUTTONS = if Ui.compact then 240 else 440, W - 770
local Console = {}
Console.__index = Console

local TITLES = { radar = "approach radar", tower = "tower", ground = "ground" }

--- part: the screen in the world. game: the shift this screen shows. on: what the rest of the client has to do (see Main).
function Console.new(part: BasePart, kind: string, color: Color3, game, parent: Instance, on)
	local self = setmetatable({ part = part, kind = kind, color = color, game = game, on = on, seated = false, rings = {}, menuOpen = false, said = {}, recall = 0, rest = 0 }, Console)
	local gui = Ui.make("SurfaceGui", { Name = kind, Adornee = part, Face = Enum.NormalId.Front, SizingMode = Enum.SurfaceGuiSizingMode.FixedSize, CanvasSize = Vector2.new(W, H), LightInfluence = 0, Brightness = 1.6, ZIndexBehavior = Enum.ZIndexBehavior.Sibling, ResetOnSpawn = false, MaxDistance = 90, Active = true }, parent)
	self.gui = gui
	self.pointer = Pointer.new(part, Vector2.new(W, H))
	local root = Ui.frame(gui, 0, 0, W, H, { BackgroundColor3 = C.paper, ClipsDescendants = true })
	self.root = root

	-- The header.
	local head = Ui.frame(root, 0, 0, W, HEAD, { BackgroundColor3 = C.paper, ZIndex = 10 })
	Ui.make("Frame", { Position = UDim2.new(0, 0, 1, -1), Size = UDim2.new(1, 0, 0, 1), BackgroundColor3 = C.line, ZIndex = 5 }, head)
	Ui.frame(head, 0, 0, 6, HEAD, { BackgroundColor3 = color })
	self.title = Ui.label(head, 20, 6, TALLY - 26, 24, { TextSize = 20, FontFace = Ui.bold, TextTruncate = Enum.TextTruncate.AtEnd })
	self.sub = Ui.label(head, 20, 29, TALLY - 26, 18, { TextSize = 14, TextColor3 = C.soft, TextTruncate = Enum.TextTruncate.AtEnd })
	self.tally = Ui.frame(head, TALLY, 0, BUTTONS - TALLY - 10, HEAD, { BackgroundTransparency = 1 })
	self.score = Ui.label(self.tally, 0, 5, BUTTONS - TALLY - 10, 26, { TextSize = 20, FontFace = Ui.bold })
	self.progress = Ui.label(self.tally, 0, 30, BUTTONS - TALLY - 10, 18, { TextSize = 14, TextColor3 = C.soft, TextTruncate = Enum.TextTruncate.AtEnd })
	self.buttons = Ui.frame(head, BUTTONS, 0, W - BUTTONS, HEAD, { BackgroundTransparency = 1 })
	self.speeds = Ui.frame(self.buttons, 0, 8, 326, 38, { BackgroundTransparency = 1 })
	self.speed = {}
	for i, v in GameModule.SPEEDS do
		self.speed[v] = Ui.button(self.speeds, if v == 0 then "Pause" else `{v}×`, { Position = UDim2.fromOffset(if i == 1 then 0 else 66 + (i - 2) * 52, 0), Size = UDim2.fromOffset(if i == 1 then 62 else 48, 38), TextSize = 15 }, function()
			game:setSpeed(v)
		end)
	end
	local x = 336
	local function top(text: string, wide: number, press: () -> ())
		local b = Ui.button(self.buttons, text, { Position = UDim2.fromOffset(x, 8), Size = UDim2.fromOffset(wide, 38), TextSize = 15 }, press)
		x += wide + 6
		return b
	end
	top("Shifts", 74, function()
		self:openMenu()
	end)
	self.soundButton = top("Sound on", 92, on.sound)
	top("Look outside", 116, on.look)
	top("Stand up", 96, on.leave)

	-- The desk.
	local body = Ui.frame(root, 0, HEAD, W, H - HEAD, { BackgroundTransparency = 1, ZIndex = 2 })
	self.body = body
	self.desk = (if kind == "radar" then RadarDesk else FieldDesk).new(body, game, self.pointer, function()
		self:showFollow()
	end)
	self.map = if kind == "radar" then self.desk.scope else self.desk.field
	self.clock = Ui.label(self.desk.map, 14, 10, 420, 22, { TextSize = 16, ZIndex = 7, FontFace = Ui.bold })
	local zoom = Ui.make("Frame", { AnchorPoint = Vector2.new(1, 1), Position = UDim2.new(1, -12, 1, -12), Size = UDim2.fromOffset(300, 38), BackgroundTransparency = 1, ZIndex = 9 }, self.desk.map)
	self.zoomBox = zoom
	Ui.button(zoom, if kind == "radar" then "Whole area" else "Whole airport", { Size = UDim2.fromOffset(122, 38) }, function()
		self.map:home()
		self:showFollow()
	end)
	self.follow = Ui.button(zoom, "Follow", { Position = UDim2.fromOffset(128, 0), Size = UDim2.fromOffset(74, 38) }, function()
		if self.map.follow or not game:picked() then
			self.map:home()
		else
			self.map.follow, self.map.whole = true, false
		end
		self:showFollow()
	end)
	Ui.button(zoom, "−", { Position = UDim2.fromOffset(208, 0), Size = UDim2.fromOffset(43, 38), TextSize = 22 }, function()
		self.map:manualZoom(1 / 1.5)
	end)
	Ui.button(zoom, "+", { Position = UDim2.fromOffset(257, 0), Size = UDim2.fromOffset(43, 38), TextSize = 22 }, function()
		self.map:manualZoom(1.5)
	end)

	-- What the others say, over the intercom or in the chat, and what can be said to them.
	self.heard = Ui.make("Frame", { Position = UDim2.fromOffset(12, 36), Size = UDim2.fromOffset(math.min(560, self.desk.W - self.desk.side.Size.X.Offset - 24), 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 1, ZIndex = 10 }, self.desk.map)
	Ui.list(self.heard, 4)
	self.callButton = Ui.button(self.desk.map, "Intercom", { AnchorPoint = Vector2.new(1, 1), Position = UDim2.new(1, -320, 1, -12), Size = UDim2.fromOffset(96, 38), ZIndex = 9 }, function()
		self:intercom(not self.calls.Visible)
	end)
	self.calls = Ui.make("Frame", { AnchorPoint = Vector2.new(1, 1), Position = UDim2.new(1, -12, 1, -58), Size = UDim2.fromOffset(404, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundColor3 = C.paper, Visible = false, Active = true, ZIndex = 12 }, self.desk.map)
	Ui.corner(self.calls, 8)
	Ui.stroke(self.calls, color, 2)
	Ui.pad(self.calls, 10, 10)
	Ui.make("UIListLayout", { FillDirection = Enum.FillDirection.Horizontal, Wraps = true, Padding = UDim.new(0, 6), SortOrder = Enum.SortOrder.LayoutOrder }, self.calls)

	-- The line for typed commands.
	local side = self.desk.side
	local sw = side.Size.X.Offset
	self.lineBox = Ui.make("TextBox", { Position = UDim2.fromOffset(14, H - HEAD - 56), Size = UDim2.fromOffset(sw - 28, 34), BackgroundTransparency = 0, BackgroundColor3 = C.mark, ClearTextOnFocus = false, TextSize = 16, FontFace = Ui.mono, PlaceholderColor3 = C.soft, TextTruncate = Enum.TextTruncate.AtEnd }, side)
	Ui.corner(self.lineBox, 6)
	self.lineEdge = Ui.stroke(self.lineBox, C.soft)
	Ui.pad(self.lineBox, 10, 0)
	self.no = Ui.label(side, 16, H - HEAD - 21, sw - 30, 18, { TextSize = 13, TextColor3 = C.red, TextTruncate = Enum.TextTruncate.AtEnd })
	self.lineBox.FocusLost:Connect(function(enter)
		if enter then
			self:enter(self.lineBox.Text)
		end
	end)

	-- For whoever passes by.
	self.idle = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 1), Position = UDim2.new(0.5, 0, 1, -26), Size = UDim2.fromOffset(760, 64), BackgroundColor3 = C.paper, BackgroundTransparency = 0.1, ZIndex = 12 }, root)
	Ui.corner(self.idle, 10)
	Ui.stroke(self.idle, color, 2)
	self.idleText = Ui.make("TextLabel", { Size = UDim2.fromScale(1, 1), TextSize = 28, FontFace = Ui.bold, TextXAlignment = Enum.TextXAlignment.Center, Text = "" }, self.idle)

	self.menu = Menu.new(root, kind, {
		color = color,
		start = function(place, id, seed)
			self.menuOpen = false
			on.start(place, id, seed)
		end,
		pick = on.pick,
		join = on.join,
		tab = function(name)
			self.tab = name
			self:openMenu()
		end,
		leave = on.leave,
		back = function()
			self:closeMenu()
		end,
		browse = function(place)
			on.browse(place)
			self:openMenu()
		end,
		rules = function(realistic)
			on.rules(realistic)
			self:openMenu()
		end,
	})
	self:overlays()
	self:seat(false)
	return self
end

--- Everything that may lie over the desk: getting ready, the lesson, the replay, the summary.
function Console:overlays()
	local root, game = self.root, self.game
	self.wait = Ui.frame(root, 0, HEAD, W, H - HEAD, { BackgroundColor3 = C.deep, ZIndex = 15, Visible = false, Active = true })
	self.waitText = Ui.label(self.wait, 0, (H - HEAD) / 2 - 50, W, 40, { TextSize = 26, FontFace = Ui.bold, TextXAlignment = Enum.TextXAlignment.Center })
	local bar = Ui.frame(self.wait, W / 2 - 200, (H - HEAD) / 2 + 6, 400, 6, { BackgroundColor3 = C.line })
	Ui.corner(bar, 3)
	self.waitBar = Ui.frame(bar, 0, 0, 0, 6, { BackgroundColor3 = self.color })
	Ui.corner(self.waitBar, 3)

	-- The lesson card lies in a corner of the map that the lessons do not use.
	local card = Ui.make("Frame", { Position = UDim2.fromOffset(14, 48), Size = UDim2.fromOffset(384, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundColor3 = C.paper, ZIndex = 11, Visible = false, Active = true }, self.desk.map)
	Ui.corner(card, 8)
	Ui.stroke(card, C.amber, 2)
	Ui.pad(card, 16, 14)
	Ui.list(card, 5)
	self.card = card
	local function words(size: number, color: Color3, bold: boolean?)
		return Ui.make("TextLabel", { Size = UDim2.new(1, 0, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, TextWrapped = true, TextSize = size, TextColor3 = color, FontFace = if bold then Ui.bold else Ui.plain, LayoutOrder = #card:GetChildren() }, card)
	end
	self.cardStep, self.cardTitle, self.cardText, self.cardNo = words(14, C.soft), words(21, C.ink, true), words(16.5, C.ink), words(15, C.red, true)
	self.cardRow = Ui.make("Frame", { Size = UDim2.new(1, 0, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 1, LayoutOrder = 99 }, card)
	Ui.make("UIListLayout", { FillDirection = Enum.FillDirection.Horizontal, Wraps = true, Padding = UDim.new(0, 6), SortOrder = Enum.SortOrder.LayoutOrder }, self.cardRow)
	-- On the airport map the buttons for the next taxiways stay clear of these.
	for _, g in { self.zoomBox, self.callButton.gui, card } do
		table.insert(self.map.covers or {}, g)
	end

	-- In a replay, a box at the bottom of the map.
	local box = Ui.make("Frame", { AnchorPoint = Vector2.new(0, 1), Position = UDim2.new(0, 14, 1, -60), Size = UDim2.new(1, -28, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundColor3 = C.paper, ZIndex = 11, Visible = false, Active = true }, self.desk.map)
	Ui.corner(box, 8)
	Ui.stroke(box, C.mag, 2)
	Ui.pad(box, 16, 12)
	Ui.list(box, 4)
	self.box = box
	local function line(size: number, color: Color3, bold: boolean?)
		return Ui.make("TextLabel", { Size = UDim2.new(1, 0, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, TextWrapped = true, TextSize = size, TextColor3 = color, FontFace = if bold then Ui.bold else Ui.plain, LayoutOrder = #box:GetChildren() }, box)
	end
	self.boxWhat, self.boxDetail, self.boxState = line(17, C.mag, true), line(15, C.ink), line(14, C.soft)
	local row = Ui.make("Frame", { Size = UDim2.new(1, 0, 0, 40), BackgroundTransparency = 1, LayoutOrder = 99 }, box)
	Ui.list(row, 6, true)
	local function go(text: string, wide: number, press: () -> ())
		return Ui.button(row, text, { Size = UDim2.fromOffset(wide, 36), LayoutOrder = #row:GetChildren() }, press)
	end
	self.boxPrevious = go("Previous", 90, function()
		local r = game.replay
		game:watch(r.of, r.moments, r.i - 1)
	end)
	go("Watch again", 110, function()
		local r = game.replay
		game:watch(r.of, r.moments, r.i)
	end)
	self.boxNext = go("Next", 70, function()
		local r = game.replay
		game:watch(r.of, r.moments, r.i + 1)
	end)
	go("Back to summary", 140, function()
		game:endReplay()
	end)

	-- The summary.
	local veil = Ui.frame(root, 0, 0, W, H, { BackgroundColor3 = Color3.new(0, 0, 0), BackgroundTransparency = 0.45, ZIndex = 18, Visible = false, Active = true })
	self.finish = veil
	local sheet = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(0.5, 0.5), Size = UDim2.fromOffset(760, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundColor3 = C.paper }, veil)
	Ui.corner(sheet, 12)
	Ui.stroke(sheet, C.line)
	Ui.pad(sheet, 28, 24)
	Ui.list(sheet, 6)
	self.sheet = sheet
	self.sheetScale = Ui.make("UIScale", { Scale = 1 }, sheet)
	--- What can be pressed on it. Only there for whoever sits at this desk.
	self.presses = {}
end

-- Sitting down and standing up.
function Console:seat(on: boolean)
	self.seated = on
	self.pointer.on = on
	self.gui.Active = on -- whoever only walks past a summary cannot press its buttons
	self.tab = nil
	if not on then
		self.menuOpen = false
		self.lineBox:ReleaseFocus()
	elseif self:mine() and (self.summary or not (self.game.sim and self.game.sim.over)) then
		self.menuOpen = false
	else
		self:openMenu()
	end
	self:arrange()
end
--- Is the shift under way one for this desk, and one that the player works, alone or with the others?
function Console:mine(): boolean
	local g = self.game
	return not g.quiet and g.kind == self.kind and (g.sim ~= nil or g.loading ~= nil)
end
function Console:openMenu()
	self.menuOpen = true
	local s, g = self.on.state(), self.game
	local going, own = not g.quiet and g.sim ~= nil and not g.sim.over, not g.quiet and not g.team
	if own and g.speed > 0 and self:mine() then
		self.resume = g.speed
		g:setSpeed(0)
	end
	self.tab = self.tab or (if own then "own" else "together")
	self.menu:show({ tab = self.tab, place = s.place, realistic = s.realistic, best = s.best, done = s.done, going = going and self:mine(), elsewhere = if own and going and not self:mine() then g.kind else nil, own = own and going, joined = g.team == true, team = s.team })
	self:arrange()
end
--- Someone has picked, come or gone: the open menu shows it.
function Console:refresh()
	if self.seated and self.menuOpen then
		self:openMenu()
	end
end
function Console:closeMenu()
	self.menuOpen = false
	self.menu:hide()
	if self.resume then
		self.game:setSpeed(self.resume)
		self.resume = nil
	end
	self:arrange()
end
--- Shows what belongs to the moment: the desk for the player, or only the map for everyone else.
function Console:arrange()
	local desk, playing = self.desk, self.seated and self:mine()
	local d = desk
	d.side.Visible = playing
	self.buttons.Visible = playing
	self.zoomBox.Visible = playing
	local crew = playing and self.game.team ~= nil and not self.game.replay
	self.callButton:show(crew)
	if not crew then
		self.calls.Visible = false
		self.callButton:style("plain")
	end
	-- How the shift went stays on the screen, whether someone sits here or not.
	local summary = self.summary == true and self:mine() and not self.game.loading and not self.game.replay and not self.menuOpen
	self.idle.Visible = not self.seated and not summary
	if not self.seated or not self.menuOpen then
		self.menu:hide()
	end
	local full = not playing
	if full then
		d.map.Size = UDim2.fromOffset(W, H - HEAD)
	end
	for _, v in { d.finalsBox or d.boardBox, d.profileBox or false } do
		if v then
			v.Visible = playing and v.Size.Y.Offset > 0
		end
	end
	if playing and self.game.sim then
		if self.kind == "radar" then
			d.finalsNow = nil
			d.since = 1
		else
			local rows = #self.game.sim:get_runways() * 50
			d.map.Size = UDim2.fromOffset(d.W - d.side.Size.X.Offset, d.H - rows)
			d.since = 1
		end
	end
	self.finish.Visible = summary
	if summary then
		for _, v in self.presses do
			v.Visible = self.seated
		end
		self:fit()
	end
	self:showFollow()
end
--- Many lines may be more than a small picture has room for.
function Console:fit()
	task.defer(function()
		task.wait()
		local high = self.sheet.AbsoluteSize.Y / self.sheetScale.Scale
		self.sheetScale.Scale = math.min(1, (H - 16) / math.max(1, high))
	end)
end
--- A new shift, or another one, is on the screens.
function Console:load()
	self.summary = false
	self.desk:load()
	self.lineBox.PlaceholderText = `Type a command: {self:example()}`
	self.shownCard = nil
	self:arrange()
end
--- What can be typed here, for the empty line.
function Console:example(): string
	local g = self.game
	if g.kind == "radar" then
		return "H230 A30 S180"
	elseif g.kind == "ground" then
		return "PUSH, TAXI, HOLD, GO"
	end
	local cross = g.place.examples.cross
	for _, d in g.data.departures do
		local by = g.place.airport.arrivals.departures.linked[d.runway]
		if by and g.place.rules.crossings[by.runway] then
			cross = `X{d.runway}`
			break
		end
	end
	return `LAND, {cross}, LU, TO`
end
function Console:showFollow()
	if self.follow then
		self.follow:style(if self.map.follow then "on" else "plain")
	end
end

-- The other desks.

--- Opens or closes the list of what can be said to them. Phrases about an aircraft are there while one is selected.
function Console:intercom(open: boolean)
	self.calls.Visible = open
	self.callButton:style(if open then "on" else "plain")
	for _, v in self.calls:GetChildren() do
		if v:IsA("GuiButton") then
			v:Destroy()
		end
	end
	if not open then
		return
	end
	local id = self.game.selected
	self.callsFor = id
	for n = 1, #Words.of(self.kind) do
		local s = Words.say(self.kind, n, id)
		if s then
			Ui.button(self.calls, s, { Size = UDim2.fromOffset(math.min(384, #s * 7.4 + 24), 34), LayoutOrder = n, TextSize = 14 }, function()
				self.on.word(n, id)
				self:intercom(false)
			end)
		end
	end
end
--- Something the player at this desk should know, for a while.
function Console:hear(who: string, words: string, color: Color3?)
	local list = self.heard:GetChildren()
	if #list > 4 then
		list[2]:Destroy()
	end
	self.hears = (self.hears or 0) + 1
	local l = Ui.make("TextLabel", { Size = UDim2.new(1, 0, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 0.1, BackgroundColor3 = C.paper, TextWrapped = true, TextSize = 16, Text = if who ~= "" then `{who}: {words}` else words, TextColor3 = C.ink, LayoutOrder = self.hears }, self.heard)
	Ui.corner(l, 6)
	Ui.stroke(l, color or C.line, if color then 2 else 1)
	Ui.pad(l, 10, 6)
	task.delay(12, l.Destroy, l)
end

-- Typing.
function Console:enter(text: string)
	if self.game:typed(text) then
		table.insert(self.said, text)
		self.recall = #self.said + 1
		self.lineBox.Text = ""
		if self.kind ~= "radar" then
			self.desk:forget()
		end
	elseif text == "" then
		self.lineBox.Text = ""
	end
end
--- Earlier lines again, with the arrows.
function Console:history(step: number)
	self.recall = math.clamp(self.recall + step, 1, #self.said + 1)
	self.lineBox.Text = self.said[self.recall] or ""
	self.lineBox.CursorPosition = #self.lineBox.Text + 1
end
function Console:clearDraft()
	self.lineBox.Text = ""
	self.game.no = ""
	self.game.draft = {}
	if self.kind ~= "radar" then
		self.desk:forget()
	end
end

-- The lesson.
local function trimmed(s: string): string
	return (string.match(s, "^%s*(.-)%s*$"))
end
--- What a lesson points at: it names things as on the web page.
function Console:targets(look: string)
	local d, out = self.desk, {}
	for _, part in string.split(string.gsub(look, "%[aria%-label=\"([^\"]+)\"%]", function(s)
		return "{" .. string.gsub(s, ", ", "/") .. "}"
	end), ",") do
		local s = trimmed(part)
		local key = string.match(s, "^#gauge%-(%a+)")
		local less = string.match(s, "^#less%-(%a+)")
		local label, id = string.match(s, "{(.+)/(%w+)}")
		if key and d.gauges then
			table.insert(out, d.gauges[key].root)
		elseif less and d.less then
			table.insert(out, d.less[less].gui)
		elseif label then
			local list = if string.find(s, "#bays", 1, true) then d.strips[id] and d.strips[id].acts.list elseif d.bubble.Visible and d.bubbleBox then d.bubbleBox.list else nil
			for _, b in list or {} do
				if b.label == label and (string.find(s, "#bays", 1, true) or self.game.selected == id) then
					table.insert(out, b.gui)
				end
			end
		elseif s == "#send" or s == "#tower" then
			table.insert(out, d.acts[string.sub(s, 2)].gui)
		elseif s == "#line" then
			table.insert(out, self.lineBox)
		elseif s == "#speeds" then
			table.insert(out, self.speeds)
		elseif s == ".tally" then
			table.insert(out, self.tally)
		elseif s == "#approaches button" then
			for _, b in d.clears do
				if b.gui.Visible then
					table.insert(out, b.gui)
				end
			end
		elseif s == "#finals" then
			table.insert(out, d.finalsBox or d.boardBox)
		elseif s == "#profile" then
			if d.profileBox.Visible then
				table.insert(out, d.profileBox)
			end
		elseif s == "#bays" then
			table.insert(out, d.list)
		elseif s == "#next" then
			table.insert(out, d.nextBox)
		end
	end
	return out
end
--- Amber frames around those, breathing.
function Console:point(list)
	for i = 1, math.max(#list, #self.rings) do
		local r, g = self.rings[i], list[i]
		if g and not r then
			r = Ui.make("Frame", { BackgroundTransparency = 1, ZIndex = 14, Active = false }, self.root)
			Ui.corner(r, 6)
			Ui.stroke(r, C.amber, 3)
			self.rings[i] = r
		end
		if g and g.AbsoluteSize.X > 0 then
			local p, s = g.AbsolutePosition - self.root.AbsolutePosition, g.AbsoluteSize
			r.Position, r.Size, r.Visible = UDim2.fromOffset(p.X - 3, p.Y - 3), UDim2.fromOffset(s.X + 6, s.Y + 6), true
			r.UIStroke.Transparency = 0.35 + 0.35 * math.sin(os.clock() * 5)
		elseif r then
			r.Visible = false
		end
	end
end
function Console:lesson()
	local g, c = self.game, self.game.coach
	self.card.Visible = c ~= nil
	if not c then
		self:point({})
		return
	end
	local broken, step = c:get_broken(), c:get_step()
	Ui.set(self.cardStep, { Text = `{c.lesson.name} lesson, step {c.i + 1} of {#c.lesson.steps}` })
	Ui.set(self.cardTitle, { Text = if broken then "The lesson has stopped" else step.title })
	Ui.set(self.cardText, { Text = if broken then "The shift ended before the lesson did. Start it again to have another try." else c:get_text() })
	Ui.set(self.cardNo, { Text = g.no, Visible = g.no ~= "" })
	local look = if broken then nil else c:get_look()
	self:point(if look then self:targets(look) else {})
	local key = `{c.lesson.id} {c.i} {broken}`
	if key == self.shownCard then
		return
	end
	self.shownCard = key
	for _, v in self.cardRow:GetChildren() do
		if v:IsA("GuiButton") then
			v:Destroy()
		end
	end
	local n = 0
	local function add(text: string, main: boolean, press: () -> ())
		n += 1
		Ui.button(self.cardRow, text, { Size = UDim2.fromOffset(#text * 8 + 26, 36), LayoutOrder = n }, press):style(if main then "main" else "plain")
	end
	local place, lesson = g.place, c.lesson
	local function again()
		self.on.start(place, lesson.id, 1)
	end
	if c:get_finished() then
		add(`Start shift {lesson.shift}`, true, function()
			for _, list in { place.shifts, place.towers, place.grounds } do
				for _, s in list do
					if s.id == lesson.shift then
						self.on.start(place, s.id, s.seed)
					end
				end
			end
		end)
		add("Start again", false, again)
		add("Choose a shift", false, function()
			self.on.quit()
			self:openMenu()
		end)
		if self.on.home then
			add("Back to the lobby", false, self.on.home)
		end
	else
		if c:get_reads() and not broken then
			add("Next", true, function()
				c:next()
				g:follow()
			end)
		end
		add("Start again", broken, again)
		add("End the lesson", false, function()
			self.on.quit()
			self:openMenu()
		end)
	end
end

-- The replay box and the summary.
function Console:replay()
	local g = self.game
	local r = g.replay
	self.box.Visible = r ~= nil and self.seated and g.sim ~= nil and g.loading == nil
	if not r then
		return
	end
	local m = r.moments[r.i]
	Ui.set(self.boxWhat, { Text = `Replay, moment {r.i} of {#r.moments}, at {Ui.clock(m.time)}: {m.what}` })
	Ui.set(self.boxDetail, { Text = GameModule.told(m) })
	Ui.set(self.boxState, { Text = if r.reached then (if g.sim and g.sim.over then "The shift ended here." else "Paused at the moment. Press a speed to see what happened next.") else "Playing the run-up to it…" })
	self.boxPrevious:enable(r.i > 1)
	self.boxNext:enable(r.i < #r.moments)
end
--- What the shift has brought for the player's career. The server says so, sooner or later.
function Console:showCareer()
	local career = self.on.state().career
	if self.careerText and self.careerText.Parent then
		Ui.set(self.careerText, { Visible = career ~= nil, Text = if career then career.words else "", TextColor3 = if career then career.color else C.soft })
	end
end
--- record: "first", "best" or nil. Shows how the shift went.
function Console:showSummary(record: string?)
	local g = self.game
	local s = g.sim
	self.summary, self.presses = true, {}
	local sheet = self.sheet
	for _, v in sheet:GetChildren() do
		if v:IsA("GuiObject") then
			v:Destroy()
		end
	end
	local n = 0
	local function text(words: string, size: number, color: Color3, bold: boolean?)
		n += 1
		return Ui.make("TextLabel", { Size = UDim2.new(1, 0, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, TextWrapped = true, Text = words, TextSize = size, TextColor3 = color, FontFace = if bold then Ui.bold else Ui.plain, LayoutOrder = n }, sheet)
	end
	local function line(words: string, count: string, points: number, bold: boolean?)
		n += 1
		local font = if bold then Ui.bold else Ui.plain
		local row = Ui.make("Frame", { Size = UDim2.new(1, 0, 0, 30), BackgroundTransparency = 1, LayoutOrder = n }, sheet)
		Ui.make("Frame", { Position = UDim2.new(0, 0, 1, -1), Size = UDim2.new(1, 0, 0, 1), BackgroundColor3 = C.line }, row)
		Ui.make("TextLabel", { Size = UDim2.fromScale(0.7, 1), Text = words, TextSize = 16, FontFace = font, TextTruncate = Enum.TextTruncate.AtEnd }, row)
		Ui.make("TextLabel", { Position = UDim2.fromScale(0.7, 0), Size = UDim2.fromScale(0.12, 1), Text = count, TextSize = 16, TextXAlignment = Enum.TextXAlignment.Right }, row)
		Ui.make("TextLabel", { Position = UDim2.fromScale(0.82, 0), Size = UDim2.fromScale(0.18, 1), Text = `{if points > 0 then "+" else ""}{Ui.number(points)}`, TextSize = 16, FontFace = font, TextXAlignment = Enum.TextXAlignment.Right, TextColor3 = if points < 0 then C.red else C.ink }, row)
	end
	local crew = g.team and g.crew
	local why = if crew and crew.fault == "tower" then "three broken runway rules" elseif crew and crew.fault == "ground" then "three jams on the taxiways" else "three conflicts"
	text(if s.over == "complete" then `{g.data.name} finished` elseif s.over == "collision" then "Shift ended: two aircraft collided" else `Shift ended after {why}`, 28, C.ink, true)
	text(`{Ui.number(s:get_total())} points{if crew then " together" else ""}{if record == "first" then ", your first finish" elseif record == "best" then ", a new best" else ""}`, 22, if record then C.good else C.ink, true)
	self.careerText = text("", 16, C.soft, true)
	self:showCareer()
	if crew then
		-- Every desk with those who worked there, and then what the points of this one are made of.
		for _, desk in { "radar", "tower", "ground" } do
			local names = g.names[desk]
			line(`{Team.NAMES[desk]}: {if #names > 0 then table.concat(names, ", ") else "automatic, for no points"}`, "", crew:points(desk), desk == self.kind)
		end
		text(`Your desk, {Team.NAMES[self.kind]}`, 18, C.ink, true)
	end
	for _, l in g:lines() do
		line(l[1], tostring(l[2]), l[3])
	end
	-- The worst moments, each with a button that replays the run-up to it.
	local moments = s:get_moments()
	if #moments > 0 then
		local bad = false
		for _, m in moments do
			bad = bad or m.points ~= 0
		end
		text(if bad then "Moments to watch again" else "Your closest calls", 18, C.ink, true)
		for i, m in moments do
			n += 1
			local row = Ui.make("Frame", { Size = UDim2.new(1, 0, 0, 40), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 1, LayoutOrder = n }, sheet)
			Ui.make("TextLabel", { Size = UDim2.new(1, -96, 0, 40), AutomaticSize = Enum.AutomaticSize.Y, TextWrapped = true, Text = `{Ui.clock(m.time)}: {GameModule.told(m)}`, TextSize = 14 }, row)
			local watch = Ui.button(row, "Watch", { AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, 0, 0, 3), Size = UDim2.fromOffset(82, 34) }, function()
				g:watch(s, moments, i)
			end)
			table.insert(self.presses, watch.gui)
		end
	end
	n += 1
	local row = Ui.make("Frame", { Size = UDim2.new(1, 0, 0, 52), BackgroundTransparency = 1, LayoutOrder = n }, sheet)
	table.insert(self.presses, row)
	local x = 0
	local function add(words: string, wide: number, look: string, press: () -> ())
		Ui.button(row, words, { Position = UDim2.fromOffset(x, 10), Size = UDim2.fromOffset(wide, 42), TextSize = 16 }, press):style(look)
		x += wide + 8
	end
	if crew then
		add("Pick the next shift", 176, "main", function()
			self.tab = "together"
			self:openMenu()
		end)
		add("The same again", 144, "plain", function()
			self.tab = "together"
			self.on.pick(g.place, g.id)
			self:openMenu()
		end)
	else
		add("Same traffic again", 170, "main", function()
			self.on.start(g.place, g.data.id, g.seed)
		end)
		add("New traffic", 124, "plain", function()
			self.on.start(g.place, g.data.id, g.seed + 1)
		end)
		add("Choose a shift", 140, "plain", function()
			self:openMenu()
		end)
	end
	if self.on.home then
		add("Back to the lobby", 156, "plain", self.on.home)
	end
	add("Stand up", 104, "plain", self.on.leave)
	self:arrange()
end

--- Once a frame. near: whether the player can see this screen at all.
function Console:draw(dt: number, near: boolean)
	local g = self.game
	local playing = self.seated and self:mine()
	if not playing then
		-- For passers-by ten times a second will do.
		self.rest += dt
		if not near or self.rest < 0.1 then
			return
		end
		dt, self.rest = self.rest, 0
	end
	local place = g.place
	local data = place and place.airport.data
	Ui.set(self.title, { Text = if data then `{string.upper(data.iata)} {TITLES[self.kind]}` else "" })
	local loading = g.loading
	local waits = g.team and g.sim ~= nil and not g.replay and g.board:GetAttribute("Waits") == true
	local late = if g.team and g.sim and not loading then g.team:late() else 0
	self.wait.Visible = (loading ~= nil or waits or late > 1200) and not (self.seated and self.menuOpen)
	if self.seated and self.menuOpen then
		self.menu:tick()
	end
	if waits and not loading then
		Ui.set(self.waitText, { Text = "Waiting until everyone is ready" })
		self.waitBar.Size = UDim2.fromScale(1, 1)
	elseif late > 1200 then
		Ui.set(self.waitText, { Text = "Catching up with the others" })
		self.waitBar.Size = UDim2.fromScale(1 - late / g.known, 1)
	end
	if loading then
		Ui.set(self.waitText, { Text = if g.replay then "Flying the shift again up to that moment" else loading.text })
		self.waitBar.Size = UDim2.new(math.clamp(loading.part, 0, 1), 0, 1, 0)
		if g:busy() then
			return
		end
	end
	local s = g.sim
	if not s or g:busy() then
		return -- in the middle of a step nothing is complete
	end
	local wind = g:wind()
	local breeze = if wind[2] < 0.5 then "calm" else `{Ui.three(if math.floor(wind[1] + 0.5) == 0 then 360 else math.floor(wind[1] + 0.5))}° at {math.floor(wind[2] + 0.5)} kt`
	Ui.set(self.clock, { Text = `{Ui.clock(s:get_time())}, wind {breeze}` })
	if not playing then
		Ui.set(self.sub, { Text = if g.team then g.data.name elseif g.quiet then "Automatic" else "Handled by the computer" })
		Ui.set(self.score, { Text = "" })
		Ui.set(self.progress, { Text = "" })
		Ui.set(self.idleText, { Text = self.on.idle(self.kind) })
		if self.kind == "radar" then
			self.map:draw(g, dt, nil, true)
		else
			self.map:draw(g, function()
				return false
			end, dt, nil, true)
		end
		return
	end
	if self.menuOpen then
		return
	end
	local team = g.team and not g.replay
	Ui.set(self.sub, { Text = if g.coach then g.data.name elseif team then `{g.data.name}  ·  {g:others()}` else `{g.data.name}, {if g.realistic then "realistic" else "relaxed"}` })
	Ui.set(self.score, { Text = `{Ui.number(s:get_total())} points{if g.team then `, {Ui.number(g:mine())} yours` else ""}` })
	local held, wished = g.coach ~= nil and (g.coach:get_holds() or g.coach:get_broken()), g:wished()
	local slow, who = nil, nil
	if team then
		slow, who = g:slower()
	end
	Ui.set(self.progress, { Text = g:progress() .. (if slow and slow == g.speed and wished and wished > slow then `, {who} asks for {slow}×` else "") })
	for v, b in self.speed do
		b:style(if g.speed == v then "on" elseif wished == v then "due" else "plain")
		b:enable(not held and g:allows(v))
	end
	if self.kind == "radar" then
		self.desk:draw(dt, g.coach and g.coach:get_mark())
	else
		self.desk:draw(dt)
	end
	Ui.set(self.no, { Text = if g.coach then "" else g.no })
	if self.calls.Visible and self.callsFor ~= g.selected then
		self:intercom(true)
	end
	local focus = self.lineBox:IsFocused()
	Ui.set(self.lineEdge, { Color = if focus then C.mag else C.soft, Thickness = if focus then 2 else 1 })
	self:lesson()
	self:replay()
end

return Console
