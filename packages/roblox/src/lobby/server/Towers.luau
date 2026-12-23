--!nocheck
-- The way from the lobby to a tower. Whoever goes there has it to themselves: a crew that works a shift, or one player who takes a lesson. What the
-- tower has to know about them is written down before they leave (see Record.luau).

local HttpService = game:GetService("HttpService")

local Record = require(script.Parent.Record)
local Travel = require(script.Parent.Travel)

local Towers = {}
--- After so many seconds, those who are still here have been left behind.
local STUCK_S = 45
local tower: number? = nil

--- They go in one call, and arrive in the same tower. lost(why, again): someone is still here, and whether it is worth another try. It is called
--- once at most.
function Towers.go(players: { Player }, record, lost: (string, boolean) -> ())
	local server, over = HttpService:GenerateGUID(false), false
	record.lobby = game.PlaceId
	local function left()
		if over then
			return
		end
		over = true
		if tower then
			lost("The trip to the tower did not work.", true)
		else
			lost("There is no way to the tower from here. It has to be a place of the same experience.", false)
		end
	end
	tower = tower or Travel.find("tower")
	if tower and Record.write(server, record) and Travel.go(players, tower, { server = server, data = { server = server }, lost = left }) then
		task.delay(STUCK_S, left)
	else
		left()
	end
end

return Towers
