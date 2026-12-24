--!nocheck
-- The radar map. x is east, y is north, in NM; scale is pixels for each NM. From scope.ts: the same picture and the same things to do on it.
-- Drag a line from an aircraft to give a heading, tap a fix to fly to it, press and hold one to wait there, tap a final to clear the approach.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local rt = require(ATC.Sim.rt)
local sim = require(ATC.Sim.index)
local Ui = require(script.Parent.Ui)
local Canvas = require(script.Parent.Canvas)
local MapLayer = require(script.Parent.MapLayer)
local AirportLayer = require(script.Parent.AirportLayer)
local Labels = require(script.Parent.Labels)

local C = Ui.C
local NM_M, RAD = 1852, math.pi / 180
local LABEL_W, LABEL_H = 96, 48
local SPOTS = { { 16, -54 }, { 16, 12 }, { -108, -54 }, { -108, 12 }, { 24, -22 }, { -116, -22 }, { -46, -66 }, { -46, 18 }, { 40, -84 }, { 40, 40 }, { -132, -84 }, { -132, 40 } }
--- Zoomed in further than this, aircraft move smoothly and are drawn larger.
local CLOSE = 55
local GROUND_FROM, GROUND_NAMES, EXIT_NM = 110, 260, 36
local HOME = { x = 0, y = 0 }

local Scope = {}
Scope.__index = Scope

function Scope.new(parent: GuiObject, events)
	local self = setmetatable({ parent = parent, on = events or {}, center = { x = 0, y = 0 }, scale = 7, whole = true, follow = false, watch = false, ready = false, planes = {}, runways = {}, exits = {}, labels = Labels.new(SPOTS, LABEL_W, LABEL_H) }, Scope)
	self.far = MapLayer.new(parent, 260, 1)
	self.under = Canvas.new(parent, 3)
	self.over = Canvas.new(parent, 4, C.deep)
	return self
end

--- The airport to show.
function Scope:load(place)
	if self.place == place then
		return
	end
	self.place = place
	self.far:clear()
	if self.ground then
		self.ground.root:Destroy()
	end
	for _, line in place.coast do
		self.far:path(line, C.coast, 1.6, { z = 2 })
	end
	self.rings, self.hills = {}, {}
	for r = 5, 60, 5 do
		table.insert(self.rings, { r = r, g = self.far:circle(0, 0, r, Ui.mix(C.ink, C.deep, 0.16), 1, 1) })
	end
	for _, t in place.airport.terrain do
		table.insert(self.hills, self.far:circle(t.x, t.y, t.radiusNm, Ui.mix(C.ink, C.deep, 0.4), 1, 1))
	end
	self.ground = AirportLayer.new(self.parent, place, C.deep, 2, { least = 2.4 })
	for _, g in self.ground.root:GetChildren() do
		if g:IsA("Frame") or g:IsA("Path2D") and g.ZIndex < 4 then
			g:SetAttribute("Detail", true)
		end
	end
	self.detail = nil
	self:reset()
end
function Scope:reset()
	self.ready = false
	self.labels:clear()
	self.drawn = nil
	self:home()
end
--- The whole airspace: every entry point and the runways.
function Scope:home()
	self.whole, self.follow, self.watch = true, false, false
end
function Scope:manual()
	self.whole, self.follow, self.watch = false, false, false
	if self.on.moved then
		self.on.moved()
	end
end

function Scope:at(p): (number, number)
	return self.w / 2 + (p.x - self.center.x) * self.scale, self.h / 2 - (p.y - self.center.y) * self.scale
end
function Scope:zoom(k: number, px: number?, py: number?)
	px, py = px or self.w / 2, py or self.h / 2
	local s = math.clamp(self.scale * k, 2, 900)
	local x, y = self.center.x + (px - self.w / 2) / self.scale, self.center.y - (py - self.h / 2) / self.scale
	self.scale = s
	self.center = { x = x - (px - self.w / 2) / s, y = y + (py - self.h / 2) / s }
