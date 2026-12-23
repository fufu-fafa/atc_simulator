--!nocheck
-- What the lobby knows about each player: whether they are new, their best scores, and the rules they like to work by. It is read once, when it is
-- first asked for (see Kept.luau).

local Players = game:GetService("Players")
local Kept = require(script.Parent.Kept)

local People = {}
local known = {}

--- { new, best, realistic }. Waits until it is there.
function People.of(player: Player)
	local k = known[player]
	if not k then
		k = {}
		known[player] = k
		local got = Kept.read(player)
		k.new, k.best, k.realistic = Kept.new(got), if got then got.best or {} else {}, got ~= nil and got.realistic == true
		k.done = true
	end
	while not k.done do
		task.wait()
	end
	return k
end
Players.PlayerRemoving:Connect(function(player: Player)
	known[player] = nil
end)

return People
