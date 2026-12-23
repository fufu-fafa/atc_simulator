--!nocheck
-- The shifts that are going on and could use someone. Every tower that is open to others keeps an entry in a list that all servers of the experience
-- share (a memory store), and Quick join in the lobby looks there. An entry does not last long unless its tower renews it, so a server that has
-- crashed is soon off the list as well. Its name is the number of the reserved server, and it says:
--   { place = "cgk", id = "4", realistic = false, began, desks = { radar = 1, tower = 0, ground = 2 }, crew = 3, removed = { user },
--     held = { { user, desk, till } } for those who are on the way, closed = true once it is not open any more }
-- All times are os.time().

local MemoryStoreService = game:GetService("MemoryStoreService")

local Running = {}
--- How long an entry lasts without news from its tower, how long a desk is held, and how many entries the lobby looks at.
local KEEP_S, HOLD_S, MOST = 45, 60, 50

local function try(run: (any) -> any): (boolean, any)
	local ok, got = pcall(function()
		return run(MemoryStoreService:GetSortedMap("Running"))
	end)
	if not ok then
		warn(`The list of running shifts did not answer: {got}`)
	end
	return ok, got
end

--- How many there are at each desk, and in all. Those who are on the way count as well.
function Running.count(entry): ({ [string]: number }, number)
	local n, all, now = table.clone(entry.desks), entry.crew, os.time()
	for _, h in entry.held or {} do
		if h.till > now then
			n[h.desk] += 1
			all += 1
		end
	end
	return n, all
end

-- The lobby.

--- All of them as { server, entry }, the one that has begun last first.
function Running.list(): { { server: string, entry: any } }
	local ok, items = try(function(map)
		return map:GetRangeAsync(Enum.SortDirection.Descending, MOST)
	end)
	local out = {}
	for _, i in if ok then items else {} do
		table.insert(out, { server = i.key, entry = i.value })
	end
	return out
end
--- Holds desks there for those who are about to leave for it. who(entry): their numbers and desks, or nil if it is not right for them any more, since
--- someone else may have been quicker. Returns whether it worked.
function Running.hold(server: string, who: (any) -> { [number]: string }?): boolean
	local ok, got = try(function(map)
		return map:UpdateAsync(server, function(entry, began)
			local list = entry and who(entry)
			if not list then
				return nil
			end
			entry.held = entry.held or {}
			for user, desk in list do
				table.insert(entry.held, { user = user, desk = desk, till = os.time() + HOLD_S })
			end
			return entry, began
		end, KEEP_S)
	end)
	return ok and got ~= nil
end

-- The tower.

--- How it stands there now. here(user): is this one there already? The desks of the others stay held.
function Running.tell(server: string, entry, here: (number) -> boolean)
	try(function(map)
		return map:UpdateAsync(server, function(old)
			entry.held = {}
			for _, h in if old then old.held or {} else {} do
				if h.till > os.time() and not here(h.user) then
					table.insert(entry.held, h)
				end
			end
			return entry, entry.began
		end, KEEP_S)
	end)
end
--- The desk that is held there for this one, nil if there is none.
function Running.held(server: string, user: number): string?
	local ok, entry = try(function(map)
		return map:GetAsync(server)
	end)
	for _, h in if ok and entry then entry.held or {} else {} do
		if h.user == user and h.till > os.time() then
			return h.desk
		end
	end
	return nil
end

return Running