end
function Scope:manualZoom(k: number, px: number?, py: number?)
	self:manual()
	self:zoom(k, px, py)
end
function Scope:ease(center, want: number, dt: number)
	local k = if self.ready then 1 - math.exp(-dt * 2.2) else 1
	self.ready = true
	self.scale *= (want / self.scale) ^ k
	self.center = { x = self.center.x + (center.x - self.center.x) * k, y = self.center.y + (center.y - self.center.y) * k }
end
--- Keeps one aircraft and its runway in view, closing in as it gets nearer.
function Scope:track(f, pos, along: number, dt: number)
	local a, w, h = f.a, self.w, self.h
	local near = sim.fromFrame(self.place.airport.ends[a.cleared.approach or f.runway], if along < 0.15 then -2.1 else -1.2, 0)
	local x0, x1, y0, y1 = math.min(pos.x, near.x), math.max(pos.x, near.x), math.min(pos.y, near.y), math.max(pos.y, near.y)
	local pad = math.min(90, w * 0.17)
	local want = math.clamp(math.min((w - 2 * pad) / math.max(1.2, x1 - x0), (h - 56 - 2 * math.min(46, h * 0.14)) / math.max(1, y1 - y0)), 3, 300)
	self:ease({ x = (x0 + x1) / 2, y = (y0 + y1) / 2 - 22 / want }, want, dt)
end
function Scope:frame(points, dt: number)
	local x0, x1, y0, y1 = math.huge, -math.huge, math.huge, -math.huge
	for _, p in points do
		x0, x1, y0, y1 = math.min(x0, p.x - 8), math.max(x1, p.x + 8), math.min(y0, p.y - 8), math.max(y1, p.y + 8)
	end
	self:ease({ x = (x0 + x1) / 2, y = (y0 + y1) / 2 }, math.clamp(math.min(self.w / (x1 - x0), (self.h - 60) / (y1 - y0)), 3, 40), dt)
end

-- What is under a finger or the mouse.
function Scope:hit(x: number, y: number)
	local best, gap = nil, 20
	for _, p in self.planes do
		local d = math.sqrt((p.x - x) ^ 2 + (p.y - y) ^ 2)
		if d < gap then
			gap, best = d, p.id
		end
	end
	if best then
		return { plane = best }
	end
	local label = self.labels:hit(x, y)
	if label then
		return { plane = label, label = true }
	end
	for _, e in self.exits do
		local ex, ey = self:at(e.at)
		if math.sqrt((ex - x) ^ 2 + (ey - y) ^ 2) < 22 then
			return { fix = e.id }
		end
	end
	for id, b in self.place.airport.beacons do
		local bx, by = self:at(b)
		if math.sqrt((bx - x) ^ 2 + (by - y) ^ 2) < 18 or x > bx and x < bx + 40 and math.abs(y - by) < 12 then
			return { fix = id }
		end
	end
	local p = { x = self.center.x + (x - self.w / 2) / self.scale, y = self.center.y - (y - self.h / 2) / self.scale }
	local near, side = nil, 12 / self.scale
	for _, r in self.runways do
		local f = sim.approachFrame(self.place.airport.ends[r], p)
		if f.along > -2.2 and f.along < 22 and math.abs(f.lateral) < side then
			side, near = math.abs(f.lateral), r
		end
	end
	return if near then { runway = near } else nil
end
function Scope:angle(id: string, x: number, y: number): number?
	for _, p in self.planes do
		if p.id == id then
			return sim.norm360(math.atan2(x - p.x, p.y - y) / RAD)
		end
	end
	return nil
end
function Scope:press(x: number, y: number)
	local s = { x = x, y = y, lx = x, ly = y, hit = self:hit(x, y), moved = false, done = false }
	self.start = s
	if s.hit and s.hit.fix then
		task.delay(0.55, function()
			if self.start == s and not s.moved then
				s.done = true
				self.on.hold(s.hit.fix)
			end
		end)
	end
