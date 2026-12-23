--!nocheck
-- What a screen shows before a shift: the airport, the rules, and the shifts. Together everyone in the tower picks one, and the crew works it
-- at three desks. On your own there are the tutorial and the shifts of this position alone.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local rt = require(ATC.Sim.rt)
local Places = require(ATC.Places)
local Ui = require(script.Parent.Ui)
local Team = require(script.Parent.Team)

local C = Ui.C
local Menu = {}
Menu.__index = Menu

local ABOUT = {
	radar = { title = "Radar: Arrival and Departure", text = "Guide airliners onto the runways, climb departures out through them, steer around storms, and keep everyone apart." },
	tower = { title = "Tower: the runways", text = "Clear landings, fit take-offs between them, and let aircraft cross the take-off runway to reach their gates. Everyone taxies by themselves." },
	ground = { title = "Ground: the taxiways", text = "Approve pushbacks, choose taxi routes, and keep aircraft from meeting nose to nose. Tower runs by itself." },
}
local DESKS = { "radar", "tower", "ground" }
local LISTS = { radar = "shifts", tower = "towers", ground = "grounds" }

--- on: start(place, id, seed), pick(place, id), join(), tab(name), leave(), back(), browse(place), rules(realistic).
function Menu.new(root: Frame, kind: string, on)
	local W, H = root.Size.X.Offset, root.Size.Y.Offset
	local self = setmetatable({ root = root, kind = kind, on = on, W = W, H = H }, Menu)
	local g = Ui.frame(root, 0, 0, W, H, { BackgroundColor3 = C.paper, ZIndex = 20, Visible = false, Active = true })
	self.gui = g
	Ui.frame(g, 0, 0, W, 6, { BackgroundColor3 = on.color })
	self.tabs = {}
	for i, v in { { "together", "Together" }, { "own", "On your own" } } do
		self.tabs[v[1]] = Ui.button(g, v[2], { Position = UDim2.fromOffset(36 + (i - 1) * 172, 24), Size = UDim2.fromOffset(164, 42), TextSize = 18 }, function()
			on.tab(v[1])
		end)
	end
	Ui.label(g, 398, 18, W - 398 - 360, 28, { Text = if Ui.compact then Team.NAMES[kind] else ABOUT[kind].title, TextSize = 22, FontFace = Ui.bold, TextTruncate = Enum.TextTruncate.AtEnd })
	self.about = Ui.label(g, 398, 46, W - 398 - 360, 36, { TextSize = 14, TextColor3 = C.soft, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Top, Visible = not Ui.compact })
	Ui.label(g, 36, H - 26, 700, 18, { Text = "For entertainment only, not for navigation. Maps © OpenStreetMap contributors, Open Database Licence.", TextSize = 12, TextColor3 = C.soft })
	Ui.button(g, "Stand up", { Position = UDim2.fromOffset(W - 156, 24), Size = UDim2.fromOffset(120, 42), TextSize = 17 }, on.leave)
	self.backButton = Ui.button(g, "Back to the shift", { Position = UDim2.fromOffset(W - 346, 24), Size = UDim2.fromOffset(178, 42), TextSize = 17 }, on.back)

	self.warning = Ui.label(g, W - 636, if Ui.compact then H - 27 else 70, 600, 20, { TextSize = 15, TextColor3 = C.amber, TextXAlignment = Enum.TextXAlignment.Right, Text = "" })

	-- The airports, each with its runways as they lie, north up and to the same scale.
	self.airports = {}
	for i, p in Places.list do
		local b = Ui.button(g, "", { Position = UDim2.fromOffset(36 + (i - 1) * 430, 98), Size = UDim2.fromOffset(418, 84) }, function()
			on.browse(p)
		end)
		local box = Ui.frame(b.gui, 10, 8, 96, 68, { BackgroundTransparency = 1 })
		local lines, x0, x1, y0, y1 = {}, math.huge, -math.huge, math.huge, -math.huge
		for _, r in p.airport.data.runways do
			local a, c = p.airport.ends[r.ends[1].id].start, p.airport.ends[r.ends[2].id].start
			table.insert(lines, { a, c })
			for _, v in { a, c } do
				x0, x1, y0, y1 = math.min(x0, v.x), math.max(x1, v.x), math.min(y0, v.y), math.max(y1, v.y)
			end
		end
		local bars = {}
		for _, l in lines do
			local ax, ay = 48 + (l[1].x - (x0 + x1) / 2) * 28, 34 - (l[1].y - (y0 + y1) / 2) * 28
			local bx, by = 48 + (l[2].x - (x0 + x1) / 2) * 28, 34 - (l[2].y - (y0 + y1) / 2) * 28
			table.insert(bars, Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromOffset((ax + bx) / 2, (ay + by) / 2), Size = UDim2.fromOffset(math.sqrt((bx - ax) ^ 2 + (by - ay) ^ 2), 3), Rotation = math.deg(math.atan2(by - ay, bx - ax)), BackgroundColor3 = C.ink }, box))
		end
		local d = p.airport.data
		local words = {
			Ui.label(b.gui, 118, 8, 290, 26, { Text = `{d.city}, {d.iata}`, TextSize = 21, FontFace = Ui.bold }),
			Ui.label(b.gui, 118, 34, 290, 18, { Text = d.name, TextSize = 15 }),
			Ui.label(b.gui, 118, 54, 296, 18, { Text = p.about, TextSize = 13, TextColor3 = C.soft }),
		}
		self.airports[p.id] = { b = b, bars = bars, words = words }
	end
	-- The rules.
	local x = 36 + 430 * 2 + 10
	self.relaxed = Ui.button(g, "Relaxed", { Position = UDim2.fromOffset(x, 98), Size = UDim2.fromOffset(112, 38), TextSize = 16 }, function()
		on.rules(false)
	end)
	self.real = Ui.button(g, "Realistic", { Position = UDim2.fromOffset(x + 118, 98), Size = UDim2.fromOffset(112, 38), TextSize = 16 }, function()
		on.rules(true)
	end)
	self.rules = Ui.label(g, x, 142, W - x - 36, 44, { TextSize = 13, TextColor3 = C.soft, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Top })
	self.cards = Ui.make("ScrollingFrame", { Position = UDim2.fromOffset(36, 200), Size = UDim2.fromOffset(W - 60, H - 232), BackgroundTransparency = 1, CanvasSize = UDim2.new(), ScrollBarThickness = 8, ScrollBarImageColor3 = C.soft, ScrollingDirection = Enum.ScrollingDirection.Y }, g)
	return self
