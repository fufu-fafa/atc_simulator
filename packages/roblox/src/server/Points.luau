--!nocheck
-- The points of a whole career, from which a player's rank comes (see Ranks.luau). There is one number for each player in an ordered data store, so
-- that Roblox's own list of players can show who has the most, of all and among one's friends. That has to be turned on once (see the README).
--
-- What everybody may know is on the player:  Points, as an attribute and in leaderstats, where Roblox's list looks for it

local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")

local Points = {}
--- How often saving is tried, and the seconds before the next try, twice as many each time.
local TRIES, WAIT_S = 4, 2

local store = nil
do
	local ok, got = pcall(function()
		return DataStoreService:GetOrderedDataStore("Points")
	end)
	store = if ok then got else nil
end
local function key(player: Player): string
	return `User_{player.UserId}`
end
local function show(player: Player, points: number)
	player:SetAttribute("Points", points)
	player.leaderstats.Points.Value = points
end

local function meet(player: Player)
	local stats, value = Instance.new("Folder"), Instance.new("IntValue")
	stats.Name, value.Name = "leaderstats", "Points"
	value.Parent = stats
	stats.Parent = player
	local ok, got = pcall(function()
		return store:GetAsync(key(player))
	end)
	if ok and not got then
		-- Everyone is in the list from the beginning. This never writes over points that are there after all.
		pcall(function()
			store:UpdateAsync(key(player), function(old)
				return old or 0
			end)
		end)
	elseif not ok and store then
		warn(`The points of {player.Name} could not be read: {got}`)
	end
	if player.Parent and not player:GetAttribute("Points") then
		show(player, if ok and got then got else 0)
	end
end
for _, p in Players:GetPlayers() do
	task.spawn(meet, p)
end
Players.PlayerAdded:Connect(meet)

--- Gives someone points for good. Returns how many they have now. Where nothing can be saved, they last for this visit.
function Points.add(player: Player, points: number): number
	local all = nil
	for i = 1, if store then TRIES else 0 do
		local ok, got = pcall(function()
			return store:IncrementAsync(key(player), points)
		end)
		if ok then
			all = got
			break
		elseif i < TRIES then
			task.wait(WAIT_S * 2 ^ (i - 1))
		else
			warn(`{points} points of {player.Name} could not be saved: {got}`)
		end
	end
	all = all or (player:GetAttribute("Points") or 0) + points
	if player.Parent then
		show(player, all)
	end
	return all
end

return Points
