--!nocheck
-- The radar position: the map on the left, with the finals and the side view under it, and on the right the selected flight with its
-- gauges and buttons, the list of flights, the radio, and the line for typed commands.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local sim = require(ReplicatedStorage:WaitForChild("ATC").Sim.index)
local Ui = require(script.Parent.Ui)
local Scope = require(script.Parent.Scope)
local Finals = require(script.Parent.Finals)
local Gauges = require(script.Parent.Gauges)
local Radio = require(script.Parent.RadioLog)

local C = Ui.C
local RadarDesk = {}
RadarDesk.__index = RadarDesk

local SIDE, PROFILE = 416, if Ui.compact then 0 else 96 -- on a phone there is no room for the side view
local READY = { ["Ready for Tower"] = true, ["Ready for Control"] = true, ["Runway in sight"] = true }

--- root: what it is drawn in, below the header. pointer: turns presses on it into places.
function RadarDesk.new(root: Frame, game, pointer, moved: () -> ())
	local W, H = root.Size.X.Offset, root.Size.Y.Offset
	local self = setmetatable({ root = root, game = game, W = W, H = H, rows = {}, since = 0 }, RadarDesk)
	local mapW = W - SIDE
	self.map = Ui.frame(root, 0, 0, mapW, H - PROFILE - 100, { BackgroundColor3 = C.deep, ClipsDescendants = true, Active = true })
	self.finalsBox = Ui.frame(root, 0, H - PROFILE - 100, mapW, 100, { ClipsDescendants = true })
	self.profileBox = Ui.frame(root, 0, H - PROFILE, mapW, PROFILE, { ClipsDescendants = true })
	for _, b in { self.finalsBox, self.profileBox } do
		Ui.make("Frame", { Size = UDim2.new(1, 0, 0, 1), BackgroundColor3 = C.line, ZIndex = 5 }, b)
	end
	self.finals, self.profile = Finals.new(self.finalsBox), Finals.Profile.new(self.profileBox)
	self.scope = Scope.new(self.map, {
		select = function(id)
			game:select(id)
		end,
		moved = moved,
		heading = function(id, deg)
			game:steerTo(id, deg)
		end,
		direct = function(fix)
			game:direct(fix)
		end,
		hold = function(fix)
			game:hold(fix)
		end,
		approach = function(runway)
			game:approach(runway)
		end,
		tower = function(id)
			game:handOff(id)
		end,
	})
	pointer:watch(self.map, self.scope)

	-- The selected flight.
	local side = Ui.frame(root, mapW, 0, SIDE, H, { BackgroundColor3 = C.paper })
	Ui.make("Frame", { Size = UDim2.new(0, 1, 1, 0), BackgroundColor3 = C.line, ZIndex = 5 }, side)
	self.side = side
	self.name = Ui.label(side, 16, 8, 250, 26, { TextSize = 22, FontFace = Ui.bold })
	self.status = Ui.label(side, 16, 33, 260, 18, { TextSize = 14, TextColor3 = C.soft })
	self.roundButton = Ui.button(side, "", { Position = UDim2.fromOffset(SIDE - 142, 12), Size = UDim2.fromOffset(126, 34), TextSize = 15 }, function()
		game:round()
	end)
	self.roundButton:style("due")

	-- The three gauges, in the order of an airliner's main display: speed, heading, altitude.
	local top, tapeW, dial = 58, 78, 204
	self.gauges, self.now, self.set, self.less, self.more = {}, {}, {}, {}, {}
	local mid = SIDE / 2
	local places = { speed = 16, heading = mid - dial / 2, altitude = SIDE - 16 - tapeW }
	for key, x in places do
		local w = if key == "heading" then dial else tapeW
		Ui.label(side, x, top, w, 14, { Text = game.ROWS[key].label, TextSize = 13, TextColor3 = C.soft, TextXAlignment = Enum.TextXAlignment.Center })
		self.now[key] = Ui.label(side, x - 6, top + 14, w + 12, 24, { TextSize = if key == "heading" then 26 else 20, FontFace = Ui.bold, TextXAlignment = Enum.TextXAlignment.Center })
		self.set[key] = Ui.label(side, x - 10, top + 38, w + 20, 18, { TextSize = 14, TextXAlignment = Enum.TextXAlignment.Center })
	end
	self.gauges.speed = Gauges.tape(side, places.speed, top + 94, tapeW, 146, 110, 310, 10, 20, 120, "KNOTS", tostring)
	self.gauges.altitude = Gauges.tape(side, places.altitude, top + 94, tapeW, 146, 0, 16000, 1000, 2000, 0, "×1000 FT", function(v)
		return tostring(v // 1000)
	end)
	self.gauges.heading = Gauges.dial(side, places.heading, top + 60, dial)
	local function step(key: string, dir: number, x: number, y: number, w: number)
		local b = Ui.button(side, if dir > 0 then "+" else "−", { Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, 32), TextSize = 22 })
		-- Holding it down goes on.
		b.gui.MouseButton1Down:Connect(function()
			if not b.enabled then
				return
			end
			game:bump(key, dir)
			local mine = {}
			b.down = mine
			task.delay(0.42, function()
				while b.down == mine and b.enabled do
					game:bump(key, dir)
					task.wait(0.1)
				end
			end)
		end)
		local function up()
			b.down = nil
		end
		b.gui.MouseButton1Up:Connect(up)
		b.gui.MouseLeave:Connect(up)
		return b
	end
	for _, key in { "speed", "altitude" } do
		self.more[key] = step(key, 1, places[key], top + 58, tapeW)
		self.less[key] = step(key, -1, places[key], top + 244, tapeW)
	end
	self.less.heading = step("heading", -1, places.heading - 1, top + 244, 42)
	self.more.heading = step("heading", 1, places.heading + dial - 41, top + 244, 42)
	for key, g in self.gauges do
		pointer:watch(g.root, {
			press = function(_, x, y)
				local v = g:at(x, y)
				if v then
					game:choose(key, math.floor(v / game.ROWS[key].step + 0.5) * game.ROWS[key].step)
				end
			end,
			drag = function(_, x, y)
				local v = g:at(x, y)
				if v then
					game:choose(key, math.floor(v / game.ROWS[key].step + 0.5) * game.ROWS[key].step)
				end
			end,
		})
	end

	-- What can be said.
	local y = top + 286
	self.acts = {}
	local function act(key: string, text: string, x: number, row: number, w: number, press: () -> ())
		self.acts[key] = Ui.button(side, text, { Position = UDim2.fromOffset(x, y + row * 42), Size = UDim2.fromOffset(w, 36), TextSize = 15 }, press)
		return self.acts[key]
	end
	self.clearY = y
	self.clears = {}
	act("hold", "Hold here", SIDE - 116, 0, 100, function()
		game:hold(false)
	end)
	act("exit", "", 16, 0, SIDE - 138, function()
		local f = game:picked()
		if f and f.exit then
			game:direct(f.exit)
		end
	end)
	act("tower", "To Tower", 16, 1, 122, function()
		game:handOff()
	end)
	act("around", "Go around", 144, 1, 122, function()
		game:goAround()
	end)
	act("send", "Send", 272, 1, SIDE - 288, function()
		game:send()
	end)

	-- Flights.
	y += 92
	self.heads = {}
	for i, x in { 8, 106, 168, 220, 282 } do
		self.heads[i] = Ui.label(side, 16 + x, y, 100, 14, { Text = ({ "Flight", "Type", "Rwy", "Land by", "Status" })[i], TextSize = 12, TextColor3 = C.soft })
	end
	self.none = Ui.label(side, 24, y + 20, SIDE - 40, 20, { Text = "No aircraft on the radar. The next one will check in soon.", TextSize = 13, TextColor3 = C.soft })
	local log = 118
	self.strips = Ui.scroll(side, 8, y + 16, SIDE - 14, math.max(0, H - y - 16 - log - 66), 1)
	if Ui.compact then
		-- Nor for the list of flights: all of them are on the map, and there the radio goes as well.
		self.strips.Visible, self.none.Visible = false, false
		for _, h in self.heads do
			h.Visible = false
		end
		self.radio = Radio.over(self.map, mapW - 330)
	else
		self.radio = Radio.new(side, 0, H - log - 64, SIDE, log)
	end
	return self
