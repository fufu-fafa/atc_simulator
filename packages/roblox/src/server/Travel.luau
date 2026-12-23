--!nocheck
-- The way between the lobby and the towers, which are two places of one experience. Those who go together go in one call, so that they arrive in
-- the same server.

local AssetService = game:GetService("AssetService")
local Players = game:GetService("Players")
local TeleportService = game:GetService("TeleportService")

local Travel = {}
--- How often a trip is tried, and the seconds in between. FLOOD_S: when Roblox says that there have been too many.
local TRIES, WAIT_S, FLOOD_S = 4, 1.5, 15
--- Everyone on the way: how often it may still be tried, and what happens if it does not work at all.
local going = {}

--- The place of this experience with this word in its name. If there is only one other place, that is the one, whatever it is called. So its
--- number does not have to be written down anywhere, and a copy of the experience for tests finds its own.
function Travel.find(word: string): number?
	local found, others = nil, {}
	local ok, err = pcall(function()
		local pages = AssetService:GetGamePlacesAsync()
		while true do
			for _, p in pages:GetCurrentPage() do
				if p.PlaceId ~= game.PlaceId then
					table.insert(others, p.PlaceId)
					if not found and string.find(string.lower(p.Name), word, 1, true) then
						found = p.PlaceId
					end
				end
			end
			if pages.IsFinished then
				break
			end
			pages:AdvanceToNextPageAsync()
		end
	end)
	if not ok then
		warn(`The places of this experience cannot be listed: {err}`)
	end
	return found or (if #others == 1 then others[1] else nil)
end

local function send(place: number, players: { Player }, options: TeleportOptions): (boolean, any)
	return pcall(function()
		TeleportService:TeleportAsync(place, players, options)
	end)
end

--- Returns whether they are on their way. way: server (the number of a reserved one; without it any that is open to all), data (only to be shown
--- on arrival, since it passes through the players' devices), lost(player): this one could not be taken along after all.
function Travel.go(players: { Player }, place: number, way): boolean
	local options = Instance.new("TeleportOptions")
	if way.server then
		options.ReservedServerId = way.server
	end
	options:SetTeleportData(way.data)
	local err
	for i = 1, TRIES do
		local here = {}
		for _, p in players do
			if p.Parent == Players then
				table.insert(here, p)
				going[p] = { left = TRIES - 1, lost = way.lost }
			end
		end
		if #here == 0 then
			return true
		end
		local ok
		ok, err = send(place, here, options)
		if ok then
			return true
		end
		for _, p in here do
			going[p] = nil
		end
		if i < TRIES then
			task.wait(WAIT_S * i)
		end
	end
	warn(`A trip to place {place} did not work: {err}`)
	return false
end

-- It can still fail at the last moment, for one of them alone. Then this one is sent after the others, to the same server.
TeleportService.TeleportInitFailed:Connect(function(player: Player, result: Enum.TeleportResult, message: string, place: number, options: TeleportOptions)
	local g = going[player]
	if not g or result == Enum.TeleportResult.IsTeleporting then
		return
	end
	while g.left > 0 and player.Parent == Players do
		g.left -= 1
		task.wait(if result == Enum.TeleportResult.Flooded then FLOOD_S else WAIT_S)
		if player.Parent == Players and send(place, { player }, options) then
			return -- if that fails as well, this is called again
		end
	end
	if going[player] == g then
		going[player] = nil
		warn(`{player.Name} could not be taken along: {message}`)
		g.lost(player)
	end
end)
Players.PlayerRemoving:Connect(function(player: Player)
	going[player] = nil
end)

return Travel
