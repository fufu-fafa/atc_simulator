--!nocheck
-- What their points have made of someone. The first ranks come quickly, the last ones take many shifts.

local Ranks = {}

local rgb = Color3.fromRGB
Ranks.LIST = {
	{ from = 0, name = "Trainee", color = rgb(176, 192, 198) },
	{ from = 1000, name = "Junior controller", color = rgb(94, 214, 176) },
	{ from = 5000, name = "Controller", color = rgb(120, 186, 255) },
	{ from = 15000, name = "Senior controller", color = rgb(183, 174, 245) },
	{ from = 40000, name = "Supervisor", color = rgb(255, 194, 71) },
	{ from = 100000, name = "Tower chief", color = rgb(255, 127, 174) },
}

--- The rank that goes with these points, and the one after it, nil after the last.
function Ranks.of(points: number)
	local at = 1
	for i, r in Ranks.LIST do
		if points >= r.from then
			at = i
		end
	end
	return Ranks.LIST[at], Ranks.LIST[at + 1]
end

return Ranks
