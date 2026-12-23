--!nocheck
-- The way from the lobby to a tower: to one of their own, for a crew that works a shift or one player who takes a lesson, or to one where others are
-- at work already. What a tower has to know about its crew is written down before they leave (see Record.luau).

local HttpService = game:GetService("HttpService")

local Record = require(script.Parent.Record)
local Travel = require(script.Parent.Travel)

local Towers = {}
--- After so many seconds, those who are still here have been left behind.
local STUCK_S = 45
local tower: number? = nil

local MISSED, NOWHERE = "The trip to the tower did not work.", "There is no way to the tower from here. It has to be a place of the same experience."
--- Which place the tower is. nil if there is none.
local function find(): number?
	tower = tower or Travel.find("tower")
	return tower
end

--- To the tower with this number, where others may be at work already. They go in one call. lost(why, again): someone is still here, and whether it is
--- worth another try. It is called once at most.
function Towers.join(players: { Player }, server: string, lost: (string, boolean) -> ())
	local over = false
	local function left()
		if not over then
			over = true
			lost(if tower then MISSED else NOWHERE, tower ~= nil)
		end
	end
	if find() and Travel.go(players, tower, { server = server, data = { server = server }, lost = left }) then
		task.delay(STUCK_S, left)
	else
		left()
	end
end
--- To one of their own, which reads the record when it starts.
function Towers.go(players: { Player }, record, lost: (string, boolean) -> ())
	local server = HttpService:GenerateGUID(false)
	record.lobby = game.PlaceId
	if not find() then
		lost(NOWHERE, false)
	elseif not Record.write(server, record) then
		lost(MISSED, true)
	else
		Towers.join(players, server, lost)
	end
end

return Towers
