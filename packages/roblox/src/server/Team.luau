--!nocheck
-- The shift that everyone in the tower works together. Players sit down and pick one; the one with the most picks begins. From then on the
-- server keeps the time: it puts the messages of all desks in order, works the shift out for itself, and tells everyone how far it has got.
-- The players' devices work out the same from the same messages (see Team.luau there), so only the messages have to travel.
-- A crew that comes from the lobby has picked its first shift there. That one begins by itself as soon as everyone has arrived.
--
-- What everybody may know is kept in attributes, which reach late-comers by themselves:
--   on a player:  Desk (where they work), Pick ("cgk|4"), Rules, Speed (the pace they ask for), Solo (busy with a shift of their own), Away
--   on ATC.Crew:  Shift ("12|cgk|4|5|relaxed"), Next ("cgk|4|relaxed"), Ends (when it begins, in server time), Speed, Over, Waits

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local ATC = ReplicatedStorage:WaitForChild("ATC")
local rt = require(ATC.Sim.rt)
local sim = require(ATC.Sim.index)
local Places = require(ATC.Places)
local Words = require(ATC.Words)
local Check = require(script.Parent.Check)

local Team = {}

--- Seconds from the first pick until the shift begins, once everyone at a desk has picked, and when the crew changes to another shift.
local PICK_S, READY_S, CHANGE_S = 30, 5, 5
--- How long to wait for slow devices, without a sign of life from a player, and for someone to come back to a shift that they left paused.
local LOAD_S, AWAY_S, EMPTY_S = 25, 180, 120
--- How long to wait for a crew that is on its way from the lobby, all of it.
local ARRIVE_S = 60
--- How often the others hear how far the shift is, and how much of each frame it may be worked out in.
local SEND_S, STEP_S, THINK_S = 0.1, 0.008, 0.006
--- Messages a second from one player.
local MOST = 8
local SPEEDS = { [0] = true, [1] = true, [2] = true, [4] = true, [8] = true }
local USUAL = 2
Team.DESKS = sim.DESKS

