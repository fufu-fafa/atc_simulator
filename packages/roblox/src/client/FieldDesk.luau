--!nocheck
-- The Tower and Ground positions: the airport map, a line for each runway under it, and on the right the flight strips with their
-- clearances, the radio and the line for typed commands. From desk.ts.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local rt = require(ATC.Sim.rt)
local sim = require(ATC.Sim.index)
local Ui = require(script.Parent.Ui)
local Canvas = require(script.Parent.Canvas)
local Field = require(script.Parent.Field)
local Radio = require(script.Parent.RadioLog)

local C = Ui.C
--- ROW, LOW: how high the line of a runway under the map is, and that of one where nobody lands: it needs no scale for its final.
local SIDE, ROW, LOW = 456, 50, 30
-- Seconds of a frame that finding the next taxiways may take. On a phone, a junction with many ways on needs several frames.
local THINK_S = 0.004
local STAGE = { final = "On final", landing = "Landed", ["taxi in"] = "Taxiing to the gate", crossing = "Crossing", around = "Going around", ["taxi out"] = "Taxiing to the runway", holding = "Waiting for you", stand = "At the gate", push = "Pushing back", ["lining up"] = "Lining up", ["lined up"] = "On the runway", rolling = "Taking off", airborne = "In the air" }

local FieldDesk = {}
FieldDesk.__index = FieldDesk

local function blank()
	return { ways = {}, before = {}, on = false, key = "", state = "", next = {}, labels = {}, route = nil, line = {}, last = nil, job = nil }
end

function FieldDesk.new(root: Frame, game, pointer, moved: () -> ())
	local W, H = root.Size.X.Offset, root.Size.Y.Offset
	local self = setmetatable({ root = root, game = game, W = W, H = H, strips = {}, known = {}, plan = blank(), since = 0, bays = {} }, FieldDesk)
	local mapW = W - SIDE
	self.map = Ui.frame(root, 0, 0, mapW, H - ROW * 2, { BackgroundColor3 = C.field, ClipsDescendants = true, Active = true })
	self.boardBox = Ui.frame(root, 0, H - ROW * 2, mapW, ROW * 2, { ClipsDescendants = true })
	Ui.make("Frame", { Size = UDim2.new(1, 0, 0, 1), BackgroundColor3 = C.line, ZIndex = 5 }, self.boardBox)
	self.board = Canvas.new(self.boardBox, 2)
	self.field = Field.new(self.map, {
		select = function(id)
			game:select(id)
		end,
		moved = moved,
		pick = function(i)
			self:pick(i)
		end,
		back = function()
			self:back()
		end,
	})
	pointer:watch(self.map, self.field)
	-- The selected aircraft's clearances, next to it on the map.
	self.bubble = Ui.make("Frame", { AutomaticSize = Enum.AutomaticSize.X, Size = UDim2.fromOffset(0, 42), BackgroundColor3 = C.paper, Visible = false, ZIndex = 8, Active = true }, self.map)
	Ui.corner(self.bubble, 8)
	Ui.stroke(self.bubble, C.soft)
	Ui.pad(self.bubble, 4, 4)
	Ui.list(self.bubble, 5, true)

	local side = Ui.frame(root, mapW, 0, SIDE, H, { BackgroundColor3 = C.paper })
	Ui.make("Frame", { Size = UDim2.new(0, 1, 1, 0), BackgroundColor3 = C.line, ZIndex = 5 }, side)
	self.side = side
	self.name = Ui.label(side, 16, 8, SIDE - 30, 26, { TextSize = 22, FontFace = Ui.bold })
	self.status = Ui.label(side, 16, 33, SIDE - 30, 18, { TextSize = 14, TextColor3 = C.soft, TextTruncate = Enum.TextTruncate.AtEnd })
	self.nextBox = Ui.frame(side, 14, 58, SIDE - 28, 0, { BackgroundTransparency = 1, AutomaticSize = Enum.AutomaticSize.Y, Visible = false })
	self.nextTitle = Ui.label(self.nextBox, 2, 0, SIDE - 30, 16, { TextSize = 14, TextColor3 = C.soft })
	self.nextRow = Ui.frame(self.nextBox, 0, 20, SIDE - 28, 0, { BackgroundTransparency = 1, AutomaticSize = Enum.AutomaticSize.Y })
	Ui.make("UIListLayout", { FillDirection = Enum.FillDirection.Horizontal, Wraps = true, Padding = UDim.new(0, 6), SortOrder = Enum.SortOrder.LayoutOrder }, self.nextRow)
	local log = if Ui.compact then 0 else 128
	self.logTop = H - log - 64
	self.list = Ui.scroll(side, 10, 58, SIDE - 16, self.logTop - 64, 2)
	self.radio = if Ui.compact then Radio.over(self.map, mapW - 330) else Radio.new(side, 0, self.logTop, SIDE, log)
	if self.radio.back then
		table.insert(self.field.covers, self.radio.back)
	end
	return self
