--!nocheck
-- The shift that everyone in the tower works together, as this player's device sees it. The server keeps the time and puts the messages of all
-- desks in order (see Team.luau there). This works the same shift out from them, step by step, never further than the server has got.
-- Each desk looks at it through a post: the same functions as a shift of one's own (Game.luau), but with its own frequency, points and selection.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local rt = require(ATC.Sim.rt)
local sim = require(ATC.Sim.index)
local Places = require(ATC.Places)
local Game = require(script.Parent.Game)

local TICK, NM_M = sim.TICK, sim.NM_M
local SWEEP = 4 / TICK -- steps between two turns of the radar
local LEAD = 45 -- seconds of the run-up to a moment in a replay
local player = Players.LocalPlayer

local Team = {}
Team.__index = Team
Team.NAMES = { radar = "Radar", tower = "Tower", ground = "Ground" }

-- One desk.
local Post = setmetatable({}, { __index = Game })
Post.__index = function(self, k)
	local v = Post[k]
	if v ~= nil then
		return v
	end
	return rawget(self, "team")[k]
end

local function call(self, name: string, ...)
	local f = self.on[name]
	if f then
		f(...)
	end
end

--- board: the Configuration in which the server says which shift goes on. remotes: how to talk to it.
function Team.new(board: Configuration, remotes: Folder)
	local self = setmetatable({ team = true, quiet = false, board = board, remotes = remotes, serial = 0, speed = 0, shown = 0, latest = 0, known = 0, entries = {}, of = 0, frames = {}, trails = {}, names = {}, version = 0, on = {} }, Team)
	self.posts = {}
	for _, desk in sim.DESKS do
		self.posts[desk] = setmetatable({ team = self, desk = desk, kind = desk, draft = {}, no = "" }, Post)
	end
	remotes:WaitForChild("Go").OnClientEvent:Connect(function(...)
		self:hear(...)
	end)
	remotes:WaitForChild("No").OnClientEvent:Connect(function(desk: string, why: string)
		self.posts[desk].no = why
	end)
	return self
end

--- What the server says goes on now: { serial, place, id, seed, realistic }, or nil.
function Team:now()
	local s = self.board:GetAttribute("Shift")
	if not s then
		return nil
	end
	local v = string.split(s, "|")
	return { serial = tonumber(v[1]), place = Places.find(v[2]), id = v[3], seed = tonumber(v[4]), realistic = v[5] == "realistic" }
end
--- The names at a desk now. Those who are away or busy with a shift of their own do not count.
function Team.who(desk: string): { string }
	local out = {}
	for _, p in Players:GetPlayers() do
		if p:GetAttribute("Desk") == desk and not p:GetAttribute("Solo") and not p:GetAttribute("Away") then
			table.insert(out, p.DisplayName)
		end
	end
	return out
end
function Team:tell(what: string, v)
	self.remotes.Tell:FireServer(what, v)
end

-- What the server says while the shift goes on: how far everyone may go, and the messages up to there. from: how many came before these.
function Team:hear(serial: number, tick: number, from: number, fresh)
	if serial < self.of then
		return
	end
	self:turn(serial)
	if from > #self.entries then
		self:ask()
		return
	end
	for i, e in fresh do
		self.entries[from + i] = e
	end
	self.known = math.max(self.known, tick)
end
--- What is known so far belongs to one shift. With the next one it begins at nothing.
function Team:turn(serial: number)
	if serial > self.of then
		self.of, self.entries, self.known = serial, {}, 0
	end
end
--- Someone who came in later, or missed something, gets everything that has been said.
function Team:ask()
	if self.asking then
		return
	end
	self.asking = true
	task.spawn(function()
		local ok, serial, tick, all = pcall(function()
			return self.remotes.Follow:InvokeServer()
		end)
		self.asking = false
		if ok and serial then
			self:hear(serial, tick, 0, all)
		end
	end)
end

-- Beginning, and going on.

--- Works on the shift that goes on now, from its beginning.
function Team:begin()
	local now = self:now()
	if not now then
		return
	end
	self.serial, self.place, self.id, self.seed, self.realistic, self.replay = now.serial, now.place, now.id, now.seed, now.realistic, nil
	self.data, self.extra = Places.crewed(now.place, now.id)
	self.names = { radar = {}, tower = {}, ground = {} }
	self:turn(now.serial)
	if #self.entries == 0 then
		self:ask()
	end
	self:make(nil, function()
		self:tell("ready", now.serial)
		call(self, "start")
	end)