end

local function rulesText(kind: string, place, realistic: boolean): string
	if kind == "tower" then
		return if realistic then "Every clearance goes out, and one that breaks a rule costs 500 points. The third time, or a collision, ends the shift." else "A clearance that would break a rule is held back, and the strip says why."
	elseif kind == "ground" then
		return if realistic then "Crews follow their route blindly: if two meet nose to nose, a tug has to take one away, which costs 500 points." else "Crews let each other pass, so nobody gets stuck."
	end
	local visual = {}
	for id, a in place.airport.arrivals.approaches do
		if a.kind == "visual" then
			table.insert(visual, id)
		end
	end
	table.sort(visual)
	local eyes = if #visual > 0 then ` Runways {Ui.both(visual)} are visual in both.` else ""
	return if realistic then `Aircraft pick up the ILS only within 25 NM and the glide path within 10. Turn them onto final at 30° or less, and fly 2 NM level first.{eyes}` else `The ILS works at any distance, and crews can turn onto final at up to 45°.{eyes}`
end

--- info: tab, place, realistic; best: the best score of each shift, by its key; done: the lessons that are finished; going: a shift can be
--- gone back to; own: it is one of the player's own, at the desk `elsewhere` if not here; joined: the player works with the others; team: the
--- shift that all work together.
function Menu:show(info)
	local place, realistic, best, together = info.place, info.realistic, info.best, info.tab == "together"
	self.gui.Visible = true
	self.backButton:show(info.going)
	self.warning.Text = if together and info.own then "Your own shift is still going on. Picking one here ends it." elseif not together and info.elsewhere then `Your {info.elsewhere} shift is still going on. Starting one here ends it.` elseif not together and info.team:now() and not info.team.board:GetAttribute("Over") and #Team.who("radar") + #Team.who("tower") + #Team.who("ground") > (if info.own then 0 else 1) then "The others go on without you." else ""
	for name, t in self.tabs do
		t:style(if name == info.tab then "on" else "plain")
	end
	self.about.Text = if together then "Everyone picks a shift and works it together: Radar brings the aircraft in, Tower lands them, Ground takes them to their gates, and the same the other way round." else ABOUT[self.kind].text
	for id, a in self.airports do
		local on = id == place.id
		a.b:style(if on then "on" else "quiet")
		for _, b in a.bars do
			b.BackgroundColor3 = if on then C.paper else C.ink
		end
		for i, w in a.words do
			w.TextColor3 = if on then C.paper elseif i == 3 then C.soft else C.ink
		end
	end
	self.relaxed:style(if realistic then "plain" else "on")
	self.real:style(if realistic then "on" else "plain")
	self.rules.Text = rulesText(self.kind, place, realistic)
	self.cards:ClearAllChildren()
	self.status = nil
	if together then
		self:crew(info)
		return
	end
	local done = info.done
	local list = place[LISTS[self.kind]]
	local lesson = nil
	for _, l in place.lessons do
		if (if l.radar then "radar" elseif l.field.ground then "ground" else "tower") == self.kind then
			lesson = l
		end
	end
	local W, top = self.W - 72, 0
	if lesson then
		local g = Ui.frame(self.cards, 0, 0, W, 62, { BackgroundColor3 = C.deep })
		Ui.corner(g, 8)
		Ui.frame(g, 0, 8, 5, 46, { BackgroundColor3 = C.amber })
		Ui.label(g, 22, 9, 500, 24, { Text = "New here? Start with the lesson", TextSize = 19, FontFace = Ui.bold })
		Ui.label(g, 22, 33, 900, 20, { Text = `{lesson.about} About {lesson.minutes} minutes.`, TextSize = 15, TextColor3 = C.soft })
		Ui.button(g, if done[lesson.id] then "Done. Again?" else "Start the lesson", { Position = UDim2.fromOffset(W - 196, 10), Size = UDim2.fromOffset(182, 42), TextSize = 17 }, function()
			self.on.start(place, lesson.id, 1)
		end):style(if done[lesson.id] then "plain" else "main")
		top = 74
	end
	self:deal(list, top, function(g, add, s, cw, ch)
		add(s.teaches, C.soft)
		for _, b in s.brief do
			add("•  " .. b, C.ink)
		end
		local score = best[Menu.key(place, s.id, realistic)]
		Ui.button(g, `Start {s.id}`, { Position = UDim2.fromOffset(16, ch - 48), Size = UDim2.fromOffset(112, 36), TextSize = 16 }, function()
			self.on.start(place, s.id, s.seed)
		end):style("main")
		Ui.label(g, 142, ch - 48, cw - 156, 36, { Text = if score then `Best score {Ui.number(score)}` else "Not finished yet", TextSize = 14, TextColor3 = C.soft })
	end)