end
function Scope:drag(x: number, y: number)
	local s = self.start
	if not s then
		return
	end
	if not s.moved then
		if math.sqrt((x - s.x) ^ 2 + (y - s.y) ^ 2) < 7 then
			return
		end
		s.moved = true
	end
	local h = s.hit
	if h and h.plane then
		local deg = not h.label and self:angle(h.plane, x, y)
		if deg then
			self.line = { id = h.plane, x = x, y = y }
			self.on.heading(h.plane, deg)
		end
		return
	end
	self:manual()
	self.center = { x = self.center.x - (x - s.lx) / self.scale, y = self.center.y + (y - s.ly) / self.scale }
	s.lx, s.ly = x, y
end
function Scope:release(x: number, y: number)
	local s = self.start
	self.start, self.line = nil, nil
	if not s or s.done then
		return
	end
	local h = s.hit
	if not h then
		return
	end
	if h.plane then
		if not s.moved then
			self.on.select(h.plane)
		elseif h.label then
			if math.abs(x - s.x) > 40 then
				self.on.tower(h.plane)
			end
		else
			local deg = self:angle(h.plane, x, y)
			if deg then
				self.on.heading(h.plane, deg)
			end
		end
	elseif not s.moved then
		if h.fix then
			self.on.direct(h.fix)
		else
			self.on.approach(h.runway)
		end
	end
end

-- Drawing.

