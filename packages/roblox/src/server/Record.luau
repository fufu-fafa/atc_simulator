--!nocheck
-- What a tower has to know about the crew that comes from the lobby. The lobby writes it down under the number of the server that it has reserved
-- for them, and that server reads it when it starts. It never passes through a player's device, so nobody can have changed it on the way:
--   { place = "cgk", id = "4", realistic = false, crew = { { user, desk } } in the order they came, host, removed = { user }, access, lobby = place }
-- For someone who takes a lesson there is no shift in it, but the lesson: lesson = "L1".

local MemoryStoreService = game:GetService("MemoryStoreService")
local Players = game:GetService("Players")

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

--- The one for this server. nil if it was not reserved for a crew, or if nothing can be read.
function Record.read()
	local own = if game.PrivateServerId ~= "" and game.PrivateServerOwnerId == 0 then look(game.PrivateServerId) else nil
	if own then
		return own
	end
	-- In a test a server has another number than the reserved one, or none at all, so there the first player brings it along. That comes from their
	-- device, so it only says where to look: it counts if they are in the crew that is written down there.
	local first = Players:GetPlayers()[1] or Players.PlayerAdded:Wait()
	local data = first:GetJoinData().TeleportData
	local brought = if type(data) == "table" and type(data.server) == "string" then look(data.server) else nil
	for _, c in if brought then brought.crew else {} do
		if c.user == first.UserId then
			return brought
		end
	end
	return nil
end

return Record
