--!nocheck
-- What a tower has to know about the crew that comes from the lobby. The lobby writes it down under the number of the server that it has reserved
-- for them, and that server reads it when it starts. It never passes through a player's device, so nobody can have changed it on the way:
--   { place = "cgk", id = "4", realistic = false, crew = { { user, desk } } in the order they came, host, removed = { user }, access, lobby = place }
-- For someone who takes a lesson there is no shift in it, but the lesson: lesson = "L1".

local MemoryStoreService = game:GetService("MemoryStoreService")
local Players = game:GetService("Players")

local Running = require(script.Parent.Running)

local Record = {}
--- How long it is kept. After that, a tower that starts again lets its players pick a shift themselves.
local KEEP_S, TRIES = 3600, 3

--- Tries it a few times, since it goes over the network. Returns whether it worked, and what came of it.
local function try(run: (any) -> any): (boolean, any)
	local ok, got
	for i = 1, TRIES do
		ok, got = pcall(function()
			return run(MemoryStoreService:GetHashMap("Crews"))
		end)
		if ok then
			break
		elseif i < TRIES then
			task.wait(i)
		end
	end
	return ok, got
end

function Record.write(server: string, record): boolean
	local ok, err = try(function(map)
		return map:SetAsync(server, record, KEEP_S)
	end)
	if not ok then
		warn(`The crew could not be written down: {err}`)
	end
	return ok
end

--- What is written under this number. nil if there is nothing, or if it cannot be read.
local function look(server: string)
	local ok, got = try(function(map)
		return map:GetAsync(server)
	end)
	if not ok then
		warn(`What the lobby has written down about this crew cannot be read: {got}`)
	end
	return if ok then got else nil
end

--- The one for this server, with the number it is written under as `server`. nil if it was not reserved for anyone, or if nothing can be read.
function Record.read()
	local server = if game.PrivateServerId ~= "" and game.PrivateServerOwnerId == 0 then game.PrivateServerId else nil
	local got = if server then look(server) else nil
	local own = got ~= nil
	local first = Players:GetPlayers()[1] or Players.PlayerAdded:Wait()
	if not got then
		-- In a test a server has another number than the reserved one, or none at all, so there the first player brings it along. That comes from
		-- their device, so it only says where to look: the lobby must have written them down there.
		local data = first:GetJoinData().TeleportData
		server = if type(data) == "table" and type(data.server) == "string" then data.server else nil
		got = if server then look(server) else nil
	end
	if not got then
		return nil
	end
	got.server = server
	for _, c in got.crew do
		if c.user == first.UserId then
			return got
		end
	end
	-- Not one of that crew: they were on their way to join it when everyone left, and Roblox has started the server again for them. So they have it
	-- to themselves, and the same shift from its beginning.
	local desk = Running.held(server, first.UserId)
	if not own and not desk then
		return nil
	end
	got.crew, got.host, got.removed, got.late = { { user = first.UserId, desk = desk } }, first.UserId, {}, true
	return got
end

return Record