--- What only changes when the map is moved, or when other runways come into use.
function Scope:backdrop(g)
	local c, scale, airport = self.under, self.scale, self.place.airport
	local key = string.format("%.2f %.2f %.3f %d %d %s %s", self.center.x * scale, self.center.y * scale, scale, self.w, self.h, table.concat(self.runways, " "), tostring(g.mine))
	if key == self.drawn then
		return
	end
	self.drawn = key
	local x0, y0 = self:at(HOME)
	self.far:show(x0, y0, scale)
	self.ground:show(x0, y0, scale / NM_M)
	local detail = scale > GROUND_FROM
	if self.detail ~= detail then
		self.detail = detail
		for _, v in self.ground.root:GetChildren() do
			if v:GetAttribute("Detail") then
				v.Visible = detail
			end
		end
	end
	for _, r in self.rings do
		r.g.Visible = scale <= 70 and (r.r % 10 == 0 or scale > 14)
	end
	for _, v in self.hills do
		v.Visible = scale <= 70
	end
	c:begin()
	if scale <= 70 then
		for r = 10, 60, 10 do
			local x, y = self:at(sim.move(HOME, 200, r))
			c:text(`{r} NM`, x, y + 4, Ui.mix(C.ink, C.deep, 0.5), 13, "center")
		end
		for _, t in airport.terrain do
			local x, y = self:at(t)
			local feet, R = `{Ui.number(t.minimumFt)} ft`, t.radiusNm * scale
			if R < 20 then
				c:text(`{t.name}, {feet}`, x, y + R + 12, C.soft, 12, "center")
			else
				c:text(t.name, x, y - 2, C.soft, 13, "center")
				c:text(feet, x, y + 13, C.soft, 13, "center")
			end
		end
	end
	for _, id in self.runways do
		local kind = airport.arrivals.approaches[id]
		local alone = true
		for _, o in self.runways do
			if sim.aboveWake(airport, id, o) then
				alone = false
			end
		end
		self:final(c, id, kind and kind.kind == "ILS" and alone, kind and kind.above)
	end
	if scale <= 70 then
		for id, b in airport.beacons do
			local exit = false
			for _, e in self.exits do
				if e.id == id then
					exit = true
				end
			end
			if not (exit and sim.distance(HOME, b) < 60) then
				local x, y = self:at(b)
				if x > -40 and y > -40 and x < self.w + 40 and y < self.h + 40 then
					c:ring(x, y, 5, C.soft, 1.4)
					c:dot(x, y, 1.2, C.soft)
					c:text(id, x + 10, y + 4, C.soft, 14)
				end
			end
		end
		-- Where departures leave: an arrow towards each exit, and the distance from which Control takes them.
		if #self.exits > 0 then
			local R = airport.arrivals.departures.handoff.nm * scale
			local n = math.clamp(math.floor(R / 9), 24, 60)
			for k = 0, n - 1 do
				local a, b = k / n * 2 * math.pi, (k + 0.6) / n * 2 * math.pi
				c:line(x0 + math.cos(a) * R, y0 + math.sin(a) * R, x0 + math.cos(b) * R, y0 + math.sin(b) * R, C.ink, 1.2, 0.55)
			end
			for _, e in self.exits do
				local x, y = self:at(e.at)
				local color, s, k = if e.id == g.mine then C.mag else C.ink, math.sin(e.way * RAD), math.cos(e.way * RAD)
				local function p(dx: number, dy: number)
					return x + dx * k - dy * s, y + dx * s + dy * k
				end
				local ax, ay = p(-8, 5)
				local bx, by = p(0, -7)
				local dx, dy = p(8, 5)
				c:line(ax, ay, bx, by, color, 2.5)
				c:line(bx, by, dx, dy, color, 2.5)
				c:text(`{e.id} exit`, x, y + 23, color, 13, "center", e.id == g.mine)
			end
		end
	end
	local function tag(ends, ids)
		local ax, ay = self:at(ends[1])
		local bx, by = self:at(ends[2])
		local d = math.max(1, math.sqrt((bx - ax) ^ 2 + (by - ay) ^ 2))
		c:text(ids[1], ax - (bx - ax) / d * 18, ay - (by - ay) / d * 18 + 5, C.ink, 15, "center", true)
		c:text(ids[2], bx + (bx - ax) / d * 18, by + (by - ay) / d * 18 + 5, C.ink, 15, "center", true)
	end
	if scale > 26 then
		for _, r in airport.data.runways do
			tag({ airport.ends[r.ends[1].id].start, airport.ends[r.ends[2].id].start }, { r.ends[1].id, r.ends[2].id })
		end
	else
		local v = airport.data.view.name
		local x, y = self:at({ x = v[1], y = v[2] })
		c:text(airport.data.iata, x, y - 8, C.ink, 15, "center", true)
	end
	for _, n in airport.data.neighbours do
		local a, b = airport.proj.toXY(n.ends[1].lat, n.ends[1].lon), airport.proj.toXY(n.ends[2].lat, n.ends[2].lon)
		local ax, ay = self:at(a)
		local bx, by = self:at(b)
		c:line(ax, ay, bx, by, C.runway, math.max(2.4, n.widthM / NM_M * scale), 0.35)
		if scale > 40 then
			tag({ a, b }, { n.ends[1].id, n.ends[2].id })
		end
		if n.label and scale > 5 and scale < 70 then
			c:text(n.name, (ax + bx) / 2, (ay + by) / 2 + 18, C.soft, 12, "center")
		end
	end
	-- How long a mile is here.
	local bars = { { 0.25 / 1.852, "250 m" }, { 0.5 / 1.852, "500 m" }, { 1 / 1.852, "1 km" }, { 1, "1 NM" }, { 2, "2 NM" }, { 5, "5 NM" }, { 10, "10 NM" } }
	local bar = bars[7]
	for _, b in bars do
		if b[1] * scale > 55 then
			bar = b
			break
		end
	end
	local L, y = bar[1] * scale, self.h - 16
	c:line(14, y, 14 + L, y, C.ink, 1.5)
	c:line(14, y - 5, 14, y, C.ink, 1.5)
	c:line(14 + L, y - 5, 14 + L, y, C.ink, 1.5)
	c:text(bar[2], 14, y - 9, C.ink, 13)
	if detail or airport.data.mapCredit then
		c:text(airport.data.mapCredit or string.split(self.place.ground.credit, ",")[1], self.w - 10, 18, C.soft, 11, "right")
	end
	c:finish()
end