end
--- Puts the simulation together, up to a step if one is given, or as far as the server has got.
function Team:make(upTo: number?, after: () -> ())
	self.crew, self.frames, self.trails, self.shown, self.latest, self.at, self.finished = nil, {}, {}, 0, 0, 1, false
	for _, p in self.posts do
		p.selected, p.draft, p.no, p.sim, p.taxi, p.data = nil, {}, "", nil, nil, self.data
	end
	self.loading = { text = if self.place.net then "Getting the shift ready" else `Opening {self.place.airport.data.name}`, part = 0 }
	self.version += 1
	call(self, "loading")
	local made
	self.job = coroutine.create(function()
		made = Places.crew(self.place, self.id, self.seed, self.realistic)
		local far = upTo or self.known
		if not upTo and far > 40 then -- they have been at it for a while
			self.loading.text = "Catching up with the others"
		end
		while made:get_ticks() < (upTo or self.known) and not made.over do
			self:step(made)
			if made:get_ticks() % 40 == 0 then
				self.loading.part = made:get_ticks() / math.max(1, upTo or self.known)
			end
			rt.breathe()
		end
	end)
	self.after = function()
		self.crew, self.loading = made, nil
		if #self.frames == 0 then
			self:snapshot(made)
		end
		self.shown = self.latest
		self:bind()
		after()
	end
end

--- What one desk sees of the simulation: everything as it is, but its own frequency and points, and the end of the whole shift.
local function seen(crew, desk: string)
	local whole = if desk == "radar" then crew.air else crew.field
	local own = {
		log = function()
			return crew:log(desk)
		end,
		score = function()
			return crew:score(desk)
		end,
		losses = function()
			return crew:losses(desk)
		end,
		over = function()
			return crew.over
		end,
		playerLog = function()
			return crew.playerLog
		end,
	}
	local ways = {
		get_total = function()
			return crew:get_total()
		end,
		get_moments = function()
			return crew:moments(desk)
		end,
	}
	return setmetatable({ crew = crew }, {
		__index = function(_, k)
			if own[k] then
				return own[k]()
			elseif ways[k] then
				return ways[k]
			end
			local v = whole[k]
			if type(v) == "function" then
				ways[k] = function(_, ...)
					return v(whole, ...)
				end
				return ways[k]
			end
			return v
		end,
	})
end
function Team:bind()
	local c = self.crew
	for desk, p in self.posts do
		p.sim, p.taxi, p.data = seen(c, desk), c.field, if desk == "radar" then c.data else c.field.data
	end
end

--- One step, with what was said before it.
function Team:step(crew)
	local list, tick = if self.replay then self.replay.of.playerLog else self.entries, crew:get_ticks()
	while list[self.at] and list[self.at].tick <= tick do
		crew:replay(list[self.at])
		self.at += 1
	end
	local n = #crew.air.flights
	crew:step()
	if crew:get_ticks() % SWEEP == 0 or #crew.air.flights > n then
		self:sweep(crew)
	end
	self:snapshot(crew)
end
function Team:sweep(crew)
	local air, now = crew.air, crew:get_time()
	for _, f in air.flights do
		local a = f.a
		local list = self.trails[a.callsign]
		if not list then
			list = {}
			self.trails[a.callsign] = list
		end
		table.insert(list, { pos = { x = a.pos.x, y = a.pos.y }, alt = a.altitude, along = air:frame(f).along, time = now, heading = a.heading })
	end
	for id in self.trails do
		if not air:find(id) then
			self.trails[id] = nil
		end
	end
end

local FLYING = { vectors = true, localizer = true, glide = true, flare = true }
--- Where everyone is after this step, for the view from the window. The same aircraft goes from desk to desk, so it is known by itself.
function Team:snapshot(crew)
	local by, ends = {}, self.place.airport.ends
	local function add(a, runway: string?, note: string?, mover)
		local e = runway and ends[runway]
		local high = FLYING[a.phase]
		by[a] = {
			id = a.callsign, kind = a.perf.type, perf = a.perf, x = a.pos.x * NM_M, y = a.pos.y * NM_M, up = if high then math.max(0, a.altitude - (if e then e.elevationFt else 0)) else 0,
			heading = a.heading, bank = if high then a.bank else 0, vs = if high then a.vs else 0, fast = a.groundSpeed, air = high, phase = a.phase, note = note,
			push = mover ~= nil and mover.path.cusp ~= nil and mover.s <= mover.path.cusp,
		}
	end
	for _, f in crew.air.flights do
		add(f.a, f.a.cleared.approach or (f.a.missed and f.a.missed.runway) or f.runway)
	end
	for _, f in crew.field.flights do
		if not by[f.a] or not FLYING[f.a.phase] then
			add(f.a, f.plan.runway, f.stage, f.mover)
		end
	end
	self.latest = crew:get_time()
	table.insert(self.frames, { t = self.latest, by = by })
	while self.frames[3] and self.frames[2].t < self.shown - 0.01 do
		table.remove(self.frames, 1)
	end
end
Team.moment = Game.moment
Team.time = function(self): number
	return if self.crew then self.crew:get_time() else 0
