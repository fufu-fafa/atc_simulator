--!nocheck
-- The airport map for Tower and Ground: taxiways, stands and everyone on the ground, in metres. From field.ts.
-- On Ground the route is put together here: every taxiway that can come next is a button beside its place.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local rt = require(ATC.Sim.rt)
local sim = require(ATC.Sim.index)
local chips = require(ATC.Sim.fastchips)
local Ui = require(script.Parent.Ui)
local Canvas = require(script.Parent.Canvas)
local AirportLayer = require(script.Parent.AirportLayer)
local Labels = require(script.Parent.Labels)

local C = Ui.C
local NM_M = 1852
local SPOTS = { { 12, -36 }, { 12, 8 }, { -86, -36 }, { -86, 8 }, { 18, -14 }, { -92, -14 }, { -37, -46 }, { -37, 16 }, { 26, -62 }, { 26, 34 }, { -100, -62 }, { -100, 34 } }
local ICON, CHIP_H = 21, chips.CHIP_H
-- Finding places for the buttons: how many seconds of a frame it may take, and after how many seconds in all the best places so far have to do.
local PLACE_S, LATE_S = 0.004, 0.35

local Field = {}
Field.__index = Field

--- events: select(id), moved(), pick(n), back(). What is put into `covers` lies over the map: no button goes behind it, where nobody could press it.
function Field.new(parent: GuiObject, events)
	local self = setmetatable({ parent = parent, on = events or {}, center = { x = -400, y = 1000 }, scale = 0.25, whole = true, follow = false, watch = false, ready = false, view = { -2000, 2000, -2000, 2000 }, planes = {}, chips = {}, spots = {}, covers = {}, labels = Labels.new(SPOTS, 78, 30, 0.3), placer = chips.Chips.new() }, Field)
	self.under = Canvas.new(parent, 3)
	self.over = Canvas.new(parent, 4, C.deep)
	return self
end

function Field:load(place, ground: boolean)
	if self.place ~= place or self.isGround ~= ground then
		if self.layer then
			self.layer.root:Destroy()
		end
		self.place, self.isGround = place, ground
		self.layer = AirportLayer.new(self.parent, place, C.field, 1)
		AirportLayer.names(self.layer, place, ground)
		self.flow, self.looked = nil, nil
	end
end
--- The usual direction of traffic as small arrows along the taxiways, for whoever is Ground. They turn round with the runways in use.
function Field:directions(tower)
	local now = os.clock()
	if self.looked and now - self.looked < 1 then
		return
	end
	self.looked = now
	local runways = tower:get_runways()
	local flow = table.concat(runways, " ")
	if flow ~= self.flow then
		self.flow = flow
		self.layer:arrows(self.place.net:arrows(runways, self.layer.main), Ui.mix(C.ink, C.field, 0.58), 3)
	end
end
--- Shows the part of the airport this shift uses.
function Field:reset(game)
	self:load(game.place, game.kind == "ground")
	local boxes = {}
	if game.kind == "radar" then
		for _, r in game.sim:get_allRunways() do
			table.insert(boxes, game.place.rules.views[r])
		end
		local d = game.data.departures
		if d then
			table.insert(boxes, game.place.rules.views[d.runway])
		end
	elseif game.data.view then
		boxes = { game.data.view }
	else
		for _, r in game.sim:get_runways() do
			table.insert(boxes, game.place.rules.views[r])
		end
	end
	local v = { math.huge, -math.huge, math.huge, -math.huge }
	for _, b in boxes do
		if b then
			v = { math.min(v[1], b[1]), math.max(v[2], b[2]), math.min(v[3], b[3]), math.max(v[4], b[4]) }
		end
	end
	if v[1] < v[2] then
		self.view = v
	end
	self.ready = false
	self.labels:clear()
	self:home()
end
function Field:home()
	self.whole, self.follow, self.watch = true, false, false
end
function Field:manual()
	self.whole, self.follow, self.watch = false, false, false
	if self.on.moved then
		self.on.moved()
	end
end
function Field:at(x: number, y: number): (number, number)
	return self.w / 2 + (x - self.center.x) * self.scale, self.h / 2 - (y - self.center.y) * self.scale