--- The extended centreline, with the half-shaded feather that charts use where there is an ILS.
function Scope:final(c, id: string, feather: boolean, above: boolean?)
	local e, scale = self.place.airport.ends[id], self.scale
	local function p(a: number, l: number): (number, number)
		return self:at(sim.fromFrame(e, a, l))
	end
	local tx, ty = p(0, 0)
	local fx, fy = p(22, 0)
	c:dash(tx, ty, fx, fy, C.mag, 1.3, 7, 5, 0.2)
	if feather then
		local ax, ay = p(14.8, 0.75)
		local mx, my = p(14, 0)
		local bx, by = p(14.8, -0.75)
		for _, l in { { tx, ty, ax, ay }, { ax, ay, mx, my }, { mx, my, bx, by }, { bx, by, tx, ty } } do
			c:line(l[1], l[2], l[3], l[4], C.mag, 1.2, 0.25)
		end
		for k = 1, 11 do -- the shaded half, as lines that fan out from the runway
			local x, y = p(14 + 0.8 * k / 12, -0.75 * k / 12)
			c:line(tx, ty, x, y, C.mag, math.max(1, scale * 0.06), 0.82)
		end
	end
	if scale > 4 then
		local x, y = p(17.5, 0)
		c:text(id, x, y + (if above then -9 else 19), C.mag, 13, "center", true)
	end
	if scale > 11 then
		for d = 2, 14, (if scale > 30 then 1 else 2) do
			local x, y = p(d, 0)
			local ax, ay = p(d, 5 / scale)
			local bx, by = p(d, -5 / scale)
			c:line(ax, ay, bx, by, C.mag, 1.4)
			if d % 2 == 0 then
				c:text(tostring(d), x + 4, y + 20, C.mag, 13, "center")
			end
		end
	end
end

--- A storm cell: hatched where crews will not go, with an arrow to where it will be in ten minutes.
function Scope:storm(c, s, t: number)
	local function ring(at: number, grow: number)
		local m, out = sim.centre(s, at), {}
		for a = 0, 360, 15 do
			local x, y = self:at(sim.move(m, a, sim.reach(s, at, a) * grow))
			table.insert(out, Vector2.new(x, y))
		end
		return out
	end
	local now, later = sim.strength(s, t), t + 600
	local x, y = self:at(sim.centre(s, t))
	if sim.strength(s, later) > 0.1 then
		local o = ring(later, 1)
		for i = 1, #o - 1, 2 do
			c:line(o[i].X, o[i].Y, o[i + 1].X, o[i + 1].Y, C.storm, 1.4, 0.3)
		end
		local x1, y1 = self:at(sim.centre(s, later))
		if now > 0.05 then
			local a = math.atan2(y1 - y, x1 - x)
			c:line(x, y, x1, y1, C.storm, 1.4, 0.25)
			for _, d in { -0.5, 0.5 } do
				c:line(x1, y1, x1 - 8 * math.cos(a + d), y1 - 8 * math.sin(a + d), C.storm, 1.4, 0.25)
			end
		else
			c:text("building", x1, y1 + 4, C.storm, 13, "center")
		end
	end
	if now < 0.05 then
		return
	end
	local R = s.radiusNm * now * self.scale
	c:dot(x, y, R * 1.3, C.storm, 0.88, 1)
	local o = ring(t, 1)
	-- Hatching: lines from bottom left to top right, cut off at the outline.
	for d = -1.8 * R, 1.8 * R, 10 do
		local cuts = {}
		for i = 1, #o - 1 do
			local p, q = o[i], o[i + 1]
			local u, v = p.X + p.Y - (x + y + d), q.X + q.Y - (x + y + d)
			if (u <= 0) ~= (v <= 0) then
				table.insert(cuts, p:Lerp(q, u / (u - v)))
			end
		end
		if #cuts >= 2 then
			c:line(cuts[1].X, cuts[1].Y, cuts[2].X, cuts[2].Y, C.storm, 1, 0.5)
		end
	end
	c:path(o, C.storm, 1.8, 2)
	if R > 28 then
		c:text(`Storm, {sim.trend(s, t)}`, x, y + 4, C.ink, 13, "center", true)
	end
