--!nocheck
-- One shift being played, watched again, or running by itself behind the menu: what main.ts does in the web version, without the drawing.
-- The simulation runs a little ahead of what is shown, so that a step which takes longer than a frame is not seen outside the window.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local rt = require(ATC.Sim.rt)
local sim = require(ATC.Sim.index)
local lessons = require(ATC.Sim.lessons)
local Places = require(ATC.Places)
local Ui = require(script.Parent.Ui)

local Game = {}
Game.__index = Game

local TICK, NM_M = sim.TICK, sim.NM_M
local SWEEP = 4 -- seconds between two turns of the radar
local AHEAD = 0.5 -- how far the simulation runs ahead, in seconds of the player's time
Game.SPEEDS = { 0, 1, 2, 4, 8, 16 }
--- Seconds of the run-up to a moment in a replay.
local LEAD = 45

function Game.new()
	return setmetatable({ draft = {}, trails = {}, frames = {}, speed = 0, shown = 0, latest = 0, realistic = false, seed = 1, no = "", version = 0, on = {} }, Game)
end

function Game:busy(): boolean
	return self.job ~= nil
end
function Game:time(): number
	return if self.sim then self.sim:get_time() else 0
end
local function call(self, name: string, ...)
	local f = self.on[name]
	if f then
		f(...)
	end
end

-- Starting.

--- Gets a shift ready, which takes some frames. options: realistic, watching (a replay), script (messages to play by themselves), quiet.
function Game:start(place, id: string, seed: number, options)
	options = options or {}
	local kind, data, lesson = Places.shift(place, id)
	if not kind then
		return
	end
	if not options.watching then
		self.replay = nil
	end
	self.place, self.id, self.seed, self.realistic = place, id, seed, options.realistic == true and not lesson
	self.kind, self.data, self.script, self.quiet = kind, data, options.script, options.quiet
	self.sim, self.taxi, self.coach, self.selected, self.no, self.draft = nil, nil, nil, nil, "", {}
	self.trails, self.frames, self.shown, self.latest, self.speed = {}, {}, 0, 0, 0
	self.loading = { text = if place.net then "Getting the shift ready" else `Opening {place.airport.data.name}`, part = 0 }
	self.finished = false
	self.version += 1
	call(self, "loading")
	self.job = coroutine.create(function()
		local made = Places.start(place, id, seed, self.realistic)
		self.sim, self.taxi = made.sim, made.taxi
		self:step()
		if options.upTo then
			while self.sim.ticks < options.upTo and not self.sim.over do
				self:step()
				if self.sim.ticks % 40 == 0 then
					self.loading.part = self.sim.ticks / options.upTo
				end
				rt.breathe()
			end
		end
	end)
	self.after = function()
		self.loading = nil
		self.shown = self.latest
		if lesson then
			self.coach = lessons.Coach.new(lesson, function()
				return self.sim
			end, function()
				return { drafted = rt.map(self:drafted(), function(i)
					return next(i)
				end), route = self.routeDone and self.routeDone() or false }
			end)
			self.step0 = nil
		end
		local first = self.sim.flights[1]
		self:select(if first then first.a.callsign else nil)
		call(self, "start")
		if self.coach then
			self:follow()
		end
		if options.ready then
			options.ready()
		end
	end
end
--- Finishes a step that is under way, so that something can be said in between.
function Game:settle()
	if self.job then
		rt.work(self.job, math.huge)
		self.job = nil
		local after = self.after
		self.after = nil
		if after then
			after()
		end
	end
end

-- Time.
function Game:step()
	local s = self.sim
	local from = if self.replay then self.replay else self.script
	if from then -- messages from a finished shift, or a recorded one, at the same moments
		local log = if self.replay then self.replay.of.playerLog else self.script.log
		while log[from.p] and log[from.p].tick == s.ticks do
			local c = log[from.p]
			from.p += 1
			s:command(c.callsign, c.instructions)
		end
	end
	if self.kind == "radar" then
		local n = #s.flights
		s:step()
		self.taxi:step()
		if s.ticks % (SWEEP / TICK) == 0 or #s.flights > n then
			self:sweep()
		end
	else
		s:step()
	end
	self:snapshot()
end

function Game:sweep()
	local s = self.sim
	for _, f in s.flights do
		local a, at = f.a, self.taxi:place(f)
		local list = self.trails[a.callsign]
		if not list then
			list = {}
			self.trails[a.callsign] = list
		end
		table.insert(list, { pos = { x = at.pos.x, y = at.pos.y }, alt = a.altitude, along = s:frame(f).along, time = s:get_time(), heading = at.heading })
	end
	for id in self.trails do
		if not s:find(id) then
			self.trails[id] = nil
		end
	end
