--!nocheck
-- The strips under the radar: who is on each final and how far apart, who waits to take off and why, and the side view with the glide path.
-- From finals.ts and profile.ts.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local rt = require(ATC.Sim.rt)
local sim = require(ATC.Sim.index)
local Ui = require(script.Parent.Ui)
local Canvas = require(script.Parent.Canvas)

local C = Ui.C
local ROW, PAIR, SPAN = 46, 64, 25
local Finals = {}
Finals.__index = Finals

function Finals.new(parent: GuiObject)
	return setmetatable({ parent = parent, c = Canvas.new(parent, 2) }, Finals)
end

--- The runways someone may be landing on, those whose finals count as one together, the northern one first.
local function groups(shift)
	local all, ends = {}, shift.airport.ends
	for _, r in shift:get_shownRunways() do
		local same = nil
		for _, g in all do
			if sim.oneFinal(shift.airport, g[1], r) then
				same = g
			end
		end
		if same then
			table.insert(same, r)
		else
			table.insert(all, { r })
		end
	end
	for _, g in all do
		table.sort(g, function(p, q)
			return ends[p].threshold.y > ends[q].threshold.y
		end)
	end
	return all
end
function Finals.height(shift): number
	local h = if shift.data.departures then ROW else 0
	for _, g in groups(shift) do
		h += if #g > 1 then PAIR else ROW
	end
	return h + 4
end