end

local function levelOf(alerts, id: string): string?
	local found = nil
	for _, a in alerts do
		if a.a == id or a.b == id then
			if a.level == "red" then
				return "red"
			end
			found = "amber"
		end
	end
	return found
end

--- game: whose traffic to show. mark: a place to aim for in a lesson. quiet: nobody works here, so nothing is asked for.
function Scope:draw(game, dt: number, mark, quiet: boolean?)
	local size = self.parent.AbsoluteSize
	self.w, self.h = size.X, size.Y
	if self.w < 10 or not game.sim or game.place ~= self.place then
		return
	end
	local s, radar, airport = game.sim, game.kind == "radar", self.place.airport
	local flights, trails, alerts = {}, if radar then game.trails else {}, if radar then s.alerts else {}
	local picked = if quiet then nil else game:picked()
	self.exits = {}
	if radar then
		self.runways = s:get_shownRunways()
		if game.data.departures then
			for _, e in airport.arrivals.departures.exits do
				if game.data.departures.exits[e.id] then
					local b = airport.beacons[e.beacon]
					local way = sim.bearing(HOME, b)
					table.insert(self.exits, { id = e.beacon, at = sim.move(HOME, way, math.min(EXIT_NM, sim.distance(HOME, b))), way = way })
				end
			end
		end
		for _, f in s.flights do
			local at, list = game.taxi:place(f), trails[f.a.callsign]
			table.insert(flights, { f = f, a = f.a, pos = at.pos, heading = at.heading, gate = at.gate, trail = list or {} })
		end
	else
		self.runways = s:get_runways()
		for _, f in s.flights do
			if not sim.onGround(f.a) then
				table.insert(flights, { f = f, a = f.a, pos = f.a.pos, heading = f.a.heading, trail = {} })
			end
		end
	end
	local moment = if game.replay then game.replay.moments[game.replay.i] else nil
	if self.watch and moment then
		local pair = {}
		for _, v in flights do
			if v.a.callsign == moment.a or v.a.callsign == moment.b then
				table.insert(pair, v.pos)
			end
		end
		if #pair > 0 then
			self:frame(pair, dt)
		end
	elseif self.follow and picked and radar then
		self:track(picked, game.taxi:place(picked).pos, s:frame(picked).along, dt)
	elseif self.whole then
		local v = airport.data.view
		if radar then
			self:ease(v, math.min(self.w / v.widthNm, (self.h - 30) / v.heightNm), dt)
		else
			self:ease({ x = 0, y = 0 }, math.min(self.w, self.h) / 34, dt) -- Tower only sees the last miles
		end
	end
	self:backdrop({ mine = picked and picked.exit })

	local c, close, scale = self.over, self.scale > CLOSE, self.scale
	c:begin()
	if radar then
		for _, cell in s.storms do
			self:storm(c, cell, s:get_time())
		end
	end
	if self.detail and radar then
		for _, k in game.taxi.parked do
			local x, y, heading, perf = AirportLayer.parked(self.place, k)
			local px, py = self:at({ x = x / NM_M, y = y / NM_M })
			if px > -20 and py > -20 and px < self.w + 20 and py < self.h + 20 then
				c:plane(perf.type, px, py, heading, Canvas.sizeOf(perf, scale / NM_M, 9), Ui.mix(C.ink, C.deep, 0.5), 0, 2)
			end
		end
		for _, f in game.taxi:get_others() do
			local px, py = self:at(f.a.pos)
			c:plane(f.a.perf.type, px, py, f.a.heading, Canvas.sizeOf(f.a.perf, scale / NM_M, 14), C.soft, 0, 3, C.deep)
			if scale > GROUND_NAMES then
				c:text(f.a.callsign, px + 16, py - 8, C.soft, 12, "left", true)
				c:text(if f.plan.arriving then `to gate {f.plan.gate}` else `to {f.plan.runway}`, px + 16, py + 5, C.soft, 12)
			end
		end
	end

	-- The radar picture refreshes every sweep; zoomed in close, aircraft move smoothly instead.
	local places, planes = {}, {}
	for _, v in flights do
		local last = v.trail[#v.trail]
		if not close and last then
			v.pos, v.heading = last.pos, last.heading
		end
		v.alt = if last then last.alt else v.a.altitude
		v.x, v.y = self:at(v.pos)
		v.size = Canvas.sizeOf(v.a.perf, scale / NM_M, if close then 28 else 21)
		places[v.a.callsign] = v
		table.insert(planes, { id = v.a.callsign, x = v.x, y = v.y, reach = Canvas.reachOf(v.a.perf, v.size) })
	end
	self.planes = planes
	for _, a in alerts do
		local p, q = places[a.a], places[a.b]
		if p and q then
			local red = a.level == "red"
			local color = if red then C.red else C.amber
			if red then
				c:line(p.x, p.y, q.x, q.y, color, 3)
			else
				c:dash(p.x, p.y, q.x, q.y, color, 1.6, 5, 4)
			end
			c:text(if red then `{rt.toFixed(a.gap, 1)} of {a.need} NM` else `conflict in {a.seconds} s`, (p.x + q.x) / 2, math.min(p.y, q.y) - 24, color, 14, "center", true)
		end
	end
	if moment then
		local p, q = places[moment.a], moment.b and places[moment.b]
		for _, v in { p or false, q or false } do
			if v then
				c:ring(v.x, v.y, 24, C.mag, 2.5)
			end
		end
		if p and q then
			c:dash(p.x, p.y, q.x, q.y, C.mag, 2, 3, 5)
			local feet = math.floor(math.abs(p.a.altitude - q.a.altitude) / 100 + 0.5) * 100
			c:text(`{rt.toFixed(sim.distance(p.a.pos, q.a.pos), 1)} NM, {Ui.number(feet)} ft apart`, (p.x + q.x) / 2, math.max(p.y, q.y) + 44, C.mag, 14, "center", true)
		end
	end
	local blink = math.floor(os.clock() * 2) % 2 == 0
	for _, v in flights do
		local id, mine = v.a.callsign, picked ~= nil and v.f == picked
		local color = if mine then C.mag else C.ink
		if mine and #v.trail > 1 then
			local dots = {}
			for i = math.max(1, #v.trail - 180), #v.trail do
				local x, y = self:at(v.trail[i].pos)
				table.insert(dots, Vector2.new(x, y))
			end
			c:path(dots, Ui.mix(C.mag, C.deep, 0.5), 1.6, 1)
		end
		if not close then
			local n = #v.trail
			for k = 1, 8 do
				local t = v.trail[n - k * 3]
				if not t then
					break
				end
				local x, y = self:at(t.pos)
				c:dot(x, y, 2, color, 0.35 + 0.06 * k)
			end
		end
		if v.f.storm and not quiet then -- the heading a crew asks for, to get round a storm
			local h = v.f.storm.heading * RAD
			local sx, cy = math.sin(h), math.cos(h)
			c:dash(v.x + sx * 14, v.y - cy * 14, v.x + sx * 62, v.y - cy * 62, C.amber, 2, 4, 4)
			c:text(`{game:asks(v.f)}?`, v.x + sx * 80, v.y - cy * 80 + 5, C.amber, 14, "center", true)
		end
		if mine and radar then -- where it is being sent: a drafted heading, or the point it is flying to
			local d, draft = v.a.cleared.direct, game.draft.heading
			if draft then
				local h = (draft + game:variation()) * RAD
				local sx, cy = math.sin(h), math.cos(h)
				local L = if self.line then math.max(60, math.sqrt((self.line.x - v.x) ^ 2 + (self.line.y - v.y) ^ 2)) else 90
				c:dash(v.x, v.y, v.x + sx * L, v.y - cy * L, C.mag, 1.8, 6, 4)
				c:text(Ui.three(draft), v.x + sx * (L + 18), v.y - cy * (L + 18) + 5, C.mag, 15, "center", true)
			else
				local to = if game.draft.direct then airport.beacons[game.draft.direct] elseif game.draft.hold then airport.beacons[game.draft.hold] else d
				if to then
					local x, y = self:at(to)
					c:dash(v.x, v.y, x, y, C.mag, 1.5, 6, 4)
				end
			end
		end
		local air = not sim.onGround(v.a)
		if air and not close then -- where it will be in a minute
			local x, y = self:at(sim.move(v.pos, v.a.track, v.a.groundSpeed / 60))
			c:line(v.x, v.y, x, y, color, 1.4, 0, 2)
		end
		if close and air then
			local d = math.clamp((v.a.altitude - 27) / 40, 1, 26)
			c:plane(v.a.perf.type, v.x + d, v.y + d, v.heading, v.size, Color3.new(0, 0, 0), 0.6, 3)
		end
		local waiting = radar and not quiet and not v.f.exit and not v.f.tower and v.f.asked and sim.established(v.a)
		c:plane(v.a.perf.type, v.x, v.y, v.heading, v.size, if waiting and blink then C.red else color, 0, 4, C.deep)
		local level, reach = levelOf(alerts, id), Canvas.reachOf(v.a.perf, v.size)
		if waiting then
			c:ring(v.x, v.y, math.max(15, reach + (if level then 13 else 6)), C.amber, 2.5)
		end
		-- Warnings differ in shape as well as colour: a dashed circle soon, a solid square now.
		if level == "red" then
			c:ring(v.x, v.y, reach + 7, C.red, 3, true)
		elseif level then
			c:dashedRing(v.x, v.y, reach + 7, C.amber, 2)
		end
	end
	if mark then
		local x, y = self:at(mark.at)
		c:dashedRing(x, y, 15 + 3 * math.sin(os.clock() * 3.3), C.amber, 3, 5)
		c:text(mark.text, x, y - 26, C.amber, 15, "center", true, 6)
	end

	-- Labels, each with a line to its aircraft.
	self.labels:place(planes, self.w, self.h)
	for _, v in flights do
		local a, l = v.a, self.labels.at[v.a.callsign]
		local level, mine = levelOf(alerts, a.callsign), picked ~= nil and v.f == picked
		local color = if level == "red" then C.red elseif level then C.amber elseif mine then C.mag else C.ink
		local ex, ey = math.clamp(v.x, l.x - 3, l.x + l.w), math.clamp(v.y, l.y, l.y + l.h)
		local d, from = math.sqrt((ex - v.x) ^ 2 + (ey - v.y) ^ 2), Canvas.reachOf(a.perf, v.size)
		if d > from + 1 then
			c:line(v.x + (ex - v.x) * from / d, v.y + (ey - v.y) * from / d, ex, ey, C.ink, 1, 0.5, 2)
		end
		c:text(`{if level == "red" then "■ " elseif level then "! " else ""}{a.callsign} {if a.perf.wake == "M" then "" else a.perf.wake}`, l.x, l.y + 12, color, 13, "left", true, 6, true)
		if sim.onGround(a) then
			c:text(if a.phase == "takeoff" then "Taking off" elseif v.gate then `To gate {v.gate}` else "Landed", l.x, l.y + 27, color, 12, "left", false, 6, true)
		else
			local arrow = if a.vs < -150 then "↓" elseif a.vs > 150 then "↑" else "="
			c:text(`{Ui.three(math.floor(v.alt / 100 + 0.5))}{arrow}{math.floor(a.cleared.altitude / 100 + 0.5)} {a.perf.type}`, l.x, l.y + 27, color, 12, "left", false, 6, true)
			local to = if radar then (if v.f.exit then `→{v.f.exit}` else `{if v.f.tower then "TWR " else ""}{a.cleared.approach or v.f.runway}{if a.cleared.approach then "" else "?"}`) else v.f.plan.runway
			c:text(`{math.floor(a.groundSpeed + 0.5)} {to}`, l.x, l.y + 41, color, 12, "left", false, 6, true)
		end
	end
	c:finish()
end

return Scope
