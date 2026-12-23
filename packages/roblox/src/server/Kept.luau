--!nocheck
-- What is kept for a player from one visit to the next: { best = { [shift] = points }, done = { [lesson] = true }, realistic = boolean }. The lobby
-- and the tower are places of one experience, so both find the same.

local DataStoreService = game:GetService("DataStoreService")

local Kept = {}

local store = nil
do
	local ok, got = pcall(function()
		return DataStoreService:GetDataStore("Shifts")
	end)
	store = if ok then got else nil
end
local function key(player: Player): string
	return `User_{player.UserId}`
end

--- What there is for this player, nil if there is nothing yet. The second value says whether that is known: not in a file that belongs to no
--- experience, nor when Roblox does not answer.
function Kept.read(player: Player): (any, boolean)
	if not store then
		return nil, false
	end
	local ok, got = pcall(function()
		return store:GetAsync(key(player))
	end)
	if not ok then
		warn(`What is kept for {player.Name} could not be read: {got}`)
	end
	return if ok and type(got) == "table" then got else nil, ok
end

--- change(old): what is to be kept from now on. Returns whether it worked, and if not, why.
function Kept.write(player: Player, change: (any) -> any): (boolean, any)
	return pcall(function()
		store:UpdateAsync(key(player), function(old)
			return change(if type(old) == "table" then old else {}), { player.UserId }
		end)
	end)
end

--- Has this player finished a lesson or a shift before? If that is not known, they count as new.
function Kept.new(player: Player): boolean
	local got = Kept.read(player)
	return not got or next(got.best or {}) == nil and next(got.done or {}) == nil
end

return Kept