function Finals:draw(game)
	local c, s, w = self.c, game.sim, self.parent.AbsoluteSize.X
	if w < 10 then
		return
	end
	c:begin()
	local L, ends = 56, s.airport.ends
	local d, change = s.data.departures, s.data.change
	local outs = {}
	if d then
		local list = { d.runway }
		for _, r in d.byAirline or {} do
			table.insert(list, r)
		end
		if change then
			table.insert(list, change.departures)
		end
		for _, r in list do
			if not table.find(outs, r) then
				table.insert(outs, r)
			end
		end
	end
	local top = 0
	for _, group in groups(s) do
		-- Of two finals side by side one threshold comes first. Distances count from there, and the other one lies beyond it.
		local pair, first = #group > 1, group[1]
		for _, r in group do
			if sim.approachFrame(ends[first], ends[r].threshold).along > 0 then
				first = r
			end
		end
		local e, starts, least = ends[first], {}, math.huge
		for _, r in group do
			starts[r] = sim.approachFrame(e, ends[r].threshold).along
			least = math.min(least, starts[r])
		end
		local function along(f): number
			return sim.approachFrame(e, f.a.pos).along
		end
		local function X(nm: number): number
			return L + math.max(0, nm - least) / (SPAN - least) * (w - L - 44)
		end
		local function Y(r: string): number
			return top + (if not pair then 26 elseif group[1] == r then 21 else 46)
		end
		for _, r in group do
			local y, from = Y(r), starts[r]
			c:text(r, 12, y + 5, C.ink, 15, "left", true)
			c:line(X(from), y, X(SPAN), y, C.ink, 1, 0.65)
			for nm = 0, SPAN - from, 5 do
				c:line(X(nm + from), y - 4, X(nm + from), y + 4, C.ink, 1, 0.65)
			end
			c:box(X(from) - 5, y - 7, 4, 14, C.runway)
			-- A landing inside these lines stops take-offs: from the runway linked to this one, or from this runway itself.
			for _, o in outs do
				for _, l in s:landingsFor(o) do
					if l.runway == r then
						c:line(X(l.nm + from), y - 9, X(l.nm + from), y + 9, C.amber, 2)
					end
				end
			end
		end
		local line = table.clone(s:inLine(group[1]))
		table.sort(line, function(p, q)
			return along(p) < along(q)
		end)
		if #line == 0 then
			c:text(`No one on final for {table.concat(group, " or ")} yet`, X(SPAN / 2), if pair then top + 37 else top + 18, C.soft, 13, "center")
		end
		for k, f in line do
			local rw, next = f.a.cleared.approach, line[k + 1]
			local x, y, picked = X(along(f)), Y(rw), f.a.callsign == game.selected
			if next then
				-- Red only when separation is broken. In fog more than that is wanted, and too little of it is amber.
				local gap, need = sim.distance(f.a.pos, next.a.pos), s:gapFor(f, next)
				local broken = gap < sim.gapBehind(f.a, next.a, s.airport)
				local tight = broken or gap - need < 0.5
				local nx, ny = X(along(next)), Y(next.a.cleared.approach)
				local color = if broken then C.red elseif tight then C.amber else C.soft
				if tight then
					c:line(x, y, nx, ny, color, 3)
				end
				c:text(`{if broken then "■ " elseif tight then "! " else ""}{rt.toFixed(gap, 1)} of {need}`, (x + nx) / 2, if pair then top + 37 else y - 8, color, 13, "center", tight, 5)
			end
			local color = if picked then C.mag else C.ink
			c:dot(x, y, 5.5, color, 0, 4)
			c:text(f.a.callsign, if k > 1 then x else x - 6, if pair and group[1] == rw then y - 10 else y + 18, color, 12, if k > 1 then "center" else "left", picked, 5)
		end
		top += if pair then PAIR else ROW
	end
	if d then
		-- Departures in line, first on the left, and why the first one is waiting.
		local y, queue, why = top + 26, s:get_queue(), s:blocked()
		c:text(if #outs > 1 then "Out" else outs[1], 12, y + 5, C.ink, 15, "left", true)
		local waits = #queue > 0
		c:text(if waits then (if why then `{#queue} waiting to take off: {why}` else "Cleared for take-off") else "No one is waiting to take off", L, y - 3, if waits and why then C.amber else C.soft, 13)
		local names = {}
		for _, q in queue do
			local exit = ""
			for _, v in s.airport.arrivals.departures.exits do
				if v.id == q.exit then
					exit = v.beacon
				end
			end
			table.insert(names, `{q.callsign} {if #outs > 1 then q.runway .. " " else ""}→{exit}{if s:linedUp(q.runway) == q.callsign then " (line up and wait)" else ""}`)
		end
		c:text(table.concat(names, "    ", 1, math.min(5, #names)), L, y + 14, C.ink, 13)
	end
	c:finish()
end

-- Side view of final: distance to the runway across, altitude up, with the 3 degree path.
local Profile = {}
Profile.__index = Profile
Finals.Profile = Profile

function Profile.new(parent: GuiObject)
	return setmetatable({ parent = parent, c = Canvas.new(parent, 2), span = 30, top = 12000, back = 0 }, Profile)
end
function Profile:draw(game, dt: number)
	local c, size = self.c, self.parent.AbsoluteSize
	local w, h = size.X, size.Y
	if w < 10 then
		return
	end
	c:begin()
	local f, s = game:picked(), game.sim
	local function say(words: string)
		c:text(words, w / 2, h / 2 + 5, C.soft, 14, "center")
		c:finish()
	end
	if not f then
		return say("Select an aircraft to see it from the side")
	elseif f.exit then
		local why = s:notReady(f)
		return say(if why then "Not ready for Control: " .. string.gsub(string.gsub(why, "^we are", "it is"), "close to us", "close to it") else "Ready for Control")
	end
	local a, frame, runway = f.a, s:frame(f), f.a.cleared.approach or f.runway
	local e = s.airport.ends[runway]
	local k, early = 1 - math.exp(-dt * 1.5), a.phase == "vectors" and frame.along < 1
	self.span += ((if early then 34 else math.clamp(frame.along * 1.3, 4, 34)) - self.span) * k
	self.top += (math.max(1500, a.altitude * 1.35, self.span * 330) - self.top) * k
	self.back += ((if not early and frame.along < 2.5 then 2.2 else 0) - self.back) * k
	if early then
		return say("The side view starts after the aircraft passes the runway")
	end
	local L, B, back = 60, 22, self.back
	local function X(d: number): number
		return L + (d + back) / (self.span + back) * (w - L - 16)
	end
	local function Y(ft: number): number
		return h - B - ft / self.top * (h - B - 14)
	end
	local step = if self.top > 8000 then 5000 elseif self.top > 3500 then 2000 else 1000
	for ft = step, self.top * 0.97, step do
		c:line(L, Y(ft), w, Y(ft), C.ink, 1, 0.86)
		c:text(Ui.number(ft), L - 5, Y(ft) + 4, C.soft, 13, "right")
	end
	local ds = if self.span > 20 then 10 elseif self.span > 9 then 4 else 2
	for d = ds, self.span * 0.97, ds do
		c:text(`{d} NM`, X(d), h - 5, C.soft, 13, "center")
	end
	c:line(0, Y(0), w, Y(0), C.ink, 1)
	local x0 = if back < 0.1 then 0 else math.max(0, X(-1.98))
	c:box(x0, Y(0) - 3, X(0) - x0, 4, C.runway, 0, 2)
	c:text(runway, X(0), h - 5, C.ink, 13, "right", true)
	local far = math.min(self.span, self.top / 320)
	c:dash(X(0), Y(0), X(far), Y(sim.glideAltitude(s.airport, e, far)), C.mag, 1.4, 7, 5)
	local dots, trail = {}, game.trails[a.callsign] or {}
	for i = math.max(1, #trail - 97), #trail do
		local t = trail[i]
		if t.along < self.span * 1.05 and t.along > -back then
			table.insert(dots, Vector2.new(X(t.along), math.max(2, Y(t.alt))))
		end
	end
	table.insert(dots, Vector2.new(X(frame.along), Y(a.altitude)))
	if #dots > 1 then
		c:path(dots, Ui.mix(C.mag, C.paper, 0.5), 1.6, 1)
	end
	c:dot(math.clamp(X(frame.along), 8, w - 8), math.clamp(Y(a.altitude), 8, h - B), 6, C.mag, 0, 4)
	c:finish()
end

return Finals