end

local FLYING = { takeoff = true, vectors = true, localizer = true, glide = true, flare = true }
--- Where everyone is after this step, for the view from the window.
function Game:snapshot()
	local s, by, ends = self.sim, {}, self.place.airport.ends
	local function add(key, a, pos, heading: number, runway: string?, note: string?, mover)
		local e = runway and ends[runway]
		local high = FLYING[a.phase] and a.phase ~= "takeoff"
		by[key] = {
			id = a.callsign, kind = a.perf.type, perf = a.perf, x = pos.x * NM_M, y = pos.y * NM_M, up = if high then math.max(0, a.altitude - (if e then e.elevationFt else 0)) else 0,
			heading = heading, bank = if high then a.bank else 0, vs = if high then a.vs else 0, fast = a.groundSpeed, air = high, phase = a.phase, note = note,
			push = mover ~= nil and mover.path.cusp ~= nil and mover.s <= mover.path.cusp,
		}
	end
	if self.kind == "radar" then
		for _, f in s.flights do
			local at = self.taxi:place(f)
			add(f, f.a, at.pos, at.heading, f.a.cleared.approach or (f.a.missed and f.a.missed.runway) or f.runway)
		end
		for _, f in self.taxi:get_others() do
			add(f.mover, f.a, f.a.pos, f.a.heading, nil, f.stage, f.mover)
		end
	else
		for _, f in s.flights do
			add(f, f.a, f.a.pos, f.a.heading, f.plan.runway, f.stage, f.mover)
		end
	end
	self.latest = s:get_time()
	table.insert(self.frames, { t = self.latest, by = by })
	while self.frames[3] and self.frames[2].t < self.shown - 0.01 do
		table.remove(self.frames, 1)
	end
end

--- The two moments around what is shown now, and how far between them it is.
function Game:moment()
	local f = self.frames
	for i = #f, 2, -1 do
		if f[i - 1].t <= self.shown then
			local a, b = f[i - 1], f[i]
			return a, b, math.clamp((self.shown - a.t) / math.max(0.001, b.t - a.t), 0, 1)
		end
	end
	return f[1], f[1], 0
end

function Game:setSpeed(v: number)
	if self.coach and (self.coach:get_holds() or self.coach:get_broken()) then
		v = 0 -- a lesson stops time until the player has done the step
	end
	self.speed = v
end

function Game:allows(_: number): boolean
	return true
end
function Game:wished(): number?
	return nil
end

--- Once a frame. budget: how many seconds of computing it may take.
function Game:update(dt: number, budget: number)
	local t0 = os.clock()
	if self.job then
		if not rt.work(self.job, budget) then
			return
		end
		self.job = nil
		local after = self.after
		self.after = nil
		if after then
			after()
		end
	end
	local s = self.sim
	if not s then
		return
	end
	if self.speed > 0 or s.over then
		self.shown = math.min(self.shown + dt * math.max(1, self.speed), self.latest)
	end
	while self.speed > 0 and not s.over and s:get_time() < self.shown + AHEAD * self.speed do
		self.job = coroutine.create(function()
			self:step()
			self:afterStep()
		end)
		if not rt.work(self.job, math.max(0.001, budget - (os.clock() - t0))) then
			return
		end
		self.job = nil
		if self.sim ~= s or os.clock() - t0 > budget then
			break
		end
	end
	if self.sim == s and s.over and not self.finished and self.shown >= self.latest - 0.01 and not self.coach then
		self.finished = true
		if self.replay then
			self:reach()
		else
			call(self, "finish")
		end
	end
end

function Game:afterStep()
	local s = self.sim
	if self.selected and not s:find(self.selected) then
		self:select(nil)
	end
	if self.coach and self.coach:watch() then
		self:follow()
	end
	if self.replay and not self.replay.reached and s:get_time() >= self.replay.moments[self.replay.i].time then
		self:reach()
	end
end

-- What the player does.
function Game:find(id: string?)
	return if self.sim and id then self.sim:find(id) else nil
end
function Game:picked()
	return self:find(self.selected)
end
function Game:select(id: string?)
	if id ~= self.selected then
		self.selected, self.draft = id, {}
		call(self, "select", id)
	end
end