--- folder: where the remotes are. done(people, shift): a shift was finished, by these: { { player, desk } }. record: what the lobby has written down
--- about the crew that comes here (see Record.luau). nil without a lobby.
function Team.new(folder: Folder, done: ({ { player: Player, desk: string } }, any) -> (), record)
	local state = Instance.new("Configuration")
	state.Name = "Crew"
	local function remote(class: string, name: string)
		local r = Instance.new(class)
		r.Name = name
		r.Parent = folder
		return r
	end
	local go, say, no, tell, follow, word = remote("RemoteEvent", "Go"), remote("RemoteEvent", "Say"), remote("RemoteEvent", "No"), remote("RemoteEvent", "Tell"), remote("RemoteFunction", "Follow"), remote("RemoteEvent", "Word")

	local serial, shift = 0, nil
	--- When the next shift begins, when the first pick for it was made, and since when everyone at a desk has picked.
	local ends: number?, first: number?, full: number? = nil, nil, nil
	--- For each player: when they picked, when their device last showed a sign of life, what they have sent, and which shift they are ready for.
	local known = {}
	local function of(player: Player)
		if not known[player] then
			known[player] = { seen = os.clock(), sent = {}, ready = 0, said = 0 }
		end
		return known[player]
	end
	for _, p in Players:GetPlayers() do
		of(p)
	end

	-- Who is there.
	--- Those who work together, or could: at a desk, with a sign of life, and not busy with a shift of their own.
	local function crew(): { Player }
		local out = {}
		for _, p in Players:GetPlayers() do
			if p:GetAttribute("Desk") and not p:GetAttribute("Solo") and not p:GetAttribute("Away") then
				table.insert(out, p)
			end
		end
		return out
	end
	--- Messages and changes of hands belong between two steps: they wait until one that is under way is done.
	local function between(run: () -> ())
		if shift.job then
			table.insert(shift.later, run)
		else
			run()
		end
	end
	local function staff()
		if not shift or not shift.crew or shift.crew.over then
			return
		end
		local on = {}
		for _, p in crew() do
			on[p:GetAttribute("Desk")] = true
		end
		for _, d in sim.DESKS do
			shift.crew:staff(d, on[d] == true)
		end
		-- Nobody at Radar: the server does it, as a player would.
		if on.radar then
			shift.auto, shift.thinks = nil, nil
		elseif not shift.auto then
			shift.auto = sim.AutoRadar.new(shift.crew.air, function(id: string, list)
				return shift.crew:command("radar", id, list)
			end, rt.breathe)
			shift.thinks = nil
		end
	end
	--- The slowest pace anyone at a desk asks for. Only someone alone may stop the time.
	local function pace()
		local list, slowest = crew(), nil
		for _, p in list do
			local v = p:GetAttribute("Speed")
			if v and (v > 0 or #list == 1) then
				slowest = math.min(slowest or 8, v)
			end
		end
		if #list > 0 then
			state:SetAttribute("Speed", slowest or USUAL)
		end
	end

	-- A shift.
	local function begin(place, id: string, realistic: boolean)
		serial += 1
		local seed = Places.crewed(place, id).seed
		shift = { serial = serial, place = place, id = id, realistic = realistic, seed = seed, owed = 0, told = 0, tick = -1, at = os.clock(), began = os.time(), empty = 0, later = {}, awaits = {}, key = `{place.id}-crew{id}-{if realistic then "realistic" else "relaxed"}` }
		local mine = shift
		mine.job = coroutine.create(function()
			mine.made = Places.crew(place, id, seed, realistic)
		end)
		ends, first, full = nil, nil, nil
		for _, p in Players:GetPlayers() do
			p:SetAttribute("Pick", nil)
			p:SetAttribute("Speed", nil)
		end
		state:SetAttribute("Next", nil)
		state:SetAttribute("Ends", nil)
		state:SetAttribute("Over", nil)
		state:SetAttribute("Waits", true)
		state:SetAttribute("Speed", USUAL)
		state:SetAttribute("Shift", `{serial}|{place.id}|{id}|{seed}|{if realistic then "realistic" else "relaxed"}`)
	end
	local function stop()
		shift = nil
		state:SetAttribute("Shift", nil)
		state:SetAttribute("Over", nil)
		state:SetAttribute("Waits", nil)
	end
	--- Everyone hears how far they may go, and what was said until then: ten times a second, or at once if something was said.
	local function send()
		local c, now = shift.crew, os.clock()
		local log, tick = c.playerLog, c:get_ticks()
		if shift.told == #log and not c.over and (shift.tick == tick or now - (shift.sent or 0) < SEND_S) then
			return
		end
		local fresh = table.move(log, shift.told + 1, #log, 1, {})
		go:FireAllClients(shift.serial, tick, shift.told, fresh)
		shift.told, shift.tick, shift.sent = #log, tick, now
	end
	local function finish()
		local c = shift.crew
		shift.finished = true
		send()
		state:SetAttribute("Over", c.over)
		if c.over ~= "complete" then
			return
		end
		local people = {}
		for _, p in Players:GetPlayers() do
			-- Whoever is at a desk now, or has done their part.
			local desk = p:GetAttribute("Desk")
			if desk and not p:GetAttribute("Solo") and not p:GetAttribute("Away") then
				table.insert(people, { player = p, desk = desk })
			elseif of(p).said >= 5 then
				table.insert(people, { player = p, desk = of(p).desk })
			end
		end
		task.spawn(done, people, shift)
	end

	--- Once a frame: goes on with the shift, for a few thousandths of a second at most.
	local function work(dt: number)
		local now = os.clock()
		if not shift.crew then
			if shift.job then
				if not rt.work(shift.job, STEP_S) then
					return
				end
				shift.job = nil
			end
			-- It begins when everyone at a desk is ready for it, and everyone who is still to come from the lobby.
			if now - shift.at < (if next(shift.awaits) then ARRIVE_S else LOAD_S) then
				for _, p in crew() do
					if of(p).ready < shift.serial then
						return
					end
				end
				for user in shift.awaits do
					local p = Players:GetPlayerByUserId(user)
					if not p or of(p).ready < shift.serial then
						return
					end
				end
			end
			for _, k in known do
				k.said, k.desk = 0, nil
			end
			shift.crew = shift.made
			state:SetAttribute("Waits", nil)
			staff()
			return
		end
		local c = shift.crew
		if c.over then
			if not shift.finished then
				finish()
			end
			return
		end
		shift.owed = math.min(shift.owed + dt * (state:GetAttribute("Speed") or USUAL) / sim.TICK, 40)
		local until_ = now + STEP_S
		while true do
			if not shift.job then
				if shift.owed < 1 or c.over or os.clock() > until_ then
					break
				end
				shift.owed -= 1
				shift.job = coroutine.create(function()
					c:step()
				end)
			end
			if not rt.work(shift.job, math.max(0.001, until_ - os.clock())) then
				return -- in the middle of a step nothing can be said
			end
			shift.job = nil
			local waiting = shift.later
			shift.later = {}
			for _, run in waiting do
				run()
			end
			if shift.auto and c:get_ticks() % 4 == 0 then
				shift.auto:act()
			end
		end
		if c.over then
			finish()
			return
		end
		send()
		if shift.auto then
			local auto = shift.auto
			if not shift.thinks then
				shift.thinks = coroutine.create(function()
					while true do
						auto:think()
						coroutine.yield()
					end
				end)
			end
			rt.work(shift.thinks, THINK_S)
		end
	end

	-- Picking one.
	local function split(s: string): (any, string)
		local at = string.split(s, "|")
		return Places.find(at[1]), at[2]
	end
	--- The pick with the most votes, and among those the one that was made first; and the rules most of those want who picked it.
	local function winner(list: { Player }): (string?, number, boolean, number)
		local votes, since, all = {}, {}, 0
		for _, p in list do
			local pick = p:GetAttribute("Pick")
			if pick then
				all += 1
				votes[pick] = (votes[pick] or 0) + 1
				since[pick] = math.min(since[pick] or math.huge, of(p).at or 0)
			end
		end
		local best = nil
		for pick, n in votes do
			if not best or n > votes[best] or n == votes[best] and since[pick] < since[best] then
				best = pick
			end
		end
		local strict = 0
		for _, p in list do
			if best and p:GetAttribute("Pick") == best then
				strict += if p:GetAttribute("Rules") == "realistic" then 1 else -1
			end
		end
		return best, if best then votes[best] else 0, strict > 0, all
	end
	local function choose()
		local list = crew()
		local best, votes, realistic, all = winner(list)
		local now = workspace:GetServerTimeNow()
		local running = shift ~= nil and not (shift.crew and shift.crew.over)
		if not best or running and votes * 2 <= #list then
			ends, first, full = nil, nil, nil -- while a shift goes on, only more than half of the crew can change to another one
		elseif running then
			ends = ends or now + (if #list == 1 then 0 else CHANGE_S)
		else
			-- Whoever sits down in the last seconds still gets the rest of the time to pick.
			first = first or now
			full = if all == #list then full or now else nil
			ends = math.min(first + PICK_S, if full then full + (if #list == 1 then 0 else READY_S) else math.huge)
		end
		state:SetAttribute("Next", if best then `{best}|{if realistic then "realistic" else "relaxed"}` else nil)
		state:SetAttribute("Ends", ends)
		if ends and now >= ends then
			local place, id = split(best)
			begin(place, id, realistic)
		end
	end

	-- What players do.
	local function changed()
		if shift then
			between(staff)
		end
		pace()
		choose()
	end
	local ACTS = {
		--- Sits down at a desk, or stands up.
		desk = function(player: Player, v)
			if v ~= nil and not table.find(sim.DESKS, v) then
				return
			end
			player:SetAttribute("Desk", v)
			if v == nil then
				player:SetAttribute("Pick", nil)
				player:SetAttribute("Speed", nil)
			end
		end,
		--- Begins a shift of their own, or is done with it.
		solo = function(player: Player, v)
			player:SetAttribute("Solo", if v == true then true else nil)
			if v == true then
				player:SetAttribute("Pick", nil)
			end
		end,
		pick = function(player: Player, v)
			if v == nil then
				player:SetAttribute("Pick", nil)
			elseif type(v) == "string" and #v < 20 and player:GetAttribute("Desk") then
				local place, id = split(v)
				if v == `{place.id}|{id}` and place.crew[id] and player:GetAttribute("Pick") ~= v then
					of(player).at = os.clock()
					player:SetAttribute("Pick", v)
				end
			end
		end,
		speed = function(player: Player, v)
			if type(v) == "number" and SPEEDS[v] then
				player:SetAttribute("Speed", v)
			end
		end,
		ready = function(player: Player, v)
			if type(v) == "number" and v == v then
				of(player).ready = v
			end
		end,
		--- The intercom: one of the fixed phrases, perhaps about an aircraft, to everyone at a desk.
		word = function(player: Player, v)
			local mine, now, desk = of(player), os.clock(), player:GetAttribute("Desk")
			if type(v) ~= "table" or type(v.n) ~= "number" or not desk or not shift or not shift.crew or now - (mine.word or 0) < 1 then
				return
			end
			local id = if type(v.id) == "string" and (shift.crew.air:find(v.id) or shift.crew.field:find(v.id)) then v.id else nil
			if Words.say(desk, v.n, id) then
				mine.word = now
				word:FireAllClients(player, desk, v.n, id)
			end
		end,
		here = function() end,
	}
	tell.OnServerEvent:Connect(function(player: Player, what, v)
		local act, mine = ACTS[what], of(player)
		mine.seen = os.clock()
		if act then
			player:SetAttribute("Away", nil)
			act(player, v)
			changed()
		end
	end)
	say.OnServerEvent:Connect(function(player: Player, id, instructions)
		local mine, now, desk = of(player), os.clock(), player:GetAttribute("Desk")
		mine.seen = now
		while mine.sent[1] and now - mine.sent[1] > 1 do
			table.remove(mine.sent, 1)
		end
		if #mine.sent >= MOST or not shift or not shift.crew or not desk or player:GetAttribute("Solo") or type(id) ~= "string" or #id > 12 then
			return
		end
		table.insert(mine.sent, now)
		if player:GetAttribute("Away") then
			player:SetAttribute("Away", nil)
			changed()
		end
		local list = Check.message(shift.place, desk, instructions)
		if not list then
			return
		end
		local to = shift
		between(function()
			local why = to.crew:command(desk, id, list)
			if why then
				no:FireClient(player, desk, why)
			elseif shift == to then
				mine.said += 1
				mine.desk = desk
				send()
			end
		end)
	end)
	--- For someone who has just come in, or has missed something: everything that was said so far.
	follow.OnServerInvoke = function()
		if not shift or not shift.crew then
			return nil
		end
		return shift.serial, shift.tick, table.move(shift.crew.playerLog, 1, shift.told, 1, {})
	end
	Players.PlayerRemoving:Connect(function(player: Player)
		known[player] = nil
		if shift then
			shift.awaits[player.UserId] = nil
		end
		task.defer(changed)
	end)

	RunService.Heartbeat:Connect(function(dt: number)
		if not shift then
			return
		end
		local ok, err = xpcall(work, debug.traceback, dt)
		if not ok then
			-- It cannot go on from the middle of a step. Everyone may pick another one.
			warn(`The crew's shift had to stop: {err}`)
			stop()
		end
	end)
	task.spawn(function()
		while true do
			task.wait(0.5)
			local now, anyone = os.clock(), false
			for _, p in Players:GetPlayers() do
				if p:GetAttribute("Desk") then
					if now - of(p).seen > AWAY_S and not p:GetAttribute("Away") then
						p:SetAttribute("Away", true)
						changed()
					end
					anyone = anyone or not p:GetAttribute("Away") and not p:GetAttribute("Solo")
				end
			end
			if shift then
				-- Without anyone at a desk it goes on by itself to its end, and then stays, so that the screens can show how it went until
				-- the next one. Only one that stands still would never get there.
				local still = shift.crew and not shift.crew.over and state:GetAttribute("Speed") == 0
				shift.empty = if anyone or not still then 0 else shift.empty + 0.5
				if shift.empty > EMPTY_S then
					stop()
				end
			end
			if ends then
				choose()
			end
		end
	end)
	local place = record and Places.find(record.place)
	if place and Places.crewed(place, record.id) then
		begin(place, record.id, record.realistic == true)
		for _, c in record.crew do
			shift.awaits[c.user] = true
		end
	end
	state.Parent = ATC
	return { state = state, current = function()
		return shift
	end }
end

return Team