end
function Team:busy(): boolean
	return self.job ~= nil
end
--- Finishes a step that is under way, so that something can be asked in between.
function Team:settle()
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

--- Once a frame. budget: how many seconds of computing it may take.
function Team:update(dt: number, budget: number)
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
	local c = self.crew
	if not c then
		return
	end
	local again = self.replay
	if not again then
		self.speed = self.board:GetAttribute("Speed") or 2
		-- What is shown follows a little behind, so that neither the network nor a heavy step is seen outside the window.
		local behind, want = self.latest - self.shown, 0.25 + 0.5 * self.speed
		if behind > 5 + 12 * self.speed then
			self.shown = self.latest - want
		elseif self.speed > 0 or c.over then
			local pace = math.max(1, self.speed)
			self.shown = math.min(self.latest, self.shown + dt * pace * math.clamp(1 + (behind - want) / (1.5 * pace), if c.over then 1 else 0, 2.5))
		end
	elseif self.speed > 0 or c.over then
		self.shown = math.min(self.shown + dt * math.max(1, self.speed), self.latest)
	end
	-- Far behind the others, there is more to do in each frame.
	if not again and self.known - c:get_ticks() > 12 * math.max(1, self.speed) then
		budget *= 2
	end
	while not c.over and (if again then self.speed > 0 and c:get_time() < self.shown + 0.5 * self.speed else self.of == self.serial and c:get_ticks() < self.known) do
		self.job = coroutine.create(function()
			self:step(c)
			for _, p in self.posts do
				if p.selected and not p.sim:find(p.selected) then
					p:select(nil)
				end
			end
			if again and not again.reached and c:get_time() >= again.moments[again.i].time then
				self:reach()
			end
		end)
		if not rt.work(self.job, math.max(0.001, budget - (os.clock() - t0))) then
			return
		end
		self.job = nil
		if self.crew ~= c or os.clock() - t0 > budget then
			break
		end
	end
	if self.crew == c and c.over and not self.finished and self.shown >= self.latest - 0.01 then
		self.finished = true
		if again then
			self:reach()
		else
			call(self, "finish")
		end
	end
end
--- How many steps this device is behind the server.
function Team:late(): number
	return if self.crew and not self.replay and not self.crew.over and self.of == self.serial then self.known - self.crew:get_ticks() else 0