end
function Field:zoom(k: number, px: number?, py: number?)
	px, py = px or self.w / 2, py or self.h / 2
	local s = math.clamp(self.scale * k, 0.08, 4)
	local x, y = self.center.x + (px - self.w / 2) / self.scale, self.center.y - (py - self.h / 2) / self.scale
	self.scale = s
	self.center = { x = x - (px - self.w / 2) / s, y = y + (py - self.h / 2) / s }
end
function Field:manualZoom(k: number, px: number?, py: number?)
	self:manual()
	self:zoom(k, px, py)
end
function Field:ease(x: number, y: number, want: number, dt: number)
	local k = if self.ready then 1 - math.exp(-dt * 2.5) else 1
	self.ready = true
	self.scale *= (want / self.scale) ^ k
	self.center = { x = self.center.x + (x - self.center.x) * k, y = self.center.y + (y - self.center.y) * k }
end

-- Presses.
local function on(v, x: number, y: number, edge: number): boolean
	return v and v.w > 0 and x > v.x - edge and x < v.x + v.w + edge and y > v.y - edge and y < v.y + v.h + edge
end
function Field:press(x: number, y: number)
	self.start = { x = x, y = y, lx = x, ly = y, moved = false }
end
function Field:drag(x: number, y: number)
	local s = self.start
	if not s or not s.moved and math.sqrt((x - s.x) ^ 2 + (y - s.y) ^ 2) < 7 then
		return
	end
	s.moved = true
	self:manual()
	self.center = { x = self.center.x - (x - s.lx) / self.scale, y = self.center.y + (y - s.ly) / self.scale }
	s.lx, s.ly = x, y
end
function Field:release(x: number, y: number)
	local s = self.start
	self.start = nil
	if not s or s.moved then
		return
	end
	if on(self.backChip, x, y, 3) then
		self.on.back()
		return
	end
	for i, v in self.chips do
		if on(v, x, y, 5) then
			self.on.pick(i)
			return
		end
	end
	local best, gap = nil, 22
	for _, p in self.planes do
		local d = math.sqrt((p.x - x) ^ 2 + (p.y - y) ^ 2)
		if d < gap then
			gap, best = d, p.id
		end
	end
	best = best or self.labels:hit(x, y)
	if best then
		self.on.select(best)
	end
end
--- Where an aircraft is on the map, and where the middle of one of the next-taxiway buttons is on the ground.
function Field:where(id: string)
	for _, p in self.planes do
		if p.id == id then
			return p
		end
	end
	return nil
end
function Field:chipAt(i: number)
	local v = self.chips[i]
	return if v and v.w > 0 then { x = self.center.x + (v.x + v.w / 2 - self.w / 2) / self.scale, y = self.center.y - (v.y + v.h / 2 - self.h / 2) / self.scale } else nil
end

-- Drawing.
local function note(game, tower, f): string
	local s, told = f.stage, f.told
	if game.kind == "ground" and told:has("hold") then
		return "holding"
	elseif s == "stand" then
		return `gate {f.plan.gate}`
	elseif s == "push" then
		return if f.asks then "ready to taxi" else "pushing back"
	elseif s == "final" then
		return `{rt.toFixed(math.max(0, tower:out(f)), 1)} NM`
	elseif s == "holding" then
		return if told.size > 0 then "cleared" else f.point
	elseif s == "taxi out" then
		return `to {f.point}`
	elseif s == "taxi in" or s == "landing" or s == "crossing" then
		return `gate {f.plan.gate}`
	elseif s == "around" then
		return "going around"
	elseif s == "lined up" and told:has("takeOff") then
		return "cleared"
	end
	return s
end

