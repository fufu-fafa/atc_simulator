--!nocheck
-- The best crew at each shift in the last seven days. The towers write it down and the lobby shows it. It is in a memory store that all servers of the
-- experience share, where an entry is gone by itself after a week, so there is always something to beat.
--   "cgk_4_relaxed" = { total = 4650, names = { "Anna", "Ben" } }

local MemoryStoreService = game:GetService("MemoryStoreService")

local Best = {}
local KEEP_S, MOST = 7 * 24 * 3600, 100

--- What went wrong last. The lobby asks every minute, so the same trouble is only told once.
local trouble = nil
local function try(run: (any) -> any): (boolean, any)
	local ok, got = pcall(function()
		return run(MemoryStoreService:GetSortedMap("Best"))
	end)
	if not ok and got ~= trouble then
		warn(`The best crews did not answer: {got}`)
	end
	trouble = if ok then nil else got
	return ok, got
end
function Best.key(place: string, id: string, realistic: boolean): string
	return `{place}_{id}_{if realistic then "realistic" else "relaxed"}`
end

--- A crew has finished a shift. Returns whether nobody has done better in the last days.
function Best.tell(key: string, total: number, names: { string }): boolean
	if total <= 0 then
		return false
	end
	local ok, got = try(function(map)
		return map:UpdateAsync(key, function(old)
			return if old and old.total >= total then nil else { total = total, names = names }
		end, KEEP_S)
	end)
	return ok and got ~= nil
end
--- All of them, by their keys. nil if there is no answer.
function Best.all(): { [string]: { total: number, names: { string } } }?
	local ok, items = try(function(map)
		return map:GetRangeAsync(Enum.SortDirection.Ascending, MOST)
	end)
	if not ok then
		return nil
	end
	local out = {}
	for _, i in items do
		out[i.key] = i.value
	end
	return out
end

return Best
