--!nocheck
-- Who works where, when several come at once.

local Desks = {}
Desks.LIST = { "radar", "tower", "ground" }

--- Gives each of them a desk. want: the one that the first of them would like, nil if they do not mind. Everyone else, and whoever does not mind,
--- gets the one with the fewest people, so they only share when no desk is left. n: how many there are at each; it counts them in.
function Desks.share(n: { [string]: number }, group: { Player }, want: string?): { [Player]: string }
	local out = {}
	for i, p in group do
		local best = if i == 1 then want else nil
		if not best then
			for _, d in Desks.LIST do
				if not best or n[d] < n[best] then
					best = d
				end
			end
		end
		n[best] += 1
		out[p] = best
	end
	return out
end
--- Is there work for someone who would like this desk, or any?
function Desks.free(n: { [string]: number }, want: string?): boolean
	if want then
		return n[want] == 0
	end
	return n.radar == 0 or n.tower == 0 or n.ground == 0
end

return Desks
