--!nocheck
-- Tells the lobby what this tower has to offer: a shift that is going on, with a desk that runs by itself (see Running.luau). The host decides
-- whether others can join at all.

local Players = game:GetService("Players")
local Running = require(script.Parent.Running)

local Offer = {}
--- How often it is looked whether something has changed, and after how long the entry is renewed even if nothing has.
local LOOK_S, RENEW_S = 1, 20
--- When so much of a shift is done, it is not worth joining any more.
local LATE = 0.75

--- How much of a shift is done: 0 when it begins, 1 when everyone is down or away.
local function done(crew): number
	local open, planned = crew.air:get_waiting() + crew.field:get_waiting(), crew.planned.arrivals + crew.planned.departures
	for _, f in crew.air.flights do
		if not f.exit then
			open += 1
		end
	end
	for _, f in crew.field.flights do
		if not f.plan.arriving and f.stage ~= "rolling" and f.stage ~= "airborne" then
			open += 1
		end
	end
	return if planned > 0 then 1 - open / planned else 1
end

--- server: the number of this one. board: ATC.Crew. current(): the shift that is going on. removed: those who have been voted out, by their numbers.
--- posts: the desks of those who are here but not at work yet, in the same way.
function Offer.new(server: string, board: Configuration, current: () -> any, removed: { [number]: boolean }, posts: { [number]: any })
	--- What there is, nil for nothing. As long as the crew is not complete, the desks of those who are missing are not free either.
	local function look()
		local shift = current()
		local crew = shift and shift.crew
		local players = Players:GetPlayers()
		if board:GetAttribute("Access") ~= "open" or board:GetAttribute("Waits") or not crew or crew.over or #players == 0 or done(crew) > LATE then
			return nil
		end
		local desks, out = { radar = 0, tower = 0, ground = 0 }, {}
		for _, p in players do
			local desk = p:GetAttribute("Desk") or posts[p.UserId]
			if desks[desk] and not p:GetAttribute("Away") and not p:GetAttribute("Solo") then
				desks[desk] += 1
			end
		end
		for user in removed do
			table.insert(out, user)
		end
		return { place = shift.place.id, id = shift.id, realistic = shift.realistic, began = shift.began, desks = desks, crew = #players, removed = out }
	end
	--- Until it is known where this one is to work, the desk has to stay held in the list.
	local function here(user: number): boolean
		return Players:GetPlayerByUserId(user) ~= nil and posts[user] ~= nil
	end

	local last, told, at = nil, nil, 0
	local function say()
		local entry = look()
		local key = entry and `{entry.began} {entry.crew} {entry.desks.radar} {entry.desks.tower} {entry.desks.ground} {#entry.removed}`
		if key == told and (not key or os.clock() - at < RENEW_S) then
			return
		end
		told, at = key, os.clock()
		if entry then
			last = entry
		else
			last.closed = true -- it stays a little for those who are on the way
		end
		Running.tell(server, last, here)
	end
	task.spawn(function()
		while true do
			task.wait(LOOK_S)
			say()
		end
	end)
	game:BindToClose(function()
		if last and not last.closed then
			last.closed = true
			Running.tell(server, last, here)
		end
	end)
end

return Offer