end

function RadarDesk:load()
	local g = self.game
	self.scope:load(g.place)
	self.scope:reset()
	for _, r in self.rows do
		r.b.gui:Destroy()
	end
	self.rows = {}
	self.radio:clear()
	for _, b in self.clears do
		b.gui:Destroy()
	end
	self.clears = {}
	if g.kind ~= "radar" then
		return
	end
	for _, r in g.sim:get_allRunways() do
		self.clears[r] = Ui.button(self.side, "", { Position = UDim2.fromOffset(16, self.clearY), Size = UDim2.fromOffset(100, 36), TextSize = 15 }, function()
			g:approach(r, true)
		end)
	end
	local out = g.data.departures ~= nil
	self.heads[3].Text, self.heads[4].Text = if out then "To" else "Rwy", if out then "Due" else "Land by"
	self.finalsNow = nil
end

--- The selected flight, its gauges, and which buttons can be pressed.
function RadarDesk:panel()
	local g = self.game
	local s, f, d = g.sim, g:picked(), g.draft
	local off = g:locked(f)
	Ui.set(self.name, { Text = if f then `{f.a.callsign}, {f.a.perf.type}` else "No aircraft selected" })
	Ui.set(self.status, { Text = if f then (if f.storm then `Storm in {f.storm.seconds} s` else g:state(f)) else "Tap one on the map" })
	self.roundButton:show(f ~= nil and f.storm ~= nil and not off)
	if f and f.storm then
		self.roundButton:text(`Turn to {g:asks(f)}`)
	end
	for key, r in g.ROWS do
		local drafted = d[key]
		local steer = if key == "heading" then (if d.direct then g:fix(d.direct) elseif d.hold ~= nil then "HOLD" else "") else ""
		local auto = if f and drafted == nil then (if steer ~= "" then steer else r.auto(f)) else ""
		local v = if f then drafted or r.cleared(g, f) else 0
		local fresh = drafted ~= nil or steer ~= ""
		Ui.set(self.now[key], { Text = if f then r.now(g, f) else "–" })
		Ui.set(self.set[key], { Text = `→ {if not f then "–" elseif auto ~= "" then auto else r.show(v)}`, TextColor3 = if fresh then C.mag else C.soft, FontFace = if fresh then Ui.bold else Ui.plain })
		self.gauges[key]:draw(if f then r.real(g, f) else 0, if not f or auto ~= "" or off then nil else v, drafted ~= nil, if key == "heading" and f then f.a.perf.type else nil)
		self.less[key]:enable(not off)
		self.more[key]:enable(not off)
	end
	local exit, use, x = f and f.exit, s:get_runways(), 16
	self.acts.exit:show(exit ~= nil)
	if exit then
		local name = g:fix(exit)
		self.acts.exit:text(if name == exit then `Direct {exit}` else `Direct {exit}, {name}`)
		self.acts.exit:enable(not off)
		self.acts.exit:style(if d.direct == exit then "on" else "plain")
	end
	local shown = {}
	for _, r in s:get_allRunways() do
		if self.clears[r] then
			local on = f ~= nil and f.a.cleared.approach == r
			if not exit and (table.find(use, r) or on) then
				table.insert(shown, r)
			else
				self.clears[r]:show(false)
			end
		end
	end
	local room = SIDE - 16 - 122
	for _, r in shown do -- before and after a runway change, only the runways in use
		local b = self.clears[r]
		local on, drafted = f ~= nil and f.a.cleared.approach == r, d.approach == r
		local w = (room - 6 * (#shown - 1)) / #shown
		Ui.set(b.gui, { Position = UDim2.fromOffset(x, self.clearY), Size = UDim2.fromOffset(w, 36) })
		x += w + 6
		b:show(true)
		-- A clearance can be given again until the aircraft is on that final: it may have been turned away since.
		b:enable(not (off or on and f.a.phase ~= "vectors"))
		b:text(if on and not drafted then `{r} cleared` else `Clear {r}`)
		b:style(if drafted and b.enabled then "on" else "plain")
	end
	local final = f ~= nil and (f.a.phase == "localizer" or f.a.phase == "glide") and not s.over and not g.replay
	local leave = exit ~= nil and not off and not s:notReady(f)
	local a = self.acts
	a.hold:enable(not off)
	a.hold:style(if d.hold ~= nil then "on" else "plain")
	a.tower:text(if exit then "To Control" else "To Tower")
	a.tower:enable(if exit then leave else final and not f.tower)
	a.tower:style(if leave or final and f.asked and not f.tower then "due" else "plain")
	local around = final and not (g.team and f.tower) -- with a crew, only Tower can send it around once it has it
	a.around:enable(around)
	a.around:style(if around then "danger" else "plain")
	local ready = not off and #g:drafted() > 0
	a.send:enable(ready)
	a.send:style(if ready then "main" else "plain")
end

--- The list of flights. Rows stay in the order in which they called, so nothing moves under the pointer.
function RadarDesk:list()
	local g = self.game
	local s, left = g.sim, {}
	for id in self.rows do
		left[id] = true
	end
	for n, f in s.flights do
		local id = f.a.callsign
		left[id] = nil
		local r = self.rows[id]
		if not r then
			local b = Ui.button(self.strips, "", { Size = UDim2.new(1, -10, 0, 27), LayoutOrder = #s.log }, function()
				g:select(id)
			end)
			b.edge.Transparency = 1
			r = { b = b, cells = {} }
			for i, x in { 8, 106, 168, 220, 282 } do
				r.cells[i] = Ui.label(b.gui, x, 0, if i == 5 then 112 else 96, 27, { TextSize = 13.5, FontFace = if i == 1 then Ui.monoBold elseif i < 5 then Ui.mono else Ui.plain, TextTruncate = if i == 5 then Enum.TextTruncate.AtEnd else Enum.TextTruncate.None })
				if i < 5 then
					r.cells[i].TextSize = 13
				end
			end
			self.rows[id] = r
		end
		local level = nil
		for _, a in s.alerts do
			if a.a == id or a.b == id then
				level = if a.level == "red" or level == "red" then "red" else "amber"
			end
		end
		local late, state = s:latePoints(f), g:state(f)
		local cells = { `{if level == "red" then "■ " elseif level then "! " else ""}{id}`, `{f.a.perf.type}{if f.a.perf.wake == "M" then "" else " " .. f.a.perf.wake}`, f.exit or f.a.cleared.approach or f.runway .. "?", if late > 0 then `−{late} pts` else Ui.clock(f.due), state }
		local mine = id == g.selected
		local due = f.storm or f.strayed or READY[state]
		local color = if mine then C.paper else C.ink
		for i, t in cells do
			Ui.set(r.cells[i], { Text = t, TextColor3 = if i == 4 and late > 0 and not mine then C.amber else color })
		end
		Ui.set(r.b.gui, { BackgroundColor3 = if mine then C.ink elseif r.b.hover then C.line else C.paper, BackgroundTransparency = 0 })
		Ui.set(r.b.edge, { Transparency = if level or due then 0 else 1, Color = if level == "red" then C.red else C.amber, Thickness = if level == "red" then 2 else 1 })
	end
	for id in left do
		self.rows[id].b.gui:Destroy()
		self.rows[id] = nil
	end
	local any = #s.flights > 0
	self.none.Visible = not any
	for _, h in self.heads do
		h.Visible = any
	end
end

--- dt: seconds since the last time. The map is drawn every frame while it moves, the rest ten times a second.
function RadarDesk:draw(dt: number, mark)
	local g = self.game
	local s = g.sim
	self.scope:draw(g, dt, mark)
	self.since += dt
	if self.since < 0.1 then
		return
	end
	local h = Finals.height(s)
	if h ~= self.finalsNow then -- a runway change adds and removes lines
		self.finalsNow = h
		self.finalsBox.Position, self.finalsBox.Size = UDim2.fromOffset(0, self.H - PROFILE - h), UDim2.fromOffset(self.W - SIDE, h)
		self.map.Size = UDim2.fromOffset(self.W - SIDE, self.H - PROFILE - h)
	end
	self.finals:draw(g)
	if PROFILE > 0 then
		self.profile:draw(g, self.since)
	end
	self:panel()
	if not Ui.compact then
		self:list()
	end
	self.radio:draw(s.log, true)
	self.since = 0
end

return RadarDesk