end
--- Once a second: who has worked where, for the summary, and whether this device keeps up.
function Team:roll()
	if not self.crew or self.crew.over or self.replay then
		return
	end
	for _, desk in sim.DESKS do
		for _, name in Team.who(desk) do
			if not table.find(self.names[desk], name) then
				table.insert(self.names[desk], name)
			end
		end
	end
	-- More than ten seconds behind and not catching up for a while: then this player needs a slower pace.
	local late = self:late()
	self.slow = if late > 40 * self.speed and late >= (self.wasLate or 0) and self.speed > 1 and player:GetAttribute("Desk") then (self.slow or 0) + 1 else 0
	self.wasLate = late
	if self.slow >= 8 then
		self.slow = 0
		self:tell("speed", self.speed // 2)
		call(self, "slowed", self.speed, self.speed // 2)
	end
end
--- The shift is no longer there.
function Team:stop()
	self.job, self.after, self.loading, self.crew, self.replay = nil, nil, nil, nil, nil
	self.serial = 0
	for _, p in self.posts do
		p.sim, p.selected = nil, nil
	end
end

-- Watching it again, on this device alone.
function Team:again(desk: string, moments, i: number)
	local m, was = moments[i], self.replay
	self.replay = { of = if was then was.of else self.crew, frames = if was then was.frames else self.frames, trails = if was then was.trails else self.trails, moments = moments, i = i, reached = false }
	self:make(math.max(1, math.floor((m.time - LEAD) / TICK + 0.5)), function()
		self.speed = 2
		self.posts[desk]:select(m.a)
		call(self, "start")
		call(self, "replay")
	end)
end
function Team:reach()
	if self.replay and not self.replay.reached then
		self.replay.reached = true
		self.speed = 0
		call(self, "replay")
	end
end
function Team:endReplay()
	local r = self.replay
	if not r then
		return
	end
	self.job, self.after, self.loading, self.replay = nil, nil, nil, nil
	self.crew, self.frames, self.trails = r.of, r.frames, r.trails
	self.latest = self.crew:get_time()
	self.shown, self.finished = self.latest, true
	self.version += 1
	for _, p in self.posts do
		p.selected, p.draft = nil, {}
	end
	self:bind()
	call(self, "start")
	call(self, "finish")
end

-- What a post does differently from a shift of one's own.
function Post:busy(): boolean
	return self.team:busy()
end
function Post:time(): number
	return self.team:time()
end
function Post:settle()
	self.team:settle()
end
function Post:moment()
	return self.team:moment()
end
--- Sends a message to the server, which puts it in order with those of the other desks. Returns whether it went out; if not, `no` says why.
function Post:tell(id: string, list): boolean
	local team = self.team
	if team.replay then
		self.no = "This is a replay. Choose Back to summary."
		return false
	end
	if not team.crew then
		return false
	end
	team:settle()
	local why = team.crew:refuses(self.desk, id, list)
	self.no = why or ""
	if why then
		return false
	end
	team.remotes.Say:FireServer(id, list)
	call(self, "said", id, list)
	return true
end
function Post:setSpeed(v: number)
	local team = self.team
	if team.replay then
		team.speed = v
	else
		team:tell("speed", v)
	end
end
--- Together nobody goes faster than eight times, and only someone who works alone can stop the time.
function Post:allows(v: number): boolean
	if self.team.replay then
		return true
	elseif not player:GetAttribute("Desk") then
		return false -- those who only walk around have no say in it
	elseif v == 0 then
		local n = 0
		for _, desk in sim.DESKS do
			n += #Team.who(desk)
		end
		return n < 2
	end
	return v <= 8
end
--- The pace this player has asked for, where the others hold it back.
function Post:wished(): number?
	return if self.team.replay then nil else player:GetAttribute("Speed")
end
function Post:watch(_, moments, i: number)
	self.team:again(self.desk, moments, i)
end
function Post:endReplay()
	self.team:endReplay()
end
function Post:follow() end
function Post:wind()
	return self.team.crew.air:get_wind().surface
end
--- This desk's own part of the points.
function Post:mine(): number
	return self.team.crew:points(self.desk)
end
--- How far everyone is together: how many are down and away, whoever did it.
function Post:progress(): string
	local team = self.team
	local c = team.crew
	local up, out, coming, going = 0, 0, 0, 0
	for _, f in c.air.flights do
		if f.exit then
			out += 1
		else
			up += 1
		end
	end
	for _, f in c.field.flights do
		if f.stage ~= "final" and f.stage ~= "around" and f.stage ~= "rolling" and f.stage ~= "airborne" then
			if f.plan.arriving then
				coming += 1
			else
				going += 1
			end
		end
	end
	local p = c.planned
	local down, off = p.arrivals - c.air:get_waiting() - up, p.departures - c.field:get_waiting() - going
	local words
	if self.desk == "ground" then
		words = `{down - coming} of {p.arrivals} at the gate, {off} of {p.departures} in the air`
	elseif self.desk == "tower" then
		words = `{down} of {p.arrivals} landed, {off} of {p.departures} in the air`
	else
		words = `{down} of {p.arrivals} landed, {off - out} of {p.departures} departed`
	end
	local lost = c:losses(self.desk)
	if #lost > 0 then
		words ..= `, {#lost}{if self.team.realistic then " of 3" else ""} {if self.desk == "ground" then "jams" elseif self.desk == "tower" then "rules broken" else "conflicts"}`
	end
	return words
end
--- Who else is at work, and who asks for another pace.
function Post:others(): string
	local out = {}
	for _, desk in sim.DESKS do
		if desk ~= self.desk then
			local names = Team.who(desk)
			table.insert(out, `{Team.NAMES[desk]}: {if #names > 0 then table.concat(names, ", ") else "automatic"}`)
		end
	end
	return table.concat(out, "  ·  ")
end
--- The slowest pace that someone else at a desk has asked for, and who it was.
function Post:slower(): (number?, string?)
	local v, who = nil, nil
	for _, p in Players:GetPlayers() do
		local s = p:GetAttribute("Speed")
		if p ~= player and s and s > 0 and p:GetAttribute("Desk") and not p:GetAttribute("Solo") and not p:GetAttribute("Away") and (not v or s < v) then
			v, who = s, p.DisplayName
		end
	end
	return v, who
end

local WORDS = {
	radar = { landed = "Arrivals brought in to land", departed = "Departures handed to Control", loss = "Separation lost" },
	tower = { landed = "Landings", departed = "Take-offs", loss = "Runway rules broken" },
	ground = { landed = "Arrivals at their gate", departed = "Departures at their runway", loss = "Nose to nose" },
}
local KINDS = { { "landed" }, { "departed" }, { "tight", "Gaps close to the minimum" }, { "delay", "Late flights" }, { "commands", "Messages beyond the free ones" }, { "goAround", "Go-arounds" }, { "left", "Flights that left your airspace" }, { "storm", "Storms dealt with too late" }, { "loss" } }
--- The lines of the summary for this desk.
function Post:lines()
	local out, score = {}, self.team.crew:score(self.desk)
	for _, k in KINDS do
		local v = score[k[1]]
		if v.count > 0 then
			table.insert(out, { k[2] or WORDS[self.desk][k[1]], v.count, v.points })
		end
	end
	return out
end

return Team