--- The stop bar in front of a waiting aircraft: solid while it must hold, dashed once it is cleared.
function Field:bar(c, tower, f)
	local r = tower:ahead(f)
	if not r then
		return
	end
	local p = f.mover.path
	local i = math.clamp(math.floor(r.hold / 4 + 0.5), 1, #p.x - 2) + 1
	local x, y = self:at(p.x[i], p.y[i])
	local x1, y1 = self:at(p.x[i + 1], p.y[i + 1])
	local x0, y0 = self:at(p.x[i - 1], p.y[i - 1])
	local long = math.max(0.001, math.sqrt((x1 - x0) ^ 2 + (y1 - y0) ^ 2))
	local k = math.max(10, 20 * self.scale) / long
	local ax, ay, bx, by = x - (y1 - y0) * k, y + (x1 - x0) * k, x + (y1 - y0) * k, y - (x1 - x0) * k
	if f.told.size > 0 then
		c:dash(ax, ay, bx, by, C.ink, 3.5, 3, 5)
	else
		c:line(ax, ay, bx, by, C.red, 4)
	end
end

--- waits: is this flight waiting for the player? overlay: what Ground adds, the route being put together, what can come next, where it has to go, and who is about to meet.
function Field:draw(game, waits, dt: number, overlay, quiet: boolean?)
	local size = self.parent.AbsoluteSize
	self.w, self.h = size.X, size.Y
	if self.w < 10 or not game.sim or game.place ~= self.place then
		return
	end
	local radar = game.kind == "radar"
	local tower = if radar then game.taxi else game.sim
	local w, h = self.w, self.h
	local picked = if quiet or radar then nil else game:picked()
	local moment = if game.replay and not radar then game.replay.moments[game.replay.i] else nil

	local list = {}
	if radar then
		for _, f in game.sim.flights do
			local at = game.taxi:place(f)
			if sim.onGround(f.a) or sim.distance({ x = 0, y = 0 }, at.pos) < 4 then
				table.insert(list, { f = f, a = f.a, x = at.pos.x * NM_M, y = at.pos.y * NM_M, heading = at.heading, words = if at.gate then `gate {at.gate}` elseif sim.onGround(f.a) then "" else `{Ui.number(math.floor(f.a.altitude / 100 + 0.5) * 100)} ft` })
			end
		end
		for _, f in game.taxi:get_others() do
			table.insert(list, { f = f, a = f.a, x = f.a.pos.x * NM_M, y = f.a.pos.y * NM_M, heading = f.a.heading, words = note(game, tower, f), taxi = true })
		end
	else
		for _, f in tower.flights do
			if sim.onGround(f.a) or f.stage ~= "final" or tower:out(f) < 3 then
				table.insert(list, { f = f, a = f.a, x = f.a.pos.x * NM_M, y = f.a.pos.y * NM_M, heading = f.a.heading, words = note(game, tower, f), taxi = true })
			end
		end
	end

	if self.watch and moment then
		local x0, x1, y0, y1 = math.huge, -math.huge, math.huge, -math.huge
		for _, v in list do
			if v.a.callsign == moment.a or v.a.callsign == moment.b then
				x0, x1, y0, y1 = math.min(x0, v.x - 350), math.max(x1, v.x + 350), math.min(y0, v.y - 350), math.max(y1, v.y + 350)
			end
		end
		if x0 < x1 then
			self:ease((x0 + x1) / 2, (y0 + y1) / 2, math.clamp(math.min(w / (x1 - x0), (h - 60) / (y1 - y0)), 0.08, 1.2), dt)
		end
	elseif self.follow and picked then
		self:ease(picked.a.pos.x * NM_M, picked.a.pos.y * NM_M, 0.9, dt)
	elseif self.whole then
		local v = self.view
		self:ease((v[1] + v[2]) / 2, (v[3] + v[4]) / 2, math.min(w / (v[2] - v[1]), (h - 60) / (v[4] - v[3])), dt)
	end
	local m = self.scale
	local ox, oy = self:at(0, 0)
	self.layer:show(ox, oy, m)
	if self.isGround then
		self:directions(tower)
	end

	local c = self.over
	c:begin()
	for _, k in tower.parked do
		local x, y, heading, perf = AirportLayer.parked(self.place, k)
		local px, py = self:at(x, y)
		if px > -40 and py > -40 and px < w + 40 and py < h + 40 then
			c:plane(perf.type, px, py, heading, Canvas.sizeOf(perf, m, 12), Ui.mix(C.ink, C.field, 0.42), 0, 2)
		end
	end
	local planes, places = {}, {}
	for _, v in list do
		v.px, v.py = self:at(v.x, v.y)
		v.size = Canvas.sizeOf(v.a.perf, m, ICON)
		v.reach = Canvas.reachOf(v.a.perf, v.size)
		if v.px > -30 and v.py > -30 and v.px < w + 30 and v.py < h + 30 then
			places[v.a.callsign] = v
			table.insert(planes, { id = v.a.callsign, x = v.px, y = v.py, reach = v.reach })
		end
	end
	self.planes = planes

	-- Routes: thin for the others, pink for the selected one, and the one being put together.
	local function trace(p, s: number)
		local dots = {}
		for i = math.floor(s / 4) + 1, #p.x, math.max(2, math.floor(5 / math.max(0.05, m) / 4)) do
			local x, y = self:at(p.x[i], p.y[i])
			table.insert(dots, Vector2.new(x, y))
		end
		local x, y = self:at(p.x[#p.x], p.y[#p.x])
		table.insert(dots, Vector2.new(x, y))
		return dots
	end
	if overlay then
		for _, v in list do
			local f = v.f
			if f.mover and f ~= picked and overlay.hasRoute(f) and not f.reached then
				c:path(trace(f.mover.path, f.mover.s), Ui.mix(C.ink, C.field, 0.42), 1.5, 1)
			end
		end
	end
	if picked and picked.mover and not picked.reached and (not overlay or overlay.hasRoute(picked)) then
		c:path(trace(picked.mover.path, picked.mover.s), Ui.mix(C.mag, C.field, if overlay and overlay.plan then 0.4 else 0.7), 2.6, 1)
	end
	if overlay and overlay.plan then
		local dots = {}
		for _, p in overlay.plan.line do
			local x, y = self:at(p.x, p.y)
			table.insert(dots, Vector2.new(x, y))
		end
		c:path(dots, C.paper, 8, 1)
		c:path(dots, if overlay.plan.done then C.mag else Ui.mix(C.mag, C.field, 0.75), if overlay.plan.done then 4 else 3, 2)
	end
	for _, v in list do
		if v.taxi and v.f.stage == "holding" and v.f.mover then
			self:bar(c, tower, v.f)
		end
	end
	for _, v in list do
		if places[v.a.callsign] == v then
			local mine = v.f == picked
			if not sim.onGround(v.a) then
				local d = math.clamp(v.a.altitude / 60, 3, 22)
				c:plane(v.a.perf.type, v.px + d, v.py + d, v.heading, v.size, Color3.new(0, 0, 0), 0.6, 3)
			end
			c:plane(v.a.perf.type, v.px, v.py, sim.norm360(v.heading), v.size, if mine then C.mag elseif quiet then Ui.mix(C.ink, C.field, 0.85) else C.ink, 0, 4, C.deep)
			if not quiet and not radar and waits(v.f) then
				c:ring(v.px, v.py, math.max(15, v.reach + 6), C.amber, 2.5)
			end
		end
	end
	-- Two aircraft about to meet: a dashed ring soon, a square once they stand nose to nose.
	for _, v in (if overlay then overlay.meetings else {}) do
		local p, q, red = places[v.a], places[v.b], v.level == "red"
		local color = if red then C.red else C.amber
		for _, o in { p or false, q or false } do
			if o then
				if red then
					c:ring(o.px, o.py, 17, color, 3, true)
				else
					c:dashedRing(o.px, o.py, 18, color, 2.5)
				end
			end
		end
		if p and q then
			c:dash(p.px, p.py, q.px, q.py, color, 1.5, 5, 4)
			c:text(if red then `tug in {v.seconds} s` else `meet in {v.seconds} s`, (p.px + q.px) / 2, math.min(p.py, q.py) - 26, color, 14, "center", true, 7)
		end
	end
	if moment then
		local p, q = places[moment.a], moment.b and places[moment.b]
		for _, o in { p or false, q or false } do
			if o then
				c:ring(o.px, o.py, 26, C.mag, 2.5)
			end
		end
		if p and q then
			c:dash(p.px, p.py, q.px, q.py, C.mag, 2, 3, 5)
			local d = sim.distance(p.a.pos, q.a.pos)
			c:text(if d < 1 then `{math.floor(d * NM_M / 10 + 0.5) * 10} m apart` else `{rt.toFixed(d, 1)} NM apart`, (p.px + q.px) / 2, math.max(p.py, q.py) + 44, C.mag, 14, "center", true, 7)
		end
	end

	-- Whoever waits for a take-off stands right beside the name of the runway, which has to stay in view.
	local ends = {}
	for _, r in self.layer.ends do
		local x, y = self:at(r.x, r.y)
		table.insert(ends, { x = x + r.dx - 19, y = y + r.dy - 9, w = 38, h = 18 })
	end
	self.labels:place(planes, w, h, ends)
	for _, v in list do
		local l = self.labels.at[v.a.callsign]
		if l and places[v.a.callsign] == v then
			local ex, ey = math.clamp(v.px, l.x - 3, l.x + l.w), math.clamp(v.py, l.y, l.y + l.h)
			local d, from = math.sqrt((ex - v.px) ^ 2 + (ey - v.py) ^ 2), math.max(11, v.reach)
			if d > from + 5 then
				c:line(v.px + (ex - v.px) * from / d, v.py + (ey - v.py) * from / d, ex, ey, C.ink, 1, 0.55, 2)
			end
			local mine, busy = v.f == picked, not quiet and not radar and waits(v.f)
			local color = if mine then C.mag elseif busy then C.ink else C.soft
			c:text(v.a.callsign, l.x, l.y + 12, if mine or busy then color else C.name, 12.5, "left", mine or busy, 6, true)
			c:text(v.words, l.x, l.y + 25, color, 12, "left", false, 6)
		end
	end
	-- Holding points can be so close together that their names have to go to different sides.
	local names, marks = {}, {}
	for _, t in (if overlay then overlay.targets else {}) do
		local x, y = self:at(t.at.x, t.at.y)
		table.insert(marks, { x, y })
		local wide = #t.name * 9
		local at = nil
		for _, s in { { 0, -17 }, { 0, 28 }, { wide / 2 + 16, 5 }, { -wide / 2 - 16, 5 } } do
			local b = { x = x + s[1] - wide / 2, y = y + s[2] - 11, w = wide, h = 13 }
			local clear = true
			for _, o in names do
				if chips.touch(b, o, 0) then
					clear = false
				end
			end
			if clear then
				at = b
				break
			end
		end
		at = at or { x = x - wide / 2, y = y - 28, w = wide, h = 13 }
		table.insert(names, at)
		c:ring(x, y, 11, C.mag, 2.5, false, 5)
		c:text(t.name, at.x + wide / 2, at.y + 11, C.mag, 15, "center", true, 7)
	end
	self:choices(c, overlay, marks, picked and places[picked.a.callsign])

	-- How long a hundred metres are here.
	local bar = 1000
	for _, d in { 100, 200, 500, 1000 } do
		if d * m > 55 then
			bar = d
			break
		end
	end
	local L, y = bar * m, h - 16
	c:line(14, y, 14 + L, y, C.ink, 1.5)
	c:line(14, y - 5, 14, y, C.ink, 1.5)
	c:line(14 + L, y - 5, 14 + L, y, C.ink, 1.5)
	c:text(if bar == 1000 then "1 km" else `{bar} m`, 14, y - 9, C.ink, 13)
	c:text(string.split(self.place.ground.credit, ",")[1], w - 10, 18, C.soft, 11, "right")
	c:finish()
end

--- Finds a place for each button, a little in every frame: where many taxiways lead off, a phone needs several frames for it. `route` stands for
--- the choices there are: with others, what was still being worked out is dropped.
function Field:arrange(route: string, anchors, taken, soft, covers)
	if route ~= self.route then
		self.route, self.spots, self.job, self.placed = route, {}, nil, nil
	end
	if #anchors == 0 then
		return
	end
	local w, h = self.w, self.h
	local parts = { string.format("%.0f %.0f", w, h) }
	for _, a in anchors do
		table.insert(parts, `{a.id} {a.x} {a.y}`)
	end
	for _, b in covers do
		table.insert(parts, string.format("%.0f %.0f %.0f %.0f", b.x, b.y, b.w, b.h))
	end
	local sign = table.concat(parts, "|")
	if sign ~= self.placed and not self.job then
		local since = os.clock()
		self.placed = sign
		self.job = coroutine.create(function()
			local boxes, spots = self.placer:place(anchors, taken, soft, w, h, rt.breathe, function()
				return os.clock() - since > LATE_S
			end), {}
			for i, a in anchors do
				spots[a.id] = { x = boxes[i].x - a.x, y = boxes[i].y - a.y }
			end
			self.spots = spots
		end)
	end
	local job = self.job
	self.job = nil
	if job and not rt.work(job, PLACE_S) then
		self.job = job
	end
end
--- The next taxiways as buttons, each a little way along the taxiway it stands for, and the way back.
function Field:choices(c, overlay, targets, plane)
	self.chips, self.backChip = {}, nil
	if not overlay then
		return
	end
	local w, h = self.w, self.h
	local function wide(s: string): number
		return #s * 8.6 + 18
	end
	local covers, corner = {}, self.parent.AbsolutePosition
	for _, g in self.covers do
		if g.Visible then
			local at, size = g.AbsolutePosition - corner, g.AbsoluteSize
			table.insert(covers, { x = at.X, y = at.Y, w = size.X, h = size.Y })
		end
	end
	local taken = table.clone(covers)
	if plane then
		table.insert(taken, { x = plane.px - 15, y = plane.py - 15, w = 30, h = 30 })
	end
	local back = overlay.back
	if back then
		-- It keeps its place on the waypoint, or as near to it as there is room, and the others make way for it.
		local x, y = self:at(back.at.x, back.at.y)
		local bw = 66
		if back.clear then
			table.insert(taken, back.clear)
		end
		if x > -bw and y > -CHIP_H and x < w + bw and y < h + CHIP_H then
			local first, found = nil, nil
			for _, d in { { 0, 0 }, { 0, 34 }, { 0, -34 }, { -70, 0 }, { 70, 0 }, { -60, 34 }, { 60, 34 }, { -60, -34 }, { 60, -34 }, { 0, 64 }, { 0, -64 }, { -110, 0 }, { 110, 0 }, { 0, 96 }, { 0, -96 }, { 0, 130 }, { 0, -130 } } do
				local b = { x = math.clamp(x + d[1] - bw / 2, 4, w - bw - 4), y = math.clamp(y + d[2] - CHIP_H / 2, 4, h - CHIP_H - 4), w = bw, h = CHIP_H }
				first = first or b
				local clear = true
				for _, o in taken do
					if chips.touch(b, o) then
						clear = false
					end
				end
				if clear then
					found = b
					break
				end
			end
			self.backChip = found or first
			table.insert(taken, self.backChip)
		end
	end
	local seen, anchors, route = {}, {}, {}
	for i, p in overlay.picks do
		self.chips[i] = { x = -99, y = -99, w = 0, h = 0 }
		route[i] = `{p.label} {p.at.x} {p.at.y}`
		local x, y = self:at(p.at.x, p.at.y)
		if x > -20 and y > -20 and x < w + 20 and y < h + 20 then
			table.insert(seen, { i = i, x = x, y = y, label = if p.against then p.label .. Ui.AGAINST else p.label, against = p.against })
			table.insert(anchors, { id = route[i], x = math.floor(x), y = math.floor(y), heading = p.heading, w = wide(p.label) + (if p.against then 20 else 0) })
		end
	end
	local soft = {}
	for _, t in targets do
		table.insert(soft, { x = t[1] - 13, y = t[2] - 30, w = 26, h = 43 })
	end
	self:arrange(table.concat(route, "|"), anchors, taken, soft, covers)
	for k, s in seen do
		-- While the map moves, a button keeps its place beside its waypoint, until a better one has been found.
		local a = anchors[k]
		local spot = self.spots[a.id]
		local color = if s.against then C.amber else C.mag
		c:dot(s.x, s.y, 3, color, 0, 7)
		if spot then
			local b = { x = math.clamp(a.x + spot.x, 4, math.max(4, w - a.w - 4)), y = math.clamp(a.y + spot.y, 4, math.max(4, h - CHIP_H - 4)), w = a.w, h = CHIP_H }
			self.chips[s.i] = b
			c:line(s.x, s.y, b.x + b.w / 2, b.y + b.h / 2, color, 1.6, 0, 7)
			c:box(b.x - 2, b.y - 2, b.w + 4, b.h + 4, color, 0, 8)
			c:box(b.x, b.y, b.w, b.h, if s.against then Ui.WARM else C.paper, 0, 9)
			c:text(s.label, b.x + b.w / 2, b.y + 18, if s.against then C.amber else C.ink, 14, "center", true, 10)
		end
	end
	local b = self.backChip
	if b then
		c:box(b.x - 1.5, b.y - 1.5, b.w + 3, b.h + 3, C.soft, 0, 8)
		c:box(b.x, b.y, b.w, b.h, C.paper, 0, 9)
		c:text("← Back", b.x + b.w / 2, b.y + 18, C.ink, 14, "center", false, 10)
	end
end

return Field