end
--- Lays the shifts out as cards, below what is there already. fill: puts the words and the button on one of them.
function Menu:deal(list, top: number, fill)
	local W = self.W - 72
	local columns = if #list > 5 then 4 elseif #list == 5 then 3 else 2
	local rows = math.ceil(#list / columns)
	local gap = 14
	local cw, ch = (W - gap * (columns - 1)) / columns, math.max(176, (self.H - 232 - top - gap * (rows - 1)) / rows)
	local small = ch < 270
	self.cards.CanvasSize = UDim2.fromOffset(0, top + rows * (ch + gap) - gap)
	for i, s in list do
		local g = Ui.frame(self.cards, ((i - 1) % columns) * (cw + gap), top + (i - 1) // columns * (ch + gap), cw, ch, { BackgroundColor3 = C.deep })
		Ui.corner(g, 8)
		Ui.stroke(g, C.line)
		Ui.label(g, 16, 10, cw - 30, 26, { Text = `{s.id}. {s.name}`, TextSize = 19, FontFace = Ui.bold })
		local text = Ui.scroll(g, 16, 37, cw - 22, ch - 92, if small then 3 else 4, { ScrollBarThickness = 5 })
		fill(g, function(words: string, color: Color3, bold: boolean?)
			local first = #text:GetChildren() == 1
			Ui.make("TextLabel", { Size = UDim2.new(1, -10, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, TextWrapped = true, Text = words, TextColor3 = color, TextSize = if not small then 16 elseif first then 14 else 13.5, FontFace = if bold then Ui.bold else Ui.plain, LayoutOrder = #text:GetChildren() }, text)
		end, s, cw, ch)
	end
end

-- Together.

--- What the server is about to begin: the shift, whether by the realistic rules, and the seconds left.
local function upcoming(team): (any, string?, boolean, number?)
	local s, ends = team.board:GetAttribute("Next"), team.board:GetAttribute("Ends")
	if not s then
		return nil
	end
	local v = string.split(s, "|")
	return Places.find(v[1]), v[2], v[3] == "realistic", if ends then math.max(0, ends - workspace:GetServerTimeNow()) else nil
end
--- Everyone at a desk, by whether they have picked.
local function voters(): ({ string }, { string })
	local with, without = {}, {}
	for _, p in Players:GetPlayers() do
		if p:GetAttribute("Desk") and not p:GetAttribute("Solo") and not p:GetAttribute("Away") then
			table.insert(if p:GetAttribute("Pick") then with else without, if p == Players.LocalPlayer then "you" else p.DisplayName)
		end
	end
	return with, without
end
--- The line above the cards, brought up to date.
function Menu:tick()
	local s = self.status
	if not s then
		return
	end
	local team = s.team
	local now = team:now()
	local place, id, realistic, left = upcoming(team)
	local with, without = voters()
	local title, words
	local picked = place and `{Places.crewed(place, id).name}{if place.id ~= s.place.id then ` at {place.airport.data.city}` else ""}`
	if picked and left then
		title = `{picked} begins in {Ui.clock(math.ceil(left))}, {if realistic then "realistic" else "relaxed"}`
		words = if #without > 0 then `Still to pick: {Ui.both(without)}.` else "Everyone has picked."
	elseif now then
		local desks = {}
		for _, desk in DESKS do
			local names = Team.who(desk)
			table.insert(desks, `{Team.NAMES[desk]}: {if #names > 0 then table.concat(names, ", ") else "automatic"}`)
		end
		local over = team.board:GetAttribute("Over")
		title = if over then "Pick the next shift" else `{Places.crewed(now.place, now.id).name} at {now.place.airport.data.city} is going on`
		words = if over then "It begins when everyone at a desk has picked, or 30 seconds after the first pick." elseif picked then `For {picked}: {Ui.both(with)}. It takes more than half of you to change.` else table.concat(desks, "  ·  ")
	else
		title = "Pick a shift to work together"
		words = if #with + #without > 1 then "It begins when everyone at a desk has picked, or 30 seconds after the first pick. The most picks win." else "Others can join at any time. Desks without a player run by themselves."
	end
	Ui.set(s.title, { Text = title })
	Ui.set(s.words, { Text = words })
end
function Menu:crew(info)
	local place, realistic, best, team = info.place, info.realistic, info.best, info.team
	local W = self.W - 72
	local now = team:now()
	local g = Ui.frame(self.cards, 0, 0, W, 62, { BackgroundColor3 = C.deep })
	Ui.corner(g, 8)
	Ui.frame(g, 0, 8, 5, 46, { BackgroundColor3 = self.on.color })
	self.status = { team = team, place = place, title = Ui.label(g, 22, 9, W - 250, 24, { TextSize = 19, FontFace = Ui.bold }), words = Ui.label(g, 22, 33, W - 250, 20, { TextSize = 15, TextColor3 = C.soft, TextTruncate = Enum.TextTruncate.AtEnd }) }
	if now and not team.board:GetAttribute("Over") and not info.joined then
		Ui.button(g, `Join at {Team.NAMES[self.kind]}`, { Position = UDim2.fromOffset(W - 196, 10), Size = UDim2.fromOffset(182, 42), TextSize = 17 }, self.on.join):style("main")
	end
	self:tick()
	local list, me = {}, Players.LocalPlayer:GetAttribute("Pick")
	for _, s in place.shifts do
		local data = Places.crewed(place, s.id)
		if data then
			table.insert(list, data)
		end
	end
	local at = table.find(DESKS, self.kind)
	self:deal(list, 74, function(card, add, s, cw, ch)
		add(s.teaches, C.soft)
		add(`{Team.NAMES[self.kind]}, that is you:`, self.on.color, true)
		add(s.brief[at], C.ink)
		if ch >= 270 then
			for i, desk in DESKS do
				if i ~= at then
					add(`{Team.NAMES[desk]}: {s.brief[i]}`, C.soft)
				end
			end
		end
		local key, names = `{place.id}|{s.id}`, {}
		for _, p in Players:GetPlayers() do
			if p:GetAttribute("Pick") == key then
				table.insert(names, if p == Players.LocalPlayer then "You" else p.DisplayName)
			end
		end
		local mine = me == key
		if mine then
			card.UIStroke.Color, card.UIStroke.Thickness = self.on.color, 2
		end
		Ui.button(card, if mine then "Picked" else `Pick {s.id}`, { Position = UDim2.fromOffset(16, ch - 48), Size = UDim2.fromOffset(112, 36), TextSize = 16 }, function()
			self.on.pick(place, if mine then nil else s.id)
		end):style(if mine then "on" else "main")
		local score = best[Menu.key(place, "crew" .. s.id, realistic)]
		Ui.label(card, 142, ch - 48, cw - 156, 36, { Text = if #names > 0 then table.concat(names, ", ") elseif score then `Your best crew {Ui.number(score)}` else "Not finished yet", TextSize = 14, TextColor3 = if #names > 0 then C.amber else C.soft, FontFace = if #names > 0 then Ui.bold else Ui.plain, TextTruncate = Enum.TextTruncate.AtEnd })
	end)
end

function Menu:hide()
	self.gui.Visible = false
end
--- Under which name a best score is kept.
function Menu.key(place, id: string, realistic: boolean): string
	return `{place.id}-{id}-{if realistic then "realistic" else "relaxed"}`
end

return Menu