--- Sends a message. Returns whether it went out; if not, `no` says why.
function Game:tell(id: string, list): boolean
	if self.replay then
		self.no = "This is a replay. Choose Back to summary to fly the shift again."
		return false
	end
	if not self.sim or self.script then
		return false
	end
	self:settle()
	if self.coach then
		local early = self.coach:refuses(id, list)
		if early then
			self.no = early
			return false
		end
	end
	local no = self.sim:command(id, list)
	self.no = no or ""
	if no then
		return false
	end
	call(self, "said", id, list)
	if self.coach then
		self.coach:heard(list)
		self:follow()
	end
	return true
end

-- The radar's gauges: speed, heading and altitude. Headings here are magnetic, as on the radio.
function Game:variation(): number
	return self.place.airport.data.variationDeg
end
function Game:fix(id: string): string
	return self.place.airport.beacons[id].name
end
function Game:locked(f): boolean
	return self.replay ~= nil or self.script ~= nil or not f or f.tower or f.a.phase == "flare" or sim.onGround(f.a) or f.gone == true or (self.sim.over and true or false)
end
local GLIDING = { glide = true, flare = true, rollout = true, stopped = true }
local function magnetic(self, deg: number): number
	return self.sim:magnetic(deg)
end
Game.ROWS = {
	speed = {
		label = "Speed", step = 10,
		real = function(_, f) return f.a.ias end,
		now = function(_, f) return tostring(math.floor(f.a.ias + 0.5)) end,
		cleared = function(_, f) return f.a.cleared.speed end,
		show = function(v) return tostring(math.floor(v + 0.5)) end,
		min = function(f) return if f then f.a.perf.minKt else 140 end,
		max = function(f) return math.min(300, if f then f.a.perf.maxKt else 300) end,
		auto = function() return "" end,
	},
	heading = {
		label = "Heading", step = 5,
		real = function(self, f) return sim.norm360(f.a.heading - self:variation()) end,
		now = function(self, f) return Ui.three(magnetic(self, f.a.heading)) end,
		cleared = function(self, f)
			local h = magnetic(self, if f.a.phase == "vectors" and not f.a.cleared.direct then f.a.cleared.heading else f.a.heading)
			h = math.floor(h / 5 + 0.5) * 5
			return if h == 0 then 360 else h
		end,
		show = function(v) return Ui.three(v) end,
		min = function() return 5 end,
		max = function() return 360 end,
		auto = function(f)
			local c = f.a.cleared
			return if f.a.phase ~= "vectors" then "FINAL" elseif c.visual then "VISUAL" elseif c.direct then (if c.direct.hold then "HOLD" else c.direct.name) else ""
		end,
	},
	altitude = {
		label = "Altitude", step = 1000,
		real = function(_, f) return f.a.altitude end,
		now = function(_, f) return if sim.onGround(f.a) then "Ground" else Ui.number(math.floor(f.a.altitude / 50 + 0.5) * 50) end,
		cleared = function(_, f) return f.a.cleared.altitude end,
		show = function(v) return Ui.number(v) end,
		min = function() return 2000 end,
		max = function() return 15000 end,
		auto = function(f) return if GLIDING[f.a.phase] then "GLIDE" elseif f.a.phase == "vectors" and f.a.cleared.visual then "VISUAL" else "" end,
	},
}
function Game:choose(key: string, raw: number)
	local f, r = self:picked(), Game.ROWS[key]
	if not f or self:locked(f) then
		return
	end
	local v
	if key == "heading" then
		v = sim.norm360(raw)
		if v == 0 then
			v = 360
		end
		self.draft.direct, self.draft.hold = nil, nil
	else
		v = math.clamp(math.floor(raw / r.step + 0.5) * r.step, r.min(f), r.max(f))
	end
	self.draft[key] = if r.auto(f) == "" and v == r.cleared(self, f) then nil else v
end
--- One step up or down from what is set, or from what it has been told before.
function Game:bump(key: string, dir: number)
	local f, r = self:picked(), Game.ROWS[key]
	if f then
		self:choose(key, (self.draft[key] or r.cleared(self, f)) + dir * r.step)
	end
end
function Game:steerTo(id: string, trueDeg: number)
	self:select(id)
	if not self:locked(self:picked()) then
		local m = math.floor(magnetic(self, trueDeg) / 5 + 0.5) * 5
		self:choose("heading", if m == 0 then 360 else m)
	end
end
function Game:direct(fix: string)
	if not self:locked(self:picked()) then
		local d = self.draft
		d.heading, d.hold = nil, nil
		d.direct = if d.direct == fix then nil else fix
	end
end
--- fix: where to circle, or false for the place where it is.
function Game:hold(fix: any)
	if not self:locked(self:picked()) then
		local d = self.draft
		if fix == false and d.hold ~= nil then
			d.hold = nil
			return
		end
		d.heading, d.direct = nil, nil
		if fix == false then
			d.approach = nil
		end
		d.hold = fix
	end