end

function FieldDesk:load()
	local g = self.game
	self.field:reset(g)
	self.radio:clear()
	self.list:ClearAllChildren()
	Ui.list(self.list, 2)
	self.strips, self.known, self.bays, self.plan = {}, {}, {}, blank()
	if g.kind == "radar" then
		return
	end
	local t = g.sim
	self.high = nil
	self:rooms()
	local lands, leaves = {}, {}
	for _, s in g.data.arrivals do
		if not table.find(lands, s.runway) then
			table.insert(lands, s.runway)
		end
	end
	for _, s in g.data.departures do
		if not table.find(leaves, s.runway) then
			table.insert(leaves, s.runway)
		end
	end
	local linked, over = g.place.airport.arrivals.departures.linked, {}
	for _, r in leaves do
		if linked[r] and table.find(lands, linked[r].runway) and g.place.rules.crossings[linked[r].runway] then
			table.insert(over, r)
		end
	end
	local function has(...)
		local set = {}
		for _, s in { ... } do
			set[s] = true
		end
		return set
	end
	local moving, off = has("push", "taxi out", "taxi in", "holding", "crossing"), has("holding", "lining up", "lined up", "rolling", "airborne")
	local bays
	if g.kind == "ground" then
		bays = {
			{ "Asking for pushback", function(f) return f.stage == "stand" end },
			{ "Asking for a route", function(f) return f.asks == "taxi" end },
			{ "Under way", function(f) return not f.reached and moving[f.stage] or f.stage == "landing" and f.told:has("taxi") end },
			{ "With Tower", function() return true end, true },
		}
	elseif g.team then
		bays = {
			{ "Landing", function(f) return f.stage == "final" or f.stage == "around" end },
			{ "Waiting to cross", function(f) return f.plan.arriving and f.stage == "holding" end },
			{ "Take-off", function(f) return not f.plan.arriving and (off[f.stage] or f.reached) end },
			{ "With Ground", function() return true end, true },
		}
	else
		bays = { { `Landing on {table.concat(lands, " and ")}`, function(f) return f.stage == "final" or f.stage == "around" end } }
		if #over > 0 then
			table.insert(bays, { `Waiting to cross {table.concat(over, " and ")}`, function(f) return f.plan.arriving and f.stage == "holding" end })
		end
		table.insert(bays, { `Take-off from {table.concat(leaves, " and ")}`, function(f) return not f.plan.arriving and off[f.stage] end })
		table.insert(bays, { "Taxiing by themselves", function() return true end, true })
	end
	self.manyLands = #lands > 1
	for i, b in bays do
		local box = Ui.make("Frame", { Size = UDim2.new(1, -12, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 1, LayoutOrder = i }, self.list)
		Ui.list(box, 4)
		Ui.make("TextLabel", { Size = UDim2.new(1, 0, 0, 20), Text = b[1], TextSize = 14, TextColor3 = C.soft, LayoutOrder = -2 }, box)
		local none = Ui.make("TextLabel", { Size = UDim2.new(1, 0, 0, 18), Text = "   No one", TextSize = 13, TextColor3 = Ui.mix(C.soft, C.paper, 0.7), LayoutOrder = -1 }, box)
		self.bays[i] = { has = b[2], small = b[3], box = box, none = none, count = 0 }
	end
end

--- The lines under the map, one for each runway in use: its name, where its line begins, how high that is, and whether anyone lands there. The second
--- result is how high they are together.
function FieldDesk:lines()
	local g, list, y = self.game, {}, 0
	for _, r in g.sim:get_runways() do
		local lands = false
		for _, a in g.data.arrivals do
			lands = lands or a.runway == r
		end
		table.insert(list, { name = r, top = y, high = if lands then ROW else LOW, lands = lands })
		y += list[#list].high
	end
	return list, y
end
--- The map, and the lines under it. A runway change adds and removes some.
function FieldDesk:rooms()
	local _, high = self:lines()
	if high == self.high then
		return
	end
	self.high = high
	self.boardBox.Size = UDim2.fromOffset(self.W - SIDE, high)
	self.boardBox.Position = UDim2.fromOffset(0, self.H - high)
	self.map.Size = UDim2.fromOffset(self.W - SIDE, self.H - high)
end

-- Putting a route together.

--- Is the route being put together complete?
function FieldDesk:complete(): boolean
	return self.plan.route ~= nil
end
function FieldDesk:forget()
	self.plan = blank()
end
function FieldDesk:pick(i: number)
	local p = self.plan
	local t = p.next[i]
	if not t then
		return
	end
	table.insert(p.before, { ways = p.ways, last = p.last })
	p.last = self.field:chipAt(i) or t.at
	self:turnTo(t.ways)
end
--- Another route so far: what followed from the one before no longer holds, and what was still being worked out for it is dropped.
function FieldDesk:turnTo(ways)
	local p = self.plan
	p.ways, p.key, p.next, p.labels, p.route, p.job = ways, "", {}, {}, nil, nil
	self.since = 1
end
function FieldDesk:back()
	local was = table.remove(self.plan.before)
	if was then
		self.plan.last = was.last
		self:turnTo(was.ways)
	end
end
--- Brings the plan up to date with where the aircraft is now. Returns whether there is something to plan.
function FieldDesk:planning(f): boolean
	local g, p = self.game, self.plan
	local t = g.sim
	local open = g.kind == "ground" and f ~= nil and not g.replay and not g.script and not f.reached and not f.want and not f.told:has("push") and not f.told:has("taxi")
	if open then
		local under = f.stage == "landing" or f.stage == "taxi in" or f.stage == "taxi out"
		open = f.stage == "stand" or f.mover ~= nil and (f.asks == "taxi" or f.stage == "push" and not t:hasRoute(f) or p.on and under)
		open = open and not (f.stage == "push" and t:hasRoute(f))
	end
	if not open then
		if #p.ways > 0 or #p.next > 0 or p.on then
			self.plan = blank()
		end
		return false
	end
	if p.job then
		self:think()
		return true
	end
	local tick = tostring(t.ticks // 4)
	if p.key == tick then
		return true
	end
	local have = t:chosen(f, p.ways)
	if not have then
		self:forget()
		return false
	end
	local state = `{f.stage} {table.concat(have, " ")}`
	local was = p.key ~= "" and p.state == state
	p.key = tick
	if was then
		return true
	end
	p.state = state
	local net, ways = g.place.net, p.ways
	if #ways > 0 then
		p.line = net:trace(have)
	end
	p.job = coroutine.create(function()
		local route = t:finished(f, have) or nil
		local next = if route then {} else t:turnings(f, ways)
		p.route, p.next, p.labels = route, next, sim.turningNames(next)
		p.line = if #ways > 0 then net:trace(if route then route.ways else have) else {}
	end)
	self:think()
	return true
end
--- Goes on finding out what can come next, for a small part of this frame. It belongs to the plan: with another plan, or another route in it, it is never finished.
function FieldDesk:think()
	local p = self.plan
	local job = p.job
	p.job = nil
	if not rt.work(job, THINK_S) then
		p.job = job
	end
end
--- The next taxiways as buttons beside the map, the same as those on it.
function FieldDesk:row(f, open: boolean)
	local p, box = self.plan, self.nextBox
	Ui.set(box, { Visible = open })
	local top = if open then 58 + math.max(62, box.AbsoluteSize.Y + 8) else 58
	Ui.set(self.list, { Position = UDim2.fromOffset(10, top), Size = UDim2.fromOffset(SIDE - 16, self.logTop - top - 6) })
	if not open then
		return
	end
	if p.job and #p.next == 0 and not p.route then
		return -- in a moment
	end
	local begun = #p.before > 0
	local title = if p.route then "Route complete" elseif #p.next > 0 then (if begun then "Then" elseif f.stage == "stand" then "First taxiway" else "Next taxiway") else "No way on from here: go back"
	local says, warned = {}, false
	for i, l in p.labels do
		local against = p.next[i].against
		says[i] = if against then l .. Ui.AGAINST else l
		warned = warned or against
	end
	local sign = `{title}|{begun}|{p.on}|{f.a.callsign}|{table.concat(says, "|")}`
	if self.rowSign == sign then
		return
	end
	self.rowSign = sign
	self.nextTitle.Text = if warned then `{title}.{Ui.AGAINST} goes against the usual direction` else title
	for _, v in self.nextRow:GetChildren() do
		if v:IsA("GuiButton") then
			v:Destroy()
		end
	end
	local n = 0
	local function add(label: string, look: string, press: () -> ())
		n += 1
		Ui.button(self.nextRow, label, { Size = UDim2.fromOffset(utf8.len(label) * 8.4 + 26, 34), LayoutOrder = n, TextSize = 15 }, press):style(look)
	end
	for i, l in says do
		add(l, if p.next[i].against then "warn" else "due", function()
			self:pick(i)
		end)
	end
	if begun then
		add("Back", "plain", function()
			self:back()
		end)
	end
	if begun or p.on then
		add(if begun then "Clear" else "Cancel", "plain", function()
			self:forget()
			self.since = 1
		end)
	end
end

-- What can be said.

--- What the player can say to a flight now, the usual one first.
function FieldDesk:actions(f, begun: boolean, route)
	local g, out = self.game, {}
	local t = g.sim
	local function add(label: string, say, back: boolean?)
		if not t:cannot(f, say) then
			table.insert(out, { label = label, say = say, main = not back })
		end
	end
	if g.kind == "ground" then
		if f.stage == "stand" then
			if not f.told:has("push") then
				table.insert(out, { label = "Push back", say = { push = route or {} }, main = true })
			end
		elseif f.asks == "taxi" or begun or f.stage == "push" and route and not t:hasRoute(f) then
			table.insert(out, { label = "Taxi", say = { taxi = route or {} }, main = true })
		end
		if f.told:has("hold") then
			add("Continue", { go = true })
		elseif not f.asks then
			add("Hold", { hold = true }, true)
		end
		if not begun and t:hasRoute(f) and not f.want and f.mover and not f.asks and (f.stage == "landing" or f.stage == "taxi in" or f.stage == "taxi out") and not f.reached then
			table.insert(out, { label = "New route", main = false })
		end
		return out
	end
	add("Clear to land", { land = true })
	local over = t:ahead(f)
	add(`Cross {over and over.runway or ""}`, { cross = true })
	add("Line up", { lineUp = true })
	add("Take off", { takeOff = true })
	add("Hold", { holdPosition = true }, true)
	add("Go around", { goAround = true }, true)
	return out
end
--- The same with the reason why each has to wait. Worked out once a second for a flight, since finding routes takes time.
function FieldDesk:options(f)
	local g, p = self.game, self.plan
	local t, id = g.sim, f.a.callsign
	local mine = id == g.selected
	local begun, route = mine and (p.on or #p.before > 0), if mine then p.route else nil
	local key = `{t.ticks // 4} {f.stage} {f.asks} {table.concat(f.told:values(), ",")} {f.want ~= nil} {begun} {if route then table.concat(route.ways, " ") else ""}`
	local old = self.known[id]
	if old and old.key == key then
		return old
	end
	local list, why = self:actions(f, begun, route), {}
	for i, a in list do
		local no = nil
		if a.say then
			if g.kind == "ground" then
				if a.main and a.label ~= "Continue" and not route then
					local to = `gate {f.plan.gate}`
					if not f.plan.arriving then
						local names = {}
						for _, v in t:targets(f) do
							table.insert(names, v.name)
						end
						to = table.concat(names, " or ")
					end
					if begun then
						no = `Its route has to go on to {to}.`
					elseif a.label == "Taxi" and not t:hasRoute(f) then
						no = `Pick its route to {to}.`
					end
				elseif a.main and route then
					no = t:cannot(f, a.say)
				end
			end
			if not no and not t.realistic then
				no = t:rule(f, a.say)
			end
		end
		why[i] = no or ""
	end
	local fresh = { key = key, list = list, why = why }
	self.known[id] = fresh
	return fresh
end
--- The first thing the player would normally say to this flight, for the Enter key.
function FieldDesk:usual()
	local g = self.game
	local f = g:picked()
	if not f then
		return
	end
	g:settle()
	local o = self:options(f)
	for i, a in o.list do
		if a.main and a.say and o.why[i] == "" then
			if g:tell(f.a.callsign, { a.say }) then
				self:forget()
			end
			return
		end
	end
end
function FieldDesk:press(id: string, label: string)
	local g = self.game
	g:settle()
	local f = g:find(id)
	if not f then
		return
	end
	for _, a in self:options(f).list do
		if a.label == label then
			if not a.say then
				g:select(id)
				self:forget()
				self.plan.on = true
			else
				local plan = if g.selected == id then self.plan else nil
				g:select(id)
				if g:tell(id, { a.say }) then
					self:forget()
				elseif plan then
					self.plan = plan
				end
			end
			self.since = 1
			return
		end
	end
end
--- Puts the buttons for a flight into a box. Returns why the last one that has to wait does so.
function FieldDesk:buttons(f, box, small: number): string
	local o, id = self:options(f), f.a.callsign
	local sign = id
	for _, a in o.list do
		sign ..= "|" .. a.label
	end
	if box.sign ~= sign then
		box.sign = sign
		for _, b in box.list or {} do
			b.gui:Destroy()
		end
		box.list = {}
		for i, a in o.list do
			local b = Ui.button(box.gui, a.label, { Size = UDim2.fromOffset(#a.label * 7.6 + 22, small), LayoutOrder = i, TextSize = 14 }, function()
				self:press(id, a.label)
			end)
			b.label = a.label
			box.list[i] = b
		end
	end
	local why = ""
	for i, a in o.list do
		local ok = o.why[i] == ""
		box.list[i]:enable(ok)
		box.list[i]:style(if a.main and ok then "main" else "plain")
		if not ok then
			why = o.why[i]
		end
	end
	return why
end

--- Is this flight waiting for a clearance? Landings count from 5 NM.
function FieldDesk:waits(f): boolean
	local g = self.game
	if g.kind == "ground" then
		return f.asks ~= nil
	end
	return f.stage == "holding" and f.told.size == 0 or f.stage == "lined up" and not f.told:has("takeOff") or f.stage == "final" and not f.told:has("land") and not f.early and g.sim:out(f) < 5
end

-- The strips.
function FieldDesk:words(f): string
	local g = self.game
	local t = g.sim
	local wait = Ui.clock(math.max(0, t:get_time() - f.since))
	local told, stage, gate = f.told, f.stage, f.plan.gate
	if g.kind == "ground" then
		if told:has("hold") then
			return "Holding"
		elseif stage == "stand" then
			return `Gate {gate} to {f.plan.runway}, {if told:has("push") then "cleared" else `waiting {wait}`}`
		elseif f.asks == "taxi" then
			return `{if f.plan.arriving then `Gate {gate}` else `To {f.plan.runway}`}, waiting {wait}`
		elseif stage == "push" then
			return `Pushing back, to {f.point}`
		elseif stage == "holding" and f.plan.arriving then
			return `At {f.point}, Tower lets it cross`
		elseif stage == "final" then
			return `{f.plan.runway}, {rt.toFixed(math.max(0, t:out(f)), 1)} NM`
		elseif f.reached then
			return `{f.point}, {if stage == "holding" or stage == "taxi out" then "in line" else STAGE[stage]}`
		end
		return if f.plan.arriving then `To gate {gate}` else `To {f.point}`
	end
	if stage == "final" then
		return `{if self.manyLands then `{f.plan.runway}, ` else ""}{rt.toFixed(math.max(0, t:out(f)), 1)} NM{if told:has("land") then ", cleared" elseif f.early then ", still with Radar" else ""}`
	elseif stage == "taxi out" and f.reached then
		return `In line, {f.point}`
	elseif stage == "stand" then
		return `Gate {gate}`
	elseif stage == "holding" then
		return `{f.point}, {if told:has("takeOff") then "cleared to go" elseif told.size > 0 then "cleared" else `waiting {wait}`}`
	elseif stage == "lined up" then
		return if told:has("takeOff") then "Cleared to go" else `On {f.plan.runway} {wait}`
	elseif stage == "lining up" then
		return `Lining up{if told:has("takeOff") then ", cleared to go" else ""}`
	elseif stage == "taxi in" or stage == "landing" then
		return `Gate {gate}`
	elseif stage == "taxi out" then
		return `To {f.point}`
	end
	return STAGE[stage]
end
--- Why a Ground flight is in trouble, or just standing.
function FieldDesk:trouble(f): (string, boolean)
	local t, id, worst = self.game.sim, f.a.callsign, nil
	for _, m in t.meetings do
		if (m.a == id or m.b == id) and (not worst or m.level == "red" and worst.level ~= "red" or m.level == worst.level and m.seconds < worst.seconds) then
			worst = m
		end
	end
	if worst then
		local other = if worst.a == id then worst.b else worst.a
		if worst.level == "red" then
			return `■ Nose to nose with {other} on {worst.place}: a tug comes in {worst.seconds} s`, true
		end
		return `! Meets {other} on {worst.place} in {worst.seconds} s`, false
	end
	local who = if f.asks then nil else t:waitsFor(f)
	return if who then `Waits for {who}` else "", false
end
function FieldDesk:strip(id: string)
	local g = self.game
	local gui = Ui.make("Frame", { Size = UDim2.new(1, 0, 0, 46), BackgroundColor3 = C.deep }, nil)
	Ui.corner(gui, 6)
	local edge = Ui.stroke(gui, C.line)
	local flag = Ui.make("Frame", { Size = UDim2.new(0, 4, 1, 0), BackgroundColor3 = C.line, ZIndex = 3 }, gui)
	local who = Ui.make("TextButton", { Size = UDim2.new(1, 0, 0, 46), Text = "", BackgroundTransparency = 1, BackgroundColor3 = C.ink }, gui)
	Ui.corner(who, 6)
	who.Activated:Connect(function()
		g:select(id)
	end)
	local s = { gui = gui, edge = edge, flag = flag, who = who }
	s.id = Ui.label(who, 12, 4, 80, 20, { TextSize = 15, FontFace = Ui.monoBold, Text = id })
	s.type = Ui.label(who, 90, 4, 70, 20, { TextSize = 13, FontFace = Ui.mono })
	s.due = Ui.label(who, 150, 4, 90, 20, { TextSize = 13, FontFace = Ui.mono })
	s.note = Ui.label(who, 12, 23, 230, 18, { TextSize = 13.5, TextTruncate = Enum.TextTruncate.AtEnd })
	s.acts = { gui = Ui.make("Frame", { AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, -5, 0, 5), Size = UDim2.fromOffset(0, 36), AutomaticSize = Enum.AutomaticSize.X, BackgroundTransparency = 1, ZIndex = 4 }, gui) }
	Ui.list(s.acts.gui, 4, true)
	s.why = Ui.make("TextLabel", { Position = UDim2.fromOffset(12, 44), Size = UDim2.new(1, -20, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, TextWrapped = true, TextSize = 13, TextColor3 = C.amber, Text = "" }, gui)
	return s
end
function FieldDesk:lists()
	local g = self.game
	local t, left = g.sim, {}
	for id in self.strips do
		left[id] = true
	end
	for _, b in self.bays do
		b.count = 0
	end
	for _, f in t.flights do
		local id = f.a.callsign
		left[id] = nil
		local bay
		for _, b in self.bays do
			if b.has(f) then
				bay = b
				break
			end
		end
		bay.count += 1
		local s = self.strips[id]
		if not s then
			s = self:strip(id)
			self.strips[id] = s
		end
		if s.bay ~= bay then
			s.bay = bay
			s.gui.LayoutOrder = math.floor(os.clock() * 100) % 1000000
			s.gui.Parent = bay.box
			s.high = if bay.small then 28 else 46
			s.who.Size = UDim2.new(1, 0, 0, s.high)
			s.note.Position = if bay.small then UDim2.fromOffset(236, 5) else UDim2.fromOffset(12, 23)
			s.id.Position, s.type.Position, s.due.Position = UDim2.fromOffset(12, 4), UDim2.fromOffset(90, 4), UDim2.fromOffset(150, 4)
			s.acts.gui.Visible = not bay.small or g.kind == "ground"
			s.why.Position = UDim2.fromOffset(12, s.high + 1)
		end
		local why = self:buttons(f, s.acts, if bay.small then 24 else 36)
		if bay.small then
			s.acts.gui.Visible = #s.acts.list > 0 and g.kind == "ground"
			s.acts.gui.Position = UDim2.new(1, -4, 0, 2)
		else
			s.acts.gui.Position = UDim2.new(1, -5, 0, 5)
		end
		local mine, late, red = id == g.selected, t:latePoints(f), false
		local trouble = ""
		if g.kind == "ground" then
			trouble, red = self:trouble(f)
		end
		local color = if mine then C.paper elseif bay.small then C.soft else C.ink
		Ui.set(s.who, { BackgroundTransparency = if mine then 0 else 1 })
		Ui.set(s.id, { TextColor3 = color })
		Ui.set(s.type, { Text = `{f.a.perf.type}{if f.a.perf.wake == "M" then "" else " " .. f.a.perf.wake}`, TextColor3 = color })
		Ui.set(s.due, { Text = if late > 0 then `−{late} pts` elseif f.paused then "paused" elseif f.due < math.huge then `due {Ui.clock(f.due)}` else "", TextColor3 = if mine then C.paper elseif late > 0 then C.amber else C.soft })
		Ui.set(s.note, { Text = self:words(f), TextColor3 = color })
		local words = if trouble ~= "" then trouble else why
		Ui.set(s.why, { Text = words, TextColor3 = if red then C.red else C.amber, FontFace = if red then Ui.bold else Ui.plain, Visible = words ~= "" })
		Ui.set(s.gui, { Size = UDim2.new(1, 0, 0, if words ~= "" then s.high + 5 + math.max(14, s.why.AbsoluteSize.Y) else s.high) })
		Ui.set(s.flag, { BackgroundColor3 = if red then C.red elseif self:waits(f) then C.amber else C.line })
	end
	for id in left do
		self.strips[id].gui:Destroy()
		self.strips[id], self.known[id] = nil, nil
	end
	for _, b in self.bays do
		Ui.set(b.none, { Visible = b.count == 0 })
	end
end

--- One line for each runway: what is happening on it, and who is on final, out to 12 NM.
function FieldDesk:runways()
	local g, c = self.game, self.board
	local t = g.sim
	local w = self.boardBox.AbsoluteSize.X
	if w < 10 then
		return
	end
	c:begin()
	local L, far = 58, g.place.rules.finalNm
	local function X(nm: number): number
		return L + math.clamp(nm, 0, far) / far * (w - L - 40)
	end
	local linked, outs = g.place.airport.arrivals.departures.linked, {}
	for _, s in g.data.departures do
		table.insert(outs, s.runway)
	end
	for i, l in (self:lines()) do
		local r, lands = l.name, l.lands
		local y, s = l.top + (if lands then 29 else l.high / 2 + 4), t:board(r)
		c:text(r, 12, y + (if lands then 5 else -2), C.ink, 16, "left", true)
		if i > 1 then
			c:line(0, l.top + 0.5, w, l.top + 0.5, C.line, 1)
		end
		c:text(`{if s.state == "closed" then "! " elseif s.state == "busy" then "■ " else ""}{s.text}`, L, if lands then y - 11 else y - 2, if s.state == "closed" then C.amber else C.ink, 14, "left", s.state ~= "open")
		if lands then
			c:line(X(0), y, X(far), y, C.ink, 1, 0.65)
			for d = 0, far do
				local k = if d % 5 == 0 then 4 else 2
				c:line(X(d), y - k, X(d), y + k, C.ink, 1, 0.65)
			end
			c:box(X(0) - 5, y - 6, 4, 12, C.runway)
			local beside = nil
			for _, o in outs do
				if linked[o] and linked[o].runway == r then
					beside = o
				end
			end
			local stop = t:needNm(if table.find(outs, r) or not beside then r else beside, r)
			c:line(X(stop), y - 7, X(stop), y + 7, C.amber, 2.5) -- a landing inside this line stops take-offs
			for _, f in t:final(r) do
				local x, mine, ok = X(t:out(f)), f.a.callsign == g.selected, f.told:has("land")
				local color = if mine then C.mag elseif f.early then C.soft else C.ink
				if ok then
					c:dot(x, y, 5.5, color, 0, 4)
				else
					c:dot(x, y, 5.5, C.paper, 0, 3)
					c:ring(x, y, 5, color, 1.8, false, 4)
				end
				c:text(f.a.callsign, if x < L + 30 then x - 4 else x, y + 18, color, 12, if x < L + 30 then "left" else "center", not ok, 5)
			end
		end
	end
	c:finish()
end

--- The selected aircraft's clearances, next to it. Once its route is complete they come up where the last taxiway was pressed, so that the same finger can send it off.
function FieldDesk:besides(show: boolean)
	local g, b = self.game, self.bubble
	local f = if show then g:picked() else nil
	local spot = if self.plan.route then self.plan.last else nil
	local at = f and self.field:where(f.a.callsign)
	if not f or not at and not spot or #self:options(f).list == 0 then
		b.Visible = false
		return
	end
	self.bubbleBox = self.bubbleBox or { gui = b }
	self:buttons(f, self.bubbleBox, 34)
	b.Visible = true
	local W, H, w = self.map.AbsoluteSize.X, self.map.AbsoluteSize.Y, b.AbsoluteSize.X
	if spot then
		local px, py = self.field:at(spot.x, spot.y)
		local main = self.bubbleBox.list[1].gui.AbsoluteSize.X
		b.Position = UDim2.fromOffset(math.clamp(px - 4 - main / 2, 6, W - w - 6), math.clamp(py - 21, 50, H - 100))
		return
	end
	local off = math.max(24, at.reach + 8)
	local label = self.field.labels.at[f.a.callsign]
	local below = at.y + off
	if label and label.y > at.y or below + 42 > H - 60 then
		below = if at.y - off - 46 > 50 then at.y - off - 46 else below
	end
	b.Position = UDim2.fromOffset(math.clamp(at.x - w / 2, 6, W - w - 6), below)
end

--- What the player sees of the route while it is put together, and of those that are about to meet.
function FieldDesk:overlay(f, open: boolean)
	local g, p = self.game, self.plan
	local t = g.sim
	if g.kind ~= "ground" then
		return nil
	end
	local back = nil
	if open and #p.before > 0 then
		local at = if p.route then (p.before[#p.before].last or p.last) else p.last
		if at then
			local b = self.bubble
			back = { at = at, clear = if p.route and b.Visible then { x = b.Position.X.Offset, y = b.Position.Y.Offset, w = b.AbsoluteSize.X, h = b.AbsoluteSize.Y } else nil }
		end
	end
	local picks = {}
	if open then
		for i, v in p.next do
			picks[i] = { label = p.labels[i], at = v.at, heading = v.heading, against = v.against }
		end
	end
	return {
		plan = if open and #p.line > 0 then { line = p.line, done = p.route ~= nil } else nil,
		picks = picks,
		back = back,
		targets = if open and f then t:targets(f) else {},
		hasRoute = function(v)
			return t:hasRoute(v)
		end,
		meetings = t.meetings,
	}
end

function FieldDesk:draw(dt: number)
	local g = self.game
	local t = g.sim
	if g.selected ~= self.selected then
		self.selected = g.selected
		self:forget()
		self.since = 1
	end
	local f = g:picked()
	self.since += dt
	local tenth = self.since >= 0.1
	if tenth or self.plan.job then
		self.open = self:planning(f)
		tenth = tenth or not self.plan.job -- what has just been found is shown at once
	end
	local open = self.open and f ~= nil
	self.field:draw(g, function(v)
		return self:waits(v)
	end, dt, self:overlay(f, open))
	self:besides(not (open and not self.plan.route) and not g.replay)
	if not tenth then
		return
	end
	self.since = 0
	self:row(f, open)
	self:rooms()
	self:runways()
	self:lists()
	self.radio:draw(t.log, false)
	Ui.set(self.name, { Text = if f then `{f.a.callsign}, {f.a.perf.type}` else "No aircraft selected" })
	local status = "Tap one on the map or a strip"
	if f then
		local road = {}
		if g.kind == "ground" and not f.reached then
			if open and #self.plan.ways > 0 then
				local net, seen = g.place.net, {}
				for _, w in (if self.plan.route then self.plan.route.ways else self.plan.ways) do
					local n = net.ways[w + 1].name
					if sim.isTaxiway(n) and not seen[n] then
						seen[n] = true
						table.insert(road, n)
					end
				end
			elseif f.mover and t:hasRoute(f) then
				road = t:names(f.mover.path, f.mover.s)
			end
		end
		local to = if f.plan.arriving then `gate {f.plan.gate}` else `runway {f.plan.runway}`
		status = if g.kind == "ground" then (if f.plan.arriving then `Gate {f.plan.gate}` else `Runway {f.plan.runway}`) else `{if f.stage == "holding" and f.told.size > 0 then "Cleared" else STAGE[f.stage]}, {to}`
		if #road > 0 then
			status ..= ` via {table.concat(road, ", ")}`
		end
	end
	Ui.set(self.status, { Text = status })
end

return FieldDesk