end
function Game:approach(runway: string, toggle: boolean?)
	if not self:locked(self:picked()) then
		self.draft.approach = if toggle and self.draft.approach == runway then nil else runway
	end
end
function Game:drafted()
	local c, d = {}, self.draft
	if d.heading then
		table.insert(c, { heading = sim.norm360(d.heading + self:variation()) })
	end
	if d.direct then
		table.insert(c, { direct = d.direct })
	end
	if d.hold ~= nil then
		table.insert(c, { hold = d.hold })
	end
	if d.altitude then
		table.insert(c, { altitude = d.altitude })
	end
	if d.speed then
		table.insert(c, { speed = d.speed })
	end
	if d.approach then
		table.insert(c, { approach = d.approach })
	end
	return c
end
--- Enter, or the Send button.
function Game:send()
	if self.coach and self.coach:get_reads() then
		self.coach:next()
		self:follow()
		return
	end
	if self.kind ~= "radar" then
		if self.usual then
			self.usual()
		end
		return
	end
	local c = self:drafted()
	if self.selected and #c > 0 and self:tell(self.selected, c) then
		self.draft = {}
	end
end
--- Arrivals go to Tower, departures to Control.
function Game:handOff(id: string?)
	local f = self:find(id or self.selected)
	if f then
		self:select(f.a.callsign)
		self:tell(f.a.callsign, { if f.exit then { control = true } else { tower = true } })
	end
end
function Game:goAround()
	if self.selected then
		self:tell(self.selected, { { goAround = true } })
	end
end
--- The way round a storm that the crew asks for.
function Game:round()
	local f = self:picked()
	if f and f.storm and self:tell(f.a.callsign, { { heading = f.storm.heading } }) then
		self.draft.heading, self.draft.direct, self.draft.hold = nil, nil, nil
	end
end

--- A typed line. Returns whether it was understood and sent.
function Game:typed(text: string): boolean
	text = rt.str.trim(text)
	if text == "" then
		self:send()
		return false
	end
	local s = self.sim
	if not s then
		return false
	end
	self:settle()
	local ids = rt.map(s.flights, function(f)
		return f.a.callsign
	end)
	local to = { callsigns = ids, selected = self.selected }
	local p
	if self.kind == "ground" then
		to.taxiways = self.place.net:get_names()
		p = sim.parseGround(text, to)
	elseif self.kind == "tower" then
		p = sim.parseTower(text, to)
	else
		to.fixes, to.runways, to.variationDeg = rt.keys(self.place.airport.beacons), s:get_allRunways(), self:variation()
		p = sim.parseCommand(text, to)
	end
	if p.error then
		self.no = p.error
		return false
	end
	self:select(p.callsign)
	return self:tell(p.callsign, p.instructions)
end

-- What is going on, in words.
local PHASE = { vectors = "On headings", localizer = "On final, level", takeoff = "Taking off", glide = "On the glide path", flare = "Landing", rollout = "Landed, braking", stopped = "Leaving the runway", taxi = "Taxiing" }
function Game:asks(f): string?
	return if f.storm then Ui.three(magnetic(self, f.storm.heading)) else nil
end
function Game:state(f): string
	local a = f.a
	local c, vectors = a.cleared, a.phase == "vectors"
	if f.storm then
		return `Storm, asks {self:asks(f)}`
	elseif f.strayed then
		return "Avoiding storm"
	elseif a.missed and vectors then
		return "Going around"
	elseif f.exit and f.asked and not self.sim:notReady(f) then
		return "Ready for Control"
	elseif f.asked and not f.exit and not f.tower and not vectors then
		return "Ready for Tower"
	elseif f.tower and not sim.onGround(a) then
		return "With Tower"
	elseif vectors and c.direct then
		return if c.direct.hold then "Holding" else `Direct {c.direct.name}`
	elseif vectors and c.approach then
		return `{if c.visual then "Visual" else "Cleared"} {c.approach}`
	elseif f.sighted and vectors then
		return "Runway in sight"
	end
	return PHASE[a.phase]
end
function Game:wind()
	local s = self.sim
	return if self.kind == "radar" then s:get_wind().surface else s.data.wind.surface
end
--- How many are down, or away, and what has gone wrong.
function Game:progress(): string
	local s, score = self.sim, self.sim.score
	local ground, out = self.kind == "ground", nil
	if self.kind == "radar" then
		local d = self.data.departures
		out = `{score.landed.count} of {self.data.flights} landed{if d then `, {score.departed.count} of {d.flights} departed` else ""}`
	else
		local p = s:get_planned()
		out = `{score.landed.count} of {p.arrivals} {if ground then "at the gate" else "landed"}, {score.departed.count} of {p.departures} {if ground then "at the runway" else "departed"}`
	end
	if #s.losses > 0 then
		out ..= `, {#s.losses} of 3 {if ground then "jams" elseif self.kind == "tower" then "rules broken" else "conflicts"}`
	end
	return out
end

-- The tutorial.
--- After every message or change of step: a new step selects the flight it is about, and stops or starts time.
function Game:follow()
	local c = self.coach
	if not c then
		return
	end
	self.no = ""
	if c.i == self.step0 then
		return
	end
	self.step0 = c.i
	local step = c:get_step()
	if step.who and self:find(step.who) then
		self:select(step.who)
	end
	if c:get_finished() then
		call(self, "taught", c.lesson.id)
	end
	self:setSpeed(step.speed or 2)
	call(self, "lesson")
end

-- Watching a finished shift again.
function Game:watch(of, moments, i: number)
	local m = moments[i]
	local was = self.replay
	local replay = { of = of, taxi = if was then was.taxi else self.taxi, trails = if was then was.trails else self.trails, frames = if was then was.frames else self.frames, moments = moments, i = i, p = 1, reached = false }
	self.replay = replay
	self:start(self.place, of.data.id, of.seed, { realistic = of.realistic, watching = true, upTo = math.max(1, math.floor((m.time - LEAD) / TICK + 0.5)), ready = function()
		self:select(m.a)
		self:setSpeed(2)
		call(self, "replay")
	end })
end
function Game:reach()
	if self.replay and not self.replay.reached then
		self.replay.reached = true
		self.speed = 0
		call(self, "replay")
	end
end
--- Back to the shift as it really ended.
function Game:endReplay()
	local r = self.replay
	if not r then
		return
	end
	self.job, self.after, self.loading = nil, nil, nil
	self.replay, self.sim, self.taxi, self.trails, self.frames = nil, r.of, r.taxi, r.trails, r.frames
	self.latest = self.sim:get_time()
	self.shown, self.speed, self.selected, self.finished = self.latest, 0, nil, true
	self.version += 1
	call(self, "start")
	call(self, "finish")
end
--- One moment, in words: what happened, how close it was, and the message before it.
function Game.told(m): string
	local function ft(v: number): string
		return `{Ui.number(math.floor(v / 100 + 0.5) * 100)} ft`
	end
	local points = if m.points ~= 0 then ` {Ui.number(m.points)} points.` else ""
	local said = if m.cause then ` Last message before it: {m.cause}.` else ""
	if m.detail then
		return `{m.detail}{points}{said}`
	elseif m.kind == "loss" then
		return `{m.a} and {m.b} came within {rt.toFixed(m.gap, 1)} NM and {ft(m.vertical)}. They needed {m.need} NM or 1,000 ft.{points}{said}`
	elseif m.kind == "close" then
		return `{m.a} and {m.b} came within {rt.toFixed(m.gap, 1)} NM and {ft(m.vertical)}, {rt.toFixed(m.gap - m.need, 1)} NM more than the {m.need} NM they needed.{said}`
	end
	return `{m.what}.{points}{said}`
end

local LINES = { { "landed", "Landings" }, { "departed", "Departures handed to Control" }, { "tight", "Gaps close to the minimum" }, { "delay", "Late flights" }, { "commands", "Messages beyond the free ones" }, { "goAround", "Go-arounds" }, { "left", "Flights that left your airspace" }, { "storm", "Storms dealt with too late" }, { "loss", "Separation lost" } }
--- The lines of the summary: what it was, how often, and the points.
function Game:lines()
	local s, out = self.sim, {}
	local ground, tower = self.kind == "ground", self.kind == "tower"
	for _, l in LINES do
		local k, label = l[1], l[2]
		local v = s.score[k]
		if v.count > 0 or k == "landed" then
			if ground and k == "landed" then
				label = "Arrivals at their gate"
			elseif ground and k == "departed" then
				label = "Departures at their runway"
			elseif ground and k == "loss" then
				label = "Nose to nose"
			elseif tower and k == "departed" then
				label = "Departures"
			elseif tower and k == "loss" then
				label = "Runway rules broken"
			elseif k == "commands" then
				label = `Messages beyond {if self.kind == "radar" then s:get_freeMessages() else 6} per flight`
			end
			table.insert(out, { label, v.count, v.points })
		end
	end
	return out
end

return Game
